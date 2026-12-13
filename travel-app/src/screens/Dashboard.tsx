import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { summarize } from '../lib/budget';
import { addDays, deviceTimeZone, fmtDate, fmtDateShort, fmtDuration, nowLabel, toMinutes, tzDiffHours } from '../lib/dates';
import { db, getKV } from '../lib/db';
import { directionsUrl, isLatLng, type MapApp } from '../lib/geo';
import { DOC_LABEL, fmtMoney } from '../lib/labels';
import { flightTiming, mergedTimeline, type TimelineItem } from '../lib/schedule';
import { destTitle, nodeKind, tripPhase } from '../lib/tripStatus';
import { getWeather, weatherLabel } from '../lib/weather';
import { useDaySwipe } from '../ui/daySwipe';
import { useAsync, useNow, useOnline, useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { NavBar } from '../ui/kit';
import { navigate, useRoute } from '../ui/router';
import { mdw } from '../ui/visual';
import { Sheet } from '../ui/Sheet';
import { MORE, openTripEdit, SyncBadge, useTripCtx } from './TripShell';
import { Glyph } from '../ui/kit';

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
      className={`tl-item${past ? ' past' : ''}${now ? ' now' : ''}${p?.needsBooking ? (p.booked ? ' bk-done' : ' bk-need') : ''}`}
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
          {p?.needsBooking && (p.booked ? <span className="badge bk-done">予約済</span> : <span className="badge bk-need">要予約</span>)}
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
  const wx = useAsync(async () => (isLatLng(trip.lat, trip.lng) ? getWeather(trip.lat!, trip.lng!) : null), [trip.lat, trip.lng, online]);

  const tz = trip.timezone;
  const localToday = phase.today;
  const ongoing = phase.phase === 'ongoing';
  const focusDate = ongoing ? localToday : phase.phase === 'upcoming' ? trip.startDate : '';
  const timeline = focusDate ? mergedTimeline(focusDate, plans, flights, hotels) : [];
  const nowMin = toMinutes(nowLabel(tz, now)) ?? 0;
  const isToday = focusDate === localToday;
  // 旅行中は終わった予定を畳む（全体は「旅程」で）
  const firstLive = isToday ? timeline.findIndex((it) => (itemEnd(it) ?? 1e9) >= nowMin && !it.plan?.visited) : 0;
  const hiddenBefore = firstLive < 0 ? Math.max(0, timeline.length - 4) : firstLive;

  // いま／次の予定（旅行中のみ）
  const current = ongoing ? timeline.find((it) => {
    const t = toMinutes(it.time);
    const e = itemEnd(it);
    return t !== null && e !== null && t <= nowMin && e >= nowMin && !it.plan?.visited;
  }) : undefined;
  const nextItem = ongoing ? timeline.find((it) => (toMinutes(it.time) ?? -1) > nowMin && !it.plan?.visited) : undefined;
  const focus = current ?? nextItem;
  const focusUrl = focus?.plan && (focus.plan.address || isLatLng(focus.plan.lat, focus.plan.lng)) ? directionsUrl(focus.plan, trip.moveMode, mapApp) : null;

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
  const statusLabel =
    phase.phase === 'ongoing' ? `旅行中 ${phase.dayIndex}/${phase.days}日目` : phase.phase === 'upcoming' ? (phase.daysUntil === 0 ? '今日出発' : phase.daysUntil === 1 ? '明日出発' : `あと ${phase.daysUntil} 日`) : phase.phase === 'past' ? '終了' : '日程未定';
  const flightsSorted = [...flights].sort((a, b) => (flightTiming(a).depUtc ?? 0) - (flightTiming(b).depUtc ?? 0));

  const todoRows = [
    ...todo,
    ...(packLeft > 0 && phase.phase !== 'past' ? [{ text: `持ち物の準備（残り${packLeft}件）`, go: `/t/${trip.id}/packing`, tone: undefined }] : []),
  ];
  // 出発前の結論: 最初のフライト（なければ初日の最初の予定）
  const firstUp: { title: string; when: string; go: string } | null = (() => {
    const f = flightsSorted[0];
    if (f) {
      const m = mdw(f.depDate);
      return {
        title: `${[f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト'}  ${f.fromCode || f.fromName || ''} → ${f.toCode || f.toName || ''}`.trim(),
        when: `${m ? `${m.md}(${m.wd})` : ''} ${f.depTime || ''}`.trim(),
        go: `/t/${trip.id}/bookings`,
      };
    }
    const it = timeline[0];
    if (it) return { title: it.title, when: `${fmtDateShort(trip.startDate)} ${it.time || ''}`.trim(), go: `/t/${trip.id}/schedule?date=${trip.startDate}` };
    return null;
  })();
  // ---- 日付の帯（天気つき）と、選んだ日の予定。タブをやめて「一日」を主役にする ----
  const days: string[] = [];
  if (trip.startDate && trip.endDate) for (let d = trip.startDate; d <= trip.endDate && days.length < 62; d = addDays(d, 1)) days.push(d);
  const wxBy = new Map(tripWx.map((d) => [d.date, d]));
  const qTab = useRoute().query.get('tab');
  const [todoOpen, setTodoOpen] = useState(qTab === 'todo');
  const [daySel, setDaySel] = useState<string | null>(null);
  const [dayDir, setDayDir] = useState<'' | 'r' | 'l'>('');
  const day = daySel && days.includes(daySel) ? daySel : focusDate && days.includes(focusDate) ? focusDate : (days[0] ?? '');
  const pickDay = (d: string) => {
    if (d === day) return;
    setDayDir(d > day ? 'r' : 'l');
    setDaySel(d);
  };
  const isFocusDay = !!day && day === focusDate;
  // 今日（旅行中）は終わった予定を畳み、「いま／次」に出した予定は繰り返さない
  const dayList = !day ? [] : isFocusDay ? timeline.slice(hiddenBefore).filter((it) => it !== focus) : mergedTimeline(day, plans, flights, hotels);
  const dayHidden = isFocusDay ? hiddenBefore : 0;
  const dayCount = isFocusDay ? timeline.length : dayList.length;
  const stripRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const dayIdx = days.indexOf(day);
  useDaySwipe(panelRef, {
    target: '.day-tl',
    canPrev: dayIdx > 0,
    canNext: dayIdx >= 0 && dayIdx < days.length - 1,
    onPrev: () => pickDay(days[dayIdx - 1]),
    onNext: () => pickDay(days[dayIdx + 1]),
  });
  const firstScroll = useRef(true);
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>('.ov-day.on');
    if (!strip || !el) return;
    const left = el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2;
    strip.scrollTo({ left, behavior: firstScroll.current ? 'auto' : 'smooth' });
    firstScroll.current = false;
  }, [day, days.length]);
  const todoWarn = toBook.length > 0 || conflicts > 0;
  const noWxNote = tripWx.length === 0 && isLatLng(trip.lat, trip.lng) && phase.phase === 'upcoming' && phase.daysUntil > 15 ? `天気は${fmtDateShort(addDays(trip.startDate, -15))}頃から` : '';

  return (
    <div className="screen framed trip-overview">
      <NavBar
        title={title}
        sub={`${statusLabel}${phase.days > 0 ? ` · ${phase.nights > 0 ? `${phase.nights}泊${phase.days}日` : '日帰り'}` : ''}`}
        backLabel="旅行一覧"
        onBack={() => navigate('/')}
        right={
          <>
            <SyncBadge />
            <button className="icon-btn" aria-label={conflicts > 0 ? `メニュー（確認が必要な変更 ${conflicts}件）` : 'メニュー'} onClick={onMore} style={{ position: 'relative' }}>
              <Icon name="more" stroke={2.25} />
              {conflicts > 0 && <span className="tab-dot">{conflicts}</span>}
            </button>
          </>
        }
      />

      {/* 枠1（全ページ同じ位置・同じ高さ）: 情報を短い札にして1行に並べる（横にスクロール） */}
      <div className="frame-top info-line trip-head-v11" aria-label="旅行の状況">
        {focusUrl && (
          <a className="info-chip go" href={focusUrl} target="_blank" rel="noopener noreferrer" aria-label={`${focus?.title ?? ''}への経路`}>
            <Icon name="nav" /> 経路
          </a>
        )}
        <span className="info-chip">
          現地 {nowLabel(tz, now)}
          {Math.abs(diff) >= 0.5 ? `（${diff > 0 ? '+' : '−'}${Math.abs(diff)}h）` : ''}
        </span>
        {wxNow && (
          <span className="info-chip" title={wxNow.label}>
            <Icon name={wxNow.icon} />
            {wxNow.label} {current_wx ? `${Math.round(current_wx.temp)}°` : todayWx ? `${Math.round(todayWx.max)}°` : ''}
            {wx.data?.stale ? '（前回）' : ''}
          </span>
        )}
        <button className="info-chip" onClick={() => navigate(`/t/${trip.id}/packing`)}>
          持ち物 {packing.length ? `${packDone}/${packing.length}` : '未作成'}
        </button>
        {todoRows.length > 0 && (
          <button className={`info-chip${todoWarn ? ' need' : ''}`} onClick={() => setTodoOpen(true)}>
            やること {todoRows.length}
          </button>
        )}
      </div>

      {/* 枠2: 切り替え（日付） */}
      <div className="frame-ctl">
        {days.length > 0 ? (
          <div className="ov-days" ref={stripRef} aria-label="日付を選ぶ">
            {days.map((d, i) => {
              const e = mdw(d);
              const w = wxBy.get(d);
              const wl = w ? weatherLabel(w.code) : null;
              return (
                <button key={d} className={`ov-day${d === day ? ' on' : ''}${d === localToday ? ' today' : ''}${localToday && d < localToday ? ' done' : ''}`} aria-pressed={d === day} aria-label={`${fmtDate(d)}${wl ? ` ${wl.label} 最高${Math.round(w!.max)}度` : ''}`} onClick={() => pickDay(d)}>
                  <span className="dp-k">{d === localToday ? '今日' : `${i + 1}日目`}</span>
                  <span className="dp-d">
                    {e?.md}
                    <small>{e?.wd}</small>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <span className="caption">日程が未定です</span>
        )}
      </div>

      {/* 枠3（いちばん大きい）: 選んだ日の予定。全部を並べ、枠の中でスクロール */}
      {days.length > 0 ? (
        <div className="frame-main ov-split">
        <section className="day-panel ov-sched" ref={panelRef} aria-label={`${fmtDate(day)}の予定`}>
          <div className="panel-head">
            <span>
              {fmtDateShort(day)}
              {(() => {
                const w = wxBy.get(day);
                if (!w) return noWxNote ? ` · ${noWxNote}` : '';
                const wl = weatherLabel(w.code);
                return (
                  <span className="wx-inline">
                    {' · '}
                    <Icon name={wl.icon} />
                    {wl.label} {Math.round(w.max)}°
                  </span>
                );
              })()}
              {' · '}予定 {dayCount}
            </span>
            <button onClick={() => navigate(`/t/${trip.id}/schedule?date=${day}`)}>旅程を開く</button>
          </div>
          <div key={day} className={`day-tl${dayDir ? ` in-${dayDir}` : ''}`}>
            {dayList.length === 0 && !(isFocusDay && focus) ? (
              <div className="hstack day-empty">
                <span className="caption">{isFocusDay && dayHidden > 0 ? '今日の予定はすべて終わりました' : '予定はまだありません'}</span>
                {!readOnly && (
                  <button className="btn small secondary" onClick={() => navigate(`/t/${trip.id}/schedule?date=${day}&add=1`)}>
                    <Icon name="plus" /> 予定を追加
                  </button>
                )}
              </div>
            ) : (
              <div className="timeline">
                {dayList.map((it, k) => (
                  <div key={it.key} className="tl-pop" style={{ ['--k' as string]: Math.min(k, 8) } as CSSProperties}>
                    <TimelineRow it={it} nowMin={nowMin} isToday={day === localToday} />
                  </div>
                ))}
                {dayList.length === 0 && focus && <span className="caption tl-empty">このあとの予定はありません</span>}
                {dayHidden > 0 && (
                  <button className="text-btn tl-more" onClick={() => navigate(`/t/${trip.id}/schedule?date=${day}`)}>
                    終了 {dayHidden}件
                  </button>
                )}
              </div>
            )}
          </div>
          {pinned.length > 0 && pinnedChips}
        </section>

          <aside className="ov-side" aria-label="予定・お金・予約">
            {focus ? (
              <div className="side-tile">
                <span className="st-k">{current ? 'いま' : '次の予定'}</span>
                <span className="st-v">{focus.time || '—'}{!current && toMinutes(focus.time) !== null ? ` あと${fmtDuration(toMinutes(focus.time)! - nowMin)}` : ''}</span>
                <span className="st-s clamp2">{focus.title}</span>
              </div>
            ) : phase.phase === 'past' ? (
              <button className="side-tile" onClick={() => navigate(`/t/${trip.id}/journal`)}>
                <span className="st-k">旅の記録</span>
                <span className="st-s clamp2">写真・感想・費用をまとめる</span>
              </button>
            ) : (
              <button className="side-tile" onClick={() => firstUp && navigate(firstUp.go)} disabled={!firstUp}>
                <span className="st-k">最初の予定</span>
                <span className="st-v">{firstUp?.when || '—'}</span>
                <span className="st-s clamp2">{firstUp?.title || '未登録'}</span>
              </button>
            )}
            <button className={`side-tile${trip.budget > 0 && s.remaining < 0 ? ' danger' : ''}`} onClick={() => navigate(`/t/${trip.id}/budget`)}>
              <span className="st-k">{trip.budget > 0 ? '残りの金額' : '支出'}</span>
              <span className="st-v">{fmtMoney(trip.budget > 0 ? s.remaining : spent, trip.homeCurrency)}</span>
              {trip.budget > 0 ? (
                <>
                  <span className="st-bar"><i style={{ width: `${Math.min(100, (spent / trip.budget) * 100)}%` }} /></span>
                  <span className="st-s">{Math.round((spent / trip.budget) * 100)}% 使用</span>
                </>
              ) : (
                <span className="st-s">予算未設定</span>
              )}
            </button>
            <button className="side-tile" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
              <span className="st-k"><Icon name="ticket" /> 予約</span>
              <span className="st-v">フライト {flights.length} · 宿 {hotels.length}</span>
              <span className={`st-s${toBook.length ? ' need' : ''}`}>{toBook.length ? `未予約 ${toBook.length}件` : '予約もれなし'}</span>
            </button>
            <button className="side-tile" onClick={() => navigate(`/t/${trip.id}/budget`)}>
              <span className="st-k"><Icon name="wallet" /> お金</span>
              <span className="st-v">支出 {fmtMoney(spent, trip.homeCurrency)}</span>
              <span className={`st-s${s.unpaid > 0 ? ' need' : ''}`}>未払い {fmtMoney(s.unpaid, trip.homeCurrency)}</span>
            </button>
          </aside>
        </div>
      ) : (
        <div className="frame-main ov-split">
        <section className="day-panel draft ov-sched" aria-label="日程">
          <p className="caption">日程を決めると、一日ごとの予定と天気がここに並びます。</p>
          {!readOnly && (
            <button className="btn small" onClick={openTripEdit}>
              <Icon name="calendar" /> 日程を決める
            </button>
          )}
        </section>

          <aside className="ov-side" aria-label="予定・お金・予約">
            {focus ? (
              <div className="side-tile">
                <span className="st-k">{current ? 'いま' : '次の予定'}</span>
                <span className="st-v">{focus.time || '—'}{!current && toMinutes(focus.time) !== null ? ` あと${fmtDuration(toMinutes(focus.time)! - nowMin)}` : ''}</span>
                <span className="st-s clamp2">{focus.title}</span>
              </div>
            ) : phase.phase === 'past' ? (
              <button className="side-tile" onClick={() => navigate(`/t/${trip.id}/journal`)}>
                <span className="st-k">旅の記録</span>
                <span className="st-s clamp2">写真・感想・費用をまとめる</span>
              </button>
            ) : (
              <button className="side-tile" onClick={() => firstUp && navigate(firstUp.go)} disabled={!firstUp}>
                <span className="st-k">最初の予定</span>
                <span className="st-v">{firstUp?.when || '—'}</span>
                <span className="st-s clamp2">{firstUp?.title || '未登録'}</span>
              </button>
            )}
            <button className={`side-tile${trip.budget > 0 && s.remaining < 0 ? ' danger' : ''}`} onClick={() => navigate(`/t/${trip.id}/budget`)}>
              <span className="st-k">{trip.budget > 0 ? '残りの金額' : '支出'}</span>
              <span className="st-v">{fmtMoney(trip.budget > 0 ? s.remaining : spent, trip.homeCurrency)}</span>
              {trip.budget > 0 ? (
                <>
                  <span className="st-bar"><i style={{ width: `${Math.min(100, (spent / trip.budget) * 100)}%` }} /></span>
                  <span className="st-s">{Math.round((spent / trip.budget) * 100)}% 使用</span>
                </>
              ) : (
                <span className="st-s">予算未設定</span>
              )}
            </button>
            <button className="side-tile" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
              <span className="st-k"><Icon name="ticket" /> 予約</span>
              <span className="st-v">フライト {flights.length} · ホテル {hotels.length}</span>
              <span className={`st-s${toBook.length ? ' need' : ''}`}>{toBook.length ? `未予約 ${toBook.length}件` : '予約もれなし'}</span>
            </button>
            <button className="side-tile" onClick={() => navigate(`/t/${trip.id}/budget`)}>
              <span className="st-k"><Icon name="wallet" /> お金</span>
              <span className="st-v">支出 {fmtMoney(spent, trip.homeCurrency)}</span>
              <span className={`st-s${s.unpaid > 0 ? ' need' : ''}`}>未払い {fmtMoney(s.unpaid, trip.homeCurrency)}</span>
            </button>
          </aside>
        </div>
      )}

      {/* その他の機能を、メニューを開かなくても見える場所に並べる */}
      <nav className="tool-strip" aria-label="旅の道具">
        {MORE.filter((m) => m.key !== 'bookings' && m.key !== 'budget').map((m) => {
          const n = m.key === 'spots' ? toBook.length : m.key === 'packing' ? packLeft + tasksLeft.length : 0;
          return (
            <button key={m.key} className="tool" onClick={() => navigate(`/t/${trip.id}/${m.key}`)}>
              <Glyph icon={m.icon} size="lg" />
              <span className="tool-l">{m.label}</span>
              {n > 0 && <span className={`tool-n${m.key === 'spots' ? ' need' : ''}`}>{n}</span>}
            </button>
          );
        })}
        <button className={`tool${todoWarn ? ' warn' : ''}`} onClick={() => setTodoOpen(true)} aria-label={`やること ${todoRows.length}件`}>
          <Glyph icon="checklist" size="lg" />
          <span className="tool-l">やること</span>
          {todoRows.length > 0 && <span className={`tool-n${todoWarn ? ' need' : ''}`}>{todoRows.length}</span>}
        </button>
        <button className="tool" onClick={onMore} aria-label="すべての機能">
          <Glyph icon="grid" size="lg" />
          <span className="tool-l">すべて</span>
        </button>
      </nav>

      {todoOpen && (
        <Sheet title="やること" onClose={() => setTodoOpen(false)}>
          {todoRows.length === 0 ? (
            <p className="caption" style={{ margin: '8px 0 16px' }}>
              いまやることはありません
            </p>
          ) : (
            <div className="list">
              {todoRows.map((t, i) => (
                <button key={i} className="row" onClick={() => navigate(t.go)}>
                  <span className={`dot-status${t.tone ? ' ' + t.tone : ''}`} />
                  <div className="grow label ellipsis">{t.text}</div>
                  <span className="chev">
                    <Icon name="chev" />
                  </span>
                </button>
              ))}
            </div>
          )}
          <button className="text-btn" style={{ margin: '10px 0 4px' }} onClick={() => navigate(`/t/${trip.id}/packing?tab=tasks`)}>
            タスクと持ち物を開く
          </button>
        </Sheet>
      )}
    </div>
  );
}
