/* eslint-disable */
// 全画面のスクリーンショットを撮る（デザイン確認用）。npm run build 後に実行。
// 使い方: node e2e/shots.cjs [出力先] [dark]
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { bundles } = require('./seed.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'screenshots', 'design'));
const DARK = process.argv[3] === 'dark';
fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/travel/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices[process.env.DEVICE || 'iPhone 15'], locale: 'ja-JP', timezoneId: 'Asia/Tokyo', colorScheme: DARK ? 'dark' : 'light', serviceWorkers: 'block' });
  const days = Array.from({ length: 16 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i - 1); return d.toISOString().slice(0, 10); });
  await ctx.route(/\/\/api\.open-meteo\.com/, (r) => r.fulfill({ json: { current: { temperature_2m: 22.4, weather_code: 2 }, daily: { time: days, weather_code: days.map((_, i) => [1, 2, 61, 3, 0][i % 5]), temperature_2m_max: days.map((_, i) => 24 + (i % 3)), temperature_2m_min: days.map(() => 18), precipitation_probability_max: days.map((_, i) => [10, 20, 70, 30, 0][i % 5]) } } }));
  await ctx.route(/open\.er-api\.com/, (r) => r.fulfill({ json: { result: 'success', base_code: 'JPY', time_last_update_unix: Math.floor(Date.now() / 1000), rates: { JPY: 1, TWD: 0.21, USD: 0.0066 } } }));
  await ctx.route(/geocoding-api|nominatim/, (r) => r.abort());
  await ctx.route(/tile\.openstreetmap\.org/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89+7dfwAJUAPTLG6tygAAAABJRU5ErkJggg==', 'base64') }));
  // 目的地写真（Wikipedia）のモック。PHOTO_FIXTURE に画像ファイルを指定すると、その画像を写真として表示する
  const PHOTO = process.env.PHOTO_FIXTURE && fs.existsSync(process.env.PHOTO_FIXTURE) ? fs.readFileSync(process.env.PHOTO_FIXTURE) : Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk2Lj7PwAEpgJdBEzl1gAAAABJRU5ErkJggg==', 'base64');
  const PHOTOS = { '台北': [25.04, 121.56, 'Taipei_skyline_view.jpg'], '国立故宮博物院': [25.1024, 121.5485, 'National_Palace_Museum_Taipei.jpg'] };
  await ctx.route(/wikipedia\.org/, (r) => {
    const u = new URL(r.request().url());
    const titles = u.searchParams.get('titles') || '';
    if (u.searchParams.get('prop') === 'imageinfo') return r.fulfill({ json: { query: { pages: [{ title: titles, imageinfo: [{ extmetadata: { Artist: { value: '<a href="#">Sample Photographer</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] }] } } });
    // NO_PHOTO=1 のときは写真が見つからない場合（無地のヘッダー）を撮る
    const hit = process.env.NO_PHOTO ? null : PHOTOS[titles];
    if (!hit) return r.fulfill({ json: { query: { pages: [{ title: titles, missing: true }] } } });
    r.fulfill({ json: { query: { pages: [{ title: titles, coordinates: [{ lat: hit[0], lon: hit[1] }], pageimage: hit[2], thumbnail: { source: `https://upload.wikimedia.org/test/${hit[2]}`, width: 1600, height: 1060 }, original: { source: `https://upload.wikimedia.org/test/${hit[2]}`, width: 4000, height: 2650 } }] } } });
  });
  await ctx.route(/upload\.wikimedia\.org/, (r) => r.fulfill({ status: 200, contentType: process.env.PHOTO_FIXTURE ? 'image/jpeg' : 'image/png', body: PHOTO }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  const shot = async (name, full = false) => { await page.waitForTimeout(350); await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full }); };

  await page.goto(base);
  await page.waitForTimeout(500);
  await shot('00-home-empty');
  // サンプル旅行を読み込む
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seed-'));
  let tripId = '';
  for (const b of bundles()) {
    const f = path.join(tmp, `${b.trip.id}.json`);
    fs.writeFileSync(f, JSON.stringify(b));
    await page.goto(`${base}#/settings`);
    await page.locator('input[type=file][accept*="json"]').setInputFiles(f);
    await page.getByRole('button', { name: /上書き|復元/ }).click();
    await page.waitForURL(/#\/t\//);
    tripId = b.trip.id;
  }
  await page.goto(base);
  await shot('01-home');
  await shot('01-home-full', true);
  const T = `${base}#/t/${tripId}`;
  const screens = [
    ['02-dashboard', ''], ['03-schedule', '/schedule'], ['04-map', '/map'], ['05-bookings', '/bookings'], ['06-budget', '/budget'],
    ['07-packing', '/packing'], ['07b-tasks', '/packing?tab=tasks'], ['07c-souvenir', '/packing?tab=souvenir'], ['08-docs', '/docs'], ['08b-spots', '/spots'], ['08c-import', '/import'], ['09-share', '/share'], ['10-ai', '/ai'], ['11-journal', '/journal'], ['12-notify', '/notify'],
  ];
  for (const [name, p] of screens) {
    await page.goto(`${T}${p}`);
    await page.waitForTimeout(p === '/map' ? 1300 : 500);
    await shot(name);
    await shot(`${name}-full`, true);
  }
  // シート・フォーム
  await page.goto(`${T}/budget`); await page.waitForTimeout(300);
  for (const tab of ['カテゴリ', '精算']) { await page.getByRole('radio', { name: tab }).or(page.getByRole('button', { name: tab, exact: true })).first().click().catch(() => {}); await shot(`06-budget-${tab}`); }
  await page.goto(`${T}/schedule`); await page.waitForTimeout(300);
  await page.locator('.plan-card, [data-plan]').first().click().catch(() => {});
  await shot('13-plan-sheet');
  await page.goto(`${T}/schedule`); await page.waitForTimeout(300);
  await page.getByRole('button', { name: '予定を追加' }).last().click().catch(() => {});
  await shot('14-plan-new');
  await page.goto(`${T}`); await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'メニュー' }).first().click().catch(() => {});
  await shot('15-more-sheet');
  await page.goto(`${base}`); await page.waitForTimeout(300);
  await page.getByRole('button', { name: '旅行を作成' }).first().click().catch(() => {});
  await shot('16-trip-form');
  await page.goto(`${T}/budget`); await page.waitForTimeout(300);
  await page.getByRole('button', { name: '支出を追加' }).last().click().catch(() => {});
  await shot('17-expense-form');
  await page.goto(`${T}/bookings`); await page.waitForTimeout(300);
  await page.getByRole('button', { name: /フライトを追加|予約を追加|追加/ }).last().click().catch(() => {});
  await shot('18-booking-add');
  await page.goto(`${base}#/settings`);
  await shot('19-settings');
  await shot('19-settings-full', true);
  // PC幅
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(`${T}`); await page.waitForTimeout(600); await shot('20-desktop-dashboard');
  await page.goto(`${T}/schedule`); await page.waitForTimeout(600); await shot('21-desktop-schedule');
  await page.goto(base); await page.waitForTimeout(600); await shot('22-desktop-home');
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
  await browser.close(); srv.close();
})();
