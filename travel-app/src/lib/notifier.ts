/** 通知の配信。アプリ起動中は時刻になったら通知を出し、起動していなかった間の通知はアプリ内で表示する */
import { db, getKV } from './db';
import { listByTrip, listTrips } from './repo';
import { computeReminders, DEFAULT_PREFS, type NotifyPrefs, type Reminder } from './reminders';
import { addDays, todayIn, deviceTimeZone } from './dates';

export const REMINDER_EVENT = 'tabiori-reminder';
const MISSED_WINDOW = 12 * 3600 * 1000;

export async function getPrefs(): Promise<NotifyPrefs> {
  const p = await getKV<Partial<NotifyPrefs>>('notifyPrefs', {});
  return { ...DEFAULT_PREFS, ...p };
}

export async function remindersForTrip(tripId: string): Promise<Reminder[]> {
  const trip = await db.trips.get(tripId);
  if (!trip || trip.deleted === 1) return [];
  const [plans, flights, hotels, packing, tasks] = await Promise.all([
    listByTrip('plans', tripId),
    listByTrip('flights', tripId),
    listByTrip('hotels', tripId),
    listByTrip('packing', tripId),
    listByTrip('tasks', tripId),
  ]);
  return computeReminders(trip, { plans, flights, hotels, packing, tasks }, await getPrefs());
}

export function notificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationSupported()) return 'unsupported';
  return Notification.requestPermission();
}

async function deliver(r: Reminder, tripId: string) {
  const enabled = await getKV<boolean>('systemNotify', true);
  if (enabled && notificationSupported() && Notification.permission === 'granted') {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const opts: NotificationOptions = { body: r.body, tag: r.id, icon: 'icons/icon-192.png', data: { url: `#/t/${tripId}` } };
      if (reg) await reg.showNotification(r.title, opts);
      else new Notification(r.title, opts);
    } catch {
      /* フォールバックでアプリ内表示 */
    }
  }
  window.dispatchEvent(new CustomEvent(REMINDER_EVENT, { detail: { title: r.title, body: r.body, tripId } }));
}

let running = false;
async function tick() {
  if (running) return;
  running = true;
  try {
    const now = Date.now();
    const today = todayIn(deviceTimeZone(), now);
    const trips = (await listTrips()).filter((t) => t.endDate && t.endDate >= addDays(today, -1) && t.startDate && t.startDate <= addDays(today, 8));
    // 起動していなかった間に過ぎた通知は、まとめて出すと画面を覆うので最新の1件だけ出す
    const due: { r: Reminder; tripId: string }[] = [];
    for (const t of trips) {
      const list = await remindersForTrip(t.id);
      for (const r of list) {
        if (r.at > now || r.at < now - MISSED_WINDOW) continue;
        if (await db.fired.get(r.id)) continue;
        await db.fired.put({ id: r.id, at: now });
        due.push({ r, tripId: t.id });
      }
    }
    const latest = due.sort((a, b) => b.r.at - a.r.at)[0];
    if (latest) await deliver(latest.r, latest.tripId);
  } catch {
    /* 通知の失敗でアプリを止めない */
  } finally {
    running = false;
  }
}

export function startReminderLoop(): () => void {
  const first = setTimeout(tick, 2500);
  const t = setInterval(tick, 60_000);
  const vis = () => document.visibilityState === 'visible' && void tick();
  document.addEventListener('visibilitychange', vis);
  return () => {
    clearTimeout(first);
    clearInterval(t);
    document.removeEventListener('visibilitychange', vis);
  };
}
