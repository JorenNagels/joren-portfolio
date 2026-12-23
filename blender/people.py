# The people: every body part, garment, hairdo and thing they carry, on one small skeleton.
#   pip install bpy numpy scikit-image
#   python blender/people.py public/people/people.bin
import sys, os, json, struct; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

BONES = ['hips', 'chest', 'head', 'eyes', 'swing'] + [f'{b}_{c}' for c in 'lr' for b in ('arm', 'fore', 'hand', 'thigh', 'shin', 'foot', 'toe')]
B = {n: i for i, n in enumerate(BONES)}
A = np.radians(36); D = V(np.sin(A), -np.cos(A), 0)
S = V(.15, 1.135, -.012); LU, LF = .215, .195
E, W = S + D * LU, S + D * (LU + LF)
LX = .083; HIP, KNEE, ANK = .77, .43, .085
JOINT = {'hips': (0, .8, 0), 'chest': (0, .93, -.005), 'head': (0, 1.235, -.012), 'eyes': (0, 1.405, .1), 'swing': (0, 1.44, -.16)}
for c, s in (('l', 1), ('r', -1)):
    m = lambda q: (s * q[0], q[1], q[2])
    JOINT |= {f'arm_{c}': m(S), f'fore_{c}': m(E), f'hand_{c}': m(W), f'thigh_{c}': (s * LX, HIP, 0), f'shin_{c}': (s * LX, KNEE, .004), f'foot_{c}': (s * LX, ANK, -.012), f'toe_{c}': (s * LX, .03, .085)}
PARENT = {'hips': None, 'chest': 'hips', 'head': 'chest', 'eyes': 'head', 'swing': 'head'}
for c in 'lr': PARENT |= {f'arm_{c}': 'chest', f'fore_{c}': f'arm_{c}', f'hand_{c}': f'fore_{c}', f'thigh_{c}': 'hips', f'shin_{c}': f'thigh_{c}', f'foot_{c}': f'shin_{c}', f'toe_{c}': f'foot_{c}'}
SLOT = dict(skin=0, hair=1, top=2, trim=3, bottom=4, sock=5, shoe=6, sole=7, accent=8, ink=9, white=10, blush=11, mouth=12, strap=13)

# ---------------- weights ----------------
def rig(p, legs=True, arms=True, skirt=None):
    n = len(p); w = np.zeros((n, len(BONES))); x, y, z = p.T
    chest = step(.84, 1.0, y); hips = 1 - chest; w[:, 0], w[:, 1] = hips, chest
    if skirt:  # hangs from the hips, follows the legs further down
        t = .85 * step(.80, .60, y); l = step(-.09, .09, x)
        w *= (1 - t)[:, None]; w[:, B['thigh_l']] += t * l; w[:, B['thigh_r']] += t * (1 - l)
    elif legs:
        t = step(.80, .69, y); l = step(-.02, .02, x)
        k = step(KNEE + .045, KNEE - .045, y); f = step(.125, .075, y); toe = step(.07, .1, z) * f
        w *= (1 - t)[:, None]
        for c, s in (('l', l), ('r', 1 - l)):
            w[:, B[f'thigh_{c}']] += t * s * (1 - k); w[:, B[f'shin_{c}']] += t * s * k * (1 - f)
            w[:, B[f'foot_{c}']] += t * s * f * (1 - toe / np.maximum(f, 1e-6)); w[:, B[f'toe_{c}']] += t * s * toe
    if arms:
        for c, s in (('l', 1), ('r', -1)):
            q = p * V(s, 1, 1) - S; t = q @ D; r = ln(q - t[:, None] * D)
            a = step(-.035, .055, t) * step(.09, .062, r) * (p[:, 0] * s > .07)
            e = step(LU - .035, LU + .035, t); h = step(LU + LF - .012, LU + LF + .012, t)
            w *= (1 - a)[:, None]
            w[:, B[f'arm_{c}']] += a * (1 - e); w[:, B[f'fore_{c}']] += a * e * (1 - h); w[:, B[f'hand_{c}']] += a * h
    return w
def only(b): return lambda p: np.eye(len(BONES))[np.full(len(p), B[b])]
def headw(p):
    w = np.zeros((len(p), len(BONES))); t = step(1.2, 1.25, p[:, 1]); w[:, 1] = 1 - t; w[:, 2] = t; return w

# ---------------- the body underneath ----------------
torso = loft([(.70, .128, .098, -.004), (.78, .146, .108, -.006), (.86, .138, .1, -.002), (.95, .133, .098, .002), (1.04, .142, .103, .004), (1.115, .136, .095, 0), (1.165, .1, .076, -.004), (1.205, .06, .056, -.01)])
def arm(a, b, c, z=0): return mirror(path([S, E, W], [a, b, c]))
skin_arm = arm(.042, .036, .027)
leg = mirror(path([(LX, .72, 0), (LX, KNEE, .006), (LX, .3, -.006), (LX, .06, -.01)], [.066, .048, .048, .034]))
skull = U(ell((0, 1.445, -.014), (.15, .152, .152)), ell((0, 1.335, .022), (.112, .093, .108)), k=.075)
nose = ell((0, 1.374, .143), (.02, .017, .022))
ears = mirror(ell((.15, 1.39, -.012), (.02, .036, .026)))
face = U(skull, nose, k=.03)
neck = cone((0, 1.14, -.016), (0, 1.30, -.012), .047, .046)

P = {}
def part(name, *pieces): P[name] = pieces
JOBS = []
def pc(*a, **k): JOBS.append((a, k)); return len(JOBS) - 1  # worked out later, all at once
def make(i):
    (f, lo, hi, n, slot, w, *vox), _ = JOBS[i]
    return [m + (slot, w(m[0])) for m in solid(f, lo, hi, n, *vox)]
def build(P):
    from multiprocessing import get_context
    with get_context('fork').Pool(4) as pool: done = pool.map(make, range(len(JOBS)), chunksize=1)
    out = {}
    for name, pcs in P.items():
        for far in (0, 1):
            got = [done[p][far] if isinstance(p, int) else p[:4] + (p[4](p[0]),) for p in pcs]
            if far: got = [g for g in got if len(g[0]) > 24 or name.startswith('face')]
            if not (far and name == 'glasses'): out[name + '~' * far] = got
    return out

FULL = ((-.55, 0, -.3), (.55, 1.75, .3))
up = ((-.5, .5, -.25), (.5, 1.32, .25)); low = ((-.27, -.02, -.25), (.27, .95, .28)); hd = ((-.26, 1.1, -.36), (.26, 1.76, .3))
headf = U(face, ears, neck, k=.014); headf.calm = U(skull, ears, neck, k=.014)
part('head', pc(headf, *hd, 760, 'skin', headw))
# ---------------- the face: flat shapes laid on the head ----------------
def flat(o, slot, bone='head', off=.0016): return patch(o, face, off) + (slot, only(bone))
eyes = []
for s in (1, -1):
    eyes += [flat(oval(s * .058, 1.405, .0165, .0245, 16), 'ink', 'eyes', .0022), flat(oval(s * .058 + .005, 1.414, .0055, .0065, 8), 'white', 'eyes', .0036)]
cheeks = [flat(oval(s * .092, 1.358, .021, .014, 12), 'blush', off=.0012) for s in (1, -1)]
def brows(tilt, dy=0): return [flat(stroke([(s * (.036 + .042 * t), 1.45 + dy + .010 * np.sin(np.pi * t * .8) + tilt * t) for t in np.linspace(0, 1, 6)], .0048), 'hair', off=.002) for s in (1, -1)]
part('face_a', *eyes, *cheeks, *brows(-.004), flat(stroke([(x, 1.322 + 9 * x * x) for x in np.linspace(-.03, .03, 9)], .0036), 'mouth'))
part('face_b', *eyes, *cheeks, *brows(.002, .004), flat([(x, 1.332) for x in np.linspace(-.028, .028, 7)] + [(.028 * np.cos(a), 1.332 - .024 * np.sin(a)) for a in np.linspace(.35, np.pi - .35, 7)], 'mouth'))
part('face_c', *eyes, *brows(.0, -.002), flat(stroke([(x, 1.326 + .12 * x) for x in np.linspace(-.021, .021, 7)], .0036), 'mouth'))
part('glasses', *[pc(ring((s * .06, 1.402, .158), (s * .28, 0, 1), .034, .0042), (-.12, 1.35, .08), (.12, 1.46, .2), 200, 'ink', only('head'), .0028) for s in (1, -1)][:0],
     pc(mirror(U(ring((.06, 1.402, .152), (.3, 0, 1), .034, .0042), cone((.0, 1.408, .168), (.027, 1.406, .162), .0036, .0036), cone((.092, 1.408, .14), (.152, 1.405, .0), .0036, .0036))), (-.18, 1.35, -.02), (.18, 1.46, .2), 620, 'ink', only('head'), .0028))
beardline = lambda p: p[..., 1] - (1.309 + 1.05 * np.maximum(np.abs(p[..., 0]) - .045, 0) + .12 * np.maximum(.1 - p[..., 2], 0))
beard = U(both(grow(skull, .012), beardline, .01), both(grow(skull, .009), mirror(cone((.006, 1.348, .13), (.036, 1.338, .115), .012, .008)), .002), k=.004)
part('beard', pc(cut(beard, plane((0, 1.2, -.02), (0, 0, 1)), .006), *hd, 320, 'hair', only('head')))

# ---------------- hands ----------------
def hands():
    # built hanging along the arm, thumb forwards
    x = V(D[1], -D[0], 0) * -1  # across the palm's thickness, away from the body
    P0 = W + D * .0
    pt = lambda a, z, o=0: tuple(P0 + D * a + V(0, 0, z) + x * o)
    fs = [cone(pt(-.03, 0), pt(.018, 0), .026, .024)]
    palm = U(cone(pt(.03, -.014), pt(.062, -.018), .019, .017), cone(pt(.03, .014), pt(.062, .016), .019, .017), k=.012)
    fing = [path([pt(.066, z), pt(.066 + l * .5, z * 1.03, -.004), pt(.066 + l, z * 1.0, -.013)], [.0125, .0118, .0102]) for z, l in ((.027, .044), (.0095, .053), (-.0085, .049), (-.026, .036))]
    th = path([pt(.022, .02), pt(.045, .043, -.006), pt(.07, .05, -.012)], [.014, .0125, .0108])
    return mirror(U(U(fs[0], palm, k=.018), U(*fing, k=.009), th, k=.013))
H = hands()
hand_box = ((-.52, .55, -.09), (.52, 1.22, .1))
part('hands', pc(H, *hand_box, 640, 'skin', rig, .0042))
part('arms', pc(U(H, skin_arm, k=.012), *hand_box, 900, 'skin', rig, .0045))

# ---------------- legs, socks, shoes ----------------
part('legs', pc(both(both(leg, plane((0, .66, 0), (0, 1, 0))), plane((0, .15, 0), (0, -1, 0))), *low, 380, 'skin', rig))
part('tights', pc(both(grow(leg, .003), plane((0, .66, 0), (0, 1, 0))), *low, 420, 'bottom', rig))
part('socks', pc(both(both(U(grow(leg, .009), mirror(cone((LX, .176, -.006), (LX, .196, -.006), .047, .048)), k=.006), plane((0, .2, 0), (0, 1, 0)), .005), plane((0, .06, 0), (0, -1, 0))), *low, 340, 'sock', rig))
foot_ = [ell((LX + .009, .047, .108), (.046, .037, .06)), cone((LX + .005, .058, .06), (LX, .08, .004), .034, .04), ell((LX, .056, -.022), (.04, .05, .05))]
upper = mirror(U(*foot_, k=.035))
floor = plane((0, .02, 0), (0, -1, 0))
outline = grow(mirror(U(ell((LX + .009, .05, .108), (.046, .2, .06)), ell((LX + .003, .05, .04), (.036, .2, .07)), ell((LX, .05, -.022), (.04, .2, .05)), k=.03)), .007)
def slab(y0, y1, heel):  # a sole: rounded edges, a step up to the heel underneath, the toe turned up a little
    lift = lambda p: y0 + .012 * step(.12, .18, p[..., 2]) - p[..., 1]
    whole = both(both(outline, plane((0, y1, 0), (0, 1, 0)), .006), lift, .006)
    return cut(whole, box((0, y0 - .02 + heel, .022), (.3, .02, .03), .008), .005)
def collar_(y, r0, t): return mirror(ring((LX, y, -.016), (0, 1, .16), r0, t, 1, 1.05))
shaft = mirror(cone((LX, .075, -.014), (LX, .106, -.016), .042, .043))
sneaker = both(U(U(upper, shaft, k=.03), collar_(.108, .038, .0105), k=.008), both(floor, plane((0, .124, 0), (0, 1, 0))), .004)
def on_top(f, z, w, h): return mirror(both(grow(f, h), box((LX + .006, .1, z), (w, .06, .0055), .003), .003))
toecap = mirror(both(both(grow(U(*foot_, k=.035), .004), plane((0, .06, .15), (0, .35, -1))), plane((0, .024, 0), (0, -1, 0)), .003))
part('sneakers', pc(sneaker, *low, 620, 'shoe', rig, .005), pc(slab(0, .034, .009), *low, 420, 'sole', rig, .0045), pc(toecap, *low, 150, 'sole', rig, .0045), *[pc(on_top(sneaker, z, .021 - .002 * i, .006), (-.15, .04, 0), (.15, .15, .15), 64, 'white', rig, .004) for i, z in enumerate((.044, .064, .084))])
boot = both(U(U(upper, mirror(cone((LX, .08, -.012), (LX, .17, -.008), .05, .059)), k=.022), collar_(.176, .054, .009), k=.006), both(floor, plane((0, .19, 0), (0, 1, 0))), .004)
part('boots', pc(boot, *low, 640, 'shoe', rig, .005), pc(slab(0, .036, .016), *low, 420, 'sole', rig, .0045))

# ---------------- below the waist ----------------
seat = both(grow(torso, .008), plane((0, .9, 0), (0, 1, 0)))
def trousers(top, knee, hem): return both(U(seat, mirror(path([(LX + .002, .735, 0), (LX, KNEE, .004), (LX, .10, -.008)], [top, knee, hem])), k=.03), plane((0, .085, 0), (0, -1, 0)), .008)
part('trousers', pc(trousers(.078, .063, .057), *low, 900, 'bottom', rig))
part('jeans', pc(U(trousers(.075, .057, .05)), *low, 800, 'bottom', rig), pc(mirror(both(cone((LX, .16, -.008), (LX, .09, -.008), .059, .059), both(plane((0, .135, 0), (0, 1, 0)), plane((0, .085, 0), (0, -1, 0))), .005)), *low, 200, 'trim', rig))
part('shorts', pc(both(U(seat, mirror(cone((LX + .004, .735, 0), (LX + .008, .4, .004), .079, .083)), k=.03), plane((0, .47, 0), (0, -1, 0)), .008), *low, 620, 'bottom', rig))
sk = lambda p: rig(p, arms=False, skirt=1)
def hollow(f, top=.67, t=.016): return cut(f, both(grow(f, -t), plane((0, top, 0), (0, 1, 0)), .02), .004)  # open at the hem, as cloth is
def bell(rows, k=0):  # with soft folds towards the hem
    f = loft(rows, 2.1); y0 = rows[0][0]
    return lambda p: f(p) - k * step(.75, y0, p[..., 1]) * np.cos(np.arctan2(p[..., 0], p[..., 2]) * 10)
part('skirt', pc(both(hollow(bell([(.40, .235, .203, 0), (.6, .196, .162, 0), (.74, .163, .125, -.002), (.84, .144, .106, 0), (.9, .14, .102, 0)], .007)), plane((0, .49, 0), (0, -1, 0)), .004), *low, 960, 'bottom', sk))

# ---------------- tops ----------------
def sleeve(a, b, c, to): return mirror(both(path([S, E, W], [a, b, c]), plane(S + D * to, D), .007))
def shirt(g, hem, sl, k=.028, flare=.0): return both(U(both(grow(torso, lambda p: g + flare * step(.95, hem, p[..., 1])), both(plane((0, hem, 0), (0, -1, 0)), plane((0, 1.2, 0), (0, 1, .1)), .008), .008), sl, k=k), lambda p: p[..., 1] * 0 - 1)
LONG = LU + LF - .012
collar = lambda r, t, slot='trim', y=1.193: pc(ring((0, y, -.012), (0, 1, .12), r, t, 1, .95), (-.12, 1.1, -.14), (.12, 1.3, .12), 180, slot, rig, .005)
def cuffs(r, t, slot, at): return pc(mirror(both(cone(S + D * (at - .03), S + D * (at + .02), r, r), both(plane(S + D * (at + .004), D), plane(S + D * (at - .024), -D)), .005)), *up, 130, slot, rig, .005)
def band(g, y0, y1, slot, flare=0): return pc(both(grow(torso, g), both(plane((0, y0, 0), (0, -1, 0)), plane((0, y1, 0), (0, 1, 0))), .007), *up, 170, slot, rig, .006)
part('tee', pc(shirt(.015, .765, sleeve(.054, .06, .058, .15), flare=.008), *up, 760, 'top', rig), collar(.053, .009))
part('sweater', pc(shirt(.02, .775, sleeve(.053, .053, .045, LONG), flare=.004), *up, 960, 'top', rig), collar(.055, .014, 'trim'), cuffs(.044, 0, 'trim', LONG), band(.022, .752, .792, 'trim'))
hood = U(both(ell((0, 1.185, -.085), (.12, .07, .072)), plane((0, 1.1, 0), (0, -1, 0))), ring((0, 1.19, -.02), (0, 1, .25), .072, .024), k=.03)
part('hoodie', pc(shirt(.024, .775, sleeve(.057, .057, .049, LONG)), *up, 900, 'top', rig), pc(hood, (-.2, 1.05, -.2), (.2, 1.32, .14), 320, 'top', rig), cuffs(.047, 0, 'trim', LONG), band(.026, .748, .79, 'trim'),
     pc(both(grow(torso, .034), box((0, .865, .1), (.085, .055, .08), .02)), *up, 120, 'trim', rig),
     pc(mirror(cone((.026, 1.155, .108), (.03, 1.06, .136), .0045, .0045)), (-.06, 1.02, .06), (.06, 1.2, .17), 60, 'white', rig, .004))
def opened(f, half, y=.5): return cut(f, lambda p: np.abs(p[..., 0]) - (half + .05 * step(1.0, 1.2, p[..., 1])) + 10 * (p[..., 2] < 0), .008)
def lapel(g): return pc(mirror(both(grow(torso, g), box((.044, 1.125, .09), (.021, .072, .09), .008, np.array([[.92, .39, 0], [-.39, .92, 0], [0, 0, 1.]]))) ), *up, 160, 'trim', rig, .005)
part('jacket', pc(opened(shirt(.028, .76, sleeve(.058, .057, .051, LONG), flare=.006), .03), *up, 1050, 'top', rig), pc(shirt(.012, .745, lambda p: ln(p - V(0, 1, 0)) - .02), *up, 260, 'white', rig), collar(.062, .019, 'top'), collar(.05, .009, 'white', 1.2), lapel(.036),
     pc(mirror(both(grow(torso, .034), box((.095, .85, .09), (.034, .007, .08), .003))), *up, 60, 'trim', rig, .005))
coat_rows = [(.36, .228, .187, -.004), (.6, .19, .152, -.003), (.76, .172, .136, -.003), (.88, .158, .122, 0), (.95, .154, .118, .002), (1.04, .164, .124, .004), (1.12, .163, .116, 0), (1.17, .134, .098, -.004), (1.21, .08, .072, -.01)]
def coatw(p):
    a, b = rig(p, legs=False), rig(p, arms=False, skirt=1); t = step(.86, .80, p[:, 1]) * (1 - a[:, [i for i, n in enumerate(BONES) if n[:3] in ('arm', 'for', 'han')]].sum(1)); t = t[:, None]; return a * (1 - t) + b * t
coat_in = grow(loft(coat_rows), -.007)
cb = ((-.5, .42, -.25), (.5, 1.32, .25))
part('coat', pc(cut(U(both(hollow(loft(coat_rows)), plane((0, .46, 0), (0, -1, 0)), .004), sleeve(.059, .058, .054, LONG), k=.026), both(box((0, .7, .2), (.006, .52, .12), .002), lambda p: -coat_in(p), .002), .006), *cb, 1450, 'top', coatw), collar(.066, .024, 'trim'), lapel(.042),
     *[pc(U(*[ell((x, y, .13), (.011, .011, .012)) for x in (-.035, .035) for y in (.99, .9)]), (-.06, .8, .1), (.06, 1.05, .16), 110, 'trim', rig, .004)],
     pc(mirror(both(grow(loft(coat_rows), .008), box((.105, .76, .09), (.04, .013, .1), .005))), *cb, 90, 'trim', coatw, .005), cuffs(.058, 0, 'trim', LONG))
dress_rows = [(.36, .243, .213, 0), (.58, .196, .165, 0), (.74, .163, .13, 0), (.86, .142, .108, 0), (.93, .138, .104, .002), (1.04, .15, .11, .004), (1.12, .15, .103, 0), (1.17, .12, .086, -.004), (1.21, .064, .06, -.01)]
part('dress', pc(U(both(hollow(bell(dress_rows, .008)), plane((0, .46, 0), (0, -1, 0)), .004), sleeve(.054, .061, .058, .115), k=.024), *cb, 1400, 'top', coatw), collar(.054, .01), pc(both(grow(loft(dress_rows, 2.1), .006), both(plane((0, .905, 0), (0, -1, 0)), plane((0, .935, 0), (0, 1, 0))), .005), *up, 150, 'trim', rig))

# ---------------- hair ----------------
cap = lambda g: grow(U(ell((0, 1.45, -.02), (.153, .155, .157)), ell((0, 1.36, -.045), (.13, .12, .11)), k=.06), g)
def lock(pts, r0, r1): return path(pts, np.linspace(r0, r1, len(pts)))
def around(a, el, r=.168, c=(0, 1.45, -.02)):  # a point round the head: a=0 front, + to the left; el up
    a, el = np.radians(a), np.radians(el); return (c[0] + r * np.sin(a) * np.cos(el), c[1] + r * np.sin(el), c[2] + r * np.cos(a) * np.cos(el))
openface = lambda y=1.475, w=.128: lambda p: smin(ell((0, 1.375, .19), (w, y - 1.375, .185))(p), ell((0, 1.33, .13), (w + .03, .09, .13))(p), .03)
nape = plane((0, 1.315, 0), (0, -1, .25))
hw = only('head')
# short, swept to one side in heavy locks
sweep = [lock([around(-60 + 24 * i, 66 - 3 * abs(i - 2), .165), around(-38 + 25 * i, 42, .185), around(-14 + 23 * i, 20 + 2 * i, .182)], .042, .017) for i in range(5)]
cheek = lambda p: np.maximum(ell((0, 1.29, .1), (.24, .135, .125))(p), -1)
crop = U(cut(both(cut(cap(.014), openface(1.50), .02), nape, .012), cheek, .012), *sweep, k=.012)
part('hair_crop', pc(cut(crop, mirror(ell((.165, 1.385, -.005), (.04, .042, .036))), .01), *hd, 860, 'hair', hw, .0055))
# curls: a cloud of balls
g = np.arange(46) + .5; ph = np.arccos(1 - 1.35 * g / 46); th = np.pi * (1 + 5 ** .5) * g
curls = [ell((.165 * np.cos(t) * np.sin(q), 1.462 + .165 * np.cos(q), -.028 + .165 * np.sin(t) * np.sin(q)), (.045,) * 3) for q, t in zip(ph, th) if not (np.sin(t) * np.sin(q) > .4 and np.cos(q) < .42) and not (np.sin(t) * np.sin(q) > 0 and np.cos(q) < 0)]
part('hair_curly', pc(U(cut(both(cut(cap(.012), openface(1.5), .02), nape, .012), cheek, .012), *curls, k=.012), *hd, 1000, 'hair', hw, .006))
# bob: a smooth bell with a fringe
bell_h = both(U(ell((0, 1.455, -.02), (.178, .172, .178)), loft([(1.262, .165, .13, -.05), (1.3, .176, .15, -.045), (1.4, .18, .17, -.03), (1.47, .172, .165, -.02)], 2.1), k=.03), plane((0, 1.275, 0), (0, -1, -.12)), .014)
fringe = [lock([around(-52 + 21 * i, 60, .16), around(-48 + 19 * i, 36, .183), around(-44 + 17.6 * i, 13, .178)], .036, .021) for i in range(6)]
part('hair_bob', pc(U(cut(bell_h, U(ell((0, 1.355, .2), (.118, .125, .2)), box((0, 1.2, .1), (.1, .15, .12), .02), k=.02), .014), *fringe, k=.009), *hd, 820, 'hair', hw, .0055))
# long: the same crown, parted, falling down the back
longb = loft([(1.03, .1, .04, -.13), (1.12, .135, .055, -.128), (1.24, .155, .085, -.095), (1.36, .17, .13, -.05), (1.45, .165, .15, -.03)], 2.1)
part_l = [lock([(s * .012 - .02, 1.612, .02), (s * .085 - .012, 1.565, .118), (s * .142, 1.475, .092), (s * .155, 1.37, .055), (s * .148, 1.27, .03), (s * .135, 1.18, .02)], .03, .02) for s in (1, -1)]
def longw(p):
    w = np.zeros((len(p), len(BONES))); t = .8 * step(1.32, 1.1, p[:, 1]) * step(.06, -.02, p[:, 2]); w[:, 2] = 1 - t; w[:, 4] = t; return w
hl = ((-.26, .98, -.36), (.26, 1.76, .3))
part('hair_long', pc(U(cut(U(cap(.02), longb, k=.03), openface(1.54, .125), .016), *part_l, k=.012), *hl, 940, 'hair', longw, .006))
pulled = cut(both(cut(cap(.013), openface(1.525, .124), .018), plane((0, 1.33, 0), (0, -1, .5)), .012), cheek, .012)
def over(p, q, r, n=5, c=V(0, 1.45, -.02)):  # from one point to another, following the round of the head
    a, b = np.array(p) - c, np.array(q) - c; out = []
    for t in np.linspace(0, 1, n): d = a * (1 - t) + b * t; out.append(tuple(c + d / ln(d) * r))
    return out
strands = [lock(over(around(-66 + 33 * i, 33 + 9 * (2 - abs(i - 2))), around(-66 + 33 * i, 66), .163, 4) + over(around(-66 + 33 * i, 66), around(180, 62), .163, 4)[1:], .02, .02) for i in range(5)]
earhole = mirror(ell((.165, 1.385, -.005), (.04, .042, .036)))
part('hair_bun', pc(cut(U(pulled, *strands, k=.012), earhole, .01), *hd, 900, 'hair', hw, .0055), pc(U(ell((0, 1.63, -.1), (.066, .06, .064)), ring((0, 1.632, -.1), (.3, 1, -.4), .045, .022), k=.01), *hd, 260, 'hair', hw), pc(ring((0, 1.59, -.077), (0, 1, -.55), .04, .013), *hd, 110, 'accent', hw))
def tailw(p):
    w = np.zeros((len(p), len(BONES))); t = step(1.47, 1.40, p[:, 1]); w[:, 2] = 1 - t; w[:, 4] = t; return w
part('hair_pony', pc(cut(U(pulled, *strands, k=.012), earhole, .01), *hd, 900, 'hair', hw, .0055), pc(U(lock([(0, 1.48, -.18), (0, 1.47, -.25), (0, 1.37, -.275), (0, 1.25, -.25), (0, 1.18, -.23)], .036, .012), lock([(.012, 1.46, -.2), (.018, 1.38, -.252), (.015, 1.28, -.235)], .034, .02), k=.012), (-.1, 1.1, -.36), (.1, 1.56, -.1), 320, 'hair', tailw), pc(ring((0, 1.482, -.182), (0, .25, -1), .03, .012), *hd, 110, 'accent', hw))
# hats, with a rim of hair under them
under = both(cut(both(cut(cap(.01), openface(1.55, .12), .02), nape, .012), cheek, .012), plane((0, 1.50, 0), (0, 1, 0)))
uh = pc(cut(under, earhole, .01), *hd, 300, 'hair', hw)
bean = both(ell((0, 1.475, -.02), (.18, .185, .182)), plane((0, 1.46, 0), (0, -1, .18)), .01)
ribs = lambda p: bean(p) - .0025 * np.cos(np.arctan2(p[..., 0], p[..., 2] + .02) * 22) * step(1.66, 1.55, p[..., 1])
part('beanie', uh, pc(bean, *hd, 380, 'accent', hw), pc(both(grow(ell((0, 1.475, -.02), (.18, .185, .182)), .014), both(plane((0, 1.455, 0), (0, -1, .18)), plane((0, 1.52, 0), (0, 1, -.18))), .012), *hd, 260, 'trim', hw), pc(ell((0, 1.675, -.025), (.038,) * 3), *hd, 90, 'trim', hw))
crown = both(ell((0, 1.475, -.02), (.172, .165, .176)), plane((0, 1.485, 0), (0, -1, 0)), .01)
peak = both(ell((0, 1.488, .125), (.112, .021, .125)), plane((0, 0, .1), (0, 0, -1)))
part('cap', uh, pc(crown, *hd, 340, 'accent', hw), pc(cut(peak, ell((0, 1.462, .1), (.11, .024, .13)), .004), *hd, 200, 'trim', hw, .005), pc(ell((0, 1.642, -.02), (.014, .008, .014)), *hd, 24, 'trim', hw, .004))

# ---------------- things ----------------
wr = lambda p: rig(p, legs=False, arms=False)
part('backpack', pc(U(box((0, 1.0, -.175), (.112, .145, .062), .045), box((0, .95, -.232), (.082, .07, .03), .025), k=.006), (-.2, .8, -.32), (.2, 1.25, 0), 460, 'accent', wr),
     pc(mirror(both(grow(torso, .036), box((.088, 1.03, .0), (.019, .2, .3), .006), .006)), *up, 420, 'strap', wr, .0055))
def across(p):  # a band from the right shoulder to the left hip
    q = np.abs((p - V(.02, 1.0, 0)) @ (V(.86, .5, 0))) - .015; return -smin(-grow(torso, .038)(p), -q, .006)
part('bag', pc(across, *up, 420, 'strap', wr, .0055), pc(U(box((.205, .74, .015), (.032, .075, .09), .022), box((.228, .765, .015), (.022, .046, .092), .016), k=.004), (.1, .6, -.15), (.3, .9, .18), 300, 'accent', wr))
part('scarf', pc(U(ring((0, 1.2, -.01), (0, 1, .15), .07, .032), ring((0, 1.228, -.012), (.1, 1, .1), .064, .027), k=.006), (-.15, 1.1, -.16), (.15, 1.31, .15), 340, 'accent', wr), pc(box((.052, 1.075, .137), (.034, .1, .014), .01, np.array([[1, 0, 0], [0, .995, .1], [0, -.1, .995]])), (0, .93, .08), (.12, 1.22, .19), 120, 'accent', wr))

# ---------------- out ----------------
def order(t):
    """Triangles in an order where each touches the last, so that numbers next to each other are alike."""
    from collections import defaultdict, deque
    at = defaultdict(list)
    for i, f in enumerate(t):
        for v in f: at[v].append(i)
    done = np.zeros(len(t), bool); out = []
    for s in range(len(t)):
        if done[s]: continue
        q = [s]; done[s] = True
        while q:
            i = q.pop(); out.append(i); e = set(t[i])
            for j in sorted({j for v in t[i] for j in at[v] if not done[j]}, key=lambda j: len(e & set(t[j]))):
                if len(e & set(t[j])) == 2: done[j] = True; q.append(j)
    return t[out]
def pack(P, JOINT, PARENT, BONES, SLOT, out):
    """Small once zipped: positions in half millimetres, every number as the step from the one before, like with like.
    crowd.ts, unpack(), puts it back together."""
    lo, S_ = V(-1, -.2, -1), 2 / 4095; zz = lambda d: np.where(d >= 0, 2 * d, -2 * d - 1)
    pos, nrm, slot, bi, bw, idx, meta = [], [], [], [], [], [], {}
    for name, pcs in P.items():
        off = np.cumsum([0] + [len(p[0]) for p in pcs]); v, n, w = (np.concatenate([p[k] for p in pcs]) for k in (0, 1, 4)); s = np.concatenate([np.full(len(p[0]), SLOT[p[3]]) for p in pcs])
        t = np.concatenate([order(p[2]) + o for p, o in zip(pcs, off)]); f = t.ravel(); u, first = np.unique(f, return_index=True); new = u[np.argsort(first)]; to = np.zeros(len(v), int); to[new] = np.arange(len(new)); f = to[f]
        v, n, w, s = v[new], n[new], w[new], s[new]
        i = np.argsort(-w, 1, kind='stable')[:, :4]; ww = np.take_along_axis(w, i, 1); ww /= ww.sum(1)[:, None]; q = np.round(ww * 15).astype(int); q[:, 0] += 15 - q.sum(1); i[q == 0] = 0
        top = np.maximum.accumulate(np.concatenate([[-1], f]))[:-1] + 1
        pos.append(np.round((v - lo) / S_).astype(int)); nrm.append(np.round(n * 31).astype(int)); slot.append(s); bi.append(i); bw.append(q); idx.append(top - f); meta[name] = [len(v), f.size]
        print(f'{name:12} {len(v):5} v {f.size // 3:5} t')
    step_ = lambda a: zz(np.diff(np.concatenate(a), axis=0, prepend=0)).T.ravel(); b8 = lambda a: a.astype('<u1').tobytes(); both_ = lambda a: b8(a & 255) + b8(a >> 8)
    w = np.concatenate(bw).T
    data = both_(step_(pos)) + b8(step_(nrm)) + b8(np.concatenate(slot)) + b8(np.concatenate(bi).T.ravel()) + b8(w[1:].ravel()) + both_(np.concatenate(idx))
    head = json.dumps(dict(bones=[[b, BONES.index(PARENT[b]) if PARENT[b] else -1, *np.round(JOINT[b], 4).tolist()] for b in BONES], parts=meta), separators=(',', ':')).encode()
    data = struct.pack('<I', len(head)) + head + data
    # zipped here, as the host does not zip .bin files itself; crowd.ts unzips it
    import gzip; z = gzip.compress(data, 9, mtime=0); open(out, 'wb').write(z); print(out, len(data), 'zipped', len(z))
if __name__ == '__main__': pack(build(P), JOINT, PARENT, BONES, SLOT, sys.argv[1])
