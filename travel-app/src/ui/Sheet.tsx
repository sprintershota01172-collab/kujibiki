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
}

/** iOS風のボトムシート。下スワイプ・背景タップ・Escで閉じる */
export function Sheet({ title, onClose, children, action, leftLabel = action ? 'キャンセル' : '閉じる', full, dirty }: Props) {
  const [closing, setClosing] = useState(false);
  const [dy, setDy] = useState(0);
  const start = useRef<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const close = (force = false) => {
    if (!force && dirty && !window.confirm('入力中の内容は保存されません。閉じますか？')) {
      setDy(0);
      return;
    }
    setClosing(true);
    setTimeout(onClose, 220);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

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
        className={`sheet${full ? ' full' : ''}${closing ? ' closing' : ''}`}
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
