import { useSyncExternalStore } from 'react';

function current(): string {
  const h = location.hash.replace(/^#/, '');
  return h.startsWith('/') ? h : '/';
}
function subscribe(fn: () => void) {
  window.addEventListener('hashchange', fn);
  return () => window.removeEventListener('hashchange', fn);
}

/** ハッシュルーター（ホーム画面アプリでも戻るジェスチャが効く） */
export function useRoute(): { path: string; parts: string[]; query: URLSearchParams } {
  const raw = useSyncExternalStore(subscribe, current, () => '/');
  const [path, qs] = raw.split('?');
  return { path, parts: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(qs ?? '') };
}

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  const url = '#' + path;
  if (opts.replace) {
    history.replaceState(null, '', url);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else location.hash = path;
}

export function back(fallback = '/') {
  if (history.length > 1 && document.referrer !== undefined && (history.state !== null || history.length > 2)) history.back();
  else navigate(fallback, { replace: true });
}
