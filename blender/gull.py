# The gull: a body, a pair of folded wings for when it stands, a pair of open ones for when it flies.
#   python blender/gull.py public/people/gull.bin
import people as Q
from people import *
Q.JOBS.clear()
BONES = ['body', 'neck', 'head', 'jaw', 'tail'] + [f'{b}_{c}' for c in 'lr' for b in ('fold', 'arm', 'fore', 'hand', 'leg', 'foot')]
B = {n: i for i, n in enumerate(BONES)}
JOINT = {'body': (0, .19, 0), 'neck': (0, .235, .1), 'head': (0, .315, .14), 'jaw': (0, .312, .178), 'tail': (0, .2, -.17)}
PARENT = {'body': None, 'neck': 'body', 'head': 'neck', 'jaw': 'head', 'tail': 'body'}
WX = (.045, .20, .40)
for c, s in (('l', 1), ('r', -1)):
    JOINT |= {f'fold_{c}': (s * .06, .235, .085), f'arm_{c}': (s * WX[0], .235, .05), f'fore_{c}': (s * WX[1], .235, .085), f'hand_{c}': (s * WX[2], .235, .06), f'leg_{c}': (s * .034, .13, .012), f'foot_{c}': (s * .034, .012, .012)}
    PARENT |= {f'fold_{c}': 'body', f'arm_{c}': 'body', f'fore_{c}': f'arm_{c}', f'hand_{c}': f'fore_{c}', f'leg_{c}': 'body', f'foot_{c}': f'leg_{c}'}
SL = dict(white=10, grey=2, tip=9, beak=4, spot=8, leg=6, ring=3, glint=11)
Z = lambda p: np.zeros((len(p), len(BONES)))
def one(b):
    def w(p): a = Z(p); a[:, B[b]] = 1; return a
    return w
def sided(b):
    def w(p): a = Z(p); l = step(-.004, .004, p[:, 0]); a[:, B[b + '_l']] = l; a[:, B[b + '_r']] = 1 - l; return a
    return w
def bodyw(p):
    a = Z(p); y, z = p[:, 1], p[:, 2]; u = (p - V(0, .22, .085)) @ (V(0, .85, .53)); h = step(.065, .105, u); n = step(.0, .05, u) * (1 - h); t = step(-.13, -.19, z) * (1 - h - n)
    a[:, 2] = h; a[:, 1] = n; a[:, 4] = t; a[:, 0] = 1 - h - n - t; return a
def wingw(p):
    a = Z(p); x = np.abs(p[:, 0]); f = step(WX[1] - .035, WX[1] + .035, x); h = step(WX[2] - .035, WX[2] + .035, x)
    for c, s in (('l', 1), ('r', -1)):
        k = p[:, 0] * s > 0; a[k, B[f'arm_{c}']] = (1 - f)[k]; a[k, B[f'fore_{c}']] = (f * (1 - h))[k]; a[k, B[f'hand_{c}']] = h[k]
    return a
def tailw(p): a = Z(p); t = step(-.13, -.17, p[:, 2]); a[:, 4] = t; a[:, 0] = 1 - t; return a

trunk = U(ell((0, .195, .035), (.088, .087, .125)), ell((0, .2, -.06), (.07, .062, .13)), k=.05)
head = ell((0, .322, .148), (.047, .046, .055))
body = U(U(trunk, cone((0, .23, .085), (0, .31, .138), .062, .04), k=.05), head, k=.018)
box_ = ((-.16, .0, -.36), (.16, .42, .3))
def feather(a, b, w, th=.0045, y=.235):  # a flat, round-ended vane from a to b (x, z)
    a, b = np.array(a), np.array(b); L = np.linalg.norm(b - a); d = (b - a) / L; n = V(-d[1], d[0])
    def f(p):
        q = np.stack([p[..., 0], p[..., 2]], -1) - (a + b) / 2; u, v = q @ d, q @ np.array(n[:2]); r = np.hypot(np.maximum(np.abs(u) - L / 2, 0), v) - w * (1 - .25 * np.clip(u / L * 2, -1, 1))
        h = np.abs(p[..., 1] - y) - th; return np.hypot(np.maximum(r, 0), np.maximum(h, 0)) + np.minimum(np.maximum(r, h), 0) - .0025
    return f
tail = U(*[feather((0 + s * .2 * .05, -.15), (s * .055, -.262 + abs(s) * .012), .017, .003, .203 + .002 * i) for i, s in enumerate((-1, -.5, 0, .5, 1))], k=.004)
eye = [patch(oval(s * 0, 0, 1, 1), ell((0, 0, 0), (1, 1, 1))) for s in ()]
def side_eye(r, slot, off, dy=0, dz=0):
    out = []
    for s in (1, -1):
        a = np.linspace(0, 2 * np.pi, 12, endpoint=False); q = np.vstack([[0, 0], np.column_stack([np.cos(a), np.sin(a)]) * r]); p = np.column_stack([np.full(13, s * .07), .331 + dy + q[:, 1], .165 + dz + q[:, 0]])
        for _ in range(50): p[:, 0] -= s * body(p) * .8
        n = grad(body, p); i = np.arange(12); t = np.column_stack([0 * i, 1 + i, 1 + (i + 1) % 12]); c = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); w = (c * n[t[:, 0]]).sum(1) < 0; t[w] = t[w][:, ::-1]
        out.append((p + n * off, n, t, slot, one('head')))
    return out
upperb = both(path([(0, .318, .185), (0, .318, .235), (0, .311, .268), (0, .301, .274)], [.0175, .0125, .009, .0045]), plane((0, .311, 0), (0, -1, 0)), .003)
upperb = U(both(path([(0, .317, .185), (0, .317, .24)], [.018, .0115]), plane((0, .3105, 0), (0, -1, 0)), .003), path([(0, .317, .238), (0, .313, .264), (0, .302, .273)], [.0115, .0085, .004]), k=.004)
lower_ = both(path([(0, .311, .183), (0, .309, .256)], [.0145, .006]), plane((0, .3095, 0), (0, 1, 0)), .003)
gonys = lambda p: 0
legs = mirror(U(path([(.034, .15, .0), (.034, .078, .004), (.034, .014, .012)], [.012, .0068, .0066]), k=0))
web = mirror(U(*[cone((.034, .008, .008), (.034 + dx, .006, dz), .0062, .0052) for dx, dz in ((-.026, .062), (.0, .074), (.026, .062))], cone((.034, .008, .01), (.034, .006, -.014), .006, .005), both(both(lambda p: np.abs(p[..., 1] - .005) - .003, plane((.034, 0, .06), (0, 0, 1))), lambda p: np.abs(p[..., 0] - .034) - .42 * np.maximum(p[..., 2] - .004, 0), .002), k=.003))
P = {}
def part(n, *q): P[n] = q
part('gull', pc(body, *box_, 1000, 'white', bodyw, .005), pc(tail, (-.12, .17, -.32), (.12, .24, -.1), 420, 'white', tailw, .0035),
     pc(upperb, (-.04, .28, .15), (.04, .35, .3), 150, 'beak', one('head'), .0025), pc(lower_, (-.04, .28, .15), (.04, .33, .3), 90, 'beak', one('jaw'), .0025), pc(ell((0, .3035, .243), (.0085, .0055, .009)), (-.03, .29, .22), (.03, .32, .27), 40, 'spot', one('jaw'), .002),
     *side_eye(.0128, 'ring', .001), *side_eye(.0098, 'tip', .0018), *side_eye(.0032, 'glint', .0026, .003, .003),
     pc(legs, (-.07, 0, -.04), (.07, .18, .1), 200, 'leg', sided('leg'), .003), pc(web, (-.09, -.005, -.04), (.09, .03, .1), 260, 'leg', sided('foot'), .0025))
# folded: grey along the back and sides, dark tips crossing over the tail
wing = mirror(both(both(grow(ell((.03, .212, -.03), (.066, .066, .15)), .006), plane((.05, .165, 0), (-.25, -1, -.25)), .012), plane((.006, 0, 0), (-1, 0, 0)), .004))
rows = mirror(U(*[both(grow(ell((.034, .21, -.045 - .035 * i), (.066 - .006 * i, .062 - .007 * i, .13)), .009 - .002 * i), plane((0, .19 + .005 * i, 0), (-.25, -1, -.1)), .01) for i in range(2)], k=.002))
part('folded', pc(U(wing, both(rows, plane((.004, 0, 0), (-1, 0, 0))), k=.006), *box_, 700, 'grey', sided('fold'), .0045),
     pc(mirror(U(*[cone((.036 - .008 * i, .222 + .005 * i, -.13), (.012 - .007 * i, .222 + .009 * i, -.285 - .012 * i), .017, .0055) for i in range(2)], k=.002)), (-.1, .16, -.34), (.1, .28, -.05), 220, 'tip', sided('fold'), .0035))
# open: an arm along the front, secondaries hanging back from it, primaries fanned out at the hand
front = path([(.03, .235, .06), (.20, .239, .095), (.40, .236, .068), (.50, .235, .045)], [.021, .0165, .0125, .008])
flat = lambda f, k: (lambda p: f(np.stack([p[..., 0], .235 + (p[..., 1] - .235) * k, p[..., 2]], -1)) / 1)
sec = [feather((.035 + .036 * i, .05 + .012 * np.sin(i / 3)), (.03 + .037 * i, -.092 + .004 * i + .012 * (i % 2)), .0235, .0032, .2345 - .001 * (i % 2)) for i in range(11)]
cov = [feather((.04 + .05 * i, .06), (.04 + .05 * i, -.018 + .006 * i), .031, .0045, .239) for i in range(8)]
an = np.radians([8, 24, 40, 56, 72]); prim = [feather((.40 + .012 * (4 - i), .052 - .010 * (0 if i > 3 else 1)), (.40 + (.31 - .032 * i) * np.cos(a), .045 - (.31 - .032 * i) * np.sin(a) * .92), .0185, .0032, .2335 + .0012 * i) for i, a in enumerate(an)]
W_ = mirror(U(U(front, *cov, k=.006), *sec, *prim, k=.0025))
wb = ((-.76, .2, -.3), (.76, .27, .13))
tipcut = lambda p: .56 + .16 * p[..., 2] - np.abs(p[..., 0])
part('open', pc(both(W_, lambda p: -tipcut(p), .001), *wb, 1500, 'grey', wingw, .0042), pc(both(W_, lambda p: tipcut(p) + .0, .001), (-.76, .2, -.3), (.76, .27, .13), 420, 'tip', wingw, .0042))
if __name__ == '__main__': pack(build(P), JOINT, PARENT, BONES, SL, sys.argv[1])
