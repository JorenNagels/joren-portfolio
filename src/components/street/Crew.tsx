'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Folk, Member } from './Townsfolk';
import { paddle, type Rider } from './folk';
import { sit } from './People';
import { look, Person } from './person';

// The people in the boats: passengers on the benches, a skipper at the helm, and kayakers, whose hands follow the
// paddle as it rolls and one blade and then the other goes in.

/** A slow look to one side, held, then to the other: nobody turns their head like a pendulum. */
const glance = (t: number) => Math.tanh(2.6 * Math.sin(t));

type Aboard = Member & { r: Rider; paddle: THREE.Mesh | null };
const GRIP = 0.27; // from the middle of the paddle to each hand

export function Crew({ crew, folk, material }: { crew: Rider[]; folk: Folk; /** What the paddle is painted with. */ material: THREE.Material }) {
  const boat = useRef<THREE.Group>(null);
  const made = useMemo(
    () =>
      crew.map((r): Aboard => {
        const clothes = look(r.seed, r.wish);
        const person = new Person(folk.kit.bones, clothes.size, r.seed);
        const [x, y, z] = r.at;
        let oar: THREE.Mesh | null = null;
        if (r.pose === 'stand') person.put(x, z, r.turn, y);
        else {
          person.floor = r.floor;
          person.chat = r.pose === 'sit' && r.seed % 2 === 1;
          sit(person, { x, y, z }, r.turn);
        }
        if (r.pose === 'paddle') {
          oar = new THREE.Mesh(paddle(), material);
          oar.rotation.order = 'YXZ';
          oar.position.set(x + 0.33 * Math.sin(r.turn), y + 0.33, z + 0.33 * Math.cos(r.turn));
          person.grips = [new THREE.Vector3(), new THREE.Vector3()];
        }
        return { r, look: clothes, person, paddle: oar };
      }),
    [crew, folk, material],
  );
  const clock = useRef(0);
  useEffect(() => {
    const g = boat.current!;
    for (const m of made) {
      m.boat = g;
      if (m.paddle) g.add(m.paddle);
    }
    const leave = folk.add(made);
    return () => {
      leave();
      for (const m of made) if (m.paddle) g.remove(m.paddle);
    };
  }, [made, folk]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = (clock.current += dt);
    for (const { r, person: p, paddle: oar } of made) {
      const sd = r.seed * 1.37;
      if (oar) {
        const f = t * ((2 * Math.PI) / 1.5) + sd;
        const sweep = -0.35 * Math.cos(f);
        oar.rotation.set(0, r.turn + sweep, -0.42 * Math.sin(f));
        p.grips!.forEach((g, i) => g.set(i ? -GRIP : GRIP, 0, 0).applyEuler(oar.rotation).add(oar.position));
        p.sweep = sweep * 0.7;
        p.gaze = { yaw: 0.25 * glance(t * 0.13 + sd) - sweep * 0.3, pitch: 0 };
      } else {
        // passengers look at the houses on either side, each with a favourite bank
        const side = (r.seed >> 1) % 2 ? 1 : -1;
        p.gaze = { yaw: r.pose === 'sit' ? 0.85 * glance(t * (0.13 + (r.seed % 5) * 0.02) + sd) + 0.3 * side : 0.4 * glance(t * 0.17 + sd), pitch: 0 };
      }
      p.step(dt);
    }
  });
  return <group ref={boat} />;
}
