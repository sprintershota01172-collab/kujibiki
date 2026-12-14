import { createContext, Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { lazyScreen } from '../ui/lazy';
import { cloudEnabled } from '../lib/config';
import { db } from '../lib/db';
import { deleteTrip, restoreRecord } from '../lib/repo';
import { getSyncStatus, subscribeSync, syncVersion, watchTrip } from '../lib/sync/manager';
import type { Trip } from '../lib/types';
import { Empty, Segmented } from '../ui/form';
import { Glyph, NavBar } from '../ui/kit';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTrip } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { navigate } from '../ui/router';
import { Sheet } from '../ui/Sheet';
import { errorText, useToast } from '../ui/toast';
import { useSyncExternalStore } from 'react';
import { Dashboard } from './Dashboard';
import { TripForm } from './TripForm';

const Schedule = lazyScreen(() => import('./Schedule'));
const MapScreen = lazyScreen(() => import('./MapScreen'));
const Bookings = lazyScreen(() => import('./Bookings'));
const Budget = lazyScreen(() => import('./Budget'));
const Packing = lazyScreen(() => import('./Packing'));
const Documents = lazyScreen(() => import('./Documents'));
const TripSettings = lazyScreen(() => import('./TripSettings'));
const Assistant = lazyScreen(() => import('./Assistant'));
const Journal = lazyScreen(() => import('./Journal'));
const ImportScreen = lazyScreen(() => import('./Import'));
const Spots = lazyScreen(() => import('./Spots'));

/** タブ切り替え時に読み込み表示がちらつかないよう、主要画面を空き時間に先読みしておく */
let prefetched = false;
function prefetchTabs() {
  if (prefetched) return;
  prefetched = true;
  const run = () => {
    void import('./Schedule');
    void import('./Bookings');
    void import('./Budget');
    void import('./Packing');
    void import('../ui/PlaceField');
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 1200);
}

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

const TABS: { key: string; label: string; icon: IconName; also?: string[] }[] = [
  { key: '', label: '概要', icon: 'home', also: ['bookings', 'budget', 'docs', 'journal', 'share', 'notify', 'settings'] },
  { key: 'schedule', label: '予定', icon: 'calendar', also: ['map'] },
];

export const MORE: { key: string; label: string; icon: IconName; desc: string }[] = [
  { key: 'bookings', label: '予約', icon: 'ticket', desc: 'フライト・ホテル・店や観光の予約' },
  { key: 'budget', label: 'お金', icon: 'wallet', desc: '予算・支出・精算' },
  { key: 'spots', label: '行きたい場所', icon: 'landmark', desc: 'スポット・お店のリストと予約状況' },
  { key: 'packing', label: '持ち物・準備', icon: 'checklist', desc: 'チェックリストとやること' },
];

/** 旅行内の各画面の共通ヘッダー（戻る先は既定で概要） */
export function TripHeader({ title, right, backTo, backLabel }: { title?: string; right?: ReactNode; backTo?: string; backLabel?: string }) {
  const { trip } = useTripCtx();
  // どのページからも、右上の「…」でほかの機能へ直接移れる
  return (
    <NavBar
      title={title}
      sub={trip.name}
      backLabel={backLabel ?? '概要'}
      onBack={() => navigate(backTo ?? `/t/${trip.id}`)}
      right={
        <>
          {right}
          <MoreButton />
        </>
      }
    />
  );
}

/** 予定タブ上部の「リスト / 地図」切り替え（地図は同じタブ内の表示モード） */
export function ScheduleViewSwitch({ view }: { view: 'list' | 'map' }) {
  const { trip } = useTripCtx();
  return (
    <div className="view-switch">
      <Segmented
        label="表示"
        value={view}
        onChange={(v) => navigate(`/t/${trip.id}/${v === 'map' ? 'map' : 'schedule'}`, { replace: true })}
        options={[
          { value: 'list', label: 'リスト' },
          { value: 'map', label: '地図' },
        ]}
      />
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
    syncing: ['accent', '同期中'],
    error: ['danger', '同期エラー'],
    offline: ['warn', `オフライン${s.pending ? `・未送信${s.pending}` : ''}`],
    'signed-out': ['warn', '未ログイン'],
  };
  const [cls, text] = map[s.state];
  return (
    <button className={`badge ${cls}`} onClick={() => navigate(`/t/${trip.id}/share`)} title={s.error ?? undefined} aria-label={`同期状態: ${text}`}>
      {s.state === 'syncing' ? <Icon name="sync" /> : <span className={`dot-status ${cls}`} />} {text}
    </button>
  );
}

function MoreSheet({ trip, onClose, onEdit }: { trip: Trip; onClose: () => void; onEdit: () => void }) {
  const toast = useToast();
  return (
    <Sheet title="その他" onClose={onClose}>
      <div className="menu-grid">
        {MORE.map((m) => (
          <button
            key={m.key}
            onClick={() => {
              onClose();
              navigate(`/t/${trip.id}/${m.key}`);
            }}
          >
            <Glyph icon={m.icon} size="lg" />
            {m.label}
          </button>
        ))}
      </div>
      <div className="list" style={{ marginTop: 16 }}>
        <button className="row" onClick={onEdit}>
          <Icon name="edit" size={19} />
          <div className="grow label">旅行の基本情報を編集</div>
          <span className="chev"><Icon name="chev" /></span>
        </button>
        <button className="row" onClick={() => navigate('/')}>
          <Icon name="list" size={19} />
          <div className="grow label">旅行一覧に戻る</div>
          <span className="chev"><Icon name="chev" /></span>
        </button>
        <button
          className="row danger"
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
          <Icon name="trash" size={19} />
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
  const conflicts = useLiveQuery(() => db.conflicts.where('tripId').equals(tripId).filter((c) => !c.resolved).count(), [tripId]) ?? 0;

  useEffect(prefetchTabs, []);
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
        <NavBar backLabel="旅行一覧" onBack={() => navigate('/')} />
        <Empty icon="map" title="旅行が見つかりません" text="削除されたか、この端末にまだ同期されていません。">
          <button className="btn" onClick={() => navigate('/')}>
            旅行一覧へ
          </button>
        </Empty>
      </div>
    );

  const readOnly = trip._shared === 1 && trip._role === 'viewer';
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
    case 'settings':
      content = <TripSettings section="share" />;
      break;
    case 'ai':
      content = <Assistant />;
      break;
    case 'journal':
      content = <Journal />;
      break;
    case 'notify':
      content = <TripSettings section="notify" />;
      break;
    case 'import':
      content = <ImportScreen trip={trip} />;
      break;
    case 'spots':
      content = <Spots />;
      break;
    default:
      content = (
        <div className="screen">
          <TripHeader />
          <Empty icon="search" title="ページが見つかりません" />
        </div>
      );
  }

  return (
    <TripCtx.Provider value={{ trip, readOnly }}>
      <div className="trip-layout">
        <div className={`tabbar${tab === 'ai' || tab === 'import' ? ' hide-mobile' : ''}`}>
          <div className="rail-title">
            <button onClick={() => navigate('/')}>
              <Icon name="back" /> 旅行一覧
            </button>
            <b>{trip.name}</b>
            <small>{trip.destination}</small>
          </div>
          <nav aria-label="旅行メニュー">
            {/* スマホ幅: 選んだタブの丸い背景がタブ間をすべって移動する */}
            {TABS.map((t) => {
              const also = !!t.also?.includes(tab) || (t.key === '' && MORE.some((m) => m.key === tab));
              const on = tab === t.key || also;
              return (
                <a key={t.key} href={`#/t/${trip.id}${t.key ? '/' + t.key : ''}`} className={on ? (also ? 'on also' : 'on') : ''} aria-current={tab === t.key ? 'page' : undefined}>
                  <Icon name={t.icon} />
                  {t.label}
                </a>
              );
            })}
            <a href={`#/t/${trip.id}/map`} className={`rail-only${tab === 'map' ? ' on' : ''}`}>
              <Icon name="map" />
              地図
            </a>
            <div className="rail-sep rail-only" />
            {MORE.map((m) => (
              <a key={m.key} href={`#/t/${trip.id}/${m.key}`} className={`rail-only${tab === m.key ? ' on' : ''}`} aria-current={tab === m.key ? 'page' : undefined}>
                <Icon name={m.icon} />
                {m.label}
              </a>
            ))}
            <a href={`#/t/${trip.id}/share`} className={`rail-only${tab === 'share' || tab === 'notify' || tab === 'settings' ? ' on' : ''}`}>
              <Icon name="gear" />
              旅行の設定
              {conflicts > 0 && <span className="tab-dot">{conflicts}</span>}
            </a>
          </nav>
        </div>
        <div className="trip-main">
          <Suspense
            fallback={
              <div className="screen">
                <div className="skeleton" style={{ height: 44, marginTop: 'calc(var(--safe-t) + 60px)' }} />
                <div className="skeleton" style={{ height: 180, marginTop: 12 }} />
              </div>
            }
          >
            {content}
          </Suspense>
        </div>
      </div>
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
/** 旅行の設定（パートナー共有・通知）を開く歯車。同期の競合があれば件数も出す */
export function SettingsButton() {
  const { trip } = useTripCtx();
  const conflicts = useLiveQuery(() => db.conflicts.where('tripId').equals(trip.id).filter((c) => !c.resolved).count(), [trip.id]) ?? 0;
  return (
    <button
      className="icon-btn"
      aria-label={conflicts > 0 ? `旅行の設定（確認が必要な変更 ${conflicts}件）` : '旅行の設定'}
      onClick={() => navigate(`/t/${trip.id}/share`)}
      style={{ position: 'relative' }}
    >
      <Icon name="gear" />
      {conflicts > 0 && <span className="tab-dot">{conflicts}</span>}
    </button>
  );
}

/** 旅行内のどのページでも右上に置くボタン: 歯車（旅行の設定）と「…」（ほかの機能の一覧） */
export function MoreButton() {
  return (
    <>
      <SettingsButton />
      <button className="icon-btn" aria-label="メニュー" onClick={() => window.dispatchEvent(new Event(OPEN_MORE))}>
        <Icon name="more" stroke={2.25} />
      </button>
    </>
  );
}

/** 単独ページ（ヘッダー付き）にも、旅行の設定の中（ヘッダーなし）にも置ける画面の外枠 */
export function ScreenWrap({ embedded, title, children }: { embedded: boolean; title: string; children: ReactNode }) {
  if (embedded) return <>{children}</>;
  return (
    <div className="screen">
      <TripHeader title={title} />
      {children}
    </div>
  );
}
