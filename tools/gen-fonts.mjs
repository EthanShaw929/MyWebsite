/**
 * 从 MyStatic 的共享字体清单（vendor/fonts.manifest.json）生成本站的 @font-face 与 preload 清单。
 * 字体文件全部是全量分片（西文按 script、中文按全字库分片），托管在 static.ethan929.com；
 * 页面用到哪个字符，浏览器才按 unicode-range 下载对应分片——不再需要按站点字符集子集化。
 *
 * 用法：node tools/gen-fonts.mjs（prebuild / build-all 会自动跑）
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'vendor', 'fonts.manifest.json');
const CSS_OUT = join(ROOT, 'css', '_fonts.generated.css');
const PRELOAD_OUT = join(ROOT, 'css', 'fonts', 'preload.json');

// 本站用到的族；familyMap 可把共享族名映射成本站 CSS 里已有的名字
const FAMILIES = [
  'Inter', 'Google Sans Flex', 'Encode Sans SC', 'Source Serif 4', 'JetBrains Mono',
  'Noto Sans SC', 'Noto Serif SC', 'Playfair Display', 'Playfair Display SC',
];
const FAMILY_MAP = {};
const EXTRA = {};
const PRELOAD = {
  // head.njk: <link rel="preload" href="{{ sharedFont('GoogleSansFlex') }}">
  GoogleSansFlex: { family: 'Google Sans Flex', style: 'normal' },
};

if (!existsSync(MANIFEST)) throw new Error('缺少 vendor/fonts.manifest.json：先运行 npm run sync:static（或构建 MyStatic）');
const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));

function urHas(range, cp) {
  if (!range) return true;
  for (const part of range.split(',')) {
    const t = part.trim();
    if (!t.startsWith('U+')) continue;
    const r = t.slice(2);
    if (r.includes('-')) {
      const [a, b] = r.split('-');
      if (parseInt(a, 16) <= cp && cp <= parseInt(b, 16)) return true;
    } else if (parseInt(r, 16) === cp) return true;
  }
  return false;
}

function pickLatin(family, style) {
  const faces = manifest.faces.filter((f) => f.family === family && f.style === style);
  return faces.find((f) => urHas(f.unicodeRange, 0x20) && urHas(f.unicodeRange, 0x7e))
    || faces.find((f) => urHas(f.unicodeRange, 0x41));
}

const faces = manifest.faces.filter((f) => FAMILIES.includes(f.family));
const lines = [
  '/* 由 tools/gen-fonts.mjs 从 MyStatic fonts.manifest.json 生成，请勿手改。',
  '   全量字体分片（含希腊/西里尔/拉丁扩展与中文全字库），每个 face 都带 unicode-range：按需下载。 */',
];
for (const f of faces) {
  const family = FAMILY_MAP[f.family] || f.family;
  lines.push('@font-face {');
  lines.push(`\tfont-family: '${family}';`);
  lines.push(`\tfont-style: ${f.style};`);
  lines.push(`\tfont-weight: ${f.weight};`);
  lines.push('\tfont-display: swap;');
  if (EXTRA[f.family]) lines.push(`\t${EXTRA[f.family]}`);
  lines.push(`\tsrc: url('${f.url}') format('woff2');`);
  if (f.unicodeRange) lines.push(`\tunicode-range: ${f.unicodeRange};`);
  lines.push('}');
}
mkdirSync(dirname(CSS_OUT), { recursive: true });
writeFileSync(CSS_OUT, lines.join('\n') + '\n');

const preload = {};
for (const [key, spec] of Object.entries(PRELOAD)) {
  const f = pickLatin(spec.family, spec.style);
  if (!f) throw new Error(`清单里找不到 preload 字体：${spec.family} ${spec.style}`);
  preload[key] = f.url;
}
mkdirSync(dirname(PRELOAD_OUT), { recursive: true });
writeFileSync(PRELOAD_OUT, `${JSON.stringify(preload, null, 2)}\n`);
console.log(`✓ 字体声明 ${faces.length}/${manifest.faces.length} faces -> css/_fonts.generated.css；preload -> css/fonts/preload.json`);
