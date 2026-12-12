import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource-variable/noto-sans-jp/wght.css';
import './styles.css';
import 'leaflet/dist/leaflet.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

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
          });
        },
      }),
    )
    .catch(() => {});
}

// 保存領域をブラウザに消されにくくする（iOSではホーム画面追加時に有効）
navigator.storage?.persist?.().catch(() => {});
