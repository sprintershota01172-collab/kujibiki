/* eslint-disable */
// iPhone 表示での E2E スモークテスト。ビルド済みの ../travel をローカルで配信して操作する。
// 外部API（天気・地名・為替）はテスト用の固定レスポンスに差し替え、場所検索は失敗させてフォールバックを確認する。
// 実行: npm run build && npm run e2e
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.mjs': 'text/javascript', '.woff2': 'font/woff2', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('nf'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

// ブラウザは Asia/Tokyo で動かすので、「今日」も日本時間で求める（UTCとの日付ずれで失敗しないように）
const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return iso(d); };

async function mockApis(ctx) {
  await ctx.route(/geocoding-api\.open-meteo\.com/, (r) => {
    const q = new URL(r.request().url()).searchParams.get('name') || '';
    r.fulfill({ json: /台北|taipei/i.test(q) ? { results: [{ id: 1668341, name: '台北', latitude: 25.033, longitude: 121.565, country: '台湾', country_code: 'TW', admin1: '台北市', timezone: 'Asia/Taipei', feature_code: 'PPLC' }] } : {} });
  });
  // 施設検索（Photon / Wikipedia）: 実際の応答形式に合わせた固定データ。「龍山寺」は通信失敗にしてエラー表示を確認
  const HNL = { city: 'Honolulu', state: 'Hawaii', country: 'United States', countrycode: 'US', postcode: '96815', street: 'Kalia Road' };
  const feat = (id, name, key, value, lat, lng, extra) => ({ geometry: { coordinates: [lng, lat] }, properties: { osm_id: id, osm_type: 'W', osm_key: key, osm_value: value, name, ...extra } });
  await ctx.route(/photon\.komoot\.io/, (r) => {
    const u = new URL(r.request().url());
    const q = (u.searchParams.get('q') || '').toLowerCase();
    if (q.includes('龍山寺')) return r.abort();
    const features = [];
    if (q.startsWith('halek')) features.push(feat(1, 'Halekulani', 'tourism', 'hotel', 21.2795, -157.8329, { ...HNL, housenumber: '2199' }), feat(2, 'Halepuna Waikiki by Halekulani', 'tourism', 'hotel', 21.2802, -157.8318, { ...HNL, housenumber: '2233' }));
    if (q.startsWith('halep')) features.push(feat(2, 'Halepuna Waikiki by Halekulani', 'tourism', 'hotel', 21.2802, -157.8318, { ...HNL, housenumber: '2233' }));
    r.fulfill({ json: { features } });
  });
  await ctx.route(/wikipedia\.org/, (r) => {
    const u = new URL(r.request().url());
    const q = u.searchParams.get('gpssearch') || '';
    if (q.includes('龍山寺')) return r.abort();
    const pages = 'ハレクラニ'.startsWith(q) || q.startsWith('ハレクラニ') ? [{ pageid: 10, title: 'ハレクラニ', index: 1, description: 'ハワイ州ホノルルのホテル', coordinates: [{ lat: 21.2794, lon: -157.8331, country: 'US' }] }] : [];
    r.fulfill({ json: { query: { pages } } });
  });
  await ctx.route(/\/\/api\.open-meteo\.com/, (r) => {
    const days = Array.from({ length: 16 }, (_, i) => addDays(i - 1));
    r.fulfill({ json: { current: { temperature_2m: 21.4, weather_code: 2 }, daily: { time: days, weather_code: days.map((_, i) => (i % 3 ? 2 : 61)), temperature_2m_max: days.map(() => 24), temperature_2m_min: days.map(() => 17), precipitation_probability_max: days.map((_, i) => (i % 3 ? 10 : 70)) } } });
  });
  await ctx.route(/open\.er-api\.com/, (r) => r.fulfill({ json: { result: 'success', base_code: 'JPY', time_last_update_unix: Math.floor(Date.now() / 1000), rates: { JPY: 1, TWD: 0.21, USD: 0.0066 } } }));
  await ctx.route(/nominatim\.openstreetmap\.org/, (r) => r.abort());
  await ctx.route(/tile\.openstreetmap\.org/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64') }));
}

// ===== 日時ピッカーの操作（文字入力ではなく、タップ・スワイプで設定する） =====
const norm = (t) => String(t || '').replace(/\s+/g, '');
async function readDb(page, store) {
  return page.evaluate((st) => new Promise((res, rej) => {
    const r = indexedDB.open('tabiori');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => { const q = r.result.transaction(st).objectStore(st).getAll(); q.onsuccess = () => { res(q.result); r.result.close(); }; };
  }), store);
}
async function waitAttr(loc, name, value, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await loc.getAttribute(name)) === String(value)) return true;
    await new Promise((r) => setTimeout(r, 60));
  }
  return false;
}
/** 指で縦/横にスワイプ（CDP のタッチイベント。ブラウザ本来のスクロール・ポインター処理が動く） */
async function touchSwipe(cdp, page, loc, dx, dy, steps = 12) {
  const b = await loc.boundingBox();
  const x = b.x + b.width / 2 - dx / 2;
  const y = b.y + b.height / 2 - dy / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / steps, y: y + (dy * i) / steps }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function edgeSwipe(cdp, page, x0, dx, steps = 14, wait = 16) {
  const y = 420;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (dx * i) / steps, y: y + i * 0.5 }] });
    await page.waitForTimeout(wait);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(700);
}
async function edgeSwipeAt(cdp, page, x0, y, dx, steps = 14) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (dx * i) / steps, y: y + i * 0.5 }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(700);
}
async function pickDate(page, sel, isoDate) {
  await page.locator(sel).click();
  const sh = page.locator('.picker-sheet');
  await sh.waitFor();
  const [ty, tm] = isoDate.split('-').map(Number);
  for (let i = 0; i < 24; i++) {
    const m = (await sh.locator('.cal-title').innerText()).match(/(\d+)年(\d+)月/);
    const diff = (ty - Number(m[1])) * 12 + (tm - Number(m[2]));
    if (!diff) break;
    await sh.getByRole('button', { name: diff > 0 ? '次の月' : '前の月' }).click();
  }
  await sh.locator(`.cal-day[data-date="${isoDate}"]:not(.out)`).click();
  await sh.locator('.dt-done').click();
  await sh.waitFor({ state: 'detached' });
}
/** ホイールを回して時刻を合わせる（マウスホイール＝トラックパッドのスクロール） */
async function pickTime(page, sel, hhmm) {
  await page.locator(sel).click();
  const sh = page.locator('.picker-sheet');
  await sh.waitFor();
  await page.waitForTimeout(400);
  const [h, m] = hhmm.split(':').map(Number);
  for (const [name, target, count] of [['時', h, 24], ['分', m, 60]]) {
    const w = sh.getByRole('spinbutton', { name, exact: true });
    for (let tries = 0; tries < 3; tries++) {
      const cur = Number(await w.getAttribute('aria-valuenow'));
      if (cur === target) break;
      let diff = (target - cur + count) % count;
      if (diff > count / 2) diff -= count;
      const b = await w.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.wheel(0, diff * 44);
      await waitAttr(w, 'aria-valuenow', target, 2500);
    }
  }
  await sh.locator('.dt-done').click();
  await sh.waitFor({ state: 'detached' });
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/travel/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'allow' });
  await mockApis(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|nominatim|ERR_FAILED|net::/.test(m.text()) && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${n}.png`) });

  try {
    // 1. ホーム（空）
    await page.goto(base);
    await page.getByText('最初の旅行をつくりましょう').waitFor();
    check('ホーム: 空の状態を表示', true);
    check('ホーム: 「資料から旅行をつくる」ボタンは出さない', (await page.getByRole('button', { name: /資料/ }).count()) === 0);
    await shot('01-home-empty');

    // 2. 旅行を作成（都市検索で時差・通貨を自動設定）
    await page.getByRole('button', { name: '旅行を作成' }).first().click();
    await page.locator('#tf-dest').fill('台北');
    await page.getByRole('option', { name: /台北/ }).first().click();
    const tz = await page.locator('#tf-tz').inputValue();
    check('都市検索でタイムゾーンを自動設定', tz === 'Asia/Taipei', tz);
    check('都市検索で現地通貨を自動設定', (await page.locator('#tf-local').inputValue()) === 'TWD');
    await pickDate(page, '#tf-start', addDays(-1));
    await pickDate(page, '#tf-end', addDays(2));
    check('日付: カレンダーのタップで出発日・帰宅日を設定', (await page.locator('#tf-start').getAttribute('data-value')) === addDays(-1) && (await page.locator('#tf-end').getAttribute('data-value')) === addDays(2));
    await page.locator('#tf-budget').fill('150000');
    await page.getByPlaceholder('同行者の名前を追加').fill('ゆき');
    await page.getByRole('button', { name: '追加', exact: true }).click();
    await shot('02-trip-form');
    await page.getByRole('button', { name: 'この内容で旅行を作成' }).click();
    await page.waitForURL(/#\/t\//);
    const tripUrl = page.url();
    const tripId = tripUrl.split('#/t/')[1].split('/')[0];
    await page.getByText('今日の予定').first().waitFor({ timeout: 5000 }).catch(() => {});
    check('旅行作成 → ダッシュボード表示', await page.locator('.trip-overview .nav-title b').filter({ hasText: '台北' }).isVisible());
    await shot('03-dashboard');

    // 3. 予定を追加（重複警告）
    await page.goto(`${base}#/t/${tripId}/schedule`);
    const addPlan = async (title, s, e, coords) => {
      await page.getByRole('button', { name: '予定を追加' }).last().click();
      await page.locator('#pf-title').fill(title);
      await page.locator('#pf-title').blur(); // 名前の候補リストを閉じてからタップ
      await page.waitForTimeout(150);
      await pickTime(page, '#pf-start', s);
      await pickTime(page, '#pf-end', e);
      if (coords) await page.locator('.place-input input').fill(coords);
      await page.locator('.sheet-head').getByRole('button', { name: '追加' }).click();
      await page.locator('.sheet').waitFor({ state: 'detached' });
    };
    // 3a. キーボード: 1文字目でフォーカスが外れない（以前は1文字目でキーボードが閉じていた）
    await page.getByRole('button', { name: '予定を追加' }).last().click();
    await page.locator('#pf-title').click();
    let focusKept = true;
    for (const ch of ['h', 'a', 'w', 'a']) {
      await page.keyboard.type(ch);
      await page.waitForTimeout(60);
      const id = await page.evaluate(() => document.activeElement && document.activeElement.id);
      if (id !== 'pf-title') focusKept = false;
    }
    check('入力: 1文字目以降もフォーカス（キーボード）が維持される', focusKept && (await page.locator('#pf-title').inputValue()) === 'hawa');
    // 3b. 日本語変換（IME）: 変換中も入力欄が作り直されず、確定後も続けて入力できる
    await page.locator('#pf-title').fill('');
    const cdp = await ctx.newCDPSession(page);
    const handle = await page.locator('#pf-title').elementHandle();
    await page.evaluate((el) => { el.dataset.mark = 'same-node'; }, handle);
    await cdp.send('Input.imeSetComposition', { text: 'は', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.imeSetComposition', { text: 'はれ', selectionStart: 2, selectionEnd: 2 });
    await cdp.send('Input.imeSetComposition', { text: 'ハレ', selectionStart: 2, selectionEnd: 2 });
    await page.waitForTimeout(300); // 検索候補の更新を挟む
    await cdp.send('Input.insertText', { text: 'ハレ' });
    await page.keyboard.type('');
    await cdp.send('Input.imeSetComposition', { text: 'くらに', selectionStart: 3, selectionEnd: 3 });
    await cdp.send('Input.insertText', { text: 'クラニ' });
    const imeVal = await page.locator('#pf-title').inputValue();
    const sameNode = await page.evaluate(() => document.activeElement && document.activeElement.dataset.mark === 'same-node');
    check('入力: 日本語変換中も入力欄が再生成されず、連続入力できる', imeVal === 'ハレクラニ' && sameNode, `${imeVal} / sameNode=${sameNode}`);
    // 3c. 予定名「ハレクラニ」から場所の候補 → 選ぶと住所・位置が入る
    const opt = page.locator('.place-options button', { hasText: 'Honolulu' }).filter({ hasText: 'ハレクラニ' }).first();
    const optOk = await opt.waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
    const optText = optOk ? await opt.innerText() : '';
    check('検索: 「ハレクラニ」でハワイの Halekulani が候補に出る（都市・国名つき）', optOk && /Halekulani/.test(optText) && /Honolulu/.test(optText) && /アメリカ/.test(optText), optText.replace(/\s+/g, ' '));
    const focusDuringSuggest = await page.evaluate(() => document.activeElement && document.activeElement.id);
    check('入力: 検索候補が更新されてもフォーカスが外れない', focusDuringSuggest === 'pf-title', String(focusDuringSuggest));
    if (optOk) await opt.click();
    const addr = await page.locator('.place-input input').inputValue();
    check('検索: 候補を選ぶと住所が自動入力される', /2199 Kalia Road/.test(addr) && /Honolulu/.test(addr), addr);
    check('検索: 候補を選ぶと緯度経度が設定される', await page.getByText(/地図に表示されます|を設定しました/).first().isVisible().catch(() => false));
    // 3d. 場所欄で直接検索（ローマ字の表記揺れ: ハレプナ → Halepuna）
    await page.locator('.place-input input').fill('');
    await page.locator('.place-input input').click();
    await page.keyboard.type('ハレプナ', { delay: 40 });
    const opt2 = page.locator('.place-options button', { hasText: 'Halepuna' }).first();
    const opt2Ok = await opt2.waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
    check('検索: 「ハレプナ」で Halepuna Waikiki が候補に出る', opt2Ok);
    if (opt2Ok) await opt2.click();
    check('検索: 場所欄で選んだ住所が反映される', /2233 Kalia Road/.test(await page.locator('.place-input input').inputValue()));
    await shot('03b-place-search');
    await page.locator('.sheet-head').getByRole('button', { name: '追加' }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    await page.getByText('ハレクラニ').first().click();
    check('検索: 保存後も住所・位置が保持される', /2233 Kalia Road/.test(await page.locator('.place-input input').inputValue()));
    await page.locator('.sheet-head').getByRole('button', { name: /キャンセル|閉じる/ }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    // 3e. 通信できないときのエラー表示
    await page.getByRole('button', { name: '予定を追加' }).last().click();
    await page.locator('.place-input input').click();
    await page.keyboard.type('龍山寺');
    check('検索: 通信できないときはメッセージを表示', await page.getByText(/検索できません/).first().waitFor({ timeout: 6000 }).then(() => true).catch(() => false));
    await page.locator('.sheet-head').getByRole('button', { name: 'キャンセル' }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    await addPlan('故宮博物院', '10:00', '12:00', '25.1024, 121.5485');
    await addPlan('台北101', '11:00', '13:00', 'https://www.google.com/maps/place/Taipei+101/@25.0339,121.5645,17z');
    await page.getByText('故宮博物院').first().waitFor();
    const overlap = await page.getByText(/重複しています/).first().isVisible().catch(() => false);
    check('予定の追加と時間重複の警告', overlap);
    check('座標からの移動時間を表示', await page.locator('.seg-line').first().isVisible().catch(() => false));
    await shot('04-schedule');

    // 3f. 日時ピッカー: スワイプ・タップで日時を変え、保存すると DB に反映される
    await page.getByText('故宮博物院').first().click();
    await page.locator('#pf-start').click();
    const ps = page.locator('.picker-sheet');
    await ps.waitFor();
    await page.waitForTimeout(450);
    const big = async () => norm(await ps.getByTestId('time-big').innerText());
    check('時刻: 選択中の時刻を大きく表示', (await big()) === '10:00', await big());
    const mw = ps.getByRole('spinbutton', { name: '分', exact: true });
    const hw = ps.getByRole('spinbutton', { name: '時', exact: true });
    await touchSwipe(cdp, page, mw, 0, -132); // 指で上へ 3目盛り
    await waitAttr(mw, 'aria-valuenow', 3);
    check('時刻: 分ホイールを指でスワイプすると1分単位で変わる', (await big()) === '10:03', await big());
    await touchSwipe(cdp, page, hw, 0, 88); // 時ホイールを下へ 2目盛り（分は変わらない）
    await waitAttr(hw, 'aria-valuenow', 8);
    check('時刻: 時ホイールは分と独立して動く', (await big()) === '08:03', await big());
    await ps.locator('.wheel-col').first().locator('.wheel-item.near').last().click(); // 中央の1つ下の数字をタップ
    await waitAttr(hw, 'aria-valuenow', 9);
    check('時刻: ホイールの数字をタップして選べる', (await big()) === '09:03', await big());
    for (let i = 0; i < 3; i++) await ps.getByRole('button', { name: '分を1つ減らす' }).click();
    await ps.getByRole('button', { name: '時を1つ増やす' }).click();
    await waitAttr(mw, 'aria-valuenow', 0);
    await waitAttr(hw, 'aria-valuenow', 10);
    check('時刻: ▲▼ボタンのタップで増減できる', (await big()) === '10:00', await big());
    await ps.getByRole('button', { name: '+1時間' }).click();
    await ps.getByRole('button', { name: '+30分' }).click();
    await ps.getByRole('button', { name: '−15分' }).click();
    await waitAttr(mw, 'aria-valuenow', 15);
    const diffText = norm(await ps.locator('.dt-diff').innerText());
    check('時刻: クイックボタン（+1時間・+30分・−15分）とホイールが連動', (await big()) === '11:15' && (await hw.getAttribute('aria-valuenow')) === '11', await big());
    check('時刻: 変更前との差を表示', diffText.includes('変更前10:00') && diffText.includes('+1時間15分'), diffText);
    await shot('04b-time-picker');
    await ps.locator('.dt-done').click();
    await ps.waitFor({ state: 'detached' });
    check('時刻: 設定で反映され、終了時刻も間隔（2時間）を保って動く', norm(await page.locator('#pf-start').innerText()) === '11:15' && norm(await page.locator('#pf-end').innerText()) === '13:15', `${norm(await page.locator('#pf-start').innerText())}-${norm(await page.locator('#pf-end').innerText())}`);
    // キャンセルでは変わらない
    await page.locator('#pf-end').click();
    await ps.waitFor();
    await ps.getByRole('button', { name: '+1時間' }).click();
    await ps.locator('.sheet-head').getByRole('button', { name: 'キャンセル' }).click();
    await ps.waitFor({ state: 'detached' });
    check('時刻: キャンセルすると値は変わらない', norm(await page.locator('#pf-end').innerText()) === '13:15');
    check('時刻: 子シートを閉じても予定の編集画面は開いたまま', await page.locator('#pf-title').isVisible());
    // 所要時間ステッパー（終了時刻があるときは終了が動く）
    await page.getByRole('button', { name: '所要時間を15分長く' }).click();
    check('所要時間: ＋で15分延び、終了時刻に反映', norm(await page.locator('#pf-end').innerText()) === '13:30' && norm(await page.locator('#pf-dur').innerText()).includes('2時間15分'));
    await page.getByRole('button', { name: '所要時間を15分短く' }).click();
    // ワンタップで日時をずらす
    await page.getByRole('button', { name: '30分後', exact: true }).click();
    check('ワンタップ: 30分後で開始・終了がまとめて動く', norm(await page.locator('#pf-start').innerText()) === '11:45' && norm(await page.locator('#pf-end').innerText()) === '13:45');
    await page.getByRole('button', { name: '15分前', exact: true }).click();
    await page.getByRole('button', { name: '1時間後', exact: true }).click();
    check('ワンタップ: 15分前・1時間後', norm(await page.locator('#pf-start').innerText()) === '12:30');
    const day0 = await page.locator('#pf-date').getAttribute('data-value');
    await page.getByRole('button', { name: '翌日', exact: true }).click();
    const day1 = await page.locator('#pf-date').getAttribute('data-value');
    await page.getByRole('button', { name: '前日', exact: true }).click();
    const day2 = await page.locator('#pf-date').getAttribute('data-value');
    const nextDay = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    check('ワンタップ: 翌日・前日で日付が動く', day1 === nextDay(day0, 1) && day2 === day0, `${day0} → ${day1} → ${day2}`);
    // カレンダー: 左右スワイプで月移動、前/次の月ボタン、今日、日付タップ
    await page.locator('#pf-date').click();
    await ps.waitFor();
    await page.waitForTimeout(450); // シートが開くアニメーションの完了を待つ
    const title0 = await ps.locator('.cal-title').innerText();
    await touchSwipe(cdp, page, ps.locator('.cal-swipe'), -160, 6);
    await page.waitForTimeout(350);
    const title1 = await ps.locator('.cal-title').innerText();
    await touchSwipe(cdp, page, ps.locator('.cal-swipe'), 160, -4);
    await page.waitForTimeout(350);
    const title2 = await ps.locator('.cal-title').innerText();
    check('日付: 左右スワイプで月を移動', title1 !== title0 && title2 === title0, `${title0} → ${title1} → ${title2}`);
    await ps.getByRole('button', { name: '次の月' }).click();
    const title3 = await ps.locator('.cal-title').innerText();
    await ps.getByRole('button', { name: '前の月' }).click();
    check('日付: 前の月・次の月ボタン', title3 === title1 && (await ps.locator('.cal-title').innerText()) === title0);
    await ps.getByRole('button', { name: '次の月' }).click();
    await ps.getByRole('button', { name: '今日', exact: true }).click();
    const todayJa = `${today.getMonth() + 1}月${today.getDate()}日`;
    check('日付: 「今日」をワンタップで選択（月も戻る）', norm(await ps.getByTestId('date-big').innerText()).includes(todayJa) && (await ps.locator('.cal-title').innerText()) === `${today.getFullYear()}年${today.getMonth() + 1}月`);
    const outside = ps.locator(`.cal-day[data-date="${addDays(-3)}"]`);
    if (await outside.count()) check('日付: 旅行期間外の日は選べない', await outside.first().isDisabled());
    const target = addDays(2);
    await ps.locator(`.cal-day[data-date="${target}"]`).first().click();
    check('日付: タップした日が選択表示になる', (await ps.locator(`.cal-day.sel[data-date="${target}"]`).count()) === 1);
    await shot('04c-date-picker');
    await ps.locator('.dt-done').click();
    await ps.waitFor({ state: 'detached' });
    check('日付: 設定で予定の日付に反映', (await page.locator('#pf-date').getAttribute('data-value')) === target && norm(await page.locator('#pf-date').innerText()).startsWith('4日目'));
    await page.locator('.sheet-head').getByRole('button', { name: '保存' }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    const saved = (await readDb(page, 'plans')).find((p) => p.title === '故宮博物院' && !p.deletedAt);
    check('保存: 日時の変更がデータベースに保存される', !!saved && saved.date === target && saved.startTime === '12:30' && saved.endTime === '14:30' && saved.durationMin === 120, saved ? `${saved.date} ${saved.startTime}-${saved.endTime} (${saved.durationMin}分)` : 'なし');
    await page.reload();
    await page.getByText('台北101').first().waitFor({ timeout: 5000 }).catch(() => {});
    const again = (await readDb(page, 'plans')).find((p) => p.title === '故宮博物院' && !p.deletedAt);
    check('保存: 再読み込み後も変更後の日時が残る', !!again && again.date === target && again.startTime === '12:30');

    // 4. 支出（TWD → JPY 換算）
    await page.goto(`${base}#/t/${tripId}/budget`);
    await page.getByRole('button', { name: '支出を追加' }).last().click();
    await page.locator('#ef-amt').fill('500');
    await page.locator('#ef-title').fill('小籠包');
    await pickDate(page, '#ef-date', addDays(1));
    // テスト用レート: 1 JPY = 0.21 TWD → 500 TWD ≈ 2,381円
    await page.getByText(/2,381/).first().waitFor({ timeout: 5000 }).catch(() => {});
    await shot('05-expense-form');
    await page.locator('.sheet-head').getByRole('button', { name: '保存' }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    const body = await page.locator('body').innerText();
    check('支出を外貨で登録し円換算', /2,381/.test(body) && /147,619/.test(body) && body.includes('小籠包'), (body.match(/[¥￥]\s?[\d,]+/g) || []).slice(0, 4).join(' '));
    await shot('06-budget');
    const exp = (await readDb(page, 'expenses')).find((x) => x.title === '小籠包');
    check('支出: カレンダーで選んだ日付が保存される', !!exp && exp.date === addDays(1), exp && exp.date);

    // 4b. ホテル: チェックイン日をタップ → チェックアウトが翌日に自動調整、時刻はホイール
    await page.goto(`${base}#/t/${tripId}/bookings`);
    await page.locator('.fab').click();
    await page.locator('.sheet').getByRole('button', { name: /ホテル/ }).click();
    await page.locator('#hf-name').fill('テストホテル');
    await pickDate(page, '#hf-cid', addDays(2));
    check('ホテル: チェックイン日を選ぶとチェックアウトが翌日に自動調整', (await page.locator('#hf-cod').getAttribute('data-value')) === addDays(3));
    await pickTime(page, '#hf-cit', '16:30');
    await pickTime(page, '#hf-cot', '10:45');
    await page.locator('.sheet-head').getByRole('button', { name: '保存' }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    const hotel = (await readDb(page, 'hotels')).find((x) => x.name === 'テストホテル');
    check('ホテル: 日付・時刻がデータベースに保存される', !!hotel && hotel.checkInDate === addDays(2) && hotel.checkOutDate === addDays(3) && hotel.checkInTime === '16:30' && hotel.checkOutTime === '10:45', hotel ? `${hotel.checkInDate} ${hotel.checkInTime} → ${hotel.checkOutDate} ${hotel.checkOutTime}` : 'なし');

    // 5. 持ち物
    await page.goto(`${base}#/t/${tripId}/packing`);
    await page.getByLabel('持ち物の名前').fill('変換プラグ');
    await page.getByRole('button', { name: '追加', exact: true }).click();
    await page.getByText('変換プラグ').waitFor();
    await page.getByRole('button', { name: '変換プラグをチェックにする' }).click();
    await page.getByText(/準備完了 100%/).waitFor({ timeout: 3000 }).then(() => check('持ち物の追加とチェック', true)).catch(() => check('持ち物の追加とチェック', false));
    await shot('07-packing');

    // 6. 書類: 暗号化保管庫
    await page.goto(`${base}#/t/${tripId}/docs`);
    await page.getByText('PINを設定して使い始める').click();
    await page.locator('#pin1').fill('482915');
    await page.locator('#pin2').fill('482915');
    await page.getByRole('button', { name: '設定する' }).click();
    await page.getByText('重要情報を追加').click();
    await page.getByRole('button', { name: /パスポート/ }).click();
    await page.locator('#v-number').fill('TK1234567');
    await page.getByRole('button', { name: '暗号化して保存' }).last().click();
    await page.getByText('すべての旅行').first().waitFor();
    const raw = await page.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('tabiori');
      r.onsuccess = () => { const tx = r.result.transaction('vault'); const q = tx.objectStore('vault').getAll(); q.onsuccess = () => res(JSON.stringify(q.result)); };
    }));
    check('パスポート番号を暗号化して保存（平文で保存されない）', !raw.includes('TK1234567') && raw.length > 10);
    await shot('08-docs-vault');

    // 7. 地図・予約・AI・通知・共有・設定の画面表示
    for (const [tab, text, n] of [
      ['map', '訪問順', '09-map'],
      ['bookings', 'フライト', '10-bookings'],
      ['ai', 'AIを設定すると', '11-ai'],
      ['spots', '要予約', '11b-spots'],
      ['notify', 'カレンダーに追加', '12-notify'],
      ['share', '旅行を書き出す', '13-share'],
      ['journal', '旅の評価', '14-journal'],
    ]) {
      await page.goto(`${base}#/t/${tripId}/${tab}`);
      const ok = await page.getByText(text).first().waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
      check(`画面表示: ${tab}`, ok);
      if (tab === 'map') {
        await page.waitForTimeout(1200); // 地図のズームアニメーション完了を待つ
        const inView = await page.evaluate(() => {
          const box = document.querySelector('.map-wrap').getBoundingClientRect();
          return [...document.querySelectorAll('.map-wrap .marker-num')].every((m) => {
            const r = m.getBoundingClientRect();
            return r.top >= box.top && r.bottom <= box.bottom && r.left >= box.left && r.right <= box.right;
          });
        });
        check('地図: すべての地点が表示範囲に収まる', inView);
      }
      await shot(n);
    }
    await page.goto(`${base}#/settings`);
    check('画面表示: 設定', await page.getByText('経路案内に使う地図アプリ').waitFor({ timeout: 5000 }).then(() => true).catch(() => false));
    await shot('15-settings');

    // 7b. アシスタントの即答（AIなし・登録データから）
    await page.goto(`${base}#/t/${tripId}/ai`);
    await page.getByRole('button', { name: 'チェックイン時間は？' }).click();
    const ans = await page.locator('.bubble.assistant').last().textContent().catch(() => '');
    check('アシスタント: 登録データから即答（AI未設定でも動作）', /チェックイン|ホテル/.test(ans || ''), (ans || '').slice(0, 80));

    // 7c. 資料を読み込む（AI未設定 → 端末内の簡易読み取り）: PDF を生成して読み込み → 確認 → 一括登録 → 再読み込みは重複
    {
      const gen = await ctx.newPage();
      await gen.setContent(`<html><body style="font-family:sans-serif;font-size:14px">
        <h1>E-Ticket Itinerary / ご旅程</h1>
        <p>Flight BR 108 TSA ${addDays(1).replace(/-/g, '/')} 08:10 HND 12:20</p>
        <p>Booking reference: QX7P2L</p>
        <p>Hotel: Palais de Chine Hotel</p>
        <p>Check-in ${addDays(1).replace(/-/g, '/')} 15:00</p>
        <p>Check-out ${addDays(2).replace(/-/g, '/')} 11:00</p>
        <p>Total JPY 86,400</p></body></html>`);
      const pdf = await gen.pdf({ format: 'A4' });
      await gen.close();
      await page.goto(`${base}#/t/${tripId}/import`);
      await page.getByText('簡易読み取り（端末内）').first().waitFor({ timeout: 5000 });
      await page.locator('[data-testid=import-input]').setInputFiles({ name: 'itinerary.pdf', mimeType: 'application/pdf', buffer: pdf });
      const found = await page.getByText('BR 108').first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
      check('資料読み込み: PDFからフライトを抽出', found);
      check('資料読み込み: ホテル・支払いも分類', (await page.getByText('Palais de Chine Hotel').count()) > 0 && (await page.getByText('支払い').count()) > 0);
      check('資料読み込み: 推測した値は「要確認」', (await page.locator('.badge.warn', { hasText: '要確認' }).count()) > 0);
      await shot('18-import-review');
      await page.getByRole('button', { name: /一括登録/ }).click();
      await page.getByText('登録しました').first().waitFor({ timeout: 10000 });
      const db1 = await page.evaluate(() => new Promise((res) => {
        const r = indexedDB.open('tabiori');
        r.onsuccess = () => {
          const tx = r.result.transaction(['flights', 'hotels', 'docs', 'expenses']);
          const out = {};
          let n = 0;
          for (const t of ['flights', 'hotels', 'docs', 'expenses']) { const q = tx.objectStore(t).getAll(); q.onsuccess = () => { out[t] = q.result; if (++n === 4) res(out); }; }
        };
      }));
      const fl = db1.flights.find((f) => f.flightNo === 'BR 108');
      const doc = db1.docs.find((d) => d.imported && d.imported.fileName === 'itinerary.pdf');
      check('一括登録: フライトに予約番号・出どころ（書類・ページ）', !!fl && fl.bookingRef === 'QX7P2L' && fl.depTz === 'Asia/Taipei' && fl.arrTz === 'Asia/Tokyo' && fl.src && doc && fl.src.docId === doc.id && fl.src.page === 1 && fl.attachmentIds.length === 1);
      check('一括登録: ホテルと書類（原本・ハッシュ・登録レコード）', db1.hotels.some((h) => h.name.includes('Palais de Chine')) && doc && doc.imported.hash.length === 64 && doc.imported.records.length >= 2);
      await shot('19-import-done');
      // 同じファイルをもう一度（「ほかの資料も読み込む」から）
      await page.getByRole('button', { name: 'ほかの資料も読み込む' }).click();
      await page.locator('[data-testid=import-input]').setInputFiles({ name: 'itinerary.pdf', mimeType: 'application/pdf', buffer: pdf });
      await page.getByText('読み込み済みです').first().waitFor({ timeout: 20000 });
      const dupOk = (await page.getByText('登録済みと重複').count()) > 0 && (await page.getByRole('button', { name: '原本だけ保存' }).count()) === 1;
      check('二重登録防止: 同じファイル・既存データとの重複を検出して選択しない', dupOk);
      await page.goto(`${base}#/t/${tripId}/bookings`);
      check('予約画面に反映', await page.getByText('BR 108').first().waitFor({ timeout: 5000 }).then(() => true).catch(() => false));
    }

    // 7d. AIで読み取り（Claude API は固定応答に差し替え）→ 資料から新しい旅行を作成
    {
      const blank = (kind, o) => Object.assign({ kind, page: 1, confidence: 'high', uncertainFields: [], evidence: '', title: '', airline: '', flightNo: '', fromCode: '', fromName: '', toCode: '', toName: '', depDate: '', depTime: '', arrDate: '', arrTime: '', timeBasis: 'local', depTerminal: '', arrTerminal: '', seat: '', cabin: '', baggage: '', checkin: '', checkInDate: '', checkInTime: '', checkOutDate: '', checkOutTime: '', guests: '', roomType: '', paymentStatus: 'unknown', requests: '', address: '', phone: '', date: '', startTime: '', endTime: '', durationMin: '', hours: '', partySize: '', bookingStatus: 'unknown', url: '', bookingRef: '', amount: '', currency: '', paidAmount: '', dueDate: '', notes: '' }, o);
      const d1 = '2027-03-20', d2 = '2027-03-23';
      const extraction = {
        documentType: 'itinerary', summary: 'ソウル3泊4日 旅程表',
        trip: { destination: 'ソウル', startDate: d1, endDate: d2, travelers: '2', budget: '', totalCost: '180000', paid: '50000', balance: '130000', balanceDue: '2027-02-20', currency: 'JPY', notes: '集合は出発2時間前' },
        items: [
          blank('flight', { flightNo: 'KE 704', airline: '大韓航空', fromCode: 'NRT', toCode: 'ICN', depDate: d1, depTime: '09:55', arrDate: d1, arrTime: '12:35', seat: '32A', cabin: 'エコノミー', bookingRef: 'K3ZQ9P', evidence: 'KE704 成田 09:55' }),
          blank('hotel', { page: 2, title: 'ロッテホテル ソウル', checkInDate: d1, checkInTime: '15:00', checkOutDate: d2, checkOutTime: '', guests: '2', roomType: 'ツイン', bookingRef: 'LT-88812', amount: '450000', currency: 'KRW', paymentStatus: 'onsite', uncertainFields: ['checkOutTime'] }),
          blank('restaurant', { page: 2, title: '明洞 参鶏湯', date: '2027-03-21', startTime: '18:00', partySize: '2', bookingStatus: 'needed' }),
          blank('todo', { page: 3, title: '残金の支払い', dueDate: '2027-02-20' }),
        ],
      };
      let aiReq = null;
      await page.route('https://api.anthropic.com/**', async (r) => {
        aiReq = r.request().postDataJSON();
        await r.fulfill({ json: { id: 'msg_test', type: 'message', role: 'assistant', model: 'test', content: [{ type: 'text', text: JSON.stringify(extraction) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } } });
      });
      await page.evaluate(() => new Promise((res) => {
        const r = indexedDB.open('tabiori');
        r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ key: 'ai', value: { mode: 'key', apiKey: 'sk-test-dummy' } }); tx.oncomplete = () => res(); };
      }));
      await page.goto(`${base}#/`);
      await page.goto(`${base}#/import`);
      await page.getByText('AIで読み取り（Claude）').first().waitFor({ timeout: 5000 });
      const img = fs.readFileSync(path.join(__dirname, '..', 'public', 'icons', 'icon-192.png'));
      await page.locator('[data-testid=import-input]').setInputFiles({ name: 'seoul.png', mimeType: 'image/png', buffer: img });
      const got = await page.getByText('KE 704').first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
      const blocks = aiReq && aiReq.messages && aiReq.messages[0].content;
      check('AI読み取り: 画像を送り、構造化データを受け取る', got && Array.isArray(blocks) && blocks[0].type === 'image' && !!aiReq.output_config, aiReq ? JSON.stringify(aiReq).slice(0, 120) : 'no request');
      check('AI読み取り: レストラン（要予約）・やること・残金を分類', (await page.getByText('明洞 参鶏湯').count()) > 0 && (await page.getByText('要予約').count()) > 0 && (await page.getByText('残金').count()) > 0);
      check('AI読み取り: 要確認の項目に印', (await page.locator('.badge.warn', { hasText: '要確認' }).count()) > 0);
      await shot('20-import-ai-review');
      await page.getByRole('button', { name: /一括登録/ }).click();
      await page.getByText('登録しました').first().waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: '旅行の概要へ' }).click();
      const newTrip = await page.locator('.trip-overview .nav-title b').first().textContent({ timeout: 5000 }).catch(() => '');
      check('資料から新しい旅行を作成（行き先・期間）', /ソウル/.test(newTrip || ''), newTrip || '');
      const newId = page.url().split('#/t/')[1].split('/')[0];
      const db2 = await page.evaluate((id) => new Promise((res) => {
        const r = indexedDB.open('tabiori');
        r.onsuccess = () => {
          const out = {}; let n = 0; const names = ['trips', 'flights', 'hotels', 'plans', 'tasks', 'expenses'];
          const tx = r.result.transaction(names);
          for (const t of names) { const q = tx.objectStore(t).getAll(); q.onsuccess = () => { out[t] = q.result.filter((x) => x.tripId === id); if (++n === names.length) res(out); }; }
        };
      }), newId);
      const t2 = db2.trips[0];
      const h2 = db2.hotels[0];
      check('新しい旅行: 日程・タイムゾーン・現地通貨', t2 && t2.startDate === d1 && t2.endDate === d2 && t2.timezone === 'Asia/Seoul' && t2.localCurrency === 'KRW', t2 ? `${t2.startDate} ${t2.endDate} ${t2.timezone} ${t2.localCurrency}` : '');
      check('新しい旅行: ホテル（現地払い・要確認）・予定（要予約）・やること・支出', h2 && h2.payment === 'onsite' && h2.src.unverified.includes('checkOutTime') && db2.plans.some((p) => p.type === 'restaurant' && p.needsBooking && !p.booked && p.partySize === 2) && db2.tasks.length === 1 && db2.expenses.some((e) => e.currency === 'KRW' && e.amount === 450000));
      await page.goto(`${base}#/t/${newId}/spots`);
      check('行きたい場所: 未予約の店を「要予約」（オレンジ）で表示', await page.locator('.wish-list .badge.bk-need').first().waitFor({ timeout: 5000 }).then(() => true).catch(() => false));
      await shot('21-spots');
      await page.unroute('https://api.anthropic.com/**');
      await page.evaluate(() => new Promise((res) => {
        const r = indexedDB.open('tabiori');
        r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').delete('ai'); tx.oncomplete = () => res(); };
      }));
    }

    // 8. オフライン（Service Worker からの起動とデータ保持）
    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 });
    await ctx.setOffline(true);
    await page.reload();
    const offlineOk = await page.getByText('台北').first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    check('オフラインで起動し、保存済みデータを表示', offlineOk);
    await page.goto(`${base}#/t/${tripId}/schedule`);
    await addPlan('夜市', '19:00', '21:00');
    check('オフラインで予定を追加', await page.getByText('夜市').first().isVisible());
    await shot('16-offline');
    await ctx.setOffline(false);

    // 8b. サンプル旅行（ハワイ）: 設定から追加 → ホームにお知らせ → 削除しても自分の旅行は残る
    await page.goto(`${base}#/settings`);
    await page.getByRole('button', { name: /ハワイのサンプルを追加/ }).click();
    await page.locator('.trip-overview .nav-title b').filter({ hasText: 'ホノルル' }).waitFor({ timeout: 8000 });
    const sampleTrips = (await readDb(page, 'trips')).filter((t) => t._sample === 1 && t.deleted !== 1);
    const samplePlans = (await readDb(page, 'plans')).filter((p) => sampleTrips[0] && p.tripId === sampleTrips[0].id);
    check('サンプル: ハワイの旅行を追加（予定・フライト・ホテル付き）', sampleTrips.length === 1 && samplePlans.length > 10, `${sampleTrips.length} trip / ${samplePlans.length} plans`);
    await page.goto(`${base}#/`);
    await page.locator('.sample-note').waitFor({ timeout: 5000 });
    check('サンプル: ホームに「サンプルの旅行が入っています」', await page.locator('.sample-note').isVisible());
    await page.locator('.sample-note').getByRole('button', { name: '削除' }).click();
    await page.locator('.sample-note').waitFor({ state: 'detached', timeout: 5000 });
    const afterTrips = (await readDb(page, 'trips')).filter((t) => t.deleted !== 1);
    check('サンプル: 削除するとサンプルだけ消え、自分の旅行は残る', !afterTrips.some((t) => t._sample === 1) && afterTrips.some((t) => t.id === tripId), afterTrips.map((t) => t.name).join(' / '));

    // 8c. 左端からスワイプして戻る（ホーム画面に追加したアプリと同じ条件: standalone）
    {
      const sctx = await browser.newContext({ ...devices['iPhone 15'], locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
      await sctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }));
      await mockApis(sctx);
      const sp = await sctx.newPage();
      sp.on('pageerror', (e) => errors.push(String(e)));
      sp.on('dialog', (d) => d.accept());
      const scdp = await sctx.newCDPSession(sp);
      await sp.goto(`${base}#/settings`);
      await sp.getByRole('button', { name: /ハワイのサンプルを追加/ }).click();
      await sp.locator('.trip-overview .frame-main').waitFor({ timeout: 8000 });
      const tid = sp.url().match(/#\/t\/([^/?]+)/)[1];
      await sp.goto(`${base}#/t/${tid}/schedule`);
      await sp.locator('.nav-back').first().waitFor();
      await sp.waitForTimeout(500);
      await edgeSwipe(scdp, sp, 10, 70, 10, 40);
      check('スワイプで戻る: 短く動かしただけでは戻らない', sp.url().endsWith(`/t/${tid}/schedule`), sp.url());
      await edgeSwipe(scdp, sp, 160, 260);
      check('スワイプで戻る: 画面の途中から始めた横スワイプでは戻らない', sp.url().endsWith(`/t/${tid}/schedule`), sp.url());
      const selDay = () => sp.evaluate(() => [...document.querySelectorAll('.day-strip button')].findIndex((b) => b.classList.contains('on')));
      await edgeSwipe(scdp, sp, 330, -250);
      check('横スワイプで日程移動: 左へスワイプで次の日', (await selDay()) === 1 && sp.url().includes('/schedule'), String(await selDay()));
      await edgeSwipe(scdp, sp, 330, -250);
      check('横スワイプで日程移動: 続けてもう一日先へ', (await selDay()) === 2);
      await edgeSwipe(scdp, sp, 100, 250);
      check('横スワイプで日程移動: 右へスワイプで前の日', (await selDay()) === 1);
      await edgeSwipe(scdp, sp, 100, 250);
      check('横スワイプで日程移動: 1日目より前へは行かない', (await selDay()) === 0 && !(await sp.evaluate(() => document.querySelector('.itin-day')?.style.transform)));
      // 長押しで並べ替え（文字選択・コピーのメニューを出さない）
      const titles = () => sp.evaluate(() => [...document.querySelectorAll('.plan-card .it-title')].map((e) => e.textContent));
      const t0 = await titles();
      const firstTimes = () => sp.evaluate(() => [...document.querySelectorAll('.plan-card .it-time b')].map((e) => e.textContent.trim()));
      const tm0 = await firstTimes();
      const box = await sp.locator('.plan-card').first().boundingBox();
      const box2 = await sp.locator('.plan-card').nth(1).boundingBox();
      const px = box.x + box.width * 0.6, py = box.y + box.height / 2;
      await scdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py }] });
      await sp.waitForTimeout(450);
      const ty = box2.y + box2.height * 0.9;
      for (let k = 1; k <= 12; k++) { await scdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: px, y: py + ((ty - py) * k) / 12 }] }); await sp.waitForTimeout(30); }
      const selWhile = await sp.evaluate(() => String(window.getSelection() || ''));
      const lifted = await sp.locator('.it-row.dragging').count();
      await scdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sp.waitForTimeout(900);
      const t1 = await titles();
      check('予定: 行を長押しして動かすと並べ替わる', lifted === 1 && t1[0] === t0[1] && t1[1] === t0[0], `${t0.slice(0, 2)} → ${t1.slice(0, 2)}`);
      const tm1 = await firstTimes();
      check('予定: 並べ替えると時刻も入れ替わる（1番目は元の開始時刻のまま）', tm1[0] === tm0[0] && tm1.length === tm0.length, `${tm0.slice(0, 2)} → ${tm1.slice(0, 2)}`);
      check('予定: 並べ替え後に「元に戻す」が出る', (await sp.locator('.toast', { hasText: '時刻も入れ替えました' }).count()) === 1);
      await sp.locator('.toast button', { hasText: '元に戻す' }).click();
      await sp.waitForTimeout(700);
      check('予定: 元に戻すと順番と時刻が戻る', JSON.stringify(await titles()) === JSON.stringify(t0) && JSON.stringify(await firstTimes()) === JSON.stringify(tm0));
      // 下端のつまみを下へ動かすと長さが伸びる
      {
        const g = await sp.locator('.plan-card .it-stretch').first().boundingBox();
        const gx = g.x + g.width / 2, gy = g.y + g.height / 2;
        const before = (await readDb(sp, 'plans')).find((p) => p.title === t0[0]);
        await scdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gx, y: gy }] });
        for (let k = 1; k <= 10; k++) { await scdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: gx, y: gy + 4.4 * k }] }); await sp.waitForTimeout(25); }
        const bubble = await sp.locator('.stretch-bubble').count();
        await scdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sp.waitForTimeout(700);
        const after = (await readDb(sp, 'plans')).find((p) => p.id === before.id);
        const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
        check('予定: つまみを下へ動かすと終わりの時刻が延びる', bubble === 1 && mins(after.endTime) - mins(before.endTime) === 45 && after.startTime === before.startTime, `${before.endTime} → ${after.endTime}`);
        check('予定: 伸ばしても日付は変わらず、スワイプで日が動かない', (await selDay()) === 0);
        await sp.locator('.toast button', { hasText: '元に戻す' }).click();
        await sp.waitForTimeout(600);
        check('予定: 伸ばした長さも元に戻せる', (await readDb(sp, 'plans')).find((p) => p.id === before.id).endTime === before.endTime);
      }
      // ワンタップ経路
      {
        const go = sp.locator('.plan-card .it-go').first();
        const href = (await go.count()) ? await go.getAttribute('href') : '';
        const gb = await go.boundingBox();
        await edgeSwipeAt(scdp, sp, gb.x + gb.width / 2, gb.y + gb.height / 2, -250);
        const movedFromGo = await selDay();
        await edgeSwipeAt(scdp, sp, gb.x + gb.width / 2, 300, 250);
        check('予定: 「経路」ボタンの上から横スワイプしても日付が変わる', movedFromGo === 1 && (await selDay()) === 0 && sp.url().includes('/schedule'), String(movedFromGo));
        check('予定: 住所のある予定に「経路」ボタンがあり、地図の経路を開く', /google\.com\/maps\/dir|maps\.apple\.com/.test(href) && (await go.getAttribute('target')) === '_blank', href.slice(0, 80));
      }
      check('予定: 長押ししても文字が選択されない・詳細が開かない', selWhile === '' && (await sp.locator('.sheet').count()) === 0 && !(await sp.evaluate(() => document.documentElement.classList.contains('dnd-active'))), selWhile);
      const cs = await sp.evaluate(() => { const c = getComputedStyle(document.querySelector('.it-title')); return c.userSelect || c.webkitUserSelect; });
      check('予定: 行の文字は選択できない設定', cs === 'none', cs);
      await sp.locator('.plan-card .it-main').first().tap();
      await sp.waitForTimeout(600);
      check('予定: 短くタップすると詳細が開く', (await sp.locator('.sheet').count()) === 1);
      await sp.locator('.sheet-head button', { hasText: 'キャンセル' }).click();
      await sp.locator('.sheet').waitFor({ state: 'detached', timeout: 5000 });
      await sp.waitForTimeout(300);
      await edgeSwipe(scdp, sp, 8, 260);
      check('スワイプで戻る: 左端から右へスワイプで「概要」に戻る', sp.url().endsWith(`#/t/${tid}`), sp.url());
      check('スワイプで戻る: 戻った後に画面のずれ・固定が残らない', await sp.evaluate(() => !document.querySelector('.app.swiping, .swipe-shade') && getComputedStyle(document.querySelector('.app')).transform === 'none'));
      await edgeSwipe(scdp, sp, 8, 300);
      check('スワイプで戻る: 概要からホームへ戻る', /#\/?$/.test(sp.url()) && (await sp.locator('.page-title h1').isVisible()), sp.url());
      await edgeSwipe(scdp, sp, 8, 300);
      check('スワイプで戻る: ホームでは何も起きない', /#\/?$/.test(sp.url()) && !(await sp.locator('.app.swiping').count()));

      // 旅程の予約状態の色（要予約＝オレンジ、予約済み＝緑）
      await sp.goto(`${base}#/t/${tid}/schedule`);
      await sp.locator('.day-strip button').nth(1).click();
      await sp.waitForTimeout(500);
      const needBg = await sp.evaluate(() => { const n = document.querySelector('.it-row.bk-need .it-node'); return n ? getComputedStyle(n).backgroundColor : ''; });
      check('旅程: 事前予約が必要な予定はオレンジ', needBg === 'rgb(232, 113, 10)', needBg);
      await sp.locator('.day-strip button').nth(0).click();
      await sp.waitForTimeout(500);
      const doneBg = await sp.evaluate(() => { const n = document.querySelector('.it-row.bk-done .it-node'); return n ? getComputedStyle(n).backgroundColor : ''; });
      check('旅程: 予約済みの予定は緑', doneBg === 'rgb(31, 157, 85)', doneBg);

      // 概要の「旅の道具」から行きたい場所へ
      await sp.goto(`${base}#/t/${tid}`);
      await sp.locator('.tool-strip .tool').first().waitFor();
      const toolTops = await sp.locator('.tool-strip .tool').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      check('概要: その他の機能を横一列で表示', toolTops.length >= 5 && new Set(toolTops).size === 1, JSON.stringify(toolTops));
      await sp.locator('.tool-strip .tool', { hasText: '行きたい場所' }).click();
      await sp.locator('.wish-add input').waitFor({ timeout: 5000 });
      check('行きたい場所: 概要から開ける', sp.url().endsWith(`/t/${tid}/spots`), sp.url());
      const before = await sp.locator('.wish-list .row').count();
      await sp.locator('.wish-types button', { hasText: 'グルメ' }).click();
      await sp.locator('.wish-add input').fill('テスト食堂');
      await sp.locator('.wish-add button[type=submit]').click();
      await sp.locator('.wish-main', { hasText: 'テスト食堂' }).waitFor({ timeout: 5000 });
      const wish = await sp.evaluate(() => new Promise((res) => { const r = indexedDB.open('tabiori'); r.onsuccess = () => { const q = r.result.transaction('plans').objectStore('plans').getAll(); q.onsuccess = () => res(q.result.find((p) => p.title === 'テスト食堂' && !p.deleted)); }; }));
      check('行きたい場所: 追加すると日付未定のグルメとして保存', !!wish && wish.date === '' && wish.type === 'restaurant' && (await sp.locator('.wish-list .row').count()) === before + 1, JSON.stringify(wish && { date: wish.date, type: wish.type }));
      await sp.locator('.row.wish', { hasText: 'テスト食堂' }).locator('.wish-check').click();
      await sp.waitForTimeout(400);
      check('行きたい場所: 丸をタップで「行った」になる', await sp.locator('.row.wish.done', { hasText: 'テスト食堂' }).count() === 1);
      await sp.goto(`${base}#/t/${tid}/schedule`);
      await sp.waitForTimeout(500);
      check('旅程: 日付未定の行きたい場所は警告ではなくリンクで表示', (await sp.locator('.wish-link').count()) === 1 && (await sp.locator('.banner.warn').count()) === 0);
      // 枠の位置: 全ページで「要約・切り替え・一覧」の枠が同じ位置・同じ高さ
      {
        const rects = {};
        for (const pg of ['', 'schedule', 'bookings', 'budget', 'packing']) {
          await sp.goto(`${base}#/t/${tid}${pg ? '/' + pg : ''}`);
          await sp.locator('.screen.framed .frame-main').waitFor({ timeout: 5000 });
          await sp.waitForTimeout(400);
          rects[pg || 'overview'] = await sp.evaluate(() => ['.frame-top', '.frame-ctl', '.frame-main'].map((q) => { const el = document.querySelector('.screen.framed ' + q); if (!el) return [null, 0]; const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; }).concat([[document.documentElement.scrollHeight - innerHeight, 0]]));
        }
        const ref = JSON.stringify(rects.schedule);
        const same = ['bookings', 'budget', 'packing'].every((k) => JSON.stringify(rects[k]) === ref) && rects.overview[0][0] === null && rects.overview[1][0] === rects.schedule[0][0] && rects.overview[1][1] === rects.schedule[1][1];
        check('枠: 予定・予約・お金・持ち物は枠が同じ位置と高さ、概要は上の札の行をなくして日付が一番上（ページ全体はスクロールしない）', same && Object.values(rects).every((r) => r[3][0] <= 0), JSON.stringify(rects));
        await sp.goto(`${base}#/t/${tid}`);
        await sp.locator('.trip-overview .frame-main .tl-pop').first().waitFor();
        await sp.waitForTimeout(300);
        const boxOf = () => sp.evaluate(() => { const r = document.querySelector('.trip-overview .frame-main').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), document.querySelectorAll('.frame-main .tl-pop').length]; });
        const b1 = await boxOf();
        await sp.locator('.ov-day').last().click();
        await sp.waitForTimeout(600);
        const b2 = await boxOf();
        check('枠: 予定が少ない日でも予定の枠の位置と大きさは変わらない', b1[0] === b2[0] && b1[1] === b2[1] && b1[2] !== b2[2], `${JSON.stringify(b1)} / ${JSON.stringify(b2)}`);
        const tabs = await sp.locator('.tabbar nav > a:not(.rail-only), .tabbar nav > button.mobile-only').allInnerTexts();
        check('タブ: 予約・お金・その他のタブを外し「概要・予定」の2つ', tabs.map((t) => t.trim()).join(',') === '概要,予定', tabs.join(','));
        check('概要: 「すべて」は道具の列に出さない', (await sp.locator('.tool-strip .tool', { hasText: 'すべて' }).count()) === 0);
        await sp.locator('.nav button[aria-label="メニュー"]').click();
        check('その他の機能: 概要の右上「…」から一覧を開ける', await sp.locator('.sheet').waitFor({ timeout: 3000 }).then(() => true).catch(() => false));
        await sp.keyboard.press('Escape');
        await sp.goto(`${base}#/t/${tid}`);
        await sp.locator('.trip-overview .tool-strip').waitFor();
        const tools = (await sp.locator('.trip-overview .tool-strip .tool .tool-l').allInnerTexts()).map((t) => t.trim());
        const sched = await sp.evaluate(() => { const m = document.querySelector('.trip-overview .frame-main').getBoundingClientRect(); const b = document.querySelector('.trip-overview .ov-sched').getBoundingClientRect(); return [Math.round(m.width), Math.round(b.width)]; });
        check('概要: 右の列（最初の予定・残りの金額など）をなくし、予定の枠が横いっぱい', (await sp.locator('.ov-side, .side-tile').count()) === 0 && sched[0] === sched[1], JSON.stringify(sched));
        check('概要: 「予約」「お金」は下の道具の列（行きたい場所などと同じ並び）', tools[0] === '予約' && tools[1] === 'お金' && tools.includes('行きたい場所'), tools.join(','));
        await sp.locator('.sheet').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
        await sp.locator('.nav button[aria-label="メニュー"]').click();
        await sp.locator('.sheet').waitFor();
        const sheetText = await sp.locator('.sheet').innerText();
        await sp.keyboard.press('Escape');
        await sp.locator('.sheet').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
        check('概要: 「旅の記録」「書類」「資料を読み込む」「アシスタント」「パートナー共有」「通知」は道具の列・メニューに出さない（すぐ見る書類の札もなし）', !tools.some((t) => /旅の記録|書類|資料を読み込む|アシスタント|パートナー共有|通知/.test(t)) && !/旅の記録|書類|資料を読み込む|アシスタント|パートナー共有|通知/.test(sheetText) && (await sp.locator('.pinned-docs').count()) === 0, tools.join(','));
        await sp.locator('.tool-strip .tool', { hasText: '予約' }).click();
        await sp.waitForURL(/\/bookings$/);
        check('概要: 道具の「予約」から予約ページへ（下のタブは概要のまま）', (await sp.locator('.tabbar nav a.on').first().innerText()).includes('概要'));
        await sp.goBack();
        await sp.locator('.tool-strip .tool', { hasText: 'お金' }).click();
        await sp.waitForURL(/\/budget$/);
        check('概要: 道具の「お金」からお金ページへ', sp.url().endsWith('/budget'));
        // どのページからも右上の「…」でほかの機能へ直接移れる
        const menuOk = [];
        for (const k of ['schedule', 'map', 'bookings', 'budget', 'packing', 'docs', 'journal', 'spots', 'notify', 'share', 'ai']) {
          await sp.goto(`${base}#/t/${tid}/${k}`);
          const btn = sp.locator('.nav button[aria-label^="メニュー"]');
          const ok = await btn.first().waitFor({ timeout: 4000 }).then(() => true).catch(() => false);
          if (ok) await btn.first().click();
          const opened = ok && (await sp.locator('.sheet').waitFor({ timeout: 3000 }).then(() => true).catch(() => false));
          menuOk.push(`${k}:${(await btn.count())}${opened ? 'o' : 'x'}`);
          await sp.keyboard.press('Escape');
          await sp.locator('.sheet').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
        }
        check('メニュー: 旅行内のすべてのページの右上に「…」が1つあり、押すと一覧が開く', menuOk.every((m) => m.endsWith(':1o')), menuOk.join(' '));
        await sp.goto(`${base}#/t/${tid}/schedule`);
        await sp.locator('.nav button[aria-label^="メニュー"]').click();
        await sp.locator('.sheet').getByText('持ち物', { exact: false }).first().click();
        await sp.waitForURL(/\/packing$/, { timeout: 4000 }).catch(() => {});
        check('メニュー: 予定ページから直接「持ち物」へ移れる', sp.url().endsWith('/packing'), sp.url());
        // ヘッダーの歯車 → 旅行の設定（パートナー共有・通知をまとめて管理）
        const gearOk = [];
        for (const k of ['', 'schedule', 'map', 'bookings', 'budget', 'packing', 'spots']) {
          await sp.goto(`${base}#/t/${tid}${k ? '/' + k : ''}`);
          const g = sp.locator('.nav button[aria-label^="旅行の設定"]');
          const ok = await g.first().waitFor({ timeout: 4000 }).then(() => true).catch(() => false);
          gearOk.push(`${k || 'overview'}:${await g.count()}${ok ? 'o' : 'x'}`);
        }
        check('設定: 旅行内の各ページのヘッダーに歯車が1つ', gearOk.every((m) => m.endsWith(':1o')), gearOk.join(' '));
        await sp.goto(`${base}#/t/${tid}/schedule`);
        await sp.locator('.nav button[aria-label^="旅行の設定"]').click();
        await sp.waitForURL(/\/share$/, { timeout: 4000 }).catch(() => {});
        const setTitle = await sp.locator('.trip-settings .nav-title').first().innerText().catch(() => '');
        const shareShown = await sp.locator('.trip-settings').getByText('旅のメンバー').first().waitFor({ timeout: 3000 }).then(() => true).catch(() => false);
        check('設定: 歯車で「旅行の設定」が開き、パートナー共有が表示される', /旅行の設定/.test(setTitle) && shareShown, setTitle);
        await sp.locator('.trip-settings-seg').getByText('通知').click();
        await sp.waitForURL(/\/notify$/, { timeout: 4000 }).catch(() => {});
        const notifyShown = await sp.locator('.trip-settings').getByText('カレンダーに追加').first().waitFor({ timeout: 3000 }).then(() => true).catch(() => false);
        check('設定: 同じ画面で「通知」に切り替えられる（下のタブは概要のまま）', notifyShown && (await sp.locator('.tabbar nav a.on').first().innerText()).includes('概要'));
        const o = rects.overview;
        check('枠: 概要は予定の枠がいちばん大きい（上の札の行の分だけ広い）', o[2][1] > 300 && o[2][0] < rects.schedule[2][0], `${o[2][1]}px`);
        await sp.goto(`${base}#/t/${tid}`);
        await sp.locator('.trip-overview .frame-main').waitFor();
        check('概要: 現地時間・天気・持ち物・やることの札を出さない', (await sp.locator('.trip-overview .info-line, .trip-overview .frame-top').count()) === 0);
      }
      await sctx.close();
    }

    // 8d. パートナー共有（クラウドなし）: リンクで送る → 相手が受け取る → 直して送り返す → まとまる
    {
      const mk = async () => {
        const c = await browser.newContext({ ...devices['iPhone 15'], locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
        await c.addInitScript(() => { try { Object.defineProperty(Navigator.prototype, 'share', { get: () => undefined }); } catch {} });
        await mockApis(c);
        const pg = await c.newPage();
        pg.on('pageerror', (e) => errors.push(String(e)));
        pg.on('dialog', (d) => d.accept());
        return { c, pg };
      };
      const A = await mk();
      const B = await mk();
      await A.pg.goto(`${base}#/settings`);
      await A.pg.getByRole('button', { name: /ハワイのサンプルを追加/ }).click();
      await A.pg.locator('.trip-overview .frame-main').waitFor({ timeout: 8000 });
      const tid = A.pg.url().match(/#\/t\/([^/?]+)/)[1];
      await A.pg.goto(`${base}#/t/${tid}/share`);
      await A.pg.getByRole('button', { name: /リンクで送る/ }).click();
      await A.pg.waitForTimeout(800);
      const link = await A.pg.evaluate(() => navigator.clipboard.readText());
      check('パートナー共有: 共有リンクを作れる', /#\/receive\?d=[gr][A-Za-z0-9_-]+$/.test(link) && link.length < 60000, `${link.length}文字`);
      await B.pg.goto(link);
      await B.pg.locator('.receive-card').waitFor({ timeout: 8000 });
      check('パートナー共有: 相手の画面に旅行の内容が出る・アドレス欄からデータを消す', (await B.pg.locator('.receive-card h2').innerText()).includes('ハワイ') && !B.pg.url().includes('d='), B.pg.url());
      await B.pg.getByRole('button', { name: 'この旅行を受け取る' }).click();
      await B.pg.locator('.trip-overview .frame-main').waitFor({ timeout: 8000 });
      check('パートナー共有: 受け取ると相手の端末に同じ旅行が入る', B.pg.url().includes(`/t/${tid}`), B.pg.url());
      // 相手が予定名を直して送り返す
      await B.pg.evaluate(() => new Promise((res) => { const r = indexedDB.open('tabiori'); r.onsuccess = () => { const tx = r.result.transaction('plans', 'readwrite'); const st = tx.objectStore('plans'); const q = st.getAll(); q.onsuccess = () => { const p = q.result.find((x) => x.title === 'ワイキキビーチを散歩'); p.title = 'ワイキキビーチで夕日'; p.updatedAt = Date.now() + 1000; st.put(p); }; tx.oncomplete = () => res(); }; }));
      await B.pg.goto(`${base}#/t/${tid}/share`);
      await B.pg.getByRole('button', { name: /リンクで送る/ }).click();
      await B.pg.waitForTimeout(800);
      const back = await B.pg.evaluate(() => navigator.clipboard.readText());
      // 自分: 届いたリンクを「受け取る」に貼り付けて取り込む（ホーム画面アプリでの使い方）
      await A.pg.goto(`${base}#/receive`);
      await A.pg.locator('#rcv-paste').fill(back);
      await A.pg.getByRole('button', { name: '読み込む' }).click();
      await A.pg.locator('.receive-card').waitFor({ timeout: 8000 });
      await A.pg.getByRole('button', { name: '変更をまとめる' }).click();
      await A.pg.locator('.trip-overview .frame-main').waitFor({ timeout: 8000 });
      const titles = await A.pg.evaluate((id) => new Promise((res) => { const r = indexedDB.open('tabiori'); r.onsuccess = () => { const q = r.result.transaction('plans').objectStore('plans').getAll(); q.onsuccess = () => res(q.result.filter((p) => p.tripId === id && !p.deleted).map((p) => p.title)); }; }), tid);
      check('パートナー共有: 送り返された変更がまとまる（重複しない）', titles.includes('ワイキキビーチで夕日') && !titles.includes('ワイキキビーチを散歩') && titles.length === 17, `${titles.length}件`);
      await A.c.close();
      await B.c.close();
    }

    // 9. PC幅のレイアウト
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`${base}#/t/${tripId}`);
    await page.waitForTimeout(500);
    await shot('17-desktop');
  } catch (e) {
    check('E2E 実行', false, String(e).slice(0, 400));
    await shot('zz-failure').catch(() => {});
  }
  check('JavaScriptエラーなし', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
