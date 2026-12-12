import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

function current(): string {
  const h = location.hash.replace(/^#/, '');
  return h.startsWith('/') ? h : '/';
}

// ルートの購読者。ハッシュの変化（戻るボタン・リンク）と navigate() の両方から通知する
const listeners = new Set<() => void>();
let snapshot = current();
function notify() {
  const next = current();
  if (next === snapshot) return;
  snapshot = next;
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (listeners.size === 1) window.addEventListener('hashchange', onHashChange);
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) window.removeEventListener('hashchange', onHashChange);
  };
}
function onHashChange() {
  // ブラウザの戻る・進む、<a href="#…"> のクリック
  if (current() === snapshot) return;
  transition(depthDir(snapshot, current()), () => notify());
}

/** ハッシュルーター（ホーム画面アプリでも戻るジェスチャが効く） */
export function useRoute(): { path: string; parts: string[]; query: URLSearchParams } {
  const raw = useSyncExternalStore(subscribe, () => snapshot, () => '/');
  const [path, qs] = raw.split('?');
  return { path, parts: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(qs ?? '') };
}

type Dir = 'forward' | 'back' | 'fade';
/** 階層が深くなれば「進む」、浅くなれば「戻る」、同じ階層（タブの切り替え）は重ねて切り替え */
function depthDir(from: string, to: string): Dir {
  const d = (p: string) => p.split('?')[0].split('/').filter(Boolean).length;
  const a = d(from);
  const b = d(to);
  return b > a ? 'forward' : b < a ? 'back' : 'fade';
}

type VTDocument = Document & { startViewTransition?: (cb: () => void | Promise<void>) => { finished: Promise<void> } };
let running = false;

/**
 * 画面の切り替えを滑らかにする（View Transitions に対応したブラウザだけ。iOS 18 以降の Safari など）。
 * DOM の更新を同期で行い、データの読み込み（IndexedDB）を少しだけ待ってから新しい画面を見せるので、
 * 切り替わった直後に中身が飛び込んでくる「ガタつき」を抑えられる。
 */
function transition(dir: Dir, update: () => void) {
  const doc = document as VTDocument;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce || running) {
    update();
    return;
  }
  running = true;
  document.documentElement.dataset.nav = dir;
  try {
    const vt = doc.startViewTransition(async () => {
      flushSync(update);
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 60));
    });
    vt.finished.finally(() => {
      running = false;
      delete document.documentElement.dataset.nav;
    });
  } catch {
    running = false;
    update();
  }
}

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  const url = '#' + path;
  const from = snapshot;
  const apply = () => {
    if (opts.replace) history.replaceState(null, '', url);
    else history.pushState(null, '', url);
    notify();
  };
  if (path === from) return;
  transition(depthDir(from, path), apply);
}

export function back(fallback = '/') {
  if (history.length > 1 && document.referrer !== undefined && (history.state !== null || history.length > 2)) history.back();
  else navigate(fallback, { replace: true });
}
