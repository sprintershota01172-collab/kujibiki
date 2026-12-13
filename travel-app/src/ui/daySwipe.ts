/**
 * 横スワイプで日付を移動する（旅程・概要の一日の予定）。
 * 指に合わせて中身が横に動き、離すと次／前の日へ切り替わる（端では少しだけ伸びて戻る）。
 * トラックパッドやマウスの横スクロールでも移動できる。
 */
import { useEffect, useRef, type RefObject } from 'react';

const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const LOCK = 8; // 縦横どちらの操作か決めるまでの移動量
const EDGE = 28; // 画面左端は「スワイプで戻る」に任せる
const IGNORE = '.handle, .chips, .day-strip, .ov-days, a, input, textarea, select, [data-no-swipe]';

export interface DaySwipeOpts {
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  /** 指に合わせて動かす要素（省略時は最初の子要素） */
  target?: string;
}

export function useDaySwipe(ref: RefObject<HTMLElement | null>, opts: DaySwipeOpts) {
  const o = useRef(opts);
  o.current = opts;

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    let g: { x: number; y: number; t: number; dx: number; lock: '' | 'x' | 'y'; el: HTMLElement | null; lastX: number; lastT: number; v: number } | null = null;
    const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const target = () => (o.current.target ? host.querySelector<HTMLElement>(o.current.target) : (host.firstElementChild as HTMLElement | null));

    const setX = (el: HTMLElement, dx: number, animate = false) => {
      const w = host.clientWidth || 1;
      el.style.transition = animate ? `transform 0.32s ${EASE}, opacity 0.32s ${EASE}` : 'none';
      el.style.transform = dx ? `translate3d(${dx}px,0,0)` : '';
      el.style.opacity = dx ? String(1 - Math.min(0.5, (Math.abs(dx) / w) * 0.6)) : '';
    };

    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return (g = null);
      const t = e.touches[0];
      const el = e.target as HTMLElement;
      if (t.clientX < EDGE || (el.closest(IGNORE) && !el.closest('.it-go')) || document.querySelector('.it-row.dragging, .sheet')) return (g = null);
      g = { x: t.clientX, y: t.clientY, t: Date.now(), dx: 0, lock: '', el: target(), lastX: t.clientX, lastT: Date.now(), v: 0 };
    };
    const move = (e: TouchEvent) => {
      if (!g) return;
      const t = e.touches[0];
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (!g.lock) {
        if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
        g.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      }
      if (g.lock !== 'x') return;
      if (document.querySelector('.it-row.dragging')) return cancel();
      e.preventDefault();
      const now = Date.now();
      g.v = (t.clientX - g.lastX) / Math.max(1, now - g.lastT);
      g.lastX = t.clientX;
      g.lastT = now;
      const blocked = (dx < 0 && !o.current.canNext) || (dx > 0 && !o.current.canPrev);
      g.dx = blocked ? Math.sign(dx) * Math.min(40, Math.sqrt(Math.abs(dx)) * 3) : dx;
      if (g.el && !reduce()) setX(g.el, g.dx);
    };
    const cancel = () => {
      if (g?.el) setX(g.el, 0, true);
      g = null;
    };
    const end = () => {
      if (!g || g.lock !== 'x') return (g = null);
      const { dx, v, el } = g;
      g = null;
      const w = host.clientWidth || 1;
      const next = dx < 0;
      const allowed = next ? o.current.canNext : o.current.canPrev;
      const commit = allowed && (Math.abs(dx) > w * 0.22 || (Math.abs(v) > 0.4 && Math.abs(dx) > 30 && Math.sign(v) === Math.sign(dx)));
      if (!commit) {
        if (el) setX(el, 0, true);
        return;
      }
      const go = () => (next ? o.current.onNext() : o.current.onPrev());
      if (!el || reduce()) return go();
      el.style.transition = `transform 0.16s ${EASE}, opacity 0.16s ${EASE}`;
      el.style.transform = `translate3d(${next ? -w * 0.5 : w * 0.5}px,0,0)`;
      el.style.opacity = '0';
      window.setTimeout(go, 120);
    };

    // トラックパッド・マウスの横スクロール
    let acc = 0;
    let cool = 0;
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      const now = Date.now();
      if (now < cool) return;
      acc += e.deltaX;
      if (Math.abs(acc) < 60) return;
      const next = acc > 0;
      acc = 0;
      cool = now + 450;
      if (next && o.current.canNext) o.current.onNext();
      else if (!next && o.current.canPrev) o.current.onPrev();
    };

    host.addEventListener('touchstart', start, { passive: true });
    host.addEventListener('touchmove', move, { passive: false });
    host.addEventListener('touchend', end);
    host.addEventListener('touchcancel', cancel);
    host.addEventListener('wheel', wheel, { passive: false });
    return () => {
      host.removeEventListener('touchstart', start);
      host.removeEventListener('touchmove', move);
      host.removeEventListener('touchend', end);
      host.removeEventListener('touchcancel', cancel);
      host.removeEventListener('wheel', wheel);
    };
  }, [ref]);
}
