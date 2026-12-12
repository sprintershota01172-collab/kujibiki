import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../lib/db';
import { listByTrip, listTrips } from '../lib/repo';
import { flightTiming } from '../lib/schedule';
import { destTitle, tripPhase } from '../lib/tripStatus';
import type { Flight, Hotel, Plan, Trip } from '../lib/types';
import { useFitStep, useNow } from '../ui/hooks';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/Icon';
import { navigate } from '../ui/router';
import { BrandMark, tripDatesLine, useTripPhoto } from '../ui/visual';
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

/** 旅行カード: どの旅行も同じ形で並べる（写真・行き先・日程・残り日数・要対応） */
function TripCard({ d, now }: { d: TripData; now: number }) {
  const { trip } = d;
  const p = tripPhase(trip, now);
  const photo = useTripPhoto(trip);
  const title = destTitle(trip);
  const todo = p.phase === 'past' ? 0 : d.toBook.length;
  const bg = photo.url ? `url("${photo.url.replace(/"/g, '%22')}")` : photo.tone || undefined;
  const credit = photo.credit ? `写真: ${[photo.credit.artist, photo.credit.license].filter(Boolean).join(' / ')} · Wikimedia Commons` : undefined;
  return (
    <button className={`trip-card ${p.phase}`} onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name || title}を開く`}>
      <span className="tc-media" aria-hidden="true" style={bg ? { backgroundImage: bg } : undefined} title={credit} />
      <span className="tc-main">
        <b className="tc-title ellipsis">{title}</b>
        <span className="tc-sub ellipsis">{trip.startDate ? tripDatesLine(trip, p) : '日程未定'}</span>
        {(trip.name !== title || trip._shared === 1 || todo > 0) && (
          <span className="tc-tags">
            {trip.name && trip.name !== title && <span className="ellipsis">{trip.name}</span>}
            {trip._shared === 1 && <Icon name="users" size={13} />}
            {todo > 0 && <span className="badge warn">要対応 {todo}</span>}
          </span>
        )}
      </span>
      <span className="tc-count">
        {p.phase === 'ongoing' ? (
          <>
            <small className="tc-state">旅行中</small>
            <span aria-label={`${p.days}日間のうち${p.dayIndex}日目`}>
              <b>{p.dayIndex}</b>
              <small>/{p.days}日目</small>
            </span>
          </>
        ) : p.phase === 'upcoming' ? (
          p.daysUntil <= 1 ? (
            <b className="text">{p.daysUntil === 0 ? '今日出発' : '明日出発'}</b>
          ) : (
            <span aria-label={`出発まであと${p.daysUntil}日`}>
              <small>あと</small>
              <b>{p.daysUntil}</b>
              <small>日</small>
            </span>
          )
        ) : p.phase === 'past' ? (
          trip.rating > 0 ? (
            <span className="hstack" style={{ gap: 2 }} aria-label={`評価 ${trip.rating}`}>
              <Icon name="star" size={12} fill /> {trip.rating}
            </span>
          ) : (
            <small className="faint">終了</small>
          )
        ) : (
          <small className="faint">日程未定</small>
        )}
      </span>
      <span className="tc-chev" aria-hidden="true">
        <Icon name="chev" size={16} />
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
  const coming = [...ongoing, ...upcoming];
  // どの旅行も同じカードで並べる。画面に収まるまで表示件数を減らす（縦スクロールなし）
  const total = coming.length + past.length;
  const step = useFitStep(Math.max(0, total - 1), [total, coming.length]);
  const shownCount = Math.max(1, total - step);
  const shownComing = coming.slice(0, shownCount);
  const shownPast = past.slice(0, Math.max(0, shownCount - coming.length));
  const hidden = total - shownComing.length - shownPast.length;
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
          <section className="home-band" aria-label="旅行の状況">
            <h1>旅行</h1>
            <p>{[ongoing.length ? `旅行中 ${ongoing.length}` : '', upcoming.length ? `これから ${upcoming.length}` : '', past.length ? `これまで ${past.length}` : ''].filter(Boolean).join(' · ')}</p>
          </section>
          <section className="home-lists" aria-labelledby="h-trips">
            <h2 className="ed-head" id="h-trips">
              {coming.length > 0 ? 'これからの旅' : 'これまでの旅'}
              <span className="title-actions">
                <button className="link-btn" onClick={() => navigate('/import')}>
                  <Icon name="upload" /> 資料から作る
                </button>
                {hidden > 0 && (
                  <button className="link-btn" onClick={() => setAllTrips(true)}>
                    すべて {total}
                  </button>
                )}
              </span>
            </h2>
            <div className="trip-cards">
              {(coming.length > 0 ? shownComing : shownPast).map(({ d }) => (
                <TripCard key={d.trip.id} d={d} now={now} />
              ))}
            </div>
            {coming.length > 0 && shownPast.length > 0 && (
              <>
                <h2 className="ed-head sub">これまでの旅</h2>
                <div className="trip-cards">
                  {shownPast.map(({ d }) => (
                    <TripCard key={d.trip.id} d={d} now={now} />
                  ))}
                </div>
              </>
            )}
            {hidden > 0 && (
              <button className="more-trips" onClick={() => setAllTrips(true)}>
                ほか {hidden} 件の旅行を見る
              </button>
            )}
          </section>
        </>
      )}
      {allTrips && (
        <Sheet title="すべての旅行" onClose={() => setAllTrips(false)}>
          {coming.length > 0 && (
            <>
              <div className="list-header">これからの旅</div>
              <div className="trip-cards">{coming.map(({ d }) => <TripCard key={d.trip.id} d={d} now={now} />)}</div>
            </>
          )}
          {past.length > 0 && (
            <>
              <div className="list-header">これまでの旅</div>
              <div className="trip-cards">{past.map(({ d }) => <TripCard key={d.trip.id} d={d} now={now} />)}</div>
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
