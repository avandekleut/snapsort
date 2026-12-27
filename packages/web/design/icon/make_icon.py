"""Generates the snapsort app icon (S ribbon + arrowhead) as flat SVG paths.

Usage:  python3 make_icon.py            (writes SVGs + PNGs next to this file)
Needs ImageMagick (`magick`) for the PNG/ICO files. See README.md.
"""
import math, subprocess, os, shutil
from gen import build, turtle, resample, lerp, oklch, fit

HERE = os.path.dirname(os.path.abspath(__file__))
H = 8          # tail exit angle (degrees above horizontal), parallel to the top run
W = 182        # ribbon width
R = 188        # bowl radius
CAP = 0.2      # rectangle part of the rounded end cap, in ribbon widths
BG = '#0d1017'


def ramp(n, L0=0.40, L1=0.80):
    """Palette A: one hue (275), even steps in OKLCH lightness, chroma 0.20 -> 0.12."""
    return [oklch(lerp(L0, L1, i / (n - 1)), lerp(0.20, 0.12, i / (n - 1)), 275) for i in range(n)]


def ops(tail, r=R):
    return [('L', tail), ('A', r, -(185 - H)), ('L', 200), ('A', r, 175), ('L', 130)]


def clip(poly, P, t, sign, off):
    f = lambda p: sign * ((p[0] - P[0]) * t[0] + (p[1] - P[1]) * t[1]) - off
    out = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        fa, fb = f(a), f(b)
        if fa >= 0:
            out.append(a)
        if (fa >= 0) != (fb >= 0):
            u = fa / (fa - fb)
            out.append((a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])))
    return out


def shapes(n=8, gapf=15 / 140, width=W, cap=True, palette=None):
    """n equal ribbon segments (+ rounded end cap) with constant-width gaps."""
    gap = gapf * width
    c0 = turtle(ops(0.001), (0, 0), -H)
    rest = sum(math.dist(p, q) for p, q in zip(c0, c0[1:]))
    craw = turtle(ops(rest / (n - 1)), (0, 0), -H)
    P = palette or ramp(n + 1)
    sh, _ = build('x', craw, palette=P[1:], W=width, gap=gap, head_len=1.6 * width,
                  head_w=1.85, nseg=n, kw_raw=True)
    c, tot = resample(craw, 1.0)
    segL = tot / n

    def at(s):
        i = min(max(int(round(s)), 0), len(c) - 2)
        i0, i1 = max(i - 1, 0), min(i + 1, len(c) - 1)
        tx, ty = c[i1][0] - c[i0][0], c[i1][1] - c[i0][1]
        m = math.hypot(tx, ty)
        return c[i], (tx / m, ty / m)

    def strip(s0, s1):
        Lp, Rp, s = [], [], s0
        while True:
            (x, y), (tx, ty) = at(min(max(s, 0), len(c) - 2))
            nx, ny = -ty, tx
            Lp.append((x + nx * width / 2, y + ny * width / 2))
            Rp.append((x - nx * width / 2, y - ny * width / 2))
            if s >= s1:
                break
            s = min(s + 1, s1)
        return Lp + Rp[::-1]

    new = []
    for k in range(n):
        a = k * segL - (gap if k > 0 else 0)
        b = (k + 1) * segL + (gap if k < n - 1 else 2)
        poly = strip(max(a, 0), min(b, len(c) - 2))
        if k > 0 and gap:
            Pk, tk = at(k * segL)
            poly = clip(poly, Pk, tk, 1, gap / 2)
        if k < n - 1 and gap:
            Pk, tk = at((k + 1) * segL)
            poly = clip(poly, Pk, tk, -1, gap / 2)
        new.append((poly, P[1 + k]))
    sh = new + sh[n:]  # + arrowhead (same colour as the top segment)
    if cap:
        t = (math.cos(math.radians(-H)), math.sin(math.radians(-H)))
        nn = (-t[1], t[0])
        x0, y0 = craw[0]
        Q = lambda u, v: (x0 + t[0] * u + nn[0] * v, y0 + t[1] * u + nn[1] * v)
        u1, u2 = -gap, -gap - CAP * width
        pts = [Q(u1, width / 2), Q(u2, width / 2)]
        pts += [Q(u2 + (width / 2) * math.cos(a), (width / 2) * math.sin(a))
                for a in [math.pi / 2 + math.pi * i / 24 for i in range(1, 24)]]
        pts += [Q(u2, -width / 2), Q(u1, -width / 2)]
        sh = [(pts, P[0])] + sh
    return sh


def bbox(sh):
    xs = [x for p, _ in sh for x, y in p]
    ys = [y for p, _ in sh for x, y in p]
    return min(xs), min(ys), max(xs), max(ys)


def svg(sh, pad, bg=None, rad=0, size=512, stroke=1.2):
    """Square viewBox cropped to the artwork, `pad` = padding as a fraction of the side."""
    x0, y0, x1, y1 = bbox(sh)
    side = max(x1 - x0, y1 - y0) * (1 + 2 * pad)
    vx = (x0 + x1) / 2 - side / 2
    vy = (y0 + y1) / 2 - side / 2
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vx:.1f} {vy:.1f} {side:.1f} {side:.1f}" width="{size}" height="{size}">']
    if bg:
        o.append(f'<rect x="{vx:.1f}" y="{vy:.1f}" width="{side:.1f}" height="{side:.1f}" rx="{rad * side / 512:.1f}" fill="{bg}"/>')
    for poly, col in sh:
        d = 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in poly) + 'Z'
        o.append(f'<path d="{d}" fill="{col}" stroke="{col}" stroke-width="{stroke}" stroke-linejoin="round"/>')
    o.append('</svg>')
    return '\n'.join(o)


def write(name, text):
    with open(os.path.join(HERE, name), 'w') as f:
        f.write(text)


def png(svgname, pngname, px, flat=False):
    subprocess.run(['magick', '-background', BG if flat else 'none', '-density', '1200',
                    os.path.join(HERE, svgname), '-resize', f'{px}x{px}'] + (['-alpha', 'remove'] if flat else []) + ['-depth', '8',
                    os.path.join(HERE, pngname)], check=True)


if __name__ == '__main__':
    full = shapes()
    write('icon.svg', svg(full, 0.02))                 # favicon.svg + header (tight, transparent)
    # 16px favicon: no gaps, bolder ribbon, narrower colour range (reads on light and dark tabs)
    small = shapes(n=8, gapf=0, width=W * 1.28, palette=ramp(9, 0.46, 0.74))
    write('icon-16.svg', svg(small, 0.0))
    for px, margin in ((180, 0.11), (192, 0.10), (512, 0.10)):
        n = {180: 'apple-touch-icon', 192: 'icon-192', 512: 'icon-512'}[px]
        write(n + '.svg', svg(full, margin, BG, 0))    # square, no rounding (OS rounds)
        png(n + '.svg', n + '.png', px, flat=True)
    png('icon.svg', 'icon-32.png', 32)
    png('icon-16.svg', 'icon-16.png', 16)
    subprocess.run(['magick', os.path.join(HERE, 'icon-16.png'), os.path.join(HERE, 'icon-32.png'),
                    os.path.join(HERE, 'favicon.ico')], check=True)
