/**
 * 行きたい場所: 観光スポット・お店・買い物の場所を1枚のリストに並べる。
 * データは「予定」と同じもの（日付が未定なら行きたい場所として残り、日付を決めると旅程に入る）。
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { eachDate, fmtDateShort } from '../lib/dates';
import { getKV } from '../lib/db';
import { blankPlan } from '../lib/defaults';
import type { MapApp } from '../lib/geo';
import { PLAN_LABEL } from '../lib/labels';
import { createRecord, updateRecord } from '../lib/repo';
import type { Plan, PlanType } from '../lib/types';
import { clean } from '../lib/validate';
import { Segmented } from '../ui/form';
import { useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Glyph } from '../ui/kit';
import { useRoute } from '../ui/router';
import { unverifiedLabels } from '../ui/SourceLine';
import { errorText, useToast } from '../ui/toast';
import { PlanForm } from './PlanForm';
import { TripHeader, useTripCtx } from './TripShell';

type Filter = 'all' | 'undated' | 'booking' | 'visited';
const PLACE_TYPES: PlanType[] = ['sightseeing', 'restaurant', 'shopping'];
const ADD_TYPES: { value: PlanType; label: string }[] = [
  { value: 'sightseeing', label: '観光' },
  { value: 'restaurant', label: 'グルメ' },
  { value: 'shopping', label: '買い物' },
];

export default function Spots() {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const plans = useTripRows('plans', trip.id) ?? [];
  const mapApp = useLiveQuery(() => getKV<MapApp>('mapApp', 'google'), []) ?? 'google';
  const q = useRoute().query.get('f');
  const [filter, setFilter] = useState<Filter>(q === 'undated' || q === 'booking' || q === 'visited' ? q : 'all');
  const [name, setName] = useState('');
  const [type, setType] = useState<PlanType>('sightseeing');
  const [editing, setEditing] = useState<Plan | null>(null);
  const days = trip.startDate && trip.endDate ? eachDate(trip.startDate, trip.endDate) : [];

  const places = plans.filter((p) => PLACE_TYPES.includes(p.type));
  const undated = places.filter((p) => !p.date).length;
  const unbooked = places.filter((p) => p.needsBooking && !p.booked).length;
  const visited = places.filter((p) => p.visited).length;
  const shown = places
    .filter((p) => (filter === 'undated' ? !p.date : filter === 'booking' ? p.needsBooking : filter === 'visited' ? p.visited : true))
    .sort((a, b) => Number(a.visited) - Number(b.visited) || (a.date || '9999').localeCompare(b.date || '9999') || (a.startTime || '99').localeCompare(b.startTime || '99') || a.createdAt - b.createdAt);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = clean(name, 120);
    if (!title) return;
    try {
      await createRecord('plans', { ...blankPlan(trip.id, '', trip.localCurrency), type, title });
      setName('');
      toast.show(`「${title}」を追加しました`);
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };
  const toggleVisited = async (p: Plan) => {
    try {
      await updateRecord('plans', p.id, { visited: !p.visited });
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };
  const when = (p: Plan) => {
    if (!p.date) return '日付未定';
    const n = days.indexOf(p.date);
    return `${n >= 0 ? `${n + 1}日目 ` : ''}${fmtDateShort(p.date)}${p.startTime ? ` ${p.startTime}` : ''}`;
  };

  return (
    <div className="screen spots">
      <TripHeader title="行きたい場所" />

      {!readOnly && (
        <form className="wish-add" onSubmit={add}>
          <div className="wish-types" role="radiogroup" aria-label="種類">
            {ADD_TYPES.map((t) => (
              <button key={t.value} type="button" role="radio" aria-checked={type === t.value} className={`chip${type === t.value ? ' on' : ''}`} onClick={() => setType(t.value)}>
                <Icon name={PLAN_LABEL[t.value].icon} /> {t.label}
              </button>
            ))}
          </div>
          <div className="hstack add-bar">
            <input className="input" value={name} maxLength={120} placeholder="行きたい場所・お店の名前" aria-label="行きたい場所の名前" enterKeyHint="done" onChange={(e) => setName(e.target.value)} />
            <button className="btn small" type="submit" disabled={!name.trim()}>追加</button>
          </div>
        </form>
      )}

      <Segmented
        label="絞り込み"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: `すべて ${places.length || ''}`.trim() },
          { value: 'undated', label: `日付未定${undated ? ` ${undated}` : ''}` },
          { value: 'booking', label: `要予約${unbooked ? ` ${unbooked}` : ''}` },
          { value: 'visited', label: `行った${visited ? ` ${visited}` : ''}` },
        ]}
      />

      {shown.length === 0 ? (
        <p className="caption" style={{ marginTop: 14 }}>
          {places.length === 0 ? '行きたい観光スポット・お店を追加しましょう。日付を決めると旅程に入ります。' : '該当する場所はありません。'}
        </p>
      ) : (
        <div className="list wish-list">
          {shown.map((p) => (
            <div key={p.id} className={`row tight wish${p.visited ? ' done' : ''}${p.needsBooking ? (p.booked ? ' bk-done' : ' bk-need') : ''}`}>
              <button className="wish-check" aria-label={`${p.title}を${p.visited ? '未訪問' : '行った'}にする`} aria-pressed={p.visited} disabled={readOnly} onClick={() => void toggleVisited(p)}>
                <span className={`check${p.visited ? ' on' : ''}`}>{p.visited && <Icon name="check" stroke={2.5} />}</span>
              </button>
              <button className="grow wish-main" onClick={() => setEditing(p)}>
                <Glyph icon={PLAN_LABEL[p.type].icon} size="sm" />
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="label ellipsis">{p.title}</span>
                  <span className="sub ellipsis">{[when(p), p.address, p.hours ? `営業 ${p.hours}` : ''].filter(Boolean).join(' · ')}</span>
                </span>
                {p.needsBooking && (p.booked ? <span className="badge bk-done">予約済み</span> : <span className="badge bk-need">要予約</span>)}
                {unverifiedLabels(p.src).length > 0 && <span className="badge warn">要確認</span>}
              </button>
            </div>
          ))}
        </div>
      )}
      {places.length > 0 && <p className="caption faint" style={{ marginTop: 10 }}>左の丸で「行った」をチェック · タップで詳細・日付・予約を編集</p>}

      {editing && <PlanForm plan={editing} date={editing.date} dayPlans={plans} mapApp={mapApp} onClose={() => setEditing(null)} />}
    </div>
  );
}
