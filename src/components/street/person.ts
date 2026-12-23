import * as THREE from 'three';
import { type Bone, type Look, PATTERN } from './crowd';

// How the people move. No clips: every step is worked out as it is taken. A foot lands on a spot on the ground
// and stays there until it is lifted again, whatever the body does meanwhile (slowing, turning, stopping), and
// hips, chest, arms and head follow from where the feet are in their stride.

const { sin, cos, PI, min, max, abs, hypot, atan2, acos, floor, exp } = Math;
const TAU = PI * 2;
const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const wrap = (a: number) => atan2(sin(a), cos(a));
/** Smooth wandering between -1 and 1. */
const drift = (t: number, k: number) => 0.6 * sin(t + k * 12.9) + 0.4 * sin(t * 1.73 + k * 7.1);

export function dice(seed: number) {
  let a = Math.imul(seed + 0x9e37, 0x9e3779b1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------- who they are ---------------- */
const SKIN = ['#f3cba8', '#eab98f', '#d99f76', '#b97c55', '#8c5a3c', '#6b4330', '#f6d8c0'];
const HAIR = ['#2a2224', '#3b2a22', '#5b3a26', '#8a5530', '#c08a48', '#e0b872', '#b04f2c', '#1f1f28'];
const TOPS = ['#c8493c', '#2f6f73', '#e2a63b', '#3f5f96', '#5d8a5a', '#d97a5c', '#eee3cd', '#7a5a8c', '#2f3a55', '#d98fa0', '#8fb0b8', '#46484f'];
const LOWS = ['#3d4a63', '#5a6f8c', '#6b5644', '#c7b08a', '#3a3a42', '#7c8560', '#4d5d4a'];
/** Hair that does not melt into the skin. */
const apart = (skin: string) => {
  const a = new THREE.Color(skin),
    b = new THREE.Color();
  return HAIR.filter((h) => {
    b.set(h);
    return abs(a.r - b.r) + abs(a.g - b.g) + abs(a.b - b.b) > 0.16;
  });
};
/** What someone may wear, where it matters. */
export type Wish = { wear?: readonly Wear[]; captain?: boolean; /** In a kayak: nothing below the deck. */ top?: boolean };
type Wear = 'tee' | 'sweater' | 'hoodie' | 'jacket' | 'coat' | 'dress';
export function look(seed: number, wish: Wish = {}): Look {
  const r = dice(seed),
    child = !wish.captain && dice(seed * 13 + 5)() < 0.1,
    pick = <T>(a: readonly T[]) => a[floor(r() * a.length)];
  const skin = pick(SKIN),
    old = r() < 0.18,
    hair = old && !child ? pick(['#cfcac0', '#a9a7a4', '#e8e3d8']) : pick(apart(skin));
  const top = pick(TOPS),
    bottom = pick(LOWS),
    trim = pick(TOPS.filter((c) => c !== top)),
    accent = pick(TOPS.filter((c) => c !== top && c !== trim));
  const wear: Wear = wish.captain ? 'jacket' : pick(wish.wear ?? ['tee', 'tee', 'sweater', 'sweater', 'hoodie', 'jacket', 'coat', 'coat', 'dress']);
  const fem = wear === 'dress' || r() < 0.5;
  const parts = ['head', pick(['face_a', 'face_a', 'face_b', 'face_c']), wear, wear === 'tee' || wear === 'dress' ? 'arms' : 'hands'];
  parts.push(wish.captain ? 'cap' : pick(fem ? ['hair_bob', 'hair_long', 'hair_bun', 'hair_pony', 'hair_curly', 'beanie'] : ['hair_crop', 'hair_crop', 'hair_curly', 'beanie', 'cap', 'hair_bun']));
  if (!fem && !child && r() < 0.35) parts.push('beard');
  if (r() < 0.25) parts.push('glasses');
  const low = wear === 'dress' ? 'legs' : wear === 'coat' ? 'jeans' : pick(fem ? ['trousers', 'jeans', 'skirt', 'shorts'] : ['trousers', 'jeans', 'jeans', 'shorts']);
  if (low === 'legs' || low === 'skirt') {
    const t = r() < 0.4;
    if (low === 'skirt') parts.push('skirt');
    parts.push(t && low === 'legs' ? 'tights' : 'legs', ...(t && low === 'legs' ? [] : ['socks']));
  } else {
    parts.push(low);
    if (low === 'shorts') parts.push('legs', 'socks');
  }
  const shoes = pick(['sneakers', 'sneakers', 'boots']);
  parts.push(low === 'jeans' || low === 'trousers' ? 'sneakers' : shoes); // long legs over boots would go through them
  const x = pick(['', '', '', 'backpack', 'bag', 'scarf']);
  if (x && !(x === 'scarf' && wear === 'hoodie')) parts.push(x);
  const pat =
    wear === 'tee'
      ? pick([0, 0, PATTERN.stripes])
      : wear === 'sweater'
        ? pick([0, PATTERN.stripes, PATTERN.rib])
        : wear === 'dress'
          ? pick([0, PATTERN.dots, PATTERN.dots])
          : wear === 'jacket'
            ? pick([0, PATTERN.checks])
            : 0;
  const dark = '#' + new THREE.Color(top).multiplyScalar(0.62).getHexString();
  const shoe = pick(['#f1ece0', '#c8493c', '#2f3a55', '#5b3a26', '#e2a63b', '#33333b']);
  const c = new THREE.Color(skin).lerp(new THREE.Color('#d8483a'), 0.3);
  return {
    parts: wish.top ? parts.filter((p) => !/^(legs|tights|socks|sneakers|boots|trousers|jeans|shorts|skirt|bag|backpack)$/.test(p)) : parts,
    size: child ? 0.74 : 0.94 + r() * 0.12,
    colours: {
      0: [skin],
      1: [hair],
      2: [top, pat],
      3: [wear === 'tee' ? trim : dark],
      4: [bottom],
      5: [pick(['#f1ece0', trim, '#33333b'])],
      6: [shoe],
      7: [shoe === '#f1ece0' ? '#c9a878' : '#f1ece0'],
      8: [accent],
      9: ['#1c1a22'],
      10: ['#fbf7ec'],
      11: ['#' + c.getHexString()],
      12: ['#7a2f2c'],
      13: ['#' + new THREE.Color(accent).multiplyScalar(0.55).getHexString()],
    },
  };
}

/* ---------------- how they move ---------------- */
const X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0),
  Z = new THREE.Vector3(0, 0, 1);
const qa = new THREE.Quaternion(),
  qb = new THREE.Quaternion();
const rot = (q: THREE.Quaternion, axis: THREE.Vector3, a: number) => q.multiply(qa.setFromAxisAngle(axis, a));
const A = PI / 5; // the arms are made this far out from the body

type Arm = { swing: number; out: number; twist: number; bend: number; wrist: number };
const arm = (): Arm => ({ swing: 0, out: 0.12, twist: 0, bend: 0.2, wrist: 0 });
type Foot = { x: number; z: number; yaw: number; fx: number; fz: number; fyaw: number; up: boolean; u: number; dur: number; gap: number; pitch: number; lift: number; stance: number };
export type Mood = 'stroll' | 'stand' | 'talk' | 'listen' | 'wave' | 'sit';

export class Person {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  speed = 0;
  /** What they are asked to do. */
  wantSpeed = 0;
  wantHeading = 0;
  mood: Mood = 'stand';
  /** Where to look, as a turn from straight ahead and up; null: wherever they fancy. */
  gaze: { yaw: number; pitch: number } | null = null;
  /** Sitting: talks as well, moving the hands. */
  chat = false;
  /** Sitting: how far the floor is below the seat, for feet that stand on it; 0: the legs hang free. */
  floor = 0;
  /** 0 to 1: arms and legs all over the place. */
  panic = 0;
  /** Holding something: where each hand goes (left, right), in the same space as x, y, z; and how far the chest turns with it. */
  grips: [THREE.Vector3, THREE.Vector3] | null = null;
  sweep = 0;
  readonly q: THREE.Quaternion[];
  readonly p: THREE.Vector3[];
  private rest: THREE.Vector3[];
  private I: Record<string, number>;
  private phase: number;
  private t: number;
  private turn = 0;
  private walk = 0;
  private striding = false;
  private w: Record<Mood, number> = { stroll: 0, stand: 1, talk: 0, listen: 0, wave: 0, sit: 0 };
  private feet: Foot[];
  private arms = [arm(), arm()];
  private look = { yaw: 0, pitch: 0, vy: 0, vp: 0 };
  private glance = { yaw: 0, pitch: 0, next: 0 };
  private blink = 0;
  private nextBlink = 1;
  private sway = { x: 0, vx: 0, z: 0, vz: 0 };
  private lean = 0;
  private leanV = 0;
  private was = 0;
  private hipY = 0;
  private r: () => number;
  private own: { bounce: number; swing: number; cadence: number; hip: number; slouch: number; out: number };
  constructor(
    bones: Bone[],
    readonly size: number,
    seed: number,
  ) {
    const r = (this.r = dice(seed * 7 + 3));
    this.rest = bones.map((b) => new THREE.Vector3(b[2], b[3], b[4]));
    this.I = Object.fromEntries(bones.map((b, i) => [b[0], i]));
    this.q = bones.map(() => new THREE.Quaternion());
    this.p = bones.map(() => new THREE.Vector3());
    this.phase = r();
    this.t = r() * 100;
    this.own = { bounce: 0.75 + r() * 0.6, swing: 0.75 + r() * 0.5, cadence: 0.94 + r() * 0.12, hip: 0.6 + r() * 0.8, slouch: r() * 0.06, out: 0.1 + r() * 0.07 };
    this.feet = [0, 1].map(() => ({ x: 0, z: 0, yaw: 0, fx: 0, fz: 0, fyaw: 0, up: false, u: 0, dur: 0.4, gap: 0, pitch: 0, lift: 0, stance: 0 }));
  }
  put(x: number, z: number, heading: number, y = 0) {
    Object.assign(this, { x, y, z, heading, wantHeading: heading });
    this.feet.forEach((f, i) => {
      const h = this.home(i, 0);
      Object.assign(f, { x: h.x, z: h.z, yaw: heading, up: false });
    });
  }
  /** Picks them up and sets them down further along, in mid-step. */
  shift(dx: number, dz = 0) {
    this.x += dx;
    this.z += dz;
    for (const f of this.feet) {
      f.x += dx;
      f.fx += dx;
      f.z += dz;
      f.fz += dz;
    }
  }
  /** Where a foot belongs under the body, `ahead` seconds from now. */
  private home(i: number, ahead: number, wide = 0) {
    const s = i ? -1 : 1,
      h = this.heading + this.turn * ahead,
      v = this.speed * ahead,
      hm = this.heading + this.turn * ahead * 0.5;
    const o = s * (mix(0.092, 0.062, this.walk) + wide) * this.size;
    return { x: this.x + sin(hm) * v + cos(h) * o, z: this.z + cos(hm) * v - sin(h) * o, yaw: h + s * mix(0.2, 0.07, this.walk) };
  }
  /** How far a foot is out to its own side of the other one, seen along `h`; below 0 the legs are crossed. */
  private apart(i: number, x: number, z: number, h: number) {
    const o = this.feet[1 - i];
    return (i ? -1 : 1) * ((x - o.x) * cos(h) - (z - o.z) * sin(h));
  }
  /** The speed that suits their legs, in m/s. */
  get pace() {
    return 0.98 * this.size * this.own.cadence;
  }

  step(dt: number) {
    const { size, own, w, arms, feet } = this;
    const t = (this.t += dt);
    const sit = this.mood === 'sit';
    // --- getting about
    const off = wrap(this.wantHeading - this.heading);
    // short steps in a bend, and hardly any headway until they face the way they are going
    const push = clamp(this.wantSpeed * mix(1, 0.3, ease((abs(off) - 0.25) / 0.9)) - this.speed, -1.5 * dt, 1.1 * dt);
    this.speed += push;
    const most = mix(1.7, 1.15, this.walk);
    let rate = clamp(off * 2.6, -most, most);
    // the hips only turn as far as the feet on the ground let them: less towards a foot than away from it
    if (!sit)
      feet.forEach((f, i) => {
        const on = wrap(this.heading - f.yaw) * Math.sign(rate);
        if (!f.up) rate *= ease(((rate > 0 === !i ? 0.5 : 0.8) - on) / 0.3);
      });
    this.turn += clamp(rate - this.turn, -9 * dt, 9 * dt);
    if (!sit) {
      this.heading += this.turn * dt;
      this.x += sin(this.heading) * this.speed * dt;
      this.z += cos(this.heading) * this.speed * dt;
    }
    const v = this.speed / size;
    const going = v > 0.06 || this.wantSpeed > 0.06;
    this.walk += clamp((going ? clamp(v / 0.55, 0.15, 1) : 0) - this.walk, -3.2 * dt, 3.2 * dt);
    const W = ease(this.walk);
    for (const k in w) {
      const m = k as Mood;
      w[m] += ((m === this.mood || (m === 'talk' && this.chat) ? 1 : 0) - w[m]) * (1 - exp(-dt * 4.5));
    }

    // --- feet: each swings for 40% of the stride and stands for the rest
    const stride = clamp(1.12 - 0.22 * (v - 0.9), 0.86, 1.3) / own.cadence; // seconds for two steps
    const SW = 0.4;
    if (!sit) {
      const inner = off > 0 ? 0 : 1; // the foot on the side they turn to goes first, and makes room for the other
      if (going && v > 0.12) {
        if (!this.striding) this.phase = feet[0].up ? 0.5 : feet[1].up ? 0 : inner * 0.5;
        this.striding = true;
        this.phase = (this.phase + dt / stride) % 1;
      } else this.striding = false;
      for (const i of [inner, 1 - inner]) {
        const f = feet[i];
        const ph = (this.phase + i * 0.5) % 1;
        const other = feet[1 - i];
        if (!f.up) {
          f.stance += dt;
          const h = this.home(i, 0),
            far = hypot(f.x - h.x, f.z - h.z) / size,
            twist = abs(wrap(f.yaw - h.yaw));
          const due = going && ph < SW * 0.6 && v > 0.12;
          const uneasy = !going || v <= 0.12 ? (far > 0.055 || twist > 0.3) && f.stance > 0.08 : far > 0.5;
          if ((due || uneasy) && !other.up) Object.assign(f, { up: true, u: 0, fx: f.x, fz: f.z, fyaw: f.yaw, dur: due ? (SW - ph) * stride : 0.34, gap: this.apart(i, f.x, f.z, this.heading) });
        }
        if (f.up) {
          f.u = min(1, f.u + dt / f.dur);
          // lands half a stand-time ahead of the body, so the body passes over it midway
          const ahead = (1 - f.u) * f.dur + (going ? (1 - SW) * stride * 0.5 : 0);
          const h = this.home(i, ahead);
          const e = ease(f.u);
          // never across the other leg: neither where it lands nor on the way there
          const clear = (0.118 + 0.035 * min(1, abs(this.turn))) * size,
            s = i ? -1 : 1;
          const h1 = this.heading + this.turn * ahead,
            o1 = s * max(0, clear - this.apart(i, h.x, h.z, h1));
          h.x += cos(h1) * o1;
          h.z -= sin(h1) * o1;
          f.x = mix(f.fx, h.x, e);
          f.z = mix(f.fz, h.z, e);
          const o2 = s * max(0, mix(min(f.gap, clear), clear, ease(f.u / 0.4)) - this.apart(i, f.x, f.z, this.heading));
          f.x += cos(this.heading) * o2;
          f.z -= sin(this.heading) * o2;
          f.yaw = f.fyaw + wrap(h.yaw - f.fyaw) * e;
          const long = clamp(hypot(h.x - f.fx, h.z - f.fz) / (0.6 * size));
          f.lift = sin(PI * f.u ** 0.8) * mix(0.028, 0.05, long);
          f.pitch = long * (0.95 * (1 - ease(f.u / 0.55)) * 0.85 - 0.36 * ease((f.u - 0.45) / 0.5));
          if (f.u >= 1) {
            f.up = false;
            f.stance = 0;
          }
        } else {
          // heel down first, flat, then up on the ball of the foot as the body passes over it
          const back = ((this.x - f.x) * sin(this.heading) + (this.z - f.z) * cos(this.heading)) / size;
          f.lift = 0;
          const strike = -0.36 * (1 - ease(f.stance / 0.13)) * clamp(v / 0.8);
          f.pitch = strike < -0.005 ? strike : 0.8 * ease((back - 0.1) / 0.27);
        }
      }
    }

    // --- the body over them
    const a = this.phase * TAU; // the left foot is in the middle of its swing at 0.2, the right one at 0.7
    const c1 = cos(a - 0.2 * TAU),
      c2 = cos(2 * (a - 0.2 * TAU)),
      s1 = sin(a - 0.2 * TAU);
    const idle = 1 - W;
    const shift = drift(t * 0.42, own.hip) * idle * (1 - w.sit); // weight from one leg to the other
    const breath = sin(t * 1.55);
    const acc = (this.speed - this.was) / max(dt, 1e-3);
    this.was = this.speed;
    this.leanV += (70 * (clamp(acc * 0.07, -0.1, 0.09) - this.lean) - 13 * this.leanV) * dt;
    this.lean += this.leanV * dt;
    const talk = w.talk,
      tk = t * 1.0;
    const beat = max(0, sin(tk * 2.3) * 0.6 + sin(tk * 3.7 + own.hip * 9) * 0.5); // the rhythm of what they say

    const root = rot(qb.identity(), Y, this.heading).clone();
    const hipsQ = root.clone();
    rot(hipsQ, Y, W * -0.13 * s1 * own.hip + 0.05 * shift);
    rot(hipsQ, Z, W * 0.05 * c1 * own.hip + 0.07 * shift * own.hip);
    rot(hipsQ, X, this.lean * 0.4 + W * 0.03 - w.sit * 0.12);
    const side = (W * -0.02 * c1 + 0.032 * shift) * size;
    // up over the standing leg, down as the weight goes across
    this.hipY = -0.02 * W + 0.014 * c2 * W * own.bounce - 0.011 * idle - 0.006 * abs(shift);
    const Q = this.q,
      P = this.p,
      I = this.I,
      R = this.rest;
    Q[0].copy(hipsQ);
    P[0].set(this.x + cos(this.heading) * side, this.y + (R[0].y + this.hipY) * size, this.z - sin(this.heading) * side);
    if (sit) P[0].y = this.y + 0.075 * size;
    const place = (i: number, parent: number) => P[i].copy(R[i]).sub(R[parent]).multiplyScalar(size).applyQuaternion(Q[parent]).add(P[parent]);

    // chest: against the hips, and level
    place(I.chest, 0);
    const chest = Q[I.chest].copy(root);
    const L = this.look;
    rot(chest, Y, W * 0.15 * s1 * own.swing + L.yaw * 0.24 + talk * 0.1 * drift(tk * 0.8, 2));
    if (this.sweep) rot(chest, Y, this.sweep);
    rot(chest, Z, W * -0.028 * c1 - 0.05 * shift * own.hip);
    rot(chest, X, own.slouch + this.lean + W * (0.045 + 0.014 * cos(2 * (a - 0.2 * TAU) - 0.7)) - 0.014 * breath * idle + talk * 0.03 * beat + w.sit * 0.1);

    // where to look: about, every few seconds, quickly and then still; the head leads and the chest follows
    const G = this.glance;
    if ((G.next -= dt) < 0) {
      const far = this.mood === 'talk' || this.mood === 'listen' ? 0.35 : 1;
      G.yaw = this.r() < 0.35 ? 0 : (this.r() * 2 - 1) * 0.85 * far * mix(1, 0.6, W);
      G.pitch = (this.r() - 0.45) * 0.28;
      G.next = 1.1 + this.r() * 3.2;
      if (this.r() < 0.5) this.nextBlink = 0;
    }
    const toYaw = clamp((this.gaze?.yaw ?? G.yaw) + clamp(off, -1, 1) * 0.8, -1.25, 1.25),
      toPitch = this.gaze?.pitch ?? G.pitch;
    L.vy += (62 * (toYaw - L.yaw) - 14 * L.vy) * dt;
    L.yaw += L.vy * dt;
    L.vp += (62 * (toPitch - L.pitch) - 14 * L.vp) * dt;
    L.pitch += L.vp * dt;
    place(I.head, I.chest);
    const head = Q[I.head].copy(root);
    const nod = w.listen * 0.09 * max(0, sin(t * 5.2)) * ease(sin(t * 0.9) * 3) + talk * 0.05 * beat;
    rot(head, Y, L.yaw);
    rot(head, X, -L.pitch + 0.02 + W * 0.022 * cos(2 * (a - 0.2 * TAU) - 1.4) + nod + this.lean * 0.3);
    rot(head, Z, W * 0.02 * c1 + 0.06 * drift(t * 0.5, 5) * idle - L.yaw * 0.07 + w.listen * 0.09);
    // blinking
    if ((this.nextBlink -= dt) < 0) {
      this.blink = 0.15;
      this.nextBlink = 1.6 + this.r() * 3.8;
    }
    this.blink = max(0, this.blink - dt);
    place(I.eyes, I.head);
    Q[I.eyes].copy(head);
    // hair that hangs swings after the head
    const S = this.sway,
      sx = -L.vy * 0.05 + W * 0.13 * s1,
      sz = W * 0.09 * c2 - acc * 0.05;
    S.vx += (90 * (sx - S.x) - 7 * S.vx) * dt;
    S.x += S.vx * dt;
    S.vz += (90 * (sz - S.z) - 7 * S.vz) * dt;
    S.z += S.vz * dt;
    place(I.swing, I.head);
    rot(rot(Q[I.swing].copy(head), Z, clamp(S.x, -0.5, 0.5)), X, clamp(S.z, -0.12, 0.4) + 0.5 * max(0, L.pitch));

    // --- arms: against the legs, forearm and hand trailing behind
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1,
        m = arms[i];
      const sw = s * -s1,
        lag = s * -sin(a - 0.2 * TAU - 0.55),
        lag2 = s * -sin(a - 0.2 * TAU - 1.0);
      const lead = i === (own.hip > 1 ? 1 : 0) ? 1 : 0; // the hand they talk with
      const g = talk * (lead ? 1 : 0.45 * ease(drift(tk * 0.5, 3) * 2 + 0.2)),
        gx = drift(tk * 1.9, i + 1),
        gy = drift(tk * 1.3, i + 4);
      const wv = lead * w.wave;
      const rest = 1 - max(g, wv);
      m.swing = W * (0.42 * sw + 0.04) * own.swing + idle * rest * (0.03 + 0.03 * drift(t * 0.6, i)) + g * (0.42 + 0.16 * gy + 0.12 * beat) + wv * 0.25 + w.sit * rest * 0.36;
      m.out = own.out + 0.025 * breath * idle * 0.4 + s * -0.05 * shift + g * (0.12 + 0.1 * gx) + wv * 0.95 + w.sit * 0.08;
      m.twist = -0.18 + g * (-0.25 + 0.4 * gx) + wv * 0.1 - w.sit * 0.35 * rest;
      m.bend = W * (0.3 + 0.26 * max(-0.4, lag)) * own.swing + idle * rest * 0.2 + g * (1.35 + 0.35 * gy + 0.2 * beat) + wv * 0.25 + w.sit * rest * 0.65;
      m.wrist = W * 0.16 * lag2 + g * (-0.25 + 0.35 * gx) + wv * 0;
      if (this.panic) {
        m.swing += this.panic * (1.6 + 0.9 * sin(t * 19 + i * 2));
        m.out += this.panic * (0.7 + 0.5 * sin(t * 15 + i));
      }
      const c = 'lr'[i],
        ia = I[`arm_${c}`],
        iff = I[`fore_${c}`],
        ih = I[`hand_${c}`];
      place(ia, I.chest);
      const u = Q[ia].copy(chest);
      if (this.grips) {
        // the arm reaches for what it holds, the elbow out and down
        const l1 = R[ia].distanceTo(R[iff]) * size,
          l2 = R[iff].distanceTo(R[ih]) * size,
          T = P[ia];
        vb.copy(this.grips[i]).sub(T);
        const d = clamp(vb.length(), 0.05, (l1 + l2) * 0.995);
        vb.normalize();
        const back = ve.set(-s * 0.5, 1, 0.25).applyQuaternion(chest);
        back.addScaledVector(vb, -back.dot(vb)).normalize();
        const k1 = acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)),
          k2 = acos(clamp((l2 * l2 + d * d - l1 * l1) / (2 * l2 * d), -1, 1));
        const f = Q[iff],
          h = Q[ih];
        frame(u, vb, back, -k1);
        frame(f, vb, back, k2);
        h.copy(f);
        rot(u, Z, -s * A);
        rot(f, Z, -s * A);
        rot(h, Z, -s * A);
        place(iff, ia);
        place(ih, iff);
        continue;
      }
      rot(u, X, -m.swing);
      rot(u, Z, s * m.out);
      rot(u, Y, -s * -m.twist);
      const f = Q[iff].copy(u);
      const waveSide = wv * 0.45 * sin(t * 8.5);
      rot(f, X, -m.bend);
      if (wv > 0.01) {
        rot(f, Z, s * (1.75 * wv + waveSide));
      }
      const h = Q[ih].copy(f);
      rot(h, X, -m.wrist);
      if (wv > 0.01) rot(h, Z, waveSide * 0.5 * s);
      rot(u, Z, -s * A);
      rot(f, Z, -s * A);
      rot(h, Z, -s * A);
      place(iff, ia);
      place(ih, iff);
    }

    // --- legs
    for (let i = 0; i < 2; i++) {
      const c = 'lr'[i],
        s = i ? -1 : 1,
        it = I[`thigh_${c}`],
        is = I[`shin_${c}`],
        ift = I[`foot_${c}`],
        ito = I[`toe_${c}`],
        f = feet[i];
      place(it, 0);
      if (sit) {
        const k = sin(t * (1.5 + own.hip * 0.4) + i * 2.4) * 0.22 * ease(drift(t * 0.3, 8) + 0.6);
        rot(rot(Q[it].copy(root), Y, s * 0.09), X, -1.42);
        // on a floor the shins lean out until the soles stand on it; over the water they swing
        const lean = this.floor ? acos(clamp((this.floor - 0.04 * size) / (R[is].distanceTo(R[ift]) * size), 0.3, 1)) : 0.1 + k + this.panic * 0.7 * (1 + sin(t * 17 + i * 3));
        rot(rot(Q[is].copy(root), Y, s * 0.09), X, -lean);
        place(is, it);
        rot(Q[ift].copy(Q[is]), X, this.floor ? lean : 0.32 + k * 0.5);
        place(ift, is);
        Q[ito].copy(Q[ift]);
        place(ito, ift);
        continue;
      }
      // the foot, turned about its heel or its ball, whichever is on the ground
      const ft = rot(Q[ift].identity(), Y, f.yaw);
      const flat = Q[ito].copy(ft);
      const onToe = f.pitch > 0;
      const ank = R[ift],
        piv = onToe ? 0.085 : -0.055; // along the foot, from under the ankle's column (z = 0)
      rot(ft, X, f.pitch);
      const gx = f.x + sin(f.yaw) * piv * size,
        gz = f.z + cos(f.yaw) * piv * size,
        gy = this.y + f.lift * size;
      P[ift]
        .set(0, ank.y, ank.z - piv)
        .multiplyScalar(size)
        .applyQuaternion(ft)
        .add(va.set(gx, gy, gz));
      place(ito, ift);
      if (onToe) {
        if (f.up) flat.slerp(ft, ease(f.u * 3));
      } else flat.copy(ft);
      // thigh and shin reach for the ankle, the knee going the way the foot points
      const T = P[it],
        l1 = R[it].distanceTo(R[is]) * size,
        l2 = R[is].distanceTo(R[ift]) * size;
      vb.copy(P[ift]).sub(T);
      let d = vb.length();
      const full = (l1 + l2) * 0.998;
      if (d > full) {
        P[ift].copy(T).addScaledVector(vb, full / d);
        place(ito, ift);
        vb.copy(P[ift]).sub(T);
        d = full;
      }
      vb.divideScalar(d);
      const pole = vc.set(sin(mix(this.heading, f.yaw, 0.0) + wrap(f.yaw - this.heading) * 0.5), 0, cos(this.heading + wrap(f.yaw - this.heading) * 0.5));
      const ax = vd.crossVectors(pole, vb).normalize(); // across the leg: turning about it swings the knee
      const k1 = acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)),
        k2 = acos(clamp((l2 * l2 + d * d - l1 * l1) / (2 * l2 * d), -1, 1));
      const fwd = ve.crossVectors(vb, ax).normalize(); // forward, square to the leg
      frame(Q[it], vb, fwd, k1);
      frame(Q[is], vb, fwd, -k2);
      place(is, it);
    }
  }
  /** Writes the bones where the crowd draws them from. `on`: what carries them along, such as a boat. */
  write(out: Float32Array, at: number, on?: THREE.Matrix4) {
    const s = this.size,
      m = M.elements;
    for (let i = 0; i < this.q.length; i++) {
      M.makeRotationFromQuaternion(this.q[i]);
      for (let k = 0; k < 12; k++) m[k] *= s;
      if (i === this.I.eyes && this.blink > 0) {
        const k = max(0.08, abs(this.blink / 0.075 - 1));
        m[4] *= k;
        m[5] *= k;
        m[6] *= k;
      }
      const r = this.rest[i],
        p = this.p[i];
      m[12] = p.x - (m[0] * r.x + m[4] * r.y + m[8] * r.z);
      m[13] = p.y - (m[1] * r.x + m[5] * r.y + m[9] * r.z);
      m[14] = p.z - (m[2] * r.x + m[6] * r.y + m[10] * r.z);
      if (on) M.premultiply(on);
      out.set(m, at + i * 16);
    }
  }
}
const M = new THREE.Matrix4(),
  va = new THREE.Vector3(),
  vb = new THREE.Vector3(),
  vc = new THREE.Vector3(),
  vd = new THREE.Vector3(),
  ve = new THREE.Vector3(),
  vy = new THREE.Vector3(),
  vz = new THREE.Vector3(),
  vx = new THREE.Vector3();
/** A bone that hangs down in the rest pose, laid along `dir` turned `k` towards `fwd`. */
function frame(q: THREE.Quaternion, dir: THREE.Vector3, fwd: THREE.Vector3, k: number) {
  vy.copy(dir).multiplyScalar(-cos(k)).addScaledVector(fwd, -sin(k));
  vz.copy(fwd).multiplyScalar(cos(k)).addScaledVector(dir, -sin(k));
  vx.crossVectors(vy, vz);
  q.setFromRotationMatrix(M.makeBasis(vx, vy, vz));
}
