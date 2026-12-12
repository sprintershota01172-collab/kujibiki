/** アプリの更新（ホーム画面に追加したPWAが古い版のまま残らないようにする） */
import { BUILD_ID } from './config';

/** 公開中の最新版の版番号。取得できなければ null（オフラインなど） */
export async function latestBuild(): Promise<string | null> {
  try {
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = (await r.json()) as { build?: unknown };
    return typeof j.build === 'string' ? j.build : null;
  } catch {
    return null;
  }
}

export async function isOutdated(): Promise<boolean> {
  if (BUILD_ID === 'dev') return false;
  const latest = await latestBuild();
  return latest !== null && latest !== BUILD_ID;
}

/**
 * 最新版に入れ替えて再読み込みする。
 * 消すのはアプリ本体のキャッシュ（Service Worker と Cache Storage）だけで、旅行データ（IndexedDB）には触れない。
 * 地図タイルと書体のキャッシュは残す。
 */
export async function forceUpdate(latest?: string | null): Promise<void> {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !/fonts-jp|map-tiles|place-photos/.test(k)).map((k) => caches.delete(k)));
    }
  } catch {
    /* 失敗しても再読み込みはする */
  }
  // ブラウザ・配信側のキャッシュに残った古いページを避けるため、版番号つきのURLで開き直す
  const v = encodeURIComponent(latest || String(Date.now()));
  location.replace(`${location.pathname}?v=${v}${location.hash}`);
}

/**
 * 新しい版が公開されていたら自動で入れ替える。
 * 入力中（シートを開いている・文字入力中）は待つ。同じ版への入れ替えは1回だけ（配信側の反映待ちで繰り返さない）。
 */
export async function autoUpdateIfOutdated(): Promise<void> {
  if (BUILD_ID === 'dev' || !navigator.onLine) return;
  const latest = await latestBuild();
  if (!latest || latest === BUILD_ID) return;
  if (document.querySelector('.sheet, input:focus, textarea:focus, select:focus')) return;
  try {
    if (sessionStorage.getItem('tabi-updated-to') === latest) return;
    sessionStorage.setItem('tabi-updated-to', latest);
  } catch {
    return;
  }
  await forceUpdate(latest);
}
