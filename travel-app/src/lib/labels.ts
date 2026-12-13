import type { DocType, ExpenseCategory, PackingCategory, PlanType } from './types';

import type { IconName } from '../ui/Icon';

/** 種類ごとの表示。v12 は白黒: 印は黒、支出の内訳グラフはグレーの濃淡で区別する */
export const PLAN_LABEL: Record<PlanType, { label: string; emoji: string; icon: IconName; color: string }> = {
  flight: { label: '飛行機', emoji: '✈️', icon: 'plane', color: '#111111' },
  train: { label: '電車', emoji: '🚆', icon: 'train', color: '#111111' },
  bus: { label: 'バス', emoji: '🚌', icon: 'bus', color: '#111111' },
  car: { label: 'レンタカー', emoji: '🚗', icon: 'car', color: '#111111' },
  hotel: { label: 'ホテル', emoji: '🏨', icon: 'bed', color: '#111111' },
  restaurant: { label: 'レストラン', emoji: '🍽️', icon: 'utensils', color: '#111111' },
  sightseeing: { label: '観光', emoji: '📍', icon: 'landmark', color: '#111111' },
  shopping: { label: 'ショッピング', emoji: '🛍️', icon: 'shopping', color: '#111111' },
  free: { label: '自由時間', emoji: '☕️', icon: 'coffee', color: '#111111' },
  other: { label: 'その他', emoji: '📝', icon: 'note', color: '#111111' },
};

export const EXPENSE_LABEL: Record<ExpenseCategory, { label: string; emoji: string; icon: IconName; color: string }> = {
  flight: { label: '航空券', emoji: '✈️', icon: 'plane', color: '#262626' },
  hotel: { label: 'ホテル', emoji: '🏨', icon: 'bed', color: '#3d3d3d' },
  food: { label: '食事', emoji: '🍽️', icon: 'utensils', color: '#525252' },
  transport: { label: '交通費', emoji: '🚆', icon: 'train', color: '#666666' },
  activity: { label: '観光・アクティビティ', emoji: '🎡', icon: 'landmark', color: '#7a7a7a' },
  shopping: { label: 'ショッピング', emoji: '🛍️', icon: 'shopping', color: '#8e8e8e' },
  souvenir: { label: 'お土産', emoji: '🎁', icon: 'gift', color: '#a3a3a3' },
  telecom: { label: '通信費', emoji: '📶', icon: 'wifi', color: '#b8b8b8' },
  insurance: { label: '保険', emoji: '🛡️', icon: 'shield', color: '#cccccc' },
  other: { label: 'その他', emoji: '🧾', icon: 'receipt', color: '#dedede' },
};

export const PACKING_LABEL: Record<PackingCategory, { label: string; emoji: string; icon: IconName }> = {
  passport: { label: 'パスポート', emoji: '🛂', icon: 'passport' },
  ticket: { label: '航空券・チケット', emoji: '🎫', icon: 'ticket' },
  wallet: { label: '財布・お金', emoji: '👛', icon: 'wallet' },
  card: { label: 'クレジットカード', emoji: '💳', icon: 'card' },
  phone: { label: 'スマートフォン', emoji: '📱', icon: 'mobile' },
  charger: { label: '充電器・電子機器', emoji: '🔌', icon: 'plug' },
  clothes: { label: '衣類', emoji: '👕', icon: 'shirt' },
  toiletries: { label: '洗面用品', emoji: '🪥', icon: 'droplet' },
  medicine: { label: '薬', emoji: '💊', icon: 'pill' },
  valuables: { label: '貴重品', emoji: '💍', icon: 'gem' },
  other: { label: 'その他', emoji: '🧳', icon: 'suitcase' },
};

export const DOC_LABEL: Record<DocType, { label: string; emoji: string; icon: IconName }> = {
  passport: { label: 'パスポート', emoji: '🛂', icon: 'passport' },
  ticket: { label: '航空券', emoji: '🎫', icon: 'ticket' },
  hotel: { label: 'ホテル予約確認書', emoji: '🏨', icon: 'building' },
  insurance: { label: '海外旅行保険', emoji: '🛡️', icon: 'shield' },
  rentalcar: { label: 'レンタカー予約', emoji: '🚗', icon: 'car' },
  entry: { label: '入国関連書類', emoji: '🛃', icon: 'globe' },
  agency: { label: '旅行会社の資料', emoji: '🗂️', icon: 'folder' },
  other: { label: 'その他', emoji: '📄', icon: 'doc' },
};

/** 写真が無いときの旅のテーマ色（v12: 白い文字が読める深さの、白黒の濃淡。並び順＝保存済みの番号は変えない） */
export const GRADIENTS = [
  'linear-gradient(150deg,#4a4a4a 0%,#222222 62%,#141414 100%)',
  'linear-gradient(160deg,#5c5c5c 0%,#2b2b2b 60%,#161616 100%)',
  'linear-gradient(140deg,#3b3b3b 0%,#1d1d1d 60%,#0d0d0d 100%)',
  'linear-gradient(170deg,#6b6b6b 0%,#333333 60%,#1a1a1a 100%)',
  'linear-gradient(130deg,#555555 0%,#262626 60%,#121212 100%)',
  'linear-gradient(155deg,#474747 0%,#2e2e2e 60%,#1f1f1f 100%)',
  'linear-gradient(145deg,#626262 0%,#303030 60%,#151515 100%)',
  'linear-gradient(165deg,#404040 0%,#242424 60%,#0f0f0f 100%)',
];

export const TRAVELER_COLORS = ['#5652D6', '#EE6A4D', '#18966E', '#C24F9A', '#2F86C9', '#D9A21F', '#8E7BD8', '#7D7F99'];

/** 主要通貨（為替APIが対応するISO 4217コード） */
export const CURRENCIES: { code: string; name: string; symbol: string; digits: number }[] = [
  { code: 'JPY', name: '日本円', symbol: '¥', digits: 0 },
  { code: 'USD', name: '米ドル', symbol: '$', digits: 2 },
  { code: 'EUR', name: 'ユーロ', symbol: '€', digits: 2 },
  { code: 'GBP', name: '英ポンド', symbol: '£', digits: 2 },
  { code: 'KRW', name: '韓国ウォン', symbol: '₩', digits: 0 },
  { code: 'TWD', name: '台湾ドル', symbol: 'NT$', digits: 0 },
  { code: 'CNY', name: '人民元', symbol: '元', digits: 2 },
  { code: 'HKD', name: '香港ドル', symbol: 'HK$', digits: 2 },
  { code: 'THB', name: 'タイバーツ', symbol: '฿', digits: 2 },
  { code: 'SGD', name: 'シンガポールドル', symbol: 'S$', digits: 2 },
  { code: 'VND', name: 'ベトナムドン', symbol: '₫', digits: 0 },
  { code: 'PHP', name: 'フィリピンペソ', symbol: '₱', digits: 2 },
  { code: 'MYR', name: 'マレーシアリンギット', symbol: 'RM', digits: 2 },
  { code: 'IDR', name: 'インドネシアルピア', symbol: 'Rp', digits: 0 },
  { code: 'INR', name: 'インドルピー', symbol: '₹', digits: 2 },
  { code: 'AUD', name: '豪ドル', symbol: 'A$', digits: 2 },
  { code: 'NZD', name: 'NZドル', symbol: 'NZ$', digits: 2 },
  { code: 'CAD', name: 'カナダドル', symbol: 'C$', digits: 2 },
  { code: 'CHF', name: 'スイスフラン', symbol: 'CHF', digits: 2 },
  { code: 'SEK', name: 'スウェーデンクローナ', symbol: 'kr', digits: 2 },
  { code: 'NOK', name: 'ノルウェークローネ', symbol: 'kr', digits: 2 },
  { code: 'DKK', name: 'デンマーククローネ', symbol: 'kr', digits: 2 },
  { code: 'CZK', name: 'チェココルナ', symbol: 'Kč', digits: 2 },
  { code: 'TRY', name: 'トルコリラ', symbol: '₺', digits: 2 },
  { code: 'AED', name: 'UAEディルハム', symbol: 'AED', digits: 2 },
  { code: 'MXN', name: 'メキシコペソ', symbol: 'MX$', digits: 2 },
  { code: 'BRL', name: 'ブラジルレアル', symbol: 'R$', digits: 2 },
  { code: 'EGP', name: 'エジプトポンド', symbol: 'E£', digits: 2 },
  { code: 'ZAR', name: '南アフリカランド', symbol: 'R', digits: 2 },
];

export function currencyInfo(code: string) {
  return CURRENCIES.find((c) => c.code === code) ?? { code, name: code, symbol: code + ' ', digits: 2 };
}

export function fmtMoney(amount: number, currency = 'JPY'): string {
  if (!Number.isFinite(amount)) return '-';
  const info = currencyInfo(currency);
  const v = amount.toLocaleString('ja-JP', { minimumFractionDigits: 0, maximumFractionDigits: info.digits });
  return info.code === 'JPY' ? `¥${v}` : `${info.symbol}${v}`;
}

/** 国コード → 通貨コード（主要国） */
const COUNTRY_CURRENCY: Record<string, string> = {
  JP: 'JPY', US: 'USD', GU: 'USD', PR: 'USD', KR: 'KRW', TW: 'TWD', CN: 'CNY', HK: 'HKD', MO: 'HKD', TH: 'THB', SG: 'SGD', VN: 'VND', PH: 'PHP', MY: 'MYR', ID: 'IDR', IN: 'INR',
  AU: 'AUD', NZ: 'NZD', CA: 'CAD', GB: 'GBP', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', CZ: 'CZK', TR: 'TRY', AE: 'AED', MX: 'MXN', BR: 'BRL', EG: 'EGP', ZA: 'ZAR',
  FR: 'EUR', DE: 'EUR', IT: 'EUR', ES: 'EUR', PT: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR', IE: 'EUR', FI: 'EUR', GR: 'EUR', LU: 'EUR', MT: 'EUR', CY: 'EUR', SK: 'EUR', SI: 'EUR', EE: 'EUR', LV: 'EUR', LT: 'EUR', HR: 'EUR', MC: 'EUR',
  FM: 'USD', MP: 'USD', PW: 'USD', EC: 'USD',
};
export function currencyForCountry(cc: string): string {
  return COUNTRY_CURRENCY[cc.toUpperCase()] ?? 'USD';
}
