"""
Kaleidoscope Loop - Manim edition (optional, runs on your own computer).

The web app (index.html) is the main tool and runs anywhere, including GitHub
Pages. This script is for people who also want to render with Manim
(https://github.com/ManimCommunity/manim) using the settings saved from the web app:

    pip install -r manim/requirements.txt
    python manim/kaleidoscope_manim.py kaleidoscope-settings.json
    python manim/kaleidoscope_manim.py kaleidoscope-settings.json --image photo.jpg
    python manim/kaleidoscope_manim.py kaleidoscope-settings.json --draft    # fast low-res test

Colour mode builds the kaleidoscope from real Manim vector shapes (a different
look from the web app's shader, crisp at any size). Image mode uses the same
mirror maths as the web app, done with NumPy, so it matches the browser output
(the colour-blend slider is not applied in image mode).

As in the web app, every motion runs a whole number of cycles per loop, so the
finished video loops with no visible jump.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from pathlib import Path

import numpy as np
from manim import (
    TAU, ORIGIN, Circle, ImageMobject, RegularPolygon, Scene, Star, VGroup,
    RESAMPLING_ALGORITHMS, ManimColor, config, interpolate_color, tempconfig,
)

DEFAULT_SETTINGS = {
    "mode": "colors",
    "palette": ["#1b1f6b", "#6a1b9a", "#d81b60", "#ffb300", "#00897b", "#e8f5e9"],
    "complexity": 5, "segments": 8, "depth": 2, "zoom": 1.3, "vignette": 0.35,
    "spinSpeed": 2, "morphSpeed": 3, "motion": 0.5, "colorSpeed": 2, "pulse": 0.3,
    "drift": 0.15, "tint": 0, "seed": 1.234,
    "duration": 15, "resolution": "1080x1920", "fps": 30,
}


def resolve(s: dict) -> dict:
    """Same rounding as the web app: speeds become whole cycles per loop."""
    T = float(s["duration"])
    spin = round(s["spinSpeed"] * T / 60)
    morph = max(1, round(s["morphSpeed"] * T / 20)) if s["morphSpeed"] > 0 else 0
    color = max(1, round(s["colorSpeed"] * T / 30)) if s["colorSpeed"] > 0 else 0
    return {"spinTurns": spin, "morphCycles": morph, "colorCycles": color}


def palette_at(pal: list[ManimColor], x: float) -> ManimColor:
    """Smooth cyclic gradient through the palette, x in any range."""
    n = len(pal)
    x = (x % 1.0) * n
    i = int(math.floor(x)) % n
    f = x - math.floor(x)
    f = f * f * (3 - 2 * f)
    return interpolate_color(pal[i], pal[(i + 1) % n], f)


# --------------------------------------------------------------------------
# Image mode: NumPy port of the web app's image shader
# --------------------------------------------------------------------------
def _rot(x, y, a):
    c, s = np.cos(a), np.sin(a)
    return c * x - s * y, s * x + c * y


def _kaleido(x, y, n):
    w = TAU / n
    a = np.mod(np.arctan2(y, x), w)
    a = np.abs(a - 0.5 * w)
    r = np.hypot(x, y)
    return r * np.cos(a), r * np.sin(a)


def _mirror(u):
    """GL_MIRRORED_REPEAT."""
    u = np.mod(u, 2.0)
    return np.where(u > 1.0, 2.0 - u, u)


def _sample(img, u, v):
    """Bilinear sample of img (H, W, 3 float) at u, v in [0, 1]."""
    h, w = img.shape[:2]
    x = np.clip(u * w - 0.5, 0, w - 1)
    y = np.clip(v * h - 0.5, 0, h - 1)
    x0 = np.floor(x).astype(np.int32); y0 = np.floor(y).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1); y1 = np.minimum(y0 + 1, h - 1)
    fx = (x - x0)[..., None]; fy = (y - y0)[..., None]
    top = img[y0, x0] * (1 - fx) + img[y0, x1] * fx
    bot = img[y1, x0] * (1 - fx) + img[y1, x1] * fx
    return top * (1 - fy) + bot * fy


def image_frame(img, s, r, phase, W, H):
    ph = phase * TAU
    C = r["morphCycles"]
    seed = s["seed"]
    gy, gx = np.mgrid[0:H, 0:W].astype(np.float64)
    gx = (gx + 0.5 - 0.5 * W) / min(W, H)
    gy = (0.5 * H - (gy + 0.5)) / min(W, H)          # y up, like gl_FragCoord
    r0 = np.hypot(gx, gy)
    zoom = s["zoom"] * (1 + (s["pulse"] if C else 0) * 0.25 * math.sin(C * ph))
    x, y = _rot(gx * zoom, gy * zoom, r["spinTurns"] * ph)
    n = float(s["segments"])
    x, y = _kaleido(x, y, n)
    m = s["motion"]
    for i in range(int(s["depth"])):
        ox = 0.42 + m * 0.18 * math.sin(C * ph + i * 1.7 + seed)
        oy = 0.30 + m * 0.18 * math.cos(C * ph * 2 + i * 2.3 + seed * 1.3)
        x, y = np.abs(x) - ox, np.abs(y) - oy
        x, y = _rot(x, y, i * 0.9 + seed * 0.37 + m * 0.5 * math.sin(C * ph + i))
        x, y = x * 1.18, y * 1.18
        x, y = _kaleido(x, y, max(3.0, math.floor(n * 0.5)))
    x, y = _rot(x, y, C * ph + seed + 0.35 * m * math.sin(2 * C * ph))
    aspect = img.shape[1] / img.shape[0]
    d = s["drift"]
    u = _mirror(x / aspect * 0.5 + 0.5 + d * math.cos(C * ph))
    v = 1.0 - _mirror(y * 0.5 + 0.5 + d * 0.6 * math.sin(2 * C * ph))
    col = _sample(img, u, v)
    col *= (1 - s["vignette"] * np.clip((r0 - 0.35) / 0.8, 0, 1) ** 2 * (3 - 2 * np.clip((r0 - 0.35) / 0.8, 0, 1)))[..., None]
    out = np.empty((H, W, 4), dtype=np.uint8)
    out[..., :3] = np.clip(col * 255, 0, 255).astype(np.uint8)
    out[..., 3] = 255
    return out


# --------------------------------------------------------------------------
# The scene
# --------------------------------------------------------------------------
class KaleidoscopeLoop(Scene):
    settings: dict = DEFAULT_SETTINGS
    image_path: str | None = None

    def construct(self):
        s = {**DEFAULT_SETTINGS, **self.settings}
        r = resolve(s)
        T = float(s["duration"])
        self.elapsed = 0.0

        def tick(mob, dt):
            self.elapsed += dt
            return mob

        if self.image_path:
            self.camera.background_color = "#000000"
            self.build_image_mode(s, r, T, tick)
        else:
            self.build_vector_mode(s, r, T, tick)
        self.wait(T)

    # ---- image mode -------------------------------------------------------
    def build_image_mode(self, s, r, T, tick):
        from PIL import Image
        src = Image.open(self.image_path).convert("RGB")
        src.thumbnail((2048, 2048))
        img = np.asarray(src, dtype=np.float64) / 255.0
        W, H = config.pixel_width, config.pixel_height

        mob = ImageMobject(image_frame(img, s, r, 0.0, W, H))
        mob.height = config.frame_height
        mob.set_resampling_algorithm(RESAMPLING_ALGORITHMS["bilinear"])

        def upd(m, dt):
            tick(m, dt)
            m.pixel_array = image_frame(img, s, r, (self.elapsed / T) % 1.0, W, H)

        mob.add_updater(upd)
        self.add(mob)

    # ---- colour (vector) mode --------------------------------------------
    def build_vector_mode(self, s, r, T, tick):
        rng = random.Random(int(s["seed"] * 1000))
        pal = [ManimColor(c) for c in s["palette"]]
        n = int(s["segments"])
        wedge = TAU / n
        reach = math.hypot(config.frame_width, config.frame_height) / 2 / max(0.4, s["zoom"] / 1.3)
        count = 4 + 3 * int(s["complexity"])
        darkest = min(pal, key=lambda c: sum(c.to_rgb()))
        self.camera.background_color = interpolate_color(ManimColor("#000000"), darkest, 0.35)

        # One "piece of glass" inside half a wedge; everything else is mirrored copies.
        pieces = []
        for i in range(count):
            rad = reach * (0.06 + 0.94 * (i + rng.random()) / count)
            pieces.append({
                "r": rad,
                "theta": rng.uniform(0, wedge / 2),
                "size": rng.uniform(0.35, 0.9) * max(0.18, rad * wedge * 0.8),
                "kind": rng.choice(["poly3", "poly4", "poly5", "poly6", "circle", "star"]),
                "spin": rng.choice([-1, 1]) * rng.choice([1, 1, 2]),
                "wob": rng.choice([1, 2]),
                "phase": rng.uniform(0, TAU),
                "col": rng.random(),
                "opacity": rng.uniform(0.55, 0.9),
            })

        def shape(p):
            k = p["kind"]
            if k == "circle":
                return Circle(radius=p["size"] / 2)
            if k == "star":
                return Star(n=5, outer_radius=p["size"] / 2, inner_radius=p["size"] / 4.5)
            return RegularPolygon(n=int(k[-1])).scale(p["size"] / 2)

        def build(phase):
            ph = phase * TAU
            C, Cc = r["morphCycles"], r["colorCycles"]
            m = s["motion"]
            base = VGroup()
            for p in pieces:
                rr = p["r"] * (1 + 0.18 * m * math.sin(p["wob"] * C * ph + p["phase"]))
                th = p["theta"] + 0.5 * wedge * 0.4 * m * math.sin(C * ph + p["phase"] * 1.3)
                mob = shape(p)
                mob.rotate(p["phase"] + p["spin"] * C * ph)
                mob.move_to([rr * math.cos(th), rr * math.sin(th), 0])
                col = palette_at(pal, p["col"] + Cc * phase)
                mob.set_fill(col, opacity=p["opacity"]).set_stroke(darkest, width=1.5, opacity=0.9)
                base.add(mob)
            mirrored = base.copy().stretch(-1, 1, about_point=ORIGIN)   # reflect across the x axis
            cell = VGroup(base, mirrored)
            full = VGroup(*[cell.copy().rotate(k * wedge, about_point=ORIGIN) for k in range(n)])
            zoom = 1 + (s["pulse"] if C else 0) * 0.25 * math.sin(C * ph)
            full.scale(1 / zoom, about_point=ORIGIN)
            full.rotate(-r["spinTurns"] * ph, about_point=ORIGIN)
            return full

        group = build(0.0)

        def upd(g, dt):
            tick(g, dt)
            g.become(build((self.elapsed / T) % 1.0))

        group.add_updater(upd)
        self.add(group)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Render a seamless kaleidoscope loop with Manim.")
    ap.add_argument("settings", nargs="?", help="kaleidoscope-settings.json saved from the web app")
    ap.add_argument("--image", help="image to put in the kaleidoscope (switches to image mode)")
    ap.add_argument("--draft", action="store_true", help="quick low-resolution test render")
    ap.add_argument("--out", default="kaleidoscope-loop", help="output file name (no extension)")
    a = ap.parse_args(argv)

    s = dict(DEFAULT_SETTINGS)
    if a.settings:
        s.update(json.loads(Path(a.settings).read_text(encoding="utf-8")))
    w, h = (int(v) for v in str(s["resolution"]).lower().split("x"))
    fps = int(s["fps"])
    if a.draft:
        k = 480 / max(w, h)
        w, h, fps = int(w * k) // 2 * 2, int(h * k) // 2 * 2, 15

    KaleidoscopeLoop.settings = s
    KaleidoscopeLoop.image_path = a.image
    with tempconfig({
        "pixel_width": w, "pixel_height": h,
        "frame_height": 8.0, "frame_width": 8.0 * w / h,
        "frame_rate": fps, "output_file": a.out, "media_dir": "./media",
        "disable_caching": True, "progress_bar": "display",
    }):
        scene = KaleidoscopeLoop()
        scene.render()
        print(f"\nSaved: {scene.renderer.file_writer.movie_file_path}")


if __name__ == "__main__":
    sys.exit(main())
