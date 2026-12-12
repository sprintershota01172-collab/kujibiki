import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { cloudEnabled } from '../lib/config';
import { Field } from './form';
import { Icon } from './Icon';
import { errorText, useToast } from './toast';

/** Supabase のログイン状態（クラウド未設定なら常に null） */
export function useSession(): { session: Session | null; loading: boolean } {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(cloudEnabled);
  useEffect(() => {
    if (!cloudEnabled) return;
    let unsub = () => {};
    let alive = true;
    import('../lib/sync/cloud').then(async ({ getSession, onAuthChange }) => {
      const s = await getSession().catch(() => null);
      if (!alive) return;
      setSession(s);
      setLoading(false);
      unsub = await onAuthChange((x) => setSession(x));
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);
  return { session, loading };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** メール + 6桁コードでログイン（ホーム画面に追加したPWAでもアプリ内で完結） */
export function LoginForm({ onDone }: { onDone?: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!cloudEnabled)
    return (
      <div className="banner info">
        <Icon name="cloud" />
        <div className="grow">クラウド同期はこのアプリの公開設定でまだ有効になっていません（管理者が Supabase の環境変数を設定すると使えます）。それまでは「書き出し」ファイルで旅行を共有できます。</div>
      </div>
    );

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const m = email.trim();
    if (!EMAIL_RE.test(m) || m.length > 254) return setErr('メールアドレスの形式が正しくありません');
    setBusy(true);
    try {
      const { sendCode } = await import('../lib/sync/cloud');
      await sendCode(m);
      setSent(true);
      toast.show('確認コードを送信しました');
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!/^\d{6,10}$/.test(code.trim())) return setErr('メールに届いた数字のコードを入力してください');
    setBusy(true);
    try {
      const { verifyCode } = await import('../lib/sync/cloud');
      await verifyCode(email.trim(), code.trim());
      toast.show('ログインしました');
      onDone?.();
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };

  return sent ? (
    <form className="form" onSubmit={verify}>
      <Field label={`${email} に届いたコード`} error={err} htmlFor="otp">
        <input id="otp" className="input" inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={10} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
      </Field>
      <button className="btn" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : 'ログイン'}</button>
      <button type="button" className="text-btn" onClick={() => { setSent(false); setCode(''); }}>メールアドレスを変更</button>
    </form>
  ) : (
    <form className="form" onSubmit={send}>
      <Field label="メールアドレス" error={err} hint="パスワードは不要です。確認コードがメールで届きます。" htmlFor="login-email">
        <input id="login-email" className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <button className="btn" type="submit" disabled={busy || !email}>{busy ? <span className="spinner" /> : '確認コードを送信'}</button>
    </form>
  );
}
