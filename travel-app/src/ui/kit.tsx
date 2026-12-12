import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

/** スクロールされたかどうか（ナビバーの下線表示用） */
export function useScrolled(threshold = 4): boolean {
  const [s, setS] = useState(() => typeof window !== 'undefined' && window.scrollY > threshold);
  useEffect(() => {
    const on = () => setS(window.scrollY > threshold);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [threshold]);
  return s;
}

/**
 * 画面上部の共通ナビゲーションバー（iOS 標準の 44pt 相当）。
 * 左: 戻る / 中央: 画面名＋補足 / 右: 画面固有の操作
 */
export function NavBar({ title, sub, backLabel, onBack, left, right, over }: { title?: ReactNode; sub?: ReactNode; backLabel?: string; onBack?: () => void; left?: ReactNode; right?: ReactNode; over?: boolean }) {
  // over: 大判写真の上に重ねる（写真を過ぎるまでは透明・白文字）
  const scrolled = useScrolled(over ? 180 : 4);
  return (
    <header className={`nav${over ? ' over' : ''}${scrolled ? ' scrolled' : ''}`}>
      <div className="nav-side">
        {left ??
          (onBack && (
            <button className="nav-back" onClick={onBack} aria-label={backLabel ? `${backLabel}へ戻る` : '戻る'}>
              <Icon name="back" stroke={2.25} />
              {backLabel && <span>{backLabel}</span>}
            </button>
          ))}
      </div>
      <div className="nav-title">
        {title && <b>{title}</b>}
        {sub && <small>{sub}</small>}
      </div>
      <div className="nav-side right">{right}</div>
    </header>
  );
}

/** 種類を表す色付きアイコン */
export function Glyph({ icon, color, size, solid, className = '', label }: { icon: IconName; color?: string; size?: 'sm' | 'lg'; solid?: boolean; className?: string; label?: string }) {
  const style = color ? ({ '--c': color } as CSSProperties) : undefined;
  return (
    <span className={`glyph${size ? ' ' + size : ''}${solid ? ' solid' : ''}${color ? '' : ' neutral'}${className ? ' ' + className : ''}`} style={style} aria-hidden={label ? undefined : true} aria-label={label} role={label ? 'img' : undefined}>
      <Icon name={icon} />
    </span>
  );
}

/** セクション見出し（右に「すべて」などの操作） */
export function SectionTitle({ children, action, onAction, id, en }: { children: ReactNode; action?: string; onAction?: () => void; id?: string; en?: string }) {
  return (
    <div className={`section-title${en ? ' has-en' : ''}`} id={id}>
      {en ? (
        <span>
          <em className="eyebrow">{en}</em>
          <span>{children}</span>
        </span>
      ) : (
        <span>{children}</span>
      )}
      {action && onAction && <button onClick={onAction}>{action}</button>}
    </div>
  );
}

/** 状態メッセージ（情報・注意・エラー・完了） */
export function Banner({ kind = 'info', title, children, icon }: { kind?: 'info' | 'warn' | 'danger' | 'ok'; title?: ReactNode; children?: ReactNode; icon?: IconName }) {
  const ic: IconName = icon ?? (kind === 'ok' ? 'checkcircle' : kind === 'info' ? 'info' : 'alert');
  return (
    <div className={`banner ${kind}`} role={kind === 'danger' ? 'alert' : undefined}>
      <Icon name={ic} />
      <div className="grow">
        {title && <b>{title}</b>}
        {children}
      </div>
    </div>
  );
}
