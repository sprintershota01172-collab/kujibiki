/** タビ データモデル。すべての旅行データは tripId を持ち、旅行単位で共有・同期される。 */

export type ID = string;

/** 同期対象レコードの共通メタ情報 */
export interface Meta {
  id: ID;
  tripId: ID;
  createdAt: number;
  updatedAt: number;
  /** 最後に更新した人の表示名 */
  updatedBy: string;
  /** 論理削除（同期で削除を伝えるため）。0 = 有効, 1 = 削除済み */
  deleted: 0 | 1;
  /** 同期用: 未送信の変更がある */
  _dirty?: 0 | 1;
  /** 同期用: 最後に確認したサーバー側のバージョン */
  _ver?: number;
  /** 同期用: _ver 時点のサーバー側データ（3-wayマージの基準） */
  _base?: Record<string, unknown> | null;
}

/**
 * 資料（PDF・画像）から自動登録したレコードの出どころ。
 * どの書類（TravelDoc）の何ページから取り出したか、確認が必要な項目はどれかを記録する。
 */
export interface Provenance {
  /** 元資料（TravelDoc.id）。書類画面から原本を開ける */
  docId: ID;
  /** 元資料のページ（1始まり、不明なら null） */
  page: number | null;
  /** 取り込み1回ごとのID */
  importId: string;
  /** 読み取りの確からしさ */
  confidence: 'high' | 'medium' | 'low';
  /** 推測・読み取りに自信がない項目（フィールド名）。ユーザーが確認するまで「要確認」と表示 */
  unverified: string[];
}

export interface Traveler {
  id: ID;
  name: string;
  color: string;
}

export type Cover = { kind: 'gradient'; value: number } | { kind: 'photo'; attachmentId: ID };

export type MoveMode = 'walk' | 'transit' | 'car';

export interface Trip extends Meta {
  name: string;
  destination: string;
  countryCode: string; // ISO 3166-1 alpha-2（不明なら ''）
  lat: number | null;
  lng: number | null;
  timezone: string; // IANA
  startDate: string; // YYYY-MM-DD
  endDate: string;
  homeCurrency: string; // 例: JPY
  localCurrency: string; // 例: USD
  budget: number; // homeCurrency 建て
  categoryBudgets: Partial<Record<ExpenseCategory, number>>;
  travelers: Traveler[];
  cover: Cover;
  moveMode: MoveMode;
  notes: string;
  /** 旅行後の記録 */
  rating: number; // 0 = 未評価, 1-5
  review: string;
  /** クラウド共有されているか（ローカル専用フィールド） */
  _shared?: 0 | 1;
  /** 共有時の自分の権限（ローカル専用フィールド） */
  _role?: Role;
  /** 最後に取り込んだサーバー rev（ローカル専用フィールド） */
  _lastRev?: number;
  /** アプリが入れたサンプル旅行（ローカル専用フィールド。設定・ホームからまとめて削除できる） */
  _sample?: 0 | 1;
}

export type Role = 'owner' | 'editor' | 'viewer';

export const PLAN_TYPES = [
  'flight',
  'train',
  'bus',
  'car',
  'hotel',
  'restaurant',
  'sightseeing',
  'shopping',
  'free',
  'other',
] as const;
export type PlanType = (typeof PLAN_TYPES)[number];

export interface Plan extends Meta {
  date: string; // YYYY-MM-DD（旅行先タイムゾーン）
  type: PlanType;
  title: string;
  startTime: string; // HH:mm または ''
  endTime: string; // HH:mm または ''
  durationMin: number | null;
  address: string;
  lat: number | null;
  lng: number | null;
  mapUrl: string;
  bookingRef: string;
  cost: number | null;
  currency: string;
  photoIds: ID[];
  memo: string;
  url: string;
  caution: string;
  order: number;
  visited: boolean;
  favorite: boolean;
  needsBooking: boolean;
  booked: boolean;
  /** 予算に計上した支出のID */
  expenseId: ID | null;
  /** 予約人数（資料から取り込んだ場合） */
  partySize?: number | null;
  /** 営業時間（資料に記載があれば） */
  hours?: string;
  src?: Provenance;
}

export interface Flight extends Meta {
  airline: string;
  flightNo: string;
  fromCode: string;
  fromName: string;
  depDate: string;
  depTime: string;
  depTz: string;
  depTerminal: string;
  toCode: string;
  toName: string;
  arrDate: string;
  arrTime: string;
  arrTz: string;
  arrTerminal: string;
  seat: string;
  bookingRef: string;
  baggage: string;
  price: number | null;
  currency: string;
  attachmentIds: ID[];
  memo: string;
  expenseId: ID | null;
  /** 座席クラス（エコノミーなど） */
  cabin?: string;
  /** チェックイン（搭乗手続き）情報 */
  checkin?: string;
  src?: Provenance;
}

export interface Hotel extends Meta {
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  checkInDate: string;
  checkInTime: string;
  checkOutDate: string;
  checkOutTime: string;
  bookingRef: string;
  roomType: string;
  price: number | null;
  currency: string;
  phone: string;
  url: string;
  attachmentIds: ID[];
  memo: string;
  expenseId: ID | null;
  guests?: number | null;
  /** 支払い状況 */
  payment?: '' | 'paid' | 'unpaid' | 'partial' | 'onsite';
  /** 特別リクエスト */
  requests?: string;
  src?: Provenance;
}

export const EXPENSE_CATEGORIES = [
  'flight',
  'hotel',
  'food',
  'transport',
  'activity',
  'shopping',
  'souvenir',
  'telecom',
  'insurance',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type RateSource = 'same' | 'api' | 'manual';

export interface Expense extends Meta {
  title: string;
  category: ExpenseCategory;
  amount: number;
  currency: string;
  /** 1 currency = rate homeCurrency */
  rate: number;
  rateSource: RateSource;
  rateFetchedAt: number | null;
  amountHome: number;
  date: string;
  status: 'planned' | 'confirmed';
  paid: boolean;
  paidBy: ID | null; // Traveler.id
  splitWith: ID[]; // 空 = 全員で割り勘
  receiptIds: ID[];
  memo: string;
  source: { kind: 'plan' | 'flight' | 'hotel'; id: ID } | null;
  src?: Provenance;
}

export const PACKING_CATEGORIES = [
  'passport',
  'ticket',
  'wallet',
  'card',
  'phone',
  'charger',
  'clothes',
  'toiletries',
  'medicine',
  'valuables',
  'other',
] as const;
export type PackingCategory = (typeof PACKING_CATEGORIES)[number];

export interface PackingItem extends Meta {
  name: string;
  category: PackingCategory;
  checked: boolean;
  assignee: ID | null; // Traveler.id, null = 共用
  qty: number;
  order: number;
  /** どのリストか（未設定 = 持ち物）。お土産リストは 'souvenir' */
  list?: 'packing' | 'souvenir';
  /** お土産: 渡す相手 */
  forWhom?: string;
  /** お土産: 予算・価格（旅行先通貨） */
  price?: number | null;
}

export interface Task extends Meta {
  title: string;
  due: string; // YYYY-MM-DD or ''
  done: boolean;
  src?: Provenance;
}

export const DOC_TYPES = [
  'passport',
  'ticket',
  'hotel',
  'insurance',
  'rentalcar',
  'entry',
  'agency',
  'other',
] as const;
export type DocType = (typeof DOC_TYPES)[number];

export interface TravelDoc extends Meta {
  type: DocType;
  title: string;
  attachmentIds: ID[];
  memo: string;
  pinned: boolean;
  /** 「資料を読み込む」で取り込んだ書類の記録（同じファイルの二重登録防止・抽出データとの紐づけ） */
  imported?: ImportRecord;
}

export interface ImportRecord {
  importId: string;
  /** 元ファイルの SHA-256（16進） */
  hash: string;
  fileName: string;
  pages: number | null;
  importedAt: number;
  /** 読み取り方法: AI（Claude）または端末内の簡易読み取り */
  method: 'ai' | 'text';
  summary: string;
  /** この資料から登録したレコード */
  records: { table: SyncTable; id: ID }[];
}

export interface JournalEntry extends Meta {
  date: string;
  title: string;
  text: string;
  photoIds: ID[];
  placeName: string;
  favorite: boolean;
}

/** 添付ファイルのメタ情報（同期対象）。実体の Blob は blobs テーブル（端末内）とクラウドストレージに保存 */
export interface Attachment extends Meta {
  name: string;
  mime: string;
  size: number;
  /** クラウドへアップロード済みか（ローカル専用フィールド） */
  _uploaded?: 0 | 1;
}

export interface BlobRow {
  id: ID; // Attachment.id
  blob: Blob;
}

/** 端末内だけに保存される暗号化データ（パスポート情報など）。同期しない */
export interface VaultEntry {
  id: ID;
  tripId: ID | null;
  kind: 'passport' | 'insurance' | 'card' | 'other';
  label: string; // 一覧表示用（暗号化しない、個人情報を含めない）
  iv: string; // base64
  ct: string; // base64 暗号文（JSON）
  fileIv: string | null;
  fileCt: Blob | null;
  fileMime: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ConflictLog {
  id: ID;
  tripId: ID;
  table: SyncTable;
  recordId: ID;
  field: string;
  /** マージで採用されなかった値 */
  discarded: unknown;
  kept: unknown;
  reason: 'both-edited' | 'remote-deleted' | 'local-deleted';
  at: number;
  resolved: boolean;
}

export const SYNC_TABLES = [
  'trips',
  'plans',
  'flights',
  'hotels',
  'expenses',
  'packing',
  'tasks',
  'docs',
  'journal',
  'attachments',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

export interface TableTypes {
  trips: Trip;
  plans: Plan;
  flights: Flight;
  hotels: Hotel;
  expenses: Expense;
  packing: PackingItem;
  tasks: Task;
  docs: TravelDoc;
  journal: JournalEntry;
  attachments: Attachment;
}

export interface KV {
  key: string;
  value: unknown;
}

export interface CacheRow {
  key: string;
  value: unknown;
  at: number;
}
