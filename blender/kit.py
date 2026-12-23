# Shapes as signed distance fields, meshed, and thinned out in Blender. Metres, y up, facing +z, left is +x.
import numpy as np, bpy, bmesh
from skimage.measure import marching_cubes

def V(*a): return np.array(a, float)
def ln(p): return np.sqrt((p * p).sum(-1))
def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def ell(c, r):
    c, r = V(*c), V(*r)
    def f(p):
        q = p - c; k0 = ln(q / r); k1 = ln(q / (r * r)); return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
    return f
def cone(a, b, ra, rb):
    """A limb: from a to b, thick ra at one end and rb at the other, round at both."""
    a, b = V(*a), V(*b); ba = b - a; L = (ba * ba).sum()
    def f(p):
        t = np.clip(((p - a) @ ba) / L, 0, 1); return ln(p - a - t[..., None] * ba) - (ra + (rb - ra) * t)
    return f
def path(pts, rs):
    fs = [cone(pts[i], pts[i + 1], rs[i], rs[i + 1]) for i in range(len(pts) - 1)]
    return lambda p: np.min([f(p) for f in fs], 0)
def box(c, h, r=0.01, rot=None):
    c, h = V(*c), V(*h) - r
    def f(p):
        q = p - c
        if rot is not None: q = q @ rot
        q = np.abs(q) - h; return ln(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r
    return f
def loft(rows, e=2.4):
    """Up the y axis through (y, half-width, half-depth, z) rows, smoothly."""
    from scipy.interpolate import PchipInterpolator
    R = np.array(rows, float); ys = R[:, 0]; I = PchipInterpolator(ys, R[:, 1:])
    def f(p):
        y = np.clip(p[..., 1], ys[0], ys[-1]); w, d, z = np.moveaxis(I(y), -1, 0)
        x, q = np.abs(p[..., 0]) / w, np.abs(p[..., 2] - z) / d
        k = (x ** e + q ** e) ** (1 / e); s = (k - 1) * np.minimum(w, d)
        o = np.abs(p[..., 1] - y); return np.where(o > 0, np.hypot(np.maximum(s, 0), o), s)
    return f
def ring(c, n, R, r, sx=1, sz=1):
    c = V(*c); n = V(*n) / np.linalg.norm(n)
    def f(p):
        q = p - c; h = q @ n; s = q - h[..., None] * n; s = s / V(sx, 1, sz)
        return np.hypot(ln(s) - R, h) - r
    return f
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def U(*fs, k=0.0):
    def f(p):
        d = fs[0](p)
        for g in fs[1:]: d = smin(d, g(p), k) if k else np.minimum(d, g(p))
        return d
    return f
def cut(f, g, k=0.008):  # f without g
    return lambda p: -smin(-f(p), g(p), k)
def both(f, g, k=0.008): return lambda p: -smin(-f(p), -g(p), k)
def grow(f, d): return lambda p: f(p) - (d(p) if callable(d) else d)
def plane(c, n):  # negative behind the plane
    c = V(*c); n = V(*n) / np.linalg.norm(n); return lambda p: (p - c) @ n
def mirror(f):
    def g(p):
        q = p.copy(); q[..., 0] = np.abs(q[..., 0]); return f(q)
    return g

def grad(f, p, e=0.0015):
    g = np.stack([f(p + e * np.eye(3)[i]) - f(p - e * np.eye(3)[i]) for i in range(3)], -1)
    return g / np.maximum(ln(g), 1e-9)[:, None]

def tri(f, lo, hi, vox=0.006):
    lo, hi = V(*lo), V(*hi); n = np.ceil((hi - lo) / vox).astype(int) + 1
    ax = [lo[i] + vox * np.arange(n[i]) for i in range(3)]
    G = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
    D = np.concatenate([f(s) for s in np.array_split(G, max(1, n[0] // 24))])
    v, t, _, _ = marching_cubes(D, 0, spacing=(vox,) * 3, gradient_direction='ascent')
    return v + lo, t

def thin(v, t, want):
    """Down to about `want` triangles, keeping the shape."""
    m = bpy.data.meshes.new('m'); m.from_pydata(v.tolist(), [], t.tolist()); m.validate()
    o = bpy.data.objects.new('o', m); bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    w_ = o.modifiers.new('w', 'WELD'); w_.merge_threshold = 0.0004; bpy.ops.object.modifier_apply(modifier='w')
    o.data.calc_loop_triangles(); count = len(o.data.loop_triangles)
    if count > want:
        d = o.modifiers.new('d', 'DECIMATE'); d.ratio = want / count
        bpy.ops.object.modifier_apply(modifier='d')
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=bm.faces)
    V_ = np.array([x.co[:] for x in bm.verts]); T_ = np.array([[x.index for x in f.verts] for f in bm.faces]); bm.free()
    bpy.data.objects.remove(o); return V_, T_

def solid(f, lo, hi, want, vox=0.006):
    v, t = tri(f, lo, hi, vox)
    return [finish(f, *thin(v, t, w)) for w in (want, max(40, int(want * 0.27)))]
def finish(f, v, t):
    for _ in range(2): v = v - np.clip(f(v), -0.004, 0.004)[:, None] * grad(f, v)
    n = grad(f, v)
    if hasattr(f, 'calm'): n = .3 * n + .7 * grad(f.calm, v); n /= np.linalg.norm(n, axis=1)[:, None]  # shaded as if the nose were not there
    # the way round of each triangle: outwards
    c = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); w = (c * n[t].sum(1)).sum(-1) < 0
    t[w] = t[w][:, ::-1]
    return v, n, t

def patch(outline, on, off=0.002, front=0.25, back=False):
    """A flat shape (x, y points round its middle) laid on the front of surface `on`."""
    o = np.array(outline, float); c = o.mean(0); q = np.vstack([c, (o + c) / 2, o]); k = len(o)
    z = np.full(len(q), front); p = np.column_stack([q, z])
    for _ in range(60): p[:, 2] -= on(p) * 0.8
    n = grad(on, p); p = p + n * off
    i = np.arange(k); j = (i + 1) % k
    t = np.vstack([np.column_stack([0 * i, 1 + i, 1 + j]), np.column_stack([1 + i, 1 + k + i, 1 + k + j]), np.column_stack([1 + i, 1 + k + j, 1 + j])])
    a = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); w = a[:, 2] < 0; t[w] = t[w][:, ::-1]
    return p, n, t
def oval(x, y, a, b, k=14, tilt=0):
    s = np.linspace(0, 2 * np.pi, k, endpoint=False); X, Y = a * np.cos(s), b * np.sin(s)
    return np.column_stack([x + X * np.cos(tilt) - Y * np.sin(tilt), y + X * np.sin(tilt) + Y * np.cos(tilt)])
def stroke(pts, w):
    p = np.array(pts, float); d = np.gradient(p, axis=0); n = np.column_stack([-d[:, 1], d[:, 0]]); n /= np.linalg.norm(n, axis=1)[:, None]
    w = w * np.sqrt(np.clip(1 - np.linspace(-1, 1, len(p)) ** 4, 0.12, 1))[:, None]; return np.vstack([p + n * w, (p - n * w)[::-1]])
