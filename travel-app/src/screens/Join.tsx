import { useEffect, useState } from 'react';
import { cloudEnabled } from '../lib/config';
import { joinSharedTrip } from '../lib/sync/manager';
import { Empty } from '../ui/form';
import { NavBar } from '../ui/kit';
import { navigate } from '../ui/router';
import { LoginForm, useSession } from '../ui/session';
import { errorText } from '../ui/toast';

/** 招待リンク（#/join/<token>）から共有旅行に参加 */
export default function Join({ token }: { token: string }) {
  const { session, loading } = useSession();
  const [state, setState] = useState<'idle' | 'joining' | 'error'>('idle');
  const [err, setErr] = useState('');
  const valid = /^[A-Za-z0-9_-]{16,128}$/.test(token);

  useEffect(() => {
    if (!session || !valid || state !== 'idle') return;
    setState('joining');
    (async () => {
      try {
        const { acceptInvite } = await import('../lib/sync/cloud');
        const { tripId, role } = await acceptInvite(token);
        await joinSharedTrip(tripId, role);
        navigate(`/t/${tripId}`, { replace: true });
      } catch (e) {
        setErr(errorText(e));
        setState('error');
      }
    })();
  }, [session, token, valid, state]);

  return (
    <div className="screen no-tab">
      <NavBar title="旅行への招待" backLabel="旅行" onBack={() => navigate('/')} />
      <div className="card">
        {!cloudEnabled ? (
          <Empty icon="cloud" title="クラウド同期が無効です" text="このアプリではクラウド共有が設定されていないため、招待を受けられません。" />
        ) : !valid ? (
          <Empty icon="link" title="招待リンクが正しくありません" text="リンクが途中で切れていないか確認してください。" />
        ) : loading ? (
          <span className="spinner" />
        ) : !session ? (
          <>
            <b>参加するにはログインしてください</b>
            <p className="caption" style={{ margin: '4px 0 12px' }}>ログインすると自動で旅行に参加します。</p>
            <LoginForm />
          </>
        ) : state === 'error' ? (
          <Empty icon="alert" title="参加できませんでした" text={err}>
            <button className="btn secondary" onClick={() => setState('idle')}>もう一度試す</button>
          </Empty>
        ) : (
          <div className="hstack"><span className="spinner" /> 旅行に参加しています…</div>
        )}
      </div>
      <button className="btn secondary" style={{ marginTop: 16 }} onClick={() => navigate('/')}>旅行一覧へ</button>
    </div>
  );
}
