/**
 * 資料（PDF・画像）からの旅行情報の読み取り結果の形式。
 * AI（Claude）の構造化出力と、端末内の簡易読み取りの両方がこの形で結果を返す。
 * - 値が分からない項目は空文字 ''（推測で埋めない）
 * - 数値・日付も文字列で受け取り、normalize.ts で検証してから使う
 */
import { z } from 'zod';

export const ITEM_KINDS = ['flight', 'hotel', 'restaurant', 'sightseeing', 'activity', 'transport', 'payment', 'todo', 'insurance', 'other'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

const s = (d: string) => z.string().describe(d);

export const ExtractedItemSchema = z.object({
  kind: z.enum(ITEM_KINDS).describe('flight=航空便1区間 / hotel=宿泊1件 / restaurant=飲食店の予約・候補 / sightseeing=観光スポット / activity=現地ツアー・体験・チケット / transport=鉄道・バス・送迎など / payment=支払い・請求・入金 / todo=旅行前にやること・持ち物・注意事項 / insurance=旅行保険 / other'),
  page: z.number().int().describe('この情報が書かれているページ番号（1始まり）。不明なら 0'),
  confidence: z.enum(['high', 'medium', 'low']).describe('この項目全体の読み取りの確からしさ'),
  uncertainFields: z.array(z.string()).describe('推測した・読み取りに自信がない項目名（このオブジェクトのキー名）'),
  evidence: s('根拠となる原文の短い抜粋（40文字程度まで）'),
  title: s('名称。便名・ホテル名・店名・スポット名・支払い名・やること'),
  // フライト
  airline: s('航空会社'),
  flightNo: s('便名（例: JL 802。航空会社コード＋数字）'),
  fromCode: s('出発空港の IATA 3レター'),
  fromName: s('出発空港名'),
  toCode: s('到着空港の IATA 3レター'),
  toName: s('到着空港名'),
  depDate: s('出発日 YYYY-MM-DD'),
  depTime: s('出発時刻 HH:mm（24時間）'),
  arrDate: s('到着日 YYYY-MM-DD'),
  arrTime: s('到着時刻 HH:mm'),
  timeBasis: z.enum(['local', 'jst', 'unknown']).describe('時刻の基準。各空港の現地時刻なら local、すべて日本時間で書かれているなら jst、不明なら unknown'),
  depTerminal: s('出発ターミナル'),
  arrTerminal: s('到着ターミナル'),
  seat: s('座席番号'),
  cabin: s('座席クラス（エコノミー等）'),
  baggage: s('受託手荷物（例: 23kg×2個）'),
  checkin: s('搭乗手続き・オンラインチェックインの案内'),
  // ホテル
  checkInDate: s('チェックイン日 YYYY-MM-DD'),
  checkInTime: s('チェックイン時刻 HH:mm'),
  checkOutDate: s('チェックアウト日 YYYY-MM-DD'),
  checkOutTime: s('チェックアウト時刻 HH:mm'),
  guests: s('宿泊人数（数字）'),
  roomType: s('部屋タイプ'),
  paymentStatus: z.enum(['paid', 'unpaid', 'partial', 'onsite', 'unknown']).describe('支払い状況。paid=支払い済み / unpaid=未払い / partial=一部支払い / onsite=現地払い'),
  requests: s('特別リクエスト'),
  // 観光・レストラン・アクティビティ・交通
  address: s('住所'),
  phone: s('電話番号'),
  date: s('予約日・利用日 YYYY-MM-DD'),
  startTime: s('開始・予約時刻 HH:mm'),
  endTime: s('終了時刻 HH:mm'),
  durationMin: s('所要時間（分、数字）'),
  hours: s('営業時間'),
  partySize: s('人数（数字）'),
  bookingStatus: z.enum(['booked', 'needed', 'not_needed', 'unknown']).describe('booked=予約済み / needed=予約が必要（未予約） / not_needed=予約不要'),
  url: s('URL'),
  // 共通
  bookingRef: s('予約番号・確認番号（原文の英数字をそのまま。大文字小文字・ハイフンも変えない）'),
  amount: s('金額（数字のみ。カンマなし。例: 128000）'),
  currency: s('通貨（ISO 4217。円=JPY、NT$=TWD、US$=USD など。記号だけで判断できなければ空）'),
  paidAmount: s('支払い済み金額（数字）'),
  dueDate: s('支払い期限・やることの期限 YYYY-MM-DD'),
  notes: s('その他の重要な注意事項（キャンセル規定・集合場所など、簡潔に）'),
});
export type ExtractedItem = z.infer<typeof ExtractedItemSchema>;

export const ExtractionSchema = z.object({
  documentType: z.enum(['itinerary', 'flight', 'hotel', 'quote', 'restaurant', 'activity', 'insurance', 'receipt', 'other']).describe('資料の種類'),
  summary: s('資料の内容の1行要約（日本語・40文字程度）'),
  trip: z.object({
    destination: s('旅行先（都市・国）'),
    startDate: s('旅行開始日 YYYY-MM-DD'),
    endDate: s('旅行終了日 YYYY-MM-DD'),
    travelers: s('旅行者の人数（数字）'),
    budget: s('予算（数字）'),
    totalCost: s('旅行代金の合計（数字）'),
    paid: s('支払い済み金額（数字）'),
    balance: s('残金・未払い額（数字）'),
    balanceDue: s('残金の支払い期限 YYYY-MM-DD'),
    currency: s('金額の通貨（ISO 4217）'),
    notes: s('旅行全体の重要事項（簡潔に）'),
  }),
  items: z.array(ExtractedItemSchema),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

export const EXTRACT_SYSTEM = `あなたは旅行の予約確認書・旅程表・見積書・領収書などの資料から、旅行情報を正確に読み取る担当です。
厳守すること:
- 資料に書かれていることだけを取り出す。書かれていない値は必ず空文字 '' にする。推測で補完しない。
- 推測を含む値・読み取りに自信がない値は、その項目名を uncertainFields に入れる。
- 予約番号・確認番号・便名は原文の文字を1文字も変えずに写す（O と 0、I と 1 の区別に注意し、自信がなければ uncertainFields へ）。
- 日付は YYYY-MM-DD、時刻は 24時間表記 HH:mm。年が書かれていない場合は資料の発行日や前後の日付から明らかなときだけ補い、uncertainFields に入れる。
- 金額は数字だけ（カンマ・通貨記号なし）。通貨は ISO 4217。「円」「¥」「JPY」は JPY。「$」だけで国が分からなければ currency は空にする。
- フライトは1区間ごとに1件（乗継便は区間ごとに分ける）。時刻が各空港の現地時刻か日本時間かを timeBasis に入れる。
- ホテルは1泊ごとではなく1予約ごとに1件。
- 旅程表に並ぶ観光・食事・送迎・ツアーは、日付・時刻つきで1件ずつ分ける。
- 支払い（旅行代金・申込金・残金・請求）は payment として1件ずつ。フライトやホテルの料金がその項目に書かれていれば、その項目の amount に入れる（payment と二重に入れない）。
- 旅行前にやること（残金の支払い、ビザ・ESTA申請、オンラインチェックイン、持ち物、集合時刻の確認など）は todo にする。
- page は情報が書かれているページ（画像なら 1）。
- 旅行に関係のない資料なら items は空配列にし、summary にその旨を書く。`;
