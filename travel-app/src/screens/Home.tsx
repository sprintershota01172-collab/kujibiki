import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { fmtDateShort, nowLabel, toMinutes } from '../lib/dates';
import { db } from '../lib/db';
import { listByTrip, listTrips } from '../lib/repo';
import { flightTiming, hotelForNight, mergedTimeline } from '../lib/schedule';
import { destTitle, tripPhase, type TripPhase } from '../lib/tripStatus';
import type { Flight, Hotel, Plan, Trip } from '../lib/types';
import { useNow } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { navigate } from '../ui/router';
import { EdRange, edDate, flightLabel, FlightTicket, Hero, useTripPhoto } from '../ui/visual';
import { TripForm } from './TripForm';

interface TripData {
  trip: Trip;
  flights: Flight[];
  hotels: Hotel[];
  plans: Plan[];
  toBook: { text: string; go: string }[];
}

async function loadTrips(): Promise<TripData[]> {
  const trips = await listTrips();
  return Promise.all(
    trips.map(async (trip) => {
      const [flights, hotels, plans] = await Promise.all([listByTrip('flights', trip.id), listByTrip('hotels', trip.id), listByTrip('plans', trip.id)]);
      flights.sort((a, b) => (flightTiming(a).depUtc ?? 0) - (flightTiming(b).depUtc ?? 0));
      hotels.sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
      const toBook = [
        ...plans.filter((p) => p.needsBooking && !p.booked).map((p) => ({ text: `予約する — ${p.title}`, go: `/t/${trip.id}/schedule?date=${p.date}&open=${p.id}` })),
        ...flights.filter((f) => !f.bookingRef).map((f) => ({ text: `予約番号を登録 — ${[f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト'}`, go: `/t/${trip.id}/bookings` })),
        ...hotels.filter((h) => !h.bookingRef).map((h) => ({ text: `予約番号を登録 — ${h.name}`, go: `/t/${trip.id}/bookings` })),
      ];
      return { trip, flights, hotels, plans, toBook };
    }),
  );
}

function nightsLabel(p: TripPhase): string {
  if (p.days <= 0) return '';
  return p.nights > 0 ? `${p.nights}泊${p.days}日` : '日帰り';
}

/** 次の旅（または旅行中）の大判ビジュアルと、旅のあらまし */
function Feature({ d, now }: { d: TripData; now: number }) {
  const { trip, flights, hotels, plans } = d;
  const p = tripPhase(trip, now);
  const photo = useTripPhoto(trip);
  const ongoing = p.phase === 'ongoing';
  const title = destTitle(trip);
  const showName = trip.name && trip.name !== title;
  const open = () => navigate(`/t/${trip.id}`);

  const focusDate = ongoing ? p.today : trip.startDate;
  const timeline = focusDate ? mergedTimeline(focusDate, plans, flights, hotels) : [];
  const nowMin = toMinutes(nowLabel(trip.timezone, now)) ?? 0;
  const upcomingItems = ongoing ? timeline.filter((it) => (toMinutes(it.time) ?? 1e9) >= nowMin - 30 && !it.plan?.visited) : timeline;
  const nextFlights = flights.filter((f) => {
    const t = flightTiming(f).depUtc;
    return t === null || t > now - 3 * 3600000;
  });
  const flight = nextFlights[0];
  const flightIdx = flight ? flights.indexOf(flight) : -1;
  const hotel = hotelForNight(focusDate, hotels) ?? hotels.find((h) => h.checkOutDate >= focusDate) ?? hotels[0];
  const fd = edDate(focusDate);

  return (
    <>
      <Hero url={photo.url} credit={photo.credit} tone={photo.tone} className="hero-home" onOpen={open} openLabel={`${trip.name}を開く`}>
        <div className="eyebrow on-photo">
          {ongoing ? 'NOW TRAVELLING' : p.phase === 'past' ? 'LAST JOURNEY' : 'NEXT JOURNEY'} <span className="ja">· {ongoing ? '旅行中' : p.phase === 'past' ? '最近の旅' : '次の旅'}</span>
        </div>
        <h2 className="hero-title">{title}</h2>
        {showName && <div className="hero-sub">{trip.name}</div>}
        <div className="hero-dates">
          <EdRange start={trip.startDate} end={trip.endDate} />
          {nightsLabel(p) && <span className="hero-nights">{nightsLabel(p)}</span>}
          {trip._shared === 1 && (
            <span className="hero-nights">
              <Icon name="users" size={12} /> 共有
            </span>
          )}
        </div>
      </Hero>

      <button className="band countdown" onClick={open} aria-label={`${trip.name}を開く`}>
        {ongoing ? (
          <>
            <span className="cd-num display-num">
              {p.dayIndex}
              <small>/{p.days}</small>
            </span>
            <span className="cd-label">
              <b>DAY {p.dayIndex}</b>
              <span>旅行 {p.dayIndex}日目 · 現地 {nowLabel(trip.timezone, now)}</span>
            </span>
          </>
        ) : p.phase === 'upcoming' ? (
          <>
            <span className="cd-num display-num">{p.daysUntil === 0 ? '0' : p.daysUntil}</span>
            <span className="cd-label">
              <b>{p.daysUntil === 0 ? 'DEPARTURE TODAY' : p.daysUntil === 1 ? 'DAY TO GO' : 'DAYS TO GO'}</b>
              <span>{p.daysUntil === 0 ? '今日出発です' : p.daysUntil === 1 ? '明日出発' : `出発まであと${p.daysUntil}日`}</span>
            </span>
          </>
        ) : (
          <span className="cd-label">
            <b>{p.phase === 'past' ? 'JOURNEY COMPLETE' : 'DATES TO BE SET'}</b>
            <span>{p.phase === 'past' ? '旅の記録をまとめましょう' : '日程を決めると旅程を組み立てられます'}</span>
          </span>
        )}
        <span className="cd-go" aria-hidden="true">
          <Icon name="arrow" size={18} />
        </span>
      </button>

      <div className="brief">
        {flight && (
          <section className="brief-block" aria-label="フライト">
            <FlightTicket f={flight} label={flightLabel(flightIdx, flights.length)} compact onOpen={() => navigate(`/t/${trip.id}/bookings`)} />
          </section>
        )}
        {hotel && (
          <button className="brief-block stay" onClick={() => navigate(`/t/${trip.id}/bookings`)} aria-label={`${hotel.name}の予約を開く`}>
            <span className="eyebrow">
              STAY <span className="ja">· 宿泊</span>
            </span>
            <b className="stay-name">{hotel.name}</b>
            <span className="stay-dates">
              <span>
                <small>IN</small>
                {edDate(hotel.checkInDate)?.md ?? '—'} {hotel.checkInTime}
              </span>
              <i aria-hidden="true" />
              <span>
                <small>OUT</small>
                {edDate(hotel.checkOutDate)?.md ?? '—'} {hotel.checkOutTime}
              </span>
            </span>
          </button>
        )}
        {fd && (
          <section className="brief-block" aria-label={ongoing ? '今日の予定' : '初日の予定'}>
            <div className="brief-head">
              <span className="eyebrow">
                {ongoing ? 'TODAY' : 'DAY 1'} <span className="ja">· {ongoing ? '今日の予定' : '初日の予定'}</span>
              </span>
              <span className="brief-date">
                {fd.md} {fd.wd}
              </span>
            </div>
            {upcomingItems.length === 0 ? (
              <p className="caption" style={{ margin: '6px 0 0' }}>
                {timeline.length ? '今日の予定はすべて終わりました' : '予定はまだありません'}
              </p>
            ) : (
              <ol className="mini-itin">
                {upcomingItems.slice(0, 4).map((it) => (
                  <li key={it.key} className={it.kind !== 'plan' ? 'booking' : undefined}>
                    <span className="t">{it.time || '—'}</span>
                    <span className="ellipsis">{it.kind === 'checkin' || it.kind === 'checkout' ? `${it.title} · ${it.sub}` : it.title}</span>
                  </li>
                ))}
                {upcomingItems.length > 4 && <li className="more">ほか {upcomingItems.length - 4} 件</li>}
              </ol>
            )}
          </section>
        )}
        {d.toBook.length > 0 && p.phase !== 'past' && (
          <section className="brief-block" aria-label="要対応">
            <span className="eyebrow warn">
              ACTION <span className="ja">· 要対応 {d.toBook.length}件</span>
            </span>
            <div className="action-list">
              {d.toBook.slice(0, 3).map((t, i) => (
                <button key={i} onClick={() => navigate(t.go)}>
                  <span className="dot-status warn" />
                  <span className="grow ellipsis">{t.text}</span>
                  <Icon name="chev" size={14} />
                </button>
              ))}
            </div>
          </section>
        )}
        <button className="btn" onClick={open}>
          旅程をひらく <Icon name="arrow" />
        </button>
      </div>
    </>
  );
}

/** 一覧の行: 大きな日付と明朝の目的地 */
function TripLine({ d, now }: { d: TripData; now: number }) {
  const { trip } = d;
  const p = tripPhase(trip, now);
  const ed = edDate(trip.startDate);
  const title = destTitle(trip);
  return (
    <button className="trip-line" onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name}を開く`}>
      <span className="tl-date">
        {ed ? (
          <>
            <small>
              {ed.mon} {ed.year}
            </small>
            <b>{ed.day}</b>
          </>
        ) : (
          <small>TBD</small>
        )}
      </span>
      <span className="tl-main">
        <b className="tl-dest">{title}</b>
        <span className="tl-meta ellipsis">
          {trip.name !== title ? `${trip.name} · ` : ''}
          {trip.startDate ? `${fmtDateShort(trip.startDate)}${trip.endDate && trip.endDate !== trip.startDate ? ` – ${fmtDateShort(trip.endDate)}` : ''}` : '日程未定'}
          {nightsLabel(p) && ` · ${nightsLabel(p)}`}
        </span>
      </span>
      <span className="tl-side">
        {p.phase === 'past' ? (
          trip.rating > 0 ? (
            <span className="hstack" style={{ gap: 2 }} aria-label={`評価 ${trip.rating}`}>
              <Icon name="star" size={12} fill /> {trip.rating}
            </span>
          ) : null
        ) : p.phase === 'upcoming' ? (
          <span className="tl-count">
            <b>{p.daysUntil}</b>
            <small>DAYS</small>
          </span>
        ) : p.phase === 'ongoing' ? (
          <span className="badge gold">旅行中</span>
        ) : (
          <span className="faint">未定</span>
        )}
        {trip._shared === 1 && <Icon name="users" size={13} />}
      </span>
    </button>
  );
}

function Brand({ onSettings }: { onSettings: () => void }) {
  return (
    <header className="home-top">
      <span className="wordmark" aria-label="たびおり">
        TABIORI<small>旅織</small>
      </span>
      <button className="icon-btn on-photo" aria-label="設定" onClick={onSettings}>
        <Icon name="gear" />
      </button>
    </header>
  );
}

export function Home() {
  const data = useLiveQuery(loadTrips, []);
  const [creating, setCreating] = useState(false);
  const pending = useLiveQuery(() => db.trips.count(), []);
  const now = useNow(60000);

  const list = data ?? [];
  const withPhase = list.map((d) => ({ d, p: tripPhase(d.trip, now) }));
  const ongoing = withPhase.filter((x) => x.p.phase === 'ongoing');
  const upcoming = withPhase.filter((x) => x.p.phase === 'upcoming' || x.p.phase === 'draft').sort((a, b) => (a.d.trip.startDate || '9999').localeCompare(b.d.trip.startDate || '9999'));
  const past = withPhase.filter((x) => x.p.phase === 'past').sort((a, b) => b.d.trip.startDate.localeCompare(a.d.trip.startDate));
  // 主役は「旅行中」→「次の旅行」→（なければ）直近の旅。ほかは一覧で静かに
  const featured = ongoing[0] ?? upcoming.find((x) => x.p.phase === 'upcoming') ?? upcoming[0] ?? past[0];
  const rest = [...ongoing, ...upcoming].filter((x) => x !== featured);
  const pastRest = past.filter((x) => x !== featured);
  const goSettings = () => navigate('/settings');

  return (
    <div className="screen no-tab home">
      <Brand onSettings={goSettings} />
      {data === undefined && pending !== 0 ? (
        <div className="hero hero-home no-photo">
          <div className="hero-media">
            <div className="weave" />
          </div>
        </div>
      ) : list.length === 0 ? (
        <>
          <section className="hero hero-home hero-intro no-photo">
            <div className="hero-media" aria-hidden="true">
              <div className="weave" />
            </div>
            <div className="hero-body">
              <div className="eyebrow on-photo">
                WEAVE YOUR JOURNEY <span className="ja">· 旅を、織る</span>
              </div>
              <h1 className="hero-title">最初の旅行をつくりましょう</h1>
              <p className="hero-lead">日程・フライト・ホテル・予算・持ち物を、ひとつの旅に美しくまとめます。</p>
            </div>
          </section>
          <div className="brief intro">
            <ol className="intro-steps">
              <li>
                <span className="display-num">01</span>
                <span>
                  <b>行き先と日程</b>
                  <small>目的地を選ぶと、現地時間・通貨・天気が自動で整います。</small>
                </span>
              </li>
              <li>
                <span className="display-num">02</span>
                <span>
                  <b>フライトとホテル</b>
                  <small>搭乗券のように、出発・到着とチェックインを一目で。</small>
                </span>
              </li>
              <li>
                <span className="display-num">03</span>
                <span>
                  <b>一日ごとの旅程</b>
                  <small>移動と滞在をつなげて、旅をひとつの物語に。</small>
                </span>
              </li>
            </ol>
            <button className="btn" onClick={() => setCreating(true)}>
              <Icon name="plus" /> 旅行を作成
            </button>
          </div>
        </>
      ) : (
        <>
          {featured && <Feature d={featured.d} now={now} />}
          <div className="home-lists">
            {rest.length > 0 && (
              <section aria-labelledby="h-up">
                <h2 className="ed-head" id="h-up">
                  <span className="eyebrow">UPCOMING</span>
                  <span>これからの旅</span>
                </h2>
                <div className="trip-lines">{rest.map(({ d }) => <TripLine key={d.trip.id} d={d} now={now} />)}</div>
              </section>
            )}
            {pastRest.length > 0 && (
              <section aria-labelledby="h-past">
                <h2 className="ed-head" id="h-past">
                  <span className="eyebrow">ARCHIVE</span>
                  <span>これまでの旅</span>
                  <small>{pastRest.length}</small>
                </h2>
                <div className="trip-lines">{pastRest.map(({ d }) => <TripLine key={d.trip.id} d={d} now={now} />)}</div>
              </section>
            )}
          </div>
        </>
      )}

      {list.length > 0 && (
        <button className="fab no-tab" aria-label="旅行を作成" onClick={() => setCreating(true)}>
          <Icon name="plus" stroke={2} />
          <span>新しい旅行</span>
        </button>
      )}
      {creating && (
        <TripForm
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            navigate(`/t/${id}`);
          }}
        />
      )}
    </div>
  );
}
