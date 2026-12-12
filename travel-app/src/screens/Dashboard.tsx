import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { summarize } from '../lib/budget';
import { addDays, deviceTimeZone, fmtDate, fmtDateShort, fmtDuration, nowLabel, toMinutes, tzDiffHours } from '../lib/dates';
import { db, getKV } from '../lib/db';
import { directionsUrl, isLatLng, type MapApp } from '../lib/geo';
import { DOC_LABEL, fmtMoney } from '../lib/labels';
import { flightTiming, hotelForNight, mergedTimeline, type TimelineItem } from '../lib/schedule';
import { destTitle, nodeKind, tripPhase } from '../lib/tripStatus';
import { getWeather, weatherLabel } from '../lib/weather';
import { useAsync, useNow, useOnline, useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { NavBar, SectionTitle } from '../ui/kit';
import { navigate } from '../ui/router';
import { flightLabel, FlightLine, Hero, HeroCount, mdw, StayLine, tripDatesLine, useTripPhoto } from '../ui/visual';
import { SyncBadge, useTripCtx } from './TripShell';

function itemEnd(it: TimelineItem): number | null {
  const t = toMinutes(it.time);
  const p = it.plan;
  if (!p) return t;
  return toMinutes(p.endTime) ?? (t !== null && p.durationMin ? t + p.durationMin : t);
}


function TimelineRow({ it, nowMin, isToday }: { it: TimelineItem; nowMin: number; isToday: boolean }) {
  const { trip } = useTripCtx();
  const t = toMinutes(it.time);
  const end = itemEnd(it);
  const p = it.plan;
  const past = isToday && end !== null && end < nowMin;
  const now = isToday && t !== null && t <= nowMin && end !== null && end >= nowMin;
  return (
    <button
      className={`tl-item${past ? ' past' : ''}${now ? ' now' : ''}`}
      onClick={() => navigate(p ? `/t/${trip.id}/schedule?date=${p.date}&open=${p.id}` : `/t/${trip.id}/bookings`)}
    >
      <div className="t">
        {it.time || <span className="faint">—</span>}
        {p?.endTime && <small>{p.endTime}</small>}
      </div>
      <span className={`tl-node ${nodeKind(it.kind, p?.type)}`} aria-hidden="true">
        <Icon name={it.icon} />
      </span>
      <div className="what">
        <b>
          <span className="ellipsis">{it.title}</span>
          {now && <span className="badge accent">いま</span>}
          {p?.needsBooking && !p.booked && <span className="badge danger">要予約</span>}
        </b>
        {it.sub && <div className="caption ellipsis">{it.sub.split(',')[0]}</div>}
      </div>
    </button>
  );
}

export function Dashboard({ onMore }: { onMore: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const now = useNow(30000);
  const online = useOnline();
  const phase = tripPhase(trip, now);
  const plans = useTripRows('plans', trip.id) ?? [];
  const flights = useTripRows('flights', trip.id) ?? [];
  const hotels = useTripRows('hotels', trip.id) ?? [];
  const expenses = useTripRows('expenses', trip.id) ?? [];
  const packing = (useTripRows('packing', trip.id) ?? []).filter((i) => i.list !== 'souvenir');
  const tasks = useTripRows('tasks', trip.id) ?? [];
  const docs = useTripRows('docs', trip.id) ?? [];
  const conflicts = useLiveQuery(() => db.conflicts.where('tripId').equals(trip.id).filter((c) => !c.resolved).count(), [trip.id]) ?? 0;
  const mapApp = useLiveQuery(() => getKV<MapApp>('mapApp', 'google'), []) ?? 'google';
  const photo = useTripPhoto(trip);
  const wx = useAsync(async () => (isLatLng(trip.lat, trip.lng) ? getWeather(trip.lat!, trip.lng!) : null), [trip.lat, trip.lng, online]);

  const tz = trip.timezone;
  const localToday = phase.today;
  const ongoing = phase.phase === 'ongoing';
  const focusDate = ongoing ? localToday : phase.phase === 'upcoming' ? trip.startDate : '';
  const timeline = focusDate ? mergedTimeline(focusDate, plans, flights, hotels) : [];
  const nowMin = toMinutes(nowLabel(tz, now)) ?? 0;
  const isToday = focusDate === localToday;
  // 旅行中は終わった予定を畳み、いま・このあとの予定から4件だけ見せる（全体は「旅程」で）
  const firstLive = isToday ? timeline.findIndex((it) => (itemEnd(it) ?? 1e9) >= nowMin && !it.plan?.visited) : 0;
  const hiddenBefore = firstLive < 0 ? Math.max(0, timeline.length - 4) : firstLive;
  const shownAll = timeline.slice(hiddenBefore, hiddenBefore + 5);

  // いま／次の予定（旅行中のみ）
  const current = ongoing ? timeline.find((it) => {
    const t = toMinutes(it.time);
    const e = itemEnd(it);
    return t !== null && e !== null && t <= nowMin && e >= nowMin && !it.plan?.visited;
  }) : undefined;
  const nextItem = ongoing ? timeline.find((it) => (toMinutes(it.time) ?? -1) > nowMin && !it.plan?.visited) : undefined;
  const focus = current ?? nextItem;
  // 「いま／次」に出した予定は一覧で繰り返さない
  const shown = shownAll.filter((it) => it !== focus).slice(0, 4);
  const moreAfter = timeline.slice(hiddenBefore).filter((it) => it !== focus).length - shown.length;
  const focusUrl = focus?.plan && (focus.plan.address || isLatLng(focus.plan.lat, focus.plan.lng)) ? directionsUrl(focus.plan, trip.moveMode, mapApp) : null;

  const nextFlight = flights
    .map((f) => ({ f, t: flightTiming(f) }))
    .filter((x) => x.t.depUtc !== null && x.t.depUtc > now - 3600000)
    .sort((a, b) => a.t.depUtc! - b.t.depUtc!)[0];
  const tonightHotel = hotelForNight(ongoing ? localToday : trip.startDate, hotels);
  const hotel = tonightHotel ?? [...hotels].sort((a, b) => a.checkInDate.localeCompare(b.checkInDate))[0];
  const s = summarize(expenses, trip.budget);
  const spent = s.confirmed + s.planned;
  const current_wx = wx.data?.data.current;
  const todayWx = wx.data?.data.days.find((d) => d.date === localToday);
  const tripWx = wx.data?.data.days.filter((d) => d.date >= trip.startDate && d.date <= trip.endDate) ?? [];
  const packDone = packing.filter((p) => p.checked).length;
  const packLeft = packing.length - packDone;
  const tasksLeft = tasks.filter((t) => !t.done);
  const toBook = plans.filter((p) => p.needsBooking && !p.booked);
  const pinned = docs.filter((d) => d.pinned);
  const [showAllTodo, setShowAllTodo] = useState(false);
  const pinnedChips = pinned.length > 0 && (
    <div className="chips pinned-docs" aria-label="すぐ見る書類">
      {pinned.map((d) => (
        <button key={d.id} className="chip" onClick={() => navigate(`/t/${trip.id}/docs?open=${d.id}`)}>
          <Icon name={DOC_LABEL[d.type].icon} /> {d.title}
        </button>
      ))}
    </div>
  );
  const diff = tzDiffHours(deviceTimeZone(), tz, now);
  const wxNow = current_wx ? weatherLabel(current_wx.code) : todayWx ? weatherLabel(todayWx.code) : null;

  const todo: { text: string; go: string; tone?: 'danger' | 'warn' }[] = [
    ...(conflicts > 0 ? [{ text: `同期の競合を確認（${conflicts}件）`, go: `/t/${trip.id}/share`, tone: 'danger' as const }] : []),
    ...toBook.slice(0, 3).map((p) => ({ text: `予約する: ${p.title}`, go: `/t/${trip.id}/schedule?date=${p.date}&open=${p.id}`, tone: 'warn' as const })),
    ...tasksLeft.slice(0, 3).map((t) => ({ text: `${t.title}${t.due ? `（${fmtDateShort(t.due)}まで）` : ''}`, go: `/t/${trip.id}/packing?tab=tasks` })),
    ...flights.filter((f) => !f.bookingRef).slice(0, 2).map((f) => ({ text: `予約番号を登録: ${[f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト'}`, go: `/t/${trip.id}/bookings` })),
    ...hotels.filter((h) => !h.bookingRef).slice(0, 2).map((h) => ({ text: `予約番号を登録: ${h.name}`, go: `/t/${trip.id}/bookings` })),
  ];

  const title = destTitle(trip);
  const nextIdx = nextFlight ? flights.findIndex((f) => f.id === nextFlight.f.id) : -1;
  const flightsSorted = [...flights].sort((a, b) => (flightTiming(a).depUtc ?? 0) - (flightTiming(b).depUtc ?? 0));
  const nextOrder = nextFlight ? flightsSorted.findIndex((f) => f.id === nextFlight.f.id) : nextIdx;

  return (
    <div className="screen trip-overview">
      <NavBar
        over
        title={title}
        backLabel="旅行一覧"
        onBack={() => navigate('/')}
        right={
          <>
            <SyncBadge />
            <button className="icon-btn" aria-label="メニュー" onClick={onMore}>
              <Icon name="more" stroke={2.25} />
            </button>
          </>
        }
      />

      <Hero url={photo.url} credit={photo.credit} tone={photo.tone} className="hero-trip">
        <div className="hero-head trip-head">
          <div className="hero-main">
            {trip.name !== title && <div className="eyebrow on-photo">{trip.name}</div>}
            <h1 className="hero-title">{title}</h1>
            <div className="hero-sub">
              <span className="ellipsis">{tripDatesLine(trip, phase)}</span>
              {phase.phase === 'past' && <span>· 終了</span>}
            </div>
          </div>
          <HeroCount phase={phase} />
        </div>
      </Hero>

      <section className="facts" aria-label="旅行の状況">
        <div className="fact">
          <span className="k">現地{Math.abs(diff) >= 0.5 ? `（${diff > 0 ? '+' : '−'}${Math.abs(diff)}h）` : ''}</span>
          <b className="v">{nowLabel(tz, now)}</b>
        </div>
        <div className="fact">
          <span className="k" title={wxNow?.label}>
            {wxNow ? wxNow.label : '天気'}
            {wx.data?.stale ? '（前回）' : ''}
          </span>
          <b className="v">
            {wxNow ? (
              <>
                <Icon name={wxNow.icon} />
                {current_wx ? `${Math.round(current_wx.temp)}°` : todayWx ? `${Math.round(todayWx.max)}°` : '—'}
              </>
            ) : (
              <span className="faint">—</span>
            )}
          </b>
        </div>
        <button className="fact" onClick={() => navigate(`/t/${trip.id}/budget`)} aria-label={`予算: ${trip.budget > 0 ? `残り ${fmtMoney(s.remaining, trip.homeCurrency)}` : `支出合計 ${fmtMoney(spent, trip.homeCurrency)}`}`}>
          <span className="k">{trip.budget > 0 ? '残り予算' : '支出'}</span>
          <b className="v" style={{ color: trip.budget > 0 && s.remaining < 0 ? 'var(--danger)' : undefined }}>
            {fmtMoney(trip.budget > 0 ? s.remaining : spent, trip.homeCurrency)}
          </b>
          {trip.budget > 0 ? (
            <div className={`progress${s.remaining < 0 ? ' over' : ''}`}>
              <span style={{ width: `${Math.min(100, (spent / trip.budget) * 100)}%` }} />
            </div>
          ) : (
            <span className="s">予算未設定</span>
          )}
        </button>
        <button className="fact" onClick={() => navigate(`/t/${trip.id}/packing`)} aria-label={`持ち物: ${packing.length ? `${packDone}/${packing.length}` : '未作成'}`}>
          <span className="k">持ち物</span>
          <b className="v">{packing.length ? `${packDone}/${packing.length}` : '—'}</b>
          {packing.length > 0 ? (
            <div className="progress ok">
              <span style={{ width: `${(packDone / packing.length) * 100}%` }} />
            </div>
          ) : (
            <span className="s">未作成</span>
          )}
        </button>
      </section>

      <div className="dash-grid">
        <div>
          {focus && (
            <section className="now-card" aria-label={current ? '現在の予定' : '次の予定'}>
              <div className="grow">
                <div className="label">
                  <b>{current ? 'いま' : '次'}</b>
                  {focus.time && <span>{focus.time}{!current && toMinutes(focus.time) !== null ? ` · あと${fmtDuration(toMinutes(focus.time)! - nowMin)}` : ''}</span>}
                </div>
                <b className="ellipsis">{focus.title}</b>
                {focus.sub && <div className="caption ellipsis">{focus.sub.split(',')[0]}</div>}
              </div>
              {focusUrl && (
                <a className="btn small secondary" href={focusUrl} target="_blank" rel="noopener noreferrer">
                  <Icon name="nav" /> 経路
                </a>
              )}
            </section>
          )}

          {focusDate && (
            <section aria-labelledby="today-h">
              <h2 className="section-title" id="today-h">
                <span>
                  {ongoing ? '今日の予定' : '初日の予定'}
                  <small>{fmtDateShort(focusDate)}</small>
                </span>
                <button onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}`)}>旅程</button>
              </h2>
              {timeline.length === 0 ? (
                <div className="hstack" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
                  <span className="caption">予定はまだありません</span>
                  <button className="btn small secondary" onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}&add=1`)}>
                    <Icon name="plus" /> 予定を追加
                  </button>
                </div>
              ) : (
                <div className="timeline">
                  {shown.map((it) => (
                    <TimelineRow key={it.key} it={it} nowMin={nowMin} isToday={isToday} />
                  ))}
                  {shown.length === 0 && focus && <span className="caption tl-empty">このあとの予定はありません</span>}
                  {(hiddenBefore > 0 || moreAfter > 0) && (
                    <button className="text-btn tl-more" onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}`)}>
                      {[hiddenBefore > 0 ? `終了 ${hiddenBefore}件` : '', moreAfter > 0 ? `このあと ${moreAfter}件` : ''].filter(Boolean).join(' · ')}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {phase.phase === 'past' && (
            <button className="now-card tap" onClick={() => navigate(`/t/${trip.id}/journal`)}>
              <div className="grow">
                <b>旅の記録をまとめる</b>
                <div className="caption">写真・感想・評価・実際にかかった費用</div>
              </div>
              <span className="chev" style={{ color: 'var(--text3)' }}><Icon name="chev" size={16} /></span>
            </button>
          )}

          {(nextFlight || hotel) && (
            <section aria-label="予約">
              <h2 className="section-title">
                <span>予約</span>
                <span className="title-actions">
                  {!readOnly && <button onClick={() => navigate(`/t/${trip.id}/import`)}>資料から追加</button>}
                  <button onClick={() => navigate(`/t/${trip.id}/bookings`)}>すべて</button>
                </span>
              </h2>
              <div className="res-stack">
                {nextFlight && <FlightLine f={nextFlight.f} label={flightLabel(nextOrder, flights.length)} onOpen={() => navigate(`/t/${trip.id}/bookings`)} />}
                {hotel && <StayLine h={hotel} label={tonightHotel && ongoing ? '今夜' : undefined} onOpen={() => navigate(`/t/${trip.id}/bookings`)} />}
              </div>
              {pinnedChips}
            </section>
          )}
          {!nextFlight && !hotel && pinned.length > 0 && (
            <>
              <SectionTitle action="すべて" onAction={() => navigate(`/t/${trip.id}/docs`)}>すぐ見る書類</SectionTitle>
              {pinnedChips}
            </>
          )}
          {!nextFlight && !hotel && flights.length === 0 && hotels.length === 0 && phase.phase !== 'past' && (
            <div className="empty-actions">
              <button className="now-card tap" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
                <div className="grow">
                  <b>フライトとホテルを登録</b>
                  <div className="caption">便名・時刻・座席、チェックイン・予約番号</div>
                </div>
                <span className="chev" style={{ color: 'var(--text3)' }}><Icon name="chev" size={16} /></span>
              </button>
              {!readOnly && (
                <button className="now-card tap" onClick={() => navigate(`/t/${trip.id}/import`)}>
                  <div className="grow">
                    <b>資料を読み込む</b>
                    <div className="caption">旅程表・予約確認書のPDFや画像から一括登録</div>
                  </div>
                  <span className="chev" style={{ color: 'var(--text3)' }}><Icon name="chev" size={16} /></span>
                </button>
              )}
            </div>
          )}
        </div>

        <div>
          {todo.length > 0 && (
            <>
              <SectionTitle>やること</SectionTitle>
              <div className="list">
                {todo.slice(0, showAllTodo ? 8 : 3).map((t, i) => (
                  <button key={i} className="row" onClick={() => navigate(t.go)}>
                    <span className={`dot-status${t.tone ? ' ' + t.tone : ''}`} />
                    <div className="grow label ellipsis">{t.text}</div>
                    <span className="chev"><Icon name="chev" /></span>
                  </button>
                ))}
                {packLeft > 0 && phase.phase !== 'past' && (showAllTodo || todo.length < 3) && (
                  <button className="row" onClick={() => navigate(`/t/${trip.id}/packing`)}>
                    <span className="dot-status" />
                    <div className="grow label ellipsis">持ち物の準備（残り{packLeft}件）</div>
                    <span className="chev"><Icon name="chev" /></span>
                  </button>
                )}
                {!showAllTodo && todo.length > 3 && (
                  <button className="text-btn tl-more" onClick={() => setShowAllTodo(true)}>
                    ほか {todo.length - 3} 件
                  </button>
                )}
              </div>
            </>
          )}

          {tripWx.length > 0 && (
            <>
              <SectionTitle>旅行中の天気</SectionTitle>
              <div className="wx">
                {tripWx.map((d) => {
                  const w = weatherLabel(d.code);
                  const e = mdw(d.date);
                  return (
                    <div key={d.date} className={d.date === localToday ? 'in' : ''} aria-label={`${fmtDate(d.date)} ${w.label} 最高${Math.round(d.max)}度 最低${Math.round(d.min)}度`}>
                      <span className="wx-d">{e?.md}<small>({e?.wd})</small></span>
                      <span className="wx-t">
                        <Icon name={w.icon} />
                        <b>{Math.round(d.max)}°</b>
                        <span className="faint">{Math.round(d.min)}°</span>
                      </span>
                      {d.rain !== null && <span className="rain">{d.rain}%</span>}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {!tripWx.length && isLatLng(trip.lat, trip.lng) && phase.phase === 'upcoming' && phase.daysUntil > 15 && (
            <p className="caption hstack" style={{ margin: '20px 0 0', gap: 6 }}>
              <Icon name="cloudsun" size={16} /> 天気予報は出発の約2週間前（{fmtDateShort(addDays(trip.startDate, -15))}頃）から表示されます
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
