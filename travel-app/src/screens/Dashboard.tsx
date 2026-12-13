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
import { useAsync, useFitStep, useNow, useOnline, useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { NavBar } from '../ui/kit';
import { navigate, useRoute } from '../ui/router';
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
        {p?.endTime && <small>{p.startTime && p.endTime < p.startTime ? `翌${p.endTime}` : p.endTime}</small>}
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

  const tonightHotel = hotelForNight(ongoing ? localToday : trip.startDate, hotels);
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
    ...toBook.map((p) => ({ text: `予約する: ${p.title}`, go: `/t/${trip.id}/schedule?date=${p.date}&open=${p.id}`, tone: 'warn' as const })),
    ...tasksLeft.map((t) => ({ text: `${t.title}${t.due ? `（${fmtDateShort(t.due)}まで）` : ''}`, go: `/t/${trip.id}/packing?tab=tasks` })),
    ...flights.filter((f) => !f.bookingRef).map((f) => ({ text: `予約番号を登録: ${[f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト'}`, go: `/t/${trip.id}/bookings` })),
    ...hotels.filter((h) => !h.bookingRef).map((h) => ({ text: `予約番号を登録: ${h.name}`, go: `/t/${trip.id}/bookings` })),
  ];

  const title = destTitle(trip);
  const flightsSorted = [...flights].sort((a, b) => (flightTiming(a).depUtc ?? 0) - (flightTiming(b).depUtc ?? 0));

  const todoRows = [
    ...todo,
    ...(packLeft > 0 && phase.phase !== 'past' ? [{ text: `持ち物の準備（残り${packLeft}件）`, go: `/t/${trip.id}/packing`, tone: undefined }] : []),
  ];
  // 予約タブ: これからのフライト → まだ終わっていないホテル（今夜の宿を先頭）
  const upcomingFlights = flightsSorted.filter((f) => {
    const t = flightTiming(f).depUtc;
    return t === null || t > now - 3600000;
  });
  const hotelsSorted = [...hotels].sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
  const liveHotels = hotelsSorted.filter((h) => !localToday || h.checkOutDate >= localToday);
  const hotelList = tonightHotel ? [tonightHotel, ...liveHotels.filter((h) => h.id !== tonightHotel.id)] : liveHotels;
  const bookingRows = [
    ...(upcomingFlights.length ? upcomingFlights : flightsSorted.slice(-1)).map((f) => ({
      key: f.id,
      node: <FlightLine key={f.id} f={f} label={flightLabel(flightsSorted.indexOf(f), flights.length)} onOpen={() => navigate(`/t/${trip.id}/bookings`)} />,
    })),
    ...(hotelList.length ? hotelList : hotelsSorted.slice(-1)).map((h) => ({
      key: h.id,
      node: <StayLine key={h.id} h={h} label={tonightHotel && ongoing && h.id === tonightHotel.id ? '今夜' : undefined} onOpen={() => navigate(`/t/${trip.id}/bookings`)} />,
    })),
  ];

  type PanelKey = 'plan' | 'book' | 'todo' | 'wx';
  const panels: { key: PanelKey; label: string; count: number; tone?: string }[] = [
    ...(focusDate ? [{ key: 'plan' as const, label: ongoing ? '今日' : '初日', count: 0 }] : []),
    { key: 'book', label: '予約', count: 0 },
    { key: 'todo', label: 'やること', count: todoRows.length, tone: toBook.length || conflicts ? 'warn' : undefined },
    { key: 'wx', label: '天気', count: 0 },
  ];
  const qTab = useRoute().query.get('tab');
  const [panelSel, setPanel] = useState<PanelKey | null>(qTab === 'plan' || qTab === 'book' || qTab === 'todo' || qTab === 'wx' ? qTab : null);
  const panel: PanelKey = panelSel && panels.some((p) => p.key === panelSel) ? panelSel : panels[0].key;
  // 画面に収まるまで、タブの中の行数を減らす（縦スクロールなし）
  const ROWS = [6, 5, 4, 3, 2, 1, 1];
  const step = useFitStep(ROWS.length - 1, [panel, timeline.length, bookingRows.length, todoRows.length, tripWx.length, focus?.key ?? '', pinned.length]);
  const rows = ROWS[step];
  // いちばん詰めた段階では、すぐ見る書類のチップも省く（「すべて」から開ける）
  const showChips = step < ROWS.length - 1;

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
      {phase.phase === 'past' && (
        <button className="now-card tap" onClick={() => navigate(`/t/${trip.id}/journal`)}>
          <div className="grow">
            <b>旅の記録をまとめる</b>
            <div className="caption">写真・感想・評価・実際にかかった費用</div>
          </div>
          <span className="chev" style={{ color: 'var(--text3)' }}><Icon name="chev" size={16} /></span>
        </button>
      )}

      {/* 画面を縦にスクロールしないよう、予定・予約・やること・天気はタブで切り替える */}
      <div className="dash-tabs" role="tablist" aria-label="旅行の情報">
        {panels.map((p) => (
          <button key={p.key} role="tab" aria-selected={panel === p.key} className={panel === p.key ? 'on' : ''} onClick={() => setPanel(p.key)}>
            {p.label}
            {p.count > 0 && <span className={`count${p.tone ? ' ' + p.tone : ''}`}>{p.count}</span>}
          </button>
        ))}
      </div>

      <section className="dash-panel" role="tabpanel">
        {panel === 'plan' && focusDate && (
          <>
            <div className="panel-head">
              <span>{ongoing ? '今日' : '初日'} · {fmtDateShort(focusDate)}</span>
              <button onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}`)}>旅程を開く</button>
            </div>
            {timeline.length === 0 ? (
              <div className="hstack" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
                <span className="caption">予定はまだありません</span>
                <button className="btn small secondary" onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}&add=1`)}>
                  <Icon name="plus" /> 予定を追加
                </button>
              </div>
            ) : (
              <div className="timeline">
                {shown.slice(0, rows).map((it) => (
                  <TimelineRow key={it.key} it={it} nowMin={nowMin} isToday={isToday} />
                ))}
                {shown.length === 0 && focus && <span className="caption tl-empty">このあとの予定はありません</span>}
                {(hiddenBefore > 0 || moreAfter + Math.max(0, shown.length - rows) > 0) && (
                  <button className="text-btn tl-more" onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}`)}>
                    {[hiddenBefore > 0 ? `終了 ${hiddenBefore}件` : '', moreAfter + Math.max(0, shown.length - rows) > 0 ? `このあと ${moreAfter + Math.max(0, shown.length - rows)}件` : ''].filter(Boolean).join(' · ')}
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {panel === 'book' && (
          <>
            <div className="panel-head">
              <span>フライト {flights.length} · ホテル {hotels.length}</span>
              <span className="title-actions">
                {!readOnly && <button onClick={() => navigate(`/t/${trip.id}/import`)}>資料から追加</button>}
                <button onClick={() => navigate(`/t/${trip.id}/bookings`)}>すべて</button>
              </span>
            </div>
            {bookingRows.length === 0 ? (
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
            ) : (
              <div className="res-stack">
                {bookingRows.slice(0, rows).map((r) => r.node)}
                {bookingRows.length > rows && showChips && (
                  <button className="text-btn tl-more left" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
                    ほか {bookingRows.length - rows} 件
                  </button>
                )}
              </div>
            )}
            {showChips && pinnedChips}
          </>
        )}

        {panel === 'todo' && (
          <>
            {todoRows.length === 0 ? (
              <p className="caption" style={{ margin: '8px 0' }}>いまやることはありません</p>
            ) : (
              <div className="list">
                {todoRows.slice(0, rows).map((t, i) => (
                  <button key={i} className="row" onClick={() => navigate(t.go)}>
                    <span className={`dot-status${t.tone ? ' ' + t.tone : ''}`} />
                    <div className="grow label ellipsis">{t.text}</div>
                    <span className="chev"><Icon name="chev" /></span>
                  </button>
                ))}
              </div>
            )}
            {todoRows.length > rows && (
              <button className="text-btn tl-more left" onClick={() => navigate(`/t/${trip.id}/packing?tab=tasks`)}>
                ほか {todoRows.length - rows} 件
              </button>
            )}
          </>
        )}

        {panel === 'wx' && (
          <>
            {tripWx.length > 0 ? (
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
            ) : (
              <p className="caption hstack" style={{ margin: '8px 0', gap: 6 }}>
                <Icon name="cloudsun" size={16} />
                {isLatLng(trip.lat, trip.lng) && phase.phase === 'upcoming' && phase.daysUntil > 15
                  ? `天気予報は出発の約2週間前（${fmtDateShort(addDays(trip.startDate, -15))}頃）から表示されます`
                  : '旅行中の天気予報はまだありません'}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
