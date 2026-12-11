// Supabase Edge Function: AIアシスタント用プロキシ
// - ログイン済みユーザーのみ利用可（Supabase の JWT を検証）
// - Anthropic APIキーはクライアントに渡さず、Secret（ANTHROPIC_API_KEY）から付与
// デプロイ: supabase functions deploy ai-proxy && supabase secrets set ANTHROPIC_API_KEY=...
import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED_MODELS = new Set(['claude-opus-5-5']);
const MAX_TOKENS = 16000;
const MAX_BODY = 200_000;
const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function cors(origin: string | null): Record<string, string> {
  const allow = origin && (ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin)) ? origin : ALLOWED_ORIGINS[0] ?? '*';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, anthropic-version, anthropic-beta, x-api-key, x-stainless-arch, x-stainless-lang, x-stainless-os, x-stainless-package-version, x-stainless-retry-count, x-stainless-runtime, x-stainless-runtime-version, x-stainless-timeout, anthropic-dangerous-direct-browser-access',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  const url = new URL(req.url);
  if (req.method !== 'POST' || !url.pathname.endsWith('/v1/messages')) return new Response('Not found', { status: 404, headers });

  const auth = req.headers.get('authorization') ?? '';
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: user, error } = await supabase.auth.getUser();
  if (error || !user.user) return Response.json({ type: 'error', error: { type: 'authentication_error', message: 'login required' } }, { status: 401, headers });

  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'request too large' } }, { status: 413, headers });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'invalid json' } }, { status: 400, headers });
  }
  if (!ALLOWED_MODELS.has(String(body.model))) return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'model not allowed' } }, { status: 400, headers });
  body.max_tokens = Math.min(Number(body.max_tokens) || MAX_TOKENS, MAX_TOKENS);
  delete body.stream;

  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!,
      'anthropic-version': req.headers.get('anthropic-version') ?? '2023-06-01',
      ...(req.headers.get('anthropic-beta') ? { 'anthropic-beta': req.headers.get('anthropic-beta')! } : {}),
    },
    body: JSON.stringify(body),
  });
  return new Response(upstream.body, { status: upstream.status, headers: { ...headers, 'content-type': upstream.headers.get('content-type') ?? 'application/json' } });
});
