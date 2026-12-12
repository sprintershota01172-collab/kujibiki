import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { summarize } from '../lib/budget';
import { fmtRangeCompact } from '../lib/dates';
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

function TripFeature({ s }: { s: TripSummary }) {
  const { trip } = s;
  const now = useNow(60000);
  const p = tripPhase(trip, now);
  const photo = useAttachmentUrl(trip.cover.kind === 'photo' ? trip.cover.attachmentId : null);
  const spent = s.spent;
  const pct = trip.budget > 0 ? Math.min(100, (spent / trip.budget) * 100) : 0;
  const over = trip.budget > 0 && spent > trip.budget;
  return (
    <button className={`trip-feature${photo.url ? ' has-photo' : ''}`} onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name}を開く`}>
      {photo.url && <div className="cover" style={coverStyle(trip, photo.url)} />}
      <div className="body">
        <div className="tf-head">
          {!photo.url && <span className="cover-thumb" style={coverStyle(trip, null)} aria-hidden="true" />}
          <div className="grow">
            <div className="tf-tags">
              <span className={`tf-phase${p.phase === 'ongoing' ? ' live' : ''}`}>{phaseLabel(p)}</span>
              {trip._shared === 1 && (
                <span className="tf-shared">
                  <Icon name="users" size={12} /> 共有中
                </span>
              )}
            </div>
            <h3 className="ellipsis">{trip.name}</h3>
            <div className="meta">
              <span className="ellipsis">
                {trip.destination || '目的地未設定'} · {fmtRangeCompact(trip.startDate, trip.endDate)}
                {p.days > 0 && ` · ${p.nights > 0 ? `${p.nights}泊${p.days}日` : '日帰り'}`}
              </span>
            </div>
          </div>
          <span className="chev" aria-hidden="true"><Icon name="chev" size={16} /></span>
        </div>
        <div className="facts">
          <div>
            <span>{trip.budget > 0 ? '予算の使用' : '支出'}</span>
            <b className={over ? 'danger' : undefined}>
              {fmtMoney(spent, trip.homeCurrency)}
            </b>
            {trip.budget > 0 && (
              <div className={`progress${over ? ' over' : ''}`} aria-label={`予算の${Math.round(pct)}%`}>
                <span style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>
          <div>
            <span>予約</span>
            <b>
              {s.flights + s.hotels > 0 ? `${s.flights > 0 ? `便${s.flights}` : ''}${s.flights > 0 && s.hotels > 0 ? '・' : ''}${s.hotels > 0 ? `宿${s.hotels}` : ''}` : '未登録'}
            </b>
          </div>
          <div>
            <span>要対応</span>
            <b className={s.toBook > 0 ? 'warn' : undefined}>{s.toBook > 0 ? `${s.toBook}件` : 'なし'}</b>
          </div>
        </div>
      </div>
    </button>
  );
}

function TripRow({ s }: { s: TripSummary }) {
  const { trip } = s;
  const now = useNow(60000);
  const p = tripPhase(trip, now);
  const photo = useAttachmentUrl(trip.cover.kind === 'photo' ? trip.cover.attachmentId : null);
  return (
    <button className="row" onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name}を開く`}>
      <span className="cover-thumb" style={coverStyle(trip, photo.url)} />
      <div className="grow">
        <div className="label ellipsis" style={{ fontWeight: 600 }}>{trip.name}</div>
        <div className="sub ellipsis">
          {trip.destination || '目的地未設定'} · {fmtRangeCompact(trip.startDate, trip.endDate)}
        </div>
      </div>
      {p.phase === 'past' ? (
        trip.rating > 0 ? (
          <span className="value hstack" style={{ gap: 2 }} aria-label={`評価 ${trip.rating}`}>
            <Icon name="star" size={13} fill /> {trip.rating}
          </span>
        ) : null
      ) : (
        <span className="value">{phaseLabel(p)}</span>
      )}
      <span className="chev"><Icon name="chev" /></span>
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
  // 大きく見せるのは「旅行中」と「次の旅行」だけ。その他は一覧行でコンパクトに
  const featured = ongoing.length ? ongoing : upcoming.slice(0, 1);
  const rest = ongoing.length ? upcoming : upcoming.slice(1);
  const next = upcoming[0]?.p;

  return (
    <div className="screen no-tab home">
      <div className="home-head">
        <div>
          <h1>旅行</h1>
          <p>
            {list.length === 0
              ? 'たびおり'
              : ongoing.length
                ? `旅行中 · ${ongoing[0].s.trip.destination || ongoing[0].s.trip.name}`
                : next && next.phase === 'upcoming'
                  ? `次の出発まで ${next.daysUntil}日`
                  : `${list.length}件の旅行`}
          </p>
        </div>
        <button className="icon-btn filled" aria-label="設定" onClick={() => navigate('/settings')}>
          <Icon name="gear" />
        </button>
      </div>

      {data === undefined && pending !== 0 ? (
        <div className="skeleton" style={{ height: 228 }} />
      ) : list.length === 0 ? (
        <div className="home-empty">
          <Empty icon="suitcase" title="最初の旅行をつくりましょう" text="日程・予約・予算・持ち物を、ひとつの旅行にまとめて管理できます。">
            <button className="btn" onClick={() => setCreating(true)}>
              <Icon name="plus" /> 旅行を作成
            </button>
          </Empty>
        </div>
      ) : (
        <>
          {featured.length > 0 && (
            <>
              <div className="section-title" style={{ marginTop: 0 }}>{ongoing.length ? '旅行中' : '次の旅行'}</div>
              <div className="trips-grid">{featured.map(({ s }) => <TripFeature key={s.trip.id} s={s} />)}</div>
            </>
          )}
          {rest.length > 0 && (
            <>
              <div className="section-title">これからの旅行</div>
              <div className="list">{rest.map(({ s }) => <TripRow key={s.trip.id} s={s} />)}</div>
            </>
          )}
          {past.length > 0 && (
            <>
              <div className="section-title">
                過去の旅行 <small>{past.length}件</small>
              </div>
              <div className="list">{past.map(({ s }) => <TripRow key={s.trip.id} s={s} />)}</div>
            </>
          )}
        </>
      )}

      {list.length > 0 && (
        <button className="fab no-tab" aria-label="旅行を作成" onClick={() => setCreating(true)}>
          <Icon name="plus" stroke={2.25} />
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
