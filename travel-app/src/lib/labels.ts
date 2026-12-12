import type { DocType, ExpenseCategory, PackingCategory, PlanType } from './types';

import type { IconName } from '../ui/Icon';

/** 種類ごとの表示。color は落ち着いたトーンで統一（背景は色の薄い面として使う） */
export const PLAN_LABEL: Record<PlanType, { label: string; emoji: string; icon: IconName; color: string }> = {
  flight: { label: '飛行機', emoji: '✈️', icon: 'plane', color: '#5652D6' },
  train: { label: '電車', emoji: '🚆', icon: 'train', color: '#2F86C9' },
  bus: { label: 'バス', emoji: '🚌', icon: 'bus', color: '#1A9A8A' },
  car: { label: 'レンタカー', emoji: '🚗', icon: 'car', color: '#6A6FA8' },
  hotel: { label: 'ホテル', emoji: '🏨', icon: 'bed', color: '#EE6A4D' },
  restaurant: { label: 'レストラン', emoji: '🍽️', icon: 'utensils', color: '#E8853A' },
  sightseeing: { label: '観光', emoji: '📍', icon: 'landmark', color: '#18966E' },
  shopping: { label: 'ショッピング', emoji: '🛍️', icon: 'shopping', color: '#C24F9A' },
  free: { label: '自由時間', emoji: '☕️', icon: 'coffee', color: '#8E7BD8' },
  other: { label: 'その他', emoji: '📝', icon: 'note', color: '#7D7F99' },
};

export const EXPENSE_LABEL: Record<ExpenseCategory, { label: string; emoji: string; icon: IconName; color: string }> = {
  flight: { label: '航空券', emoji: '✈️', icon: 'plane', color: '#5652D6' },
  hotel: { label: 'ホテル', emoji: '🏨', icon: 'bed', color: '#EE6A4D' },
  food: { label: '食事', emoji: '🍽️', icon: 'utensils', color: '#E8853A' },
  transport: { label: '交通費', emoji: '🚆', icon: 'train', color: '#2F86C9' },
  activity: { label: '観光・アクティビティ', emoji: '🎡', icon: 'landmark', color: '#18966E' },
  shopping: { label: 'ショッピング', emoji: '🛍️', icon: 'shopping', color: '#C24F9A' },
  souvenir: { label: 'お土産', emoji: '🎁', icon: 'gift', color: '#D9A21F' },
  telecom: { label: '通信費', emoji: '📶', icon: 'wifi', color: '#3D9BD6' },
  insurance: { label: '保険', emoji: '🛡️', icon: 'shield', color: '#4FA36B' },
  other: { label: 'その他', emoji: '🧾', icon: 'receipt', color: '#7D7F99' },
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

/** 写真が無いときの旅のテーマ色（白い文字が読める深さの、夜空〜夕焼けのグラデーション） */
export const GRADIENTS = [
  'linear-gradient(150deg,#3A37A0 0%,#22214A 62%,#1A1938 100%)',
  'linear-gradient(150deg,#B84A5E 0%,#5B2A6E 60%,#2A1B4A 100%)',
  'linear-gradient(150deg,#14857A 0%,#14465E 60%,#122B45 100%)',
  'linear-gradient(150deg,#D0603F 0%,#8A3456 60%,#3B1E4C 100%)',
  'linear-gradient(150deg,#2F6FB8 0%,#26398A 60%,#1C1E55 100%)',
  'linear-gradient(150deg,#7A4CC8 0%,#45288A 60%,#231850 100%)',
  'linear-gradient(150deg,#C2477F 0%,#6A2C78 60%,#2B1A4D 100%)',
  'linear-gradient(150deg,#1F8FB0 0%,#1D5384 60%,#16285A 100%)',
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
