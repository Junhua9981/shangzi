// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 把 extension/ 打包成可以上傳商店的 zip。同樣的內容永遠產生同樣的檔案。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'extension');
const { version } = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (pkg.version !== version) throw new Error(`版本不一致：manifest.json 是 ${version}，package.json 是 ${pkg.version}`);

const files = fs
  .readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile() && !d.name.startsWith('.'))
  .map((d) => path.relative(src, path.join(d.parentPath, d.name)).split(path.sep).join('/'))
  .sort();

const body = [];
const index = [];
let at = 0;
for (const name of files) {
  const data = fs.readFileSync(path.join(src, name));
  const packed = zlib.deflateRawSync(data, { level: 9 });
  const id = Buffer.from(name, 'utf8');
  const common = Buffer.alloc(26);
  common.writeUInt16LE(20, 0); // 需要的版本
  common.writeUInt16LE(0x0800, 2); // 檔名是 UTF-8
  common.writeUInt16LE(8, 4); // deflate
  common.writeUInt16LE(0, 6); // 時間固定
  common.writeUInt16LE(0x5c21, 8); // 日期固定：2026-01-01
  common.writeUInt32LE(zlib.crc32(data), 10);
  common.writeUInt32LE(packed.length, 14);
  common.writeUInt32LE(data.length, 18);
  common.writeUInt16LE(id.length, 22);
  body.push(Buffer.from('PK\x03\x04', 'latin1'), common, id, packed);
  const rest = Buffer.alloc(14);
  rest.writeUInt32LE(at, 10);
  index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, rest, id);
  at += 30 + id.length + packed.length;
}
const dir = Buffer.concat(index);
const end = Buffer.alloc(22);
end.write('PK\x05\x06', 0, 'latin1');
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(dir.length, 12);
end.writeUInt32LE(at, 16);

const out = path.join(root, 'dist', `shangzi-${version}.zip`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([...body, dir, end]));
console.log(`${path.relative(root, out)}：${files.length} 個檔案，${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
