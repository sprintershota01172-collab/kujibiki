import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../lib/db';
import { listByTrip, listTrips } from '../lib/repo';
import { nowLabel, toMinutes } from '../lib/dates';
import { flightTiming, mergedTimeline } from '../lib/schedule';
import { destTitle, tripPhase, type TripPhase } from '../lib/tripStatus';
import type { Flight, Hotel, Plan, Trip } from '../lib/types';
import { useNow, warmTrip } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { navigate } from '../ui/router';
import { useToast } from '../ui/toast';
import { addHawaiiSample, removeSamples } from '../lib/sample';
import { mdw, tripDatesLine, useTripPhoto } from '../ui/visual';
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
    <button className={`trip-card ${p.phase}`} onPointerDown={() => warmTrip(trip.id)} onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name || title}を開く`}>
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

/** カードの一行: いちばん近い予定（旅行中は次の予定、出発前は最初のフライト） */
function nextLine(d: TripData, p: TripPhase, now: number): { icon: IconName; text: string; label?: string } {
  const { trip, flights, hotels, plans } = d;
  if (p.phase === 'past') return { icon: 'book', text: trip.rating > 0 ? `評価 ${'★'.repeat(trip.rating)}・旅の記録` : '旅の記録をまとめる' };
  if (p.phase === 'draft' || !trip.startDate) return { icon: 'calendar', text: '日程を決めましょう' };
  if (p.phase === 'ongoing') {
    const nowMin = toMinutes(nowLabel(trip.timezone, now)) ?? 0;
    const tl = mergedTimeline(p.today, plans, flights, hotels).filter((it) => !it.plan?.visited);
    // いま進行中の予定（開始〜終了の間）があればそれを、なければ次の予定
    const cur = tl.find((it) => {
      const t = toMinutes(it.time);
      const e = (it.plan?.endTime ? toMinutes(it.plan.endTime) : null) ?? (t !== null && it.plan?.durationMin ? t + it.plan.durationMin : null);
      return t !== null && e !== null && t <= nowMin && nowMin <= e;
    });
    if (cur) return { icon: cur.icon, text: `${cur.time} ${cur.title}`, label: 'いま' };
    const next = tl.find((it) => (toMinutes(it.time) ?? -1) >= nowMin);
    return next ? { icon: next.icon, text: `${next.time} ${next.title}`, label: '次の予定' } : { icon: 'moon', text: '今日の予定はすべて終わりました', label: '今日' };
  }
  const f = flights[0];
  if (f) {
    const m = mdw(f.depDate);
    return { icon: 'plane', text: `${m ? `${m.md}(${m.wd}) ` : ''}${f.depTime || ''} ${f.fromCode || f.fromName || ''} → ${f.toCode || f.toName || ''}`.trim() };
  }
  const h = hotels[0];
  if (h) return { icon: 'bed', text: `${h.name} にチェックイン` };
  const first = [...plans].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))[0];
  return first ? { icon: 'calendar', text: `${first.title}` } : { icon: 'calendar', text: '予定を立てましょう' };
}

/** 状態の短い言葉（旅行中 2/4日目・あと 24 日・明日出発…） */
function statusText(p: TripPhase): string {
  if (p.phase === 'ongoing') return `旅行中 ${p.dayIndex}/${p.days}日目`;
  if (p.phase === 'upcoming') return p.daysUntil === 0 ? '今日出発' : p.daysUntil === 1 ? '明日出発' : `出発まで ${p.daysUntil} 日`;
  if (p.phase === 'past') return '終了';
  return '日程未定';
}

/**
 * 結論カード: いま見るべき旅行（旅行中 → いちばん近い出発）を1枚だけ。
 * 状態・行き先・次の予定（またはフライト）・要対応を、開いた瞬間に読めるように。
 */
function FocusCard({ d, now }: { d: TripData; now: number }) {
  const { trip } = d;
  const p = tripPhase(trip, now);
  const photo = useTripPhoto(trip);
  const title = destTitle(trip);
  const nl = nextLine(d, p, now);
  const todo = d.toBook.length;
  const bg = photo.url ? `url("${photo.url.replace(/"/g, '%22')}")` : photo.tone || undefined;
  return (
    <section className={`focus-card ${p.phase}`} aria-label="いちばん近い旅行" onPointerDown={() => warmTrip(d.trip.id)}>
      <button className="focus-main" onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name || title}を開く`}>
        <span className="focus-top">
          <span className={`status-pill ${p.phase}`}>
            {p.phase === 'ongoing' && <i className="live-dot" />}
            {statusText(p)}
          </span>
          <span className="focus-dates">{trip.startDate ? tripDatesLine(trip, p) : ''}</span>
        </span>
        <span className="focus-title">
          <span className="focus-thumb" aria-hidden="true" style={bg ? { backgroundImage: bg } : undefined} />
          <span className="grow">
            <b className="ellipsis">{title}</b>
            {trip.name && trip.name !== title && <small className="ellipsis">{trip.name}</small>}
          </span>
          <Icon name="chev" size={18} />
        </span>
        <span className="focus-next">
          <span className="focus-next-k">{nl.label ?? (p.phase === 'upcoming' ? '最初の予定' : 'やること')}</span>
          <span className="focus-next-v">
            <Icon name={nl.icon} size={18} />
            <span className="ellipsis">{nl.text}</span>
          </span>
        </span>
      </button>
      {todo > 0 && (
        <button className="focus-todo" onClick={() => navigate(`/t/${trip.id}?tab=todo`)}>
          <span className="dot-status warn" />
          <span className="grow ellipsis">要対応 {todo} 件 — {d.toBook[0].text.replace(' — ', ': ')}</span>
          <Icon name="chev" size={16} />
        </button>
      )}
    </section>
  );
}

export function Home() {
  const data = useLiveQuery(loadTrips, []);
  const [creating, setCreating] = useState(false);
  const pending = useLiveQuery(() => db.trips.count(), []);
  const now = useNow(60000);
  const toast = useToast();

  const list = data ?? [];
  const samples = list.filter((d) => d.trip._sample === 1);
  const withPhase = list.map((d) => ({ d, p: tripPhase(d.trip, now) }));
  const ongoing = withPhase.filter((x) => x.p.phase === 'ongoing');
  const upcoming = withPhase.filter((x) => x.p.phase === 'upcoming' || x.p.phase === 'draft').sort((a, b) => (a.d.trip.startDate || '9999').localeCompare(b.d.trip.startDate || '9999'));
  const past = withPhase.filter((x) => x.p.phase === 'past').sort((a, b) => b.d.trip.startDate.localeCompare(a.d.trip.startDate));
  // 結論: 旅行中の旅、なければ日程の決まったいちばん近い旅
  const focus = ongoing[0] ?? upcoming.find((x) => x.p.phase === 'upcoming');
  const coming = [...ongoing, ...upcoming].filter((x) => x !== focus);
  const goSettings = () => navigate('/settings');
  const summary = [ongoing.length ? `旅行中 ${ongoing.length}` : '', upcoming.length ? `これから ${upcoming.length}` : '', past.length ? `これまで ${past.length}` : ''].filter(Boolean).join(' · ');

  return (
    <div className="screen no-tab home">
      <header className="app-head">
        <span className="app-head-actions">
          <button className="icon-btn" aria-label="パートナーから受け取る" onClick={() => navigate('/receive')}>
            <Icon name="users" />
          </button>
          <button className="icon-btn" aria-label="資料から旅行をつくる" onClick={() => navigate('/import')}>
            <Icon name="upload" />
          </button>
          <button className="icon-btn" aria-label="設定" onClick={goSettings}>
            <Icon name="gear" />
          </button>
        </span>
      </header>
      <div className="page-title">
        <h1>旅行</h1>
        {summary && <p>{summary}</p>}
      </div>

      {data === undefined && pending !== 0 ? (
        <div className="skeleton-card" aria-label="読み込み中" />
      ) : list.length === 0 ? (
        <section className="intro-card">
          <h2>最初の旅行をつくりましょう</h2>
          <p className="caption">日程・フライト・ホテル・予算・持ち物を、ひとつの旅にまとめます。</p>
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
          <button className="btn secondary" style={{ marginTop: 8 }} onClick={() => void addHawaiiSample().then((id) => navigate(`/t/${id}`))}>
            <Icon name="sparkle" /> ハワイのサンプルを見る
          </button>
        </section>
      ) : (
        <>
          {samples.length > 0 && (
            <div className="sample-note" role="note">
              <Icon name="sparkle" size={16} />
              <span className="grow">サンプルの旅行が入っています</span>
              <button
                className="text-btn"
                onClick={async () => {
                  if (!window.confirm('サンプルの旅行を削除しますか？（自分で作った旅行は消えません）')) return;
                  await removeSamples();
                  toast.show('サンプルを削除しました');
                }}
              >
                削除
              </button>
            </div>
          )}
          {focus && <FocusCard d={focus.d} now={now} />}
          {coming.length > 0 && (
            <section className="home-sec">
              <h2 className="sec-head">
                {focus ? 'ほかの予定している旅' : 'これからの旅'}
                <small>{coming.length}</small>
              </h2>
              <div className="trip-cards">{coming.map(({ d }) => <TripCard key={d.trip.id} d={d} now={now} />)}</div>
            </section>
          )}
          {past.length > 0 && (
            <section className="home-sec">
              <h2 className="sec-head">
                これまでの旅
                <small>{past.length}</small>
              </h2>
              <div className="trip-cards">{past.map(({ d }) => <TripCard key={d.trip.id} d={d} now={now} />)}</div>
            </section>
          )}
        </>
      )}

      {list.length > 0 && (
        <button className="fab no-tab" aria-label="旅行を作成" onClick={() => setCreating(true)}>
          <Icon name="plus" stroke={2.2} />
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
