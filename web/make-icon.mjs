// logo.svg -> app/icon.ico (PNG w kilku rozmiarach)
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';
const full = readFileSync('src/logo.svg', 'utf8');
const small = full.replace(/<path d="M104[^>]*>/, '').replace('stroke-width="24"', 'stroke-width="30"').replace('x="8" y="8" width="240" height="240"', 'x="0" y="0" width="256" height="256"');
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const imgs = sizes.map(s => new Resvg(s <= 32 ? small : full, { fitTo: { mode: 'width', value: s } }).render().asPng());
const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let off = head.length;
sizes.forEach((s, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = s === 256 ? 0 : s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(imgs[i].length, o + 8); head.writeUInt32LE(off, o + 12); off += imgs[i].length; });
writeFileSync('../app/icon.ico', Buffer.concat([head, ...imgs]));
