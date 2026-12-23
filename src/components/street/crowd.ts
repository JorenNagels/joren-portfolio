import * as THREE from 'three';

// A crowd drawn as a handful of instanced meshes: one per body part, garment or hairdo, whoever wears it.
// All skeletons live in one texture (a row per person), all colours in another, so fifty people cost about as
// many draw calls as one. The skeletons are posed by person.ts, and the gull's by gullRig.ts. The shapes are made by
// blender/people.py and blender/gull.py.

export type Bone = [name: string, parent: number, x: number, y: number, z: number];
type Head = { bones: Bone[]; parts: Record<string, [vertices: number, indices: number]> };
export type Kit = { bones: Bone[]; parts: Record<string, THREE.BufferGeometry>; dequant: THREE.Matrix4; bytes: number };

/** Reads what people.py packed: every number is stored as the step from the one before, like with like, so it zips small. */
export function unpack(buf: ArrayBuffer): Kit {
  const n = new DataView(buf).getUint32(0, true),
    h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Head;
  let V = 0,
    F = 0,
    at = 4 + n;
  for (const [v, f] of Object.values(h.parts)) {
    V += v;
    F += f;
  }
  const take = (k: number) => new Uint8Array(buf, (at += k) - k, k);
  const pl = take(V * 3),
    ph = take(V * 3),
    nr = take(V * 3),
    slot = take(V),
    bi = take(V * 4),
    bw = take(V * 3),
    il = take(F),
    ih = take(F);
  const S = 20,
    u8a = new Uint8Array(V * S),
    u16a = new Uint16Array(u8a.buffer),
    i8a = new Int8Array(u8a.buffer);
  const back = (z: number) => (z & 1 ? -(z + 1) / 2 : z / 2);
  for (let k = 0; k < 3; k++) {
    let p = 0,
      q = 0;
    for (let i = 0; i < V; i++) {
      u16a[i * 10 + k] = Math.round((p += back(pl[k * V + i] | (ph[k * V + i] << 8))) * (65535 / 4095));
      i8a[i * S + 8 + k] = Math.round((q += back(nr[k * V + i])) * (127 / 31));
      u8a[i * S + 17 + k] = bw[k * V + i] * 17;
    }
  }
  for (let i = 0; i < V; i++) {
    const o = i * S;
    u8a[o + 6] = slot[i];
    for (let k = 0; k < 4; k++) u8a[o + 12 + k] = bi[k * V + i];
    u8a[o + 16] = 255 - u8a[o + 17] - u8a[o + 18] - u8a[o + 19];
  }
  const u16 = new THREE.InterleavedBuffer(u16a, S / 2),
    u8 = new THREE.InterleavedBuffer(u8a, S),
    i8 = new THREE.InterleavedBuffer(i8a, S);
  const parts: Kit['parts'] = {};
  let v0 = 0,
    i0 = 0;
  for (const [name, [nv, ni]] of Object.entries(h.parts)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(u16, 3, 0, true));
    g.setAttribute('aSlot', new THREE.InterleavedBufferAttribute(u8, 1, 6, false));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(i8, 3, 8, true));
    g.setAttribute('skinIndex', new THREE.InterleavedBufferAttribute(u8, 4, 12, false));
    g.setAttribute('skinWeight', new THREE.InterleavedBufferAttribute(u8, 4, 16, true));
    const ix = new Uint16Array(ni);
    for (let i = 0, top = 0; i < ni; i++) {
      const f = top - (il[i0 + i] | (ih[i0 + i] << 8));
      ix[i] = f + v0;
      if (f === top) top++;
    }
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    parts[name] = g;
    v0 += nv;
    i0 += ni;
  }
  return { bones: h.bones, parts, dequant: new THREE.Matrix4().makeScale(2, 2, 2).setPosition(-1, -0.2, -1), bytes: buf.byteLength };
}

/** The people and the gull, fetched once. */
export type Kits = { people: Kit; gull: Kit };
let kits: Promise<Kits> | null = null;
export function loadKits(): Promise<Kits> {
  const get = async (name: string) => {
    const r = await fetch(`/people/${name}.bin`);
    if (!r.ok) throw new Error(`${name}.bin: ${r.status}`);
    return unpack(await unzip(await r.arrayBuffer()));
  };
  kits ??= Promise.all([get('people'), get('gull')]).then(
    ([people, gull]) => ({ people, gull }),
    (e) => {
      kits = null; // so a later try can fetch them again
      throw e;
    },
  );
  return kits;
}
/** The files are zipped already, as the host does not zip them on the way out. */
async function unzip(b: ArrayBuffer): Promise<ArrayBuffer> {
  const h = new Uint8Array(b, 0, 2);
  if (h[0] !== 0x1f || h[1] !== 0x8b) return b;
  if (typeof DecompressionStream !== 'undefined') return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const { gunzipSync } = await import('three/addons/libs/fflate.module.js'); // Safari before 16.4
  return gunzipSync(new Uint8Array(b)).slice().buffer as ArrayBuffer;
}

// three.js looks a bone up by its number alone. With many people in one texture, each instance also says whose
// row it is. Done in three's own chunk, so every pass (colour, ink normals, shadows) gets it.
let patched = false;
function patch() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk;
  C.skinning_pars_vertex = C.skinning_pars_vertex
    .replace('uniform highp sampler2D boneTexture;', 'uniform highp sampler2D boneTexture;\n#ifdef USE_INSTANCING\nattribute float aWho;\n#endif')
    .replace('int j = int( i ) * 4;', 'int j = int( i ) * 4;\n#ifdef USE_INSTANCING\nj += int( aWho + 0.5 ) * size;\n#endif');
}

const SLOTS = 16;
const ramp = (() => {
  const t = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 255, 255, 255, 255]), 2, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

/** Patterns, by the alpha of a slot's colour: 1 stripes, 2 dots, 3 checks, 4 rib. Drawn where the cloth was made, so they move with it. */
export const PATTERN = { none: 0, stripes: 1, dots: 2, checks: 3, rib: 4 } as const;

function crowdMaterial(palette: THREE.Texture) {
  const m = new THREE.MeshToonMaterial({ gradientMap: ramp });
  m.onBeforeCompile = (s) => {
    s.uniforms.tPalette = { value: palette };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSlot;\nuniform sampler2D tPalette;\nvarying vec4 vCol;\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCol = texelFetch(tPalette, ivec2(int(aSlot + 0.5), int(aWho + 0.5)), 0);\nvBind = position * 2.0 + vec3(-1.0, -0.2, -1.0);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vCol;\nvarying vec3 vBind;').replace(
      '#include <color_fragment>',
      `diffuseColor.rgb = vCol.rgb;
       int pat = int(vCol.a * 255.0 / 40.0 + 0.5);
       if (pat > 0) {
         float w = max(length(fwidth(vBind)), 1e-5);
         vec3 q = vBind; float a = 0.0, size = 0.03;
         if (pat == 1) { size = 0.024; float f = abs(fract(q.y / 0.052) - 0.5) * 0.052; a = smoothstep(-w, w, f - 0.0145) * 0.9; }
         else if (pat == 2) { size = 0.018; vec2 c = vec2(atan(q.x, q.z + 0.35) * 0.45, q.y) / 0.045; c.x += 0.5 * mod(floor(c.y), 2.0); vec2 f = (fract(c) - 0.5) * 0.045; a = 1.0 - smoothstep(-w, w, length(f) - 0.0075); }
         else if (pat == 3) { size = 0.03; float x = abs(fract(q.x / 0.075) - 0.5) * 0.075, y = abs(fract(q.y / 0.075) - 0.5) * 0.075; a = 0.32 * (smoothstep(-w, w, x - 0.026) + smoothstep(-w, w, y - 0.026)); }
         else { size = 0.01; a = 0.22 * smoothstep(0.2, 0.8, abs(fract(atan(q.x, q.z) * 11.0) - 0.5) * 2.0); }
         a *= 1.0 - smoothstep(size * 0.35, size, w);
         vec3 over = pat == 4 ? diffuseColor.rgb * 0.45 : vec3(0.88, 0.85, 0.76);
         diffuseColor.rgb = mix(diffuseColor.rgb, over, a);
       }`,
    );
  };
  return m;
}

/** What someone wears: the parts, and a colour (and pattern) for each slot. */
export type Look = { parts: string[]; colours: Record<number, [string, number?]>; size: number };

export class Crowd {
  readonly group = new THREE.Group();
  readonly bones: Float32Array;
  readonly B: number;
  readonly material: THREE.Material;
  near: number;
  drawn = { people: 0, tris: 0, calls: 0 };
  private tex: THREE.DataTexture;
  private palette: THREE.DataTexture;
  private meshes = new Map<string, { m: THREE.InstancedMesh; who: THREE.InstancedBufferAttribute; tris: number }>();
  constructor(
    readonly kit: Kit,
    readonly looks: Look[],
    near = 14,
  ) {
    patch();
    this.near = near;
    const N = looks.length,
      B = (this.B = kit.bones.length);
    this.bones = new Float32Array(N * B * 16);
    this.tex = new THREE.DataTexture(this.bones, B * 4, N, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
    const pal = new Uint8Array(N * SLOTS * 4),
      c = new THREE.Color();
    looks.forEach((l, i) => {
      for (const [slot, [hex, p]] of Object.entries(l.colours)) {
        c.set(hex).convertLinearToSRGB();
        pal.set([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), (p ?? 0) * 40], (i * SLOTS + +slot) * 4);
      }
    });
    const pt = new THREE.DataTexture(pal, SLOTS, N, THREE.RGBAFormat);
    pt.colorSpace = THREE.SRGBColorSpace;
    pt.needsUpdate = true;
    this.palette = pt;
    this.material = crowdMaterial(pt);
    const users = new Map<string, number>();
    for (const l of looks) for (const p of l.parts) for (const n of [p, p + '~']) if (kit.parts[n]) users.set(n, (users.get(n) ?? 0) + 1);
    const skeleton = { boneTexture: this.tex, update() {}, computeBoneTexture() {}, bones: [], dispose() {} };
    const I = new THREE.Matrix4();
    for (const [n, count] of users) {
      const g = kit.parts[n].clone();
      // clone() copies the vertex data; share it instead
      for (const k of Object.keys(kit.parts[n].attributes)) g.setAttribute(k, kit.parts[n].attributes[k]);
      const who = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
      who.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aWho', who);
      const m = new THREE.InstancedMesh(g, this.material, count);
      for (let i = 0; i < count; i++) m.setMatrixAt(i, I);
      Object.assign(m, { isSkinnedMesh: true, skeleton, bindMode: 'attached', bindMatrix: kit.dequant, bindMatrixInverse: I });
      m.frustumCulled = false;
      m.castShadow = true;
      this.group.add(m);
      this.meshes.set(n, { m, who, tris: g.index!.count / 3 });
    }
  }
  dispose() {
    for (const { m } of this.meshes.values()) m.dispose();
    this.palette.dispose();
    this.tex.dispose();
    this.material.dispose();
  }
  /** Says who is in view (`dist`: metres from the camera, or -1 for out of sight) and sends the poses over. */
  show(dist: ArrayLike<number>) {
    const D = this.drawn;
    D.people = D.tris = D.calls = 0;
    for (const x of this.meshes.values()) x.m.count = 0;
    this.looks.forEach((l, i) => {
      if (dist[i] < 0) return;
      D.people++;
      for (const p of l.parts) {
        const x = this.meshes.get(dist[i] > this.near ? p + '~' : p);
        if (x) x.who.array[x.m.count++] = i;
      }
    });
    for (const x of this.meshes.values()) {
      x.m.visible = x.m.count > 0;
      if (!x.m.visible) continue;
      x.who.needsUpdate = true;
      D.calls++;
      D.tris += x.tris * x.m.count;
    }
    this.tex.needsUpdate = true;
  }
}
