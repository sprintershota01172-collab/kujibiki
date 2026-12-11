import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { summarize } from '../lib/budget';
import { fmtRange } from '../lib/dates';
import { db } from '../lib/db';
import { fmtMoney } from '../lib/labels';
import { listByTrip, listTrips } from '../lib/repo';
import { coverStyle, phaseLabel, tripPhase } from '../lib/tripStatus';
import type { Trip } from '../lib/types';
import { useAttachmentUrl } from '../ui/attachments';
import { Empty } from '../ui/form';
import { useNow } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { navigate } from '../ui/router';
import { TripForm } from './TripForm';

interface TripSummary {
  trip: Trip;
  spent: number;
  flights: number;
  hotels: number;
  booked: number;
  toBook: number;
}

async function loadSummaries(): Promise<TripSummary[]> {
  const trips = await listTrips();
  return Promise.all(
    trips.map(async (trip) => {
      const [expenses, flights, hotels, plans] = await Promise.all([listByTrip('expenses', trip.id), listByTrip('flights', trip.id), listByTrip('hotels', trip.id), listByTrip('plans', trip.id)]);
      const s = summarize(expenses, trip.budget);
      const booked = flights.filter((f) => f.bookingRef).length + hotels.filter((h) => h.bookingRef).length + plans.filter((p) => p.needsBooking && p.booked).length;
      const toBook = flights.filter((f) => !f.bookingRef).length + hotels.filter((h) => !h.bookingRef).length + plans.filter((p) => p.needsBooking && !p.booked).length;
      return { trip, spent: s.confirmed + s.planned, flights: flights.length, hotels: hotels.length, booked, toBook };
    }),
  );
}

function TripCard({ s, compact }: { s: TripSummary; compact?: boolean }) {
  const { trip } = s;
  const now = useNow(60000);
  const p = tripPhase(trip, now);
  const photo = useAttachmentUrl(trip.cover.kind === 'photo' ? trip.cover.attachmentId : null);
  const pct = trip.budget > 0 ? Math.min(100, (s.spent / trip.budget) * 100) : 0;
  return (
    <button className={`trip-card${compact ? ' past' : ''}`} style={coverStyle(trip, photo.url)} onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name}を開く`}>
      <div className="top">
        <span className={`pill${p.phase === 'upcoming' || p.phase === 'ongoing' ? ' big' : ''}`}>{phaseLabel(p)}</span>
        {p.days > 0 && <span className="pill">{p.nights > 0 ? `${p.nights}泊${p.days}日` : '日帰り'}</span>}
      </div>
      <div className="body">
        <h3>{trip.name}</h3>
        <div className="meta">
          📍 {trip.destination || '目的地未設定'}　{fmtRange(trip.startDate, trip.endDate)}
        </div>
        {!compact ? (
          <>
            <div className="foot">
              <span>
                {fmtMoney(s.spent, trip.homeCurrency)}
                {trip.budget > 0 ? ` / ${fmtMoney(trip.budget, trip.homeCurrency)}` : ''}
              </span>
              {s.flights + s.hotels > 0 && (
                <span>
                  {s.flights > 0 && `✈️${s.flights} `}
                  {s.hotels > 0 && `🏨${s.hotels}`}
                </span>
              )}
              {s.toBook > 0 ? <span>⚠️ 未予約・未登録 {s.toBook}</span> : s.booked > 0 ? <span>✅ 予約済み {s.booked}</span> : null}
              {trip._shared === 1 && <span>👥 共有中</span>}
            </div>
            {trip.budget > 0 && (
              <div className="budgetbar" aria-label={`予算の${Math.round(pct)}%`}>
                <span style={{ width: `${pct}%`, background: s.spent > trip.budget ? '#ff6b61' : undefined }} />
              </div>
            )}
          </>
        ) : (
          trip.rating > 0 && <div className="meta">{'★'.repeat(trip.rating)}{'☆'.repeat(5 - trip.rating)}</div>
        )}
      </div>
    </button>
  );
}

export function Home() {
  const data = useLiveQuery(loadSummaries, []);
  const [creating, setCreating] = useState(false);
  const pending = useLiveQuery(() => db.trips.count(), []);
  const now = useNow(60000);

  const list = data ?? [];
  const withPhase = list.map((s) => ({ s, p: tripPhase(s.trip, now) }));
  const ongoing = withPhase.filter((x) => x.p.phase === 'ongoing');
  const upcoming = withPhase.filter((x) => x.p.phase === 'upcoming' || x.p.phase === 'draft').sort((a, b) => (a.s.trip.startDate || '9999').localeCompare(b.s.trip.startDate || '9999'));
  const past = withPhase.filter((x) => x.p.phase === 'past').sort((a, b) => b.s.trip.startDate.localeCompare(a.s.trip.startDate));

  return (
    <div className="screen no-tab">
      <div className="topbar">
        <div className="spacer" />
        <button className="icon-btn" aria-label="設定" onClick={() => navigate('/settings')}>
          <Icon name="gear" />
        </button>
      </div>
      <h1 className="large-title">旅行</h1>

      {data === undefined && pending !== 0 ? (
        <div className="skeleton" style={{ height: 196 }} />
      ) : list.length === 0 ? (
        <div className="card">
          <Empty emoji="🧳" title="最初の旅行をつくりましょう" text="日程・予約・予算・持ち物を、ひとつの旅行にまとめて管理できます。">
            <button className="btn" onClick={() => setCreating(true)}>
              <Icon name="plus" /> 旅行を作成
            </button>
          </Empty>
        </div>
      ) : (
        <>
          {ongoing.length > 0 && (
            <>
              <div className="section-title">旅行中</div>
              <div className="trips-grid">{ongoing.map(({ s }) => <TripCard key={s.trip.id} s={s} />)}</div>
            </>
          )}
          {upcoming.length > 0 && (
            <>
              <div className="section-title">これからの旅行</div>
              <div className="trips-grid">{upcoming.map(({ s }) => <TripCard key={s.trip.id} s={s} />)}</div>
            </>
          )}
          {past.length > 0 && (
            <>
              <div className="section-title">過去の旅行</div>
              <div className="trips-grid">{past.map(({ s }) => <TripCard key={s.trip.id} s={s} compact />)}</div>
            </>
          )}
        </>
      )}

      <button className="fab no-tab" aria-label="旅行を作成" onClick={() => setCreating(true)}>
        <Icon name="plus" />
      </button>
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
