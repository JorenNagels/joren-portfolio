'use client';

import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type Actor, actor, hipsIn, type Move, pace } from './actor';
import type { Made } from './character';
import { sitterSpots } from './folk';
import { splash } from '../ambience';
import { BRIDGE, FAR, QUAY, WATER } from './houses';
import { noInk } from './toon';

// The people on the quays: each one an actor (actor.ts) with hand-made animations. They walk at the speed
// their walk was made for, so the feet stay where they land; now and then someone stops, turns to the
// water and stands about (pairs talk), and walks on. Others sit on the edge of the quay.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** A slow look to one side, held, then to the other: nobody turns their head like a pendulum. */
const glance = (t: number) => Math.tanh(2.6 * Math.sin(t));

type Mode = 'walk' | 'slow' | 'look' | 'go';

function cast(material: THREE.Material, body: Made, v0: number) {
  const all = Array.from({ length: 24 }, (_, i) => {
    const bank = i % 2 ? 1 : -1;
    const inset = 1.6 + (((i * 13) % 10) / 10) * 4.2;
    const a = actor(i + 1, material, { lod: 0.6 }, body);
    const dir = (i >> 1) % 2 ? 1 : -1;
    return {
      a,
      act: null as THREE.AnimationAction | null,
      move: '' as Move | '',
      bank,
      dir,
      x: -10 + (((i * 37) % 100) / 100) * (BRIDGE + 20),
      z: bank > 0 ? inset : FAR - inset,
      // the speed their walk was made for, give or take
      cruise: v0 * a.size * (0.95 + ((i * 7) % 5) * 0.05),
      v: 0,
      heading: (dir * Math.PI) / 2,
      mode: 'walk' as Mode,
      timer: 6 + ((i * 53) % 34),
      seed: i * 1.7,
      lead: -1,
      beside: 0,
      near: true,
    };
  });
  // Some walk in twos: the second keeps to the first one's side and pace.
  for (const i of [2, 7, 12, 17]) {
    const a = all[i];
    const b = all[i + 2];
    b.lead = i;
    b.dir = a.dir;
    b.heading = a.heading;
    b.z = a.z + (a.z > QUAY ? -0.62 : 0.62) * (i % 4 ? 1 : -1);
    a.timer = b.timer = Infinity;
    a.cruise = b.cruise = Math.min(a.cruise, b.cruise);
    a.beside = b.z > a.z ? 1 : -1;
    b.beside = -a.beside;
  }
  for (const p of all) p.v = p.cruise;
  return all;
}

export function People({ material, body }: { material: THREE.Material; body: Made }) {
  const v0 = useMemo(() => pace('Walk_Loop', material), [material]);
  const people = useMemo(() => cast(material, body, v0), [material, body, v0]);
  const clock = useRef(0);
  useEffect(() => () => people.forEach((p) => p.a.dispose()), [people]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = (clock.current += dt);
    const eye = state.camera.position.x;
    for (const p of people) {
      const walkTo = (p.dir * Math.PI) / 2;
      const water = p.bank > 0 ? 0 : Math.PI;
      let want = walkTo;
      let pace = p.cruise;

      if (p.lead >= 0) {
        const a = people[p.lead];
        p.x = a.x + 0.14 * a.dir;
        p.v = a.v;
      } else {
        // Now and then someone stops, turns to the water, looks for a while and walks on.
        if (p.mode === 'walk') {
          p.timer -= dt;
          if (p.timer < 0 && p.x > 4 && p.x < BRIDGE - 6) p.mode = 'slow';
        } else if (p.mode === 'slow') {
          pace = 0;
          if (p.v < 0.02) {
            p.mode = 'look';
            p.timer = 5 + ((p.seed * 7 + t) % 6);
          }
        } else if (p.mode === 'look') {
          pace = 0;
          want = water;
          p.timer -= dt;
          if (p.timer < 0) {
            p.mode = 'go';
            if ((p.seed * 3 + t) % 4 < 1) p.dir = -p.dir; // some turn back the way they came
          }
        } else {
          pace = 0;
          want = (p.dir * Math.PI) / 2;
          if (Math.abs(Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading))) < 0.2) {
            p.mode = 'walk';
            p.timer = 18 + ((p.seed * 11 + t) % 30);
          }
        }
        p.v += clamp(pace - p.v, -1.6 * dt, 1.2 * dt);
        p.x += p.dir * p.v * dt;
        if (p.x > BRIDGE + 4) p.x = -12;
        if (p.x < -12) p.x = BRIDGE + 4;
      }
      const turn = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading));
      p.heading += clamp(turn, -2.4 * dt, 2.4 * dt);

      const m = p.a.mesh;
      m.position.set(p.x, 0, p.z);
      m.rotation.y = p.heading;
      // Nobody behind the boat is ever in view, and far away a shadow is a pixel or two.
      m.visible = p.x > eye - 20;
      const near = p.x < eye + 70;
      if (near !== p.near) {
        p.near = near;
        m.castShadow = near;
      }
      if (!m.visible) continue;

      // walking at their own pace, or standing about: pairs talk, the rest look at the water
      const walking = p.v > 0.25 * p.cruise;
      const move: Move = walking ? 'Walk_Loop' : p.beside || (p.seed | 0) % 3 === 0 ? 'Idle_Talking_Loop' : 'Idle_Loop';
      if (move !== p.move) {
        p.act = p.a.play(move, 0.45, (p.seed * 0.37) % 1);
        p.move = move;
      }
      if (p.act) p.act.timeScale = walking ? clamp(p.v / (v0 * p.a.size), 0.55, 1.4) : 1;
      p.a.update(dt, near);
      if (!walking && !p.beside) p.a.look(0.35 * glance(t * 0.21 + p.seed));
    }
  });

  return (
    <group>
      {people.map((p, i) => (
        <primitive key={i} object={p.a.mesh} />
      ))}
    </group>
  );
}

/** Puts a sitter's hips at `seat` (the top of what they sit on) facing `turn`, a hand's breadth back from the front edge. */
export function seatActor(a: Actor, seat: THREE.Vector3, turn: number, material: THREE.Material, move: Move = 'Sitting_Idle_Loop') {
  const h = hipsIn(move, material).clone().multiplyScalar(a.size);
  const back = new THREE.Vector3(0, 0, -0.06 * a.size).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
  a.mesh.rotation.y = turn;
  a.mesh.position.copy(seat).add(back).add(new THREE.Vector3(0, 0.085 * a.size, 0)).sub(h.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn));
}

/** One splash: a ring that spreads over the water and drops thrown up around it, all shrinking away. */
type Drop = { m: THREE.Mesh; v: THREE.Vector3 };
type Splash = { g: THREE.Group; ring: THREE.Mesh; drops: Drop[]; t: number };
const FOAM = '#f6f4ec';
const SPLASH = 1.6; // seconds a splash lasts

function makeSplash(): Splash {
  // plain foam: the street's own toonMaterial expects attributes (aMat, aUv) these shapes don't have
  const m = new THREE.MeshToonMaterial({ color: FOAM });
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 4, 24), m);
  ring.rotation.x = -Math.PI / 2;
  g.add(ring);
  const ball = new THREE.IcosahedronGeometry(0.07, 0);
  const drops = Array.from({ length: 14 }, () => {
    const d = new THREE.Mesh(ball, m);
    g.add(d);
    return { m: d, v: new THREE.Vector3() };
  });
  g.visible = false;
  return { g, ring, drops, t: SPLASH };
}

/** The Easter egg: click someone sitting on the quay and they tip forward into the river, then climb back on. */
type Fall = { t: number; v: THREE.Vector3; pitch: number; wet: number };
const FALL_BACK = 6; // seconds until they are back on the edge

/** People sitting on the edge of both quays, legs over the water. Some talk to the one beside them; all look about. */
export function Sitters({ material, body }: { material: THREE.Material; body: Made }) {
  const list = useMemo(
    () =>
      sitterSpots(BRIDGE - 20, QUAY + 0.35, FAR).map((sp, i) => {
        const a = actor(sp.seed, material, { kinds: ['tee', 'tee', 'stripes', 'jacket', 'hoodie'], lod: 0.6 }, body);
        const move: Move = i % 3 === 1 ? 'Sitting_Talking_Loop' : 'Sitting_Idle_Loop';
        a.play(move, 0, (i * 0.37) % 1);
        seatActor(a, new THREE.Vector3(sp.x, 0.09, sp.z), sp.turn, material);
        // yaw first, then the forward tip of a fall about their own shoulders' axis
        a.mesh.rotation.order = 'YXZ';
        return { a, move, talk: move === 'Sitting_Talking_Loop', seed: i * 2.1, sp, home: a.mesh.position.clone(), fall: null as Fall | null, pop: 1 };
      }),
    [material, body],
  );
  const splashes = useMemo(() => Array.from({ length: 3 }, makeSplash), []);
  // a few pixels of foam would be all outline: white, with no line round it. Added here, not in makeSplash, so
  // React's mount, unmount, mount in development leaves them in.
  useEffect(() => {
    splashes.forEach((sp) => noInk.add(sp.g));
    return () => splashes.forEach((sp) => noInk.delete(sp.g));
  }, [splashes]);
  useEffect(() => () => list.forEach((s) => s.a.dispose()), [list]);
  const clock = useRef(0);

  const push = (i: number) => {
    const s = list[i];
    if (s.fall || s.pop < 1) return;
    // forward is the way they face, out over the water
    const out = new THREE.Vector3(Math.sin(s.sp.turn), 0, Math.cos(s.sp.turn));
    s.fall = { t: 0, v: out.multiplyScalar(1.3).setY(1.6), pitch: 0, wet: -1 };
    s.a.play('Idle_Loop', 0.25);
    s.talk = false;
  };

  const throwSplash = (at: THREE.Vector3) => {
    const sp = splashes.reduce((a, b) => (b.t > a.t ? b : a));
    sp.t = 0;
    sp.g.position.set(at.x, WATER + 0.02, at.z);
    sp.g.visible = true;
    sp.drops.forEach((d, k) => {
      const a = (k / sp.drops.length) * Math.PI * 2 + Math.random() * 0.4;
      const r = 0.8 + Math.random() * 1.2;
      d.v.set(Math.cos(a) * r, 2.6 + Math.random() * 2.2, Math.sin(a) * r);
      d.m.position.set(0, 0, 0);
    });
    splash();
  };

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = (clock.current += dt);
    const eye = state.camera.position.x;
    for (const s of list) {
      const m = s.a.mesh;
      const f = s.fall;
      if (f) {
        f.t += dt;
        if (f.wet < 0) {
          // through the air: tipping forward, head first
          f.v.y -= 9.8 * dt;
          f.pitch = Math.min(f.pitch + 3.2 * dt, 2.2);
          if (m.position.y + 0.6 * s.a.size < WATER) {
            f.wet = f.t;
            throwSplash(m.position);
          }
        } else {
          // under: the water slows them, and they are gone
          f.v.multiplyScalar(Math.exp(-5 * dt));
          f.v.y -= 2 * dt;
          if (f.t - f.wet > 0.8) m.visible = false;
        }
        m.position.addScaledVector(f.v, dt);
        m.rotation.x = f.pitch;
        if (f.t > FALL_BACK) {
          // climbed out somewhere out of sight, and back on the edge as if nothing happened
          s.fall = null;
          m.position.copy(s.home);
          m.rotation.x = 0;
          s.a.play(s.move, 0.01);
          s.talk = s.move === 'Sitting_Talking_Loop';
          s.pop = 0;
        }
      }
      if (s.pop < 1) {
        s.pop = Math.min(1, s.pop + dt / 0.45);
        const k = 1 - Math.pow(1 - s.pop, 3);
        m.scale.setScalar(s.a.size * (0.001 + k * (1 + 0.12 * Math.sin(k * Math.PI))));
      }
      if (!f || f.wet < 0 || f.t - f.wet <= 0.8) m.visible = m.position.x > eye - 20;
      if (!m.visible) continue;
      s.a.update(dt, false);
      if (!s.talk && !f) s.a.look(0.5 * glance(t * (0.21 + (s.seed % 4) * 0.04) + s.seed));
    }
    for (const sp of splashes) {
      if (sp.t >= SPLASH) continue;
      sp.t = Math.min(SPLASH, sp.t + dt);
      const k = sp.t / SPLASH;
      sp.ring.scale.setScalar(0.4 + 2.2 * Math.sqrt(k));
      sp.ring.scale.z = 1 - k; // thinner as it spreads
      for (const d of sp.drops) {
        d.v.y -= 9.8 * dt;
        d.m.position.addScaledVector(d.v, dt);
        d.m.visible = d.m.position.y > -0.05;
        d.m.scale.setScalar(1 - 0.6 * k);
      }
      if (sp.t >= SPLASH) sp.g.visible = false;
    }
  });
  return (
    <group>
      {list.map((s, i) => (
        <primitive key={i} object={s.a.mesh} />
      ))}
      {/* what a click finds: a plain box round each sitter, never drawn, cheaper and surer to hit than a skinned body */}
      {list.map((s, i) => (
        <mesh
          key={`hit${i}`}
          visible={false}
          position={[s.sp.x, 0.45, s.sp.z + 0.1 * s.sp.bank]}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            if (e.delta > 6) return;
            push(i);
          }}
        >
          <boxGeometry args={[0.6, 1.1, 0.9]} />
        </mesh>
      ))}
      {splashes.map((sp, i) => (
        <primitive key={`splash${i}`} object={sp.g} />
      ))}
    </group>
  );
}
