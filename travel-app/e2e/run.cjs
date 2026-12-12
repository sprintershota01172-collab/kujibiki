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
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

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

const today = new Date();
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
    await shot('01-home-empty');

    // 2. 旅行を作成（都市検索で時差・通貨を自動設定）
    await page.getByRole('button', { name: '旅行を作成' }).first().click();
    await page.locator('#tf-dest').fill('台北');
    await page.getByRole('option', { name: /台北/ }).first().click();
    const tz = await page.locator('#tf-tz').inputValue();
    check('都市検索でタイムゾーンを自動設定', tz === 'Asia/Taipei', tz);
    check('都市検索で現地通貨を自動設定', (await page.locator('#tf-local').inputValue()) === 'TWD');
    await page.locator('#tf-start').fill(addDays(-1));
    await page.locator('#tf-end').fill(addDays(2));
    await page.locator('#tf-budget').fill('150000');
    await page.getByPlaceholder('同行者の名前を追加').fill('ゆき');
    await page.getByRole('button', { name: '追加', exact: true }).click();
    await shot('02-trip-form');
    await page.getByRole('button', { name: 'この内容で旅行を作成' }).click();
    await page.waitForURL(/#\/t\//);
    const tripUrl = page.url();
    const tripId = tripUrl.split('#/t/')[1].split('/')[0];
    await page.getByText('今日の予定').first().waitFor({ timeout: 5000 }).catch(() => {});
    check('旅行作成 → ダッシュボード表示', await page.locator('.trip-head h1').filter({ hasText: '台北' }).isVisible());
    await shot('03-dashboard');

    // 3. 予定を追加（重複警告）
    await page.goto(`${base}#/t/${tripId}/schedule`);
    const addPlan = async (title, s, e, coords) => {
      await page.getByRole('button', { name: '予定を追加' }).last().click();
      await page.locator('#pf-title').fill(title);
      await page.locator('#pf-start').fill(s);
      await page.locator('#pf-end').fill(e);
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

    // 4. 支出（TWD → JPY 換算）
    await page.goto(`${base}#/t/${tripId}/budget`);
    await page.getByRole('button', { name: '支出を追加' }).last().click();
    await page.locator('#ef-amt').fill('500');
    await page.locator('#ef-title').fill('小籠包');
    // テスト用レート: 1 JPY = 0.21 TWD → 500 TWD ≈ 2,381円
    await page.getByText(/2,381/).first().waitFor({ timeout: 5000 }).catch(() => {});
    await shot('05-expense-form');
    await page.locator('.sheet-head').getByRole('button', { name: '保存' }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    const body = await page.locator('body').innerText();
    check('支出を外貨で登録し円換算', /2,381/.test(body) && /147,619/.test(body) && body.includes('小籠包'), (body.match(/[¥￥]\s?[\d,]+/g) || []).slice(0, 4).join(' '));
    await shot('06-budget');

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
      ['ai', 'AIアシスタントは未設定です', '11-ai'],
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
