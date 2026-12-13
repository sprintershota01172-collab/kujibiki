import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { diffDays, eachDate, fmtDate, fmtDateShort, fmtDuration, fromMinutes, toMinutes } from '../lib/dates';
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
import { mdw, PlacePhoto } from '../ui/visual';
import { useAsync, useTripRows } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { navigate, useRoute } from '../ui/router';
import { errorText, useToast } from '../ui/toast';
import { useDaySwipe } from '../ui/daySwipe';
import { retimeAfterReorder, spanMinutes } from '../lib/datetime';
import { PlanForm } from './PlanForm';
import { SyncBadge, useTripCtx } from './TripShell';

type RowPos = { first: boolean; last: boolean };

/** 並べ替えの直後に指を離した位置の予定が開いてしまわないように */
let lastDragAt = 0;
const dragStart = () => {
  document.documentElement.classList.add('dnd-active');
  window.getSelection()?.removeAllRanges();
  navigator.vibrate?.(8);
};
const dragStop = () => {
  document.documentElement.classList.remove('dnd-active');
  lastDragAt = Date.now();
};

/** 予定の下端を上下にドラッグして長さ（終了時刻）を変える。15分刻み */
const STEP_PX = 14;
function StretchGrip({ plan, onLive, onDone }: { plan: Plan; onLive: (v: { dy: number; end: string; dur: number } | null) => void; onDone: (end: string, dur: number) => void }) {
  const g = useRef<{ y: number; base: number; start: number; last: number } | null>(null);
  const calc = (dy: number) => {
    const s = g.current!;
    const dur = Math.max(15, Math.min(24 * 60 - 15, s.base + Math.round(dy / STEP_PX) * 15));
    return { dur, end: fromMinutes(s.start + dur) };
  };
  return (
    <div
      className="it-stretch"
      data-no-swipe
      role="slider"
      aria-label={`${plan.title}の終了時刻`}
      aria-valuetext={plan.endTime || '未設定'}
      tabIndex={-1}
      onTouchStart={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        const start = toMinutes(plan.startTime)!;
        const base = spanMinutes(plan.startTime, plan.endTime) ?? plan.durationMin ?? 60;
        g.current = { y: e.clientY, base, start, last: base };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        onLive({ dy: 0, ...calc(0) });
      }}
      onPointerMove={(e) => {
        if (!g.current) return;
        const dy = e.clientY - g.current.y;
        const v = calc(dy);
        if (v.dur !== g.current.last) {
          g.current.last = v.dur;
          navigator.vibrate?.(4);
        }
        onLive({ dy: Math.max(-24, Math.min(160, dy)), ...v });
      }}
      onPointerUp={(e) => {
        if (!g.current) return;
        const v = calc(e.clientY - g.current.y);
        g.current = null;
        onLive(null);
        onDone(v.end, v.dur);
      }}
      onPointerCancel={() => {
        g.current = null;
        onLive(null);
      }}
    >
      <i />
    </div>
  );
}

function PlanCard({ plan, warnings, onOpen, readOnly, pos, routeUrl }: { plan: Plan; warnings: ScheduleWarning[]; onOpen: () => void; readOnly: boolean; pos: RowPos; routeUrl: string | null }) {
  const toast = useToast();
  const [live, setLive] = useState<{ dy: number; end: string; dur: number } | null>(null);
  const canStretch = !readOnly && toMinutes(plan.startTime) !== null;
  const stretchDone = async (end: string, dur: number) => {
    if (end === plan.endTime) return;
    const before = { endTime: plan.endTime, durationMin: plan.durationMin };
    try {
      await updateRecord('plans', plan.id, { endTime: end, durationMin: dur });
      toast.show(`${plan.startTime}〜${end}（${fmtDuration(dur)}）にしました`, { action: { label: '元に戻す', run: () => void updateRecord('plans', plan.id, before) } });
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: plan.id, disabled: readOnly });
  const L = PLAN_LABEL[plan.type];
  const kind = nodeKind('plan', plan.type);
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <div ref={setNodeRef} style={style} className={`it-row ${kind}${pos.first ? ' first' : ''}${pos.last ? ' last' : ''}${isDragging ? ' dragging' : ''}${live ? ' stretching' : ''}${plan.visited ? ' visited' : ''}${plan.needsBooking ? (plan.booked ? ' bk-done' : ' bk-need') : ''}`}>
      <div className="it-line plan-card" {...(readOnly ? {} : listeners)} onContextMenu={(e) => e.preventDefault()} style={live ? { paddingBottom: Math.max(0, live.dy) } : undefined}>
        <button className="it-main" onClick={() => { if (Date.now() - lastDragAt > 400) onOpen(); }} aria-label={`${plan.title}を開く`}>
          <span className="it-time">
            {plan.startTime ? <b>{plan.startTime}</b> : <b className="faint">--:--</b>}
            {live ? (
              <small className="live-end">{live.end}</small>
            ) : (
              <>
                {plan.endTime && <small>{plan.startTime && plan.endTime < plan.startTime ? `翌${plan.endTime}` : plan.endTime}</small>}
                {!plan.endTime && plan.durationMin ? <small>{fmtDuration(plan.durationMin)}</small> : null}
              </>
            )}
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
              {plan.needsBooking && (plan.booked ? <span className="badge bk-done"><Icon name="check" stroke={2.5} />予約済</span> : <span className="badge bk-need">要予約</span>)}
              {plan.favorite && <span className="badge gold"><Icon name="star" fill />お気に入り</span>}
              {plan.bookingRef && <span className="badge">#{plan.bookingRef}</span>}
              {plan.cost !== null && <span className="badge">{fmtMoney(plan.cost, plan.currency)}</span>}
              {plan.caution && <span className="badge warn"><Icon name="alert" />{plan.caution.slice(0, 14)}</span>}
              {plan.photoIds.length > 0 && <span className="badge"><Icon name="image" />{plan.photoIds.length}</span>}
            </span>
          </span>
        </button>
        {routeUrl && (
          <a className="it-go" href={routeUrl} target="_blank" rel="noopener noreferrer" aria-label={`${plan.title}への経路`} onTouchStart={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
            <Icon name="nav" />
            <span>経路</span>
          </a>
        )}
        {live && <span className="stretch-bubble" aria-live="polite">〜{live.end} · {fmtDuration(live.dur)}</span>}
        {canStretch && <StretchGrip plan={plan} onLive={setLive} onDone={(e, d) => void stretchDone(e, d)} />}
        {!readOnly && (
          <button className="handle" aria-label={`${plan.title}を並べ替え`} {...attributes}>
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
  const label = it.kind === 'flight-dep' ? '出発' : it.kind === 'flight-arr' ? '到着' : it.kind === 'checkin' ? 'チェックイン' : 'チェックアウト';
  return (
    <div className={`it-row booking ${kind}${pos.first ? ' first' : ''}${pos.last ? ' last' : ''}`}>
      <div className="it-line">
        <button className="it-main" onClick={onOpen} aria-label={`${label} ${f ? [f.airline, f.flightNo].filter(Boolean).join(' ') : it.sub}`}>
          <span className="it-time">{it.time ? <b>{it.time}</b> : <b className="faint">--:--</b>}</span>
          <span className="it-rail" aria-hidden="true">
            <span className="it-node">
              <Icon name={it.icon} />
            </span>
          </span>
          <span className="it-body">
            <span className="it-type">{label}</span>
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
              <b className="it-title">{it.sub}</b>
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
  const swipeRef = useRef<HTMLDivElement>(null);
  const wx = useAsync(async () => (trip.lat !== null && trip.lng !== null ? getWeather(trip.lat, trip.lng) : null), [trip.lat, trip.lng]);

  const openId = query.get('open');
  useEffect(() => {
    if (openId) {
      const p = plans.find((x) => x.id === openId);
      if (p) {
        if (days.includes(p.date)) setDate(p.date);
        setEditing(p);
        navigate(`/t/${trip.id}/schedule${days.includes(p.date) ? `?date=${p.date}` : ''}`, { replace: true });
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
  // 日付未定の観光・お店は「行きたい場所」に並ぶので警告にしない
  const isPlace = (p: Plan) => p.type === 'sightseeing' || p.type === 'restaurant' || p.type === 'shopping';
  const wishCount = plans.filter((p) => !p.date && isPlace(p)).length;
  const outside = plans.filter((p) => !days.includes(p.date) && !(!p.date && isPlace(p)));
  const { warnings, segments } = useMemo(() => analyzeDay(dayPlans, trip.moveMode), [dayPlans, trip.moveMode]);
  const bookings = bookingItemsForDate(date, flights, hotels);
  const dayWx = wx.data?.data.days.find((d) => d.date === date);
  const dayCost = dayPlans.reduce((s, p) => s + (p.cost && p.currency === trip.localCurrency ? p.cost : 0), 0);

  const sensors = useSensors(
    // マウスは少し動かしたら、指は長押し（0.25秒）で並べ替え開始。短いタップ・スクロール・横スワイプはそのまま
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = dayPlans.findIndex((p) => p.id === e.active.id);
    const to = dayPlans.findIndex((p) => p.id === e.over!.id);
    const next = arrayMove(dayPlans, from, to);
    // 並べ替えたら時刻も入れ替える（長さは保ち、重なれば後ろへずらす）
    const times = new Map(retimeAfterReorder(dayPlans, next).map((r) => [r.id, r]));
    const prev = dayPlans.map((p) => ({ id: p.id, order: p.order, startTime: p.startTime, endTime: p.endTime }));
    try {
      await Promise.all(
        next.map((p, i) => {
          const t = times.get(p.id);
          const patch: Partial<Plan> = {};
          if (p.order !== (i + 1) * 1000) patch.order = (i + 1) * 1000;
          if (t) Object.assign(patch, { startTime: t.startTime, endTime: t.endTime });
          return Object.keys(patch).length ? updateRecord('plans', p.id, patch) : null;
        }),
      );
      if (times.size)
        toast.show(`時刻も入れ替えました（${times.size}件）`, {
          action: { label: '元に戻す', run: () => void Promise.all(prev.map((x) => updateRecord('plans', x.id, { order: x.order, startTime: x.startTime, endTime: x.endTime }))) },
        });
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };

  const sortByTime = async () => {
    const sorted = [...dayPlans].sort((a, b) => (toMinutes(a.startTime) ?? 9999) - (toMinutes(b.startTime) ?? 9999));
    await Promise.all(sorted.map((p, i) => updateRecord('plans', p.id, { order: (i + 1) * 1000 })));
    toast.show('時刻順に並べ替えました');
  };

  const curIdx = days.indexOf(date);
  useDaySwipe(swipeRef, {
    target: '.itin-day',
    canPrev: curIdx > 0,
    canNext: curIdx >= 0 && curIdx < days.length - 1,
    onPrev: () => { setDir('prev'); setDate(days[curIdx - 1]); },
    onNext: () => { setDir('next'); setDate(days[curIdx + 1]); },
  });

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

  return (
    <div className="screen framed schedule">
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
      <section className="frame-top day-top" aria-label="この日の概要">
        <div className="ft-row">
          <b className="ft-k">{dayIdx + 1}日目 · {fmtDate(date)}</b>
          <span className="grow" />
          <button className="icon-btn ft-nav" onClick={() => go(-1)} disabled={dayIdx <= 0} aria-label="前の日へ">
            <Icon name="back" />
          </button>
          <button className="icon-btn ft-nav" onClick={() => go(1)} disabled={dayIdx >= days.length - 1} aria-label="次の日へ">
            <Icon name="chev" />
          </button>
          <button className="ft-act" onClick={() => navigate(`/t/${trip.id}/map`)} aria-label="地図で見る">
            <Icon name="map" /> 地図
          </button>
        </div>
        <div className="ft-row">
          <span className="grow ellipsis">
            {dayWx && (
              <span className="wx-inline">
                <Icon name={weatherLabel(dayWx.code).icon} />
                {weatherLabel(dayWx.code).label} {Math.round(dayWx.max)}°/{Math.round(dayWx.min)}°{dayWx.rain !== null ? ` · 降水${dayWx.rain}%` : ''}
                {' · '}
              </span>
            )}
            予定 {dayPlans.length}件{dayCost > 0 && ` · ${fmtMoney(dayCost, trip.localCurrency)}`}
          </span>
        </div>
        <div className="ft-row">
          <span className="grow ellipsis">{tonight ? `今夜の宿 ${tonight.name}` : '今夜の宿は未登録'}</span>
        </div>
      </section>

      <div className="frame-ctl">
      <div className="day-strip" role="tablist" aria-label="日付">
        {days.map((d, i) => {
          const e = mdw(d);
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
              aria-label={`${i + 1}日目 ${fmtDate(d)}${countByDay(d) ? ` 予定${countByDay(d)}件` : ''}`}
            >
              <small>{d === phase.today ? '今日' : `${i + 1}日目`}</small>
              <b>
                {e?.md}
                <em>{e?.wd}</em>
              </b>
              {countByDay(d) > 0 && <i className="n" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      </div>

      <div className="frame-main itin-wrap" ref={swipeRef}>
        <div key={date} className={`itin-day ${dir}`}>
          <h2 className="sr-only">{`${dayIdx + 1}日目 ${fmtDate(date)}`}</h2>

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
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={dragStart} onDragCancel={dragStop} onDragEnd={(e) => { dragStop(); void onDragEnd(e); }}>
              <SortableContext items={dayPlans.map((p) => p.id)} strategy={verticalListSortingStrategy}>
                <div className="plan-list itin">
                  {entries.map((e, k) => {
                    if (e.type === 'booking') return <BookingRow key={e.it.key} it={e.it} flights={flights} pos={pos(k)} onOpen={() => navigate(`/t/${trip.id}/bookings`)} />;
                    const p = e.p;
                    const seg = e.i > 0 ? segments.find((x) => x.toId === p.id) : undefined;
                    return (
                      <div key={p.id}>
                        {seg && entries[k - 1]?.type === 'plan' && <SegmentLine seg={seg} plans={dayPlans} mapApp={mapApp} />}
                        <PlanCard plan={p} warnings={warnings.filter((w) => w.planId === p.id)} onOpen={() => setEditing(p)} readOnly={readOnly} pos={pos(k)} routeUrl={p.address || isLatLng(p.lat, p.lng) ? directionsUrl(p, trip.moveMode, mapApp) : null} />
                      </div>
                    );
                  })}
                  {tonight && (
                    <button className={`it-row tonight stay last${entries.length === 0 ? ' first' : ''}`} onClick={() => navigate(`/t/${trip.id}/bookings`)} aria-label={`今夜の宿 ${tonight.name}`}>
                      <span className="it-line">
                        <span className="it-time">
                          {tonight.checkInDate === date && tonight.checkInTime && <b>{tonight.checkInTime}</b>}
                        </span>
                        <span className="it-rail" aria-hidden="true">
                          <span className="it-node">
                            <Icon name="moon" />
                          </span>
                        </span>
                        <span className="it-body">
                          <span className="it-type">今夜の宿</span>
                          <b className="it-title">{tonight.name}</b>
                          <span className="caption ellipsis">
                            {diffDays(tonight.checkInDate, tonight.checkOutDate)}泊中{diffDays(tonight.checkInDate, date) + 1}泊目 · {fmtDateShort(tonight.checkOutDate)} {tonight.checkOutTime}まで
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
      {!readOnly && dayPlans.length > 1 && <p className="caption faint itin-hint">右端のつまみで並べ替え · 左右にスワイプで日付を移動</p>}
      {!readOnly && dayPlans.length <= 1 && days.length > 1 && <p className="caption faint itin-hint">左右にスワイプで日付を移動</p>}

      {wishCount > 0 && (
        <button className="wish-link" onClick={() => navigate(`/t/${trip.id}/spots?f=undated`)}>
          <Icon name="landmark" /> 日付未定の行きたい場所 {wishCount}件
          <Icon name="chev" />
        </button>
      )}
      {outside.length > 0 && (
        <div className="banner warn" style={{ marginTop: 16 }}>
          <Icon name="alert" />
          <div className="grow">
            <b>{outside.every((p) => !p.date) ? `日付未定の予定が${outside.length}件あります` : `旅行期間外・日付未定の予定が${outside.length}件あります`}</b>
            {outside.slice(0, 3).map((p) => (
              <button key={p.id} className="text-btn" style={{ display: 'block', padding: '4px 0', minHeight: 32 }} onClick={() => setEditing(p)}>
                {p.date || '日付未定'} {p.title}
              </button>
            ))}
          </div>
        </div>
      )}

      </div>
      {!readOnly && (
        <button className="fab" aria-label="予定を追加" onClick={() => setEditing('new')}>
          <Icon name="plus" stroke={2} />
        </button>
      )}
      {editing && <PlanForm plan={editing === 'new' ? undefined : editing} date={date} dayPlans={plans} mapApp={mapApp} onClose={() => setEditing(null)} />}
    </div>
  );
}
