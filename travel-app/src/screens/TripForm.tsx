import { useEffect, useRef, useState } from 'react';
import { addDays, diffDays, listTimeZones, offsetLabel, deviceTimeZone } from '../lib/dates';
import { addAttachment } from '../lib/files';
import { searchCity, type CityResult } from '../lib/geocode';
import { currencyForCountry, GRADIENTS } from '../lib/labels';
import { blankTrip, newTraveler } from '../lib/defaults';
import { actor, createRecord, updateRecord } from '../lib/repo';
import type { Trip } from '../lib/types';
import { clean, parseAmount, validateTrip, type Errors } from '../lib/validate';
import { useAttachmentUrl } from '../ui/attachments';
import { AmountInput, CurrencySelect, Field } from '../ui/form';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';
import { DateField } from '../ui/pickers';
import { errorText, useToast } from '../ui/toast';
import { uuid } from '../lib/ids';

type Draft = ReturnType<typeof blankTrip>;

export function TripForm({ trip, onClose, onSaved }: { trip?: Trip; onClose: () => void; onSaved: (id: string) => void }) {
  const [d, setD] = useState<Draft>(() => (trip ? { ...trip } : blankTrip('')));
  const [budget, setBudget] = useState(trip && trip.budget ? String(trip.budget) : '');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [results, setResults] = useState<CityResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  const [newName, setNewName] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const photoInput = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const photo = useAttachmentUrl(d.cover.kind === 'photo' ? d.cover.attachmentId : null);
  const tripId = useRef(trip?.id ?? uuid());

  useEffect(() => {
    if (!trip) void actor().then((me) => setD((x) => ({ ...x, travelers: [{ ...x.travelers[0], name: me }] })));
  }, [trip]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };

  const onDestination = (v: string) => {
    set('destination', v);
    clearTimeout(timer.current);
    setSearchErr('');
    if (v.trim().length < 2) return setResults([]);
    timer.current = setTimeout(async () => {
      setSearching(true);
      try {
        setResults(await searchCity(v));
      } catch (e) {
        setResults([]);
        setSearchErr(`候補を取得できません（${errorText(e)}）。目的地はそのまま保存できます`);
      } finally {
        setSearching(false);
      }
    }, 450);
  };

  const pickCity = (c: CityResult) => {
    const cur = currencyForCountry(c.countryCode);
    setD((x) => ({
      ...x,
      destination: [c.name, c.countryCode === 'JP' ? c.admin : c.country].filter(Boolean).join('・'),
      countryCode: c.countryCode,
      lat: c.lat,
      lng: c.lng,
      timezone: c.timezone,
      localCurrency: cur,
      name: x.name || `${c.name}旅行`,
    }));
    setResults([]);
    setDirty(true);
  };

  const save = async () => {
    const b = parseAmount(budget);
    const data: Draft = { ...d, name: clean(d.name), destination: clean(d.destination), notes: clean(d.notes, 4000), budget: b === null ? 0 : b };
    const e = validateTrip(data);
    if (b !== null && Number.isNaN(b)) e.budget = '数値で入力してください';
    if (data.travelers.length === 0) e.travelers = '旅行者を1人以上登録してください';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      if (trip) {
        await updateRecord('trips', trip.id, data);
        onSaved(trip.id);
      } else {
        const t = await createRecord('trips', { ...data, id: tripId.current, tripId: tripId.current });
        onSaved(t.id);
      }
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
      setSaving(false);
    }
  };

  const tzs = listTimeZones();
  return (
    <Sheet
      title={trip ? '旅行を編集' : '新しい旅行'}
      onClose={onClose}
      full
      dirty={dirty}
      action={
        <button className="text-btn bold" onClick={save} disabled={saving}>
          {trip ? '保存' : '作成'}
        </button>
      }
    >
      <div className="form">
        <Field label="目的地" error={errors.destination} hint={searching ? '候補を検索中…' : searchErr || '都市名を入力すると、時差・通貨・天気を自動設定します'} htmlFor="tf-dest">
          <input id="tf-dest" className={`input${errors.destination ? ' invalid' : ''}`} placeholder="例: ホノルル、京都、パリ" value={d.destination} autoComplete="off" onChange={(e) => onDestination(e.target.value)} />
          {results.length > 0 && (
            <div className="suggest" role="listbox">
              {results.map((c, i) => (
                <button key={i} type="button" role="option" aria-selected="false" onClick={() => pickCity(c)}>
                  <div>{c.name}</div>
                  <div className="caption">
                    {[c.admin, c.country].filter(Boolean).join('・')} · {offsetLabel(c.timezone)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Field>
        <Field label="旅行名" error={errors.name} htmlFor="tf-name">
          <input id="tf-name" className={`input${errors.name ? ' invalid' : ''}`} placeholder="例: 夏休みハワイ旅行" value={d.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <div className="row2">
          <Field label="出発日" error={errors.startDate} htmlFor="tf-start">
            <DateField
              id="tf-start"
              title="出発日"
              value={d.startDate}
              invalid={!!errors.startDate}
              range={d.startDate && d.endDate ? { start: d.startDate, end: d.endDate } : undefined}
              onChange={(v) => {
                setD((x) => {
                  // 出発日を動かしたら、日数を保ったまま帰宅日も動かす
                  const len = x.startDate && x.endDate && x.endDate >= x.startDate ? diffDays(x.startDate, x.endDate) : 0;
                  return { ...x, startDate: v, endDate: !x.endDate || x.endDate < v || len ? addDays(v, len) : x.endDate };
                });
                setDirty(true);
              }}
            />
          </Field>
          <Field label="帰宅日" error={errors.endDate} htmlFor="tf-end">
            <DateField id="tf-end" title="帰宅日" value={d.endDate} invalid={!!errors.endDate} min={d.startDate || undefined} defaultValue={d.startDate || undefined} range={d.startDate && d.endDate ? { start: d.startDate, end: d.endDate } : undefined} onChange={(v) => set('endDate', v)} />
          </Field>
        </div>
        <div className="row2">
          <Field label="予算" error={errors.budget} htmlFor="tf-budget">
            <AmountInput id="tf-budget" value={budget} invalid={!!errors.budget} placeholder="300000" onChange={(v) => { setBudget(v); setDirty(true); }} />
          </Field>
          <Field label="予算の通貨" htmlFor="tf-home">
            <CurrencySelect id="tf-home" value={d.homeCurrency} onChange={(v) => set('homeCurrency', v)} />
          </Field>
        </div>
        <div className="row2">
          <Field label="現地通貨" htmlFor="tf-local">
            <CurrencySelect id="tf-local" value={d.localCurrency} onChange={(v) => set('localCurrency', v)} />
          </Field>
          <Field label="現地タイムゾーン" error={errors.timezone} htmlFor="tf-tz">
            <select id="tf-tz" className="select" value={d.timezone} onChange={(e) => set('timezone', e.target.value)}>
              {!tzs.includes(d.timezone) && <option value={d.timezone}>{d.timezone}</option>}
              {tzs.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {d.timezone !== deviceTimeZone() && <div className="field-hint">現地時刻 {offsetLabel(d.timezone)}（この端末 {offsetLabel(deviceTimeZone())}）</div>}

        <Field label="旅行者（割り勘・持ち物の担当に使います）" error={errors.travelers}>
          <div className="list">
            {d.travelers.map((t, i) => (
              <div className="row" key={t.id}>
                <span className="avatar" style={{ background: t.color }}>
                  {t.name.slice(0, 1)}
                </span>
                <input
                  className="input"
                  aria-label={`旅行者${i + 1}の名前`}
                  style={{ background: 'transparent', border: 0, boxShadow: 'none', padding: '8px 0', minHeight: 40 }}
                  value={t.name}
                  maxLength={30}
                  onChange={(e) => set('travelers', d.travelers.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)))}
                />
                {d.travelers.length > 1 && (
                  <button className="text-btn danger" onClick={() => set('travelers', d.travelers.filter((x) => x.id !== t.id))} aria-label={`${t.name}を削除`}>
                    削除
                  </button>
                )}
              </div>
            ))}
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                const n = clean(newName, 30);
                if (!n) return;
                set('travelers', [...d.travelers, newTraveler(n, d.travelers.length)]);
                setNewName('');
              }}
            >
              <input className="input" style={{ background: 'transparent', border: 0, boxShadow: 'none', padding: '8px 0', minHeight: 40 }} placeholder="同行者の名前を追加" value={newName} maxLength={30} onChange={(e) => setNewName(e.target.value)} />
              <button className="text-btn bold" type="submit" disabled={!newName.trim()}>
                追加
              </button>
            </form>
          </div>
        </Field>

        <Field label="カバー">
          <div className="hstack wrap">
            {GRADIENTS.map((g, i) => (
              <button
                key={i}
                type="button"
                aria-label={`カバー色${i + 1}`}
                aria-pressed={d.cover.kind === 'gradient' && d.cover.value === i}
                onClick={() => set('cover', { kind: 'gradient', value: i })}
                style={{ width: 44, height: 44, borderRadius: 11, backgroundImage: g, outline: d.cover.kind === 'gradient' && d.cover.value === i ? '2px solid var(--accent)' : 'none', outlineOffset: 2 }}
              />
            ))}
            <button
              type="button"
              className="thumb add"
              style={{ width: 44, height: 44, borderRadius: 11, ...(photo.url ? { backgroundImage: `url(${photo.url})`, backgroundSize: 'cover', border: '2px solid var(--accent)' } : {}) }}
              aria-label="写真をカバーにする"
              onClick={() => photoInput.current?.click()}
            >
              {photo.url ? '' : <Icon name="camera" size={20} />}
            </button>
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  if (!trip) {
                    // 新規作成時は旅行IDを先に確保して写真を保存
                    const a = await addAttachmentDeferred(tripId.current, f);
                    set('cover', { kind: 'photo', attachmentId: a });
                  } else {
                    const a = await addAttachment(trip.id, f);
                    set('cover', { kind: 'photo', attachmentId: a.id });
                  }
                } catch (err) {
                  toast.show(errorText(err), { kind: 'error' });
                }
              }}
            />
          </div>
        </Field>

        <Field label="メモ" htmlFor="tf-notes">
          <textarea id="tf-notes" className="textarea" value={d.notes} maxLength={4000} onChange={(e) => set('notes', e.target.value)} placeholder="旅の目的、共有したいことなど" />
        </Field>
        <button className="btn" onClick={save} disabled={saving}>
          {trip ? '保存' : 'この内容で旅行を作成'}
        </button>
      </div>
    </Sheet>
  );
}

/** 旅行がまだ無い状態でカバー写真を追加（attachments は tripId で旅行に紐づく） */
async function addAttachmentDeferred(tripId: string, f: File): Promise<string> {
  const a = await addAttachment(tripId, f);
  return a.id;
}

export type { Draft as TripDraft };
