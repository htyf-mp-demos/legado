import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

// 只使用本次正式构建的公开配置。拒绝调试地址、过期产物和未审查的附加字段。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async name =>
  JSON.parse(await fs.readFile(path.join(root, name), 'utf8'));
const { htyf } = await readJson('app.json');
const built = await readJson('dist/app.json');
const fields = new Set([
  'type',
  'entry',
  'version',
  'name',
  'appid',
  'rotate',
  'appUrlConfig',
  'zipUrl',
  'projectname',
  'icon',
  'engines',
]);
assert.ok(
  Object.keys(built).every(key => fields.has(key)),
  'Unexpected launch metadata',
);
assert.equal(typeof built.engines, 'string');
assert.deepEqual(
  built,
  { engines: built.engines, ...htyf },
  'Rebuild the current project first',
);
for (const address of [built.appUrlConfig, built.zipUrl]) {
  const url = new URL(address);
  assert.ok(
    url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
  );
}
const shareUrl = `https://mp.dagouzhi.com/share?data=${encodeURIComponent(JSON.stringify(built))}`;
const shareImage = await fs.readFile(path.join(root, 'dist/qrcode.png'));
const expected = await QRCode.toBuffer(shareUrl, { scale: 6, margin: 4 });
assert.ok(
  shareImage.equals(expected),
  'CLI share image does not match dist/app.json',
);
const readmePath = path.join(root, 'README.md');
const readme = await fs.readFile(readmePath, 'utf8');
const marker =
  /(\*\*\[配置分享入口 \/ Configured share entry\]\()[^)]*(\)\*\*)/;
assert.ok(marker.test(readme), 'Missing README share entry');
const assets = path.join(root, 'docs/assets');
await fs.mkdir(assets, { recursive: true });
await fs.writeFile(path.join(assets, 'htyf-share-qr.png'), shareImage);
await fs.writeFile(path.join(assets, 'htyf-share-url.txt'), `${shareUrl}\n`);
await fs.writeFile(readmePath, readme.replace(marker, `$1${shareUrl}$2`));
console.log(shareUrl);
