// Generates assets/app-icon.png (512x512): amber pill with an ink and an indigo light. No deps.
// NOTE: never write to assets/icon.png - on Windows that is the same file as assets/Icon.png (ExpoXR mark).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const S = 512;
const px = Buffer.alloc(S * S * 4);

function cov(d) { return Math.max(0, Math.min(1, 0.5 - d)); } // AA from signed distance

function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

for (let y = 0; y < S; y++)
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    let r = 0, g = 0, b = 0, a = 0;
    const bg = cov(sdRoundRect(x, y, 256, 256, 236, 120, 120));
    // LimitLight palette (website/Design/system/tokens.css): amber signature pill, ink and indigo lights
    if (bg > 0) { r = 246; g = 168; b = 0; a = bg; }
    const dots = [[170, 256, [18, 19, 32]], [342, 256, [97, 116, 232]]];
    for (const [dx, dy, c] of dots) {
      const k = cov(Math.hypot(x - dx, y - dy) - 52);
      if (k > 0) {
        r = r * (1 - k) + c[0] * k;
        g = g * (1 - k) + c[1] * k;
        b = b * (1 - k) + c[2] * k;
        a = Math.max(a, k);
      }
    }
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = Math.round(a * 255);
  }

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}

const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'assets', 'app-icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('wrote', out);
