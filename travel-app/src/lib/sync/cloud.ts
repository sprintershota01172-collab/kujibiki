/** Supabase 連携（認証・共有・同期の通信部分）。環境変数が未設定なら一切読み込まれない */
import type { RealtimeChannel, Session, SupabaseClient } from '@supabase/supabase-js';
import { cloudEnabled, config } from '../config';
import type { ID, Role, SyncTable } from '../types';
import type { PushResult, Remote, RemoteRecord } from './engine';

let clientPromise: Promise<SupabaseClient> | null = null;

export function getClient(): Promise<SupabaseClient> {
  if (!cloudEnabled) return Promise.reject(new Error('クラウド同期は設定されていません'));
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'tabiori-auth' },
    }),
  );
  return clientPromise;
}

export async function getSession(): Promise<Session | null> {
  if (!cloudEnabled) return null;
  const c = await getClient();
  const { data } = await c.auth.getSession();
  return data.session;
}

export async function onAuthChange(fn: (s: Session | null) => void): Promise<() => void> {
  if (!cloudEnabled) return () => {};
  const c = await getClient();
  const { data } = c.auth.onAuthStateChange((_e, s) => fn(s));
  return () => data.subscription.unsubscribe();
}

function jaError(e: { message?: string } | null | undefined, fallback: string): Error {
  const m = e?.message ?? '';
  if (/rate limit/i.test(m)) return new Error('送信回数の上限に達しました。しばらく待ってから再度お試しください');
  if (/expired|invalid/i.test(m) && /otp|token/i.test(m)) return new Error('確認コードが正しくないか、有効期限が切れています');
  if (/invite expired/.test(m)) return new Error('招待の有効期限が切れています。新しい招待を依頼してください');
  if (/invite not found/.test(m)) return new Error('招待が見つかりません');
  if (/invite already used/.test(m)) return new Error('この招待はすでに使用されています');
  if (/another email/.test(m)) return new Error('この招待は別のメールアドレス宛てです');
  if (/permission denied/.test(m)) return new Error('この操作を行う権限がありません');
  if (/Failed to fetch|NetworkError/i.test(m)) return new Error('通信できませんでした。オフラインの可能性があります');
  return new Error(m ? `${fallback}（${m}）` : fallback);
}

/** メールに6桁の確認コードを送信（PWAでもSafariに移動せずにログインできる） */
export async function sendCode(email: string): Promise<void> {
  const c = await getClient();
  const { error } = await c.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw jaError(error, '確認コードを送信できませんでした');
}

export async function verifyCode(email: string, token: string): Promise<Session> {
  const c = await getClient();
  const { data, error } = await c.auth.verifyOtp({ email, token, type: 'email' });
  if (error || !data.session) throw jaError(error, 'ログインできませんでした');
  return data.session;
}

export async function signOut(): Promise<void> {
  const c = await getClient();
  await c.auth.signOut();
}

export async function saveProfile(displayName: string): Promise<void> {
  const c = await getClient();
  const s = await getSession();
  if (!s) return;
  const { error } = await c.from('profiles').upsert({ id: s.user.id, display_name: displayName.slice(0, 60), updated_at: new Date().toISOString() });
  if (error) throw jaError(error, 'プロフィールを保存できませんでした');
}

export async function createSharedTrip(tripId: ID, name: string): Promise<void> {
  const c = await getClient();
  const { error } = await c.rpc('create_shared_trip', { p_trip: tripId, p_name: name });
  if (error) throw jaError(error, '共有を開始できませんでした');
}

export interface Member {
  user_id: string;
  role: Role;
  display_name: string;
  email: string;
  joined_at: string;
}
export async function listMembers(tripId: ID): Promise<Member[]> {
  const c = await getClient();
  const { data, error } = await c.rpc('trip_member_list', { p_trip: tripId });
  if (error) throw jaError(error, 'メンバーを取得できませんでした');
  return (data ?? []) as Member[];
}

export async function setMemberRole(tripId: ID, userId: string, role: 'editor' | 'viewer'): Promise<void> {
  const c = await getClient();
  const { error } = await c.from('trip_members').update({ role }).eq('trip_id', tripId).eq('user_id', userId);
  if (error) throw jaError(error, '権限を変更できませんでした');
}
export async function removeMember(tripId: ID, userId: string): Promise<void> {
  const c = await getClient();
  const { error } = await c.from('trip_members').delete().eq('trip_id', tripId).eq('user_id', userId);
  if (error) throw jaError(error, 'メンバーを削除できませんでした');
}

export async function createInvite(tripId: ID, role: 'editor' | 'viewer', email: string | null): Promise<string> {
  const c = await getClient();
  const s = await getSession();
  if (!s) throw new Error('ログインが必要です');
  const { data, error } = await c.from('trip_invites').insert({ trip_id: tripId, role, email: email || null, created_by: s.user.id }).select('token').single();
  if (error || !data) throw jaError(error, '招待を作成できませんでした');
  return (data as { token: string }).token;
}

export async function acceptInvite(token: string): Promise<{ tripId: ID; role: Role }> {
  const c = await getClient();
  const { data, error } = await c.rpc('accept_invite', { p_token: token });
  if (error || !data) throw jaError(error, '招待を受け付けられませんでした');
  const d = data as { trip_id: string; role: Role };
  return { tripId: d.trip_id, role: d.role };
}

/** 自分が参加している共有旅行の一覧（別の端末で使い始めたとき用） */
export async function myMemberships(): Promise<{ tripId: ID; role: Role }[]> {
  const c = await getClient();
  const s = await getSession();
  if (!s) return [];
  const { data, error } = await c.from('trip_members').select('trip_id, role').eq('user_id', s.user.id);
  if (error) throw jaError(error, '共有旅行を取得できませんでした');
  return (data ?? []).map((r: { trip_id: string; role: Role }) => ({ tripId: r.trip_id, role: r.role }));
}

export async function downloadBlob(tripId: ID, id: ID): Promise<Blob | null> {
  const c = await getClient();
  const { data, error } = await c.storage.from('trip-files').download(`${tripId}/${id}`);
  if (error) return null;
  return data;
}

export const supabaseRemote: Remote = {
  async pull(tripId, sinceRev) {
    const c = await getClient();
    const out: RemoteRecord[] = [];
    let from = sinceRev;
    // ページングしながら rev 順に取得
    for (;;) {
      const { data, error } = await c.from('records').select('id, trip_id, kind, data, deleted, version, rev').eq('trip_id', tripId).gt('rev', from).order('rev', { ascending: true }).limit(500);
      if (error) throw jaError(error, '同期（受信）に失敗しました');
      const rows = (data ?? []) as RemoteRecord[];
      out.push(...rows);
      if (rows.length < 500) break;
      from = rows[rows.length - 1].rev;
    }
    return out;
  },
  async push(input): Promise<PushResult> {
    const c = await getClient();
    const { data, error } = await c.rpc('push_record', {
      p_id: input.id,
      p_trip: input.tripId,
      p_kind: input.kind as SyncTable,
      p_data: input.data,
      p_deleted: input.deleted,
      p_base: input.baseVersion,
    });
    if (error) throw jaError(error, '同期（送信）に失敗しました');
    return data as PushResult;
  },
  async uploadBlob(tripId, id, blob) {
    const c = await getClient();
    const { error } = await c.storage.from('trip-files').upload(`${tripId}/${id}`, blob, { upsert: true, contentType: blob.type || 'application/octet-stream' });
    if (error) throw jaError(error, 'ファイルをアップロードできませんでした');
  },
};

/** 他のメンバーの変更をリアルタイムで受け取る */
export async function subscribeTrip(tripId: ID, onChange: () => void): Promise<() => void> {
  const c = await getClient();
  const ch: RealtimeChannel = c
    .channel(`trip-${tripId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: `trip_id=eq.${tripId}` }, () => onChange())
    .subscribe();
  return () => {
    void c.removeChannel(ch);
  };
}
