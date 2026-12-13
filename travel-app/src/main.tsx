import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './fonts.css';
import './styles.css';
import 'leaflet/dist/leaflet.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// 画面の左端から右へスワイプして戻る（ホーム画面に追加したアプリなど、端末の戻るジェスチャがない場合）
void import('./ui/swipeBack').then((m) => m.installSwipeBack());

// 初めて開いた端末に一度だけ、ハワイのサンプル旅行を入れる（設定・ホームから削除でき、削除後は戻さない）
void import('./lib/sample').then((m) => m.seedSampleOnce());

// Service Worker（オフライン対応・自動更新）
// ホーム画面のアプリは起動したままのことが多いので、アプリに戻ってきたときにも新しい版を確認する
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  import('virtual:pwa-register')
    .then(({ registerSW }) =>
      registerSW({
        immediate: true,
        onRegisteredSW(_url, reg) {
          if (!reg) return;
          let last = Date.now();
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - last < 60_000) return;
            last = Date.now();
            reg.update().catch(() => {});
            void import('./lib/update').then((m) => m.checkForUpdate());
          });
        },
      }),
    )
    .catch(() => {});
  // 起動直後にも、公開中の最新版と違えば入れ替える（古い版のキャッシュが残り続けるのを防ぐ）
  setTimeout(() => void import('./lib/update').then((m) => m.checkForUpdate()), 1500);
}

// 保存領域をブラウザに消されにくくする（iOSではホーム画面追加時に有効）
navigator.storage?.persist?.().catch(() => {});
