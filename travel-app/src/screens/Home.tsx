import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { nowLabel, toMinutes } from '../lib/dates';
import { db } from '../lib/db';
import { listByTrip, listTrips } from '../lib/repo';
import { flightTiming, hotelForNight, mergedTimeline } from '../lib/schedule';
import { destTitle, tripPhase, type TripPhase } from '../lib/tripStatus';
import type { Flight, Hotel, Plan, Trip } from '../lib/types';
import { useFitStep, useNow } from '../ui/hooks';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/Icon';
import { navigate } from '../ui/router';
import { BrandMark, flightLabel, FlightLine, Hero, HeroCount, mdw, StayLine, tripDatesLine, useTripPhoto } from '../ui/visual';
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

/** 次の旅（または旅行中）の大判写真と、旅のあらまし */
function Feature({ d, now, todayMax, actMax }: { d: TripData; now: number; todayMax: number; actMax: number }) {
  const { trip, flights, hotels, plans } = d;
  const p = tripPhase(trip, now);
  const photo = useTripPhoto(trip);
  const ongoing = p.phase === 'ongoing';
  const title = destTitle(trip);
  const open = () => navigate(`/t/${trip.id}`);

  const focusDate = ongoing ? p.today : trip.startDate;
  const timeline = focusDate ? mergedTimeline(focusDate, plans, flights, hotels) : [];
  const nowMin = toMinutes(nowLabel(trip.timezone, now)) ?? 0;
  const upcomingItems = ongoing ? timeline.filter((it) => (toMinutes(it.time) ?? 1e9) >= nowMin - 30 && !it.plan?.visited) : timeline;
  const nextFlights = flights.filter((f) => {
    const t = flightTiming(f).depUtc;
    return t === null || t > now - 3 * 3600000;
  });
  const flight = p.phase === 'past' ? undefined : nextFlights[0];
  const flightIdx = flight ? flights.indexOf(flight) : -1;
  const hotel = p.phase === 'past' ? undefined : (hotelForNight(focusDate, hotels) ?? hotels.find((h) => h.checkOutDate >= focusDate) ?? hotels[0]);
  const label = trip.name && trip.name !== title ? trip.name : ongoing ? '旅行中' : p.phase === 'past' ? '最近の旅' : '次の旅';

  return (
    <>
      <Hero url={photo.url} credit={photo.credit} tone={photo.tone} className="hero-home" onOpen={open} openLabel={`${trip.name}を開く`}>
        <div className="hero-head">
          <div className="hero-main">
            <div className="eyebrow on-photo">{label}</div>
            <h2 className="hero-title">
              {title}
              <Icon name="chev" className="chev-in" />
            </h2>
            <div className="hero-sub">
              <span className="ellipsis">{tripDatesLine(trip, p)}</span>
              {trip._shared === 1 && <Icon name="users" size={13} />}
            </div>
          </div>
          <HeroCount phase={p} />
        </div>
      </Hero>

      <div className="brief">
        {flight && <FlightLine f={flight} label={flightLabel(flightIdx, flights.length)} onOpen={() => navigate(`/t/${trip.id}/bookings`)} />}
        {hotel && <StayLine h={hotel} onOpen={() => navigate(`/t/${trip.id}/bookings`)} />}
        {focusDate && p.phase !== 'past' && (
          <section className="brief-block" aria-label={ongoing ? '今日の予定' : '初日の予定'}>
            <div className="brief-head">
              <h3>{ongoing ? '今日の予定' : '初日の予定'}</h3>
              {ongoing && <span className="brief-date">現地 {nowLabel(trip.timezone, now)}</span>}
            </div>
            {upcomingItems.length === 0 ? (
              <p className="caption" style={{ margin: 0 }}>
                {timeline.length ? '今日の予定はすべて終わりました' : '予定はまだありません'}
              </p>
            ) : (
              <ol className="mini-itin">
                {upcomingItems.slice(0, todayMax).map((it) => (
                  <li key={it.key} className={it.kind !== 'plan' ? 'booking' : undefined}>
                    <span className="t">{it.time || '—'}</span>
                    <span className="ellipsis">{it.kind === 'checkin' || it.kind === 'checkout' ? `${it.title} · ${it.sub}` : it.title}</span>
                  </li>
                ))}
                {upcomingItems.length > todayMax && (
                  <li className="more">
                    <button onClick={() => navigate(`/t/${trip.id}/schedule?date=${focusDate}`)}>{todayMax === 0 ? `予定 ${upcomingItems.length} 件` : `ほか ${upcomingItems.length - todayMax} 件`}</button>
                  </li>
                )}
              </ol>
            )}
          </section>
        )}
        {d.toBook.length > 0 && p.phase !== 'past' && (
          <section className="brief-block" aria-label="要対応">
            {actMax === 0 ? (
              <button className="brief-head tap" onClick={() => navigate(d.toBook.length === 1 ? d.toBook[0].go : `/t/${trip.id}?tab=todo`)} aria-label={`要対応 ${d.toBook.length}件を確認`}>
                <h3 className="warn">要対応 {d.toBook.length}件</h3>
                <span className="link">確認する <Icon name="chev" size={14} /></span>
              </button>
            ) : (
            <>
            <div className="brief-head">
              <h3 className="warn">要対応 {d.toBook.length}件</h3>
            </div>
            <div className="action-list">
              {d.toBook.slice(0, actMax).map((t, i) => (
                <button key={i} onClick={() => navigate(t.go)}>
                  <span className="dot-status warn" />
                  <span className="grow ellipsis">{t.text}</span>
                  <Icon name="chev" size={14} />
                </button>
              ))}
              {d.toBook.length > actMax && (
                <button className="more" onClick={() => navigate(`/t/${trip.id}/bookings`)}>
                  ほか {d.toBook.length - actMax} 件
                </button>
              )}
            </div>
            </>
            )}
          </section>
        )}
        <button className="open-trip" onClick={open}>
          <span>旅行の詳細を開く</span>
          <Icon name="chev" size={16} />
        </button>
      </div>
    </>
  );
}

/** 一覧の行: 日付・行き先・残り日数 */
function TripLine({ d, now }: { d: TripData; now: number }) {
  const { trip } = d;
  const p = tripPhase(trip, now);
  const ed = mdw(trip.startDate);
  const title = destTitle(trip);
  return (
    <button className="trip-line" onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name}を開く`}>
      <span className="tl-date" aria-hidden="true">
        {ed ? (
          <>
            <small>{ed.y !== new Date(now).getFullYear() ? `${ed.y}` : `${ed.m}月`}</small>
            <b>{ed.y !== new Date(now).getFullYear() ? `${ed.m}/${ed.d}` : ed.d}</b>
          </>
        ) : (
          <small>未定</small>
        )}
      </span>
      <span className="tl-main">
        <b className="tl-dest">{title}</b>
        <span className="tl-meta ellipsis">
          {[trip.name !== title ? trip.name : '', trip.startDate ? nightsLabel(p) : '日程未定'].filter(Boolean).join(' · ')}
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
            {p.daysUntil === 0 ? '今日' : p.daysUntil === 1 ? '明日' : (
              <>
                あと<b>{p.daysUntil}</b>日
              </>
            )}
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
      <span className="wordmark" aria-label="タビ">
        <BrandMark />
        タビ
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
  const [allTrips, setAllTrips] = useState(false);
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
  // 画面に収まるまで、表示する件数を段階的に減らす（縦スクロールなし）
  const LEVELS = [
    { today: 3, act: 2, trips: 3 },
    { today: 3, act: 2, trips: 2 },
    { today: 3, act: 1, trips: 2 },
    { today: 2, act: 1, trips: 1 },
    { today: 2, act: 1, trips: 0 },
    { today: 1, act: 1, trips: 0 },
    { today: 1, act: 0, trips: 0 },
    { today: 0, act: 0, trips: 0 },
  ];
  const step = useFitStep(LEVELS.length - 1, [list.length, featured?.d.trip.id ?? '', featured?.d.plans.length ?? 0, featured?.d.toBook.length ?? 0, rest.length]);
  const lv = LEVELS[step];
  const tripMax = lv.trips;
  const goSettings = () => navigate('/settings');

  return (
    <div className="screen no-tab home">
      <Brand onSettings={goSettings} />
      {data === undefined && pending !== 0 ? (
        <div className="hero hero-home hero-loading no-photo">
          <div className="hero-media" />
        </div>
      ) : list.length === 0 ? (
        <>
          <section className="hero hero-home hero-intro no-photo">
            <div className="hero-media" aria-hidden="true" />
            <div className="hero-body">
              <h1 className="hero-title">最初の旅行をつくりましょう</h1>
              <p className="hero-lead">日程・フライト・ホテル・予算・持ち物を、ひとつの旅にまとめます。</p>
            </div>
          </section>
          <div className="brief intro">
            <ol className="intro-steps">
              <li>
                <span className="display-num">1</span>
                <span>
                  <b>行き先と日程</b>
                  <small>目的地を選ぶと、現地時間・通貨・天気が自動で整います。</small>
                </span>
              </li>
              <li>
                <span className="display-num">2</span>
                <span>
                  <b>フライトとホテル</b>
                  <small>出発・到着とチェックインを一目で確認できます。</small>
                </span>
              </li>
              <li>
                <span className="display-num">3</span>
                <span>
                  <b>一日ごとの旅程</b>
                  <small>予定と移動時間を、時刻順に並べて管理します。</small>
                </span>
              </li>
            </ol>
            <button className="btn" onClick={() => setCreating(true)}>
              <Icon name="plus" /> 旅行を作成
            </button>
            <button className="btn secondary" style={{ marginTop: 8 }} onClick={() => navigate('/import')}>
              <Icon name="upload" /> 資料（PDF・画像）から旅行をつくる
            </button>
          </div>
        </>
      ) : (
        <>
          {featured && <Feature d={featured.d} now={now} todayMax={lv.today} actMax={lv.act} />}
          <section className="home-lists" aria-labelledby="h-trips">
            <h2 className="ed-head" id="h-trips">
              {rest.length > 0 ? 'これからの旅' : 'ほかの旅行'}
              {rest.length > 0 && <small>{rest.length}</small>}
              <span className="title-actions">
                <button className="link-btn" onClick={() => navigate('/import')}>
                  <Icon name="upload" /> 資料から作る
                </button>
                {list.length > 1 && (
                  <button className="link-btn" onClick={() => setAllTrips(true)}>
                    すべて {list.length}
                  </button>
                )}
              </span>
            </h2>
            {rest.length > 0 && tripMax > 0 && <div className="trip-lines">{rest.slice(0, tripMax).map(({ d }) => <TripLine key={d.trip.id} d={d} now={now} />)}</div>}
          </section>
        </>
      )}
      {allTrips && (
        <Sheet title="すべての旅行" onClose={() => setAllTrips(false)}>
          {[...ongoing, ...upcoming].length > 0 && (
            <>
              <div className="list-header">これからの旅</div>
              <div className="trip-lines">{[...ongoing, ...upcoming].map(({ d }) => <TripLine key={d.trip.id} d={d} now={now} />)}</div>
            </>
          )}
          {past.length > 0 && (
            <>
              <div className="list-header">これまでの旅</div>
              <div className="trip-lines">{past.map(({ d }) => <TripLine key={d.trip.id} d={d} now={now} />)}</div>
            </>
          )}
        </Sheet>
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
