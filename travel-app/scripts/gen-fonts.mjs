// Zen Maru Gothic の @font-face を、woff2 だけを参照する形で src/fonts.css に書き出す。
// （fontsource の CSS は woff のフォールバックも並べるため、CSS と配信ファイルが倍になる）
// 使い方: node scripts/gen-fonts.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'node_modules/@fontsource/zen-maru-gothic');
const weights = [400, 500, 700];
let out = '/* 自動生成: scripts/gen-fonts.mjs（Zen Maru Gothic, SIL Open Font License 1.1） */\n';
for (const w of weights) {
  const css = readFileSync(join(pkg, `${w}.css`), 'utf8');
  out += css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/,\s*url\([^)]*\.woff\)\s*format\('woff'\)/g, '')
    .replace(/url\(\.\/files\//g, "url('../node_modules/@fontsource/zen-maru-gothic/files/")
    .replace(/\.woff2\)/g, ".woff2')")
    // 文字が後から丸ゴシックに差し替わると行の幅・高さが変わって画面がブレるので、読み込むまで（最大約3秒）表示を待つ
    .replace(/font-display: swap;/g, 'font-display: block;')
    .replace(/\n\s*\n/g, '\n');
}
writeFileSync(join(root, 'src/fonts.css'), out);
console.log('src/fonts.css', out.length, 'bytes', (out.match(/@font-face/g) || []).length, 'rules');
