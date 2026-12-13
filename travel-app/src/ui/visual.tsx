/**
 * ブランドの見た目を担う共通部品（写真の大判ビジュアル・搭乗券・日付の組版）。
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { fmtDuration, fmtRangeCompact, isValidDate, offsetLabel } from '../lib/dates';
import { findPhoto, type AutoPhoto, type PhotoKind } from '../lib/photos';
import { flightTiming } from '../lib/schedule';
import { fmtMoney } from '../lib/labels';
import { coverStyle, type TripPhase } from '../lib/tripStatus';
import type { Flight, Hotel, Trip } from '../lib/types';
import { useAttachmentUrl } from './attachments';
import { Icon } from './Icon';

const WD_JA = ['日', '月', '火', '水', '木', '金', '土'];

/** 日付の部品: 12/10 ・ 木 ・ 12 ・ 10 */
export function mdw(date: string): { md: string; wd: string; m: number; d: number; y: number } | null {
  if (!isValidDate(date)) return null;
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { md: `${m}/${d}`, wd: WD_JA[w], m, d, y };
}

/** タビのマーク（地平線と日の出）。アプリアイコンと同じ形 */
export function BrandMark({ className = '' }: { className?: string }) {
  // コーラルの太陽が地平線から昇る（線は文字色）
  return (
    <svg className={className} viewBox="96 180 320 220" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="tabi-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFB592" />
          <stop offset="1" stopColor="#EE6A4D" />
        </linearGradient>
      </defs>
      <path d="M144 300 A112 112 0 0 1 368 300 Z" fill="url(#tabi-sun)" />
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <line x1="104" y1="334" x2="408" y2="334" strokeWidth="26" />
        <line x1="172" y1="384" x2="340" y2="384" strokeWidth="20" opacity="0.55" />
      </g>
    </svg>
  );
}

/** 写真を非同期に探す（見つからなければ null のまま） */
export function useAutoPhoto(name: string | undefined, lat: number | null | undefined, lng: number | null | undefined, kind: PhotoKind, enabled = true): AutoPhoto | null {
  const [p, setP] = useState<AutoPhoto | null>(null);
  useEffect(() => {
    let alive = true;
    setP(null);
    if (!enabled || !name) return;
    findPhoto(name, lat ?? null, lng ?? null, kind).then(
      (r) => alive && setP(r),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [name, lat, lng, kind, enabled]);
  return p;
}

/** 旅行の大判写真: 自分で設定した写真 → 目的地の写真（自動）→ なし */
export function useTripPhoto(trip: Pick<Trip, 'cover' | 'destination' | 'lat' | 'lng'>): { url: string | null; credit: AutoPhoto | null; tone: string } {
  const own = useAttachmentUrl(trip.cover.kind === 'photo' ? trip.cover.attachmentId : null);
  const hasOwn = trip.cover.kind === 'photo';
  const auto = useAutoPhoto(trip.destination, trip.lat, trip.lng, 'destination', !hasOwn);
  const tone = String(coverStyle({ cover: trip.cover.kind === 'gradient' ? trip.cover : { kind: 'gradient', value: 0 } }, null).backgroundImage ?? '');
  if (hasOwn && own.url) return { url: own.url, credit: null, tone };
  if (auto) return { url: auto.url, credit: auto, tone };
  return { url: null, credit: null, tone };
}

/** 写真の出典（撮影者・ライセンス） */
export function PhotoCredit({ p, className = '' }: { p: AutoPhoto; className?: string }) {
  const who = [p.artist, p.license].filter(Boolean).join(' / ');
  return (
    <a className={`photo-credit ${className}`} href={p.fileUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
      {p.article} · {who ? `${who} · ` : ''}Wikimedia Commons
    </a>
  );
}

/**
 * 大判ビジュアル。写真が無いときは無関係な画像を出さず、旅の色（無地のグラデーション）を敷く。
 */
export function Hero({ url, credit, tone, className = '', onOpen, openLabel, vt, children }: { url: string | null; credit?: AutoPhoto | null; tone?: string; className?: string; onOpen?: () => void; openLabel?: string; /** 画面の切り替えで形を変えてつなぐ名前（View Transitions） */ vt?: string; children?: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [url]);
  const show = url && !failed;
  return (
    <section className={`hero ${show ? 'has-photo' : 'no-photo'} ${className}`} style={vt ? ({ viewTransitionName: vt } as CSSProperties) : undefined}>
      <div className="hero-media" aria-hidden="true" style={tone ? { backgroundImage: tone } : undefined}>
        {show && <img src={url} alt="" className={loaded ? 'in' : ''} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} decoding="async" referrerPolicy="no-referrer" />}
      </div>
      <div className="hero-scrim" aria-hidden="true" />
      {onOpen && <button className="hero-hit" onClick={onOpen} aria-label={openLabel} />}
      <div className="hero-body">{children}</div>
      {show && credit && <PhotoCredit p={credit} />}
    </section>
  );
}

/** 写真のある記事の挿絵（スポット・ホテル）。見つからなければ何も描かない */
export function PlacePhoto({ name, lat, lng, className = '' }: { name: string; lat: number | null; lng: number | null; className?: string }) {
  const p = useAutoPhoto(name, lat, lng, 'place');
  const [ok, setOk] = useState(false);
  if (!p) return null;
  return (
    <figure className={`place-photo${ok ? ' in' : ''} ${className}`}>
      <img src={p.url} alt={p.article} loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={() => setOk(true)} onError={(e) => ((e.currentTarget.parentElement as HTMLElement).style.display = 'none')} />
      <figcaption>
        <PhotoCredit p={p} />
      </figcaption>
    </figure>
  );
}

export function flightLabel(index: number, count: number): string {
  if (count > 1 && index === count - 1) return '復路';
  if (index === 0) return count > 1 ? '往路' : 'フライト';
  return '乗継';
}

/** 旅の段階に合わせた日数の表示（大判写真の右下） */
export function HeroCount({ phase }: { phase: TripPhase }) {
  if (phase.phase === 'ongoing')
    return (
      <span className="hero-count" aria-label={`${phase.days}日間のうち${phase.dayIndex}日目`}>
        <b>{phase.dayIndex}</b>
        <small>/{phase.days}日目</small>
      </span>
    );
  if (phase.phase === 'upcoming') {
    if (phase.daysUntil <= 1)
      return (
        <span className="hero-count text">
          <b>{phase.daysUntil === 0 ? '今日出発' : '明日出発'}</b>
        </span>
      );
    return (
      <span className="hero-count" aria-label={`出発まであと${phase.daysUntil}日`}>
        <small>あと</small>
        <b>{phase.daysUntil}</b>
        <small>日</small>
      </span>
    );
  }
  return null;
}

/** 日程の 1 行: 12/10(木)–13(日) · 3泊4日 */
export function tripDatesLine(trip: Pick<Trip, 'startDate' | 'endDate'>, phase: TripPhase): string {
  const range = fmtRangeCompact(trip.startDate, trip.endDate);
  if (phase.days <= 0) return range;
  return `${range} · ${phase.nights > 0 ? `${phase.nights}泊${phase.days}日` : '日帰り'}`;
}

/** 宿泊の 1 行表示（ホーム・概要で共通） */
export function StayLine({ h, label, onOpen }: { h: Hotel; label?: string; onOpen: () => void }) {
  const ci = mdw(h.checkInDate);
  const co = mdw(h.checkOutDate);
  // 12/11(金) 15:00 → 14(月) 11:00（同じ月なら月を省く）
  const coLabel = co ? (ci && ci.m === co.m && ci.y === co.y ? `${co.d}(${co.wd})` : `${co.md}(${co.wd})`) : '—';
  return (
    <button className="stay-line" onClick={onOpen} aria-label={`${label ? `${label} ` : ''}${h.name}の予約を開く`}>
      <span className="glyph" aria-hidden="true">
        <Icon name="bed" />
      </span>
      <span className="grow">
        <b className="nm">{h.name}</b>
        <span className="dt">
          {label ? `${label} · ` : ''}
          {ci ? `${ci.md}(${ci.wd})` : '—'} {h.checkInTime} → {coLabel} {h.checkOutTime}
        </span>
      </span>
      <span className="chev" aria-hidden="true">
        <Icon name="chev" size={15} />
      </span>
    </button>
  );
}

/** フライトを1行で（概要・ホーム用）: 「TSA 12:40 → HND 16:35」＋「復路 · 12/14(月) · EVA航空 BR192」 */
export function FlightLine({ f, label, onOpen }: { f: Flight; label?: string; onOpen: () => void }) {
  const t = flightTiming(f);
  const name = [f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト';
  const d = mdw(f.depDate);
  const from = f.fromCode || f.fromName || '—';
  const to = f.toCode || f.toName || '—';
  return (
    <button className="stay-line flight-line" onClick={onOpen} aria-label={`${label ? `${label} ` : ''}${name} ${from}から${to}の予約を開く`}>
      <span className="glyph" aria-hidden="true">
        <Icon name="plane" />
      </span>
      <span className="grow">
        <b className="nm">
          {from} <span className="tm">{f.depTime || '--:--'}</span>
          <span className="arrow" aria-hidden="true">→</span>
          {to} <span className="tm">{f.arrTime || '--:--'}</span>
          {t.dayShift !== 0 && <sup>{t.dayShift > 0 ? `+${t.dayShift}` : t.dayShift}</sup>}
        </b>
        <span className="dt">
          {[label, d ? `${d.md}(${d.wd})` : '', name].filter(Boolean).join(' · ')}
          {!f.bookingRef && <span className="warn"> · 予約番号 未登録</span>}
        </span>
      </span>
      <span className="chev" aria-hidden="true">
        <Icon name="chev" size={15} />
      </span>
    </button>
  );
}

/** 搭乗券風のフライト表示 */
export function FlightTicket({ f, label, onOpen, compact = false }: { f: Flight; label?: string; onOpen?: () => void; compact?: boolean }) {
  const t = flightTiming(f);
  const name = [f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト';
  const d = mdw(f.depDate);
  const tzShift = f.depTz && f.arrTz && f.depTz !== f.arrTz ? `${offsetLabel(f.depTz)} → ${offsetLabel(f.arrTz)}` : '';
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag className={`ticket${compact ? ' compact' : ''}`} onClick={onOpen} aria-label={`${label ? `${label} ` : ''}${name} ${f.fromCode || f.fromName}から${f.toCode || f.toName}`}>
      <div className="ticket-top">
        <span className="lbl">{label ?? 'フライト'}</span>
        {d && <span className="ticket-date">{`${d.md}(${d.wd})`}</span>}
        <span className="ticket-no">{name}</span>
      </div>
      <div className="ticket-route">
        <div className="end">
          <b className="code">{f.fromCode || '—'}</b>
          <span className="tm">{f.depTime || '--:--'}</span>
          {!compact && <small className="ellipsis">{[f.fromName, f.depTerminal].filter(Boolean).join(' ') || ' '}</small>}
        </div>
        <div className="mid" aria-hidden="true">
          <span className="dur">{t.minutes !== null && t.minutes > 0 ? fmtDuration(t.minutes) : ''}</span>
          <span className="line">
            <Icon name="plane" size={13} />
          </span>
          {!compact && <span className="tz">{tzShift}</span>}
        </div>
        <div className="end r">
          <b className="code">{f.toCode || '—'}</b>
          <span className="tm">
            {f.arrTime || '--:--'}
            {t.dayShift !== 0 && <sup>{t.dayShift > 0 ? `+${t.dayShift}` : t.dayShift}</sup>}
          </span>
          {!compact && <small className="ellipsis">{[f.toName, f.arrTerminal].filter(Boolean).join(' ') || ' '}</small>}
        </div>
      </div>
      {!compact && (
        <div className="ticket-foot">
          <span>
            <small>予約番号</small>
            {f.bookingRef ? <b>{f.bookingRef}</b> : <b className="warn">未登録</b>}
          </span>
          <span>
            <small>座席</small>
            <b>{f.seat || '—'}</b>
          </span>
          {f.price !== null && (
            <span>
              <small>料金</small>
              <b>{fmtMoney(f.price, f.currency)}</b>
            </span>
          )}
          {f.baggage && (
            <span style={{ minWidth: 0 }}>
              <small>荷物</small>
              <b className="ellipsis">{f.baggage}</b>
            </span>
          )}
          {f.attachmentIds.length > 0 && (
            <span>
              <small>添付</small>
              <b className="accent">
                <Icon name="doc" size={13} />
                {f.attachmentIds.length}
              </b>
            </span>
          )}
        </div>
      )}
      {compact && (
        <div className="ticket-mini-foot">
          {f.bookingRef ? <span>予約番号 {f.bookingRef}</span> : <span className="warn">予約番号 未登録</span>}
          {f.seat && <span>座席 {f.seat}</span>}
        </div>
      )}
    </Tag>
  );
}
