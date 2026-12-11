import { useLiveQuery } from 'dexie-react-hooks';
import { summarize } from '../lib/budget';
import { addDays, deviceTimeZone, fmtDate, fmtDateShort, fmtDuration, fmtRangeCompact, nowLabel, toMinutes, tzDiffHours } from '../lib/dates';
import { db, getKV } from '../lib/db';
import { directionsUrl, isLatLng, type MapApp } from '../lib/geo';
import { DOC_LABEL, fmtMoney, PLAN_LABEL } from '../lib/labels';
import { flightTiming, hotelForNight, mergedTimeline, type TimelineItem } from '../lib/schedule';
import { coverStyle, tripPhase } from '../lib/tripStatus';
import { getWeather, weatherLabel } from '../lib/weather';
import { useAttachmentUrl } from '../ui/attachments';
import { useAsync, useNow, useOnline, useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Glyph, NavBar, SectionTitle } from '../ui/kit';
import { navigate } from '../ui/router';
import { SyncBadge, useTripCtx } from './TripShell';

function itemEnd(it: TimelineItem): number | null {
  const t = toMinutes(it.time);
  const p = it.plan;
  if (!p) return t;
  return toMinutes(p.endTime) ?? (t !== null && p.durationMin ? t + p.durationMin : t);
}

function itemColor(it: TimelineItem): string {
  if (it.plan) return PLAN_LABEL[it.plan.type].color;
  if (it.kind === 'flight-dep' || it.kind === 'flight-arr') return PLAN_LABEL.flight.color;
  return PLAN_LABEL.hotel.color;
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
      <Glyph icon={it.icon} color={itemColor(it)} />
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
  const ongoing = phase.phase === 'ongoing';
  const focusDate = ongoing ? localToday : phase.phase === 'upcoming' ? trip.startDate : '';
  const timeline = focusDate ? mergedTimeline(focusDate, plans, flights, hotels) : [];
  const nowMin = toMinutes(nowLabel(tz, now)) ?? 0;
  const isToday = focusDate === localToday;

  // いま／次の予定（旅行中のみ）
  const current = ongoing ? timeline.find((it) => {
    const t = toMinutes(it.time);
    const e = itemEnd(it);
    return t !== null && e !== null && t <= nowMin && e >= nowMin && !it.plan?.visited;
  }) : undefined;
  const nextItem = ongoing ? timeline.find((it) => (toMinutes(it.time) ?? -1) > nowMin && !it.plan?.visited) : undefined;
  const focus = current ?? nextItem;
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
  const diff = tzDiffHours(deviceTimeZone(), tz, now);
  const wxNow = current_wx ? weatherLabel(current_wx.code) : todayWx ? weatherLabel(todayWx.code) : null;

  const todo: { text: string; go: string; tone?: 'danger' | 'warn' }[] = [
    ...(conflicts > 0 ? [{ text: `同期の競合を確認（${conflicts}件）`, go: `/t/${trip.id}/share`, tone: 'danger' as const }] : []),
    ...toBook.slice(0, 3).map((p) => ({ text: `予約する: ${p.title}`, go: `/t/${trip.id}/schedule?date=${p.date}&open=${p.id}`, tone: 'warn' as const })),
    ...tasksLeft.slice(0, 3).map((t) => ({ text: `${t.title}${t.due ? `（${fmtDateShort(t.due)}まで）` : ''}`, go: `/t/${trip.id}/packing?tab=tasks` })),
    ...flights.filter((f) => !f.bookingRef).slice(0, 2).map((f) => ({ text: `予約番号を登録: ${[f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト'}`, go: `/t/${trip.id}/bookings` })),
    ...hotels.filter((h) => !h.bookingRef).slice(0, 2).map((h) => ({ text: `予約番号を登録: ${h.name}`, go: `/t/${trip.id}/bookings` })),
  ];

  const phaseCell =
    phase.phase === 'ongoing'
      ? { k: '旅行中', v: `${phase.dayIndex}/${phase.days}日目` }
      : phase.phase === 'upcoming'
        ? { k: '出発まで', v: phase.daysUntil === 0 ? '今日' : phase.daysUntil === 1 ? '明日' : `${phase.daysUntil}日` }
        : phase.phase === 'past'
          ? { k: '旅行', v: '終了' }
          : { k: '日程', v: '未定' };

  return (
    <div className="screen">
      <NavBar
        backLabel="旅行一覧"
        onBack={() => navigate('/')}
        right={
          <>
            <SyncBadge />
            <button className="icon-btn" aria-label="メニュー" onClick={onMore}>
              <Icon name="more" stroke={2.5} />
            </button>
          </>
        }
      />

      <div className="trip-head">
        <span className="cover-thumb lg" style={coverStyle(trip, photo.url)} aria-hidden="true" />
        <div className="grow">
          <h1>{trip.name}</h1>
          <div className="meta">
            <Icon name="pin" />
            <span className="ellipsis">
              {trip.destination || '目的地未設定'} · {fmtRangeCompact(trip.startDate, trip.endDate)}
              {phase.days > 0 && ` · ${phase.nights > 0 ? `${phase.nights}泊${phase.days}日` : '日帰り'}`}
            </span>
          </div>
        </div>
      </div>

      <section className="status-strip" aria-label="旅行の状況">
        <div>
          <span>{phaseCell.k}</span>
          <b className={ongoing || phase.phase === 'upcoming' ? 'accent' : undefined}>{phaseCell.v}</b>
        </div>
        <div>
          <span>現地時間{Math.abs(diff) >= 0.5 ? ` ${diff > 0 ? '+' : '−'}${Math.abs(diff)}h` : ''}</span>
          <b>{nowLabel(tz, now)}</b>
        </div>
        <div>
          <span>
            {wxNow ? wxNow.label : '天気'}
            {wx.data?.stale ? '・前回' : ''}
          </span>
          <b>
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
      </section>

      <div className="dash-grid">
        <div>
          {focus && (
            <section className="card now-card" style={{ marginTop: 12 }} aria-label={current ? '現在の予定' : '次の予定'}>
              <Glyph icon={focus.icon} color={itemColor(focus)} size="lg" />
              <div className="grow">
                <div className="label">
                  {current ? 'いま' : '次の予定'}
                  {focus.time && <span className="faint" style={{ fontWeight: 500 }}>{focus.time}{!current && toMinutes(focus.time) !== null ? ` · あと${fmtDuration(toMinutes(focus.time)! - nowMin)}` : ''}</span>}
                </div>
                <b className="ellipsis">{focus.title}</b>
                {focus.sub && <div className="caption ellipsis">{focus.sub.split(',')[0]}</div>}
              </div>
              {focusUrl && (
                <a className="btn small" href={focusUrl} target="_blank" rel="noopener noreferrer">
                  <Icon name="nav" /> 経路
                </a>
              )}
            </section>
          )}

          {focusDate && (
            <section className="card" style={{ marginTop: 12 }} aria-labelledby="today-h">
              <div className="card-head">
                <h2 id="today-h">
                  {ongoing ? '今日の予定' : '初日の予定'}
                  <span className="caption" style={{ marginLeft: 8, fontWeight: 400 }}>{fmtDate(focusDate)}</span>
                </h2>
                <button className="text-btn" style={{ minHeight: 32, padding: '4px 0' }} onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}`)}>
                  すべて
                </button>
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
                  {timeline.slice(0, 7).map((it) => (
                    <TimelineRow key={it.key} it={it} nowMin={nowMin} isToday={isToday} />
                  ))}
                  {timeline.length > 7 && (
                    <button className="text-btn" style={{ alignSelf: 'flex-start', marginLeft: 54 }} onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}`)}>
                      ほか{timeline.length - 7}件
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {phase.phase === 'past' && (
            <button className="card tap now-card" style={{ marginTop: 12 }} onClick={() => navigate(`/t/${trip.id}/journal`)}>
              <Glyph icon="book" color="#8452C2" size="lg" />
              <div className="grow">
                <b>旅の記録をまとめる</b>
                <div className="caption">写真・感想・評価・実際にかかった費用</div>
              </div>
              <span className="chev" style={{ color: 'var(--text3)' }}><Icon name="chev" size={16} /></span>
            </button>
          )}
        </div>

        <div>
          <div className="grid2" style={{ marginTop: 12 }}>
            <button className="stat tap" onClick={() => navigate(`/t/${trip.id}/budget`)}>
              <div className="k"><Icon name="wallet" />{trip.budget > 0 ? '残り予算' : '支出合計'}</div>
              <div className="v" style={{ color: trip.budget > 0 && s.remaining < 0 ? 'var(--danger)' : undefined }}>
                {fmtMoney(trip.budget > 0 ? s.remaining : spent, trip.homeCurrency)}
              </div>
              <div className="s">{trip.budget > 0 ? `予算 ${fmtMoney(trip.budget, trip.homeCurrency)}` : `確定 ${fmtMoney(s.confirmed, trip.homeCurrency)}`}</div>
              {trip.budget > 0 && (
                <div className={`progress${s.remaining < 0 ? ' over' : ''}`}>
                  <span style={{ width: `${Math.min(100, (spent / trip.budget) * 100)}%` }} />
                </div>
              )}
            </button>
            <button className="stat tap" onClick={() => navigate(`/t/${trip.id}/packing`)}>
              <div className="k"><Icon name="checklist" />準備</div>
              <div className="v">{packing.length ? `${Math.round((packDone / packing.length) * 100)}%` : '—'}</div>
              <div className="s">{packing.length ? (packLeft ? `持ち物 残り${packLeft}件` : '持ち物 完了') : 'リスト未作成'}</div>
              {packing.length > 0 && (
                <div className="progress ok">
                  <span style={{ width: `${(packDone / packing.length) * 100}%` }} />
                </div>
              )}
            </button>
            <button className="stat tap" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
              <div className="k"><Icon name="plane" />次のフライト</div>
              {nextFlight ? (
                <>
                  <div className="v">{nextFlight.f.depTime || '--:--'}<span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text2)', marginLeft: 6 }}>{fmtDateShort(nextFlight.f.depDate)}</span></div>
                  <div className="s">
                    {[nextFlight.f.airline, nextFlight.f.flightNo].filter(Boolean).join(' ') || 'フライト'} · {nextFlight.f.fromCode || nextFlight.f.fromName}→{nextFlight.f.toCode || nextFlight.f.toName}
                  </div>
                </>
              ) : (
                <>
                  <div className="v faint">—</div>
                  <div className="s">{flights.length ? '予定されたフライトなし' : '未登録'}</div>
                </>
              )}
            </button>
            <button className="stat tap" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
              <div className="k"><Icon name="bed" />{tonightHotel && ongoing ? '今夜の宿' : 'ホテル'}</div>
              {hotel ? (
                <>
                  <div className="v" style={{ fontSize: 15, marginTop: 6 }}>{hotel.name}</div>
                  <div className="s">
                    IN {fmtDateShort(hotel.checkInDate)} {hotel.checkInTime}
                  </div>
                </>
              ) : (
                <>
                  <div className="v faint">—</div>
                  <div className="s">未登録</div>
                </>
              )}
            </button>
          </div>

          {todo.length > 0 && (
            <>
              <SectionTitle>やること</SectionTitle>
              <div className="list">
                {todo.slice(0, 5).map((t, i) => (
                  <button key={i} className="row" onClick={() => navigate(t.go)}>
                    <span className={`dot-status${t.tone ? ' ' + t.tone : ''}`} />
                    <div className="grow label ellipsis">{t.text}</div>
                    <span className="chev"><Icon name="chev" /></span>
                  </button>
                ))}
                {packLeft > 0 && phase.phase !== 'past' && todo.length < 5 && (
                  <button className="row" onClick={() => navigate(`/t/${trip.id}/packing`)}>
                    <span className="dot-status" />
                    <div className="grow label ellipsis">持ち物の準備（残り{packLeft}件）</div>
                    <span className="chev"><Icon name="chev" /></span>
                  </button>
                )}
              </div>
            </>
          )}

          {pinned.length > 0 && (
            <>
              <SectionTitle action="すべて" onAction={() => navigate(`/t/${trip.id}/docs`)}>すぐ見る書類</SectionTitle>
              <div className="chips">
                {pinned.map((d) => (
                  <button key={d.id} className="chip" onClick={() => navigate(`/t/${trip.id}/docs?open=${d.id}`)}>
                    <Icon name={DOC_LABEL[d.type].icon} /> {d.title}
                  </button>
                ))}
              </div>
            </>
          )}

          {tripWx.length > 0 && (
            <>
              <SectionTitle>旅行中の天気</SectionTitle>
              <div className="wx">
                {tripWx.map((d) => {
                  const w = weatherLabel(d.code);
                  return (
                    <div key={d.date} className={d.date === localToday ? 'in' : ''} aria-label={`${fmtDate(d.date)} ${w.label} 最高${Math.round(d.max)}度 最低${Math.round(d.min)}度`}>
                      <span className="caption">{fmtDateShort(d.date).replace(/\(.\)/, '')}</span>
                      <Icon name={w.icon} />
                      <span>
                        <b>{Math.round(d.max)}°</b> <span className="faint">{Math.round(d.min)}°</span>
                      </span>
                      {d.rain !== null && <span className="rain">{d.rain}%</span>}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {!tripWx.length && isLatLng(trip.lat, trip.lng) && phase.phase === 'upcoming' && phase.daysUntil > 15 && (
            <p className="caption hstack" style={{ margin: '16px 4px 0', gap: 6 }}>
              <Icon name="cloudsun" size={16} /> 天気予報は出発の約2週間前（{fmtDateShort(addDays(trip.startDate, -15))}頃）から表示されます
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
