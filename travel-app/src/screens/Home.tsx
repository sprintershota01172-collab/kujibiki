import { useLiveQuery } from 'dexie-react-hooks';
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { db } from '../lib/db';
import { listByTrip, listTrips } from '../lib/repo';
import { nowLabel, toMinutes } from '../lib/dates';
import { flightTiming, mergedTimeline } from '../lib/schedule';
import { destTitle, tripPhase, type TripPhase } from '../lib/tripStatus';
import type { Flight, Hotel, Plan, Trip } from '../lib/types';
import { useNow } from '../ui/hooks';
import { Sheet } from '../ui/Sheet';
import { Icon, type IconName } from '../ui/Icon';
import { navigate } from '../ui/router';
import { BrandMark, mdw, PhotoCredit, tripDatesLine, useTripPhoto } from '../ui/visual';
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

/** カードの一行: いちばん近い予定（旅行中は次の予定、出発前は最初のフライト） */
function nextLine(d: TripData, p: TripPhase, now: number): { icon: IconName; text: string } {
  const { trip, flights, hotels, plans } = d;
  if (p.phase === 'past') return { icon: 'book', text: trip.rating > 0 ? `評価 ${'★'.repeat(trip.rating)}・旅の記録` : '旅の記録をまとめる' };
  if (p.phase === 'draft' || !trip.startDate) return { icon: 'calendar', text: '日程を決めましょう' };
  if (p.phase === 'ongoing') {
    const nowMin = toMinutes(nowLabel(trip.timezone, now)) ?? 0;
    const next = mergedTimeline(p.today, plans, flights, hotels).find((it) => (toMinutes(it.time) ?? -1) >= nowMin && !it.plan?.visited);
    return next ? { icon: next.icon, text: `次 ${next.time} ${next.title}` } : { icon: 'moon', text: '今日の予定はすべて終わりました' };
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

/** ホームの大きなカード（どの旅行も同じ大きさ。横にめくる） */
function TripSlide({ d, now, k }: { d: TripData; now: number; k: number }) {
  const { trip } = d;
  const p = tripPhase(trip, now);
  const photo = useTripPhoto(trip);
  const title = destTitle(trip);
  const todo = p.phase === 'past' ? 0 : d.toBook.length;
  const nl = nextLine(d, p, now);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const show = !!photo.url && !failed;
  const status =
    p.phase === 'ongoing' ? `旅行中 ${p.dayIndex}/${p.days}日目` : p.phase === 'upcoming' ? (p.daysUntil === 0 ? '今日出発' : p.daysUntil === 1 ? '明日出発' : `あと ${p.daysUntil} 日`) : p.phase === 'past' ? '終了' : '日程未定';
  return (
    <div className={`slide ${p.phase}${show ? ' has-photo' : ''}`} style={{ viewTransitionName: `trip-${trip.id}`, ['--k' as string]: k } as CSSProperties}>
      <span className="slide-media" aria-hidden="true" style={{ backgroundImage: photo.tone || undefined }}>
        {show && <img src={photo.url!} alt="" className={loaded ? 'in' : ''} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} decoding="async" referrerPolicy="no-referrer" />}
      </span>
      <span className="slide-shade" aria-hidden="true" />
      <button className="slide-hit" onClick={() => navigate(`/t/${trip.id}`)} aria-label={`${trip.name || title}を開く`} />
      <span className={`slide-status ${p.phase}`}>
        {p.phase === 'ongoing' && <i className="live-dot" />}
        {status}
      </span>
      {trip._shared === 1 && (
        <span className="slide-shared" aria-label="共有中">
          <Icon name="users" size={14} />
        </span>
      )}
      {show && photo.credit && <PhotoCredit p={photo.credit} className="slide-credit" />}
      <span className="slide-body">
        {trip.name && trip.name !== title && <span className="slide-eyebrow">{trip.name}</span>}
        <b className="slide-title">{title}</b>
        <span className="slide-dates">{trip.startDate ? tripDatesLine(trip, p) : '日程未定'}</span>
        <span className="slide-glass">
          <span className="slide-next">
            <Icon name={nl.icon} size={16} />
            <span className="ellipsis">{nl.text}</span>
          </span>
          {todo > 0 && <span className="badge warn">要対応 {todo}</span>}
          <span className="slide-go" aria-hidden="true">
            <Icon name="chev" size={16} />
          </span>
        </span>
      </span>
    </div>
  );
}

/** 横にめくるカードの列。中央からずれたカードは少し小さく・写真は視差で動く */
function Deck({ items, now, onCreate }: { items: TripData[]; now: number; onCreate: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(0);
  const count = items.length + 1;
  // 並ぶ動きは、このタブで最初にホームを開いたときだけ
  const [intro] = useState(() => {
    try {
      if (sessionStorage.getItem('tabi-deck-intro')) return false;
      sessionStorage.setItem('tabi-deck-intro', '1');
    } catch {
      return false;
    }
    return true;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // 戻ってきたときは前に見ていたカードから（写真が元の位置へ戻る動きのため）
    const saved = Number(sessionStorage.getItem('tabi-deck') || 0);
    if (saved > 0) el.scrollLeft = saved;
    let raf = 0;
    const update = () => {
      raf = 0;
      const cx = el.scrollLeft + el.clientWidth / 2;
      let best = 0;
      let bestD = Infinity;
      Array.from(el.children).forEach((c, i) => {
        const h = c as HTMLElement;
        const d = (h.offsetLeft + h.offsetWidth / 2 - cx) / Math.max(1, h.offsetWidth);
        const cl = Math.max(-1, Math.min(1, d));
        h.style.setProperty('--d', cl.toFixed(3));
        h.style.setProperty('--a', Math.abs(cl).toFixed(3));
        if (Math.abs(d) < bestD) {
          bestD = Math.abs(d);
          best = i;
        }
      });
      setIdx(best);
      try {
        sessionStorage.setItem('tabi-deck', String(Math.round(el.scrollLeft)));
      } catch {
        /* 保存できなくても動作には影響しない */
      }
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    el.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      el.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      cancelAnimationFrame(raf);
    };
  }, [items.length]);
  const go = (i: number) => (ref.current?.children[i] as HTMLElement | undefined)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  return (
    <>
      <div className={`deck${intro ? ' intro' : ''}`} ref={ref} aria-label="旅行（横にめくれます）">
        {items.map((d, i) => (
          <TripSlide key={d.trip.id} d={d} now={now} k={i} />
        ))}
        <div className="slide new" style={{ ['--k' as string]: items.length } as CSSProperties}>
          <span className="new-icon" aria-hidden="true">
            <Icon name="suitcase" size={30} />
          </span>
          <b>次の旅をつくる</b>
          <span className="caption">行き先と日程を入れるだけ。予約確認書から自動でつくることもできます。</span>
          <button className="btn" onClick={onCreate}>
            <Icon name="plus" /> 新しい旅行
          </button>
          <button className="btn secondary" onClick={() => navigate('/import')}>
            <Icon name="upload" /> 資料から作る
          </button>
        </div>
      </div>
      <div className="deck-dots" aria-label="カードの位置">
        {count > 9 ? (
          <span className="deck-count">
            {idx + 1} / {count}
          </span>
        ) : (
          Array.from({ length: count }, (_, i) => <button key={i} aria-current={i === idx ? 'true' : undefined} aria-label={i < items.length ? `${destTitle(items[i].trip)}へ` : '新しい旅行へ'} className={i === idx ? 'on' : ''} onClick={() => go(i)} />)
        )}
      </div>
    </>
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
  const total = coming.length + past.length;
  // これから（旅行中→出発の近い順）→ これまで（新しい順）の順に、同じ大きさのカードで横に並べる
  const deckItems = [...coming, ...past].map((x) => x.d);
  const goSettings = () => navigate('/settings');

  return (
    <div className={`screen no-tab home${list.length > 0 ? ' deck-mode' : ''}`}>
      {list.length === 0 && <Brand onSettings={goSettings} />}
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
          <header className="deck-head">
            <div className="deck-brand">
              <span className="wordmark" aria-label="タビ">
                <BrandMark />
                タビ
              </span>
              <button className="icon-btn" aria-label="設定" onClick={goSettings}>
                <Icon name="gear" />
              </button>
            </div>
            <div className="deck-title">
              <h1>旅行</h1>
              <button className="link-btn" onClick={() => setAllTrips(true)}>
                <Icon name="list" /> 一覧 {total}
              </button>
            </div>
            <p className="deck-sum">{[ongoing.length ? `旅行中 ${ongoing.length}` : '', upcoming.length ? `これから ${upcoming.length}` : '', past.length ? `これまで ${past.length}` : ''].filter(Boolean).join(' · ')}</p>
          </header>
          <Deck items={deckItems} now={now} onCreate={() => setCreating(true)} />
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
