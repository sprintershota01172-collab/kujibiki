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
const ReplySchema = z.object({
  message: z.string().describe('ユーザーへの返答（日本語・簡潔に）'),
  proposals: z.array(ProposalSchema).describe('スケジュールに追加できる予定の提案。提案がなければ空配列'),
});
export type Proposal = z.infer<typeof ProposalSchema>;
export type AiReply = z.infer<typeof ReplySchema>;

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

const SYSTEM = `あなたは旅行計画アプリ「たびおり」に組み込まれた旅行アシスタントです。日本語で、簡潔かつ具体的に答えてください。
- 旅行者に提示された旅行情報（目的地・日程・既存の予定・ホテル・予算・天気予報）を前提に考えてください。
- 予定を提案するときは proposals に入れてください。日付は旅行期間内、時刻は24時間表記の HH:mm にしてください。
- 移動時間・営業時間・混雑を考慮し、無理のない日程にしてください。既存の予定やホテルの位置関係を踏まえてください。
- 営業時間・料金・予約要否など変わりうる情報は「要確認」と memo に書いてください。不確かな情報を断定しないでください。
- 既存の予定の改善を求められたら、message で問題点と改善案を説明し、必要なら置き換え候補を proposals に入れてください（既存の予定は自動では消えないことを前提に）。
- 質問への回答だけで予定の提案が不要な場合、proposals は空配列にしてください。`;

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
  plans: { date: string; time: string; title: string; type: string; address: string }[];
  hotels: { name: string; address: string; checkIn: string; checkOut: string }[];
  flights: { route: string; dep: string; arr: string }[];
  weather: { date: string; summary: string }[];
  today: string;
}

function contextText(c: TripContext): string {
  const lines = [
    `【旅行情報】${c.name} / 目的地: ${c.destination} / ${c.startDate}〜${c.endDate} / 現地タイムゾーン: ${c.timezone} / 人数: ${c.travelers}人`,
    `予算: ${c.budget}（使用・予定済み ${c.spent}） / 現地通貨: ${c.localCurrency} / 主な移動手段: ${c.moveMode} / 今日: ${c.today}`,
  ];
  if (c.flights.length) lines.push('【フライト】', ...c.flights.map((f) => `- ${f.route} 出発 ${f.dep} 到着 ${f.arr}`));
  if (c.hotels.length) lines.push('【ホテル】', ...c.hotels.map((h) => `- ${h.name}（${h.address || '住所未登録'}） ${h.checkIn}〜${h.checkOut}`));
  if (c.plans.length) lines.push('【登録済みの予定】', ...c.plans.map((p) => `- ${p.date} ${p.time || '時刻未定'} [${p.type}] ${p.title}${p.address ? `（${p.address}）` : ''}`));
  else lines.push('【登録済みの予定】なし');
  if (c.weather.length) lines.push('【天気予報】', ...c.weather.map((w) => `- ${w.date}: ${w.summary}`));
  return lines.join('\n');
}

export class AiError extends Error {}

export async function askAssistant(settings: AiSettings, ctx: TripContext, history: ChatTurn[], userText: string, signal?: AbortSignal): Promise<AiReply> {
  if (!aiReady(settings)) throw new AiError('AIアシスタントが設定されていません（設定 → AIアシスタント）');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AiError('オフラインのためAIアシスタントは使えません');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const { betaZodOutputFormat } = await import('@anthropic-ai/sdk/helpers/beta/zod');

  let client: InstanceType<typeof Anthropic>;
  if (settings.mode === 'key') {
    client = new Anthropic({ apiKey: settings.apiKey.trim(), dangerouslyAllowBrowser: true, maxRetries: 1 });
  } else {
    const { getSession } = await import('./sync/cloud');
    const session = await getSession();
    if (!session) throw new AiError('サーバー経由のAIを使うにはログインが必要です（共有 → ログイン）');
    client = new Anthropic({
      apiKey: 'server-managed',
      baseURL: config.aiProxyUrl.replace(/\/$/, ''),
      dangerouslyAllowBrowser: true,
      maxRetries: 1,
      defaultHeaders: { Authorization: `Bearer ${session.access_token}`, apikey: config.supabaseAnonKey },
    });
  }

  const messages = [
    ...history.slice(-12).map((t) => ({ role: t.role, content: t.text })),
    { role: 'user' as const, content: `${contextText(ctx)}\n\n【質問・依頼】\n${userText}` },
  ];

  try {
    const res = await client.beta.messages.parse(
      {
        model: AI_MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: SYSTEM,
        output_config: { effort: 'medium', format: betaZodOutputFormat(ReplySchema) },
        messages,
      },
      { signal, timeout: 120_000 },
    );
    if (res.stop_reason === 'refusal') throw new AiError('この依頼にはお答えできませんでした。内容を変えてお試しください');
    if (res.stop_reason === 'max_tokens') throw new AiError('回答が長くなりすぎました。依頼を分けてお試しください');
    if (!res.parsed_output) throw new AiError('AIの回答を読み取れませんでした。もう一度お試しください');
    return res.parsed_output;
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new AiError('APIキーが無効です。設定を確認してください');
    if (e instanceof Anthropic.PermissionDeniedError) throw new AiError('このAPIキーでは利用できません（権限エラー）');
    if (e instanceof Anthropic.RateLimitError) throw new AiError('利用上限に達しました。しばらく待ってからお試しください');
    if (e instanceof Anthropic.APIUserAbortError) throw new AiError('キャンセルしました');
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw new AiError('応答がタイムアウトしました。もう一度お試しください');
    if (e instanceof Anthropic.APIConnectionError) throw new AiError('AIサーバーに接続できませんでした');
    if (e instanceof Anthropic.APIError) throw new AiError(`AIサーバーでエラーが発生しました（${e.status ?? '不明'}）`);
    throw new AiError('AIアシスタントでエラーが発生しました');
  }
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
