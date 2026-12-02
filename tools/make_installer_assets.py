"""Draws what the Windows installer needs, into build/installer-assets/ (git-ignored):

    python tools/make_installer_assets.py        (from the repository root; packaging/build-installer.ps1 runs it)

  StellarVisor.ico          the app icon: 16 to 40 px drawn by hand (pixel-aligned, as StellarHub draws its small
                            sizes), 48 px and up from src-tauri/icons/icon.png
  wizard-*.png              the installer artwork, at every size Inno Setup asks for (100 to 250 % scaling), drawn
                            the same way as StellarHub's (packaging/make_assets.py there)
  icons/<kind>.ico          one icon per kind of file StellarVisor opens: a white sheet with a folded corner, the
                            kind's mark in its colour and the StellarVisor tile as a badge in the lower right corner
                            (16, 20, 24, 32, 40, 48, 64 and 256 px, each drawn at its own size)
  icons-preview.png         every file icon at 256, 48 and 16 px, on a light and a dark background, for review

Needs Python 3 and Pillow. Nothing here is a binary to keep in sync: change a drawing and run it again."""
import math
import os
import random

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "build", "installer-assets")
FONTS = os.path.join(ROOT, "src", "fonts")
LOGO_PNG = os.path.join(ROOT, "src-tauri", "icons", "icon.png")

CORAL, ICE = (255, 122, 102), (158, 214, 255)
NAVY = (10, 17, 34)


# ---------------------------------------------------------------- helpers (as in StellarHub's stellarhub/tray.py)

def _field(w, h, fn, res=96):
    """a smooth RGBA field: fn(u, v) -> (r, g, b, a) evaluated on a small grid, then scaled up"""
    gw, gh = res, max(2, round(res * h / w))
    small = Image.new("RGBA", (gw, gh))
    small.putdata([fn((x + .5) / gw, (y + .5) / gh) for y in range(gh) for x in range(gw)])
    return small.resize((w, h), Image.BICUBIC)


def _mix(a, b, t):
    t = 0.0 if t < 0 else 1.0 if t > 1 else t
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def _layer(s, color, mask):
    im = Image.new("RGBA", (s, s) if isinstance(s, int) else s, color + (0,))
    im.putalpha(mask)
    return im


def _hex(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def _font(name, size, weight):
    f = ImageFont.truetype(os.path.join(FONTS, name), size)
    try:
        f.set_variation_by_axes([weight])
    except (OSError, AttributeError):
        pass
    return f


# ---------------------------------------------------------------- the logo

def logo(size=64, tile=True):
    """The StellarVisor icon, drawn as src/img/logo.svg: StellarHub's tile and ice ring (stellarhub/tray.py there)
    around a coral sheet of paper with its corner folded, where StellarHub has its planet. Small sizes use a
    simplified, pixel-aligned drawing (the sheet a little larger, its edges on whole pixels, from 32 px its lines of
    text); from 48 px up it gets the shading, the ring's shadow on the sheet, the glow and a few stars.
    tile=False draws only the sheet and its ring (the installer artwork puts them on its own sky)."""
    tier = 0 if size <= 20 else 1 if size <= 40 else 2
    k = 16 if size <= 40 else 8 if size <= 128 else max(2, min(4, 2400 // size))  # drawn large, then scaled down
    s = size * k
    u = s / 256                                       # one unit of src/img/logo.svg on the canvas
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))

    # --- the tile
    inset = (0, .03, .04)[tier] * s
    radius = (.22, .22, .225)[tier] * s
    box = (inset, inset, s - inset - 1, s - inset - 1)
    clip = Image.new("L", (s, s), 0)
    ImageDraw.Draw(clip).rounded_rectangle(box, radius=radius, fill=255)
    if tile:
        top, bottom = (27, 42, 78), (7, 11, 22)
        warm = (58, 30, 44)

        def bg(u_, v):
            c = _mix(top, bottom, v ** .85)
            d = math.hypot(u_ - .48, v - .6) / .5
            c = _mix(c, warm, (1 - d) * .55 if d < 1 else 0)
            d2 = math.hypot(u_ - .82, v - .12) / .45
            c = _mix(c, (30, 52, 84), (1 - d2) * .5 if d2 < 1 else 0)
            return c + (255,)
        space = _field(s, s, bg, res=48)
        if tier == 2:  # a few faint stars, away from the sheet and its ring
            rnd = random.Random(11)
            sd = ImageDraw.Draw(space)
            for _ in range(18):
                x, y = rnd.uniform(.1, .9) * s, rnd.uniform(.08, .92) * s
                if math.hypot(x / s - .5, y / s - .53) < .3:
                    continue
                r = s * rnd.choice((.0045, .0045, .006, .008))
                sd.ellipse((x - r, y - r, x + r, y + r),
                           fill=_mix((40, 60, 100), (230, 242, 255), rnd.uniform(.4, 1)) + (255,))
            # the faint coral glow behind the sheet (logo.svg: r 70 at 128, 136, 14 %, blurred)
            glow = Image.new("L", (s, s), 0)
            ImageDraw.Draw(glow).ellipse((58 * u, 66 * u, 198 * u, 206 * u), fill=36)
            space.alpha_composite(_layer(s, CORAL, glow.filter(ImageFilter.GaussianBlur(13 * u))))
        img.paste(space, (0, 0), clip)
        rim = Image.new("L", (s, s), 0)
        ImageDraw.Draw(rim).rounded_rectangle(box, radius=radius, outline=255,
                                              width=max(1, round(s * (.012, .01, .007)[tier])))
        fade = Image.linear_gradient("L").resize((s, s)).point(
            lambda v: int((70, 90, 120)[tier] * max(0, 1 - v / 160) ** 1.5))
        img.alpha_composite(_layer(s, (200, 228, 255), ImageChops.multiply(rim, fade)))

    # --- geometry (fractions of the canvas; tier 2 is logo.svg's, the small tiers a little bolder)
    cx, cy = .5 * s, .53 * s
    rx, ry = (.42, .41, .385)[tier] * s, (.15, .145, .135)[tier] * s
    rw = (.1, .08, .064)[tier] * s
    tilt = 16 if tier == 0 else 20
    px = s / size                                     # one icon pixel on the canvas
    snap = (lambda v: round(v / px) * px) if tier < 2 else (lambda v: v)
    if tier == 0:  # pixel-align the sheet: whole pixels, centred on the grid
        w, h = 2 * round(size * .25), round(size * .62)
        x0, y0 = (size - w) / 2 * px, round(size / 2 - h / 2 + .3) * px
        x1, y1 = x0 + w * px, y0 + h * px
        fold, rad = round(size * .19) * px, .6 * px
        cx, cy = size / 2 * px, size / 2 * px
    else:
        g = 1.0 if tier == 2 else 1.12               # the sheet's scale around its centre (128, 136)
        x0, y0 = snap(128 * u - 46 * g * u), snap(136 * u - 58 * g * u)
        x1, y1 = snap(128 * u + 46 * g * u), snap(136 * u + 58 * g * u)
        fold, rad = snap(24 * g * u), 10 * u
        if tier == 1:
            cy = (y0 + y1) / 2

    ring = Image.new("L", (s, s), 0)
    ImageDraw.Draw(ring).ellipse((cx - rx, cy - ry, cx + rx, cy + ry), outline=255, width=round(rw))
    upper = Image.new("L", (s, s), 0)
    ImageDraw.Draw(upper).rectangle((0, 0, s, cy), fill=255)
    ring = ring.rotate(tilt, resample=Image.BICUBIC, center=(cx, cy))
    upper = upper.rotate(tilt, resample=Image.NEAREST, center=(cx, cy))
    big = size >= 200
    if big:
        upper = upper.filter(ImageFilter.GaussianBlur(s * .035))

    def hint(m):
        """small sizes: snap each shape's edge pixels toward fully on or off, so lines stay crisp"""
        if tier == 2:
            return m
        lo, hi = (45, 175) if tier == 0 else (35, 220)
        return m.resize((size, size), Image.BOX).point(
            lambda v: 0 if v < lo else 255 if v > hi else int((v - lo) * 255 / (hi - lo))).resize((s, s), Image.NEAREST)
    ring = hint(ring)
    back = ImageChops.multiply(ring, upper)
    front = ImageChops.subtract(ring, back)
    if tier:
        gp = s * .011
        wide = Image.new("L", (s, s), 0)
        ImageDraw.Draw(wide).ellipse((cx - rx - gp, cy - ry - gp, cx + rx + gp, cy + ry + gp), outline=255,
                                     width=round(rw + 2 * gp))
        wide = wide.rotate(tilt, resample=Image.BICUBIC, center=(cx, cy))
        wide = ImageChops.subtract(hint(wide), upper)

    def ring_color(dim):
        def f(u_, v):
            c = _mix((226, 244, 255), ICE, u_ * 1.3) if not dim else _mix((150, 200, 240), (104, 158, 214), u_)
            return c + (255,)
        return _field(s, s, f, res=24)
    b = ring_color(True) if tier else _layer(s, (120, 176, 230), back)
    b.putalpha(back)
    img.alpha_composite(b)

    # --- the sheet: coral, lit from the top left (logo.svg: #FFB29E, #FF7F6B at 55 %, #C94450)
    sheet = Image.new("L", (s, s), 0)
    ImageDraw.Draw(sheet).polygon(_sheet_poly(x0, y0, x1, y1, rad, fold), fill=255)
    sheet = hint(sheet)
    sx, sy, sw, sh_ = x0 / s, y0 / s, (x1 - x0) / s, (y1 - y0) / s

    def coral(u_, v):
        t = ((u_ - sx) * sw + (v - sy) * sh_) / (sw * sw + sh_ * sh_)  # along the gradient's diagonal
        if tier == 0:
            return _mix((255, 162, 140), (234, 100, 86), t) + (255,)
        c = _mix((255, 178, 158), (255, 127, 107), t / .55) if t < .55 else _mix((255, 127, 107), (201, 68, 80),
                                                                                (t - .55) / .45)
        return c + (255,)
    paper = _field(s, s, coral, res=64)
    paper.putalpha(sheet)
    img.alpha_composite(paper)

    d = ImageDraw.Draw(img)
    if size >= 32:  # four lines of text (logo.svg: y 116, 134, 152 and 170, 7 wide, round ends)
        lines = Image.new("L", (s, s), 0)
        ld = ImageDraw.Draw(lines)
        if tier == 2:
            lw, ys, x_ = 7 * u, (116, 134, 152, 170), 98 * u
            ends = (140, 158, 158, 132)
            for yy, xe in zip(ys, ends):
                ld.line((x_, yy * u, xe * u, yy * u), fill=255, width=round(lw))
                for xx in (x_, xe * u):
                    ld.ellipse((xx - lw / 2, yy * u - lw / 2, xx + lw / 2, yy * u + lw / 2), fill=255)
        else:  # whole pixels, one apart
            lx = x0 + 2 * px
            top_ = y0 + fold + px
            n = 3 if size >= 40 else 2
            for i in range(n):
                yy = top_ + i * 2 * px
                xe = (x1 - 2 * px) if i in (1, 2) else (x1 - fold - px)
                ld.rectangle((lx, yy, xe - 1, yy + px - 1), fill=255)
        img.alpha_composite(_layer(s, (255, 217, 204), ImageChops.multiply(lines, sheet)))
    # the folded corner
    fx = x1 - fold
    rr = 6 * u if tier == 2 else 0
    if rr:  # its inner corner rounded (logo.svg: A6 6)
        ccx, ccy = fx + rr, y0 + fold - rr
        pts = [(fx, y0)] + [(ccx + rr * math.cos(math.radians(180 - 90 * i / 8)),
                             ccy + rr * math.sin(math.radians(180 - 90 * i / 8))) for i in range(9)] + [(x1, y0 + fold)]
    else:
        pts = [(fx, y0), (fx, y0 + fold), (x1, y0 + fold)]
    flap = Image.new("L", (s, s), 0)
    ImageDraw.Draw(flap).polygon(pts, fill=255)
    if tier < 2:
        flap = hint(flap)
    img.alpha_composite(_layer(s, (255, 211, 196), flap))
    body = ImageChops.lighter(sheet, flap)

    if tier == 2:  # the ring's shadow on the sheet
        sh = front.transform((s, s), Image.AFFINE, (1, 0, 0, 0, 1, s * .028)).filter(
            ImageFilter.GaussianBlur(s * (.022 if big else .008)))
        sh = ImageChops.multiply(sh, body).point(lambda v: int(v * (.36 if big else .5)))
        img.alpha_composite(_layer(s, (90, 16, 34), sh))
    if tier:  # a sliver of space between the ring and the sheet
        gap = ImageChops.multiply(ImageChops.subtract(wide, front), body).point(lambda v: int(v * (.45 if big else .85 if tier == 2 else .6)))
        if big:
            gap = gap.filter(ImageFilter.GaussianBlur(s * .004))
        img.alpha_composite(_layer(s, (24, 20, 40), gap))
    f = ring_color(False) if tier else _layer(s, (196, 234, 255), front)
    f.putalpha(front)
    img.alpha_composite(f)

    if tile:
        img.putalpha(ImageChops.multiply(img.getchannel("A"), clip))
    return img.resize((size, size), Image.LANCZOS if k <= 8 else Image.BOX)


_PNG = None


def app_icon(size):
    """16 to 40 px drawn for their size; 48 px and up are the app's own icon (src-tauri/icons/icon.png) scaled down"""
    global _PNG
    if size <= 40:
        return logo(size)
    if _PNG is None:
        _PNG = Image.open(LOGO_PNG).convert("RGBA")
    return _PNG.resize((size, size), Image.LANCZOS)


def save_ico(path, frames):
    sizes = sorted(frames)
    imgs = [frames[s] for s in sizes]
    imgs[-1].save(path, format="ICO", sizes=[(s, s) for s in sizes], append_images=imgs[:-1], bitmap_format="png")


# ---------------------------------------------------------------- the installer artwork (as StellarHub's)

SPACE_TOP, SPACE_BOTTOM = (6, 10, 20), (14, 22, 42)


def _space(w, h, seed):
    m = Image.linear_gradient("L").resize((w, h), Image.BICUBIC)
    img = Image.composite(Image.new("RGBA", (w, h), SPACE_BOTTOM + (255,)),
                          Image.new("RGBA", (w, h), SPACE_TOP + (255,)), m)
    for col, alpha, (gx, gy), gr in ((CORAL, 30, (.1, .95), .7), (ICE, 18, (.95, .05), .6), (CORAL, 22, (.5, .4), .45)):
        glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        r = w * gr
        ImageDraw.Draw(glow).ellipse((w * gx - r, h * gy - r, w * gx + r, h * gy + r), fill=col + (alpha,))
        img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(r * .5)))
    rnd = random.Random(seed)
    stars = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stars)
    for _ in range(int(w * h / 1500)):
        x, y = rnd.random() * w, rnd.random() * h
        s = rnd.choice((.6, .6, .8, 1, 1.3)) * w / 202
        a = rnd.randint(50, 210)
        col = ICE if rnd.random() < .25 else (255, 255, 255)
        sd.ellipse((x - s / 2, y - s / 2, x + s / 2, y + s / 2), fill=col + (a,))
    return Image.alpha_composite(img, stars)


def wizard_large(w, h):
    """Welcome and finish pages: the logo large, faint orbits around it, the name below."""
    k = 2
    W, H = w * k, h * k
    img = _space(W, H, seed=7)
    cx, cy = W * .5, H * .38
    orbits = Image.new("L", (W, H), 0)
    od = ImageDraw.Draw(orbits)
    lw = max(1, round(W / 202 * 1.1))
    for rx, ry, a in ((.62, .19, 60), (.86, .27, 40), (1.18, .37, 26)):
        od.ellipse((cx - W * rx, cy - W * ry, cx + W * rx, cy + W * ry), outline=a, width=lw)
    orbits = orbits.rotate(20, resample=Image.BICUBIC, center=(cx, cy))
    layer = Image.new("RGBA", (W, H), ICE + (0,))
    layer.putalpha(orbits)
    img = Image.alpha_composite(img, layer)
    md = ImageDraw.Draw(img)
    t, a = math.radians(130), math.radians(20)
    ox, oy = W * (.62 - .0055) * math.cos(t), W * (.19 - .0055) * math.sin(t)
    mx, my, mr = cx + ox * math.cos(a) + oy * math.sin(a), cy - ox * math.sin(a) + oy * math.cos(a), W * .018
    md.ellipse((mx - mr, my - mr, mx + mr, my + mr), fill=(255, 196, 182, 230))
    halo = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    r = W * .3
    ImageDraw.Draw(halo).ellipse((cx - r, cy - r, cx + r, cy + r), fill=CORAL + (50,))
    img = Image.alpha_composite(img, halo.filter(ImageFilter.GaussianBlur(W * .12)))
    g = logo(int(W * 1.1), tile=False)
    img.alpha_composite(g, (int(cx - g.width * .5), int(cy - g.height * .53)))
    f = _font("unbounded-latin.woff2", int(W * .1), 560)
    text = "StellarVisor"
    tw = f.getlength(text)
    if tw > W * .9:  # a longer name than StellarHub's: keep a margin on both sides
        f = _font("unbounded-latin.woff2", int(W * .1 * W * .9 / tw), 560)
        tw = f.getlength(text)
    ty = H * .79
    ImageDraw.Draw(img).text((cx - tw / 2, ty), text, font=f, fill=(238, 242, 249, 255))
    lw2, lh = W * .16, max(2, round(W * .011))
    bar = Image.linear_gradient("L").rotate(90).resize((int(lw2), lh))
    line = Image.composite(Image.new("RGBA", bar.size, ICE + (255,)), Image.new("RGBA", bar.size, CORAL + (255,)), bar)
    img.alpha_composite(line, (int(cx - lw2 / 2), int(ty + W * .175)))
    return img.resize((w, h), Image.LANCZOS).convert("RGB")


def wizard_small(size):
    return app_icon(size)


def wizard_back(w, h):
    """Background of every wizard page: the app's navy, barely-there stars and glows, one faint orbit."""
    m = Image.linear_gradient("L").resize((w, h), Image.BICUBIC)
    img = Image.composite(Image.new("RGBA", (w, h), (6, 10, 20, 255)), Image.new("RGBA", (w, h), (11, 18, 36, 255)), m)
    for col, alpha, (gx, gy), gr in ((CORAL, 16, (.02, 1.0), .42), (ICE, 10, (1.0, .0), .4)):
        glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        r = w * gr
        ImageDraw.Draw(glow).ellipse((w * gx - r, h * gy - r, w * gx + r, h * gy + r), fill=col + (alpha,))
        img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(r * .5)))
    k = 2
    orbit = Image.new("L", (w * k, h * k), 0)
    ox, oy, rx, ry, a = w * k * .98, h * k * 1.02, w * k * .62, h * k * .3, math.radians(14)
    pts = [(ox + rx * math.cos(t) * math.cos(a) + ry * math.sin(t) * math.sin(a),
            oy - rx * math.cos(t) * math.sin(a) + ry * math.sin(t) * math.cos(a))
           for t in (i * math.pi / 180 for i in range(361))]
    ImageDraw.Draw(orbit).line(pts, fill=24, width=max(1, round(k * w / 596)))
    orbit = orbit.resize((w, h), Image.LANCZOS)
    layer = Image.new("RGBA", (w, h), ICE + (0,))
    layer.putalpha(orbit)
    img = Image.alpha_composite(img, layer)
    rnd = random.Random(5)
    stars = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stars)
    for _ in range(int(w * h / 5200)):
        x, y = rnd.random() * w, rnd.random() * h
        r = rnd.choice((.5, .5, .7, .9)) * w / 596
        col = ICE if rnd.random() < .3 else (255, 255, 255)
        sd.ellipse((x - r, y - r, x + r, y + r), fill=col + (rnd.randint(30, 110),))
    return Image.alpha_composite(img, stars).convert("RGB")


# ---------------------------------------------------------------- file icons

# kind -> colour: the app's tones, a little deeper so they read on a white sheet
KINDS = {
    "markdown": "#3B7CEB",  # blue
    "word": "#2457C5",      # Word blue
    "pdf": "#E0393F",       # red
    "json": "#E49A10",      # amber
    "yaml": "#DB8A0C",      # the JSON family
    "toml": "#D38F1A",
    "xml": "#E5A219",
    "table": "#EE7424",     # orange
    "code": "#F26450",      # coral
    "text": "#8792A6",      # grey
    "log": "#566683",       # slate
    "book": "#DD4C78",      # rose
    "mail": "#2C9FE3",      # sky
    "font": "#E0509F",      # pink
    "model": "#13A9C2",     # cyan
    "database": "#4F64C4",  # slate blue
    "zip": "#AE7330",       # amber brown
    "image": "#23A46A",     # green
    "diagram": "#1A9C8C",   # teal, the Diagrams viewer's mint a little deeper
    "subtitles": "#C9961A", # gold
    "calendar": "#E8604C",  # coral red
    "contacts": "#1E9E86",  # teal
    "audio": "#B8457E",     # raspberry, the music note
    "video": "#E0592A",     # flame, the screen with its play button
    # developer and system files
    "webarchive": "#0E7C9A", # deep cyan, the globe of a saved page
    "patch": "#5D9C2E",     # olive green, a plus over a minus
    "events": "#D06A2C",    # amber, the pulse of Windows' event logs
    "certificate": "#7A55C8", # violet, a card with its seal
    # photos and 3D printing
    "photo": "#1F8F5F",     # deep green, the Images family: a camera
    "gcode": "#E07B12",     # orange, a nozzle over the layers it lays
    # office, notebooks and money
    "slides": "#D24726",    # PowerPoint's orange red, a screen with a chart
    "notebook": "#F37626",  # Jupyter's orange, a ringed notebook
    "bank": "#1E8449",      # green, a bank's columns
    "invoice": "#B03A6E",   # plum, a receipt with its torn edge
}
ICO_SIZES = (16, 20, 24, 32, 40, 48, 64, 256)
WHITE = (255, 255, 255)
SUN = (244, 183, 64)

# Each tier is drawn on its own grid (G units across the icon): the sheet, its folded corner, where the kind's mark
# goes (a square of side `glyph` around its centre, the mark drawn on a 24-unit grid inside it) and the badge.
TIERS = {
    #      G    sheet (x0, y0, x1, y1)  radius fold border  mark centre, side   badge (x, y, size, gap)
    "S": (16, (1, 0, 14, 16), 1, 4, 1, (7.5, 6.5), 11, (10, 10, 6, 1)),
    "M": (32, (4, 1, 27, 31), 2, 7, 1, (15.5, 13), 19, (19, 19, 13, 1.5)),
    "L": (256, (42, 14, 214, 242), 16, 56, 3.5, (126, 112), 132, (162, 162, 90, 8)),
}

# 16 px: each mark drawn pixel by pixel. '#' the kind's colour, '+' a light tint of it, 'o' a darker shade,
# 'y' the sun of the image icon. (column, row) of its top-left pixel, then the rows.
PIXELS = {
    "markdown": (2, 4, ["#...#..#..",
                        "##.##..#..",
                        "#.#.#..#..",
                        "#...#.###.",
                        "#...#..#.."]),
    "word": (3, 4, ["#.......#",
                    "#.......#",
                    ".#..#..#.",
                    ".#.#.#.#.",
                    "..#...#.."]),
    "pdf": (2, 4, ["##..##..###",
                   "#.#.#.#.#..",
                   "##..#.#.##.",
                   "#...#.#.#..",
                   "#...##..#.."]),
    "json": (3, 4, [".##...##.",
                    ".#.....#.",
                    "#...#...#",
                    ".#.....#.",
                    ".##...##."]),
    "yaml": (3, 4, ["###.+++++",
                    ".........",
                    "..##.++++",
                    ".........",
                    "..###.++."]),
    "toml": (3, 4, ["##.....##",
                    "#.+++++.#",
                    "#.......#",
                    "#.++++..#",
                    "##.....##"]),
    "xml": (3, 4, ["..#...#..",
                   ".#.....#.",
                   "#...+...#",
                   ".#.....#.",
                   "..#...#.."]),
    "code": (2, 4, ["..#...#.#..",
                    ".#....#..#.",
                    "#....#....#",
                    ".#..#....#.",
                    "..#.#...#.."]),
    "table": (2, 4, ["##########",
                     "#+++#++++#",
                     "##########",
                     "#...#....#",
                     "##########"]),
    "text": (3, 4, ["#########",
                    ".........",
                    "#########",
                    ".........",
                    "#######.."]),
    "log": (3, 4, ["++.######",
                   ".........",
                   "++.####..",
                   ".........",
                   "++.######"]),
    "book": (3, 3, ["o######",
                    "o######",
                    "o#+++##",
                    "o######",
                    "o######",
                    ".++++++"]),
    "mail": (3, 4, ["#########",
                    "#w#####w#",
                    "##w###w##",
                    "###www###",
                    "#########"]),
    "font": (2, 4, [a + "." + b for a, b in zip(["..#..", ".#.#.", "#...#", "#####", "#...#"],
                                                [".##.", "...#", ".###", "#..#", ".###"])]),
    "model": (2, 3, ["...+...",
                     ".+++++.",
                     "##+++oo",
                     "####ooo",
                     "####ooo",
                     ".###oo.",
                     "...o..."]),
    "database": (3, 3, [".+++++.",
                        "#+++++#",
                        "#######",
                        "ooooooo",
                        "#######",
                        ".#####."]),
    "zip": (3, 3, ["###+###",
                   "###o###",
                   "###+###",
                   "##+++##",
                   "##+o+##",
                   "#######"]),
    "diagram": (3, 4, ["..#####..",
                       "....#....",
                       ".#######.",
                       ".#.....#.",
                       "+++...ooo"]),
    "image": (2, 4, ["+++++++yy+",
                     "+++#+++yy+",
                     "++###+++++",
                     "+#####+#++",
                     "##########"]),
    "subtitles": (2, 3, ["##########",
                         "##########",
                         "#www#wwww#",
                         "##########",
                         "#wwwwww###",
                         "##########"]),
    "calendar": (3, 3, [".o...o.",
                        "#######",
                        "#wwwww#",
                        "#w+w+w#",
                        "#wwwww#",
                        "#w+w+w#",
                        "#######"]),
    "contacts": (3, 3, ["#########",
                        "##w######",
                        "#www#ww##",
                        "#########",
                        "#www#www#",
                        "#########"]),
    # (audio and video stay clear of the badge's gap, which starts at column and row 9: nothing of theirs is cut)
    "audio": (2, 3, ["...######",
                     "...######",
                     "...#....#",
                     "...#....#",
                     ".###..###",
                     "####.####",
                     ".##...##."]),
    "video": (2, 3, ["##########",
                     "###ww#####",
                     "###wwww###",
                     "###wwww###",
                     "###ww#####",
                     "##########"]),
    "webarchive": (2, 3, ["..#####..",
                          ".###w###.",
                          "##w#w#w##",
                          "#wwwwwww#",
                          "##w#w#w##",
                          ".###w###.",
                          "..#####.."]),
    "patch": (2, 3, [".#.......",
                     "###.#####",
                     ".#.......",
                     "....+++++",
                     "###.#####",
                     "....+++++"]),
    "events": (2, 4, ["...#......",
                      "..#.#.....",
                      "##...#..##",
                      "......#.#.",
                      ".......#.."]),
    "certificate": (2, 3, ["##########",
                           "#wwwww####",
                           "##########",
                           "#www##ooo#",
                           "######ooo#",
                           "......o.o."]),
    "photo": (2, 4, ["...###....",
                     "##########",
                     "###wwww#+#",
                     "##ww##ww##",
                     "##ww##ww##",
                     "###wwww###",
                     "##########"]),
    "gcode": (2, 3, ["...####...",
                     "...####...",
                     "....##....",
                     "....##....",
                     "..........",
                     "##########",
                     "++++++++++",
                     "##########"]),
    "slides": (2, 3, ["##########",
                      "#wwwwwwww#",
                      "#w##wwwww#",
                      "#w##w+++w#",
                      "#wwwwwwww#",
                      "##########",
                      "....##...."]),
    "notebook": (3, 3, ["o######",
                        ".#wwww#",
                        "o######",
                        ".#w++##",
                        "o######",
                        ".#ww+##",
                        "o######"]),
    "bank": (2, 3, ["....##....",
                    "..######..",
                    "##########",
                    ".#.#..#.#.",
                    ".#.#..#.#.",
                    ".#.#..#.#.",
                    "##########"]),
    "invoice": (3, 3, ["#######",
                       "#wwww##",
                       "#######",
                       "#www###",
                       "#######",
                       "#wwww##",
                       "#.#.#.#"]),
}

# the badge below 12 px, pixel by pixel: N navy, L / C / c the lit, middle and shaded coral sheet, F its folded corner,
# t a line of text, I the ring in front of it, j the ring's far ends
BADGE_PIXELS = {
    6: [".NNNN.",
        "NNLFNN",
        "NNLCNN",
        "IIIIII",
        "NNccNN",
        ".NNNN."],
    8: [".NNNNNN.",
        "NNLLLFNN",
        "NNLCCCNN",
        "NNCCCCNN",
        "jIIIIIIj",
        "NNcccCNN",
        "NNNNNNNN",
        ".NNNNNN."],
    10: [".NNNNNNNN.",
         "NNNNNNNNNN",
         "NNNLLLFNNN",
         "NNNCttCNNN",
         "NNNCCCCNNN",
         "jjIIIIIIjj",
         "NNNccccNNN",
         "NNNccccNNN",
         "NNNNNNNNNN",
         ".NNNNNNNN."],
}
BADGE_COLORS = {"N": (17, 27, 52), "L": (255, 172, 152), "C": (250, 122, 100), "c": (204, 76, 78), "F": (255, 211, 196),
                "t": (255, 217, 204), "I": (200, 236, 255), "j": (112, 164, 216)}


def badge(n):
    if n not in BADGE_PIXELS:
        return logo(n)
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    for y, row in enumerate(BADGE_PIXELS[n]):
        for x, ch in enumerate(row):
            if ch in BADGE_COLORS:
                img.putpixel((x, y), BADGE_COLORS[ch] + (255,))
    return img


class Pen:
    """Draws a mark designed on a 24-unit grid into a square of the canvas. Below 128 px every edge is snapped to the
    icon's pixel grid and line widths are whole pixels, so the small sizes stay crisp."""

    def __init__(self, d, k, cx, cy, side, snap):
        self.d, self.k, self.snap = d, k, snap
        self.u = side / 24
        self.ox, self.oy = cx - side / 2, cy - side / 2

    def X(self, u):
        return self.ox + u * self.u

    def Y(self, v):
        return self.oy + v * self.u

    def sn(self, v):
        return round(v / self.k) * self.k if self.snap else v

    def width(self, units):
        w = units * self.u
        return max(self.k, round(w / self.k) * self.k) if self.snap else w

    def box(self, u0, v0, u1, v1):
        return (self.sn(self.X(u0)), self.sn(self.Y(v0)), self.sn(self.X(u1)) - 1, self.sn(self.Y(v1)) - 1)

    def rect(self, u0, v0, u1, v1, col, r=0):
        b = self.box(u0, v0, u1, v1)
        if r:
            self.d.rounded_rectangle(b, radius=max(1, r * self.u), fill=col)
        else:
            self.d.rectangle(b, fill=col)

    def frame(self, u0, v0, u1, v1, w, col, r=0):
        b = self.box(u0, v0, u1, v1)
        self.d.rounded_rectangle(b, radius=max(0, r * self.u), outline=col, width=round(self.width(w)))

    def _pt(self, u, v, wpx):
        x, y = self.X(u), self.Y(v)
        if not self.snap:
            return x, y
        odd = round(wpx / self.k) % 2 == 1  # an odd number of pixels: the line's centre sits on a pixel centre
        f = (lambda t: (math.floor(t / self.k) + .5) * self.k) if odd else self.sn
        return f(x), f(y)

    def line(self, pts, w, col, cap=True):
        wpx = self.width(w)
        p = [self._pt(u, v, wpx) for u, v in pts]
        self.d.line(p, fill=col, width=round(wpx), joint="curve")
        if cap:
            r = wpx / 2
            for x, y in (p[0], p[-1]):
                self.d.ellipse((x - r, y - r, x + r, y + r), fill=col)

    def poly(self, pts, col):
        self.d.polygon([(self.X(u), self.Y(v)) for u, v in pts], fill=col)

    def ellipse(self, u0, v0, u1, v1, col):
        self.d.ellipse((self.X(u0), self.Y(v0), self.X(u1), self.Y(v1)), fill=col)

    def text(self, t, cu, cv, h, font, weight, col):
        """t centred on (cu, cv), its ink `h` units tall"""
        hp = h * self.u
        f = _font(font, 200, weight)
        b = f.getbbox(t)
        f = _font(font, max(4, round(200 * hp / (b[3] - b[1]))), weight)
        b = f.getbbox(t)
        self.d.text((self.X(cu) - (b[0] + b[2]) / 2, self.Y(cv) - (b[1] + b[3]) / 2), t, font=f, fill=col)


def _mark(kind, p, col, tier):
    """The kind's mark, on the 24-unit grid of the Pen (its content mostly between y 5 and 19)."""
    tint, dark = _mix(col, WHITE, .55), _mix(col, (0, 0, 0), .25)
    c, t, dk, w = col + (255,), tint + (255,), dark + (255,), WHITE + (255,)
    sw = 2.3 if tier == "L" else 2.0
    if kind == "markdown":
        p.frame(1, 5, 23, 19.5, 1.7, c, r=3)
        p.line([(5.5, 15.5), (5.5, 9), (8.75, 12.25), (12, 9), (12, 15.5)], sw, c, cap=False)
        p.line([(17.5, 9), (17.5, 13)], sw, c, cap=False)
        p.poly([(14.3, 12.2), (20.7, 12.2), (17.5, 16)], c)
    elif kind == "word":
        p.line([(2.5, 6), (6.6, 18.5), (12, 8.5), (17.4, 18.5), (21.5, 6)], 2.8, c)
    elif kind == "pdf":
        if tier == "L":
            p.rect(0, 6, 24, 18, c, r=2.5)
            p.text("PDF", 12, 12, 6.5, "unbounded-latin.woff2", 760, w)
        else:
            p.text("PDF", 12, 12, 8.5, "unbounded-latin.woff2", 700, c)
    elif kind == "json":
        for m in (1, -1):
            x = (lambda u: u) if m == 1 else (lambda u: 24 - u)
            p.line([(x(9.5), 4.5), (x(7.6), 5.6), (x(7.4), 10.4), (x(4.6), 12), (x(7.4), 13.6), (x(7.6), 18.4),
                    (x(9.5), 19.5)], sw, c)
        if tier == "L":
            p.ellipse(10.6, 10.6, 13.4, 13.4, t)
    elif kind == "yaml":
        for y, (a, b), (e, f) in ((6.5, (2.5, 9), (11.5, 21.5)), (12, (6.5, 12), (14.5, 21.5)),
                                  (17.5, (6.5, 10.5), (13, 19))):
            p.line([(a, y), (b, y)], sw, c)
            p.line([(e, y), (f, y)], sw, t)
    elif kind == "toml":
        p.line([(6.5, 4.5), (3.5, 4.5), (3.5, 19.5), (6.5, 19.5)], sw, c, cap=False)
        p.line([(17.5, 4.5), (20.5, 4.5), (20.5, 19.5), (17.5, 19.5)], sw, c, cap=False)
        p.line([(8, 9), (16, 9)], sw, c)
        p.line([(8, 15), (13.5, 15)], sw, t)
    elif kind == "xml":
        p.line([(8, 6.5), (2.5, 12), (8, 17.5)], sw + .3, c)
        p.line([(16, 6.5), (21.5, 12), (16, 17.5)], sw + .3, c)
        p.ellipse(10.4, 10.4, 13.6, 13.6, t)
    elif kind == "code":
        p.line([(7.5, 6.5), (2.5, 12), (7.5, 17.5)], sw + .3, c)
        p.line([(16.5, 6.5), (21.5, 12), (16.5, 17.5)], sw + .3, c)
        p.line([(13.6, 5.5), (10.4, 18.5)], sw + .3, c)
    elif kind == "table":
        p.rect(1.5, 5, 22.5, 10, t)
        p.frame(1.5, 5, 22.5, 19.5, 1.7, c, r=2)
        p.line([(1.5, 10), (22.5, 10)], 1.7, c, cap=False)
        p.line([(1.5, 14.75), (22.5, 14.75)], 1.7, c, cap=False)
        p.line([(8.5, 5), (8.5, 19.5)], 1.7, c, cap=False)
        p.line([(15.5, 5), (15.5, 19.5)], 1.7, c, cap=False)
    elif kind == "text":
        for y, x1 in ((5.5, 21), (10, 21), (14.5, 21), (19, 14.5)):
            p.line([(3, y), (x1, y)], sw, c)
    elif kind == "log":
        for y, x1 in ((5.5, 21), (10, 17), (14.5, 21), (19, 15)):
            p.line([(3, y), (5.5, y)], sw, t)
            p.line([(8.5, y), (x1, y)], sw, c)
    elif kind == "book":
        p.rect(5, 18, 19.5, 21, t, r=1.2)
        p.rect(4.5, 3, 19.5, 19.2, c, r=1.6)
        p.rect(4.5, 3, 7.4, 19.2, dk, r=1.2)
        p.rect(9.5, 6.5, 17, 9, t, r=.6)
        if tier == "L":
            p.rect(9.5, 10.6, 15, 11.8, t, r=.6)
    elif kind == "mail":
        p.rect(1.5, 5.5, 22.5, 18.5, c, r=2)
        p.line([(2.6, 6.8), (12, 13.4), (21.4, 6.8)], 1.8 if tier == "L" else 1.6, w)
    elif kind == "font":
        p.text("Aa", 12, 12.3, 12.5, "onest-latin.woff2", 640, c)
    elif kind == "model":
        top, ur, lr, bot, ll, ul, mid = (12, 3.5), (20, 8), (20, 16.5), (12, 21), (4, 16.5), (4, 8), (12, 12.5)
        p.poly([top, ur, mid, ul], t)
        p.poly([ul, mid, bot, ll], c)
        p.poly([mid, ur, lr, bot], dk)
    elif kind == "database":
        p.ellipse(4.5, 15, 19.5, 20.5, c)
        p.rect(4.5, 7, 19.5, 17.75, c)
        p.ellipse(4.5, 9.6, 19.5, 15.1, dk)
        p.ellipse(4.5, 9, 19.5, 14.4, c)
        p.ellipse(4.5, 3.5, 19.5, 9.4, t)
    elif kind == "zip":
        p.rect(3.5, 3.5, 20.5, 20.5, c, r=2.5)
        for i in range(5):
            y = 3.5 + i * 2.2
            p.rect(10 if i % 2 == 0 else 12, y, 12 if i % 2 == 0 else 14, y + 2.2, t)
        p.rect(9.5, 14.5, 14.5, 19.5, w, r=1.2)
        p.rect(11, 16.4, 13, 17.6, c, r=.4)
    elif kind == "diagram":
        p.line([(12, 8), (12, 12.25), (6, 12.25), (6, 15)], 1.7, c, cap=False)
        p.line([(12, 12.25), (18, 12.25), (18, 15)], 1.7, c, cap=False)
        p.rect(7, 3.5, 17, 8.5, c, r=1.6)
        p.rect(1.5, 15, 10.5, 20.5, t, r=1.6)
        p.rect(13.5, 15, 22.5, 20.5, dk, r=1.6)
    elif kind == "image":
        p.rect(1.5, 5, 22.5, 19.5, t, r=2)
        p.poly([(1.5, 19.5), (8.5, 10.5), (13.5, 16.2), (16.3, 13.2), (22.5, 19.5)], c)
        p.ellipse(15.2, 6.8, 19.2, 10.8, SUN + (255,))
    elif kind == "subtitles":  # a screen with two lines of captions
        p.rect(1.5, 5, 22.5, 19.5, c, r=2.5)
        p.rect(4.5, 11.6, 10.5, 13.8, w, r=1)
        p.rect(12.5, 11.6, 19.5, 13.8, w, r=1)
        p.rect(4.5, 15.4, 15.5, 17.6, w, r=1)
    elif kind == "calendar":  # a page with its rings and the days
        p.rect(2.5, 5, 21.5, 20, c, r=2.5)
        p.rect(4.5, 9.5, 19.5, 18.2, w, r=1)
        for y in (10.9, 14.6):
            for x in (6.2, 10.6, 15):
                p.rect(x, y, x + 2.8, y + 2.4, t if (x, y) != (10.6, 14.6) else c, r=.5)
        p.rect(6.8, 3, 8.8, 7.2, dk, r=.9)
        p.rect(15.2, 3, 17.2, 7.2, dk, r=.9)
    elif kind == "contacts":  # a card with a person and two lines
        p.rect(1.5, 5, 22.5, 19.5, c, r=2.5)
        p.ellipse(4.6, 7.8, 9.8, 13, w)
        p.rect(3.8, 13.8, 10.6, 17.4, w, r=3)
        p.rect(12.6, 9.2, 19.6, 11.2, t, r=.9)
        p.rect(12.6, 13.4, 18, 15.4, t, r=.9)
    elif kind == "audio":  # two notes joined by their beam
        p.ellipse(2.8, 14.6, 9.8, 20, c)
        p.ellipse(13.2, 12.6, 20.2, 18, c)
        p.rect(7.9, 5.5, 9.8, 17.3, c)
        p.rect(18.3, 3.5, 20.2, 15.3, c)
        p.poly([(7.9, 5.5), (20.2, 3), (20.2, 6.6), (7.9, 9.1)], c)
    elif kind == "video":  # a screen with its play button, a strip of film along its edges
        p.rect(1.5, 5, 22.5, 19.5, c, r=2.5)
        if tier == "L":
            for i in range(6):
                x = 3.2 + i * 3.4
                p.rect(x, 6.1, x + 1.8, 7.3, t, r=.4)
                p.rect(x, 17.2, x + 1.8, 18.4, t, r=.4)
        p.poly([(9.3, 8.3), (9.3, 16.2), (16.2, 12.25)], w)
    elif kind == "webarchive":  # a globe: its meridian and equator in white
        p.ellipse(3, 3, 21, 21, c)
        p.ellipse(8, 3.6, 16, 20.4, w)
        p.ellipse(9.8, 5, 14.2, 19, c)
        p.line([(3.8, 12), (20.2, 12)], 1.6, w, cap=False)
        p.line([(12, 3.6), (12, 20.4)], 1.6, w, cap=False)
    elif kind == "patch":  # a plus over a minus, beside the lines they change
        p.line([(3, 8), (10, 8)], sw + .3, c)
        p.line([(6.5, 4.5), (6.5, 11.5)], sw + .3, c)
        p.line([(3, 16.5), (10, 16.5)], sw + .3, c)
        for y, x1, col_ in ((6, 21, c), (10.5, 19, t), (15, 21, c), (19.5, 17.5, t)):
            p.line([(13.5, y), (x1, y)], sw, col_)
    elif kind == "events":  # a pulse across a log's lines
        p.line([(4, 19.5), (20, 19.5)], sw, t)
        p.line([(2.5, 12.5), (7, 12.5), (9.5, 6), (13.5, 17.5), (16, 11), (17.5, 12.5), (21.5, 12.5)], sw + .2, c)
    elif kind == "certificate":  # a card with two lines and its seal on a ribbon
        p.rect(1.5, 4, 22.5, 16.5, c, r=2)
        p.rect(4.2, 7, 14, 8.8, w, r=.8)
        p.rect(4.2, 11, 11, 12.8, t, r=.8)
        p.poly([(15.2, 16), (17.4, 16), (17.4, 21.5), (16.3, 20.4), (15.2, 21.5)], dk)
        p.poly([(18.6, 16), (20.8, 16), (20.8, 21.5), (19.7, 20.4), (18.6, 21.5)], dk)
        p.ellipse(14, 9.5, 22, 17.5, dk)
        p.ellipse(15.8, 11.3, 20.2, 15.7, t)
    elif kind == "photo":  # a camera: its body, the hump of the viewfinder, the lens, the flash
        p.poly([(7.5, 7.5), (9.3, 4.5), (14.7, 4.5), (16.5, 7.5)], c)
        p.rect(1.5, 6.8, 22.5, 19.5, c, r=2.5)
        p.ellipse(7.3, 8.6, 16.7, 18, w)
        p.ellipse(9.5, 10.8, 14.5, 15.8, c)
        if tier == "L":
            p.rect(18, 8.6, 20.8, 10.8, t, r=.6)
    elif kind == "gcode":  # a nozzle over the layers it lays
        p.rect(8, 3, 16, 8.6, c, r=1)
        p.poly([(9.4, 8.6), (14.6, 8.6), (12.9, 12.2), (11.1, 12.2)], c)
        p.rect(2, 14, 22, 16.3, c, r=1)
        p.rect(2, 17.7, 22, 20, t, r=1)
    elif kind == "slides":  # a screen on its stand with a pie and the lines beside it
        p.rect(1.5, 4, 22.5, 17, c, r=2)
        p.ellipse(4.2, 6.6, 11.8, 14.2, w)
        p.poly([(8, 10.4), (8, 6.6), (11.8, 10.4)], dk)
        p.rect(13.6, 7.4, 19.8, 9.2, t, r=.8)
        p.rect(13.6, 11.4, 18, 13.2, t, r=.8)
        p.rect(11, 17, 13, 20, c)
        p.rect(7.5, 19.5, 16.5, 21.3, c, r=.9)
    elif kind == "notebook":  # a notebook with its rings and three lines
        p.rect(5, 3, 21, 21, c, r=2)
        for y in (5.6, 10.8, 16):
            p.rect(2.6, y, 7.4, y + 2.4, dk, r=1.1)
        p.rect(9.5, 7, 18.5, 8.8, w, r=.8)
        p.rect(9.5, 11.1, 16, 12.9, t, r=.8)
        p.rect(9.5, 15.2, 17.5, 17, t, r=.8)
    elif kind == "bank":  # a bank: its pediment, four columns and the steps
        p.poly([(1.8, 9), (12, 3.2), (22.2, 9)], c)
        for x in (3.6, 8.2, 13.8, 18.4):
            p.rect(x, 10.4, x + 2, 17.4, c)
        p.rect(1.8, 18.4, 22.2, 20.8, c, r=.6)
        p.ellipse(10.6, 5.6, 13.4, 8.4, t)
    elif kind == "invoice":  # a receipt with its torn edge, its lines and the total
        p.poly([(4.5, 3), (19.5, 3), (19.5, 21), (17, 19.4), (14.5, 21), (12, 19.4), (9.5, 21), (7, 19.4),
                (4.5, 21)], c)
        p.rect(7.5, 6.5, 16.5, 8.3, w, r=.8)
        p.rect(7.5, 10.2, 13.5, 12, t, r=.8)
        p.rect(7.5, 13.9, 16.5, 15.7, w, r=.8)


def _sheet_poly(x0, y0, x1, y1, r, f, d=0.0):
    """The outline of a sheet with its top-right corner folded, inset by d"""
    c = x1 - f - y0 - d * math.sqrt(2)  # the fold's diagonal (inside: x - y <= c), moved in by d
    x0, y0, x1, y1 = x0 + d, y0 + d, x1 - d, y1 - d
    r = max(0.0, r - d)
    pts = []

    def arc(cx, cy, a0, a1):
        for i in range(13):
            a = math.radians(a0 + (a1 - a0) * i / 12)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    arc(x0 + r, y0 + r, 180, 270)
    pts += [(c + y0, y0), (x1, x1 - c)]
    arc(x1 - r, y1 - r, 0, 90)
    arc(x0 + r, y1 - r, 90, 180)
    return pts


def file_icon(kind, n):
    """A white sheet with a folded corner, the kind's mark in its colour, and StellarVisor's tile as a badge."""
    tier = "S" if n <= 16 else "M" if n <= 40 else "L"
    G, (sx0, sy0, sx1, sy1), rad, fold, border, (gcx, gcy), gside, (bx, by, bs, bgap) = TIERS[tier]
    k = 16 if n <= 40 else 8 if n <= 64 else 4
    s = n * k
    q = s / G                          # canvas px per grid unit
    snap = n < 128

    def S(v):                          # a grid value on the canvas, on a whole icon pixel when snapping
        return round(v * q / k) * k if snap else v * q
    col = _hex(KINDS[kind])
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    x0, y0, x1, y1 = S(sx0), S(sy0), S(sx1), S(sy1)
    r, f = rad * q, S(fold)
    bw = max(k, S(border)) if snap else border * q

    if tier == "L":  # a soft shadow under the sheet
        sh = Image.new("L", (s, s), 0)
        ImageDraw.Draw(sh).polygon(_sheet_poly(x0, y0 + 3 * q, x1, y1 + 3 * q, r, f), fill=58)
        sh = sh.filter(ImageFilter.GaussianBlur(5 * q))
        img.alpha_composite(_layer(s, (14, 24, 48), sh))

    d = ImageDraw.Draw(img)
    edge = (176, 189, 209) if tier == "L" else (166, 178, 199)
    d.polygon(_sheet_poly(x0, y0, x1, y1, r, f), fill=edge + (255,))
    body = Image.new("L", (s, s), 0)
    ImageDraw.Draw(body).polygon(_sheet_poly(x0, y0, x1, y1, r, f, bw), fill=255)
    paper = _field(s, s, lambda u, v: _mix((255, 255, 255), (236, 241, 248), (v - .1) * 1.1) + (255,), res=16)
    paper.putalpha(body)
    img.alpha_composite(paper)

    # the folded corner: a flap with its own edge and, when large, a faint shadow under it
    fx = x1 - f
    if tier == "L":
        fs = Image.new("L", (s, s), 0)
        ImageDraw.Draw(fs).polygon([(fx, y0), (fx - 2 * q, y0 + f + 4 * q), (x1, y0 + f)], fill=60)
        fs = ImageChops.multiply(fs.filter(ImageFilter.GaussianBlur(4 * q)), body)
        img.alpha_composite(_layer(s, (20, 34, 62), fs))
    d = ImageDraw.Draw(img)
    rf = r * .6 if tier == "L" else 0
    d.polygon([(fx, y0), (fx, y0 + f - rf), (fx + rf, y0 + f), (x1, y0 + f)], fill=edge + (255,))
    if tier == "L":
        inner = [(fx + bw, y0 + bw * 2.4), (fx + bw, y0 + f - bw - rf * .7), (fx + bw + rf * .7, y0 + f - bw),
                 (x1 - bw * 2.4, y0 + f - bw)]
    else:
        inner = [(fx + bw, y0 + bw * 2), (fx + bw, y0 + f - bw), (x1 - bw * 2, y0 + f - bw)]
    d.polygon(inner, fill=(218, 227, 240, 255))

    # the mark
    if tier == "S":
        c0, r0, rows = PIXELS[kind]
        u = s / 16
        cmap = {"#": col, "+": _mix(col, WHITE, .5), "o": _mix(col, (0, 0, 0), .25), "y": SUN, "w": WHITE}
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch in cmap:
                    d.rectangle(((c0 + i) * u, (r0 + j) * u, (c0 + i + 1) * u - 1, (r0 + j + 1) * u - 1),
                                fill=cmap[ch] + (255,))
    else:
        _mark(kind, Pen(d, k, gcx * q, gcy * q, gside * q, snap), col, tier)

    img = img.resize((n, n), Image.BOX if k >= 8 else Image.LANCZOS)

    # the badge: StellarVisor's tile, with a clear gap cut around it
    bpx = round(bs * n / G)
    bx_, by_ = min(round(bx * n / G), n - bpx), min(round(by * n / G), n - bpx)
    gp = bgap * n / G
    m = 8
    cut = Image.new("L", (n * m, n * m), 0)
    ImageDraw.Draw(cut).rounded_rectangle(((bx_ - gp) * m, (by_ - gp) * m, (bx_ + bpx + gp) * m - 1,
                                           (by_ + bpx + gp) * m - 1), radius=(bpx * .22 + gp) * m, fill=255)
    cut = cut.resize((n, n), Image.BOX)
    img.putalpha(ImageChops.subtract(img.getchannel("A"), cut))
    img.alpha_composite(badge(bpx), (bx_, by_))
    return img


def preview(icons, app, path):
    """Every file icon at each size (256, 48 and 16 px among them; the 16 px one again 4x, to judge its pixels),
    on a light and on a dark background, plus the app icon."""
    cols = [256, 64, 48, 40, 32, 24, 20, 16]
    zoom = 4
    label = 120
    half = label + sum(cols) + 16 * zoom + 20 * len(cols) + 40
    row_h = 276
    rows = [("StellarVisor", app)] + list(icons.items())
    W, H = half * 2, row_h * len(rows) + 20
    img = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(img)
    f = _font("onest-latin.woff2", 19, 500)
    for side, (bg, fg) in enumerate((((243, 244, 247), (40, 44, 52)), ((30, 32, 38), (225, 230, 240)))):
        d.rectangle((side * half, 0, (side + 1) * half, H), fill=bg)
        for j, (name, frames) in enumerate(rows):
            y = 10 + j * row_h
            x = side * half + 16
            d.text((x, y + 120), name, font=f, fill=fg)
            x += label
            for c in cols:
                im = frames[c]
                img.paste(im, (x, y + (256 - c) // 2), im)
                x += c + 20
            z = frames[16].resize((16 * zoom, 16 * zoom), Image.NEAREST)
            img.paste(z, (x, y + (256 - 16 * zoom) // 2), z)
    img.save(path, optimize=True)


def main():
    os.makedirs(os.path.join(OUT, "icons"), exist_ok=True)
    app = {s: app_icon(s) for s in (16, 20, 24, 32, 40, 48, 64, 96, 128, 256)}
    save_ico(os.path.join(OUT, "StellarVisor.ico"), app)
    # sizes from the Inno Setup help: the image area at 100, 125, 150, 175 and 250 % scaling
    for w, h in ((202, 386), (269, 515), (336, 643), (403, 772), (534, 1022)):
        wizard_large(w, h).save(os.path.join(OUT, f"wizard-{w}.png"), optimize=True)
    for s in (58, 77, 97, 116, 159):
        wizard_small(s).save(os.path.join(OUT, f"wizard-small-{s}.png"), optimize=True)
    # the page background, at the sizes the Inno Setup help lists for 100, 125, 150, 200 and 250 % scaling
    for w, h in ((596, 432), (796, 576), (994, 720), (1272, 922), (1630, 1148)):
        wizard_back(w, h).save(os.path.join(OUT, f"wizard-back-{w}.png"), optimize=True)
    icons = {}
    for kind in KINDS:
        icons[kind] = {n: file_icon(kind, n) for n in ICO_SIZES}
        save_ico(os.path.join(OUT, "icons", f"{kind}.ico"), icons[kind])
    preview(icons, app, os.path.join(OUT, "icons-preview.png"))
    print("installer assets ->", OUT)


if __name__ == "__main__":
    main()
