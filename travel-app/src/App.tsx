import { Suspense, useEffect, useState } from 'react';
import { lazyScreen, preloadScreens } from './ui/lazy';
import { cloudEnabled } from './lib/config';
import { getKV } from './lib/db';
import { setActorName } from './lib/repo';
import { installSyncTriggers, setSignedIn, syncAll } from './lib/sync/manager';
import { startReminderLoop } from './lib/notifier';
import { useRoute } from './ui/router';
import { ToastProvider, useToast } from './ui/toast';
import { REMINDER_EVENT } from './lib/notifier';
import { navigate } from './ui/router';
import { Home } from './screens/Home';
import { TripShell } from './screens/TripShell';

const AppSettings = lazyScreen(() => import('./screens/AppSettings'));
const Join = lazyScreen(() => import('./screens/Join'));
const Receive = lazyScreen(() => import('./screens/Receive'));
const ImportScreen = lazyScreen(() => import('./screens/Import'));

function Loading() {
  return (
    <div className="loading-center">
      <span className="spinner" aria-label="読み込み中" />
    </div>
  );
}

/** 起動中に届いたリマインダーをアプリ内でも表示 */
function ReminderToasts() {
  const toast = useToast();
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ title: string; body: string; tripId: string }>).detail;
      toast.show(d.title.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ''), { ms: 8000, action: { label: '開く', run: () => navigate(`/t/${d.tripId}`) } });
    };
    window.addEventListener(REMINDER_EVENT, on);
    return () => window.removeEventListener(REMINDER_EVENT, on);
  }, [toast]);
  return null;
}

/** 古い版のまま動いているときに、画面上部へ「新しい版があります」を出す */
function UpdateBanner() {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const on = () => setShow(true);
    window.addEventListener('tabi-outdated', on);
    return () => window.removeEventListener('tabi-outdated', on);
  }, []);
  if (!show) return null;
  return (
    <div className="update-banner" role="status">
      <span>新しい版があります</span>
      <button
        className="btn small"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void import('./lib/update').then(async (m) => m.forceUpdate(await m.latestBuild()));
        }}
      >
        {busy ? '更新中…' : '更新する'}
      </button>
      <button className="icon-btn" aria-label="閉じる" onClick={() => setShow(false)}>
        ×
      </button>
    </div>
  );
}

export function App() {
  const { parts } = useRoute();

  useEffect(() => {
    void getKV<string>('userName', '').then((n) => n && setActorName(n));
    installSyncTriggers();
    preloadScreens();
    const stopReminders = startReminderLoop();
    let unsub = () => {};
    if (cloudEnabled) {
      import('./lib/sync/cloud').then(async ({ getSession, onAuthChange }) => {
        const s = await getSession().catch(() => null);
        setSignedIn(!!s);
        if (s) void syncAll();
        unsub = await onAuthChange((sess) => {
          setSignedIn(!!sess);
          if (sess) void syncAll();
        });
      });
    }
    return () => {
      stopReminders();
      unsub();
    };
  }, []);

  let screen;
  if (parts[0] === 't' && parts[1]) screen = <TripShell tripId={parts[1]} tab={parts[2] ?? ''} />;
  else if (parts[0] === 'settings') screen = <AppSettings />;
  else if (parts[0] === 'import') screen = <ImportScreen trip={null} />;
  else if (parts[0] === 'join' && parts[1]) screen = <Join token={parts[1]} />;
  else if (parts[0] === 'receive') screen = <Receive />;
  else screen = <Home />;

  return (
    <ToastProvider>
      <ReminderToasts />
      <UpdateBanner />
      <div className="app">
        <Suspense fallback={<Loading />}>{screen}</Suspense>
      </div>
    </ToastProvider>
  );
}
