import { KaleidoRenderer } from './renderer.js';
import { exportVideo } from './exporter.js';

// ---------------------------------------------------------------- palettes
const PALETTES = {
  'Jewel box':  ['#1b1f6b', '#6a1b9a', '#d81b60', '#ffb300', '#00897b', '#e8f5e9'],
  'Sunset':     ['#2d1b4e', '#8e2d6b', '#e0475b', '#ff8a3d', '#ffd36e'],
  'Ocean':      ['#031b34', '#0a4d68', '#088395', '#05bfdb', '#a8f0e8'],
  'Neon':       ['#ff00a8', '#00e5ff', '#7cff00', '#ffe600', '#8a2bff'],
  'Pastel':     ['#ffd6e0', '#c1e1ff', '#d4f5c9', '#fff1b8', '#e3d4ff'],
  'Forest':     ['#0b2312', '#1f5130', '#5a8f3a', '#c2b14f', '#e9dfc4'],
  'Fire':       ['#120400', '#5c0a00', '#c62a00', '#ff7b00', '#ffd23f', '#fff6d5'],
  'Monochrome': ['#0a0a0a', '#3c3c3c', '#8a8a8a', '#d6d6d6', '#ffffff'],
};

// complexity 1..10 -> structural parameters
const COMPLEXITY = {
  segments: [4, 6, 6, 8, 8, 10, 12, 12, 16, 20],
  depth:    [0, 0, 1, 1, 2, 2, 3, 3, 4, 5],
  layers:   [1, 2, 2, 3, 3, 4, 4, 5, 6, 7],
  detail:   [2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6.5, 7.5],
  bands:    [0.8, 1, 1.1, 1.2, 1.35, 1.5, 1.7, 1.9, 2.2, 2.6],
};

const DEFAULTS = {
  mode: 'colors', style: 'glass',
  palette: PALETTES['Jewel box'].slice(),
  complexity: 5, segments: 8, depth: 2, layers: 3, detail: 4, bands: 1.35, zoom: 1.3, vignette: 0.35,
  spinSpeed: 2, morphSpeed: 3, motion: 0.5, colorSpeed: 2, pulse: 0.3,
  drift: 0.15, tint: 0, seed: 1.234,
  duration: 15, resolution: '1080x1920', fps: 30, quality: 'high', ssaa: true,
};
const STORE_KEY = 'kaleido-loop-settings-v1';
const BPP = { standard: 0.08, high: 0.15, max: 0.26 };

let state = loadState();
let image = null;          // ImageBitmap (downscaled) or null

// ---------------------------------------------------------------- helpers
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v) => Math.round(v);

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && typeof s === 'object') return sanitize({ ...DEFAULTS, ...s });
  } catch { /* ignore */ }
  return { ...DEFAULTS, palette: DEFAULTS.palette.slice() };
}
function sanitize(s) {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (k in s) out[k] = s[k];
  if (!Array.isArray(out.palette) || !out.palette.length) out.palette = DEFAULTS.palette.slice();
  out.palette = out.palette.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8);
  if (!out.palette.length) out.palette = DEFAULTS.palette.slice();
  out.duration = clamp(Number(out.duration) || 15, 2, 300);
  out.fps = Number(out.fps) || 30;
  return out;
}
function saveState() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* quota */ } }

function dims() { const [w, h] = state.resolution.split('x').map(Number); return { w, h }; }

/**
 * Turn user-facing speeds (per second/minute) into WHOLE numbers of cycles per
 * loop. Whole numbers are what make the last frame lead seamlessly into the first.
 */
function resolveParams(s = state) {
  const T = s.duration;
  const spinTurns = round((s.spinSpeed * T) / 60);
  const morphCycles = s.morphSpeed > 0 ? Math.max(1, round((s.morphSpeed * T) / 20)) : 0;
  const colorCycles = s.colorSpeed > 0 ? Math.max(1, round((s.colorSpeed * T) / 30)) : 0;
  return {
    mode: s.mode === 'image' && image ? 'image' : 'colors',
    style: s.style, palette: s.palette,
    segments: s.segments, depth: s.depth, layers: s.layers, detail: s.detail, bands: s.bands,
    zoom: s.zoom, vignette: s.vignette, motion: s.motion, pulse: morphCycles ? s.pulse : 0,
    drift: s.drift, tint: s.tint, seed: s.seed,
    spinTurns, morphCycles, colorCycles,
  };
}

// ---------------------------------------------------------------- preview
const canvas = $('#preview');
let renderer;
try {
  renderer = new KaleidoRenderer(canvas);
} catch (e) {
  showError(e.message + '\nTry a recent Chrome, Edge, Firefox or Safari.');
}

let playing = true;
let phase = 0;
let last = performance.now();

function sizeCanvas() {
  const stage = $('#stage');
  const { w, h } = dims();
  const maxW = stage.clientWidth - 2, maxH = stage.clientHeight - 2;
  const scale = Math.min(maxW / w, maxH / h);
  const cssW = Math.max(50, Math.floor(w * scale)), cssH = Math.max(50, Math.floor(h * scale));
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  // never render the preview bigger than the output itself
  const k = Math.min(dpr, w / cssW);
  canvas.width = Math.round(cssW * k);
  canvas.height = Math.round(cssH * k);
}

function frame(now) {
  const dt = (now - last) / 1000;
  last = now;
  if (playing) phase = (phase + dt / state.duration) % 1;
  if (renderer) {
    renderer.setParams(resolveParams());
    renderer.render(phase, 1);
  }
  $('#scrub').value = phase;
  $('#clock').textContent = `${(phase * state.duration).toFixed(1)} / ${state.duration.toFixed(1)} s`;
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- controls
function applyComplexity(c) {
  const i = clamp(c, 1, 10) - 1;
  for (const k of Object.keys(COMPLEXITY)) state[k] = COMPLEXITY[k][i];
}

function fmt(key, v) {
  if (key === 'spinSpeed') return (v > 0 ? '+' : '') + v;
  if (['motion', 'pulse', 'tint', 'vignette', 'drift'].includes(key)) return Math.round(v * 100) + '%';
  return String(v);
}

function syncInputs() {
  for (const el of $$('[data-key]')) {
    const k = el.dataset.key;
    if (el.type === 'checkbox') el.checked = !!state[k];
    else el.value = state[k];
  }
  for (const o of $$('output[data-for]')) o.textContent = fmt(o.dataset.for, state[o.dataset.for]);
  document.body.classList.toggle('mode-image', state.mode === 'image');
  for (const b of $$('[data-mode]')) b.classList.toggle('on', b.dataset.mode === state.mode);
  renderPalette();
  updateInfo();
}

function updateInfo() {
  const p = resolveParams();
  const parts = [];
  parts.push(p.spinTurns ? `${Math.abs(p.spinTurns)} turn${Math.abs(p.spinTurns) > 1 ? 's' : ''}` : 'no spin');
  parts.push(p.morphCycles ? `${p.morphCycles} morph cycle${p.morphCycles > 1 ? 's' : ''}` : 'no morph');
  parts.push(p.colorCycles ? `${p.colorCycles} colour cycle${p.colorCycles > 1 ? 's' : ''}` : 'fixed colours');
  $('#loopInfo').textContent = `Per ${state.duration}s loop: ${parts.join(' · ')}. Speeds are rounded to whole cycles so the video loops perfectly.`;

  const { w, h } = dims();
  const bitrate = estimateBitrate();
  const mb = (bitrate * state.duration) / 8 / 1e6;
  const frames = Math.round(state.fps * state.duration);
  $('#sizeInfo').textContent = `${w}×${h}, ${frames} frames, about ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB.`;
}

function estimateBitrate() {
  const { w, h } = dims();
  return Math.round(clamp(w * h * state.fps * BPP[state.quality], 1.5e6, 120e6));
}

function onChange(key, raw, el) {
  let v = raw;
  if (el && (el.type === 'range' || el.type === 'number')) v = Number(raw);
  if (el && el.type === 'checkbox') v = el.checked;
  if (key === 'fps') v = Number(raw);
  if (key === 'duration') v = clamp(Math.round(v) || 15, 2, 300);
  state[key] = v;
  if (key === 'complexity') applyComplexity(v);
  if (key === 'resolution') sizeCanvas();
  syncInputs();
  saveState();
}

for (const el of $$('[data-key]')) {
  const ev = el.type === 'number' ? 'change' : 'input';
  el.addEventListener(ev, () => onChange(el.dataset.key, el.type === 'checkbox' ? el.checked : el.value, el));
}

for (const b of $$('[data-mode]')) {
  b.addEventListener('click', () => {
    state.mode = b.dataset.mode;
    if (state.mode === 'image' && !image) $('#file').click();
    syncInputs(); saveState();
  });
}

// ---------------------------------------------------------------- palette UI
function renderPalette() {
  const box = $('#palette');
  box.innerHTML = '';
  state.palette.forEach((hex, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'swatch';
    const inp = document.createElement('input');
    inp.type = 'color'; inp.value = hex; inp.title = `Colour ${i + 1}`;
    inp.addEventListener('input', () => { state.palette[i] = inp.value; saveState(); });
    wrap.appendChild(inp);
    if (state.palette.length > 2) {
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.title = 'Remove colour';
      x.addEventListener('click', () => { state.palette.splice(i, 1); syncInputs(); saveState(); });
      wrap.appendChild(x);
    }
    box.appendChild(wrap);
  });
  $('#addColor').disabled = state.palette.length >= 8;
}

const presetSel = $('#presetPalette');
presetSel.innerHTML = '<option value="">Presets…</option>' + Object.keys(PALETTES).map((n) => `<option>${n}</option>`).join('');
presetSel.addEventListener('change', () => {
  if (PALETTES[presetSel.value]) { state.palette = PALETTES[presetSel.value].slice(); syncInputs(); saveState(); }
  presetSel.value = '';
});

function randomColor() {
  const h = Math.random() * 360, s = 55 + Math.random() * 40, l = 35 + Math.random() * 40;
  return hslToHex(h, s, l);
}
function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

$('#addColor').addEventListener('click', () => {
  if (state.palette.length < 8) { state.palette.push(randomColor()); syncInputs(); saveState(); }
});
$('#shufflePalette').addEventListener('click', () => {
  const p = state.palette;
  for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  syncInputs(); saveState();
});
$('#reseed').addEventListener('click', () => { state.seed = Math.round(Math.random() * 1000) / 100; saveState(); });
$('#surprise').addEventListener('click', () => {
  const names = Object.keys(PALETTES);
  state.seed = Math.round(Math.random() * 1000) / 100;
  state.complexity = 3 + Math.floor(Math.random() * 8);
  applyComplexity(state.complexity);
  state.segments = [5, 6, 7, 8, 9, 10, 12, 14, 16][Math.floor(Math.random() * 9)];
  if (Math.random() < 0.6) state.palette = PALETTES[names[Math.floor(Math.random() * names.length)]].slice();
  else state.palette = Array.from({ length: 3 + Math.floor(Math.random() * 4) }, randomColor);
  state.style = ['glass', 'silk', 'neon'][Math.floor(Math.random() * 3)];
  state.spinSpeed = [-4, -2, -1, 1, 2, 3, 4][Math.floor(Math.random() * 7)];
  state.morphSpeed = 1 + Math.floor(Math.random() * 6);
  state.motion = Math.round((0.25 + Math.random() * 0.6) * 100) / 100;
  state.zoom = Math.round((0.9 + Math.random() * 1.3) * 20) / 20;
  syncInputs(); saveState();
});

// ---------------------------------------------------------------- image input
async function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  try {
    const bmp = await createImageBitmap(file);
    const max = 2048;
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    image = await createImageBitmap(c);
    renderer && renderer.setImage(image);
    const thumb = $('#thumb');
    thumb.src = c.toDataURL('image/jpeg', 0.7);
    thumb.hidden = false;
    $('#dropText').textContent = `${file.name || 'Pasted image'} · ${c.width}×${c.height}. Click to replace.`;
    state.mode = 'image';
    syncInputs(); saveState();
    hideError();
  } catch (e) {
    showError('Could not read that image: ' + e.message);
  }
}

$('#file').addEventListener('change', (e) => loadImageFile(e.target.files[0]));
const drop = $('#drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => loadImageFile(e.dataTransfer.files[0]));
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) loadImageFile(e.dataTransfer.files[0]); });
window.addEventListener('paste', (e) => {
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
  if (item) loadImageFile(item.getAsFile());
});

// Small k-means to pull a palette out of the image.
$('#imgPalette').addEventListener('click', () => {
  if (!image) { $('#file').click(); return; }
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data;
  const px = [];
  for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
  const k = 6;
  let cent = Array.from({ length: k }, (_, i) => px[Math.floor((i + 0.5) * px.length / k)].slice());
  for (let it = 0; it < 12; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let best = 0, bd = Infinity;
      cent.forEach((q, j) => { const dd = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (dd < bd) { bd = dd; best = j; } });
      const s = sum[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    cent = sum.map((s, j) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cent[j]));
  }
  cent.sort((a, b) => (a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11) - (b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11));
  state.palette = cent.map((q) => '#' + q.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
  syncInputs(); saveState();
});

// ---------------------------------------------------------------- transport
$('#play').addEventListener('click', () => {
  playing = !playing;
  $('#play').textContent = playing ? '❚❚' : '▶';
  $('#play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
});
$('#scrub').addEventListener('input', (e) => { phase = Number(e.target.value) % 1; });

// ---------------------------------------------------------------- settings file
$('#saveSettings').addEventListener('click', () => {
  const data = { ...state, resolved: resolveParams(), app: 'kaleidoscope-loop-studio', version: 1 };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'kaleidoscope-settings.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('#loadSettings').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    state = sanitize(JSON.parse(await f.text()));
    sizeCanvas(); syncInputs(); saveState(); hideError();
  } catch (err) { showError('That settings file could not be read: ' + err.message); }
  e.target.value = '';
});
$('#resetSettings').addEventListener('click', () => {
  state = { ...DEFAULTS, palette: DEFAULTS.palette.slice() };
  sizeCanvas(); syncInputs(); saveState();
});

// ---------------------------------------------------------------- export
let abort = null;
let lastUrl = null;

$('#render').addEventListener('click', async () => {
  if (abort) return;
  hideError();
  const { w, h } = dims();
  if (state.mode === 'image' && !image) { showError('Choose an image first, or switch the source to Colours.'); return; }
  const settings = {
    width: w, height: h, fps: state.fps, duration: state.duration,
    bitrate: estimateBitrate(), ssaa: state.ssaa ? 2 : 1, params: resolveParams(),
  };
  abort = new AbortController();
  const btn = $('#render');
  btn.disabled = true;
  $('#progress').hidden = false;
  const setP = (f, label) => { $('#bar').style.width = (f * 100).toFixed(1) + '%'; $('#progressText').textContent = label; };
  setP(0, 'Starting encoder…');
  const t0 = performance.now();
  try {
    const out = await exportVideo(settings, image, setP, abort.signal);
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(out.blob);
    const v = $('#resultVideo');
    v.src = lastUrl;
    const name = `kaleidoscope-${w}x${h}-${state.duration}s-loop.${out.ext}`;
    const a = $('#download');
    a.href = lastUrl; a.download = name; a.textContent = `Download ${out.ext.toUpperCase()}`;
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    $('#resultInfo').textContent = `${name} · ${(out.blob.size / 1e6).toFixed(1)} MB · ${out.frames} frames · ${out.codec} · rendered in ${secs}s`;
    $('#result').hidden = false;
    $('#result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (e) {
    if (e.name !== 'AbortError') showError('Export failed: ' + (e.message || e));
  } finally {
    abort = null;
    btn.disabled = false;
    $('#progress').hidden = true;
  }
});
$('#cancel').addEventListener('click', () => abort && abort.abort());

function showError(msg) { const e = $('#error'); e.textContent = msg; e.hidden = false; }
function hideError() { $('#error').hidden = true; }

// ---------------------------------------------------------------- boot
if (state.mode === 'image') state.mode = 'colors'; // images are not stored between visits
new ResizeObserver(sizeCanvas).observe($('#stage'));
sizeCanvas();
syncInputs();
requestAnimationFrame((t) => { last = t; frame(t); });

// for debugging / automated checks
window.__kaleido = { get state() { return state; }, resolveParams, renderer, exportVideo };
