/**
 * 画面の左端から右へスワイプして戻る（iPhone の「戻る」ジェスチャと同じ操作）。
 *
 * - ホーム画面に追加したアプリ（Safari のバーなし）では iOS の戻るジェスチャが使えないため、アプリ側で用意する。
 *   Safari のタブで開いている場合は Safari 自身の戻るジェスチャがあるので何もしない（二重に戻らないように）。
 * - 指に合わせて画面が右へ動き、離した位置・速さで「戻る」か「元に戻す」かを決める。
 * - 戻る先は、その画面の左上にある「＜ 戻る」ボタンと同じ（ボタンを押したのと同じ処理を行う）。
 *   ボタンがない画面（ホームなど）やシート・画像表示が開いているときは反応しない。
 * - 左端 24px から始めた横向きの操作だけを扱うので、日付の帯や地図など横に動かす部品とぶつかりにくい。
 */
import { skipNextTransition } from './router';

const EDGE = 24; // 左端の反応幅（px）
const LOCK = 6; // 縦か横かを決めるまでの移動量（px）
const COMMIT_RATIO = 0.35; // 画面幅のこの割合以上動かしたら戻る
const COMMIT_SPEED = 0.45; // 速く払ったら（px/ms）短くても戻る
// iOS の画面遷移に近い曲線（すっと動き出し、最後はゆっくり止まる）
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

interface Drag {
  x: number;
  y: number;
  locked: boolean | null;
  app?: HTMLElement;
  shade?: HTMLElement;
  back: HTMLElement;
  scrollY: number;
  dx: number;
  samples: { t: number; x: number }[];
  fixed: HTMLElement[];
}

function findBack(): HTMLElement | null {
  if (document.querySelector('.sheet, .viewer, .sheet-backdrop')) return null;
  const b = document.querySelector<HTMLElement>('.app .nav-back');
  if (!b || b.offsetParent === null || (b as HTMLButtonElement).disabled) return null;
  return b;
}

export function swipeBackSupported(): boolean {
  if (typeof window === 'undefined' || !('ontouchstart' in window)) return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iP(hone|ad|od)/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true;
  return !ios || standalone;
}

let installed = false;

export function installSwipeBack() {
  if (installed || !swipeBackSupported()) return;
  installed = true;
  let d: Drag | null = null;
  let busy = false;

  const begin = (g: Drag) => {
    const app = document.querySelector<HTMLElement>('.app');
    if (!app) return false;
    g.scrollY = window.scrollY;
    // 画面を「端末の画面と同じ大きさの箱」に固定してから動かす。
    // こうすると、下のタブバーや右下の＋ボタン（画面に固定された部品）も一緒に自然に動く
    app.classList.add('swiping');
    app.scrollTop = g.scrollY;
    // 画面に固定された部品（タブバー・＋ボタンなど）は、箱の中のスクロール分だけずれるので戻しておく
    g.fixed = [];
    for (const el of app.querySelectorAll<HTMLElement>(':scope > *, :scope > * > *, :scope > * > * > *, :scope > * > * > * > *')) {
      if (getComputedStyle(el).position === 'fixed') {
        el.style.translate = `0 ${app.scrollTop}px`;
        g.fixed.push(el);
      }
    }
    const shade = document.createElement('div');
    shade.className = 'swipe-shade';
    document.body.appendChild(shade);
    g.app = app;
    g.shade = shade;
    return true;
  };

  const render = (g: Drag, dx: number) => {
    const w = window.innerWidth;
    g.app!.style.transform = `translate3d(${dx}px,0,0)`;
    g.shade!.style.opacity = String(0.16 * (1 - Math.min(1, dx / w)));
  };

  const cleanup = (g: Drag, restoreScroll: boolean) => {
    const app = g.app!;
    for (const el of g.fixed) el.style.translate = '';
    app.classList.remove('swiping');
    app.style.transition = '';
    app.style.transform = '';
    g.shade?.remove();
    if (restoreScroll) window.scrollTo(0, g.scrollY);
  };

  const animateTo = (g: Drag, x: number, ms: number) =>
    new Promise<void>((resolve) => {
      const app = g.app!;
      app.style.transition = `transform ${ms}ms ${EASE}`;
      g.shade!.style.transition = `opacity ${ms}ms ${EASE}`;
      requestAnimationFrame(() => {
        render(g, x);
        setTimeout(resolve, ms + 20);
      });
    });

  const finish = async (g: Drag) => {
    const w = window.innerWidth;
    const s = g.samples;
    const a = s[Math.max(0, s.length - 4)];
    const b = s[s.length - 1];
    const v = a && b && b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
    const commit = g.dx > w * COMMIT_RATIO || (v > COMMIT_SPEED && g.dx > 30);
    busy = true;
    try {
      if (!commit) {
        await animateTo(g, 0, 340);
        cleanup(g, true);
        return;
      }
      // 指を離した速さを引き継いで、残りの距離を滑らかに動かす
      await animateTo(g, w, Math.max(180, Math.min(340, ((w - g.dx) / Math.max(v, 0.9)) * 1.6) | 0));
      const before = location.hash;
      skipNextTransition();
      g.back.click();
      // 新しい画面が描かれるのを待つ
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (location.hash === before) {
        // 戻れなかった（確認ダイアログで取り消した等）→ 元の位置へ
        skipNextTransition(false);
        await animateTo(g, 0, 340);
        cleanup(g, true);
        return;
      }
      cleanup(g, false);
      window.scrollTo(0, 0);
      // 戻った先の画面は、少し左から滑らかに現れる（iOS の戻る動きに近づける）
      g.app!.animate?.([{ transform: 'translate3d(-24%,0,0)', opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: EASE });
    } finally {
      busy = false;
    }
  };

  window.addEventListener(
    'touchstart',
    (e) => {
      if (busy || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX > EDGE) return;
      const back = findBack();
      if (!back) return;
      d = { x: t.clientX, y: t.clientY, locked: null, back, scrollY: 0, dx: 0, samples: [{ t: e.timeStamp, x: t.clientX }], fixed: [] };
    },
    { passive: true },
  );

  window.addEventListener(
    'touchmove',
    (e) => {
      if (!d) return;
      if (e.touches.length !== 1) {
        if (d.locked) void finish(d);
        d = null;
        return;
      }
      const t = e.touches[0];
      const dx = t.clientX - d.x;
      const dy = t.clientY - d.y;
      if (d.locked === null) {
        if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
        if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.2 && begin(d)) d.locked = true;
        else {
          d = null;
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      d.dx = Math.max(0, dx);
      d.samples.push({ t: e.timeStamp, x: t.clientX });
      if (d.samples.length > 8) d.samples.shift();
      render(d, d.dx);
    },
    { passive: false },
  );

  const end = () => {
    const g = d;
    d = null;
    if (g?.locked) void finish(g);
  };
  window.addEventListener('touchend', end, { passive: true });
  window.addEventListener('touchcancel', end, { passive: true });
}
