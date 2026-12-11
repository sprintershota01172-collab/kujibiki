import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { eachDate, fmtDate, fmtDuration, toMinutes, weekday } from '../lib/dates';
import { getKV } from '../lib/db';
import { directionsUrl, fmtKm, MODE_LABEL, type MapApp } from '../lib/geo';
import { fmtMoney, PLAN_LABEL } from '../lib/labels';
import { updateRecord } from '../lib/repo';
import { analyzeDay, bookingItemsForDate, sortPlans, type ScheduleWarning, type Segment } from '../lib/schedule';
import { tripPhase } from '../lib/tripStatus';
import type { Plan } from '../lib/types';
import { getWeather, weatherLabel } from '../lib/weather';
import { Empty } from '../ui/form';
import { Glyph, NavBar } from '../ui/kit';
import { useAsync, useTripRows } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { navigate, useRoute } from '../ui/router';
import { errorText, useToast } from '../ui/toast';
import { PlanForm } from './PlanForm';
import { ScheduleViewSwitch, SyncBadge, useTripCtx } from './TripShell';

function PlanCard({ plan, warnings, onOpen, readOnly }: { plan: Plan; warnings: ScheduleWarning[]; onOpen: () => void; readOnly: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: plan.id, disabled: readOnly });
  const L = PLAN_LABEL[plan.type];
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <div ref={setNodeRef} style={style}>
      <div className={`plan-card${isDragging ? ' dragging' : ''}${plan.visited ? ' visited' : ''}`}>
        <button className="main" onClick={onOpen} aria-label={`${plan.title}を開く`}>
          <div className="time">
            {plan.startTime || <span className="faint">--:--</span>}
            {plan.endTime && <small>{plan.endTime}</small>}
            {!plan.endTime && plan.durationMin ? <small>{fmtDuration(plan.durationMin)}</small> : null}
          </div>
          <Glyph icon={L.icon} color={L.color} />
          <div className="info">
            <b>{plan.title}</b>
            {plan.address && <div className="caption ellipsis">{plan.address.split(',')[0]}</div>}
            <div className="tags">
              {plan.visited && <span className="badge ok"><Icon name="check" stroke={2.5} />訪問済</span>}
              {plan.needsBooking && (plan.booked ? <span className="badge ok">予約済</span> : <span className="badge danger">要予約</span>)}
              {plan.favorite && <span className="badge warn"><Icon name="star" fill />お気に入り</span>}
              {plan.bookingRef && <span className="badge">#{plan.bookingRef}</span>}
              {plan.cost !== null && <span className="badge">{fmtMoney(plan.cost, plan.currency)}</span>}
              {plan.caution && <span className="badge warn"><Icon name="alert" />{plan.caution.slice(0, 14)}</span>}
              {plan.photoIds.length > 0 && <span className="badge"><Icon name="image" />{plan.photoIds.length}</span>}
            </div>
          </div>
        </button>
        {!readOnly && (
          <button className="handle" aria-label={`${plan.title}を並べ替え`} {...attributes} {...listeners}>
            <Icon name="grip" stroke={2.75} />
          </button>
        )}
      </div>
      {warnings.map((w, i) => (
        <div key={i} className={`warn-line ${w.level}`} role="note">
          <Icon name={w.level === 'error' ? 'xcircle' : 'alert'} />
          <span>{w.message}</span>
        </div>
      ))}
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
      <Icon name={MODE_ICON[seg.mode] ?? 'walk'} />
      {MODE_LABEL[seg.mode]} 約{fmtDuration(seg.minutes)} · {fmtKm(seg.km)}
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer">
          経路 <Icon name="external" />
        </a>
      )}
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
        <NavBar title="予定" sub={trip.name} backLabel="概要" onBack={() => navigate(`/t/${trip.id}`)} />
        <Empty icon="calendar" title="日程が未設定です" text="旅行の出発日と帰宅日を設定してください。" />
      </div>
    );

  const countByDay = (d: string) => plans.filter((p) => p.date === d).length;
  const outOfOrder = warnings.some((w) => w.message.includes('後ろに並んで'));

  return (
    <div className="screen">
      <NavBar
        title="予定"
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
        {days.map((d, i) => (
          <button key={d} role="tab" aria-selected={d === date} className={`${d === date ? 'on' : ''}${d === phase.today ? ' today' : ''}`} onClick={() => setDate(d)} aria-label={`${i + 1}日目 ${fmtDate(d)}`}>
            <span>{i + 1}日目</span>
            <b>{Number(d.slice(8))}</b>
            <span>{weekday(d)}</span>
            {countByDay(d) > 0 && <span className="n">{countByDay(d)}</span>}
          </button>
        ))}
      </div>

      <div className="day-head">
        <div style={{ minWidth: 0 }}>
          <h2>{fmtDate(date)}</h2>
          <div className="caption">
            {dayWx && (
              <>
                <Icon name={weatherLabel(dayWx.code).icon} />
                {weatherLabel(dayWx.code).label} {Math.round(dayWx.max)}°/{Math.round(dayWx.min)}°{dayWx.rain !== null ? ` · 降水${dayWx.rain}%` : ''}
                <span className="faint">·</span>
              </>
            )}
            予定 {dayPlans.length}件{dayCost > 0 && ` · ${fmtMoney(dayCost, trip.localCurrency)}`}
          </div>
        </div>
      </div>

      {bookings.length > 0 && (
        <div className="booking-strip">
          {bookings.map((b) => (
            <button key={b.key} className="booking-pill" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
              <span className="t">{b.time || '—'}</span>
              <Glyph icon={b.icon} color={b.kind.startsWith('flight') ? PLAN_LABEL.flight.color : PLAN_LABEL.hotel.color} />
              <span className="grow ellipsis" style={{ flex: 1 }}>
                <b>{b.title}</b> <span className="caption">{b.sub}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {dayPlans.length === 0 ? (
        <div className="card">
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
            <div className="plan-list">
              {dayPlans.map((p, i) => {
                const seg = i > 0 ? segments.find((s) => s.toId === p.id) : undefined;
                return (
                  <div key={p.id}>
                    {seg && <SegmentLine seg={seg} plans={dayPlans} mapApp={mapApp} />}
                    {i > 0 && !seg && <div className="seg-gap" />}
                    <PlanCard plan={p} warnings={warnings.filter((w) => w.planId === p.id)} onOpen={() => setEditing(p)} readOnly={readOnly} />
                  </div>
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      )}
      {!readOnly && dayPlans.length > 1 && <p className="caption faint" style={{ textAlign: 'center', marginTop: 12 }}>右端のつまみをドラッグして順番を変更</p>}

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
          <Icon name="plus" stroke={2.25} />
        </button>
      )}
      {editing && <PlanForm plan={editing === 'new' ? undefined : editing} date={date} dayPlans={plans} mapApp={mapApp} onClose={() => setEditing(null)} />}
    </div>
  );
}
