import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { diffDays, eachDate, fmtDate, fmtDuration, toMinutes } from '../lib/dates';
import { getKV } from '../lib/db';
import { directionsUrl, fmtKm, isLatLng, MODE_LABEL, type MapApp } from '../lib/geo';
import { fmtMoney, PLAN_LABEL } from '../lib/labels';
import { updateRecord } from '../lib/repo';
import { analyzeDay, bookingItemsForDate, hotelForNight, sortPlans, type ScheduleWarning, type Segment, type TimelineItem } from '../lib/schedule';
import { nodeKind, tripPhase } from '../lib/tripStatus';
import type { Flight, Plan } from '../lib/types';
import { getWeather, weatherLabel } from '../lib/weather';
import { Empty } from '../ui/form';
import { NavBar } from '../ui/kit';
import { edDate, PlacePhoto } from '../ui/visual';
import { useAsync, useTripRows } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { navigate, useRoute } from '../ui/router';
import { errorText, useToast } from '../ui/toast';
import { PlanForm } from './PlanForm';
import { ScheduleViewSwitch, SyncBadge, useTripCtx } from './TripShell';

type RowPos = { first: boolean; last: boolean };

function PlanCard({ plan, warnings, onOpen, readOnly, pos }: { plan: Plan; warnings: ScheduleWarning[]; onOpen: () => void; readOnly: boolean; pos: RowPos }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: plan.id, disabled: readOnly });
  const L = PLAN_LABEL[plan.type];
  const kind = nodeKind('plan', plan.type);
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <div ref={setNodeRef} style={style} className={`it-row ${kind}${pos.first ? ' first' : ''}${pos.last ? ' last' : ''}${isDragging ? ' dragging' : ''}${plan.visited ? ' visited' : ''}`}>
      <div className="it-line plan-card">
        <button className="it-main" onClick={onOpen} aria-label={`${plan.title}を開く`}>
          <span className="it-time">
            {plan.startTime ? <b>{plan.startTime}</b> : <b className="faint">--:--</b>}
            {plan.endTime && <small>{plan.endTime}</small>}
            {!plan.endTime && plan.durationMin ? <small>{fmtDuration(plan.durationMin)}</small> : null}
          </span>
          <span className="it-rail" aria-hidden="true">
            <span className="it-node">
              <Icon name={L.icon} />
            </span>
          </span>
          <span className="it-body">
            <span className="it-type">{L.label}</span>
            <b className="it-title">{plan.title}</b>
            {plan.address && <span className="caption ellipsis">{plan.address.split(',')[0]}</span>}
            <span className="tags">
              {plan.visited && <span className="badge ok"><Icon name="check" stroke={2.5} />訪問済</span>}
              {plan.needsBooking && (plan.booked ? <span className="badge ok">予約済</span> : <span className="badge danger">要予約</span>)}
              {plan.favorite && <span className="badge gold"><Icon name="star" fill />お気に入り</span>}
              {plan.bookingRef && <span className="badge">#{plan.bookingRef}</span>}
              {plan.cost !== null && <span className="badge">{fmtMoney(plan.cost, plan.currency)}</span>}
              {plan.caution && <span className="badge warn"><Icon name="alert" />{plan.caution.slice(0, 14)}</span>}
              {plan.photoIds.length > 0 && <span className="badge"><Icon name="image" />{plan.photoIds.length}</span>}
            </span>
          </span>
        </button>
        {!readOnly && (
          <button className="handle" aria-label={`${plan.title}を並べ替え`} {...attributes} {...listeners}>
            <Icon name="grip" stroke={2.5} />
          </button>
        )}
      </div>
      {plan.type === 'sightseeing' && isLatLng(plan.lat, plan.lng) && (
        <div className="it-extra">
          <PlacePhoto name={plan.title} lat={plan.lat} lng={plan.lng} />
        </div>
      )}
      {warnings.length > 0 && (
        <div className="it-extra">
          {warnings.map((w, i) => (
            <div key={i} className={`warn-line ${w.level}`} role="note">
              <Icon name={w.level === 'error' ? 'xcircle' : 'alert'} />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 予約（フライト・チェックイン/アウト）を旅程の中に差し込む行 */
function BookingRow({ it, flights, pos, onOpen }: { it: TimelineItem; flights: Flight[]; pos: RowPos; onOpen: () => void }) {
  const kind = nodeKind(it.kind);
  const f = it.kind === 'flight-dep' || it.kind === 'flight-arr' ? flights.find((x) => x.id === it.refId) : undefined;
  const label =
    it.kind === 'flight-dep' ? ['DEPARTURE', '出発'] : it.kind === 'flight-arr' ? ['ARRIVAL', '到着'] : it.kind === 'checkin' ? ['CHECK-IN', 'チェックイン'] : ['CHECK-OUT', 'チェックアウト'];
  return (
    <div className={`it-row booking ${kind}${pos.first ? ' first' : ''}${pos.last ? ' last' : ''}`}>
      <div className="it-line">
        <button className="it-main" onClick={onOpen} aria-label={`${label[1]} ${f ? [f.airline, f.flightNo].filter(Boolean).join(' ') : it.sub}`}>
          <span className="it-time">{it.time ? <b>{it.time}</b> : <b className="faint">--:--</b>}</span>
          <span className="it-rail" aria-hidden="true">
            <span className="it-node">
              <Icon name={it.icon} />
            </span>
          </span>
          <span className="it-body">
            <span className="eyebrow">
              {label[0]} <span className="ja">· {label[1]}</span>
            </span>
            {f ? (
              <>
                <span className="it-route">
                  <b>{f.fromCode || f.fromName || '—'}</b>
                  <i aria-hidden="true" />
                  <b>{f.toCode || f.toName || '—'}</b>
                </span>
                <span className="caption ellipsis">
                  {[f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト'}
                  {it.kind === 'flight-dep' ? (f.depTerminal ? ` · ${f.depTerminal}` : '') : f.arrTerminal ? ` · ${f.arrTerminal}` : ''}
                  {it.kind === 'flight-dep' && f.arrTime ? ` · 到着 ${f.arrTime}` : ''}
                  {f.seat ? ` · 座席 ${f.seat}` : ''}
                </span>
              </>
            ) : (
              <b className="it-title stay-name">{it.sub}</b>
            )}
          </span>
        </button>
      </div>
    </div>
  );
}

const MODE_ICON: Record<string, IconName> = { walk: 'walk', transit: 'train', car: 'car' };

function SegmentLine({ seg, plans, mapApp }: { seg: Segment; plans: Plan[]; mapApp: MapApp }) {
  const from = plans.find((p) => p.id === seg.fromId);
  const to = plans.find((p) => p.id === seg.toId);
  const url = to ? directionsUrl(to, seg.mode, mapApp, from) : null;
  return (
    <div className="seg-line">
      <span className="it-time" />
      <span className="it-rail" aria-hidden="true" />
      <span className="seg-body">
        <Icon name={MODE_ICON[seg.mode] ?? 'walk'} />
        {MODE_LABEL[seg.mode]} 約{fmtDuration(seg.minutes)} · {fmtKm(seg.km)}
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer">
            経路 <Icon name="external" />
          </a>
        )}
      </span>
    </div>
  );
}

export default function Schedule() {
  const { trip, readOnly } = useTripCtx();
  const { query } = useRoute();
  const toast = useToast();
  const plans = useTripRows('plans', trip.id) ?? [];
  const flights = useTripRows('flights', trip.id) ?? [];
  const hotels = useTripRows('hotels', trip.id) ?? [];
  const mapApp = useLiveQuery(() => getKV<MapApp>('mapApp', 'google'), []) ?? 'google';
  const days = eachDate(trip.startDate, trip.endDate);
  const phase = tripPhase(trip);
  const initial = query.get('date') ?? (phase.phase === 'ongoing' ? phase.today : days[0]);
  const [date, setDate] = useState<string>(initial && days.includes(initial) ? initial : (days[0] ?? ''));
  const [editing, setEditing] = useState<Plan | 'new' | null>(query.get('add') ? 'new' : null);
  const [dir, setDir] = useState<'next' | 'prev' | ''>('');
  const swipe = useRef<{ x: number; y: number; at: number } | null>(null);
  const wx = useAsync(async () => (trip.lat !== null && trip.lng !== null ? getWeather(trip.lat, trip.lng) : null), [trip.lat, trip.lng]);

  const openId = query.get('open');
  useEffect(() => {
    if (openId) {
      const p = plans.find((x) => x.id === openId);
      if (p) {
        setDate(p.date);
        setEditing(p);
        navigate(`/t/${trip.id}/schedule?date=${p.date}`, { replace: true });
      }
    }
  }, [openId, plans, trip.id]);

  useEffect(() => {
    const q = query.get('date');
    if (q && days.includes(q)) setDate(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.get('date')]);

  // 選択中の日付タブを帯の中央へ（ページ全体はスクロールさせない）
  useEffect(() => {
    const strip = document.querySelector<HTMLElement>('.day-strip');
    const on = strip?.querySelector<HTMLElement>('button.on');
    if (strip && on) strip.scrollTo({ left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [date]);

  const dayPlans = useMemo(() => sortPlans(plans.filter((p) => p.date === date)), [plans, date]);
  const outside = plans.filter((p) => !days.includes(p.date));
  const { warnings, segments } = useMemo(() => analyzeDay(dayPlans, trip.moveMode), [dayPlans, trip.moveMode]);
  const bookings = bookingItemsForDate(date, flights, hotels);
  const dayWx = wx.data?.data.days.find((d) => d.date === date);
  const dayCost = dayPlans.reduce((s, p) => s + (p.cost && p.currency === trip.localCurrency ? p.cost : 0), 0);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = dayPlans.findIndex((p) => p.id === e.active.id);
    const to = dayPlans.findIndex((p) => p.id === e.over!.id);
    const next = arrayMove(dayPlans, from, to);
    try {
      await Promise.all(next.map((p, i) => (p.order !== (i + 1) * 1000 ? updateRecord('plans', p.id, { order: (i + 1) * 1000 }) : null)));
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };

  const sortByTime = async () => {
    const sorted = [...dayPlans].sort((a, b) => (toMinutes(a.startTime) ?? 9999) - (toMinutes(b.startTime) ?? 9999));
    await Promise.all(sorted.map((p, i) => updateRecord('plans', p.id, { order: (i + 1) * 1000 })));
    toast.show('時刻順に並べ替えました');
  };

  if (!days.length)
    return (
      <div className="screen">
        <NavBar title="旅程" sub={trip.name} backLabel="概要" onBack={() => navigate(`/t/${trip.id}`)} />
        <Empty icon="calendar" title="日程が未設定です" text="旅行の出発日と帰宅日を設定してください。" />
      </div>
    );

  const countByDay = (d: string) => plans.filter((p) => p.date === d).length;
  const outOfOrder = warnings.some((w) => w.message.includes('後ろに並んで'));
  const dayIdx = days.indexOf(date);
  const ed = edDate(date);
  const tonight = hotelForNight(date, hotels);
  const go = (delta: number) => {
    const n = dayIdx + delta;
    if (n < 0 || n >= days.length) return;
    setDir(delta > 0 ? 'next' : 'prev');
    setDate(days[n]);
  };
  // 予約（時刻つき）を、並び順を保った予定の間に時刻で差し込む
  const timedBookings = bookings.filter((b) => b.kind !== 'stay');
  type Entry = { type: 'booking'; it: TimelineItem } | { type: 'plan'; p: Plan; i: number };
  const entries: Entry[] = [];
  {
    let bi = 0;
    dayPlans.forEach((p, i) => {
      const t = toMinutes(p.startTime);
      while (bi < timedBookings.length && t !== null && (toMinutes(timedBookings[bi].time) ?? -1) <= t) entries.push({ type: 'booking', it: timedBookings[bi++] });
      entries.push({ type: 'plan', p, i });
    });
    while (bi < timedBookings.length) entries.push({ type: 'booking', it: timedBookings[bi++] });
  }
  const pos = (k: number): RowPos => ({ first: k === 0, last: k === entries.length - 1 && !tonight });

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    const el = e.target as HTMLElement;
    swipe.current = el.closest('.handle, .chips, .day-strip, a') ? null : { x: t.clientX, y: t.clientY, at: Date.now() };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s0 = swipe.current;
    swipe.current = null;
    if (!s0 || document.querySelector('.plan-card.dragging, .it-row.dragging')) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s0.x;
    const dy = t.clientY - s0.y;
    if (Date.now() - s0.at < 700 && Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.8) go(dx < 0 ? 1 : -1);
  };

  return (
    <div className="screen schedule">
      <NavBar
        title="旅程"
        sub={trip.name}
        backLabel="概要"
        onBack={() => navigate(`/t/${trip.id}`)}
        right={
          <>
            <SyncBadge />
            {!readOnly && dayPlans.length > 1 && (
              <button className={`icon-btn${outOfOrder ? ' accent' : ''}`} onClick={sortByTime} aria-label="時刻順に並べ替え" title="時刻順に並べ替え">
                <Icon name="sort" />
              </button>
            )}
          </>
        }
      />
      <ScheduleViewSwitch view="list" />

      <div className="day-strip" role="tablist" aria-label="日付">
        {days.map((d, i) => {
          const e = edDate(d);
          return (
            <button
              key={d}
              role="tab"
              aria-selected={d === date}
              className={`${d === date ? 'on' : ''}${d === phase.today ? ' today' : ''}`}
              onClick={() => {
                setDir(i > dayIdx ? 'next' : 'prev');
                setDate(d);
              }}
              aria-label={`${i + 1}日目 ${fmtDate(d)}`}
            >
              <small>DAY {i + 1}</small>
              <b>{e?.md}</b>
              <span>
                {e?.wd}
                {countByDay(d) > 0 && <i className="n">{countByDay(d)}</i>}
              </span>
            </button>
          );
        })}
      </div>

      <div className="itin-wrap" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div key={date} className={`itin-day ${dir}`}>
          <div className="day-head">
            <div style={{ minWidth: 0 }}>
              <div className="eyebrow">
                DAY {dayIdx + 1} <span className="ja">/ {days.length} · {ed?.wd}</span>
              </div>
              <h2>{fmtDate(date)}</h2>
              <div className="caption">
                {dayWx && (
                  <span className="wx-inline">
                    <Icon name={weatherLabel(dayWx.code).icon} />
                    {weatherLabel(dayWx.code).label} {Math.round(dayWx.max)}°/{Math.round(dayWx.min)}°{dayWx.rain !== null ? ` · 降水${dayWx.rain}%` : ''}
                  </span>
                )}
                <span className="wx-inline">
                  予定 {dayPlans.length}件{dayCost > 0 && ` · ${fmtMoney(dayCost, trip.localCurrency)}`}
                </span>
              </div>
            </div>
            <div className="day-nav">
              <button className="icon-btn" onClick={() => go(-1)} disabled={dayIdx <= 0} aria-label="前の日へ">
                <Icon name="back" />
              </button>
              <button className="icon-btn" onClick={() => go(1)} disabled={dayIdx >= days.length - 1} aria-label="次の日へ">
                <Icon name="chev" />
              </button>
            </div>
          </div>

          {entries.length === 0 && !tonight ? (
            <div className="itin-empty">
              <Empty icon="calendar" title="この日の予定はまだありません" text={readOnly ? '' : '観光・食事・移動などを追加しましょう。'}>
                {!readOnly && (
                  <button className="btn" onClick={() => setEditing('new')}>
                    <Icon name="plus" /> 予定を追加
                  </button>
                )}
              </Empty>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={dayPlans.map((p) => p.id)} strategy={verticalListSortingStrategy}>
                <div className="plan-list itin">
                  {entries.map((e, k) => {
                    if (e.type === 'booking') return <BookingRow key={e.it.key} it={e.it} flights={flights} pos={pos(k)} onOpen={() => navigate(`/t/${trip.id}/bookings`)} />;
                    const p = e.p;
                    const seg = e.i > 0 ? segments.find((x) => x.toId === p.id) : undefined;
                    return (
                      <div key={p.id}>
                        {seg && entries[k - 1]?.type === 'plan' && <SegmentLine seg={seg} plans={dayPlans} mapApp={mapApp} />}
                        <PlanCard plan={p} warnings={warnings.filter((w) => w.planId === p.id)} onOpen={() => setEditing(p)} readOnly={readOnly} pos={pos(k)} />
                      </div>
                    );
                  })}
                  {tonight && (
                    <button className={`it-row tonight stay last${entries.length === 0 ? ' first' : ''}`} onClick={() => navigate(`/t/${trip.id}/bookings`)} aria-label={`今夜の宿 ${tonight.name}`}>
                      <span className="it-line">
                        <span className="it-time">
                          <b>{tonight.checkInDate === date ? tonight.checkInTime || 'IN' : '—'}</b>
                        </span>
                        <span className="it-rail" aria-hidden="true">
                          <span className="it-node">
                            <Icon name="moon" />
                          </span>
                        </span>
                        <span className="it-body">
                          <span className="eyebrow">
                            TONIGHT <span className="ja">· 今夜の宿</span>
                          </span>
                          <b className="it-title stay-name">{tonight.name}</b>
                          <span className="caption ellipsis">
                            {diffDays(tonight.checkInDate, date) + 1}泊目 / {diffDays(tonight.checkInDate, tonight.checkOutDate)}泊 · OUT {edDate(tonight.checkOutDate)?.md} {tonight.checkOutTime}
                          </span>
                        </span>
                      </span>
                    </button>
                  )}
                </div>
              </SortableContext>
            </DndContext>
          )}
          {entries.length === 0 && tonight && !readOnly && (
            <div style={{ marginTop: 20 }}>
              <button className="btn secondary" onClick={() => setEditing('new')}>
                <Icon name="plus" /> 予定を追加
              </button>
            </div>
          )}
        </div>
      </div>
      {!readOnly && dayPlans.length > 1 && <p className="caption faint itin-hint">右端のつまみで並べ替え · 左右にスワイプで日付を移動</p>}
      {!readOnly && dayPlans.length <= 1 && days.length > 1 && <p className="caption faint itin-hint">左右にスワイプで日付を移動</p>}

      {outside.length > 0 && (
        <div className="banner warn" style={{ marginTop: 16 }}>
          <Icon name="alert" />
          <div className="grow">
            <b>旅行期間外の予定が{outside.length}件あります</b>
            {outside.slice(0, 3).map((p) => (
              <button key={p.id} className="text-btn" style={{ display: 'block', padding: '4px 0', minHeight: 32 }} onClick={() => setEditing(p)}>
                {p.date} {p.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {!readOnly && (
        <button className="fab" aria-label="予定を追加" onClick={() => setEditing('new')}>
          <Icon name="plus" stroke={2} />
        </button>
      )}
      {editing && <PlanForm plan={editing === 'new' ? undefined : editing} date={date} dayPlans={plans} mapApp={mapApp} onClose={() => setEditing(null)} />}
    </div>
  );
}
