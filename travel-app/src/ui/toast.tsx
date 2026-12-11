import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

interface ToastItem {
  id: number;
  text: string;
  kind: 'info' | 'error';
  action?: { label: string; run: () => void };
}
interface Ctx {
  show: (text: string, opts?: { kind?: 'info' | 'error'; action?: { label: string; run: () => void }; ms?: number }) => void;
}
const ToastCtx = createContext<Ctx>({ show: () => {} });
let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const show = useCallback<Ctx['show']>((text, opts = {}) => {
    const id = ++seq;
    setItems((xs) => [...xs.slice(-2), { id, text, kind: opts.kind ?? 'info', action: opts.action }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), opts.ms ?? (opts.action ? 5000 : 2600));
  }, []);
  return (
    <ToastCtx.Provider value={{ show }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === 'error' ? 'error' : ''}`}>
            <span className="grow">{t.text}</span>
            {t.action && (
              <button
                onClick={() => {
                  t.action!.run();
                  setItems((xs) => xs.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

/** 例外を日本語トーストで表示するためのヘルパー */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message || 'エラーが発生しました';
  return 'エラーが発生しました';
}
