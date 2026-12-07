# Kaleidoscope Loop Studio

Make **seamless, endlessly looping kaleidoscope videos** in the browser. Use your own image, or pick colours, choose the length and complexity, and download an MP4 that loops with no visible jump.

It's a static site (HTML + JavaScript), so it runs on **GitHub Pages** without a server. All rendering happens in the visitor's browser and nothing is uploaded.

## Features

- **Source:** your own image (drop, choose or paste it) or a colour palette of 2–8 colours. There are presets, a "take palette from image" button, and a colour-blend slider that mixes the two.
- **Styles (colour mode):** Stained glass, Silk and Neon.
- **Complexity:** one 1–10 slider. Under *Fine-tune* you can set mirrors (3–32), fractal depth, pattern layers, detail, band density, zoom and vignette separately.
- **Motion:** spin, morph speed and amount, colour flow, and a "breathing" zoom.
- **Video:** 2–300 seconds, 24/30/60 fps, sizes from 720p to 4K. The default is 1080×1920 vertical (Shorts / Reels / TikTok); square and landscape are also offered. There are three quality levels and an optional 2× supersampling for smoother edges.
- **Settings:** save or load your settings as a `.json` file. The same file drives the optional Manim script.

## Why the loop is seamless

Everything that moves is a function of one *phase* that runs from 0 to 1 over the clip. Every rotation, morph and colour cycle completes a **whole number of cycles** in that time. Your speed settings are rounded to whole cycles for the length you chose; the panel shows the result, e.g. "Per 15 s loop: 1 turn · 2 morph cycles · 1 colour cycle".

Frame *i* of *N* is drawn at phase *i/N*. The clip therefore stops one frame before it would repeat, and on loop the last frame leads straight into the first. When we tested exported files, the step from the last frame back to the first was no bigger than a normal step between two frames.

## How it works

| Part | File |
|---|---|
| WebGL2 shader: mirror folding, fractal folds, patterns, image sampling | `js/renderer.js` |
| Frame-exact export with WebCodecs (H.264), falling back to MediaRecorder WebM | `js/exporter.js` |
| Small MP4 writer (fast-start, plays everywhere) | `js/mp4.js` |
| User interface | `index.html`, `css/style.css`, `js/app.js` |
| Optional Manim renderer | `manim/kaleidoscope_manim.py` |

Export is not limited to real time. On a typical PC, a 15-second 1080×1920 clip renders in about 10–20 seconds. Current Chrome, Edge, Safari and Firefox export MP4. In a browser without WebCodecs H.264, the app falls back to recording WebM in real time.

## Publish on GitHub Pages

1. Create a new repository on GitHub, for example `kaleidoscope`.
2. Push this folder to it:
   ```powershell
   git init
   git add .
   git commit -m "Kaleidoscope Loop Studio"
   git branch -M main
   git remote add origin https://github.com/<you>/kaleidoscope.git
   git push -u origin main
   ```
3. On GitHub, open **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, then branch **main**, folder **/ (root)**, and save.
4. After a minute the site is live at `https://<you>.github.io/kaleidoscope/`.

There is no build step. The `.nojekyll` file tells Pages to serve the files exactly as they are.

## Run it locally

ES modules don't load from `file://`, so serve the folder:

```powershell
python -m http.server 8765
```

Then open http://localhost:8765.

## Optional: render with Manim

[Manim](https://github.com/ManimCommunity/manim) is a Python library. It needs Python, Cairo and FFmpeg, so it **can't run on GitHub Pages**; that's why the hosted tool uses WebGL. If you'd like to render with Manim on your own computer:

```powershell
pip install -r manim/requirements.txt
python manim/kaleidoscope_manim.py kaleidoscope-settings.json --draft
python manim/kaleidoscope_manim.py kaleidoscope-settings.json
python manim/kaleidoscope_manim.py kaleidoscope-settings.json --image photo.jpg
```

- `kaleidoscope-settings.json` is the file from **Save settings** in the web app. Without it, defaults are used.
- **Colour mode** builds the kaleidoscope from real Manim vector shapes. This is a different look from the web app's shader: geometric "glass pieces" that stay crisp at any resolution.
- **Image mode** ports the web app's mirror maths to NumPy, so the result matches the browser. The colour-blend slider is not applied here.
- `--draft` renders a quick 480p, 15 fps preview. Videos are written under `./media/videos/`.
- Manim loops are seamless for the same reason as the web app's: whole cycles, and no duplicated first or last frame.

## Limits

- The length is capped at 300 seconds, and the file must stay under 4 GB.
- 4K export needs a GPU and browser whose H.264 encoder supports level 5.1/5.2. If yours doesn't, the app falls back to WebM.
- Uploaded images are scaled to at most 2048 px and are not kept between visits. Your other settings are saved in the browser.
