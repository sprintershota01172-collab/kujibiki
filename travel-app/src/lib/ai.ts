/**
 * AI旅行アシスタント（Claude API）。
 * - mode 'key'   : ユーザー自身のAPIキーを端末内（IndexedDB）にだけ保存して直接呼び出す
 * - mode 'proxy' : サーバー（supabase/functions/ai-proxy）経由。APIキーはサーバーのSecretに保存
 * 未設定なら AI 機能だけが無効になり、アプリ本体には影響しない。
 */
import { z } from 'zod';
import { config, cloudEnabled } from './config';
import { getKV, setKV } from './db';
import { isValidDate, isValidTime } from './dates';
import { PLAN_TYPES } from './types';

export type AiMode = 'off' | 'key' | 'proxy';
export interface AiSettings {
  mode: AiMode;
  apiKey: string;
}

export const AI_MODEL = 'claude-opus-5-5';

export async function getAiSettings(): Promise<AiSettings> {
  return getKV<AiSettings>('ai', { mode: 'off', apiKey: '' });
}
export async function setAiSettings(s: AiSettings): Promise<void> {
  await setKV('ai', s);
}
export function proxyAvailable(): boolean {
  return Boolean(config.aiProxyUrl && cloudEnabled);
}
export function aiReady(s: AiSettings): boolean {
  if (s.mode === 'key') return s.apiKey.trim().startsWith('sk-');
  if (s.mode === 'proxy') return proxyAvailable();
  return false;
}

const ProposalSchema = z.object({
  date: z.string().describe('YYYY-MM-DD。旅行期間内の日付'),
  type: z.enum(PLAN_TYPES),
  title: z.string(),
  startTime: z.string().nullable().describe('HH:mm（24時間表記）。不明なら null'),
  endTime: z.string().nullable().describe('HH:mm。不明なら null'),
  address: z.string().nullable().describe('住所または場所名。不明なら null'),
  memo: z.string().nullable().describe('おすすめ理由・注意点（営業時間は要確認など）'),
  estimatedCost: z.number().nullable().describe('1人あたりの概算費用（currencyの通貨単位）'),
  currency: z.string().nullable().describe('ISO 4217 通貨コード'),
});
const TodoSchema = z.object({
  title: z.string().describe('やることの内容'),
  due: z.string().describe('期限 YYYY-MM-DD。なければ空文字'),
});
const UpdateSchema = z.object({
  ref: z.string().describe('変更する登録済み予定のID（【登録済みの予定】の P1 などのID）'),
  date: z.string().describe('新しい日付 YYYY-MM-DD。変えないなら空文字'),
  startTime: z.string().describe('新しい開始時刻 HH:mm。変えないなら空文字'),
  endTime: z.string().describe('新しい終了時刻 HH:mm。変えないなら空文字'),
  reason: z.string().describe('変更内容の説明（短く）'),
});
const ReplySchema = z.object({
  message: z.string().describe('ユーザーへの返答（日本語・簡潔に）'),
  proposals: z.array(ProposalSchema).describe('スケジュールに追加できる予定の提案。提案がなければ空配列'),
  todos: z.array(TodoSchema).describe('「やること」に追加する提案。ユーザーが追加を頼んだ場合や、明らかに必要な準備があるときだけ。なければ空配列'),
  updates: z.array(UpdateSchema).describe('登録済みの予定の日時変更の提案。ユーザーが変更を頼んだ場合だけ。なければ空配列'),
});
export type Proposal = z.infer<typeof ProposalSchema>;
export type TodoProposal = z.infer<typeof TodoSchema>;
export type UpdateProposal = z.infer<typeof UpdateSchema>;
export type AiReply = z.infer<typeof ReplySchema>;

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

const SYSTEM = `あなたは旅行計画アプリ「タビ」に組み込まれた旅行アシスタントです。日本語で、簡潔かつ具体的に答えてください。
- 旅行者に提示された旅行情報（目的地・日程・既存の予定・ホテル・予算・天気予報）を前提に考えてください。
- 予定を提案するときは proposals に入れてください。日付は旅行期間内、時刻は24時間表記の HH:mm にしてください。
- 移動時間・営業時間・混雑を考慮し、無理のない日程にしてください。既存の予定やホテルの位置関係を踏まえてください。
- 営業時間・料金・予約要否など変わりうる情報は「要確認」と memo に書いてください。不確かな情報を断定しないでください。
- 既存の予定の改善を求められたら、message で問題点と改善案を説明し、必要なら置き換え候補を proposals に入れてください（既存の予定は自動では消えないことを前提に）。
- 質問への回答だけで予定の提案が不要な場合、proposals は空配列にしてください。
- 「〜を追加して」「〜に変更して」と頼まれたら、proposals（新しい予定）・todos（やること）・updates（登録済みの予定の日時変更）に入れてください。ユーザーが確認してから反映されます。
- 登録済みのデータ（予約番号・支払い・やること）を聞かれたら、提示された情報だけで答え、ない情報は「登録されていません」と答えてください。`;

/** 送信する旅行情報（予約番号・書類・パスポート等の個人情報は含めない） */
export interface TripContext {
  name: string;
  destination: string;
  startDate: string;
  endDate: string;
  timezone: string;
  travelers: number;
  budget: string;
  spent: string;
  localCurrency: string;
  moveMode: string;
  plans: { id: string; date: string; time: string; title: string; type: string; address: string; booking: string }[];
  hotels: { name: string; address: string; checkIn: string; checkOut: string }[];
  flights: { route: string; dep: string; arr: string }[];
  weather: { date: string; summary: string }[];
  today: string;
  /** ユーザーが許可した場合だけ送る詳細（予約番号・支払い・やること） */
  details?: { refs: string[]; payments: string[]; todos: string[] };
}

function contextText(c: TripContext): string {
  const lines = [
    `【旅行情報】${c.name} / 目的地: ${c.destination} / ${c.startDate}〜${c.endDate} / 現地タイムゾーン: ${c.timezone} / 人数: ${c.travelers}人`,
    `予算: ${c.budget}（使用・予定済み ${c.spent}） / 現地通貨: ${c.localCurrency} / 主な移動手段: ${c.moveMode} / 今日: ${c.today}`,
  ];
  if (c.flights.length) lines.push('【フライト】', ...c.flights.map((f) => `- ${f.route} 出発 ${f.dep} 到着 ${f.arr}`));
  if (c.hotels.length) lines.push('【ホテル】', ...c.hotels.map((h) => `- ${h.name}（${h.address || '住所未登録'}） ${h.checkIn}〜${h.checkOut}`));
  if (c.plans.length) lines.push('【登録済みの予定】', ...c.plans.map((p) => `- ${p.id}: ${p.date || '日付未定'} ${p.time || '時刻未定'} [${p.type}] ${p.title}${p.address ? `（${p.address}）` : ''}${p.booking ? ` ${p.booking}` : ''}`));
  else lines.push('【登録済みの予定】なし');
  if (c.weather.length) lines.push('【天気予報】', ...c.weather.map((w) => `- ${w.date}: ${w.summary}`));
  if (c.details) {
    lines.push('【予約番号】', ...(c.details.refs.length ? c.details.refs.map((r) => `- ${r}`) : ['なし']));
    lines.push('【支払い】', ...(c.details.payments.length ? c.details.payments.map((r) => `- ${r}`) : ['なし']));
    lines.push('【やること（未完了）】', ...(c.details.todos.length ? c.details.todos.map((r) => `- ${r}`) : ['なし']));
  }
  return lines.join('\n');
}

export class AiError extends Error {}

type Anthropic = typeof import('@anthropic-ai/sdk').default;

async function makeClient(settings: AiSettings): Promise<{ client: InstanceType<Anthropic>; Anthropic: Anthropic }> {
  if (!aiReady(settings)) throw new AiError('AIが設定されていません（設定 → AIアシスタント）');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AiError('オフラインのためAIは使えません');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  if (settings.mode === 'key') {
    return { Anthropic, client: new Anthropic({ apiKey: settings.apiKey.trim(), dangerouslyAllowBrowser: true, maxRetries: 1 }) };
  }
  const { getSession } = await import('./sync/cloud');
  const session = await getSession();
  if (!session) throw new AiError('サーバー経由のAIを使うにはログインが必要です（共有 → ログイン）');
  return {
    Anthropic,
    client: new Anthropic({
      apiKey: 'server-managed',
      baseURL: config.aiProxyUrl.replace(/\/$/, ''),
      dangerouslyAllowBrowser: true,
      maxRetries: 1,
      defaultHeaders: { Authorization: `Bearer ${session.access_token}`, apikey: config.supabaseAnonKey },
    }),
  };
}

function mapError(e: unknown, Anthropic: Anthropic | null): AiError {
  if (e instanceof AiError) return e;
  if (Anthropic) {
    if (e instanceof Anthropic.AuthenticationError) return new AiError('APIキーが無効です。設定を確認してください');
    if (e instanceof Anthropic.PermissionDeniedError) return new AiError('このAPIキーでは利用できません（権限エラー）');
    if (e instanceof Anthropic.RateLimitError) return new AiError('利用上限に達しました。しばらく待ってからお試しください');
    if (e instanceof Anthropic.APIUserAbortError) return new AiError('キャンセルしました');
    if (e instanceof Anthropic.APIConnectionTimeoutError) return new AiError('応答がタイムアウトしました。もう一度お試しください');
    if (e instanceof Anthropic.APIConnectionError) return new AiError('AIサーバーに接続できませんでした');
    if (e instanceof Anthropic.BadRequestError) return new AiError('AIがこのファイルを読み込めませんでした（形式・サイズ・ページ数を確認してください）');
    if (e instanceof Anthropic.APIError) return new AiError(`AIサーバーでエラーが発生しました（${e.status ?? '不明'}）`);
  }
  return new AiError('AIでエラーが発生しました');
}

/** 1回のリクエストで、スキーマに沿った構造化データを受け取る */
export async function callStructured<S extends z.ZodType>(
  settings: AiSettings,
  req: { system: string; messages: { role: 'user' | 'assistant'; content: unknown }[]; schema: S; effort?: 'low' | 'medium' | 'high'; timeoutMs?: number },
  signal?: AbortSignal,
): Promise<z.infer<S>> {
  let A: Anthropic | null = null;
  try {
    const { client, Anthropic } = await makeClient(settings);
    A = Anthropic;
    const { betaZodOutputFormat } = await import('@anthropic-ai/sdk/helpers/beta/zod');
    const res = await client.beta.messages.parse(
      {
        model: AI_MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: req.system,
        output_config: { effort: req.effort ?? 'medium', format: betaZodOutputFormat(req.schema) },
        messages: req.messages as never,
      },
      { signal, timeout: req.timeoutMs ?? 120_000 },
    );
    if (res.stop_reason === 'refusal') throw new AiError('この依頼にはお答えできませんでした。内容を変えてお試しください');
    if (res.stop_reason === 'max_tokens') throw new AiError('回答が長くなりすぎました。依頼やファイルを分けてお試しください');
    if (!res.parsed_output) throw new AiError('AIの回答を読み取れませんでした。もう一度お試しください');
    return res.parsed_output as z.infer<S>;
  } catch (e) {
    throw mapError(e, A);
  }
}

export async function askAssistant(settings: AiSettings, ctx: TripContext, history: ChatTurn[], userText: string, signal?: AbortSignal): Promise<AiReply> {
  const messages = [
    ...history.slice(-12).map((t) => ({ role: t.role, content: t.text })),
    { role: 'user' as const, content: `${contextText(ctx)}\n\n【質問・依頼】\n${userText}` },
  ];
  return callStructured(settings, { system: SYSTEM, messages, schema: ReplySchema }, signal);
}

/** やること・日時変更の提案を検証 */
export function sanitizeTodos(list: TodoProposal[]): TodoProposal[] {
  return list.filter((t) => t.title.trim()).slice(0, 20).map((t) => ({ title: t.title.trim().slice(0, 120), due: isValidDate(t.due) ? t.due : '' }));
}
export function sanitizeUpdates(list: UpdateProposal[], validRefs: Set<string>): UpdateProposal[] {
  return list
    .filter((u) => validRefs.has(u.ref))
    .map((u) => ({ ...u, date: isValidDate(u.date) ? u.date : '', startTime: isValidTime(u.startTime) ? u.startTime : '', endTime: isValidTime(u.endTime) ? u.endTime : '', reason: u.reason.slice(0, 200) }))
    .filter((u) => u.date || u.startTime || u.endTime);
}

/** AIの提案を検証（旅行期間外・不正な時刻は除外/補正） */
export function sanitizeProposals(list: Proposal[], start: string, end: string): Proposal[] {
  return list
    .filter((p) => isValidDate(p.date) && p.date >= start && p.date <= end && p.title.trim())
    .map((p) => ({
      ...p,
      title: p.title.slice(0, 120),
      startTime: p.startTime && isValidTime(p.startTime) ? p.startTime : null,
      endTime: p.endTime && isValidTime(p.endTime) ? p.endTime : null,
      estimatedCost: p.estimatedCost !== null && Number.isFinite(p.estimatedCost) && p.estimatedCost >= 0 ? p.estimatedCost : null,
      currency: p.currency && /^[A-Z]{3}$/.test(p.currency) ? p.currency : null,
    }));
}
