import { describe, expect, it } from 'vitest';
import { acceptPage, photoQueryName } from '../src/lib/photos';

const at = { lat: 25.04, lng: 121.56 };
const good = {
  title: '台北市',
  coordinates: [{ lat: 25.03, lon: 121.56 }],
  pageimage: 'Taipei_skyline.jpg',
  thumbnail: { source: 'https://upload.wikimedia.org/x.jpg', width: 1600, height: 1000 },
  original: { source: 'https://upload.wikimedia.org/x.jpg', width: 4000, height: 2500 },
};

describe('目的地写真の関連性チェック', () => {
  it('座標が近い横長の写真は採用', () => expect(acceptPage(good, at, 400)).toBe(true));
  it('曖昧さ回避ページは不採用', () => expect(acceptPage({ ...good, pageprops: { disambiguation: '' } }, at, 400)).toBe(false));
  it('地図・旗・ロゴ・SVGは不採用', () => {
    for (const f of ['Taipei_location_map.jpg', 'Flag_of_Taiwan.jpg', 'Logo.jpg', 'Taipei.svg', '台北市の地図.jpg']) expect(acceptPage({ ...good, pageimage: f }, at, 400)).toBe(false);
  });
  it('座標が無い・遠い記事は不採用（同名の別の場所）', () => {
    expect(acceptPage({ ...good, coordinates: undefined }, at, 400)).toBe(false);
    expect(acceptPage({ ...good, coordinates: [{ lat: 35.68, lon: 139.76 }] }, at, 400)).toBe(false);
  });
  it('小さい・縦長の画像は不採用', () => {
    expect(acceptPage({ ...good, original: { ...good.original, width: 500, height: 300 } }, at, 400)).toBe(false);
    expect(acceptPage({ ...good, original: { ...good.original, width: 2000, height: 3000 } }, at, 400)).toBe(false);
  });
  it('スポットは2.5km以内のみ', () => {
    expect(acceptPage(good, { lat: 25.03, lng: 121.57 }, 2.5)).toBe(true);
    expect(acceptPage(good, { lat: 25.1, lng: 121.56 }, 2.5)).toBe(false);
  });
  it('問い合わせ名は最初の区切りまで', () => {
    expect(photoQueryName('台北, 台湾')).toBe('台北');
    expect(photoQueryName('  Honolulu ,Hawaii')).toBe('Honolulu');
  });
});
