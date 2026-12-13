/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/** 本番ビルドにだけ Content-Security-Policy を埋め込む（開発時はHMRのインラインスクリプトがあるため除外） */
function csp(env: Record<string, string>): Plugin {
  const origin = (u?: string) => {
    try {
      return u ? new URL(u).origin : '';
    } catch {
      return '';
    }
  };
  const supa = origin(env.VITE_SUPABASE_URL);
  const ai = origin(env.VITE_AI_PROXY_URL);
  const connect = [
    "'self'",
    'https://open.er-api.com',
    'https://api.open-meteo.com',
    'https://geocoding-api.open-meteo.com',
    'https://nominatim.openstreetmap.org',
    'https://photon.komoot.io',
    'https://ja.wikipedia.org',
    'https://en.wikipedia.org',
    env.VITE_GOOGLE_MAPS_API_KEY ? 'https://places.googleapis.com' : '',
    'https://api.anthropic.com',
    supa,
    supa && supa.replace('https://', 'wss://'),
    ai,
  ].filter(Boolean);
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://upload.wikimedia.org" + (supa ? ' ' + supa : ''),
    `connect-src ${connect.join(' ')}`,
    "font-src 'self'",
    "frame-src blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join('; ');
  return {
    name: 'tabiori-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${policy}">`);
    },
  };
}

/** ビルドごとの版番号（日本時間）。version.json として書き出し、起動時に最新版かどうかを確かめる */
const BUILD_ID = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
function versionFile(): Plugin {
  return {
    name: 'tabi-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './',
    define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
    build: {
      outDir: '../travel',
      emptyOutDir: true,
      target: 'es2020',
      // CSSは対応ブラウザを明示（backdrop-filter を -webkit- 付きと標準の両方で出すため）
      cssTarget: ['safari15', 'ios15', 'chrome110', 'edge110', 'firefox115'],
      chunkSizeWarningLimit: 900,
      // フォントは data: URL に埋め込まない（CSP の font-src 'self' で拒否されるため、すべてファイルとして配信する）
      assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
    },
    plugins: [
      react(),
      csp(env),
      versionFile(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon.svg'],
        manifest: {
          id: './',
          name: 'タビ',
          short_name: 'タビ',
          description: '旅行の計画・予約・予算・持ち物・記録をひとつにまとめる旅行管理アプリ',
          lang: 'ja',
          start_url: './',
          scope: './',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#f6f6f5',
          theme_color: '#f6f6f5',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
          // 和文フォント（Zen Maru Gothic）は文字種ごとに分割された多数のファイル。必要な分だけ実行時に読み込んでキャッシュする
          globIgnores: ['**/zen-maru-gothic-*.woff2'],
          importScripts: ['sw-notify.js'],
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: /\/assets\/zen-maru-gothic-.*\.woff2$/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'fonts-jp',
                expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              // 一度表示した地図タイルはオフラインでも表示できるようにキャッシュ
              urlPattern: /^https:\/\/(?:[abc]\.)?tile\.openstreetmap\.org\/.*/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'map-tiles',
                expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              // 目的地・スポットの写真（Wikimedia Commons）。一度見た写真はオフラインでも表示
              urlPattern: /^https:\/\/upload\.wikimedia\.org\/.*/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'place-photos',
                expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 60 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
      }),
    ],
    test: {
      environment: 'jsdom',
      setupFiles: ['./tests/setup.ts'],
      include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    },
  };
});
