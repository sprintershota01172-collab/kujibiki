import { useLiveQuery } from 'dexie-react-hooks';
import { summarize } from '../lib/budget';
import { addDays, deviceTimeZone, fmtDate, fmtDateShort, fmtDuration, fmtRange, nowLabel, offsetLabel, toMinutes, tzDiffHours } from '../lib/dates';
import { db } from '../lib/db';
import { directionsUrl, isLatLng } from '../lib/geo';
import { fmtMoney, PLAN_LABEL } from '../lib/labels';
import { flightTiming, hotelForNight, mergedTimeline, sortPlans, type TimelineItem } from '../lib/schedule';
import { coverStyle, phaseLabel, tripPhase } from '../lib/tripStatus';
import { getWeather, weatherLabel } from '../lib/weather';
import { useAttachmentUrl } from '../ui/attachments';
import { useAsync, useNow, useOnline, useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { navigate } from '../ui/router';
import { MORE, SyncBadge, useTripCtx } from './TripShell';
import { getKV } from '../lib/db';
import type { MapApp } from '../lib/geo';

function TimelineRow({ it, nowMin, isToday }: { it: TimelineItem; nowMin: number; isToday: boolean }) {
  const { trip } = useTripCtx();
  const t = toMinutes(it.time);
  const p = it.plan;
  const end = p ? (toMinutes(p.endTime) ?? (t !== null && p.durationMin ? t + p.durationMin : t)) : t;
  const past = isToday && end !== null && end < nowMin;
  const now = isToday && t !== null && t <= nowMin && end !== null && end >= nowMin;
  const emoji = p ? PLAN_LABEL[p.type].emoji : it.emoji;
  return (
    <button
      className={`tl-item${past ? ' past' : ''}${now ? ' now' : ''}`}
      style={{ textAlign: 'left', width: '100%' }}
      onClick={() => navigate(p ? `/t/${trip.id}/schedule?date=${p.date}&open=${p.id}` : `/t/${trip.id}/bookings`)}
    >
      <div className="t">
        {it.time || '—'}
        {p?.endTime && <small>〜{p.endTime}</small>}
      </div>
      <div className="what">
        <b className="ellipsis">
          {emoji} {it.title}
          {now && <span className="badge accent" style={{ marginLeft: 6 }}>いま</span>}
        </b>
        {it.sub && <div className="caption ellipsis">{it.sub}</div>}
      </div>
    </button>
  );
}

export function Dashboard({ onMore }: { onMore: () => void }) {
  const { trip } = useTripCtx();
  const now = useNow(30000);
  const online = useOnline();
  const phase = tripPhase(trip, now);
  const plans = useTripRows('plans', trip.id) ?? [];
  const flights = useTripRows('flights', trip.id) ?? [];
  const hotels = useTripRows('hotels', trip.id) ?? [];
  const expenses = useTripRows('expenses', trip.id) ?? [];
  const packing = useTripRows('packing', trip.id) ?? [];
  const tasks = useTripRows('tasks', trip.id) ?? [];
  const docs = useTripRows('docs', trip.id) ?? [];
  const conflicts = useLiveQuery(() => db.conflicts.where('tripId').equals(trip.id).filter((c) => !c.resolved).count(), [trip.id]) ?? 0;
  const mapApp = useLiveQuery(() => getKV<MapApp>('mapApp', 'google'), []) ?? 'google';
  const photo = useAttachmentUrl(trip.cover.kind === 'photo' ? trip.cover.attachmentId : null);
  const wx = useAsync(async () => (isLatLng(trip.lat, trip.lng) ? getWeather(trip.lat!, trip.lng!) : null), [trip.lat, trip.lng, online]);

  const tz = trip.timezone;
  const localToday = phase.today;
  const focusDate = phase.phase === 'ongoing' ? localToday : phase.phase === 'upcoming' ? trip.startDate : '';
  const timeline = focusDate ? mergedTimeline(focusDate, plans, flights, hotels) : [];
  const nowMin = toMinutes(nowLabel(tz, now)) ?? 0;
  const isToday = focusDate === localToday;

  // 次の目的地（今日これからの、場所がある予定）
  const upcomingPlans = sortPlans(plans.filter((p) => p.date === localToday && (toMinutes(p.startTime) ?? 9999) >= nowMin - 10 && !p.visited));
  const nextPlace = phase.phase === 'ongoing' ? upcomingPlans.find((p) => p.address || isLatLng(p.lat, p.lng)) : undefined;

  const nextFlight = flights
    .map((f) => ({ f, t: flightTiming(f) }))
    .filter((x) => x.t.depUtc !== null && x.t.depUtc > now - 3600000)
    .sort((a, b) => a.t.depUtc! - b.t.depUtc!)[0];
  const tonight = hotelForNight(phase.phase === 'ongoing' ? localToday : trip.startDate, hotels) ?? [...hotels].sort((a, b) => a.checkInDate.localeCompare(b.checkInDate))[0];
  const s = summarize(expenses, trip.budget);
  const todayWx = wx.data?.data.days.find((d) => d.date === localToday);
  const tripWx = wx.data?.data.days.filter((d) => d.date >= trip.startDate && d.date <= trip.endDate) ?? [];
  const packLeft = packing.filter((p) => !p.checked).length;
  const tasksLeft = tasks.filter((t) => !t.done);
  const toBook = plans.filter((p) => p.needsBooking && !p.booked);
  const pinned = docs.filter((d) => d.pinned);
  const diff = tzDiffHours(deviceTimeZone(), tz, now);

  const todo: { text: string; go: string }[] = [
    ...tasksLeft.slice(0, 3).map((t) => ({ text: `${t.title}${t.due ? `（${fmtDateShort(t.due)}まで）` : ''}`, go: `/t/${trip.id}/packing?tab=tasks` })),
    ...toBook.slice(0, 3).map((p) => ({ text: `予約する: ${p.title}`, go: `/t/${trip.id}/schedule?date=${p.date}&open=${p.id}` })),
    ...(packLeft > 0 && phase.phase !== 'past' ? [{ text: `持ち物の準備（残り${packLeft}件）`, go: `/t/${trip.id}/packing` }] : []),
    ...flights.filter((f) => !f.bookingRef).slice(0, 2).map((f) => ({ text: `予約番号を登録: ${[f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト'}`, go: `/t/${trip.id}/bookings` })),
    ...hotels.filter((h) => !h.bookingRef).slice(0, 2).map((h) => ({ text: `予約番号を登録: ${h.name}`, go: `/t/${trip.id}/bookings` })),
    ...(conflicts > 0 ? [{ text: `同期の競合を確認（${conflicts}件）`, go: `/t/${trip.id}/share` }] : []),
  ];

  const todayBlock = (
    <section className={`card${phase.phase === 'ongoing' ? ' today-card' : ''}`} aria-labelledby="today-h">
      <div className="hstack" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <h2 id="today-h" style={{ margin: 0, fontSize: 19 }}>
          {phase.phase === 'ongoing' ? '今日の予定' : `初日の予定`}
          <span className="caption" style={{ marginLeft: 8, fontWeight: 400 }}>{fmtDate(focusDate)}</span>
        </h2>
        {todayWx && (
          <span className="caption">
            {weatherLabel(todayWx.code).emoji} {Math.round(todayWx.max)}°/{Math.round(todayWx.min)}°
          </span>
        )}
      </div>
      {timeline.length === 0 ? (
        <div className="caption" style={{ padding: '10px 0' }}>
          予定はまだありません。
          <button className="text-btn" onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}&add=1`)}>
            予定を追加
          </button>
        </div>
      ) : (
        <div className="timeline">
          {timeline.slice(0, 8).map((it) => (
            <TimelineRow key={it.key} it={it} nowMin={nowMin} isToday={isToday} />
          ))}
          {timeline.length > 8 && (
            <button className="text-btn" onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}`)}>
              ほか{timeline.length - 8}件を見る
            </button>
          )}
        </div>
      )}
    </section>
  );

  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" aria-label="旅行一覧" onClick={() => navigate('/')}>
          <Icon name="back" />
        </button>
        <div className="spacer" />
        <SyncBadge />
        <button className="icon-btn filled" aria-label="メニュー" onClick={onMore}>
          <Icon name="more" />
        </button>
      </div>

      <section className="hero" style={coverStyle(trip, photo.url)}>
        <div className="hstack" style={{ justifyContent: 'space-between' }}>
          <span className="badge" style={{ background: 'rgba(255,255,255,.9)', color: '#111' }}>{phaseLabel(phase)}</span>
          {phase.days > 0 && <span className="caption" style={{ color: '#fff' }}>{phase.nights > 0 ? `${phase.nights}泊${phase.days}日` : '日帰り'}</span>}
        </div>
        <h1 style={{ marginTop: 10 }}>{trip.name}</h1>
        <div className="meta">
          📍 {trip.destination}　{fmtRange(trip.startDate, trip.endDate)}
        </div>
        <div className="clock">
          {phase.phase === 'upcoming' && (
            <div>
              <b className="countdown">{phase.daysUntil}</b>
              <small>日後に出発</small>
            </div>
          )}
          <div>
            <b>{nowLabel(tz, now)}</b>
            <small>現地時間 {offsetLabel(tz, now)}{Math.abs(diff) >= 0.5 ? `（日本と${diff > 0 ? '+' : ''}${diff}時間）` : ''}</small>
          </div>
          <div>
            <b>{fmtDateShort(localToday)}</b>
            <small>現地の今日</small>
          </div>
          {wx.data?.data.current && (
            <div>
              <b>
                {weatherLabel(wx.data.data.current.code).emoji} {Math.round(wx.data.data.current.temp)}°
              </b>
              <small>{weatherLabel(wx.data.data.current.code).label}{wx.data.stale ? '（前回取得）' : ''}</small>
            </div>
          )}
        </div>
      </section>

      {phase.phase === 'ongoing' && nextPlace && (
        <section className="card" style={{ marginTop: 12 }} aria-label="次の目的地">
          <div className="next-card">
            <span className="row-icon" style={{ background: PLAN_LABEL[nextPlace.type].color, width: 44, height: 44, fontSize: 22, borderRadius: 12 }}>
              {PLAN_LABEL[nextPlace.type].emoji}
            </span>
            <div className="grow" style={{ minWidth: 0, flex: 1 }}>
              <div className="caption">次の目的地{nextPlace.startTime && ` · ${nextPlace.startTime}`}</div>
              <b className="ellipsis" style={{ display: 'block' }}>{nextPlace.title}</b>
              <div className="caption ellipsis">{nextPlace.address}</div>
            </div>
            {directionsUrl(nextPlace, trip.moveMode, mapApp) && (
              <a className="btn small" href={directionsUrl(nextPlace, trip.moveMode, mapApp)!} target="_blank" rel="noopener noreferrer">
                <Icon name="nav" /> 経路
              </a>
            )}
          </div>
        </section>
      )}

      {(phase.phase === 'ongoing' || phase.phase === 'upcoming') && <div style={{ marginTop: 12 }}>{todayBlock}</div>}

      <div className="grid2" style={{ marginTop: 12 }}>
        <button className="stat tap" style={{ textAlign: 'left' }} onClick={() => navigate(`/t/${trip.id}/budget`)}>
          <div className="k">{trip.budget > 0 ? '残り予算' : '支出合計'}</div>
          <div className="v" style={{ color: trip.budget > 0 && s.remaining < 0 ? 'var(--danger)' : undefined }}>
            {fmtMoney(trip.budget > 0 ? s.remaining : s.confirmed + s.planned, trip.homeCurrency)}
          </div>
          <div className="s">
            確定 {fmtMoney(s.confirmed, trip.homeCurrency)}
            {s.planned > 0 && ` · 予定 ${fmtMoney(s.planned, trip.homeCurrency)}`}
          </div>
          {trip.budget > 0 && (
            <div className={`progress${s.remaining < 0 ? ' over' : ''}`} style={{ marginTop: 8 }}>
              <span style={{ width: `${Math.min(100, ((s.confirmed + s.planned) / trip.budget) * 100)}%` }} />
            </div>
          )}
        </button>
        <button className="stat tap" style={{ textAlign: 'left' }} onClick={() => navigate(`/t/${trip.id}/packing`)}>
          <div className="k">準備</div>
          <div className="v">{packing.length ? `${Math.round(((packing.length - packLeft) / packing.length) * 100)}%` : '—'}</div>
          <div className="s">{packing.length ? `持ち物 残り${packLeft}件` : '持ち物リスト未作成'}</div>
          {packing.length > 0 && (
            <div className="progress ok" style={{ marginTop: 8 }}>
              <span style={{ width: `${((packing.length - packLeft) / packing.length) * 100}%` }} />
            </div>
          )}
        </button>
      </div>

      {(nextFlight || tonight) && (
        <>
          <div className="section-title">
            予約 <button onClick={() => navigate(`/t/${trip.id}/bookings`)}>すべて</button>
          </div>
          <div className="list">
            {nextFlight && (
              <button className="row indent" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
                <span className="row-icon" style={{ background: '#0A84FF' }}>✈️</span>
                <div className="grow">
                  <div className="label ellipsis">
                    {[nextFlight.f.airline, nextFlight.f.flightNo].filter(Boolean).join(' ') || 'フライト'} · {nextFlight.f.fromCode || nextFlight.f.fromName} → {nextFlight.f.toCode || nextFlight.f.toName}
                  </div>
                  <div className="sub">
                    {fmtDateShort(nextFlight.f.depDate)} {nextFlight.f.depTime} 発{nextFlight.f.depTerminal && ` · ${nextFlight.f.depTerminal}`}
                    {nextFlight.t.minutes ? ` · ${fmtDuration(nextFlight.t.minutes)}` : ''}
                    {nextFlight.f.seat && ` · 座席 ${nextFlight.f.seat}`}
                  </div>
                </div>
                {nextFlight.f.bookingRef ? <span className="badge ok">予約済</span> : <span className="badge warn">番号未登録</span>}
              </button>
            )}
            {tonight && (
              <button className="row indent" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
                <span className="row-icon" style={{ background: '#AF52DE' }}>🏨</span>
                <div className="grow">
                  <div className="label ellipsis">{tonight.name}</div>
                  <div className="sub ellipsis">
                    {fmtDateShort(tonight.checkInDate)} {tonight.checkInTime} IN 〜 {fmtDateShort(tonight.checkOutDate)} {tonight.checkOutTime} OUT
                  </div>
                </div>
                {tonight.bookingRef ? <span className="badge ok">予約済</span> : <span className="badge warn">番号未登録</span>}
              </button>
            )}
          </div>
        </>
      )}

      {todo.length > 0 && (
        <>
          <div className="section-title">未完了のタスク</div>
          <div className="list">
            {todo.slice(0, 6).map((t, i) => (
              <button key={i} className="row" onClick={() => navigate(t.go)}>
                <span className="check" aria-hidden="true" />
                <div className="grow label ellipsis">{t.text}</div>
                <span className="chev"><Icon name="chev" /></span>
              </button>
            ))}
          </div>
        </>
      )}

      {pinned.length > 0 && (
        <>
          <div className="section-title">
            すぐ見る書類 <button onClick={() => navigate(`/t/${trip.id}/docs`)}>すべて</button>
          </div>
          <div className="chips">
            {pinned.map((d) => (
              <button key={d.id} className="chip" onClick={() => navigate(`/t/${trip.id}/docs?open=${d.id}`)}>
                📄 {d.title}
              </button>
            ))}
          </div>
        </>
      )}

      {tripWx.length > 0 && (
        <>
          <div className="section-title">旅行中の天気</div>
          <div className="wx">
            {tripWx.map((d) => {
              const w = weatherLabel(d.code);
              return (
                <div key={d.date} className={d.date === localToday ? 'in' : ''} aria-label={`${fmtDate(d.date)} ${w.label}`}>
                  <div className="caption">{fmtDateShort(d.date).replace(/\(.\)/, '')}</div>
                  <div className="e">{w.emoji}</div>
                  <div>
                    <b>{Math.round(d.max)}°</b> <span className="faint">{Math.round(d.min)}°</span>
                  </div>
                  {d.rain !== null && <div className="caption">☔{d.rain}%</div>}
                </div>
              );
            })}
          </div>
        </>
      )}
      {!tripWx.length && isLatLng(trip.lat, trip.lng) && phase.phase === 'upcoming' && phase.daysUntil > 15 && (
        <p className="caption" style={{ margin: '16px 4px 0' }}>☁️ 天気予報は出発の約2週間前（{fmtDateShort(addDays(trip.startDate, -15))}頃）から表示されます</p>
      )}

      {phase.phase === 'past' && (
        <>
          <div style={{ marginTop: 12 }} />
          <button className="card tap" style={{ width: '100%', textAlign: 'left' }} onClick={() => navigate(`/t/${trip.id}/journal`)}>
            <b>📔 旅の記録</b>
            <div className="caption">写真・感想・評価・実際にかかった費用をまとめましょう</div>
          </button>
        </>
      )}

      <div className="section-title">ツール</div>
      <div className="quick-grid">
        {MORE.map((m) => (
          <button key={m.key} onClick={() => navigate(`/t/${trip.id}/${m.key}`)}>
            <span className="e" aria-hidden="true">{m.emoji}</span>
            {m.label.replace('・準備', '').replace('・メンバー', '')}
            {m.key === 'packing' && packLeft > 0 && phase.phase !== 'past' && <span className="dot">{packLeft}</span>}
            {m.key === 'share' && conflicts > 0 && <span className="dot">{conflicts}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
