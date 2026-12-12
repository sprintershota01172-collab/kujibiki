# タビ 連携用データ形式（tabi.trip / version 1）

「共有・メンバー → 連携用データ（JSON）を書き出す」で出力される形式です。
外部のAIエージェント・旅行サービス（MUSE など）が、画面を介さずに旅行データを読めるようにするためのものです。

## 方針

- **項目ごとに独立**: フライト・宿泊・予定・支払い・やることは、それぞれ `id` と `type` を持つ独立したオブジェクト
- **日時**: 現地の `date`（YYYY-MM-DD）・`time`（HH:mm）・`timezone`（IANA）に加え、計算済みの `utc`（ISO 8601）
- **金額**: `{ amount, currency }`（ISO 4217）。不明・未設定は `null`
- **出どころ**: 資料から自動登録した項目は `source = { documentId, page, confidence, unverifiedFields }`
  - `documentId` は `documents[].id`。`documents[].imported.records` から逆引きもできる
  - `unverifiedFields` は推測・読み取りに自信がない項目（ユーザーが確認すると空になる）
- **含めないもの**: パスポート等の暗号化保管庫の内容、添付ファイルの本体（メタ情報のみ）

## トップレベル

| キー | 内容 |
|---|---|
| `format` | `"tabi.trip"` |
| `version` | `1` |
| `exportedAt` | 書き出し日時（ISO 8601） |
| `trip` | 旅行の基本情報（行き先・期間・タイムゾーン・通貨・予算・旅行者） |
| `flights[]` | `type: "flight"` 便名・出発/到着（空港・日時・TZ・UTC・ターミナル）・座席・クラス・手荷物・予約番号・料金 |
| `stays[]` | `type: "stay"` 宿泊先・住所・チェックイン/アウト・人数・部屋・予約番号・料金・支払い状況・リクエスト |
| `activities[]` | `type: "activity"` 観光・食事・交通などの予定。`category` は `sightseeing / restaurant / train / bus / car / shopping / free / other` など。`reservation = { required, booked, bookingRef }` |
| `payments[]` | `type: "payment"` 金額・通貨・円換算・状態（`paid / unpaid / planned`）・`linkedTo`（フライト・宿泊・予定との連動） |
| `todos[]` | `type: "todo"` やること・期限・完了 |
| `packing[]` / `souvenirs[]` | 持ち物 / お土産リスト |
| `documents[]` | `type: "document"` 書類（種類・ファイルのメタ情報）。資料から取り込んだ場合は `imported = { fileName, sha256, pages, method, importedAt, records[] }` |

## アプリ内部のデータとの関係

アプリ内部（IndexedDB `tabiori`）でも同じ単位で保存されています。

| 書き出し | 内部テーブル | 資料の出どころ |
|---|---|---|
| flights | `flights` | `src`（Provenance） |
| stays | `hotels` | `src` |
| activities | `plans` | `src` |
| payments | `expenses` | `src` |
| todos | `tasks` | `src` |
| documents | `docs` + `attachments` | `imported`（ImportRecord） |

型定義は `src/lib/types.ts`、書き出し処理は `src/lib/openExport.ts`、テストは `tests/answers.test.ts` にあります。

## MUSE との連携について（未確定）

調べた範囲では、MUSE（Meta のパーソナルAIエージェント）は「リモートMCPサーバー」をカスタムコネクタとして接続する方式で外部サービスとつながります。タビは現在サーバーを持たない（データは端末内に保存）ため、そのまま接続できる窓口はありません。

連携の方法の候補:

1. **ファイル連携（実装済み）**: この JSON を書き出して MUSE に渡す
2. **MCPサーバー（未実装）**: クラウド同期（Supabase）を有効にしたうえで、旅行データを読み書きする MCP サーバー（例: `list_trips` / `get_trip` / `add_activity` / `add_todo`）を用意する。サーバーの運用と認証（OAuth）が必要

実際にどの MUSE を指しているか、どの方式で連携したいかが決まり次第、2 の実装に進めます。
