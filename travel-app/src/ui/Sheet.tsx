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
  const [dy, setDy] = useState(0);
  const start = useRef<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // dirty は ref で参照する。effect の依存に入れると、最初の1文字で dirty が変わった瞬間に
  // effect が再実行され、シート本体へ focus() → 入力欄のフォーカスが外れてキーボードが閉じていた。
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const close = (force = false) => {
    if (!force && dirtyRef.current && !window.confirm('入力中の内容は保存されません。閉じますか？')) {
      setDy(0);
      return;
    }
    setClosing(true);
    setTimeout(() => onCloseRef.current(), 220);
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
    start.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (start.current === null) return;
    setDy(Math.max(0, e.clientY - start.current));
  };
  const onUp = () => {
    if (start.current === null) return;
    start.current = null;
    if (dy > 110) close();
    else setDy(0);
  };

  return createPortal(
    <>
      <div className={`sheet-backdrop${closing ? ' closing' : ''}`} onClick={() => close()} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`sheet${full ? ' full' : ''}${closing ? ' closing' : ''}${className ? ' ' + className : ''}`}
        style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}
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
