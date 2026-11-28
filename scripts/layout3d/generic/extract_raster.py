"""Plots from a raster (scanned / exported image) layout, using text recognition for plot numbers.

Usage: python extract_raster.py <image.png> <out.json> [options]
  --free-min 200        brightness above which a pixel is open plot / road surface
  --upscale 1           enlarge the image before reading text (small print)
  --max-plot 2000       ignore numbers above this
  --sizes below         plot size printed under the number ("below") or absent ("none")
  --roads gray|white    roads drawn as grey asphalt (marketing renders) or left white (technical drawings)
  --ocr-cache f.json    reuse / store the text recognition result

Output (image pixels): {plots:[{n, p, size?, label:{x,y,h,angle}}], roads, greens, water, unplaced, duplicates}
Requires rapidocr-onnxruntime (see requirements.txt).
"""
import sys, json, math, re, argparse, os
import numpy as np, cv2
from shapely.geometry import Polygon, Point
from shapely.ops import unary_union

ap = argparse.ArgumentParser()
ap.add_argument('image'); ap.add_argument('out')
ap.add_argument('--free-min', type=int, default=200)
ap.add_argument('--upscale', type=float, default=1.0)
ap.add_argument('--max-plot', type=int, default=2000)
ap.add_argument('--sizes', default='below')
ap.add_argument('--roads', default='white')
ap.add_argument('--ocr-cache', default=None)
ap.add_argument('--crop', default=None, help='x0,y0,x1,y1 region of the image holding the layout')
ap.add_argument('--label', default='text', help='text: numbers printed in the plot; oval: number (+ size) inside a drawn oval / circle')
ap.add_argument('--oval-area', default='300,20000', help='min,max pixel area of a label oval')
ap.add_argument('--plot-count', type=int, default=0, help='highest plot number, when known')
ap.add_argument('--fixes', default=None, help='JSON with hand-measured plot outlines for plots the tracing cannot close')
ap.add_argument('--free-mode', default='gray', help='gray: open area = bright pixels; hsv: = pale, unsaturated pixels (rendered layouts with shadows)')
ap.add_argument('--sat-max', type=int, default=70, help='hsv mode: max saturation of plot fill')
ap.add_argument('--ring-dark', type=int, default=150, help='circle mode: grey level below which a pixel belongs to the ring')
ap.add_argument('--keep-sizes', action='store_true', help='keep printed sizes that disagree with the drawn area (schematic / verified layouts)')
ap.add_argument('--ink', default='any', help='text mode: any | blue (plot numbers and sizes printed in blue; dimensions in grey are ignored)')
a = ap.parse_args()

img = cv2.imread(a.image)
H, W = img.shape[:2]
cx0 = cy0 = 0
if a.crop:
    cx0, cy0, cx1, cy1 = [int(v) for v in a.crop.split(',')]
else:
    cx1, cy1 = W, H

# ───────────── label ovals (oval mode) ─────────────
def find_ovals():
    g_ = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    light0 = (g_ >= a.free_min).astype(np.uint8)
    light0[:cy0] = 0; light0[cy1:] = 0; light0[:, :cx0] = 0; light0[:, cx1:] = 0
    first = find_ovals_in(light0)
    # second pass: outlines with hairline gaps closed (only ovals the first pass did not find)
    walls = cv2.morphologyEx((1 - light0).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    second = find_ovals_in((1 - walls).astype(np.uint8))
    def overlaps(o, k): return abs((o['x'] + o['w'] / 2) - (k['x'] + k['w'] / 2)) < max(o['w'], k['w']) / 2 and abs((o['y'] + o['h'] / 2) - (k['y'] + k['h'] / 2)) < max(o['h'], k['h']) / 2
    extra = [o for o in second if not any(overlaps(o, k) for k in first)]
    print(f'ovals: {len(first)} found, {len(extra)} more after closing hairline gaps')
    return first + extra

def find_ovals_in(light):
    n, lb, st, _ = cv2.connectedComponentsWithStats(light, connectivity=4)
    amin, amax = [float(v) for v in a.oval_area.split(',')]
    res = []
    for L in range(1, n):
        x, y, w, h, area = st[L]
        if not (amin <= area <= amax): continue
        asp = max(w, h) / max(min(w, h), 1)
        if asp > 2.6: continue
        sub = (lb[y:y + h, x:x + w] == L).astype(np.uint8)
        cnts, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        c = max(cnts, key=cv2.contourArea)
        if len(c) < 5: continue
        (ex, ey), (ew, eh), ang = cv2.fitEllipse(c)
        ell_area = math.pi * ew * eh / 4
        filled = cv2.contourArea(c)
        # an oval: its filled outline matches the fitted ellipse, and it holds dark text
        if not (0.80 < filled / max(ell_area, 1) < 1.15): continue
        holes = filled - area
        if holes < 0.04 * filled: continue
        res.append(dict(x=int(x), y=int(y), w=int(w), h=int(h), area=float(filled)))
    # an oval found twice (as itself and inside a larger blob): keep the smallest
    res.sort(key=lambda o: o['area'])
    kept = []
    for o in res:
        cx_, cy_ = o['x'] + o['w'] / 2, o['y'] + o['h'] / 2
        if any(k['x'] - 4 <= cx_ <= k['x'] + k['w'] + 4 and k['y'] - 4 <= cy_ <= k['y'] + k['h'] + 4 or
               o['x'] <= k['x'] + k['w'] / 2 <= o['x'] + o['w'] and o['y'] <= k['y'] + k['h'] / 2 <= o['y'] + o['h'] for k in kept):
            continue
        kept.append(o)
    return kept

def find_circles():
    """label circles drawn as a thin dark ring (often split by a dividing line between number and size)"""
    g_ = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    dark = (g_ < a.ring_dark).astype(np.uint8)
    dark[:cy0] = 0; dark[cy1:] = 0; dark[:, :cx0] = 0; dark[:, cx1:] = 0
    n, lb, st, _ = cv2.connectedComponentsWithStats(dark, connectivity=8)
    dmin, dmax = [float(v) for v in a.oval_area.split(',')]          # here: min,max diameter in px
    res = []
    for L in range(1, n):
        x, y, w, h, area = st[L]
        if not (dmin <= w <= dmax and dmin <= h <= dmax) or abs(w - h) > 0.18 * max(w, h): continue
        sub = (lb[y:y + h, x:x + w] == L).astype(np.uint8)
        cnts, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        c = max(cnts, key=cv2.contourArea)
        hull = cv2.contourArea(cv2.convexHull(c))
        r = (w + h) / 4
        if not (0.82 < hull / (math.pi * r * r) < 1.12): continue        # round outline
        if area > 0.45 * hull: continue                                  # a ring, not a filled dot
        res.append(dict(x=int(x), y=int(y), w=int(w), h=int(h), area=float(hull)))
    return res

oval_tokens = None
if a.label in ('oval', 'circle'):
    cache = a.ocr_cache
    if cache and os.path.exists(cache):
        oval_tokens = json.load(open(cache))
    else:
        from rapidocr_onnxruntime import RapidOCR
        ocr = RapidOCR()
        ovals = find_circles() if a.label == 'circle' else find_ovals()
        print('ovals', len(ovals))
        oval_tokens = []
        import unicodedata
        rec = ocr.text_recognizer

        def norm(t):
            # full-width digits and look-alike letters to plain digits; keep digits and the decimal point
            t = unicodedata.normalize('NFKC', str(t)).replace('O', '0').replace('o', '0').replace('l', '1').replace('I', '1')
            return re.sub(r'[^0-9.]', '', t).strip('.')

        def variants(part):
            # the same line prepared three ways (any coloured ink -> dark): binarised at two scales, plain greyscale
            g_ = cv2.normalize(part.min(axis=2), None, 0, 255, cv2.NORM_MINMAX)
            _, bw = cv2.threshold(g_, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            out_ = []
            for src, k in ((bw, 1.0), (bw, 2.0), (g_, 1.5)):
                im_ = cv2.resize(src, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC) if k != 1 else src
                im_ = cv2.copyMakeBorder(im_, 6, 6, 10, 10, cv2.BORDER_CONSTANT, value=255)
                out_.append(cv2.cvtColor(im_, cv2.COLOR_GRAY2BGR))
            return out_

        def read_votes(parts):
            # recognise every prepared crop in one batch; returns the readings per part
            flat = [v for p in parts for v in (variants(p) if p.size else [])]
            if not flat: return [[] for _ in parts]
            res = rec(flat)
            res = res[0] if isinstance(res, tuple) else res
            texts = [norm(r[0]) for r in res]
            out_, i = [], 0
            for p in parts:
                if not p.size: out_.append([]); continue
                out_.append(texts[i:i + 3]); i += 3
            return out_

        def divider_angle(c):
            # direction of the dividing line through the circle centre (the darkest straight line)
            g_ = cv2.cvtColor(c, cv2.COLOR_BGR2GRAY); h_, w_ = g_.shape; best = (-1, 0)
            for deg in np.arange(-90, 90, 3):
                t_ = math.radians(deg); L_ = w_ * 0.8; u = np.linspace(-L_ / 2, L_ / 2, 60)
                xs_ = (w_ / 2 + np.cos(t_) * u).astype(int); ys_ = (h_ / 2 + np.sin(t_) * u).astype(int)
                ok_ = (xs_ >= 0) & (xs_ < w_) & (ys_ >= 0) & (ys_ < h_)
                d_ = (255 - g_[ys_[ok_], xs_[ok_]]).mean()
                if d_ > best[0]: best = (d_, deg)
            return best[1]

        def circle_halves(o, k, flip):
            pad = 4
            c = img[max(o['y'] - pad, 0):o['y'] + o['h'] + pad, max(o['x'] - pad, 0):o['x'] + o['w'] + pad].copy()
            c = cv2.resize(c, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC)
            h_, w_ = c.shape[:2]
            M = cv2.getRotationMatrix2D((w_ / 2, h_ / 2), o['_angle'] + flip, 1.0)
            r_ = cv2.warpAffine(c, M, (w_, h_), borderValue=(255, 255, 255))
            yy, xx = np.mgrid[0:h_, 0:w_]
            r_[np.hypot(xx - w_ / 2, yy - h_ / 2) > 0.84 * (o['w'] * k) / 2] = 255
            band = int(h_ * 0.06)
            return r_[:h_ // 2 - band], r_[h_ // 2 + band:]

        for o in ovals:
            ym = o['y'] + o['h'] // 2
            if a.label == 'circle':
                # labels follow each plot's angle: level the dividing line, then read both upright options
                c0 = img[max(o['y'] - 4, 0):o['y'] + o['h'] + 4, max(o['x'] - 4, 0):o['x'] + o['w'] + 4]
                o['_angle'] = float(divider_angle(cv2.resize(c0, None, fx=4, fy=4, interpolation=cv2.INTER_CUBIC)))
                options = []
                for flip in (0, 180):
                    parts = []
                    for k in (4.0, 5.0):
                        t_, b_ = circle_halves(o, k, flip); parts += [t_, b_]
                    flat = []
                    for p_ in parts:
                        g_ = cv2.normalize(p_.min(axis=2), None, 0, 255, cv2.NORM_MINMAX)
                        _, bw = cv2.threshold(g_, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
                        for src in (bw, g_):
                            flat.append(cv2.cvtColor(cv2.copyMakeBorder(src, 8, 8, 16, 16, cv2.BORDER_CONSTANT, value=255), cv2.COLOR_GRAY2BGR))
                    res = rec(flat); res = res[0] if isinstance(res, tuple) else res
                    texts = [norm(r_[0]) for r_ in res]; confs = [float(r_[1]) for r_ in res]
                    # flat order: k4 top(bw,g), k4 bottom(bw,g), k5 top(bw,g), k5 bottom(bw,g)
                    tops = [texts[0], texts[1], texts[4], texts[5]]; bots = [texts[2], texts[3], texts[6], texts[7]]
                    tconf = [confs[0], confs[1], confs[4], confs[5]]
                    options.append((tops, bots, sum(tconf) / 4))
                # keep the upright option: the one whose upper half reads as a plot number most confidently
                tops, bots, _ = max(options, key=lambda op: (sum(1 for t_ in op[0] if re.match(r'^\d{1,4}$', t_ or 'x')), op[2]))
                o.pop('_angle', None)
                oval_tokens.append(dict(o=o, votes=[tops, bots]))
                continue
            if a.label == 'circle':
                # blank the ring (and outside it), then read the upper and lower half separately
                c_ = img[o['y']:o['y'] + o['h'], o['x']:o['x'] + o['w']].copy()
                yy, xx = np.mgrid[0:o['h'], 0:o['w']]
                rr = np.hypot((xx - o['w'] / 2) / (o['w'] / 2), (yy - o['h'] / 2) / (o['h'] / 2))
                c_[rr > 0.84] = 255
                mid = o['h'] // 2; band = max(2, o['h'] // 18)
                top, bot = c_[:mid - band], c_[mid + band:]
                whole = c_
            else:
                # tight crops inside the oval so its own outline never reads as a digit
                top = img[o['y'] + int(o['h'] * 0.1):ym - 2, o['x'] + int(o['w'] * 0.2):o['x'] + o['w'] - int(o['w'] * 0.2)]
                bot = img[ym + 2:o['y'] + o['h'] - int(o['h'] * 0.1), o['x'] + int(o['w'] * 0.12):o['x'] + o['w'] - int(o['w'] * 0.12)]
                whole = img[o['y'] + int(o['h'] * 0.15):o['y'] + o['h'] - int(o['h'] * 0.15), o['x'] + int(o['w'] * 0.18):o['x'] + o['w'] - int(o['w'] * 0.18)]
            votes = read_votes([top, bot] if a.sizes == 'below' else [whole])
            oval_tokens.append(dict(o=o, votes=votes))
        if cache: json.dump(oval_tokens, open(cache, 'w'))

# ───────────── text recognition (tiled) ─────────────
if a.label in ('oval', 'circle'):
    tokens = []
elif a.ocr_cache and os.path.exists(a.ocr_cache):
    tokens = json.load(open(a.ocr_cache))
else:
    from rapidocr_onnxruntime import RapidOCR
    ocr = RapidOCR()
    T, OV = 1100, 160
    tokens = []
    for y in range(cy0, cy1, T - OV):
        for x in range(cx0, cx1, T - OV):
            tile = img[y:min(y + T, cy1), x:min(x + T, cx1)]
            if tile.size == 0: continue
            if a.upscale != 1: tile = cv2.resize(tile, None, fx=a.upscale, fy=a.upscale, interpolation=cv2.INTER_CUBIC)
            res, _ = ocr(tile)
            for box, txt, conf in res or []:
                b = np.array(box, float) / a.upscale + [x, y]
                tokens.append(dict(t=txt.strip(), c=float(conf), box=b.round(1).tolist()))
    if a.ocr_cache: json.dump(tokens, open(a.ocr_cache, 'w'))
# de-duplicate tokens seen in two overlapping tiles
def centre(t): b = np.array(t['box']); return b.mean(0)
uniq = []
for t in sorted(tokens, key=lambda t: -t['c']):
    c = centre(t)
    if any(u['t'] == t['t'] and np.hypot(*(centre(u) - c)) < 12 for u in uniq): continue
    uniq.append(t)
tokens = uniq
print('text tokens', len(tokens))

def box_h(t):
    b = np.array(t['box']); return float(np.hypot(*(b[3] - b[0])))
def box_angle(t):
    b = np.array(t['box']); d = b[1] - b[0]; return math.atan2(d[1], d[0])

INT = re.compile(r'^\d{1,4}$')
_hsv_all = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
def ink_ok(t):
    if a.ink == 'any': return True
    b = np.array(t['box']); x0_, y0_ = np.floor(b.min(0)).astype(int); x1_, y1_ = np.ceil(b.max(0)).astype(int)
    patch = _hsv_all[max(y0_, 0):y1_, max(x0_, 0):x1_].reshape(-1, 3)
    ink = patch[patch[:, 2] < 200]                    # the letters, not the background
    if len(ink) < 5: return False
    if a.ink == 'blue':
        return float(np.mean((ink[:, 0] > 100) & (ink[:, 0] < 135) & (ink[:, 1] > 60))) > 0.5
    return True
NUM = re.compile(r'^\d{1,5}(\.\d{1,2})?$')
cands = [t for t in tokens if INT.match(t['t'].replace('O', '0')) and "'" not in t['t'] and '"' not in t['t'] and ink_ok(t)]
nums_all = [t for t in tokens if NUM.match(t['t']) and ink_ok(t)]
plots_lbl, used_as_size = [], set()
for t in cands:
    v = int(t['t'].replace('O', '0'))
    if v < 1 or v > a.max_plot: continue
    c = centre(t); h = box_h(t)
    size = None
    if a.sizes == 'below':
        best = None
        for s in nums_all:
            if s is t: continue
            cs = centre(s)
            dy, dx = cs[1] - c[1], abs(cs[0] - c[0])
            if 0.6 * h < dy < 2.4 * h and dx < 1.2 * h + 0.5 * box_h(s) * len(s['t']) * 0.3:
                if best is None or dy < best[0]: best = (dy, s)
        if best: size = best[1]
        if size is None: continue          # numbers without a size under them are dimensions / labels
    plots_lbl.append(dict(n=str(v), x=float(c[0]), y=float(c[1]), h=h, angle=box_angle(t), size=float(size['t']) if size else None, size_id=id(size) if size else None, conf=t['c']))
# Single-digit numbers are often missed by text detection although the size under them is found:
# for every size with no number above it, read just the patch above it.
if a.sizes == 'below' and a.label == 'text':
    from rapidocr_onnxruntime import RapidOCR
    import unicodedata
    _rec = RapidOCR().text_recognizer
    used_sizes = {p['size_id'] for p in plots_lbl if p['size_id']}
    have_n = {p['n'] for p in plots_lbl}
    orphans = [t_ for t_ in nums_all if id(t_) not in used_sizes and '.' in t_['t']]
    added = 0
    for t_ in orphans:
        b = np.array(t_['box']); x0_, y0_ = b.min(0); x1_, y1_ = b.max(0); hh = y1_ - y0_; ww = x1_ - x0_
        X0, X1 = int(x0_ - 0.1 * ww), int(x1_ + 0.1 * ww)
        got = None
        for up, down in ((1.5, -0.15), (1.8, 0.05)):
            Y0, Y1 = int(y0_ - up * hh), int(y0_ + down * hh)
            if Y0 < 0 or X0 < 0: continue
            patch = img[Y0:Y1, X0:X1]
            if patch.size == 0: continue
            g_ = cv2.normalize(patch.min(axis=2), None, 0, 255, cv2.NORM_MINMAX)
            _, bw = cv2.threshold(g_, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            k_ = 64.0 / max(patch.shape[0], 1)
            reads = []
            for src in (bw, g_):
                im_ = cv2.resize(src, None, fx=k_, fy=k_, interpolation=cv2.INTER_CUBIC)
                im_ = cv2.copyMakeBorder(im_, 10, 10, 30, 30, cv2.BORDER_CONSTANT, value=255)
                r_ = _rec([cv2.cvtColor(im_, cv2.COLOR_GRAY2BGR)]); r_ = r_[0] if isinstance(r_, tuple) else r_
                reads.append(re.sub(r'[^0-9]', '', unicodedata.normalize('NFKC', str(r_[0][0])).replace('O', '0').replace('o', '0').replace('l', '1').replace('I', '1')))
            vals = {r_ for r_ in reads if r_}
            if len(vals) == 1 and INT.match(next(iter(vals))) and 1 <= int(next(iter(vals))) <= a.max_plot and str(int(next(iter(vals)))) not in have_n:
                got = (str(int(next(iter(vals)))), Y0, Y1); break
        if got:
            n_, Y0, Y1 = got
            plots_lbl.append(dict(n=n_, x=(X0 + X1) / 2, y=(Y0 + Y1) / 2, h=float(hh), angle=0.0, size=float(t_['t']), size_id=id(t_), conf=0.5))
            have_n.add(n_); added += 1
    print(f'numbers recovered above an unlabelled size: {added}')
size_ids = {p['size_id'] for p in plots_lbl if p['size_id']}
# a token that served as some plot's size is not itself a plot number
plots_lbl = [p for p in plots_lbl if not any(id(t) in size_ids and abs(centre(t)[0] - p['x']) < 1 and abs(centre(t)[1] - p['y']) < 1 for t in nums_all)]
unread_ovals = []
if a.label in ('oval', 'circle'):
    plots_lbl = []
    for ot in oval_tokens:
        o = ot['o']
        from collections import Counter
        def agreed(vs, pattern):
            # accept a reading only when at least two preparations agree on it, and nothing else ties with it
            c = Counter(v for v in vs if v and pattern.match(v))
            if not c: return ''
            top2 = c.most_common(2)
            v, k = top2[0]
            if k < 2 or (len(top2) > 1 and top2[1][1] == k): return ''
            return v
        top_t = agreed(ot['votes'][0], INT) if ot['votes'] else ''
        bot_t = agreed(ot['votes'][1], NUM) if len(ot['votes']) > 1 else ''
        if not top_t or not (1 <= int(top_t) <= a.max_plot):
            unread_ovals.append([o['x'] + o['w'] / 2, o['y'] + o['h'] / 2, ot['votes']])
            continue
        n_ = top_t
        size = float(bot_t) if a.sizes == 'below' and NUM.match(bot_t or 'x') else None
        plots_lbl.append(dict(n=str(int(n_)), x=o['x'] + o['w'] / 2, y=o['y'] + o['h'] / 2, h=float(o['h']), angle=0.0,
                              size=size, size_id=None, conf=1.0, oval_area=o['area']))
print('plot labels', len(plots_lbl))

# ───────────── numbering repair from neighbours ─────────────
# Plots are numbered in sequence along each row, so an oval that was unreadable or read the same as
# another one gets the only missing number that sits next to its neighbours' numbers.
def repair_sequence(entries, max_n):
    if len(entries) < 3: return entries
    xy = np.array([[e['x'], e['y']] for e in entries])
    d = np.hypot(*(xy[:, None, :] - xy[None, :, :]).transpose(2, 0, 1))
    np.fill_diagonal(d, np.inf)
    reach = np.median(d.min(1)) * 1.9
    nbrs = [list(np.nonzero(d[i] < reach)[0]) for i in range(len(entries))]
    from collections import Counter
    cnt = Counter(e['n'] for e in entries if e['n'])
    known = {}
    # unique numbers are trusted; for a duplicate, trust the copy whose neighbours are n±1
    for n_, c in cnt.items():
        idx = [i for i, e in enumerate(entries) if e['n'] == n_]
        if c == 1:
            known[idx[0]] = int(n_); continue
    for n_, c in cnt.items():
        if c == 1: continue
        idx = [i for i, e in enumerate(entries) if e['n'] == n_]
        sc = [sum(1 for j in nbrs[i] if j in known and abs(known[j] - int(n_)) == 1) for i in idx]
        if sc.count(max(sc)) == 1 and max(sc) > 0: known[idx[int(np.argmax(sc))]] = int(n_)
    fixed = 0
    for _ in range(10):
        used = set(known.values())
        missing = set(range(1, max_n + 1)) - used
        changed = False
        for i in range(len(entries)):
            if i in known: continue
            # only fill a gap that is pinned on both sides: neighbours numbered n-1 AND n+1, and no other option
            near = {known[j] for j in nbrs[i] if j in known}
            cand = {n_ for n_ in missing if (n_ - 1) in near and (n_ + 1) in near}
            if len(cand) == 1:
                known[i] = cand.pop(); missing.discard(known[i]); changed = True; fixed += 1
        if not changed: break
    out = []
    for i, e in enumerate(entries):
        if i not in known: continue
        e = dict(e); e['n'] = str(known[i]); out.append(e)
    print(f'numbering repair: {fixed} ovals given their number from neighbours, {len(entries) - len(out)} left unnumbered')
    if len([e for e in entries if e['n']]) < 0.6 * len(entries):
        print('  WARNING: fewer than 60% of labels were read directly; numbers from this run must be checked')
    return out

if a.label in ('oval', 'circle'):
    entries = plots_lbl + [dict(n=None, x=u[0], y=u[1], h=float(plots_lbl[0]['h']) if plots_lbl else 40.0, angle=0.0, size=None, size_id=None, conf=0.0,
                                oval_area=float(np.median([p['oval_area'] for p in plots_lbl])) if plots_lbl else 0) for u in unread_ovals]
    known_max = max(int(p['n']) for p in plots_lbl) if plots_lbl else 0
    plots_lbl = repair_sequence(entries, known_max if not a.plot_count else a.plot_count)

# ───────────── plot regions ─────────────
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
green = (hsv[..., 0] > 35) & (hsv[..., 0] < 90) & (hsv[..., 1] > 70) & (hsv[..., 2] > 60)
mask_crop = np.zeros(gray.shape, bool); mask_crop[cy0:cy1, cx0:cx1] = True
if a.free_mode == 'hsv':
    # pale, unsaturated fill counts as plot even under a tree's shadow; roads (dark), lines and green borders don't
    free_base = ((hsv[..., 2] >= a.free_min) & (hsv[..., 1] <= a.sat_max) & ~green & mask_crop).astype(np.uint8)
else:
    free_base = ((gray >= a.free_min) & ~green & mask_crop).astype(np.uint8)
free_base = cv2.morphologyEx(free_base, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
# Site boundaries are drawn as red / pink dash-dot lines: join their dashes into a solid wall
# (only the red / pink ink is joined, so black lines and text are not affected)
pink = (((hsv[..., 0] < 12) | (hsv[..., 0] > 155)) & (hsv[..., 1] > 45) & (hsv[..., 2] > 90)).astype(np.uint8)
def line_kernel(length, deg):
    k = np.zeros((length, length), np.uint8)
    c = (length - 1) / 2; t = math.radians(deg)
    dx, dy = math.cos(t) * c, math.sin(t) * c
    cv2.line(k, (int(round(c - dx)), int(round(c - dy))), (int(round(c + dx)), int(round(c + dy))), 1, 1)
    return k
# close along each line's own direction only, so two separate pink lines are never joined across
pink_wall = np.zeros_like(pink)
for deg in range(0, 180, 15):
    pink_wall |= cv2.morphologyEx(pink, cv2.MORPH_CLOSE, line_kernel(45, deg))
pink_wall = cv2.dilate(pink_wall, np.ones((3, 3), np.uint8))
# used only as a last resort: red ink also draws canal / survey lines that cross plots
free_pink = free_base.copy(); free_pink[pink_wall > 0] = 0

# A plot can leak into the road around it where its boundary is a dash-dot line (the site boundary)
# or a scanned line has small gaps. Each level "closes" the drawn lines over a wider gap: this bridges
# gaps along a line without making the line itself thicker.
# Two ways to close a boundary, tried alternately from the gentlest: 'c' closes lines over a gap (dash-dot
# site boundaries), 'e' thickens every line a little (scanned lines with small breaks).
LEVELS = (('o', 0), ('e', 2), ('c', 9), ('e', 4), ('c', 17), ('e', 6), ('c', 27), ('p', 0), ('pe', 2), ('pe', 4))
seg = {}
def segmentation(lv):
    kind, g = lv
    if lv not in seg:
        if kind == 'o':
            fr = free_base
        elif kind == 'p':
            fr = free_pink
        elif kind == 'pe':
            fr = cv2.erode(free_pink, np.ones((2 * g + 1, 2 * g + 1), np.uint8))
        elif kind == 'e':
            fr = cv2.erode(free_base, np.ones((2 * g + 1, 2 * g + 1), np.uint8))
        else:
            walls = (1 - free_base).astype(np.uint8)
            walls = cv2.morphologyEx(walls, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (g, g)))
            fr = ((1 - walls) & mask_crop).astype(np.uint8)
        n_, lab_, st_, _ = cv2.connectedComponentsWithStats(fr, connectivity=4)
        seg[lv] = dict(lab=lab_, st=st_, polys={})
    return seg[lv]

def poly_of(lv, L):
    S_ = segmentation(lv)
    if L not in S_['polys']:
        x, y, w, h = S_['st'][L, :4]
        sub = (S_['lab'][y:y + h, x:x + w] == L).astype(np.uint8)
        cnts, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        p = None
        if cnts:
            c = max(cnts, key=cv2.contourArea)
            pts = cv2.approxPolyDP(c, 1.5, True)[:, 0, :].astype(float) + [x, y]
            if len(pts) >= 3:
                p = Polygon(pts).buffer(0).buffer(lv[1] if lv[0] in ('e', 'pe') else 0, join_style=2)   # undo thickening
                if p.geom_type == 'MultiPolygon': p = max(p.geoms, key=lambda q: q.area)
        S_['polys'][L] = p
    return S_['polys'][L]

def container(lv, pl, min_area, max_area):
    """smallest area (at level lv) around the label that is bigger than its oval and not a whole road network"""
    S_ = segmentation(lv); lab_, st_ = S_['lab'], S_['st']
    X, Y = int(pl['x']), int(pl['y']); r = int(pl['h'] * 12)
    win = lab_[max(Y - r, 0):Y + r, max(X - r, 0):X + r]
    pt = Point(pl['x'], pl['y'])
    for L in sorted(set(np.unique(win).tolist()) - {0}, key=lambda L: st_[L, cv2.CC_STAT_AREA]):
        ar = st_[L, cv2.CC_STAT_AREA]
        if ar < min_area: continue
        if ar > max_area: return None
        p = poly_of(lv, L)
        if p is not None and p.contains(pt): return L
    return None

def min_area_of(pl): return pl.get('oval_area', 0) * 2.2 if 'oval_area' in pl else (pl['h'] * 2.2) ** 2

# typical plot area from a first pass (areas holding exactly one number)
first = {}
for i, pl in enumerate(plots_lbl):
    L = container(LEVELS[0], pl, min_area_of(pl), float('inf'))
    if L: first.setdefault(L, []).append(i)
single = [segmentation(LEVELS[0])['st'][L, cv2.CC_STAT_AREA] for L, v in first.items() if len(v) == 1]
max_area = 6 * float(np.median(single)) if single else float('inf')

assign, first_shared, shared_groups = {}, {}, {}
pending = list(range(len(plots_lbl)))
for lv in LEVELS:
    groups, nxt = {}, []
    for i in pending:
        L = container(lv, plots_lbl[i], min_area_of(plots_lbl[i]), max_area * 2)
        if L is None: nxt.append(i)
        else: groups.setdefault(L, []).append(i)
    for L, idx in groups.items():
        area_L = segmentation(lv)['st'][L, cv2.CC_STAT_AREA]
        if len(idx) == 1 and area_L <= max_area:
            assign[idx[0]] = (lv, L)
        else:
            # numbers sharing an area: remember it, then try the next level to separate them
            if area_L <= max_area * len(idx):
                shared_groups.setdefault((lv, L), list(idx))
                for i in idx: first_shared.setdefault(i, (lv, L))
            nxt += idx
    pending = nxt
# still sharing at every level: split their first sensible shared area between the numbers in it
for i in pending:
    if i in first_shared: assign[i] = first_shared[i]
# Last resort, one plot at a time: close lines ever more strongly inside a window around the plot only,
# until its area is closed (does not run to the window edge) and plot-sized.
local_polys = {}
side = math.sqrt(max_area / 6) if max_area != float('inf') else 300
# pixels per sq. yd from plots already found, to size the window / limit for big plots
_r = [plots_lbl[i]['size'] / segmentation(lv)['st'][L, cv2.CC_STAT_AREA] for i, (lv, L) in assign.items() if plots_lbl[i].get('size')]
yd_per_px = float(np.median(_r)) if _r else None
for i in range(len(plots_lbl)):
    if i in assign: continue
    pl = plots_lbl[i]
    expected = pl['size'] / yd_per_px if (pl.get('size') and yd_per_px) else side * side
    limit = max(max_area, expected * 1.6)
    R_ = int(max(side * 1.8, math.sqrt(expected) * 1.6))
    X, Y = int(pl['x']), int(pl['y'])
    x0_, y0_ = max(X - R_, 0), max(Y - R_, 0)
    walls0 = (1 - free_base[y0_:Y + R_, x0_:X + R_]).astype(np.uint8)
    for k in (21, 31, 41, 55, 71):
        walls = cv2.morphologyEx(walls0, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        fr = (1 - walls).astype(np.uint8)
        n_, lab_, st_, _ = cv2.connectedComponentsWithStats(fr, connectivity=4)
        hit = None
        for L in sorted(range(1, n_), key=lambda L: st_[L, cv2.CC_STAT_AREA]):
            ar = st_[L, cv2.CC_STAT_AREA]
            if ar < min_area_of(pl) or ar > limit: continue
            x, y, w, h = st_[L, :4]
            if x == 0 or y == 0 or x + w >= fr.shape[1] or y + h >= fr.shape[0]: continue     # still open
            sub = (lab_[y:y + h, x:x + w] == L).astype(np.uint8)
            c = max(cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
            pts = cv2.approxPolyDP(c, 1.5, True)[:, 0, :].astype(float) + [x + x0_, y + y0_]
            if len(pts) < 3: continue
            p = Polygon(pts).buffer(0)
            if p.geom_type == 'MultiPolygon': p = max(p.geoms, key=lambda q: q.area)
            if p.contains(Point(pl['x'], pl['y'])): hit = p; break
        if hit is not None:
            local_polys[i] = (k, hit); break
if local_polys: print('closed one at a time:', sorted((plots_lbl[i]['n'], k) for i, (k, _) in local_polys.items()))
unplaced = [plots_lbl[i]['n'] for i in range(len(plots_lbl)) if i not in assign and i not in local_polys]
by_area = {}
for i, key in assign.items(): by_area.setdefault(key, []).append(plots_lbl[i])
levels_used = {}
for (lv, L) in by_area: levels_used[f'{lv[0]}{lv[1]}'] = levels_used.get(f'{lv[0]}{lv[1]}', 0) + 1
print('plot areas closed at line-thickening level (px):', dict(sorted(levels_used.items())))

plots = []
dups = {k: v for k, v in by_area.items() if len(v) > 1}
for key, labels in by_area.items():
    p = poly_of(*key).buffer(1.5, join_style=2).buffer(2.5, join_style=2).buffer(-2.5, join_style=2).simplify(1.0)
    if p.geom_type == 'MultiPolygon': p = max(p.geoms, key=lambda q: q.area)
    sharers = [plots_lbl[i] for i in shared_groups.get(key, [])] or labels
    if len(sharers) > 1:
        # numbers that share an area at every level (no line between them): split between the numbers
        from shapely.ops import voronoi_diagram
        from shapely.geometry import MultiPoint
        cells = voronoi_diagram(MultiPoint([(q['x'], q['y']) for q in sharers]), envelope=p.buffer(50))
        for q in labels:
            cell = next((c for c in cells.geoms if c.contains(Point(q['x'], q['y']))), None)
            if cell is None: continue
            part = p.intersection(cell)
            if part.geom_type == 'MultiPolygon': part = max(part.geoms, key=lambda r_: r_.area)
            plots.append(dict(n=q['n'], p=np.array(part.exterior.coords[:-1]).round(1).ravel().tolist(), split=True, **({'size': q['size']} if q['size'] else {}),
                              label=dict(x=round(q['x'], 1), y=round(q['y'], 1), h=round(q['h'], 1), angle=round(q['angle'], 4))))
        continue
    q = labels[0]
    plots.append(dict(n=q['n'], p=np.array(p.exterior.coords[:-1]).round(1).ravel().tolist(), **({'size': q['size']} if q['size'] else {}),
                      label=dict(x=round(q['x'], 1), y=round(q['y'], 1), h=round(q['h'], 1), angle=round(q['angle'], 4))))
for i, (k, p) in local_polys.items():
    q = plots_lbl[i]
    p = p.buffer(1.5, join_style=2).simplify(1.0)
    plots.append(dict(n=q['n'], p=np.array(p.exterior.coords[:-1]).round(1).ravel().tolist(), **({'size': q['size']} if q['size'] else {}),
                      label=dict(x=round(q['x'], 1), y=round(q['y'], 1), h=round(q['h'], 1), angle=round(q['angle'], 4))))
lab, stats = segmentation(LEVELS[0])['lab'], segmentation(LEVELS[0])['st']
nlab = stats.shape[0]
areas = stats[:, cv2.CC_STAT_AREA]
taken = {L for (lv, L) in by_area if lv == LEVELS[0]}
free = free_base

# Fallback for a plot that never closed (a dimension label written over its dividing line): plots are
# numbered along a row, so if n-1 and n+1 were found, plot n is the space between them.
by_n = {p['n']: p for p in plots}
for n_ in list(unplaced):
    k = int(n_)
    a_, b_ = by_n.get(str(k - 1)), by_n.get(str(k + 1))
    if not a_ or not b_: continue
    pa, pb = Polygon(np.array(a_['p']).reshape(-1, 2)), Polygon(np.array(b_['p']).reshape(-1, 2))
    if pa.distance(pb) > 3 * math.sqrt(max(pa.area, pb.area)): continue
    gap = pa.union(pb).convex_hull.difference(pa.buffer(1)).difference(pb.buffer(1))
    q = next(pl for pl in plots_lbl if pl['n'] == n_)
    parts = [g for g in (gap.geoms if hasattr(gap, 'geoms') else [gap]) if g.geom_type == 'Polygon' and g.contains(Point(q['x'], q['y']))]
    if not parts: continue
    g = parts[0].buffer(-1).buffer(1, join_style=2)
    if g.geom_type == 'MultiPolygon': g = max(g.geoms, key=lambda r_: r_.area)
    # plausible size: between the two neighbours' areas, or matching its printed size
    if not (0.4 * min(pa.area, pb.area) < g.area < 2.5 * max(pa.area, pb.area)): continue
    plots.append(dict(n=n_, p=np.array(g.exterior.coords[:-1]).round(1).ravel().tolist(), between=True, **({'size': q['size']} if q['size'] else {}),
                      label=dict(x=round(q['x'], 1), y=round(q['y'], 1), h=round(q['h'], 1), angle=round(q['angle'], 4))))
    unplaced.remove(n_)
    print(f'plot {n_}: traced as the space between plots {k - 1} and {k + 1}')

# Last pass (text layouts): plot-sized areas that ended up without a number -> read their centre
if a.label == 'text' and plots:
    from rapidocr_onnxruntime import RapidOCR
    _ocr2 = RapidOCR()
    have_n = {p['n'] for p in plots}
    med_area = float(np.median([Polygon(np.array(p['p']).reshape(-1, 2)).area for p in plots]))
    used_L = {L for (lv, L) in by_area if lv == LEVELS[0]}
    S0 = segmentation(LEVELS[0])
    extra = 0
    for L in range(1, S0['st'].shape[0]):
        if L in used_L: continue
        ar = S0['st'][L, cv2.CC_STAT_AREA]
        if not (0.45 * med_area < ar < 4 * med_area): continue
        p = poly_of(LEVELS[0], L)
        if p is None or p.area < 0.45 * med_area: continue
        if p.intersection(unary_union([Polygon(np.array(q['p']).reshape(-1, 2)).buffer(0) for q in plots])).area > 0.2 * p.area: continue
        c_ = p.representative_point(); x, y, w, h = S0['st'][L, :4]
        crop = img[y:y + h, x:x + w]
        k_ = max(1.0, 900.0 / max(w, h))
        res, _ = _ocr2(cv2.resize(crop, None, fx=k_, fy=k_, interpolation=cv2.INTER_CUBIC))
        toks = sorted([(float(np.array(b_)[:, 1].mean()), re.sub(r'[^0-9.]', '', t_)) for b_, t_, c2 in (res or [])])
        ints_ = [t_ for _, t_ in toks if INT.match(t_ or 'x')]
        decs = [t_ for _, t_ in toks if NUM.match(t_ or 'x') and '.' in t_]
        # accept only a number that fits the sequence: within the range already found, next to plot n-1 or n+1
        max_found = max(int(q['n']) for q in plots)
        near = [q for q in plots if Polygon(np.array(q['p']).reshape(-1, 2)).distance(p) < 0.6 * math.sqrt(med_area)]
        fits = lambda n: any(abs(int(q['n']) - n) == 1 for q in near)
        if len(ints_) >= 1 and ints_[0] not in have_n and 1 <= int(ints_[0]) <= max_found and fits(int(ints_[0])):
            n_ = str(int(ints_[0])); have_n.add(n_)
            pp = p.buffer(1.5, join_style=2).simplify(1.0)
            plots.append(dict(n=n_, p=np.array(pp.exterior.coords[:-1]).round(1).ravel().tolist(), **({'size': float(decs[0])} if decs else {}),
                              label=dict(x=round(c_.x, 1), y=round(c_.y, 1), h=20.0, angle=0.0)))
            extra += 1
            print(f'plot {n_}: read from its unlabelled area')
    if n_ in unplaced if False else False: pass

# hand-measured outlines (documented per project) for plots that never close automatically
if a.fixes:
    have = {p['n'] for p in plots}
    for fx in json.load(open(a.fixes))['plots']:
        if fx['n'] in have:
            if not fx.get('override'): continue
            plots = [p_ for p_ in plots if p_['n'] != fx['n']]    # replace a mis-traced outline
        poly = Polygon(np.array(fx['p'], float).reshape(-1, 2))
        q = next((pl for pl in plots_lbl if pl['n'] == fx['n']), None)
        lx, ly = (q['x'], q['y']) if q else (poly.representative_point().x, poly.representative_point().y)
        hh = q['h'] if q else 40.0
        plots.append(dict(n=fx['n'], p=[round(v, 1) for v in fx['p']], fixed=True, **({'size': fx['size']} if fx.get('size') else {}),
                          label=dict(x=round(lx, 1), y=round(ly, 1), h=round(hh, 1), angle=(q['angle'] if (q and fx.get('override')) else 0.0))))
        if fx['n'] in unplaced: unplaced.remove(fx['n'])
        print(f"plot {fx['n']}: hand-measured outline")

# sizes must agree with the drawn plot area (a misread digit gives a wrong size: drop it, never show it)
ratios = [p['size'] / Polygon(np.array(p['p']).reshape(-1, 2)).area for p in plots if p.get('size')]
dropped_sizes = 0
if ratios:
    med_r = float(np.median(ratios))
    for p in plots:
        if p.get('size'):
            r_ = p['size'] / Polygon(np.array(p['p']).reshape(-1, 2)).area
            if abs(r_ / med_r - 1) > 0.15 and not a.keep_sizes:
                p.pop('size'); dropped_sizes += 1
print('sizes dropped as inconsistent with the drawn area:', dropped_sizes)

# duplicate plot numbers (misread digits): keep the most confident, report the rest
seen = {}
for p in plots: seen.setdefault(p['n'], []).append(p)
dup_numbers = {n: len(v) for n, v in seen.items() if len(v) > 1}

# ───────────── roads & greens ─────────────
plot_union = unary_union([Polygon(np.array(p['p']).reshape(-1, 2)).buffer(0) for p in plots])
med = np.median([Polygon(np.array(p['p']).reshape(-1, 2)).area for p in plots]) if plots else 1
reach = math.sqrt(med) * 0.9
def mask_polys(mask, min_area, keep):
    res = []
    n, lb, st, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=4)
    for L in range(1, n):
        if st[L, cv2.CC_STAT_AREA] < min_area: continue
        x, y, w, h = st[L, :4]
        sub = (lb[y:y + h, x:x + w] == L).astype(np.uint8)
        cnts, hier = cv2.findContours(sub, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        if not cnts: continue
        outer = max(range(len(cnts)), key=lambda i: cv2.contourArea(cnts[i]) if hier[0][i][3] == -1 else -1)
        pts = cv2.approxPolyDP(cnts[outer], 2.0, True)[:, 0, :].astype(float) + [x, y]
        if len(pts) < 3: continue
        poly = Polygon(pts).buffer(0)
        if poly.geom_type == 'MultiPolygon': poly = max(poly.geoms, key=lambda g: g.area)
        if not keep(poly): continue
        holes = [ (cv2.approxPolyDP(cnts[i], 2.0, True)[:, 0, :].astype(float) + [x, y]).round(1).ravel().tolist()
                  for i in range(len(cnts)) if hier[0][i][3] == outer and cv2.contourArea(cnts[i]) > 400 ]
        res.append(dict(o=np.array(poly.exterior.coords[:-1]).round(1).ravel().tolist(), h=holes))
    return res
near_plots = plot_union.buffer(reach)
if a.roads == 'gray':
    road_px = (hsv[..., 1] < 40) & (hsv[..., 2] > 40) & (hsv[..., 2] < 150) & mask_crop
else:
    road_px = np.isin(lab, [L for L in range(1, nlab) if L not in taken and areas[L] > med * 0.2]) & mask_crop
road_px = cv2.morphologyEx(road_px.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)).astype(bool)
roads = mask_polys(road_px, med * 0.3, lambda poly: poly.intersection(near_plots).area > 0.6 * poly.area)
greens = mask_polys(green & mask_crop, med * 0.15, lambda poly: poly.intersection(plot_union.buffer(reach * 2)).area > 0.5 * poly.area)

ints = sorted({int(p['n']) for p in plots})
missing = [i for i in range(1, (max(ints) if ints else 0) + 1) if i not in set(ints)]
print(f'plots {len(plots)} (max {max(ints) if ints else 0}) with size {sum(1 for p in plots if "size" in p)} | missing {len(missing)}: {missing[:60]}')
print(f'unplaced labels {len(unplaced)}: {unplaced[:30]} | numbers seen twice {dup_numbers} | areas with >1 number {len(dups)}')
print(f'roads {len(roads)} greens {len(greens)} | ovals with an unreadable number {len(unread_ovals)}')
json.dump(dict(source=os.path.basename(a.image), units='image-px', page=[W, H], plots=plots, roads=roads, greens=greens, water=[],
               missing=missing, unplaced=unplaced, duplicates=dup_numbers, unread=unread_ovals), open(a.out, 'w'))
