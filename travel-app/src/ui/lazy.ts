import { createElement, lazy, type ComponentType } from 'react';

type Loaded<P> = ComponentType<P>;
const registry: (() => Promise<unknown>)[] = [];

/**
 * React.lazy の代わり。一度読み込んだ画面は Suspense を通さずにそのまま描くので、
 * 画面を切り替えるたびに「読み込み中」が一瞬はさまってガタつくことがない。
 * preloadScreens() で、起動後の空き時間にすべての画面を先読みしておく。
 */
export function lazyScreen<P extends object>(load: () => Promise<{ default: Loaded<P> }>): ComponentType<P> {
  let Comp: Loaded<P> | null = null;
  let promise: Promise<void> | null = null;
  const preload = () =>
    (promise ??= load().then((m) => {
      Comp = m.default;
    }));
  const Lazy = lazy(() => preload().then(() => ({ default: Comp! })));
  registry.push(preload);
  function Screen(props: P) {
    return Comp ? createElement(Comp, props) : createElement(Lazy as unknown as ComponentType<P>, props);
  }
  return Screen;
}

export function preloadScreens() {
  const run = () => registry.forEach((p) => void p().catch(() => undefined));
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 1200);
}
