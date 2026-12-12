import type { DocType, ExpenseCategory, PackingCategory, PlanType } from './types';

import type { IconName } from '../ui/Icon';

/** 種類ごとの表示。color は落ち着いたトーンで統一（背景は色の薄い面として使う） */
export const PLAN_LABEL: Record<PlanType, { label: string; emoji: string; icon: IconName; color: string }> = {
  flight: { label: '飛行機', emoji: '✈️', icon: 'plane', color: '#2E4670' },
  train: { label: '電車', emoji: '🚆', icon: 'train', color: '#3B6E86' },
  bus: { label: 'バス', emoji: '🚌', icon: 'bus', color: '#4F7A6C' },
  car: { label: 'レンタカー', emoji: '🚗', icon: 'car', color: '#4B5878' },
  hotel: { label: 'ホテル', emoji: '🏨', icon: 'bed', color: '#9A7A4C' },
  restaurant: { label: 'レストラン', emoji: '🍽️', icon: 'utensils', color: '#B9654A' },
  sightseeing: { label: '観光', emoji: '📍', icon: 'landmark', color: '#2B7F7A' },
  shopping: { label: 'ショッピング', emoji: '🛍️', icon: 'shopping', color: '#8A6A8E' },
  free: { label: '自由時間', emoji: '☕️', icon: 'coffee', color: '#7C8088' },
  other: { label: 'その他', emoji: '📝', icon: 'note', color: '#646B75' },
};

export const EXPENSE_LABEL: Record<ExpenseCategory, { label: string; emoji: string; icon: IconName; color: string }> = {
  flight: { label: '航空券', emoji: '✈️', icon: 'plane', color: '#2E4670' },
  hotel: { label: 'ホテル', emoji: '🏨', icon: 'bed', color: '#A4864F' },
  food: { label: '食事', emoji: '🍽️', icon: 'utensils', color: '#B9654A' },
  transport: { label: '交通費', emoji: '🚆', icon: 'train', color: '#3B6E86' },
  activity: { label: '観光・アクティビティ', emoji: '🎡', icon: 'landmark', color: '#2B7F7A' },
  shopping: { label: 'ショッピング', emoji: '🛍️', icon: 'shopping', color: '#8A6A8E' },
  souvenir: { label: 'お土産', emoji: '🎁', icon: 'gift', color: '#A6813A' },
  telecom: { label: '通信費', emoji: '📶', icon: 'wifi', color: '#56708F' },
  insurance: { label: '保険', emoji: '🛡️', icon: 'shield', color: '#4F7A5C' },
  other: { label: 'その他', emoji: '🧾', icon: 'receipt', color: '#7B8089' },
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

/** 表紙の色（同系色のごく浅い濃淡。派手なグラデーションにはしない） */
export const GRADIENTS = [
  // 写真が無いときの旅のテーマ色（深い色の単色に近いグラデーション。上に金の織り柄を重ねる）
  'linear-gradient(170deg,#0F2042 0%,#16294D 100%)',
  'linear-gradient(170deg,#3B1C24 0%,#4A2530 100%)',
  'linear-gradient(170deg,#11302C 0%,#173C37 100%)',
  'linear-gradient(170deg,#3D2A14 0%,#4B341A 100%)',
  'linear-gradient(170deg,#1D2233 0%,#262C40 100%)',
  'linear-gradient(170deg,#2A1F3A 0%,#342848 100%)',
  'linear-gradient(170deg,#3E1F17 0%,#4C281F 100%)',
  'linear-gradient(170deg,#0E2536 0%,#143044 100%)',
];

export const TRAVELER_COLORS = ['#2C5596', '#9C5B3B', '#5B7B6E', '#7A3B4A', '#8A6A8E', '#3E6E8E', '#A4864F', '#7C8088'];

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
