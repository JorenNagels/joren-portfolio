import * as THREE from 'three';
import type { Bone, Look } from './crowd';

// The gull. Its wings beat the way a gull's do: down stretched out, up folded at the wrist, each joint a little
// behind the one before; the body rises on the downstroke and the head stays still in the air. Standing, the wings
// are a second, folded pair, and it walks, pecks, preens, looks and calls.

const { sin, cos, PI, min, max, abs, exp } = Math;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const bump = (t: number, a: number, b: number) => (t > a && t < b ? sin(((t - a) / (b - a)) * PI) : 0);
const X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0),
  Z = new THREE.Vector3(0, 0, 1);
const qa = new THREE.Quaternion(),
  M = new THREE.Matrix4(),
  ea = new THREE.Euler();
const rot = (q: THREE.Quaternion, axis: THREE.Vector3, a: number) => q.multiply(qa.setFromAxisAngle(axis, a));

export const gullLook: Look = {
  parts: ['gull', 'folded', 'open'],
  size: 1,
  colours: { 2: ['#aeb9c2'], 3: ['#e8a93a'], 4: ['#efb02e'], 6: ['#e58a5a'], 8: ['#cf3f30'], 9: ['#24252c'], 10: ['#fbf8f0'], 11: ['#ffffff'] },
};
export type Act = 'rest' | 'peck' | 'look' | 'call' | 'preen' | 'ruffle';
export const LASTS: Record<Act, number> = { rest: 1.4, peck: 1.5, look: 2.4, call: 2.2, preen: 2.8, ruffle: 1.2 };

export class GullRig {
  pos = new THREE.Vector3();
  heading = 0;
  bank = 0;
  climb = 0;
  /** 0 standing, 1 flying. */ air = 0;
  /** How hard it beats its wings, 0 (glides) to 1; `flare`: braking to land, 0 to 1. */ effort = 0;
  flare = 0;
  /** Walking speed on the ground, m/s. */ walk = 0;
  act: Act = 'rest';
  at = 0;
  gaze = 0;
  private q: THREE.Quaternion[];
  private p: THREE.Vector3[];
  private rest: THREE.Vector3[];
  private I: Record<string, number>;
  private beat = 0;
  private power = 0;
  private stepT = 0;
  private t = 0;
  private open = 0;
  private yaw = 0;
  private pitch = 0;
  private jaw = 0;
  private sc = 1;
  constructor(
    private bones: Bone[],
    readonly size = 2.2,
  ) {
    this.rest = bones.map((b) => new THREE.Vector3(b[2], b[3], b[4]));
    this.I = Object.fromEntries(bones.map((b, i) => [b[0], i]));
    this.q = bones.map(() => new THREE.Quaternion());
    this.p = bones.map(() => new THREE.Vector3());
  }
  play(a: Act) {
    this.act = a;
    this.at = 0;
  }
  step(dt: number) {
    const { I, q, p, rest, size } = this;
    const t = (this.t += dt);
    this.at += dt;
    const ground = 1 - this.air,
      u = this.at / LASTS[this.act],
      A = this.act,
      on = ground > 0.5 ? 1 : 0;
    this.open += clamp((this.air > 0.02 ? 1 : 0) - this.open, -dt / 0.3, dt / 0.16);
    const want = max(this.effort, this.flare);
    this.power += (want - this.power) * (1 - exp(-dt * 7));
    // the beat goes faster down than up
    this.beat += dt * 2 * PI * mix(2.6, 4.4, max(this.flare, 1 - ease(this.air * 1.2) * 1)) * (1 + 0.22 * sin(this.beat));
    const f = this.beat,
      P = this.power;

    // --- standing: what the body does in each act
    let pitch = -0.1,
      headYaw = this.gaze,
      headPitch = 0,
      jaw = 0,
      crouch = 0,
      puff = 0,
      tailUp = 0,
      stretch = 0,
      tilt = 0;
    if (on) {
      if (A === 'peck') {
        const d = bump(u, 0.05, 0.42) ** 0.6 + bump(u, 0.45, 0.85) ** 0.6;
        pitch = -0.1 + 0.75 * d;
        headPitch = 0.75 * d;
        crouch = 0.015 * d;
        tailUp = 0.3 * d;
        jaw = 0.25 * (bump(u, 0.2, 0.32) + bump(u, 0.6, 0.72));
      } else if (A === 'look') {
        headYaw += 1.15 * (ease(u / 0.1) - 2 * ease((u - 0.38) / 0.1) + ease((u - 0.8) / 0.12));
        tilt = 0.35 * bump(u, 0.15, 0.4) - 0.3 * bump(u, 0.55, 0.8);
      } else if (A === 'call') {
        const c = ease(u / 0.18) * ease((1 - u) / 0.15);
        pitch = mix(-0.1, 0.12, c);
        stretch = c;
        headPitch = -0.55 * c + 0.1 * c * sin(u * 40);
        jaw = c * (0.35 + 0.3 * sin(u * 40));
      } else if (A === 'preen') {
        const c = ease(u / 0.16) * ease((1 - u) / 0.16);
        headYaw += 2.3 * c;
        headPitch = 0.45 * c + 0.1 * c * sin(u * 45);
        jaw = 0.12 * c * (1 + sin(u * 45));
        tilt = 0.2 * c;
      } else if (A === 'ruffle') {
        const c = bump(u, 0, 1);
        puff = 0.09 * c;
        pitch += 0.05 * sin(t * 48) * c;
        headYaw += 0.25 * sin(t * 42) * c;
        tailUp = 0.25 * sin(t * 40) * c;
      }
    }
    const stride = this.walk > 0.02 ? 1 : 0;
    this.stepT += ((dt * this.walk) / size) * 13;
    const st = this.stepT;
    // --- flying
    const heave = P * 0.028 * -sin(f - 0.5) * this.air;
    const root = q[0].setFromEuler(ea.set(-this.climb, this.heading, 0, 'YXZ'));
    rot(root, Z, this.bank);
    rot(root, X, mix(pitch, -0.75 * this.flare + 0.03, this.air));
    const breathe = 0.006 * sin(t * 2.6) * ground;
    this.sc = 1 + puff + breathe;
    p[0].copy(this.pos);
    p[0].y += (rest[0].y - crouch + heave + 0.006 * abs(sin(st)) * stride) * size - 0.13 * size * ease(this.air) * (1 - this.flare) * 0;
    const place = (i: number, k: number) => p[i].copy(rest[i]).sub(rest[k]).multiplyScalar(size).applyQuaternion(q[k]).add(p[k]);

    // --- the head keeps still: it undoes the body's pitch, and in walking stays behind, then catches up
    this.yaw += (headYaw - this.yaw) * (1 - exp(-dt * 16));
    this.pitch += (headPitch - this.pitch) * (1 - exp(-dt * 20));
    this.jaw += (jaw - this.jaw) * (1 - exp(-dt * 30));
    const bob = stride * 0.2 * ((st / PI) % 1 < 0.75 ? 0.5 - ((st / PI) % 1) / 0.75 : -0.5 + (((st / PI) % 1) - 0.75) * 4);
    const level = mix(0, 0.75 * this.flare, this.air);
    rot(rot(q[I.neck].copy(root), Y, this.yaw * 0.4), X, ground * (this.pitch * 0.45 + bob - stretch * 0.35) + this.air * (0.75 * (1 - this.flare) + level * 0.5));
    place(I.neck, 0);
    const lower = q[I.head].copy(q[I.neck]);
    rot(lower, Y, this.yaw * 0.6);
    rot(lower, X, ground * (this.pitch * 0.4 - bob + 0.1 + stretch * 0.1) + this.air * (-0.72 * (1 - this.flare) + level * 0.5));
    rot(lower, Z, tilt - this.bank * 0.55 * this.air);
    place(I.head, I.neck);
    rot(q[I.jaw].copy(lower), X, this.jaw);
    place(I.jaw, I.head);
    rot(rot(q[I.tail].copy(root), X, -tailUp + 0.5 * this.flare * this.air + 0.06 * sin(f + 1) * P * this.air), Z, -this.bank * 0.3);
    place(I.tail, 0);

    // --- wings
    for (const [c, s] of [
      ['l', 1],
      ['r', -1],
    ] as const) {
      const fo = I[`fold_${c}`],
        a = I[`arm_${c}`],
        b = I[`fore_${c}`],
        h = I[`hand_${c}`],
        l = I[`leg_${c}`],
        ft = I[`foot_${c}`];
      rot(q[fo].copy(root), Z, s * (0.12 * bump(u, 0, 1) * (A === 'ruffle' && on ? abs(sin(t * 40)) : 0) + 0.5 * this.open));
      place(fo, 0);
      const up = -cos(f),
        rise = max(0, sin(f)); // up while the wing goes up, 0 while it goes down
      const k = P,
        g = 1 - P,
        tuck = 1 - ease(this.open);
      const w1 = k * (0.16 + 0.62 * up) + g * (0.16 + 0.02 * sin(t * 1.7)) + this.flare * 0.25;
      const w2 = k * (-0.16 + 0.34 * -cos(f - 0.7) - 0.3 * rise) + g * -0.1;
      const w3 = k * (-0.05 + 0.42 * -cos(f - 1.35) - 0.35 * rise) + g * (-0.1 + 0.03 * sin(t * 2.3));
      const back1 = k * 0.12 * rise + tuck * 1.2,
        back2 = k * -0.25 * rise - tuck * 1.6,
        back3 = k * 0.62 * rise + g * 0.14 + tuck * 1.5;
      const tw = k * -0.22 * sin(f - 0.3) * -1; // the front edge dips on the way down
      const Qa = rot(q[a].copy(root), Z, s * w1);
      rot(Qa, Y, s * back1);
      rot(Qa, X, tw - 0.25 * this.flare);
      place(a, 0);
      const Qb = rot(q[b].copy(Qa), Z, s * w2);
      rot(Qb, Y, s * back2);
      rot(Qb, X, tw * 0.5);
      place(b, a);
      const Qh = rot(q[h].copy(Qb), Z, s * w3);
      rot(Qh, Y, s * back3);
      rot(Qh, X, tw * 0.6);
      place(h, b);
      // legs: under it on the ground, trailing in the air, out in front to land
      const g1 = st + (s > 0 ? 0 : PI),
        sw = stride * 0.5 * cos(g1),
        lift = stride * max(0, -sin(g1));
      place(l, 0);
      const Ql = q[l].setFromAxisAngle(Y, this.heading);
      const fly = ease(this.air * 1.5) * (1 - this.flare);
      if (fly > 0 || this.air > 0) Ql.slerp(root, this.air);
      rot(Ql, X, -sw + lift * 0.3 + 1.75 * fly - 0.25 * this.flare * this.air);
      place(ft, l);
      const Qf = q[ft].setFromAxisAngle(Y, this.heading + s * 0.15);
      Qf.slerp(rot(qb.copy(Ql), X, 0.9), fly);
      if (lift > 0) rot(Qf, X, lift * 0.8);
      if (this.flare > 0 && this.air > 0.3) rot(Qf, X, -0.4 * this.flare);
      if (on) {
        p[ft].y = max(p[ft].y, this.pos.y + (rest[ft].y + lift * 0.02) * size);
      }
    }
  }
  write(out: Float32Array, at: number) {
    const m = M.elements,
      w = ease(this.open);
    for (let i = 0; i < this.q.length; i++) {
      const n = this.bones[i][0];
      let s = this.size;
      if (i === 0) s *= this.sc;
      if (n.startsWith('fold')) s *= this.open > 0.55 ? 0 : this.sc * 1.0;
      if (/^(arm|fore|hand)/.test(n)) s *= this.open < 0.12 ? 0 : 0.45 + 0.55 * w;
      M.makeRotationFromQuaternion(this.q[i]);
      for (let k = 0; k < 12; k++) m[k] *= s;
      const r = this.rest[i],
        p = s === 0 ? this.p[0] : this.p[i]; // a hidden wing shrinks to a point inside the body
      m[12] = p.x - (m[0] * r.x + m[4] * r.y + m[8] * r.z);
      m[13] = p.y - (m[1] * r.x + m[5] * r.y + m[9] * r.z);
      m[14] = p.z - (m[2] * r.x + m[6] * r.y + m[10] * r.z);
      out.set(m, at + i * 16);
    }
  }
}
const qb = new THREE.Quaternion();
