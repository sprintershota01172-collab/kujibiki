/**
 * ブランドの見た目を担う共通部品（写真の大判ビジュアル・搭乗券・日付の組版）。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { fmtDuration, isValidDate, offsetLabel } from '../lib/dates';
import { findPhoto, type AutoPhoto, type PhotoKind } from '../lib/photos';
import { flightTiming } from '../lib/schedule';
import { fmtMoney } from '../lib/labels';
import { coverStyle } from '../lib/tripStatus';
import type { Flight, Trip } from '../lib/types';
import { useAttachmentUrl } from './attachments';
import { Icon } from './Icon';

const WD_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const WD_JA = ['日', '月', '火', '水', '木', '金', '土'];
const MON_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** 日付の組版用パーツ: 12.12 / SAT / 土 / DEC / 12 */
export function edDate(date: string): { md: string; wd: string; wdJa: string; mon: string; day: string; year: string } | null {
  if (!isValidDate(date)) return null;
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { md: `${m}.${String(d).padStart(2, '0')}`, wd: WD_EN[w], wdJa: WD_JA[w], mon: MON_EN[m - 1], day: String(d), year: String(y) };
}

/** 12.12 SAT — 12.15 TUE */
export function EdRange({ start, end }: { start: string; end: string }) {
  const a = edDate(start);
  const b = edDate(end);
  if (!a) return <span className="ed-range">日程未定</span>;
  return (
    <span className="ed-range">
      <span>{a.md}</span> <small>{a.wd}</small>
      {b && start !== end && (
        <>
          <i aria-hidden="true">—</i>
          <span>{b.md}</span> <small>{b.wd}</small>
        </>
      )}
    </span>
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
 * 大判ビジュアル。写真が無いときは無関係な画像を出さず、ブランドの織り柄（紺×金の細線）を敷く。
 */
export function Hero({ url, credit, tone, className = '', onOpen, openLabel, children }: { url: string | null; credit?: AutoPhoto | null; tone?: string; className?: string; onOpen?: () => void; openLabel?: string; children?: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [url]);
  const show = url && !failed;
  return (
    <section className={`hero ${show ? 'has-photo' : 'no-photo'} ${className}`}>
      <div className="hero-media" aria-hidden="true" style={tone ? { backgroundImage: tone } : undefined}>
        <div className="weave" />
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

export function flightLabel(index: number, count: number): { en: string; ja: string } {
  if (count > 1 && index === count - 1) return { en: 'RETURN', ja: '復路' };
  if (index === 0) return { en: count > 1 ? 'OUTBOUND' : 'FLIGHT', ja: count > 1 ? '往路' : 'フライト' };
  return { en: 'CONNECTION', ja: '移動' };
}

/** 搭乗券風のフライト表示 */
export function FlightTicket({ f, label, onOpen, compact = false }: { f: Flight; label?: { en: string; ja: string }; onOpen?: () => void; compact?: boolean }) {
  const t = flightTiming(f);
  const name = [f.airline, f.flightNo].filter(Boolean).join(' ') || 'フライト';
  const d = edDate(f.depDate);
  const tzShift = f.depTz && f.arrTz && f.depTz !== f.arrTz ? `${offsetLabel(f.depTz)} → ${offsetLabel(f.arrTz)}` : '';
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag className={`ticket${compact ? ' compact' : ''}`} onClick={onOpen} aria-label={`${name} ${f.fromCode || f.fromName}から${f.toCode || f.toName}`}>
      <div className="ticket-top">
        <span className="eyebrow">
          {label ? (
            <>
              {label.en} <span className="ja">· {label.ja}</span>
            </>
          ) : (
            'FLIGHT'
          )}
        </span>
        {d && (
          <span className="ticket-date">
            {d.md} <small>{d.wd}</small>
          </span>
        )}
      </div>
      <div className="ticket-carrier">
        <span className="ticket-no">{name}</span>
        {f.bookingRef && !compact && <span className="badge ok">予約済</span>}
      </div>
      <div className="ticket-route">
        <div className="end">
          <b className="code">{f.fromCode || '—'}</b>
          <span className="tm">{f.depTime || '--:--'}</span>
          <small className="ellipsis">{[f.fromName, f.depTerminal].filter(Boolean).join(' ') || ' '}</small>
        </div>
        <div className="mid" aria-hidden="true">
          <span className="dur">{t.minutes !== null && t.minutes > 0 ? fmtDuration(t.minutes) : ''}</span>
          <span className="line">
            <Icon name="plane" size={14} />
          </span>
          <span className="tz">{tzShift}</span>
        </div>
        <div className="end r">
          <b className="code">{f.toCode || '—'}</b>
          <span className="tm">
            {f.arrTime || '--:--'}
            {t.dayShift !== 0 && <sup>{t.dayShift > 0 ? `+${t.dayShift}` : t.dayShift}</sup>}
          </span>
          <small className="ellipsis">{[f.toName, f.arrTerminal].filter(Boolean).join(' ') || ' '}</small>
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
            <span>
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
