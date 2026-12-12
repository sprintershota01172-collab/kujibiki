/** 観光・グルメ: 観光スポット・レストラン・ショッピングの一覧と予約状況（予定データをそのまま使う） */
import { useState } from 'react';
import { fmtDateShort } from '../lib/dates';
import { PLAN_LABEL } from '../lib/labels';
import type { Plan } from '../lib/types';
import { Segmented } from '../ui/form';
import { useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Glyph } from '../ui/kit';
import { navigate } from '../ui/router';
import { unverifiedLabels } from '../ui/SourceLine';
import { TripHeader, useTripCtx } from './TripShell';

type Filter = 'all' | 'sight' | 'food' | 'booking';

export default function Spots() {
  const { trip, readOnly } = useTripCtx();
  const plans = useTripRows('plans', trip.id) ?? [];
  const [filter, setFilter] = useState<Filter>('all');
  const spots = plans.filter((p) => p.type === 'sightseeing' || p.type === 'restaurant' || p.type === 'shopping');
  const shown = spots
    .filter((p) => (filter === 'sight' ? p.type !== 'restaurant' : filter === 'food' ? p.type === 'restaurant' : filter === 'booking' ? p.needsBooking : true))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.startTime || '99').localeCompare(b.startTime || '99'));
  const unbooked = spots.filter((p) => p.needsBooking && !p.booked).length;
  const groups: { key: string; label: string; list: Plan[] }[] = [];
  for (const p of shown) {
    const key = p.date || 'none';
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, label: p.date ? fmtDateShort(p.date) : '日付未定', list: [] }));
    g.list.push(p);
  }

  return (
    <div className="screen">
      <TripHeader title="観光・グルメ" />
      <Segmented
        label="絞り込み"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: `すべて ${spots.length || ''}` },
          { value: 'sight', label: '観光' },
          { value: 'food', label: 'グルメ' },
          { value: 'booking', label: `要予約${unbooked ? ` ${unbooked}` : ''}` },
        ]}
      />
      {unbooked > 0 && filter !== 'booking' && (
        <button className="warn-line" onClick={() => setFilter('booking')}>
          <Icon name="alert" size={15} /> まだ予約していない場所が{unbooked}件あります
        </button>
      )}
      {shown.length === 0 && (
        <p className="caption" style={{ marginTop: 16 }}>
          {spots.length === 0 ? '観光スポット・レストランの予定はまだありません。予定に追加するか、予約確認書を読み込むとここに並びます。' : '該当する場所はありません。'}
        </p>
      )}
      {groups.map((g) => (
        <div key={g.key}>
          <div className="list-header">{g.label}</div>
          <div className="list">
            {g.list.map((p) => (
              <button key={p.id} className="row tight" onClick={() => navigate(`/t/${trip.id}/schedule?open=${p.id}`)}>
                <Glyph icon={PLAN_LABEL[p.type].icon} color={PLAN_LABEL[p.type].color} size="sm" />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="label ellipsis">{p.title}</div>
                  <div className="sub ellipsis">{[p.startTime, p.address, p.hours ? `営業 ${p.hours}` : '', p.partySize ? `${p.partySize}名` : ''].filter(Boolean).join(' · ') || PLAN_LABEL[p.type].label}</div>
                </div>
                {p.visited ? <span className="badge">行った</span> : p.needsBooking ? (p.booked ? <span className="badge ok">予約済み</span> : <span className="badge warn">未予約</span>) : null}
                {unverifiedLabels(p.src).length > 0 && <span className="badge warn">要確認</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
      {!readOnly && (
        <div className="hstack" style={{ gap: 8, marginTop: 16 }}>
          <button className="btn secondary" onClick={() => navigate(`/t/${trip.id}/schedule?add=1`)}><Icon name="plus" /> 予定を追加</button>
          <button className="btn secondary" onClick={() => navigate(`/t/${trip.id}/import`)}><Icon name="upload" /> 資料から追加</button>
        </div>
      )}
    </div>
  );
}
