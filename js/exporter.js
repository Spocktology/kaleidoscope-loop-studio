// Frame-exact video export.
// Primary path: WebCodecs VideoEncoder (H.264) + our MP4 writer. Every frame is
// rendered at phase = i / totalFrames, so the clip ends exactly one frame before
// it would repeat: played on loop it never jumps.
// Fallback path (no WebCodecs/H.264): MediaRecorder WebM, recorded in real time.

import { KaleidoRenderer } from './renderer.js';
import { Mp4Writer } from './mp4.js';

// H.264 level from macroblocks per frame / per second.
function avcLevel(w, h, fps) {
  const mbs = Math.ceil(w / 16) * Math.ceil(h / 16);
  const rate = mbs * fps;
  const table = [
    [0x1f, 3600, 108000], [0x20, 5120, 216000], [0x28, 8192, 245760], [0x2a, 8704, 522240],
    [0x32, 22080, 589824], [0x33, 36864, 983040], [0x34, 36864, 2073600],
  ];
  for (const [lvl, maxFs, maxRate] of table) if (mbs <= maxFs && rate <= maxRate) return lvl;
  return 0x34;
}

async function pickEncoderConfig(width, height, fps, bitrate) {
  if (typeof VideoEncoder === 'undefined') return null;
  const lvl = avcLevel(width, height, fps).toString(16).padStart(2, '0');
  const profiles = ['6400', '4d00', '4200']; // High, Main, Baseline (constraint byte 00)
  for (const accel of ['no-preference', 'prefer-software']) {
    for (const prof of profiles) {
      const config = {
        codec: `avc1.${prof}${lvl}`,
        width, height, framerate: fps, bitrate,
        bitrateMode: 'variable',
        hardwareAcceleration: accel,
        avc: { format: 'avc' },
      };
      try {
        const s = await VideoEncoder.isConfigSupported(config);
        if (s.supported) return s.config;
      } catch { /* try next */ }
    }
  }
  return null;
}

export async function canExportMp4(width, height, fps) {
  return !!(await pickEncoderConfig(width, height, fps, 8_000_000));
}

function makeRenderer(settings, image) {
  const canvas = document.createElement('canvas');
  canvas.width = settings.width;
  canvas.height = settings.height;
  const r = new KaleidoRenderer(canvas, { preserveDrawingBuffer: true });
  if (image) r.setImage(image);
  r.setParams(settings.params);
  return { canvas, r };
}

const tick = () => new Promise((res) => setTimeout(res, 0));

/**
 * settings: { width, height, fps, duration, bitrate, ssaa, params }
 * onProgress(fraction, label)
 * Returns { blob, ext, mime, frames }
 */
export async function exportVideo(settings, image, onProgress, signal) {
  const { width, height, fps, duration, bitrate } = settings;
  const total = Math.max(2, Math.round(fps * duration));
  const config = await pickEncoderConfig(width, height, fps, bitrate);
  if (!config) return exportRealtime(settings, image, onProgress, signal);

  const { r, canvas } = makeRenderer(settings, image);
  const mp4 = new Mp4Writer({ width, height, fps });
  let encodeError = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => mp4.addChunk(chunk, meta),
    error: (e) => { encodeError = e; },
  });
  encoder.configure(config);

  const frameUs = 1e6 / fps;
  const keyEvery = Math.max(1, Math.round(fps * 2));
  const t0 = performance.now();
  try {
    for (let i = 0; i < total; i++) {
      if (signal && signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      if (encodeError) throw encodeError;
      r.render(i / total, settings.ssaa);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * frameUs), duration: Math.round(frameUs) });
      encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 6) {
        await new Promise((res) => {
          if ('ondequeue' in encoder) encoder.addEventListener('dequeue', res, { once: true });
          else setTimeout(res, 4);
        });
      }
      if (i % 3 === 0 || i === total - 1) {
        const elapsed = (performance.now() - t0) / 1000;
        const eta = (elapsed / (i + 1)) * (total - i - 1);
        onProgress((i + 1) / total, `Encoding frame ${i + 1} / ${total} · ~${Math.ceil(eta)}s left`);
        await tick();
      }
    }
    onProgress(1, 'Finishing…');
    await encoder.flush();
    if (encodeError) throw encodeError;
    const blob = mp4.finalize();
    return { blob, ext: 'mp4', mime: 'video/mp4', frames: total, codec: config.codec };
  } finally {
    if (encoder.state !== 'closed') encoder.close();
    r.destroy();
  }
}

async function exportRealtime(settings, image, onProgress, signal) {
  if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot encode video (no WebCodecs or MediaRecorder).');
  const { width, height, fps, duration, bitrate } = settings;
  const total = Math.max(2, Math.round(fps * duration));
  const { r, canvas } = makeRenderer(settings, image);
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
    .find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate });
  const parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const stopped = new Promise((res) => (rec.onstop = res));
  rec.start(1000);
  const start = performance.now();
  try {
    for (let i = 0; i < total; i++) {
      if (signal && signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      r.render(i / total, 1);
      track.requestFrame();
      const wait = start + ((i + 1) * 1000) / fps - performance.now();
      await new Promise((res) => setTimeout(res, Math.max(0, wait)));
      if (i % 5 === 0) onProgress((i + 1) / total, `Recording in real time (fallback) ${i + 1} / ${total}`);
    }
  } finally {
    rec.stop();
    await stopped;
    r.destroy();
  }
  const type = (mime || 'video/webm').split(';')[0];
  return { blob: new Blob(parts, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', mime: type, frames: total, codec: mime || 'webm' };
}
