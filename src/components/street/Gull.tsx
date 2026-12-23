'use client';

import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import type { Poster } from './houses';
import { MIDSTREAM } from './plan';
import type { StreetState } from './StreetScene';
import { Crowd, type Kit } from './crowd';
import { type Act as Pose, gullLook, GullRig, LASTS } from './gullRig';

// A gull that shows you the first poster. The first poster hangs a little ahead of where the boat sets off, at the
// edge of the picture or just past it, so the gull flies in as you come down into the boat, across the view, and
// lands on the poster's frame. While the poster is out of the picture it now and then flies out over the water, in
// front of you, and back, so your eye follows it there. Once you look, it pecks at the paper; point at the poster
// and it hops; open a poster and it is off, over the roofs, for good.
// The camera goes with it (see Cue): it follows the gull in across the river, round to the poster, holds there while
// the poster swells and the gull pecks at it, and hands the view back. The first trip out to fetch you is followed
// the same way; after that the gull goes on its own. If you have already turned the view yourself, the camera is
// left alone altogether: the gull flies the same flights and the poster still swells, but nothing moves your view.

const SIZE = 2.2; // a toy town's gull: twice as big as a real one, or the ink lines leave nothing of it from the boat
const AHEAD = Math.PI / 2; // the flights below measure headings from +x, the gull is made facing +z
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Where the camera should look, written here every frame and read by the camera (StreetScene.tsx): at the gull
 * while it flies in, then at the poster for a while. `want` 1 = look, 0 = let go. `pulse` swells the poster.
 */
export type Cue = { want: number; x: number; y: number; z: number; push: number; pulse: number; id: string | null };
const HOLD = 2.4; // seconds the camera stays on the poster once the gull is down
const FOLLOWED = 2; // flights the camera goes along with: the one in, and the first trip out to fetch you
/** Two swells of the poster while the camera holds on it: 0 to 1 and back, twice. */
const swell = (h: number) => {
  const bump = (c: number) => (Math.abs(h - c) < 0.25 ? Math.sin(((h - c + 0.25) / 0.5) * Math.PI) : 0);
  return bump(0.7) + bump(1.4);
};

type Flight = { curve: THREE.CatmullRomCurve3; dur: number; t: number; land: boolean; ease: (u: number) => number; after: 'perch' | 'gone' };
type Act = { kind: Exclude<Pose, 'rest'> | 'shuffle'; t: number; dur: number; a: number };

export function Gull({ poster, state, hovered, onOpen, cue, kit }: { kit: Kit; poster: Poster; state: RefObject<StreetState>; hovered: RefObject<string | null>; onOpen: (id: string) => void; cue: RefObject<Cue> }) {
  const rig = useMemo(() => new GullRig(kit.bones, SIZE), [kit]);
  const drawn = useMemo(() => new Crowd(kit, [gullLook], 30), [kit]);
  useEffect(() => () => drawn.dispose(), [drawn]);
  const hit = useRef<THREE.Mesh>(null);
  // On a touch screen the boat sails itself, so there is no scrolling to wait for.
  const coarse = useMemo(() => matchMedia('(pointer: coarse)').matches, []);
  const v = useMemo(() => ({ p: new THREE.Vector3(), t: new THREE.Vector3(), ndc: new THREE.Vector3(), m: new THREE.Matrix4(), up: new THREE.Vector3(), side: new THREE.Vector3(), fw: new THREE.Vector3(), q: new THREE.Quaternion() }), []);
  // Where it stands: on top of the iron frame, towards the boat's end of it.
  const frame = useMemo(() => {
    const y = poster.y + poster.h / 2 + 0.17;
    const z = poster.z - poster.nz * 0.08;
    // between the two lamps, which hang a third of the way in from either side
    return { y, z, x0: poster.x - poster.w / 3 + 0.75, x1: poster.x + poster.w / 3 - 0.75 };
  }, [poster]);
  const g = useRef({
    mode: 'away' as 'away' | 'fly' | 'perch' | 'gone',
    fly: null as Flight | null,
    act: null as Act | null,
    x: poster.x - 0.3, // where along the frame
    heading: Math.PI,
    yaw: 0, // head, relative to the body
    pitch: 0,
    clock: 0,
    next: 1.5, // seconds to the next thing it does on the frame
    beckon: 12, // seconds the poster may stay out of the picture before it flies out to fetch you
    beckons: 0,
    away: 0,
    hop: 0, // a startled hop, 1 to 0
    bank: 0,
    learned: false,
    follow: false, // the camera is going along with this flight
    follows: 0,
    hold: 0, // seconds left of the camera's look at the poster
    lastP: -1,
    still: 0, // when the scroll last moved
  });

  const perch = (out: THREE.Vector3) => out.set(g.current.x, frame.y, frame.z);
  const fly = (points: THREE.Vector3[], dur: number, land: boolean, ease: (u: number) => number, after: Flight['after'], follow = false) => {
    const G = g.current;
    G.fly = { curve: new THREE.CatmullRomCurve3(points, false, 'centripetal'), dur, t: 0, land, ease, after };
    G.mode = 'fly';
    G.act = null;
    G.follow = follow && !state.current.reduced && G.follows < FOLLOWED;
    if (G.follow) G.follows++;
  };

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.05);
    const G = g.current;
    const s = state.current;
    const t = (G.clock += dt);
    // the boat, rather than the camera: that may still be up in the opening shot, or at a poster
    const cam = { x: s.x, z: MIDSTREAM };
    v.ndc.set(poster.x, poster.y, poster.z).project(camera);
    const seen = v.ndc.z < 1 && Math.abs(v.ndc.x) < 0.85 && Math.abs(v.ndc.y) < 0.95;
    // still ahead of the boat, or beside it: once you have sailed past, there is nothing to fetch you for
    const ahead = poster.x > cam.x - 3;

    if (s.p !== G.lastP) {
      G.lastP = s.p;
      G.still = t;
    }
    const settled = coarse || t - G.still > 0.6;

    // Opening a poster sends it off, and the camera is yours again.
    if (s.focus && !G.learned) {
      G.learned = true;
      G.follow = false;
      G.hold = 0;
      if (G.mode === 'perch' || G.mode === 'fly') {
        const from = G.mode === 'fly' && G.fly ? G.fly.curve.getPointAt(G.fly.ease(clamp01(G.fly.t / G.fly.dur))) : perch(new THREE.Vector3());
        fly(
          [from, from.clone().add(new THREE.Vector3(-2, 2.5, poster.nz * 3)), new THREE.Vector3(poster.x - 14, frame.y + 12, poster.z + poster.nz * 18), new THREE.Vector3(poster.x - 40, frame.y + 30, MIDSTREAM + poster.nz * 60)],
          4,
          false,
          (u) => u * u * 0.6 + u * 0.4,
          'gone',
        );
      } else G.mode = 'gone';
    }

    // Decided once you are coming down into the boat (before that, the camera is all over the place). It waits until
    // you are in and have stopped scrolling, as the camera will follow it.
    if (G.mode === 'away' && !G.learned && s.intro > 0.85 && !s.arrival) {
      if (s.reduced || !ahead) {
        G.mode = 'perch';
      } else if (s.intro >= 1 && settled) {
        // In from ahead and high on the far side, across the view in front of the boat, and round to the frame.
        const P = perch(new THREE.Vector3());
        fly(
          [
            // low enough that the camera following it never tips up to the name hanging in the sky
            new THREE.Vector3(cam.x + 72, 9, MIDSTREAM + poster.nz * 14),
            new THREE.Vector3(cam.x + 46, 7, MIDSTREAM + poster.nz * 10),
            new THREE.Vector3(cam.x + 18, 4.6, MIDSTREAM + poster.nz * 2),
            new THREE.Vector3(cam.x + 13, 4.2, MIDSTREAM - poster.nz * 3),
            new THREE.Vector3(P.x - 3.5, P.y + 1.4, P.z + poster.nz * 4),
            new THREE.Vector3(P.x - 0.5, P.y + 0.35, P.z + poster.nz * 0.6),
            P,
          ],
          6.2,
          true,
          (u) => 1 - Math.pow(1 - u, 1.7),
          'perch',
          true,
        );
      }
    }

    rig.air = rig.flare = rig.effort = rig.climb = rig.walk = rig.bank = rig.gaze = 0;

    if (G.mode === 'fly' && G.fly) {
      const F = G.fly;
      F.t += dt;
      const u = clamp01(F.t / F.dur);
      const k = F.ease(u);
      F.curve.getPointAt(k, v.p);
      F.curve.getTangentAt(k, v.t);
      rig.pos.copy(v.p);
      // Heading along the path, banked into the turn, nose following the climb (levelled out, it looks calmer).
      const want = Math.atan2(-v.t.z, v.t.x);
      const turn = wrap(want - G.heading);
      G.heading = want;
      G.bank += (THREE.MathUtils.clamp(-turn / Math.max(dt, 1e-3) * 0.35, -0.75, 0.75) - G.bank) * (1 - Math.exp(-dt * 5));
      const climb = Math.asin(THREE.MathUtils.clamp(v.t.y, -1, 1)) * 0.6;
      // the landing: flare, nose up, wings beating hard, legs out
      const flare = F.land ? clamp01((u - 0.84) / 0.16) : 0;
      const takeoff = clamp01(1 - F.t / 0.5);
      rig.heading = want + AHEAD;
      rig.bank = -G.bank * (1 - flare);
      rig.climb = climb * (1 - flare);
      // the wings open as it lets go of the frame, and close as it settles
      rig.air = Math.min(clamp01(F.t / 0.3), F.land ? clamp01((1 - u) / 0.03) : 1);
      rig.flare = flare;
      // flap when climbing, taking off or landing; glide in between, with a beat now and then
      rig.effort = takeoff > 0 || v.t.y > 0.12 || Math.sin(t * 0.9) > 0.55 ? 1 : 0;
      if (u >= 1) {
        G.fly = null;
        G.mode = F.after;
        G.next = 0.8;
        G.heading = Math.PI;
        G.bank = 0;
        if (F.after === 'perch') G.hop = 0.6; // a little bounce as it lands
        if (G.follow && F.after === 'perch') {
          G.hold = HOLD;
          G.act = { kind: 'peck', t: -0.5, dur: LASTS.peck, a: 0 }; // pecks at the paper while it swells
          G.next = 1.2;
        }
        G.follow = false;
      }
    } else if (G.mode === 'perch') {
      // Out of the picture for a while, and you have not opened it: go and fetch them.
      if (!s.reduced && !G.learned && ahead && !seen && !s.focus) G.away += dt;
      else G.away = 0;
      if (G.away > G.beckon && G.beckons < 6) {
        G.away = 0;
        G.beckons++;
        G.beckon = Math.min(20, G.beckon * 1.6);
        const P = perch(new THREE.Vector3());
        // out over the water to a point well inside the view from the boat, a turn there, and back
        const fx = cam.x + 13;
        fly(
          [
            P.clone(),
            new THREE.Vector3(P.x - 1.5, P.y + 1.2, P.z + poster.nz * 3),
            new THREE.Vector3(fx, 4.4, MIDSTREAM - poster.nz * 2.5),
            new THREE.Vector3(fx + 3, 4.0, MIDSTREAM + poster.nz * 2.5),
            new THREE.Vector3(fx + 1, 4.8, MIDSTREAM - poster.nz * 5.5),
            new THREE.Vector3(P.x - 2.5, P.y + 1.1, P.z + poster.nz * 3.2),
            new THREE.Vector3(P.x - 0.4, P.y + 0.3, P.z + poster.nz * 0.5),
            P,
          ],
          5.5,
          true,
          easeInOut,
          'perch',
          true,
        );
      } else {
        // Stands sideways on the frame, turned a little towards the boat; pecks, looks about, shuffles, calls.
        if (!G.act) {
          G.next -= dt;
          if (G.next < 0) {
            const r = Math.random();
            const kind: Act['kind'] = r < 0.36 ? 'peck' : r < 0.54 ? 'look' : r < 0.68 ? 'shuffle' : r < 0.78 ? 'call' : r < 0.92 ? 'preen' : 'ruffle';
            const dur = kind === 'shuffle' ? 1.1 : LASTS[kind];
            let a = Math.random() * 2 - 1;
            if (kind === 'shuffle') a = THREE.MathUtils.clamp(G.x + (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.4), frame.x0, frame.x1);
            G.act = { kind, t: 0, dur, a };
            G.next = 0.6 + Math.random() * 1.8;
          }
        }
        // its heading on the frame: towards the boat, but never so far round that its tail goes into the wall
        v.fw.set(cam.x - G.x, 0, cam.z - frame.z).normalize();
        if (v.fw.z * poster.nz < 0.35) {
          v.fw.z = 0.35 * poster.nz;
          v.fw.x = -Math.sqrt(1 - 0.35 * 0.35);
        }
        let face = Math.atan2(-v.fw.z, v.fw.x);
        const A = G.act;
        if (A) {
          A.t += dt;
          const u = clamp01(A.t / A.dur);
          // turned to the water, it dabs at the top of the paper
          if (A.kind === 'peck') face = Math.atan2(-poster.nz, 0);
          else if (A.kind === 'shuffle') {
            // a few steps along the frame
            const was = G.x;
            G.x += (A.a - G.x) * clamp01(dt * 5);
            face = A.a > was ? 0 : Math.PI;
            rig.walk = Math.min(0.7, Math.abs(G.x - was) / Math.max(dt, 1e-3));
          }
          const pose = A.kind === 'shuffle' ? 'rest' : A.kind;
          if (A.t >= 0 && rig.act !== pose) rig.play(pose);
          if (u >= 1) G.act = null;
        } else {
          if (rig.act !== 'rest') rig.play('rest');
          rig.gaze = 0.4 * Math.sin(t * 0.7);
        }
        G.heading += wrap(face - G.heading) * (1 - Math.exp(-dt * 6));
        // Pointing at the poster startles it: a hop and a flutter.
        if (hovered.current === poster.id && G.hop < 0.05 && !s.reduced) G.hop = 1;
        rig.pos.set(G.x, frame.y + 0.28 * Math.sin(Math.PI * G.hop), frame.z);
        if (G.hop > 0) {
          rig.air = 0.45 * Math.sin(Math.PI * G.hop);
          rig.effort = 1;
          G.hop = Math.max(0, G.hop - dt * 1.6);
        }
        rig.heading = G.heading + AHEAD;
      }
    }

    // --- What the camera should look at.
    const C = cue.current;
    if (G.mode === 'fly' && G.follow && G.fly) {
      // a little ahead of the gull, along its path, so the camera leads rather than trails
      C.want = 1;
      C.x = rig.pos.x + v.t.x * 2;
      C.y = rig.pos.y + v.t.y * 2;
      C.z = rig.pos.z + v.t.z * 2;
      C.push = 0;
      C.pulse = 0;
    } else if (G.mode === 'perch' && G.hold > 0) {
      G.hold = s.focus ? 0 : G.hold - dt;
      C.want = G.hold > 0 ? 1 : 0;
      C.x = poster.x;
      C.y = poster.y + 0.4; // the gull on top in the picture too
      C.z = poster.z;
      C.push = 0.35;
      C.pulse = swell(HOLD - G.hold);
    } else {
      C.want = 0;
      C.pulse = 0;
    }

    const here = G.mode === 'fly' || G.mode === 'perch';
    if (here) {
      rig.step(dt);
      rig.write(drawn.bones, 0);
    }
    drawn.show([here ? camera.position.distanceTo(rig.pos) : -1]);
    if (hit.current) {
      hit.current.position.set(rig.pos.x, rig.pos.y + 0.2 * SIZE, rig.pos.z);
      hit.current.scale.setScalar(here ? 1 : 0.0001);
    }
  });

  return (
    <>
      <primitive object={drawn.group} />
      {/* what a click finds: a ball round the gull, never drawn */}
      <mesh
        ref={hit}
        visible={false}
        onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.delta > 6) return;
        onOpen(poster.id);
      }}
      >
        <sphereGeometry args={[0.28 * SIZE, 10, 8]} />
      </mesh>
    </>
  );
}
