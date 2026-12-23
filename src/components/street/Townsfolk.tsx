'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Crowd, type Kit, type Look } from './crowd';
import type { Person } from './person';

// Everyone in the town, wherever they are (walking, on the quay, in a boat), drawn together as one crowd. The
// components that move people (People.tsx, Crew.tsx) put them on this list; each frame the list is drawn.

export type Member = {
  look: Look;
  person: Person;
  /** The boat they are in: their place is measured inside it. */
  boat?: THREE.Object3D;
  /** Anything else that moves them as a whole, such as a fall. */
  moved?: THREE.Matrix4;
  hidden?: boolean;
};

export class Folk {
  list: Member[] = [];
  /** Goes up when someone comes or goes, and the crowd has to be put together again. */
  version = 0;
  constructor(readonly kit: Kit) {}
  add(who: Member[]) {
    this.list = [...this.list, ...who];
    this.version++;
    return () => {
      this.list = this.list.filter((m) => !who.includes(m));
      this.version++;
    };
  }
}

const BEHIND = 20; // nobody this far behind the boat is ever in view
const NEAR = 14; // within this many metres of the camera people are drawn in full detail
const REACH = 5; // how far someone's shadow may fall into the picture when they are just outside it

/** Draws the list. Goes after everything that moves people or boats (priority 0) and before the picture is taken (1). */
export function FolkCrowd({ folk, near = NEAR }: { folk: Folk; near?: number }) {
  const group = useRef<THREE.Group>(null);
  const made = useRef<{ crowd: Crowd; version: number; dist: Float32Array } | null>(null);
  const tmp = useRef({ at: new THREE.Vector3(), view: new THREE.Matrix4(), frustum: new THREE.Frustum(), ball: new THREE.Sphere(undefined, REACH), on: new THREE.Matrix4() });
  const clear = () => {
    if (!made.current) return;
    group.current?.remove(made.current.crowd.group);
    made.current.crowd.dispose();
    made.current = null;
  };
  useEffect(() => clear, [folk]);

  useFrame(({ camera }) => {
    if (!group.current) return;
    if (made.current?.version !== folk.version) {
      clear();
      if (!folk.list.length) return;
      const crowd = new Crowd(folk.kit, folk.list.map((m) => m.look), near);
      group.current.add(crowd.group);
      made.current = { crowd, version: folk.version, dist: new Float32Array(folk.list.length) };
    }
    const { crowd, dist } = made.current!;
    const { at, view, frustum, ball, on } = tmp.current;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    folk.list.forEach((m, i) => {
      dist[i] = -1;
      if (m.hidden) return;
      const p = m.person;
      at.set(p.x, p.y + 0.8, p.z);
      let place = m.moved;
      if (m.boat) {
        m.boat.updateWorldMatrix(true, false);
        place = m.moved ? on.multiplyMatrices(m.boat.matrixWorld, m.moved) : m.boat.matrixWorld;
      }
      if (place) at.applyMatrix4(place);
      if (at.x < camera.position.x - BEHIND) return;
      ball.center.copy(at);
      if (!frustum.intersectsSphere(ball)) return;
      dist[i] = at.distanceTo(camera.position);
      p.write(crowd.bones, i * crowd.B * 16, place);
    });
    crowd.show(dist);
  }, 0.5);

  return <group ref={group} />;
}
