import { useState } from 'react';
import { diffDays, eachDate, fmtDate, fromMinutes, toMinutes } from '../lib/dates';
import { deltaLabel, shiftPlanTimes, spanMinutes } from '../lib/datetime';
import { blankPlan } from '../lib/defaults';
import { directionsUrl, placeUrl, safeUrl, type MapApp } from '../lib/geo';
import { PLAN_LABEL } from '../lib/labels';
import { syncLinkedExpense } from '../lib/linkedExpense';
import { createRecord, removeRecord, restoreRecord, updateRecord } from '../lib/repo';
import { orderForInsert } from '../lib/schedule';
import { PLAN_TYPES, type ExpenseCategory, type Plan, type PlanType } from '../lib/types';
import { clean, parseAmount, validateMoney, validateTimes, validateUrl, type Errors } from '../lib/validate';
import { AttachmentField } from '../ui/attachments';
import { AmountInput, CurrencySelect, Field, ToggleRow } from '../ui/form';
import { Icon } from '../ui/Icon';
import { NameSuggestions, PlaceField } from '../ui/PlaceField';
import { isLatLng } from '../lib/geo';
import { Sheet } from '../ui/Sheet';
import { DateField, DurationStepper, TimeField } from '../ui/pickers';
import { errorText, useToast } from '../ui/toast';
import { useTripCtx } from './TripShell';
import { fmtDateTime } from '../lib/dates';
import { SourceLine } from '../ui/SourceLine';

const EXP_CAT: Record<PlanType, ExpenseCategory> = {
  flight: 'flight', train: 'transport', bus: 'transport', car: 'transport', hotel: 'hotel', restaurant: 'food', sightseeing: 'activity', shopping: 'shopping', free: 'other', other: 'other',
};

export function PlanForm({ plan, date, dayPlans, onClose, mapApp }: { plan?: Plan; date: string; dayPlans: Plan[]; onClose: () => void; mapApp: MapApp }) {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const [d, setD] = useState(() => (plan ? { ...plan } : { ...blankPlan(trip.id, date, trip.localCurrency) }));
  const [cost, setCost] = useState(plan?.cost != null ? String(plan.cost) : '');
  const [duration, setDuration] = useState<number | null>(plan?.durationMin ? plan.durationMin : null);
  const [shiftNote, setShiftNote] = useState('');
  const [toBudget, setToBudget] = useState(plan ? plan.expenseId !== null || plan.cost === null : true);
  const [more, setMore] = useState(!!plan && !!(plan.bookingRef || plan.url || plan.caution || plan.photoIds.length || plan.cost !== null));
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nameFocus, setNameFocus] = useState(false);
  const [nameTyped, setNameTyped] = useState(false);

  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };

  const save = async () => {
    const c = parseAmount(cost);
    const span = spanMinutes(d.startTime, d.endTime);
    const dur = span ?? duration;
    const e: Errors = { ...validateTimes(d.startTime, d.endTime), ...validateUrl(d.url), ...validateMoney(c === null ? null : c, 'cost') };
    if (!d.title.trim()) e.title = '予定名を入力してください';
    if (dur !== null && (Number.isNaN(dur) || dur < 0 || dur > 60 * 48)) e.duration = '0〜2880分で入力してください';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const fields = {
        ...d,
        title: clean(d.title),
        address: clean(d.address, 300),
        bookingRef: clean(d.bookingRef, 60),
        memo: clean(d.memo, 4000),
        caution: clean(d.caution, 1000),
        url: d.url.trim(),
        cost: c,
        durationMin: dur,
      };
      delete (fields as { src?: unknown }).src;
      let saved: Plan;
      if (plan) {
        const moved = plan.date !== d.date;
        const order = moved ? orderForInsert(dayPlans.filter((p) => p.date === d.date), d.startTime) : plan.order;
        saved = (await updateRecord('plans', plan.id, { ...fields, order }))!;
      } else {
        const order = orderForInsert(dayPlans.filter((p) => p.date === d.date), d.startTime);
        saved = await createRecord('plans', { ...fields, order });
      }
      const expenseId = await syncLinkedExpense(trip, { kind: 'plan', id: saved.id }, saved.expenseId, {
        title: saved.title,
        category: EXP_CAT[saved.type],
        amount: toBudget ? c : null,
        currency: saved.currency,
        date: saved.date,
        confirmed: saved.booked,
      });
      if (expenseId !== saved.expenseId) await updateRecord('plans', saved.id, { expenseId });
      toast.show(plan ? '保存しました' : '予定を追加しました');
      onClose();
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!plan) return;
    try {
      await removeRecord('plans', plan.id);
      if (plan.expenseId) await removeRecord('expenses', plan.expenseId).catch(() => {});
      onClose();
      toast.show(`「${plan.title}」を削除しました`, {
        action: {
          label: '元に戻す',
          run: async () => {
            await restoreRecord('plans', plan.id);
            if (plan.expenseId) await restoreRecord('expenses', plan.expenseId).catch(() => {});
          },
        },
      });
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };

  const dirUrl = plan ? directionsUrl(d, trip.moveMode, mapApp) : null;
  const mapLink = plan ? placeUrl(d, mapApp) : null;
  const span = spanMinutes(d.startTime, d.endTime);
  const days = eachDate(trip.startDate, trip.endDate);
  const dayNo = (x: string) => days.indexOf(x) + 1;
  const inTrip = (x: string) => !days.length || days.includes(x);

  // 開始を変えたら、終了は間隔を保ったまま一緒に動かす
  const setStart = (v: string) => {
    setD((x) => {
      const sp = spanMinutes(x.startTime, x.endTime);
      const nv = toMinutes(v);
      return { ...x, startTime: v, endTime: sp !== null && nv !== null ? fromMinutes(nv + sp) : x.endTime };
    });
    setDirty(true);
  };
  // 所要時間: 終了時刻があれば終了を動かす。なければ所要時間として保存
  const setSpan = (v: number | null) => {
    const sm = toMinutes(d.startTime);
    if (span !== null && sm !== null) {
      const nv = Math.min(1435, v ?? 0);
      setD((x) => ({ ...x, endTime: fromMinutes(sm + nv) }));
    } else setDuration(v);
    setDirty(true);
  };
  // ワンタップで予定ごとずらす（30分後・翌日 など）
  const shift = (min: number, label: string) => {
    const before = d;
    const next = shiftPlanTimes(d, min);
    setD((x) => ({ ...x, ...next }));
    setDirty(true);
    const moved = next.date !== before.date ? ` · ${fmtDate(next.date)}` : '';
    setShiftNote(`${label}にずらしました${next.startTime ? `（${before.startTime || '—'} → ${next.startTime}）` : ''}${moved}`);
  };
  const canShift = (min: number) => {
    if (!d.date) return false;
    const next = shiftPlanTimes(d, min);
    if (min % 1440 !== 0 && toMinutes(d.startTime) === null) return false;
    return inTrip(next.date) || !inTrip(d.date);
  };

  return (
    <Sheet
      title={plan ? '予定' : '予定を追加'}
      onClose={onClose}
      full
      dirty={dirty}
      action={
        !readOnly && (
          <button className="text-btn bold" onClick={save} disabled={saving}>
            {plan ? '保存' : '追加'}
          </button>
        )
      }
    >
      <SourceLine src={plan?.src} table="plans" id={plan?.id} readOnly={readOnly} />
      <div className="form">
        {plan && (
          <div className="grid3">
            {dirUrl ? (
              <a className="btn small secondary" href={dirUrl} target="_blank" rel="noopener noreferrer">
                <Icon name="nav" /> 経路
              </a>
            ) : (
              <button className="btn small secondary" disabled>
                <Icon name="nav" /> 経路
              </button>
            )}
            <button className={`btn small ${d.visited ? '' : 'plain'}`} disabled={readOnly} onClick={async () => { const v = !d.visited; setD((x) => ({ ...x, visited: v })); await updateRecord('plans', plan.id, { visited: v }); }}>
              <Icon name={d.visited ? 'checkcircle' : 'check'} /> 訪問済み
            </button>
            <button className={`btn small ${d.favorite ? '' : 'plain'}`} disabled={readOnly} onClick={async () => { const v = !d.favorite; setD((x) => ({ ...x, favorite: v })); await updateRecord('plans', plan.id, { favorite: v }); }}>
              <Icon name="star" fill={d.favorite} /> お気に入り
            </button>
          </div>
        )}
        {plan && mapLink && (
          <a href={mapLink} target="_blank" rel="noopener noreferrer" className="caption">
            地図アプリで場所を開く <Icon name="external" size={12} />
          </a>
        )}
        <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>
          <Field label="種類">
            <div className="type-grid" role="radiogroup" aria-label="予定の種類">
              {PLAN_TYPES.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={d.type === t} className={d.type === t ? 'on' : ''} onClick={() => set('type', t)}>
                  <Icon name={PLAN_LABEL[t].icon} />
                  {t === 'shopping' ? '買い物' : PLAN_LABEL[t].label}
                </button>
              ))}
            </div>
          </Field>
          {(d.type === 'flight' || d.type === 'hotel') && !plan && (
            <div className="banner info">
              <Icon name="info" />
              <div className="grow">便名・座席やチェックイン情報などの詳細は「予約」タブに登録すると、ダッシュボードと通知にも反映されます。</div>
            </div>
          )}
          <Field label="予定名" error={errors.title} htmlFor="pf-title">
            <input id="pf-title" className={`input${errors.title ? ' invalid' : ''}`} value={d.title} maxLength={120} placeholder="例: ダイヤモンドヘッド登山・ハレクラニ" autoComplete="off" onFocus={() => setNameFocus(true)} onBlur={() => setNameFocus(false)} onChange={(e) => { set('title', e.target.value); setNameTyped(true); }} />
            <NameSuggestions
              term={d.title}
              active={nameFocus && nameTyped && !d.address.trim() && !isLatLng(d.lat, d.lng)}
              near={trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null}
              onPick={(p) => { setD((x) => ({ ...x, address: p.address, lat: p.lat, lng: p.lng })); setDirty(true); setNameTyped(false); }}
            />
          </Field>
          <Field label="日付" htmlFor="pf-date">
            <DateField
              id="pf-date"
              title="日付"
              value={d.date}
              onChange={(v) => set('date', v)}
              placeholder="日付未定（行きたい場所に残す）"
              allowClear
              format={(x) => (dayNo(x) ? `${dayNo(x)}日目 · ${fmtDate(x)}` : fmtDate(x, true))}
              min={days.length && inTrip(d.date) ? trip.startDate : undefined}
              max={days.length && inTrip(d.date) ? trip.endDate : undefined}
              range={days.length ? { start: trip.startDate, end: trip.endDate } : undefined}
              chips={days.map((x, i) => ({ label: `${i + 1}日目`, date: x }))}
            />
          </Field>
          <div className="row2">
            <Field label="開始" error={errors.startTime} htmlFor="pf-start">
              <TimeField id="pf-start" title="開始時刻" value={d.startTime} onChange={setStart} invalid={!!errors.startTime} />
            </Field>
            <Field label="終了" error={errors.endTime} htmlFor="pf-end">
              <TimeField id="pf-end" title="終了時刻" value={d.endTime} defaultValue={toMinutes(d.startTime) !== null ? fromMinutes(toMinutes(d.startTime)! + (duration ?? 60)) : undefined} onChange={(v) => set('endTime', v)} invalid={!!errors.endTime} />
            </Field>
          </div>
          <Field label="所要時間" error={errors.duration} htmlFor="pf-dur">
            <DurationStepper id="pf-dur" value={span ?? duration} onChange={setSpan} max={span !== null ? 1435 : 2880} note={span !== null ? '終了時刻も一緒に変わります' : toMinutes(d.startTime) !== null && duration ? `${fromMinutes(toMinutes(d.startTime)! + duration)} まで` : undefined} />
          </Field>
          <div className="field">
            <span className="field-label">ワンタップで日時をずらす</span>
            <div className="shift-chips" role="group" aria-label="日時をずらす">
              <button type="button" className="chip" disabled={!canShift(-15)} onClick={() => shift(-15, '15分前')}>15分前</button>
              <button type="button" className="chip" disabled={!canShift(30)} onClick={() => shift(30, '30分後')}>30分後</button>
              <button type="button" className="chip" disabled={!canShift(60)} onClick={() => shift(60, '1時間後')}>1時間後</button>
              <button type="button" className="chip" disabled={!canShift(-1440)} onClick={() => shift(-1440, '前日')}>前日</button>
              <button type="button" className="chip" disabled={!canShift(1440)} onClick={() => shift(1440, '翌日')}>翌日</button>
            </div>
            {shiftNote && <div className="field-hint" aria-live="polite">{shiftNote}</div>}
            {plan && (plan.date !== d.date || plan.startTime !== d.startTime) && (
              <div className="field-hint">
                保存前: {fmtDate(plan.date)} {plan.startTime || ''}
                {plan.date !== d.date ? `（${deltaLabel(diffDays(plan.date, d.date) * 1440)}）` : ''}
              </div>
            )}
          </div>
          <PlaceField value={{ address: d.address, lat: d.lat, lng: d.lng }} title={d.title} near={trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null} onChange={(v) => { setD((x) => ({ ...x, ...v })); setDirty(true); }} onPicked={(p) => { if (!d.title.trim()) set('title', p.name); }} />
          <Field label="メモ" htmlFor="pf-memo">
            <textarea id="pf-memo" className="textarea" value={d.memo} maxLength={4000} onChange={(e) => set('memo', e.target.value)} placeholder="持ち物、待ち合わせ場所など" />
          </Field>
          <div className="list">
            <ToggleRow label="要予約" sub="予約が必要な予定（未予約なら通知します）" checked={d.needsBooking} onChange={(v) => set('needsBooking', v)} />
            {d.needsBooking && <ToggleRow label="予約済み" checked={d.booked} onChange={(v) => set('booked', v)} />}
          </div>
          <button type="button" className="disclosure" onClick={() => setMore(!more)} aria-expanded={more}>
            詳細（料金・予約番号・URL・写真・注意事項） <span>{more ? '▲' : '▼'}</span>
          </button>
          {more && (
            <>
              <div className="row2">
                <Field label="料金" error={errors.cost} htmlFor="pf-cost">
                  <AmountInput id="pf-cost" value={cost} invalid={!!errors.cost} onChange={(v) => { setCost(v); setDirty(true); }} />
                </Field>
                <Field label="通貨" htmlFor="pf-cur">
                  <CurrencySelect id="pf-cur" value={d.currency} onChange={(v) => set('currency', v)} />
                </Field>
              </div>
              <div className="list">
                <ToggleRow label="予算に計上する" sub="料金を「お金」タブの予定支出に登録します" checked={toBudget} onChange={(v) => { setToBudget(v); setDirty(true); }} />
              </div>
              <Field label="予約番号" htmlFor="pf-ref">
                <input id="pf-ref" className="input" value={d.bookingRef} maxLength={60} autoCapitalize="characters" onChange={(e) => set('bookingRef', e.target.value)} />
              </Field>
              <Field label="URL" error={errors.url} htmlFor="pf-url">
                <input id="pf-url" className={`input${errors.url ? ' invalid' : ''}`} type="url" inputMode="url" value={d.url} placeholder="https://" onChange={(e) => set('url', e.target.value)} />
              </Field>
              {safeUrl(d.url) && (
                <a href={safeUrl(d.url)!} target="_blank" rel="noopener noreferrer" className="caption">
                  リンクを開く <Icon name="external" size={12} />
                </a>
              )}
              <Field label="注意事項" htmlFor="pf-caution">
                <input id="pf-caution" className="input" value={d.caution} maxLength={1000} placeholder="例: 15分前集合・現金のみ" onChange={(e) => set('caution', e.target.value)} />
              </Field>
              <Field label="写真">
                <AttachmentField tripId={trip.id} ids={d.photoIds} readOnly={readOnly} onChange={(ids) => set('photoIds', ids)} />
              </Field>
            </>
          )}
        </fieldset>
        {!readOnly && (
          <button className="btn" onClick={save} disabled={saving}>
            {plan ? '保存' : '予定を追加'}
          </button>
        )}
        {plan && !readOnly && (
          <button className="btn danger" onClick={remove}>
            <Icon name="trash" /> この予定を削除
          </button>
        )}
        {plan && <p className="caption" style={{ textAlign: 'center' }}>最終更新: {plan.updatedBy} · {fmtDateTime(plan.updatedAt)}</p>}
      </div>
    </Sheet>
  );
}
