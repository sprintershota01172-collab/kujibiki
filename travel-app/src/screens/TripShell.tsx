import { createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { cloudEnabled } from '../lib/config';
import { db } from '../lib/db';
import { deleteTrip, restoreRecord } from '../lib/repo';
import { getSyncStatus, subscribeSync, syncVersion, watchTrip } from '../lib/sync/manager';
import type { Trip } from '../lib/types';
import { Empty } from '../ui/form';
import { useTrip } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { navigate } from '../ui/router';
import { Sheet } from '../ui/Sheet';
import { errorText, useToast } from '../ui/toast';
import { useSyncExternalStore } from 'react';
import { Dashboard } from './Dashboard';
import { TripForm } from './TripForm';

const Schedule = lazy(() => import('./Schedule'));
const MapScreen = lazy(() => import('./MapScreen'));
const Bookings = lazy(() => import('./Bookings'));
const Budget = lazy(() => import('./Budget'));
const Packing = lazy(() => import('./Packing'));
const Documents = lazy(() => import('./Documents'));
const Share = lazy(() => import('./Share'));
const Assistant = lazy(() => import('./Assistant'));
const Journal = lazy(() => import('./Journal'));
const Notifications = lazy(() => import('./Notifications'));

interface TripCtxValue {
  trip: Trip;
  readOnly: boolean;
}
const TripCtx = createContext<TripCtxValue | null>(null);
export function useTripCtx(): TripCtxValue {
  const v = useContext(TripCtx);
  if (!v) throw new Error('TripCtx missing');
  return v;
}

const TABS: { key: string; label: string; icon: IconName }[] = [
  { key: '', label: '概要', icon: 'home' },
  { key: 'schedule', label: '予定', icon: 'calendar' },
  { key: 'map', label: '地図', icon: 'map' },
  { key: 'bookings', label: '予約', icon: 'ticket' },
  { key: 'budget', label: 'お金', icon: 'wallet' },
];

export const MORE: { key: string; label: string; emoji: string; desc: string }[] = [
  { key: 'packing', label: '持ち物・準備', emoji: '🧳', desc: 'チェックリストとやること' },
  { key: 'docs', label: '書類', emoji: '🗂️', desc: 'パスポート・eチケット・保険' },
  { key: 'ai', label: 'AIアシスタント', emoji: '✨', desc: '日程案・スポット提案・質問' },
  { key: 'journal', label: '旅の記録', emoji: '📔', desc: '写真・感想・お気に入り' },
  { key: 'share', label: '共有・メンバー', emoji: '👥', desc: '招待・同期・書き出し' },
  { key: 'notify', label: '通知', emoji: '🔔', desc: 'リマインダー・カレンダー連携' },
];

export function TripHeader({ title, right, backTo }: { title?: string; right?: ReactNode; backTo?: string }) {
  const { trip } = useTripCtx();
  return (
    <div className="topbar">
      <button className="icon-btn" aria-label="戻る" onClick={() => navigate(backTo ?? `/t/${trip.id}`)}>
        <Icon name="back" />
      </button>
      <div className="title-sm">{title ?? ''}</div>
      {right ?? <div style={{ width: 44 }} />}
    </div>
  );
}

export function SyncBadge() {
  const { trip } = useTripCtx();
  useSyncExternalStore(subscribeSync, syncVersion);
  if (!cloudEnabled || trip._shared !== 1) return null;
  const s = getSyncStatus(trip.id);
  const map: Record<string, [string, string]> = {
    idle: ['ok', '同期済み'],
    syncing: ['accent', '同期中…'],
    error: ['danger', '同期エラー'],
    offline: ['warn', `オフライン${s.pending ? `・未送信${s.pending}` : ''}`],
    'signed-out': ['warn', '未ログイン'],
  };
  const [cls, text] = map[s.state];
  return (
    <button className={`badge ${cls}`} onClick={() => navigate(`/t/${trip.id}/share`)} title={s.error ?? undefined}>
      <Icon name="sync" size={12} /> {text}
    </button>
  );
}

function MoreSheet({ trip, onClose, onEdit }: { trip: Trip; onClose: () => void; onEdit: () => void }) {
  const toast = useToast();
  return (
    <Sheet title={trip.name} onClose={onClose}>
      <div className="list">
        {MORE.map((m) => (
          <button
            key={m.key}
            className="row indent"
            onClick={() => {
              onClose();
              navigate(`/t/${trip.id}/${m.key}`);
            }}
          >
            <span className="row-icon" style={{ background: 'var(--fill2)' }}>{m.emoji}</span>
            <div className="grow">
              <div className="label">{m.label}</div>
              <div className="sub">{m.desc}</div>
            </div>
            <span className="chev"><Icon name="chev" /></span>
          </button>
        ))}
      </div>
      <div className="list" style={{ marginTop: 16 }}>
        <button className="row" onClick={onEdit}>
          <div className="grow label">旅行の基本情報を編集</div>
          <span className="chev"><Icon name="chev" /></span>
        </button>
        <button className="row" onClick={() => navigate('/')}>
          <div className="grow label">旅行一覧に戻る</div>
          <span className="chev"><Icon name="chev" /></span>
        </button>
        <button
          className="row"
          style={{ color: 'var(--danger)' }}
          onClick={async () => {
            const msg = trip._shared === 1 ? `「${trip.name}」を削除しますか？共有メンバー全員の端末からも削除されます。` : `「${trip.name}」を削除しますか？`;
            if (!window.confirm(msg)) return;
            try {
              await deleteTrip(trip.id);
              onClose();
              navigate('/');
              toast.show('旅行を削除しました', { action: { label: '元に戻す', run: () => void restoreTripDeep(trip.id) } });
            } catch (e) {
              toast.show(errorText(e), { kind: 'error' });
            }
          }}
        >
          <div className="grow label">旅行を削除</div>
        </button>
      </div>
    </Sheet>
  );
}

async function restoreTripDeep(tripId: string) {
  const now = Date.now();
  const since = now - 60_000;
  const tables = ['plans', 'flights', 'hotels', 'expenses', 'packing', 'tasks', 'docs', 'journal', 'attachments'] as const;
  for (const name of tables) {
    const t = db[name] as unknown as import('dexie').Table<{ deleted: number; updatedAt: number; tripId: string }, string>;
    await t.where('tripId').equals(tripId).filter((r) => r.deleted === 1 && r.updatedAt >= since).modify({ deleted: 0, _dirty: 1, updatedAt: now } as never);
  }
  await restoreRecord('trips', tripId);
  navigate(`/t/${tripId}`);
}

export function TripShell({ tripId, tab }: { tripId: string; tab: string }) {
  const trip = useTrip(tripId);
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let stop = () => {};
    if (trip?._shared === 1) void watchTrip(tripId).then((s) => (stop = s));
    return () => stop();
  }, [tripId, trip?._shared]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  if (trip === undefined) return null;
  if (trip === null)
    return (
      <div className="screen no-tab">
        <Empty emoji="🗺️" title="旅行が見つかりません" text="削除されたか、この端末にまだ同期されていません。">
          <button className="btn" onClick={() => navigate('/')}>
            旅行一覧へ
          </button>
        </Empty>
      </div>
    );

  const readOnly = trip._shared === 1 && trip._role === 'viewer';
  const isTab = TABS.some((t) => t.key === tab);
  let content: ReactNode;
  switch (tab) {
    case '':
      content = <Dashboard onMore={() => setMore(true)} />;
      break;
    case 'schedule':
      content = <Schedule />;
      break;
    case 'map':
      content = <MapScreen />;
      break;
    case 'bookings':
      content = <Bookings />;
      break;
    case 'budget':
      content = <Budget />;
      break;
    case 'packing':
      content = <Packing />;
      break;
    case 'docs':
      content = <Documents />;
      break;
    case 'share':
      content = <Share />;
      break;
    case 'ai':
      content = <Assistant />;
      break;
    case 'journal':
      content = <Journal />;
      break;
    case 'notify':
      content = <Notifications />;
      break;
    default:
      content = <Empty emoji="🤔" title="ページが見つかりません" />;
  }

  return (
    <TripCtx.Provider value={{ trip, readOnly }}>
      <Suspense fallback={<div className="screen"><div className="skeleton" style={{ height: 220, marginTop: 56 }} /></div>}>{content}</Suspense>
      {(isTab || tab === 'packing' || tab === 'docs' || tab === 'journal') && (
        <div className="tabbar">
          <nav aria-label="旅行メニュー">
            {TABS.map((t) => (
              <a key={t.key} href={`#/t/${trip.id}${t.key ? '/' + t.key : ''}`} className={tab === t.key ? 'on' : ''} aria-current={tab === t.key ? 'page' : undefined}>
                <Icon name={t.icon} />
                {t.label}
              </a>
            ))}
          </nav>
        </div>
      )}
      {more && <MoreSheet trip={trip} onClose={() => setMore(false)} onEdit={() => { setMore(false); setEditing(true); }} />}
      {editing && <TripForm trip={trip} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      <TripMenuBridge onOpen={() => setMore(true)} onEdit={() => setEditing(true)} />
    </TripCtx.Provider>
  );
}

/** 各画面の「…」ボタンからメニューを開くためのイベント */
export const OPEN_MORE = 'tabiori-open-more';
export const OPEN_EDIT = 'tabiori-open-edit';
function TripMenuBridge({ onOpen, onEdit }: { onOpen: () => void; onEdit: () => void }) {
  useEffect(() => {
    window.addEventListener(OPEN_MORE, onOpen);
    window.addEventListener(OPEN_EDIT, onEdit);
    return () => {
      window.removeEventListener(OPEN_MORE, onOpen);
      window.removeEventListener(OPEN_EDIT, onEdit);
    };
  }, [onOpen, onEdit]);
  return null;
}
export function openTripEdit() {
  window.dispatchEvent(new Event(OPEN_EDIT));
}
export function MoreButton() {
  return (
    <button className="icon-btn filled" aria-label="メニュー" onClick={() => window.dispatchEvent(new Event(OPEN_MORE))}>
      <Icon name="more" />
    </button>
  );
}
