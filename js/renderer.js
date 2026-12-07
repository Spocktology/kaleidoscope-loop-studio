// WebGL2 kaleidoscope renderer.
//
// Every moving part of the shader is driven by `uPhase` (0..1 = one full loop)
// through sin/cos of WHOLE-NUMBER multiples of 2π·phase, or by a whole number
// of turns. That makes frame(phase = 1) identical to frame(phase = 0), so the
// exported video loops forever with no visible seam.

const VERT = `#version 300 es
in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2  uRes;
uniform float uPhase;       // 0..1 position in the loop
uniform float uSegments;    // mirror count
uniform int   uDepth;       // fractal fold iterations
uniform int   uLayers;      // wave layers (colour mode)
uniform float uDetail;      // pattern frequency
uniform float uZoom;
uniform float uSpin;        // whole turns per loop (signed)
uniform float uCycles;      // whole morph cycles per loop
uniform float uColorCycles; // whole colour cycles per loop
uniform float uMotion;      // morph amplitude 0..1
uniform float uPulse;       // zoom "breathing" amplitude
uniform float uSeed;
uniform int   uMode;        // 0 = colours, 1 = image
uniform int   uStyle;       // 0 glass, 1 silk, 2 neon
uniform vec3  uPal[8];
uniform int   uPalN;
uniform sampler2D uTex;
uniform float uTexAspect;
uniform float uTint;        // image: blend toward palette gradient-map
uniform float uDrift;       // image: drift amount
uniform float uVignette;
uniform float uBands;       // band density for glass / neon
out vec4 outColor;

#define TAU 6.283185307179586

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float h1(float n){ return fract(sin(n * 127.1 + 311.7) * 43758.5453123); }

vec3 palGrad(float x){
  float n = float(uPalN);
  x = fract(x) * n;
  int i = int(floor(x));
  float f = smoothstep(0.0, 1.0, fract(x));
  return mix(uPal[i], uPal[(i + 1) % uPalN], f);
}
vec3 palStep(float x){
  int i = int(mod(floor(x), float(uPalN)));
  return uPal[i];
}

vec2 kaleido(vec2 p, float n){
  float w = TAU / n;
  float a = atan(p.y, p.x);
  a = mod(a, w);
  a = abs(a - 0.5 * w);
  return length(p) * vec2(cos(a), sin(a));
}

float field(vec2 p, float ph){
  float f = 0.0;
  for (int k = 0; k < 8; k++){
    if (k >= uLayers) break;
    float fk = float(k);
    float ang = h1(fk + uSeed) * TAU;
    vec2  d   = vec2(cos(ang), sin(ang));
    float fr  = uDetail * (1.0 + fk * 0.8 + h1(fk * 3.1 + uSeed) * 1.4);
    float m   = (floor(h1(fk * 7.7 + uSeed) * 2.0) + 1.0) * (h1(fk * 1.9 + uSeed) > 0.5 ? 1.0 : -1.0);
    f += sin(dot(p, d) * fr + m * uCycles * ph + h1(fk * 5.3 + uSeed) * TAU) / (1.0 + fk * 0.45);
  }
  f += 0.9 * sin(length(p) * uDetail * 2.2 - uCycles * ph + uSeed);
  return f;
}

void main(){
  float ph = uPhase * TAU;
  vec2 uv  = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float r0 = length(uv);

  float zoom = uZoom * (1.0 + uPulse * 0.25 * sin(uCycles * ph));
  vec2 p = rot(uSpin * ph) * (uv * zoom);
  p = kaleido(p, uSegments);

  for (int i = 0; i < 8; i++){
    if (i >= uDepth) break;
    float fi = float(i);
    vec2 off = vec2(0.42 + uMotion * 0.18 * sin(uCycles * ph + fi * 1.7 + uSeed),
                    0.30 + uMotion * 0.18 * cos(uCycles * ph * 2.0 + fi * 2.3 + uSeed * 1.3));
    p = abs(p) - off;
    p = rot(fi * 0.9 + uSeed * 0.37 + uMotion * 0.5 * sin(uCycles * ph + fi)) * p;
    p *= 1.18;
    p = kaleido(p, max(3.0, floor(uSegments * 0.5)));
  }

  vec3 col;
  if (uMode == 1){
    // Like turning the tube of a real kaleidoscope: the mirrored wedge sweeps
    // around the picture (whole turns per loop) while its centre drifts on a
    // closed path, so every part of the image gets used.
    vec2 q = rot(uCycles * ph + uSeed + 0.35 * uMotion * sin(2.0 * uCycles * ph)) * p;
    vec2 drift = uDrift * vec2(cos(uCycles * ph), 0.6 * sin(2.0 * uCycles * ph));
    vec2 tuv = vec2(q.x / uTexAspect, q.y) * 0.5 + 0.5 + drift;
    tuv.y = 1.0 - tuv.y;
    col = texture(uTex, tuv).rgb;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, palGrad(lum + uColorCycles * uPhase), uTint);
  } else {
    float f = field(p, ph);
    if (uStyle == 0){            // stained glass
      float v  = f * uBands + uColorCycles * float(uPalN) * uPhase;
      float e  = min(fract(v), 1.0 - fract(v));
      float fw = min(fwidth(v), 0.5);
      float lead = smoothstep(0.6 * fw, 1.8 * fw + 0.02, e);
      col = palStep(v) * (0.72 + 0.4 * fract(v));
      col = mix(vec3(0.02), col, lead);
    } else if (uStyle == 1){     // silk
      col = palGrad(f * 0.22 + uColorCycles * uPhase);
      col *= 0.78 + 0.28 * cos(f * 2.4);
    } else {                     // neon
      float v  = f * uBands + uColorCycles * float(uPalN) * uPhase;
      float e  = min(fract(v), 1.0 - fract(v));
      float fw = max(fwidth(v), 1e-4);
      float core = exp(-e / (fw * 1.2));
      float glow = exp(-e * 5.0) * 0.55;
      col = palGrad(floor(v + 0.5) / float(uPalN) * 0.999) * (core + glow) + uPal[0] * 0.04;
    }
  }

  col *= 1.0 - uVignette * smoothstep(0.35, 1.15, r0);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// Down-sampling pass for supersampling: a 2x2 box filter via one bilinear tap.
const BLIT = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uRes;
out vec4 outColor;
void main(){ outColor = texture(uSrc, gl_FragCoord.xy / uRes); }`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error('Shader compile failed: ' + log);
  }
  return s;
}

function program(gl, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program link failed: ' + gl.getProgramInfoLog(p));
  return p;
}

export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export class KaleidoRenderer {
  constructor(canvas, { preserveDrawingBuffer = false } = {}) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer, premultipliedAlpha: false, alpha: false });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.prog = program(gl, FRAG);
    this.blit = program(gl, BLIT);
    this.u = {};
    const n = gl.getProgramParameter(this.prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(this.prog, i).name.replace('[0]', '');
      this.u[name] = gl.getUniformLocation(this.prog, name);
    }
    this.bu = { uSrc: gl.getUniformLocation(this.blit, 'uSrc'), uRes: gl.getUniformLocation(this.blit, 'uRes') };

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // 1x1 placeholder texture so the sampler is always valid.
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
    this.texAspect = 1;

    this.fbo = null; this.fboTex = null; this.fboW = 0; this.fboH = 0;
    this.params = null;
  }

  /** source: HTMLImageElement | ImageBitmap | HTMLCanvasElement */
  setImage(source) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    this.texAspect = (source.width || 1) / (source.height || 1);
  }

  /** p: resolved shader parameters (see resolveParams in app.js) */
  setParams(p) { this.params = p; }

  ensureFbo(w, h) {
    const gl = this.gl;
    if (this.fbo && this.fboW === w && this.fboH === h) return;
    if (this.fbo) { gl.deleteFramebuffer(this.fbo); gl.deleteTexture(this.fboTex); }
    this.fboTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
    this.fboW = w; this.fboH = h;
  }

  /** Draw one frame. phase in [0,1). ssaa = 1 or 2. */
  render(phase, ssaa = 1) {
    const gl = this.gl, p = this.params, u = this.u;
    if (!p) return;
    const W = this.canvas.width, H = this.canvas.height;
    const sw = W * ssaa, sh = H * ssaa;

    if (ssaa > 1) { this.ensureFbo(sw, sh); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); }
    else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, sw, sh);

    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(u.uTex, 0);
    gl.uniform2f(u.uRes, sw, sh);
    gl.uniform1f(u.uPhase, phase);
    gl.uniform1f(u.uSegments, p.segments);
    gl.uniform1i(u.uDepth, p.depth);
    gl.uniform1i(u.uLayers, p.layers);
    gl.uniform1f(u.uDetail, p.detail);
    gl.uniform1f(u.uZoom, p.zoom);
    gl.uniform1f(u.uSpin, p.spinTurns);
    gl.uniform1f(u.uCycles, p.morphCycles);
    gl.uniform1f(u.uColorCycles, p.colorCycles);
    gl.uniform1f(u.uMotion, p.motion);
    gl.uniform1f(u.uPulse, p.pulse);
    gl.uniform1f(u.uSeed, p.seed);
    gl.uniform1i(u.uMode, p.mode === 'image' ? 1 : 0);
    gl.uniform1i(u.uStyle, { glass: 0, silk: 1, neon: 2 }[p.style] ?? 0);
    const pal = new Float32Array(24);
    p.palette.slice(0, 8).forEach((hex, i) => pal.set(hexToRgb(hex), i * 3));
    gl.uniform3fv(u.uPal, pal);
    gl.uniform1i(u.uPalN, Math.max(1, Math.min(8, p.palette.length)));
    gl.uniform1f(u.uTexAspect, this.texAspect);
    gl.uniform1f(u.uTint, p.tint);
    gl.uniform1f(u.uDrift, p.drift);
    gl.uniform1f(u.uVignette, p.vignette);
    gl.uniform1f(u.uBands, p.bands);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (ssaa > 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.useProgram(this.blit);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
      gl.uniform1i(this.bu.uSrc, 0);
      gl.uniform2f(this.bu.uRes, W, H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  destroy() {
    const ext = this.gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
}
