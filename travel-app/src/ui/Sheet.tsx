import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  title?: string;
  onClose: () => void;
  children: ReactNode;
  /** 右上のボタン（保存など） */
  action?: ReactNode;
  /** 左上（既定は「キャンセル」/「閉じる」） */
  leftLabel?: string;
  full?: boolean;
  /** 入力中は下スワイプ・背景タップで閉じる前に確認する */
  dirty?: boolean;
  /** 外から閉じる（アニメーション付き）ための参照 */
  api?: { current: { close: (force?: boolean) => void } | null };
  className?: string;
}

/** iOS風のボトムシート。下スワイプ・背景タップ・Escで閉じる */
export function Sheet({ title, onClose, children, action, leftLabel = action ? 'キャンセル' : '閉じる', full, dirty, api, className }: Props) {
  const [closing, setClosing] = useState(false);
  // 下へ引っぱる操作は React の再描画を通さず、要素の位置を直接動かす（指に吸いつくように滑らかに）
  const drag = useRef<{ y: number; dy: number; samples: { t: number; y: number }[] } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const setOffset = (dy: number, animate: boolean) => {
    const el = ref.current;
    const bd = backdrop.current;
    if (!el) return;
    const t = animate ? `transform 0.42s var(--ios)` : 'none';
    el.style.transition = t;
    el.style.transform = dy ? `translateY(${dy}px)` : '';
    if (bd) {
      bd.style.transition = animate ? 'opacity 0.42s var(--ios)' : 'none';
      bd.style.opacity = dy ? String(Math.max(0, 1 - dy / Math.max(1, el.offsetHeight))) : '';
    }
  };

  // dirty は ref で参照する。effect の依存に入れると、最初の1文字で dirty が変わった瞬間に
  // effect が再実行され、シート本体へ focus() → 入力欄のフォーカスが外れてキーボードが閉じていた。
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const close = (force = false) => {
    if (!force && dirtyRef.current && !window.confirm('入力中の内容は保存されません。閉じますか？')) {
      setOffset(0, true);
      return;
    }
    // 引っぱっていた位置から、そのまま下へ滑らかに閉じる
    const el = ref.current;
    if (el) {
      el.style.transition = '';
      if (backdrop.current) backdrop.current.style.transition = '';
    }
    setClosing(true);
    setTimeout(() => onCloseRef.current(), 300);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  if (api) api.current = { close: (force = false) => closeRef.current(force) };

  // 開いたときに一度だけ実行（フォーカス移動・背景スクロール固定・Esc）
  useEffect(() => {
    // 重なったシート（日時の選択など）では一番上のシートだけが Esc に反応する
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const sheets = document.querySelectorAll('.sheet');
      if (sheets[sheets.length - 1] === ref.current) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // すでにシート内の入力欄にフォーカスがある場合は奪わない
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  // iPhone のキーボード対策: 表示領域（visualViewport）に合わせてシートの下端と高さを調整し、
  // フォーカスした入力欄をシート内で見える位置までスクロールする
  useEffect(() => {
    const vv = window.visualViewport;
    const el = ref.current;
    if (!vv || !el) return;
    const fit = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      el.style.setProperty('--kb', `${kb}px`);
      el.style.setProperty('--vvh', `${vv.height}px`);
      el.classList.toggle('kb-open', kb > 80);
    };
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (!/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      setTimeout(() => t.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 320);
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    el.addEventListener('focusin', onFocus);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
      el.removeEventListener('focusin', onFocus);
    };
  }, []);

  const onDown = (e: React.PointerEvent) => {
    drag.current = { y: e.clientY, dy: 0, samples: [{ t: e.timeStamp, y: e.clientY }] };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const raw = e.clientY - g.y;
    // 上へ引っぱったときは少しだけ伸びる（ゴムのような抵抗）
    g.dy = raw >= 0 ? raw : -Math.min(14, Math.sqrt(-raw) * 1.6);
    g.samples.push({ t: e.timeStamp, y: e.clientY });
    if (g.samples.length > 6) g.samples.shift();
    setOffset(g.dy, false);
  };
  const onUp = () => {
    const g = drag.current;
    if (!g) return;
    drag.current = null;
    const a = g.samples[0];
    const b = g.samples[g.samples.length - 1];
    const v = b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0; // px/ms（下向きが正）
    if (g.dy > 110 || (v > 0.55 && g.dy > 24)) close();
    else setOffset(0, true);
  };

  return createPortal(
    <>
      <div ref={backdrop} className={`sheet-backdrop${closing ? ' closing' : ''}`} onClick={() => close()} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`sheet${full ? ' full' : ''}${closing ? ' closing' : ''}${className ? ' ' + className : ''}`}
      >
        <div className="sheet-grab" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
        <div className="sheet-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div className="side">
            <button className="text-btn" onPointerDown={(e) => e.stopPropagation()} onClick={() => close()}>
              {leftLabel}
            </button>
          </div>
          <h2>{title}</h2>
          <div className="side right" onPointerDown={(e) => e.stopPropagation()}>
            {action}
          </div>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </>,
    document.body,
  );
}
