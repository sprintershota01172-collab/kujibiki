import type { DocType, ExpenseCategory, PackingCategory, PlanType } from './types';

export const PLAN_LABEL: Record<PlanType, { label: string; emoji: string; color: string }> = {
  flight: { label: '飛行機', emoji: '✈️', color: '#0A84FF' },
  train: { label: '電車', emoji: '🚆', color: '#30B0C7' },
  bus: { label: 'バス', emoji: '🚌', color: '#34C759' },
  car: { label: 'レンタカー', emoji: '🚗', color: '#5E5CE6' },
  hotel: { label: 'ホテル', emoji: '🏨', color: '#AF52DE' },
  restaurant: { label: 'レストラン', emoji: '🍽️', color: '#FF9500' },
  sightseeing: { label: '観光', emoji: '📍', color: '#FF2D55' },
  shopping: { label: 'ショッピング', emoji: '🛍️', color: '#FF6482' },
  free: { label: '自由時間', emoji: '☕️', color: '#8E8E93' },
  other: { label: 'その他', emoji: '📝', color: '#636366' },
};

export const EXPENSE_LABEL: Record<ExpenseCategory, { label: string; emoji: string; color: string }> = {
  flight: { label: '航空券', emoji: '✈️', color: '#0A84FF' },
  hotel: { label: 'ホテル', emoji: '🏨', color: '#AF52DE' },
  food: { label: '食事', emoji: '🍽️', color: '#FF9500' },
  transport: { label: '交通費', emoji: '🚆', color: '#30B0C7' },
  activity: { label: '観光・アクティビティ', emoji: '🎡', color: '#FF2D55' },
  shopping: { label: 'ショッピング', emoji: '🛍️', color: '#FF6482' },
  souvenir: { label: 'お土産', emoji: '🎁', color: '#FFCC00' },
  telecom: { label: '通信費', emoji: '📶', color: '#5AC8FA' },
  insurance: { label: '保険', emoji: '🛡️', color: '#34C759' },
  other: { label: 'その他', emoji: '🧾', color: '#8E8E93' },
};

export const PACKING_LABEL: Record<PackingCategory, { label: string; emoji: string }> = {
  passport: { label: 'パスポート', emoji: '🛂' },
  ticket: { label: '航空券・チケット', emoji: '🎫' },
  wallet: { label: '財布・お金', emoji: '👛' },
  card: { label: 'クレジットカード', emoji: '💳' },
  phone: { label: 'スマートフォン', emoji: '📱' },
  charger: { label: '充電器・電子機器', emoji: '🔌' },
  clothes: { label: '衣類', emoji: '👕' },
  toiletries: { label: '洗面用品', emoji: '🪥' },
  medicine: { label: '薬', emoji: '💊' },
  valuables: { label: '貴重品', emoji: '💍' },
  other: { label: 'その他', emoji: '🧳' },
};

export const DOC_LABEL: Record<DocType, { label: string; emoji: string }> = {
  passport: { label: 'パスポート', emoji: '🛂' },
  ticket: { label: '航空券', emoji: '🎫' },
  hotel: { label: 'ホテル予約確認書', emoji: '🏨' },
  insurance: { label: '海外旅行保険', emoji: '🛡️' },
  rentalcar: { label: 'レンタカー予約', emoji: '🚗' },
  entry: { label: '入国関連書類', emoji: '🛃' },
  agency: { label: '旅行会社の資料', emoji: '🗂️' },
  other: { label: 'その他', emoji: '📄' },
};

export const GRADIENTS = [
  'linear-gradient(135deg,#4facfe 0%,#00f2fe 100%)',
  'linear-gradient(135deg,#f093fb 0%,#f5576c 100%)',
  'linear-gradient(135deg,#43e97b 0%,#38f9d7 100%)',
  'linear-gradient(135deg,#fa709a 0%,#fee140 100%)',
  'linear-gradient(135deg,#30cfd0 0%,#330867 100%)',
  'linear-gradient(135deg,#a18cd1 0%,#fbc2eb 100%)',
  'linear-gradient(135deg,#ff9a56 0%,#ff6a88 100%)',
  'linear-gradient(135deg,#1e3c72 0%,#2a5298 100%)',
];

export const TRAVELER_COLORS = ['#0A84FF', '#FF9500', '#34C759', '#FF2D55', '#AF52DE', '#5AC8FA', '#FFCC00', '#8E8E93'];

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
