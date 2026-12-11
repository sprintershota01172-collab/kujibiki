/** タイムアウト付き fetch。オフライン時は即座に失敗させる */
export async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = 10000): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('オフラインです');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`通信エラー (${res.status})`);
    return (await res.json()) as T;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('通信がタイムアウトしました');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
