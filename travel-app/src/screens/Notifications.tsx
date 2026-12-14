import { useEffect, useState } from 'react';
import { fmtDateTime } from '../lib/dates';
import { getKV, setKV } from '../lib/db';
import { shareOrDownload } from '../lib/files';
import { getPrefs, notificationSupported, remindersForTrip, requestPermission } from '../lib/notifier';
import { buildIcs, REMINDER_LABEL, type NotifyPrefs, type Reminder, type ReminderType } from '../lib/reminders';
import { Empty, Toggle, ToggleRow } from '../ui/form';
import { Icon, type IconName } from '../ui/Icon';
import { errorText, useToast } from '../ui/toast';
import { ScreenWrap, useTripCtx } from './TripShell';
import { Glyph } from '../ui/kit';

const LEADS = [10, 15, 30, 60, 90, 120, 180, 240, 1440];
const leadLabel = (m: number) => (m >= 1440 ? `${m / 1440}日前` : m >= 60 ? `${m / 60}時間前` : `${m}分前`);
const ICON: Record<ReminderType, [IconName, string]> = { departure: ['suitcase', '#18966E'], flight: ['plane', '#5652D6'], checkin: ['bed', '#EE6A4D'], plan: ['pin', '#C24F9A'], packing: ['checklist', '#2F86C9'], booking: ['note', '#D9A21F'] };
/** 通知タイトル先頭の絵文字（端末通知用）は画面上では表示しない */
const plainTitle = (t: string) => t.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '');

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export default function Notifications({ embedded = false }: { embedded?: boolean }) {
  const { trip } = useTripCtx();
  const toast = useToast();
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);
  const [system, setSystem] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>(notificationSupported() ? Notification.permission : 'unsupported');
  const [list, setList] = useState<Reminder[]>([]);

  const reload = async () => setList(await remindersForTrip(trip.id));
  useEffect(() => {
    void getPrefs().then(setPrefs);
    void getKV<boolean>('systemNotify', true).then(setSystem);
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id, trip.updatedAt]);

  const update = async (t: ReminderType, p: Partial<NotifyPrefs[ReminderType]>) => {
    if (!prefs) return;
    const next = { ...prefs, [t]: { ...prefs[t], ...p } };
    setPrefs(next);
    await setKV('notifyPrefs', next);
    await reload();
  };

  const ask = async () => {
    const r = await requestPermission();
    setPerm(r);
    if (r === 'granted') toast.show('通知を許可しました');
    else if (r === 'denied') toast.show('通知が拒否されています。端末の設定から許可してください', { kind: 'error' });
  };

  const test = async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const opts = { body: 'タビからの通知はこのように表示されます', icon: 'icons/icon-192.png' };
      if (reg) await reg.showNotification('テスト通知', opts);
      else new Notification('テスト通知', opts);
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    }
  };

  const exportIcs = async () => {
    const upcoming = list.filter((r) => r.at > Date.now() - 86400000);
    if (upcoming.length === 0) return toast.show('書き出せる通知がありません', { kind: 'error' });
    const ics = buildIcs(trip, upcoming);
    const r = await shareOrDownload(new Blob([ics], { type: 'text/calendar' }), `${trip.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'trip'}.ics`);
    if (r !== 'cancelled') toast.show('カレンダーファイルを書き出しました。開いて「すべて追加」してください');
  };

  const now = Date.now();
  const upcoming = list.filter((r) => r.at >= now).sort((a, b) => a.at - b.at);

  return (
    <ScreenWrap embedded={embedded} title="通知">

      <div className="section-title" style={{ marginTop: 8 }}>確実に通知を受け取る</div>
      <div className="card">
        <p style={{ margin: '0 0 10px', lineHeight: 1.55, fontSize: 12 }}>
          カレンダーに登録すると、アプリを閉じていても<b>iPhoneのカレンダーが通知</b>します（予定を変えたら再度書き出し）。
        </p>
        <button className="btn" onClick={exportIcs}>
          <Icon name="calendar" /> カレンダーに追加（.ics）
        </button>
      </div>

      <div className="section-title">アプリの通知</div>
      <div className="list">
        {perm === 'unsupported' ? (
          <div className="row">
            <div className="grow sub">
              {isIOS() && !isStandalone()
                ? 'iPhoneでは、Safariの共有ボタン →「ホーム画面に追加」から開くと通知を使えます（iOS 16.4以降）。'
                : 'このブラウザは通知に対応していません。カレンダー連携をご利用ください。'}
            </div>
          </div>
        ) : perm !== 'granted' ? (
          <button className="row" onClick={ask}>
            <Glyph icon="bell" color="#5652D6" />
            <div className="grow">
              <div className="label" style={{ color: 'var(--accent)' }}>通知を許可する</div>
              <div className="sub">{perm === 'denied' ? '拒否されています。端末の設定 → 通知 から許可してください' : 'アプリを開いている間・バックグラウンド復帰時に通知します'}</div>
            </div>
          </button>
        ) : (
          <>
            <ToggleRow label="端末の通知を使う" sub="オフの場合はアプリ内のお知らせのみ" checked={system} onChange={(v) => { setSystem(v); void setKV('systemNotify', v); }} />
            <button className="row" onClick={test}>
              <span className="label" style={{ color: 'var(--accent)' }}>テスト通知を送る</span>
            </button>
          </>
        )}
      </div>
      <p className="list-footer">アプリを完全に閉じている間はカレンダー連携で通知されます。起動時に見逃した通知（12時間以内）もお知らせします。</p>

      <div className="section-title">通知の種類</div>
      <div className="list">
        {prefs &&
          (Object.keys(REMINDER_LABEL) as ReminderType[]).map((t) => (
            <div key={t} className="row" style={{ flexWrap: 'wrap' }}>
              <Glyph icon={ICON[t][0]} color={ICON[t][1]} />
              <div className="grow">
                <div className="label">{REMINDER_LABEL[t].label}</div>
                <div className="sub">{REMINDER_LABEL[t].desc}</div>
              </div>
              {REMINDER_LABEL[t].lead && prefs[t].on && (
                <select className="select" style={{ width: 'auto', minHeight: 34, fontSize: 14, padding: '6px 30px 6px 10px' }} aria-label={`${REMINDER_LABEL[t].label}の通知タイミング`} value={prefs[t].leadMin} onChange={(e) => void update(t, { leadMin: Number(e.target.value) })}>
                  {LEADS.map((m) => <option key={m} value={m}>{leadLabel(m)}</option>)}
                </select>
              )}
              <Toggle checked={prefs[t].on} label={REMINDER_LABEL[t].label} onChange={(v) => void update(t, { on: v })} />
            </div>
          ))}
      </div>
      <p className="list-footer">通知の設定はこの端末のすべての旅行に適用されます。</p>

      <div className="section-title">予定されている通知（{upcoming.length}）</div>
      {upcoming.length === 0 ? (
        <div className="card"><Empty icon="bell" title="予定されている通知はありません" text="フライト・ホテル・時刻つきの予定を登録すると表示されます。" /></div>
      ) : (
        <div className="list">
          {upcoming.slice(0, showAll ? 50 : 3).map((r) => (
            <div key={r.id} className="row">
              <Glyph icon={ICON[r.type][0]} color={ICON[r.type][1]} />
              <div className="grow">
                <div className="label">{plainTitle(r.title)}</div>
                <div className="sub">{fmtDateTime(r.at)}（この端末の時刻）· {r.body}</div>
              </div>
            </div>
          ))}
          {!showAll && upcoming.length > 3 && (
            <button className="row" onClick={() => setShowAll(true)}>
              <span className="label" style={{ color: 'var(--accent)' }}>すべて表示（ほか{upcoming.length - 3}件）</span>
            </button>
          )}
        </div>
      )}
    </ScreenWrap>
  );
}
