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
 * 入力中（シートを開いている・文字入力中）は待つ。
 * 同じ版への入れ替えは 2 分以上あけて最大 3 回まで（配信側の反映待ちで延々と繰り返さない）。
 * それでも古いままなら、画面上部の「新しい版があります」から手動で更新できる。
 */
export async function autoUpdateIfOutdated(): Promise<'updating' | 'outdated' | 'current'> {
  if (BUILD_ID === 'dev' || !navigator.onLine) return 'current';
  const latest = await latestBuild();
  if (!latest || latest === BUILD_ID) return 'current';
  if (document.querySelector('.sheet, input:focus, textarea:focus, select:focus')) return 'outdated';
  try {
    const raw = localStorage.getItem('tabi-update-try');
    const t = raw ? (JSON.parse(raw) as { v?: string; n?: number; at?: number }) : {};
    const n = t.v === latest ? (t.n ?? 0) : 0;
    if (t.v === latest && (n >= 3 || Date.now() - (t.at ?? 0) < 120_000)) return 'outdated';
    localStorage.setItem('tabi-update-try', JSON.stringify({ v: latest, n: n + 1, at: Date.now() }));
  } catch {
    return 'outdated';
  }
  await forceUpdate(latest);
  return 'updating';
}

/** 画面に「新しい版があります」を出すための通知（App が受け取る） */
export const OUTDATED_EVENT = 'tabi-outdated';
export async function checkForUpdate(): Promise<void> {
  const r = await autoUpdateIfOutdated();
  if (r === 'outdated') window.dispatchEvent(new Event(OUTDATED_EVENT));
}
