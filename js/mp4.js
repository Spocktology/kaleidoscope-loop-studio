// Minimal MP4 (ISO-BMFF) writer for one H.264 video track.
// Takes the chunks a WebCodecs VideoEncoder emits in "avc" format and builds a
// standard "fast start" file (moov before mdat), so it plays everywhere and
// can be uploaded straight to YouTube Shorts, Instagram, TikTok, etc.

const enc = new TextEncoder();

function concat(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const u8 = (n) => new Uint8Array([n & 255]);
const u16 = (n) => new Uint8Array([(n >>> 8) & 255, n & 255]);
const u32 = (n) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const zeros = (n) => new Uint8Array(n);
const str = (s) => enc.encode(s);

function box(type, ...parts) {
  const body = concat(parts);
  return concat([u32(body.length + 8), str(type), body]);
}
function fullBox(type, version, flags, ...parts) {
  return box(type, u8(version), new Uint8Array([(flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...parts);
}
const MATRIX = concat([0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(u32));

export class Mp4Writer {
  constructor({ width, height, fps }) {
    this.width = width;
    this.height = height;
    this.timescale = 90000;
    this.delta = Math.round(90000 / fps);
    this.samples = [];   // Uint8Array per frame, in decode order
    this.keys = [];      // 1-based sample numbers of keyframes
    this.avcC = null;
    this.bytes = 0;
  }

  addChunk(chunk, meta) {
    if (meta && meta.decoderConfig && meta.decoderConfig.description && !this.avcC) {
      const d = meta.decoderConfig.description;
      this.avcC = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
    }
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.samples.push(data);
    this.bytes += data.length;
    if (chunk.type === 'key') this.keys.push(this.samples.length);
  }

  finalize() {
    if (!this.avcC) throw new Error('Encoder did not provide an avcC decoder configuration.');
    if (this.bytes + 8 > 0xffffffff) throw new Error('Video is larger than 4 GB; shorten it or lower the quality.');
    const n = this.samples.length;
    const mediaDur = n * this.delta;
    const movieDur = Math.round((mediaDur / this.timescale) * 1000);

    const ftyp = box('ftyp', str('isom'), u32(0x200), str('isom'), str('iso2'), str('avc1'), str('mp41'));

    const build = (chunkOffset) => {
      const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieDur), u32(0x00010000), u16(0x0100),
        zeros(10), MATRIX, zeros(24), u32(2));
      const tkhd = fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), zeros(4), u32(movieDur), zeros(8),
        u16(0), u16(0), u16(0), zeros(2), MATRIX, u32(this.width << 16 >>> 0), u32(this.height << 16 >>> 0));
      const mdhd = fullBox('mdhd', 0, 0, u32(0), u32(0), u32(this.timescale), u32(mediaDur), u16(0x55c4), u16(0));
      const hdlr = fullBox('hdlr', 0, 0, u32(0), str('vide'), zeros(12), str('Kaleidoscope video\0'));
      const vmhd = fullBox('vmhd', 0, 1, zeros(8));
      const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1)));
      const name = zeros(32);
      name.set(str('Kaleidoscope Loop').slice(0, 31), 1); name[0] = Math.min(31, 17);
      const avc1 = box('avc1', zeros(6), u16(1), u16(0), u16(0), zeros(12), u16(this.width), u16(this.height),
        u32(0x00480000), u32(0x00480000), u32(0), u16(1), name, u16(0x0018), u16(0xffff), box('avcC', this.avcC));
      const stsd = fullBox('stsd', 0, 0, u32(1), avc1);
      const stts = fullBox('stts', 0, 0, u32(1), u32(n), u32(this.delta));
      const stss = fullBox('stss', 0, 0, u32(this.keys.length), ...this.keys.map(u32));
      const stsc = fullBox('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1));
      const stsz = fullBox('stsz', 0, 0, u32(0), u32(n), ...this.samples.map((s) => u32(s.length)));
      const stco = fullBox('stco', 0, 0, u32(1), u32(chunkOffset));
      const stbl = box('stbl', stsd, stts, stss, stsc, stsz, stco);
      const minf = box('minf', vmhd, dinf, stbl);
      const mdia = box('mdia', mdhd, hdlr, minf);
      const trak = box('trak', tkhd, mdia);
      return box('moov', mvhd, trak);
    };

    // moov size does not depend on the offset value, so build twice.
    const moovLen = build(0).length;
    const moov = build(ftyp.length + moovLen + 8);
    const mdatHeader = concat([u32(this.bytes + 8), str('mdat')]);
    return new Blob([ftyp, moov, mdatHeader, ...this.samples], { type: 'video/mp4' });
  }
}
