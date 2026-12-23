'use client';

import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Folk, Member } from './Townsfolk';
import { sitterSpots } from './folk';
import { splash } from '../ambience';
import { BRIDGE, FAR, QUAY, WATER } from './houses';
import { look, Person } from './person';
import { noInk } from './toon';

// The people on the quays (person.ts moves them, Townsfolk.tsx draws them). They walk, and now and then someone stops,
// turns to the water and stands about, maybe waves at the boat, and walks on; some stroll in twos, talking. Others sit
// on the edge of the quay.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

type Mode = 'walk' | 'slow' | 'look' | 'go';

type Walker = Member & {
  bank: 1 | -1;
  dir: number;
  /** The line along the quay they keep to. */
  lane: number;
  /** Their own idea of walking speed, against what suits their legs. */
  brisk: number;
  mode: Mode;
  timer: number;
  seed: number;
  /** Who they walk with: the second of a pair keeps to the side of the first. */
  lead: Walker | null;
  mate: Walker | null;
};

function cast(folk: Folk): Walker[] {
  const all = Array.from({ length: 24 }, (_, i): Walker => {
    const bank = i % 2 ? 1 : -1;
    const inset = 1.6 + (((i * 13) % 10) / 10) * 4.2;
    const dir = (i >> 1) % 2 ? 1 : -1;
    const clothes = look(i + 1);
    const person = new Person(folk.kit.bones, clothes.size, i + 1);
    const lane = bank > 0 ? inset : FAR - inset;
    person.put(-10 + (((i * 37) % 100) / 100) * (BRIDGE + 20), lane, (dir * Math.PI) / 2);
    return { look: clothes, person, bank, dir, lane, brisk: 0.95 + ((i * 7) % 5) * 0.04, mode: 'walk', timer: 6 + ((i * 53) % 34), seed: i * 1.7, lead: null, mate: null };
  });
  // Some walk in twos: the second keeps to the first one's side and pace.
  for (const i of [2, 7, 12, 17]) {
    const a = all[i];
    const b = all[i + 2];
    b.lead = b.mate = a;
    a.mate = b;
    b.dir = a.dir;
    b.lane = a.lane + (a.lane > QUAY ? -0.62 : 0.62) * (i % 4 ? 1 : -1);
    b.person.put(a.person.x + 0.14 * a.dir, b.lane, (a.dir * Math.PI) / 2);
    a.brisk = Math.min(a.brisk, (b.brisk * b.person.pace) / a.person.pace);
    a.timer = b.timer = Infinity;
  }
  for (const w of all) w.person.speed = w.person.wantSpeed = w.person.pace * w.brisk;
  return all;
}

export function People({ folk }: { folk: Folk }) {
  const people = useMemo(() => cast(folk), [folk]);
  const clock = useRef(0);
  useEffect(() => folk.add(people), [folk, people]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = (clock.current += dt);
    const eye = state.camera.position;
    for (const w of people) {
      const p = w.person;
      if (w.lead) {
        const a = w.lead.person;
        if (Math.abs(a.x - p.x) > 20) p.shift(a.x - p.x); // the first one started again at the other end
        p.wantSpeed = Math.max(0, a.speed + clamp((a.x + 0.14 * w.dir - p.x) * w.dir, -0.4, 0.4) * 0.8);
      } else if (w.mode === 'walk') {
        // Now and then someone stops, turns to the water, looks for a while and walks on.
        p.wantSpeed = p.pace * w.brisk;
        w.timer -= dt;
        if (w.timer < 0 && p.x > 4 && p.x < BRIDGE - 6) w.mode = 'slow';
      } else if (w.mode === 'slow') {
        p.wantSpeed = 0;
        if (p.speed < 0.02) {
          w.mode = 'look';
          w.timer = 5 + ((w.seed * 7 + t) % 6);
        }
      } else if (w.mode === 'look') {
        w.timer -= dt;
        if (w.timer < 0) {
          w.mode = 'go';
          if ((w.seed * 3 + t) % 4 < 1) w.dir = -w.dir; // some turn back the way they came
        }
      } else if (Math.abs(wrap((w.dir * Math.PI) / 2 - p.heading)) < 0.3) {
        w.mode = 'walk';
        w.timer = 18 + ((w.seed * 11 + t) % 30);
      }

      if (w.mode === 'look') {
        p.wantHeading = w.bank > 0 ? 0 : Math.PI;
        // a wave for the boat, from those who happen to stand near it
        const off = Math.hypot(p.x - eye.x, p.z - eye.z);
        p.mood = off < 16 && (w.seed | 0) % 3 === 0 && w.timer > 2 && w.timer < 5 ? 'wave' : 'stand';
        p.gaze = p.mood === 'wave' ? { yaw: clamp(wrap(Math.atan2(eye.x - p.x, eye.z - p.z) - p.heading), -1, 1), pitch: 0 } : null;
      } else {
        // steering back to their line along the quay as they go
        const drift = clamp((p.z - w.lane) * w.dir, -0.4, 0.4);
        p.wantHeading = (w.dir * Math.PI) / 2 + (w.mode === 'walk' ? drift : 0);
        p.mood = 'stroll';
        // in twos they look at each other now and then, in turn
        const turn = w.mate && Math.sin(t * 0.5 + (w.lead ?? w).seed + (w.lead ? 0 : Math.PI)) > 0.35;
        p.gaze = turn ? { yaw: Math.sign(wrap(Math.atan2(w.mate!.person.x - p.x, w.mate!.person.z - p.z) - p.heading)) * 0.85, pitch: 0 } : null;
      }
      if (p.x > BRIDGE + 4) p.shift(-12 - p.x);
      if (p.x < -12) p.shift(BRIDGE + 4 - p.x);
      p.step(dt);
    }
  });
  return null;
}

/** Sits someone down: hips on `seat` (the top of what they sit on), a hand's breadth back from its front edge. */
export function sit(p: Person, seat: THREE.Vector3Like, turn: number) {
  p.mood = 'sit';
  p.put(seat.x - 0.06 * p.size * Math.sin(turn), seat.z - 0.06 * p.size * Math.cos(turn), turn, seat.y);
  for (let i = 0; i < 90; i++) p.step(1 / 60); // settled, not sinking into the pose as you arrive
}

/** One splash: a ring that spreads over the water and drops thrown up around it, all shrinking away. */
type Drop = { m: THREE.Mesh; v: THREE.Vector3 };
type Splash = { g: THREE.Group; ring: THREE.Mesh; drops: Drop[]; t: number };
const FOAM = '#f6f4ec';
const SPLASH = 1.6; // seconds a splash lasts

function makeSplash(): Splash {
  // plain foam: the street's own toonMaterial expects attributes (aGlow, aMat) these shapes don't have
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
type Fall = { t: number; at: THREE.Vector3; v: THREE.Vector3; pitch: number; wet: number };
const FALL_BACK = 6; // seconds until they are back on the edge
const UP = new THREE.Vector3(0, 1, 0);
const NOWHERE = new THREE.Vector3();

type Sitter = Member & { spot: ReturnType<typeof sitterSpots>[number]; moved: THREE.Matrix4; chat: boolean; fall: Fall | null; pop: number };

/** People sitting on the edge of both quays, legs over the water. Some talk to the one beside them; all look about. */
export function Sitters({ folk }: { folk: Folk }) {
  const list = useMemo(
    () =>
      sitterSpots(BRIDGE - 20, QUAY + 0.35, FAR).map((spot, i): Sitter => {
        const clothes = look(spot.seed, { wear: ['tee', 'tee', 'sweater', 'jacket', 'hoodie', 'dress'] });
        const person = new Person(folk.kit.bones, clothes.size, spot.seed);
        const chat = i % 3 === 1;
        person.chat = chat;
        sit(person, { x: spot.x, y: 0.09, z: spot.z }, spot.turn);
        return { look: clothes, person, spot, moved: new THREE.Matrix4(), chat, fall: null, pop: 1 };
      }),
    [folk],
  );
  const splashes = useMemo(() => Array.from({ length: 3 }, makeSplash), []);
  // a few pixels of foam would be all outline: white, with no line round it. Added here, not in makeSplash, so
  // React's mount, unmount, mount in development leaves them in.
  useEffect(() => {
    splashes.forEach((sp) => noInk.add(sp.g));
    return () => splashes.forEach((sp) => noInk.delete(sp.g));
  }, [splashes]);
  useEffect(() => folk.add(list), [folk, list]);
  const tmp = useMemo(() => ({ q: new THREE.Quaternion(), axis: new THREE.Vector3(), k: new THREE.Vector3(), m: new THREE.Matrix4() }), []);

  const push = (i: number) => {
    const s = list[i];
    if (s.fall || s.pop < 1) return;
    // forward is the way they face, out over the water
    const out = new THREE.Vector3(Math.sin(s.spot.turn), 0, Math.cos(s.spot.turn));
    s.fall = { t: 0, at: new THREE.Vector3(), v: out.multiplyScalar(1.3).setY(1.6), pitch: 0, wet: -1 };
    s.person.chat = false;
  };

  const throwSplash = (at: { x: number; z: number }) => {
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

  /** Tips someone forward about their hips by `pitch`, `at` away from where they sat, at `size` of themselves. */
  const place = (s: Sitter, at: THREE.Vector3, pitch: number, size = 1) => {
    const { q, axis, k, m } = tmp;
    const p = s.person;
    q.setFromAxisAngle(axis.set(1, 0, 0).applyAxisAngle(UP, p.heading), pitch);
    s.moved.compose(k.set(p.x + at.x, p.y + at.y, p.z + at.z), q, axis.setScalar(size)).multiply(m.makeTranslation(-p.x, -p.y, -p.z));
  };

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    for (const s of list) {
      const p = s.person;
      const f = s.fall;
      if (f) {
        f.t += dt;
        if (f.wet < 0) {
          // through the air: tipping forward, head first, arms and legs going
          f.v.y -= 9.8 * dt;
          f.pitch = Math.min(f.pitch + 3.2 * dt, 2.2);
          p.panic = Math.min(1, p.panic + dt * 6);
          if (p.y + f.at.y < WATER) {
            f.wet = f.t;
            throwSplash({ x: p.x + f.at.x, z: p.z + f.at.z });
          }
        } else {
          // under: the water slows them, and they are gone
          f.v.multiplyScalar(Math.exp(-5 * dt));
          f.v.y -= 2 * dt;
          if (f.t - f.wet > 0.8) s.hidden = true;
        }
        f.at.addScaledVector(f.v, dt);
        place(s, f.at, f.pitch);
        if (f.t > FALL_BACK) {
          // climbed out somewhere out of sight, and back on the edge as if nothing happened
          s.fall = null;
          s.hidden = false;
          p.panic = 0;
          p.chat = s.chat;
          s.pop = 0;
        }
      }
      if (s.pop < 1) {
        s.pop = Math.min(1, s.pop + dt / 0.45);
        const k = 1 - Math.pow(1 - s.pop, 3);
        place(s, NOWHERE, 0, s.pop < 1 ? 0.001 + k * (1 + 0.12 * Math.sin(k * Math.PI)) : 1);
      }
      p.step(dt);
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
      {/* what a click finds: a plain box round each sitter, never drawn, cheaper and surer to hit than a skinned body */}
      {list.map((s, i) => (
        <mesh
          key={`hit${i}`}
          visible={false}
          position={[s.spot.x, 0.45, s.spot.z + 0.1 * s.spot.bank]}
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
