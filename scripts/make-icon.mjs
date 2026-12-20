// Generates the 1024px Redline app icon PNG with no dependencies:
// a paper document, grey text lines, one red highlighted line with a red margin bar.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const S = 1024, px = new Uint8Array(S * S * 4);
const hex = h => [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];
function rrect(x0, y0, x1, y1, r, col, a = 255) {
  const [R,G,B] = hex(col);
  for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) {
    const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x;
    const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y;
    const d = Math.hypot(x + .5 - cx, y + .5 - cy);
    const cov = Math.max(0, Math.min(1, r - d + .5)) * a / 255;
    if (cov <= 0) continue;
    const i = (y * S + x) * 4, oa = px[i+3] / 255, na = cov + oa * (1 - cov);
    px[i]   = (R * cov + px[i]   * oa * (1 - cov)) / na;
    px[i+1] = (G * cov + px[i+1] * oa * (1 - cov)) / na;
    px[i+2] = (B * cov + px[i+2] * oa * (1 - cov)) / na;
    px[i+3] = na * 255;
  }
}
rrect(100, 100, 924, 924, 190, '#111216');           // ink tile
rrect(250, 190, 774, 834, 48, '#F9F8F6');            // paper
const lines = [[310, 640], [310, 560], [310, 680], null, [310, 600], [310, 520]];
let y = 290;
for (const l of lines) {
  if (l) rrect(l[0], y, l[0] + (l[1] - 310), y + 34, 17, '#C9C6C0');
  else { rrect(292, y - 18, 716, y + 52, 14, '#E72E2E', 46); rrect(212, y - 18, 238, y + 52, 13, '#E72E2E'); rrect(310, y, 690, y + 34, 17, '#E72E2E'); }
  y += 88;
}
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let r = 0; r < S; r++) { raw[r * (S * 4 + 1)] = 0; Buffer.from(px.buffer, r * S * 4, S * 4).copy(raw, r * (S * 4 + 1) + 1); }
const crcT = Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(process.argv[2] || 'icon.png', Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
