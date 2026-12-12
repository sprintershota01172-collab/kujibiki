import { useState } from 'react';
import { findAirport, searchAirports } from '../lib/airports';
import { addDays, deviceTimeZone, fmtDateShort, fmtDuration, isValidDate, listTimeZones, offsetLabel, diffDays } from '../lib/dates';
import { blankFlight, blankHotel } from '../lib/defaults';
import { isLatLng, placeUrl, safeUrl, telUrl } from '../lib/geo';
import { fmtMoney, PLAN_LABEL } from '../lib/labels';
import { syncLinkedExpense } from '../lib/linkedExpense';
import { createRecord, removeRecord, restoreRecord, updateRecord } from '../lib/repo';
import { flightTiming, validateFlight } from '../lib/schedule';
import type { Flight, Hotel } from '../lib/types';
import { clean, parseAmount, validateMoney, validateTimes, validateUrl, type Errors } from '../lib/validate';
import { AttachmentField } from '../ui/attachments';
import { AmountInput, CurrencySelect, Field } from '../ui/form';
import { useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { NameSuggestions, PlaceField } from '../ui/PlaceField';
import { navigate } from '../ui/router';
import { Sheet } from '../ui/Sheet';
import { DateField, TimeField, tripDayChips } from '../ui/pickers';
import { errorText, useToast } from '../ui/toast';
import { SyncBadge, useTripCtx } from './TripShell';
import { SourceLine, unverifiedLabels } from '../ui/SourceLine';
import { Segmented } from '../ui/form';
import { Glyph, NavBar, SectionTitle } from '../ui/kit';
import { flightLabel, FlightTicket, mdw, PlacePhoto } from '../ui/visual';
import { fmtDateTime } from '../lib/dates';

function TzSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const tzs = listTimeZones();
  return (
    <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {!tzs.includes(value) && <option value={value}>{value}</option>}
      {tzs.map((z) => (
        <option key={z} value={z}>
          {z} ({offsetLabel(z)})
        </option>
      ))}
    </select>
  );
}

function AirportInput({ id, code, onPick }: { id: string; code: string; onPick: (code: string, name: string, tz: string | null) => void }) {
  const [q, setQ] = useState(code);
  const [open, setOpen] = useState(false);
  const results = open ? searchAirports(q) : [];
  return (
    <div style={{ position: 'relative' }}>
      <input
        id={id}
        className="input"
        value={q}
        placeholder="HND / 羽田"
        autoCapitalize="characters"
        autoComplete="off"
        maxLength={40}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          const a = findAirport(e.target.value);
          onPick(e.target.value.toUpperCase().slice(0, 4), a?.name ?? '', a?.tz ?? null);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 200)}
      />
      {results.length > 0 && (
        <div className="suggest" style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, top: '100%' }}>
          {results.map((a) => (
            <button
              key={a.code}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQ(a.code);
                setOpen(false);
                onPick(a.code, a.name, a.tz);
              }}
            >
              <b>{a.code}</b> {a.name}
              <div className="caption">{a.city} · {offsetLabel(a.tz)}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FlightForm({ flight, onClose }: { flight?: Flight; onClose: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const tripRange = { start: trip.startDate, end: trip.endDate };
  const chips = tripDayChips(trip.startDate, trip.endDate);
  const toast = useToast();
  const [d, setD] = useState(() => (flight ? { ...flight } : { ...blankFlight(trip.id, trip.startDate, trip.homeCurrency), arrTz: trip.timezone }));
  const [price, setPrice] = useState(flight?.price != null ? String(flight.price) : '');
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };
  const timing = flightTiming(d);
  const timingErr = validateFlight(d);

  const save = async () => {
    const p = parseAmount(price);
    const e: Errors = { ...validateTimes(d.depTime, d.arrTime), ...validateMoney(p, 'price') };
    if (!d.flightNo.trim() && !d.airline.trim()) e.flightNo = '航空会社か便名を入力してください';
    if (!isValidDate(d.depDate)) e.depDate = '出発日を入力してください';
    if (!isValidDate(d.arrDate)) e.arrDate = '到着日を入力してください';
    if (timingErr && timing.minutes !== null && timing.minutes <= 0) e.arrTime = timingErr;
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const fields = { ...d, airline: clean(d.airline, 60), flightNo: clean(d.flightNo, 20).toUpperCase(), fromName: clean(d.fromName), toName: clean(d.toName), seat: clean(d.seat, 30), bookingRef: clean(d.bookingRef, 60), baggage: clean(d.baggage, 200), memo: clean(d.memo, 4000), depTerminal: clean(d.depTerminal, 40), arrTerminal: clean(d.arrTerminal, 40), price: p, cabin: clean(d.cabin ?? '', 40), checkin: clean(d.checkin ?? '', 300) };
      delete (fields as { src?: unknown }).src;
      const saved = flight ? (await updateRecord('flights', flight.id, fields))! : await createRecord('flights', fields);
      const name = [saved.airline, saved.flightNo].filter(Boolean).join(' ');
      const expenseId = await syncLinkedExpense(trip, { kind: 'flight', id: saved.id }, saved.expenseId, { title: `航空券 ${name} ${saved.fromCode}→${saved.toCode}`, category: 'flight', amount: p, currency: saved.currency, date: saved.depDate, confirmed: !!saved.bookingRef });
      if (expenseId !== saved.expenseId) await updateRecord('flights', saved.id, { expenseId });
      toast.show('フライトを保存しました');
      onClose();
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };

  return (
    <Sheet title={flight ? 'フライト' : 'フライトを追加'} onClose={onClose} full dirty={dirty} action={!readOnly && <button className="text-btn bold" onClick={save}>保存</button>}>
      <SourceLine src={flight?.src} table="flights" id={flight?.id} readOnly={readOnly} />
      <fieldset disabled={readOnly} className="form" style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="row2">
          <Field label="航空会社" htmlFor="ff-air">
            <input id="ff-air" className="input" value={d.airline} maxLength={60} placeholder="例: ANA" onChange={(e) => set('airline', e.target.value)} />
          </Field>
          <Field label="便名" error={errors.flightNo} htmlFor="ff-no">
            <input id="ff-no" className="input" value={d.flightNo} maxLength={20} autoCapitalize="characters" placeholder="NH184" onChange={(e) => set('flightNo', e.target.value)} />
          </Field>
        </div>
        <div className="list-header" style={{ margin: '8px 2px 0' }}><Icon name="takeoff" />出発</div>
        <div className="row2">
          <Field label="空港" htmlFor="ff-from">
            <AirportInput id="ff-from" code={d.fromCode} onPick={(code, name, tz) => { setD((x) => ({ ...x, fromCode: code, fromName: name || x.fromName, depTz: tz ?? x.depTz })); setDirty(true); }} />
          </Field>
          <Field label="ターミナル" htmlFor="ff-dt">
            <input id="ff-dt" className="input" value={d.depTerminal} maxLength={40} placeholder="第3ターミナル" onChange={(e) => set('depTerminal', e.target.value)} />
          </Field>
        </div>
        {d.fromName && <div className="field-hint">{d.fromName}</div>}
        <div className="row2">
          <Field label="出発日（現地）" error={errors.depDate} htmlFor="ff-dd">
            <DateField id="ff-dd" title="出発日（現地）" value={d.depDate} invalid={!!errors.depDate} allowClear defaultValue={trip.startDate} range={tripRange} chips={chips} onChange={(v) => { setD((x) => ({ ...x, depDate: v, arrDate: v && (!x.arrDate || x.arrDate < v) ? v : x.arrDate })); setDirty(true); }} />
          </Field>
          <Field label="出発時刻（現地）" error={errors.depTime} htmlFor="ff-dtm">
            <TimeField id="ff-dtm" title="出発時刻（現地）" value={d.depTime} invalid={!!errors.depTime} onChange={(v) => set('depTime', v)} />
          </Field>
        </div>
        <Field label="出発地のタイムゾーン" htmlFor="ff-dtz">
          <TzSelect id="ff-dtz" value={d.depTz} onChange={(v) => set('depTz', v)} />
        </Field>
        <div className="list-header" style={{ margin: '8px 2px 0' }}><Icon name="landing" />到着</div>
        <div className="row2">
          <Field label="空港" htmlFor="ff-to">
            <AirportInput id="ff-to" code={d.toCode} onPick={(code, name, tz) => { setD((x) => ({ ...x, toCode: code, toName: name || x.toName, arrTz: tz ?? x.arrTz })); setDirty(true); }} />
          </Field>
          <Field label="ターミナル" htmlFor="ff-at">
            <input id="ff-at" className="input" value={d.arrTerminal} maxLength={40} onChange={(e) => set('arrTerminal', e.target.value)} />
          </Field>
        </div>
        {d.toName && <div className="field-hint">{d.toName}</div>}
        <div className="row2">
          <Field label="到着日（現地）" error={errors.arrDate} htmlFor="ff-ad">
            <DateField id="ff-ad" title="到着日（現地）" value={d.arrDate} invalid={!!errors.arrDate} allowClear defaultValue={d.depDate || trip.startDate} range={tripRange} chips={chips} onChange={(v) => set('arrDate', v)} />
          </Field>
          <Field label="到着時刻（現地）" error={errors.arrTime} htmlFor="ff-atm">
            <TimeField id="ff-atm" title="到着時刻（現地）" value={d.arrTime} invalid={!!errors.arrTime} defaultValue={d.depTime || undefined} onChange={(v) => set('arrTime', v)} />
          </Field>
        </div>
        <Field label="到着地のタイムゾーン" htmlFor="ff-atz">
          <TzSelect id="ff-atz" value={d.arrTz} onChange={(v) => set('arrTz', v)} />
        </Field>
        {timing.minutes !== null && (
          <div className={`banner ${timingErr ? 'warn' : 'info'}`}>
            <Icon name={timingErr ? 'alert' : 'clock'} />
            <div className="grow">
              {timingErr ?? (
                <>
                  飛行時間 <b style={{ display: 'inline' }}>{fmtDuration(timing.minutes)}</b>
                  {timing.dayShift !== 0 && `（現地日付で${timing.dayShift > 0 ? '+' : ''}${timing.dayShift}日：時差・日付変更線を考慮済み）`}
                </>
              )}
            </div>
          </div>
        )}
        <div className="row2">
          <Field label="座席" htmlFor="ff-seat">
            <input id="ff-seat" className="input" value={d.seat} maxLength={30} placeholder="32A" onChange={(e) => set('seat', e.target.value)} />
          </Field>
          <Field label="予約番号" htmlFor="ff-ref">
            <input id="ff-ref" className="input" value={d.bookingRef} maxLength={60} autoCapitalize="characters" onChange={(e) => set('bookingRef', e.target.value)} />
          </Field>
        </div>
        <div className="row2">
          <Field label="クラス" htmlFor="ff-cabin">
            <input id="ff-cabin" className="input" value={d.cabin ?? ''} maxLength={40} placeholder="エコノミー" onChange={(e) => set('cabin', e.target.value)} />
          </Field>
          <Field label="預け入れ荷物" htmlFor="ff-bag">
            <input id="ff-bag" className="input" value={d.baggage} maxLength={200} placeholder="23kg × 2個" onChange={(e) => set('baggage', e.target.value)} />
          </Field>
        </div>
        <Field label="チェックイン（搭乗手続き）" htmlFor="ff-checkin">
          <input id="ff-checkin" className="input" value={d.checkin ?? ''} maxLength={300} placeholder="例: 出発24時間前からオンライン可" onChange={(e) => set('checkin', e.target.value)} />
        </Field>
        <div className="row2">
          <Field label="料金（予算に計上）" error={errors.price} htmlFor="ff-price">
            <AmountInput id="ff-price" value={price} onChange={(v) => { setPrice(v); setDirty(true); }} />
          </Field>
          <Field label="通貨" htmlFor="ff-cur">
            <CurrencySelect id="ff-cur" value={d.currency} onChange={(v) => set('currency', v)} />
          </Field>
        </div>
        <Field label="チケット画像・eチケットPDF">
          <AttachmentField tripId={trip.id} ids={d.attachmentIds} readOnly={readOnly} onChange={(ids) => set('attachmentIds', ids)} />
        </Field>
        <Field label="メモ" htmlFor="ff-memo">
          <textarea id="ff-memo" className="textarea" value={d.memo} maxLength={4000} onChange={(e) => set('memo', e.target.value)} />
        </Field>
        {!readOnly && <button type="button" className="btn" onClick={save}>保存</button>}
        {flight && !readOnly && (
          <button
            type="button"
            className="btn danger"
            onClick={async () => {
              await removeRecord('flights', flight.id);
              if (flight.expenseId) await removeRecord('expenses', flight.expenseId).catch(() => {});
              onClose();
              toast.show('フライトを削除しました', { action: { label: '元に戻す', run: async () => { await restoreRecord('flights', flight.id); if (flight.expenseId) await restoreRecord('expenses', flight.expenseId).catch(() => {}); } } });
            }}
          >
            <Icon name="trash" /> 削除
          </button>
        )}
        {flight && <p className="caption" style={{ textAlign: 'center' }}>最終更新: {flight.updatedBy} · {fmtDateTime(flight.updatedAt)}</p>}
      </fieldset>
    </Sheet>
  );
}

function HotelForm({ hotel, onClose }: { hotel?: Hotel; onClose: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const tripRange = { start: trip.startDate, end: trip.endDate };
  const chips = tripDayChips(trip.startDate, trip.endDate);
  const toast = useToast();
  const [d, setD] = useState(() => (hotel ? { ...hotel } : { ...blankHotel(trip.id, trip.startDate, trip.endDate, trip.localCurrency) }));
  const [price, setPrice] = useState(hotel?.price != null ? String(hotel.price) : '');
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [nameFocus, setNameFocus] = useState(false);
  const [nameTyped, setNameTyped] = useState(false);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };
  const nights = isValidDate(d.checkInDate) && isValidDate(d.checkOutDate) ? diffDays(d.checkInDate, d.checkOutDate) : 0;

  const save = async () => {
    const p = parseAmount(price);
    const e: Errors = { ...validateTimes(d.checkInTime, d.checkOutTime), ...validateMoney(p, 'price'), ...validateUrl(d.url) };
    if (!d.name.trim()) e.name = 'ホテル名を入力してください';
    if (!isValidDate(d.checkInDate)) e.checkInDate = 'チェックイン日を入力してください';
    if (!isValidDate(d.checkOutDate)) e.checkOutDate = 'チェックアウト日を入力してください';
    else if (nights <= 0) e.checkOutDate = 'チェックアウトはチェックインの翌日以降にしてください';
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const fields = { ...d, name: clean(d.name), address: clean(d.address, 300), bookingRef: clean(d.bookingRef, 60), roomType: clean(d.roomType, 80), phone: clean(d.phone, 40), url: d.url.trim(), memo: clean(d.memo, 4000), price: p, requests: clean(d.requests ?? '', 500) };
      delete (fields as { src?: unknown }).src;
      const saved = hotel ? (await updateRecord('hotels', hotel.id, fields))! : await createRecord('hotels', fields);
      const expenseId = await syncLinkedExpense(trip, { kind: 'hotel', id: saved.id }, saved.expenseId, { title: `宿泊 ${saved.name}（${nights}泊）`, category: 'hotel', amount: p, currency: saved.currency, date: saved.checkInDate, confirmed: !!saved.bookingRef });
      if (expenseId !== saved.expenseId) await updateRecord('hotels', saved.id, { expenseId });
      toast.show('ホテルを保存しました');
      onClose();
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };

  return (
    <Sheet title={hotel ? 'ホテル' : 'ホテルを追加'} onClose={onClose} full dirty={dirty} action={!readOnly && <button className="text-btn bold" onClick={save}>保存</button>}>
      <SourceLine src={hotel?.src} table="hotels" id={hotel?.id} readOnly={readOnly} />
      <fieldset disabled={readOnly} className="form" style={{ border: 0, padding: 0, margin: 0 }}>
        <Field label="ホテル名" error={errors.name} htmlFor="hf-name">
          <input id="hf-name" className={`input${errors.name ? ' invalid' : ''}`} value={d.name} maxLength={120} placeholder="例: ハレクラニ" autoComplete="off" onFocus={() => setNameFocus(true)} onBlur={() => setNameFocus(false)} onChange={(e) => { set('name', e.target.value); setNameTyped(true); }} />
          <NameSuggestions
            term={d.name}
            active={nameFocus && nameTyped && !d.address.trim() && !isLatLng(d.lat, d.lng)}
            near={trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null}
            onPick={(p) => { setD((x) => ({ ...x, address: p.address, lat: p.lat, lng: p.lng })); setDirty(true); setNameTyped(false); }}
          />
        </Field>
        <PlaceField value={{ address: d.address, lat: d.lat, lng: d.lng }} title={d.name} near={trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null} onChange={(v) => { setD((x) => ({ ...x, ...v })); setDirty(true); }} onPicked={(p) => { if (!d.name.trim()) set('name', p.name); }} />
        <div className="row2">
          <Field label="チェックイン" error={errors.checkInDate} htmlFor="hf-cid">
            <DateField id="hf-cid" title="チェックイン" value={d.checkInDate} invalid={!!errors.checkInDate} allowClear defaultValue={trip.startDate} range={tripRange} chips={chips} onChange={(v) => { setD((x) => ({ ...x, checkInDate: v, checkOutDate: v && (!x.checkOutDate || x.checkOutDate <= v) ? addDays(v, 1) : x.checkOutDate })); setDirty(true); }} />
          </Field>
          <Field label="時刻" error={errors.startTime} htmlFor="hf-cit">
            <TimeField id="hf-cit" title="チェックイン時刻" value={d.checkInTime} invalid={!!errors.startTime} defaultValue="15:00" onChange={(v) => set('checkInTime', v)} />
          </Field>
        </div>
        <div className="row2">
          <Field label="チェックアウト" error={errors.checkOutDate} hint={nights > 0 ? `${nights}泊` : undefined} htmlFor="hf-cod">
            <DateField id="hf-cod" title="チェックアウト" value={d.checkOutDate} invalid={!!errors.checkOutDate} allowClear min={d.checkInDate || undefined} defaultValue={d.checkInDate ? addDays(d.checkInDate, 1) : trip.startDate} range={tripRange} chips={chips} onChange={(v) => set('checkOutDate', v)} />
          </Field>
          <Field label="時刻" error={errors.endTime} htmlFor="hf-cot">
            <TimeField id="hf-cot" title="チェックアウト時刻" value={d.checkOutTime} invalid={!!errors.endTime} defaultValue="11:00" onChange={(v) => set('checkOutTime', v)} />
          </Field>
        </div>
        <div className="row2">
          <Field label="予約番号" htmlFor="hf-ref">
            <input id="hf-ref" className="input" value={d.bookingRef} maxLength={60} onChange={(e) => set('bookingRef', e.target.value)} />
          </Field>
          <Field label="部屋タイプ" htmlFor="hf-room">
            <input id="hf-room" className="input" value={d.roomType} maxLength={80} placeholder="ツイン" onChange={(e) => set('roomType', e.target.value)} />
          </Field>
        </div>
        <div className="row2">
          <Field label="人数" htmlFor="hf-guests">
            <input id="hf-guests" className="input" inputMode="numeric" value={d.guests ?? ''} placeholder="2" onChange={(e) => { const n = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10); set('guests', Number.isFinite(n) && n > 0 && n < 100 ? n : null); }} />
          </Field>
          <Field label="特別リクエスト" htmlFor="hf-req">
            <input id="hf-req" className="input" value={d.requests ?? ''} maxLength={500} placeholder="禁煙・高層階" onChange={(e) => set('requests', e.target.value)} />
          </Field>
        </div>
        <Field label="支払い状況">
          <Segmented
            label="支払い状況"
            value={d.payment || 'none'}
            onChange={(v) => set('payment', v === 'none' ? '' : (v as Hotel['payment']))}
            options={[{ value: 'paid', label: '支払い済み' }, { value: 'onsite', label: '現地払い' }, { value: 'unpaid', label: '未払い' }, { value: 'none', label: '未設定' }]}
          />
        </Field>
        <div className="row2">
          <Field label="宿泊料金（合計）" error={errors.price} htmlFor="hf-price">
            <AmountInput id="hf-price" value={price} onChange={(v) => { setPrice(v); setDirty(true); }} />
          </Field>
          <Field label="通貨" htmlFor="hf-cur">
            <CurrencySelect id="hf-cur" value={d.currency} onChange={(v) => set('currency', v)} />
          </Field>
        </div>
        <div className="row2">
          <Field label="電話番号" htmlFor="hf-tel">
            <input id="hf-tel" className="input" type="tel" value={d.phone} maxLength={40} onChange={(e) => set('phone', e.target.value)} />
          </Field>
          <Field label="公式サイト" error={errors.url} htmlFor="hf-url">
            <input id="hf-url" className="input" type="url" inputMode="url" value={d.url} placeholder="https://" onChange={(e) => set('url', e.target.value)} />
          </Field>
        </div>
        <Field label="予約確認書">
          <AttachmentField tripId={trip.id} ids={d.attachmentIds} readOnly={readOnly} onChange={(ids) => set('attachmentIds', ids)} />
        </Field>
        <Field label="メモ" htmlFor="hf-memo">
          <textarea id="hf-memo" className="textarea" value={d.memo} maxLength={4000} onChange={(e) => set('memo', e.target.value)} />
        </Field>
        {!readOnly && <button type="button" className="btn" onClick={save}>保存</button>}
        {hotel && !readOnly && (
          <button
            type="button"
            className="btn danger"
            onClick={async () => {
              await removeRecord('hotels', hotel.id);
              if (hotel.expenseId) await removeRecord('expenses', hotel.expenseId).catch(() => {});
              onClose();
              toast.show('ホテルを削除しました', { action: { label: '元に戻す', run: async () => { await restoreRecord('hotels', hotel.id); if (hotel.expenseId) await restoreRecord('expenses', hotel.expenseId).catch(() => {}); } } });
            }}
          >
            <Icon name="trash" /> 削除
          </button>
        )}
        {hotel && <p className="caption" style={{ textAlign: 'center' }}>最終更新: {hotel.updatedBy} · {fmtDateTime(hotel.updatedAt)}</p>}
      </fieldset>
    </Sheet>
  );
}

export default function Bookings() {
  const { trip, readOnly } = useTripCtx();
  const flights = (useTripRows('flights', trip.id) ?? []).sort((a, b) => (flightTiming(a).depUtc ?? 0) - (flightTiming(b).depUtc ?? 0));
  const hotels = (useTripRows('hotels', trip.id) ?? []).sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
  const [flight, setFlight] = useState<Flight | 'new' | null>(null);
  const [hotel, setHotel] = useState<Hotel | 'new' | null>(null);
  const [adding, setAdding] = useState(false);
  const reservations = (useTripRows('plans', trip.id) ?? [])
    .filter((p) => p.needsBooking || (p.bookingRef && p.type !== 'flight' && p.type !== 'hotel'))
    .sort((a, b) => Number(a.booked) - Number(b.booked) || (a.date || '9').localeCompare(b.date || '9') || a.startTime.localeCompare(b.startTime));

  // ホテル未登録の夜を検出（複数ホテルを移動する旅行向け）
  const nights: string[] = [];
  if (isValidDate(trip.startDate) && isValidDate(trip.endDate)) for (let d = trip.startDate; d < trip.endDate; d = addDays(d, 1)) nights.push(d);
  const uncovered = hotels.length ? nights.filter((n) => !hotels.some((h) => n >= h.checkInDate && n < h.checkOutDate)) : [];

  const sortedFlights = [...flights].sort((x, y) => (flightTiming(x).depUtc ?? 0) - (flightTiming(y).depUtc ?? 0));
  const sortedHotels = [...hotels].sort((x, y) => x.checkInDate.localeCompare(y.checkInDate));

  return (
    <div className="screen bookings">
      <NavBar title="予約" sub={trip.name} backLabel="概要" onBack={() => navigate(`/t/${trip.id}`)} right={<SyncBadge />} />
      {!readOnly && (
        <button className="import-cta" onClick={() => navigate(`/t/${trip.id}/import`)}>
          <Icon name="upload" />
          <span className="grow"><b>資料を読み込む</b><small>予約確認書のPDF・画像から自動登録</small></span>
          <span className="chev"><Icon name="chev" /></span>
        </button>
      )}

      <SectionTitle action={readOnly ? undefined : '追加'} onAction={() => setFlight('new')}>
        フライト{flights.length > 0 && <small>{flights.length}便</small>}
      </SectionTitle>
      {flights.length === 0 ? (
        <button className="res-empty" onClick={() => !readOnly && setFlight('new')} disabled={readOnly}>
          <Icon name="plane" />
          <span className="grow">フライトは未登録です。便名・時刻・座席・eチケットをまとめて保存できます。</span>
          {!readOnly && <span className="link-btn">追加</span>}
        </button>
      ) : (
        <div className="res-stack">
          {sortedFlights.map((f, i) => (
            <FlightTicket key={f.id} f={f} label={flightLabel(i, sortedFlights.length)} onOpen={() => setFlight(f)} />
          ))}
        </div>
      )}

      <SectionTitle action={readOnly ? undefined : '追加'} onAction={() => setHotel('new')}>
        ホテル{hotels.length > 0 && <small>{hotels.length}軒</small>}
      </SectionTitle>
      {hotels.length === 0 ? (
        <button className="res-empty" onClick={() => !readOnly && setHotel('new')} disabled={readOnly}>
          <Icon name="bed" />
          <span className="grow">ホテルは未登録です。複数のホテルを移動する旅行にも対応しています。</span>
          {!readOnly && <span className="link-btn">追加</span>}
        </button>
      ) : (
        <div className="res-stack">
          {sortedHotels.map((h) => {
            const n = diffDays(h.checkInDate, h.checkOutDate);
            const map = placeUrl({ ...h, title: h.name });
            const tel = telUrl(h.phone);
            const site = safeUrl(h.url);
            const ci = mdw(h.checkInDate);
            const co = mdw(h.checkOutDate);
            return (
              <article key={h.id} className="stay-card">
                {isLatLng(h.lat, h.lng) && <PlacePhoto name={h.name} lat={h.lat} lng={h.lng} className="wide" />}
                <button className="hotel-main" onClick={() => setHotel(h)} aria-label={`${h.name}を開く`}>
                  <span className="hotel-top">
                    <b className="hotel-name">{h.name}</b>
                    {h.bookingRef ? <span className="badge ok">予約済</span> : <span className="badge warn">番号未登録</span>}
                  </span>
                  {h.address && <span className="caption ellipsis">{h.address.split(',')[0]}</span>}
                  <span className="stay-io">
                    <span>
                      <small>チェックイン</small>
                      <b>{ci ? `${ci.md}(${ci.wd})` : '—'}</b>
                      <em>{h.checkInTime || '—'}</em>
                    </span>
                    <i aria-hidden="true">
                      <span>{n > 0 ? `${n}泊` : ''}</span>
                    </i>
                    <span className="r">
                      <small>チェックアウト</small>
                      <b>{co ? `${co.md}(${co.wd})` : '—'}</b>
                      <em>{h.checkOutTime || '—'}</em>
                    </span>
                  </span>
                  {(h.roomType || h.bookingRef || h.price !== null || h.attachmentIds.length > 0) && (
                    <span className="hotel-meta">
                      {h.roomType && <span className="badge">{h.roomType}</span>}
                      {h.bookingRef && <span className="badge">予約番号 {h.bookingRef}</span>}
                      {h.price !== null && <span className="badge">{fmtMoney(h.price, h.currency)}</span>}
                      {h.attachmentIds.length > 0 && <span className="badge accent"><Icon name="doc" />{h.attachmentIds.length}</span>}
                      {h.payment === 'paid' && <span className="badge ok">支払い済み</span>}
                      {(h.payment === 'unpaid' || h.payment === 'onsite') && <span className="badge warn">{h.payment === 'onsite' ? '現地払い' : '未払い'}</span>}
                      {unverifiedLabels(h.src).length > 0 && <span className="badge warn">要確認</span>}
                    </span>
                  )}
                </button>
                {(map || tel || site) && (
                  <div className="action-bar">
                    {map && <a href={map} target="_blank" rel="noopener noreferrer"><Icon name="pin" />地図</a>}
                    {tel && <a href={tel}><Icon name="phone" />電話</a>}
                    {site && <a href={site} target="_blank" rel="noopener noreferrer"><Icon name="globe" />サイト</a>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {uncovered.length > 0 && (
        <div className="banner warn" style={{ marginTop: 12 }}>
          <Icon name="bed" />
          <div className="grow">宿泊先が未登録の夜: {uncovered.map((n) => fmtDateShort(n)).join('、')}</div>
        </div>
      )}
      <SectionTitle action="一覧" onAction={() => navigate(`/t/${trip.id}/spots`)}>
        レストラン・観光の予約{reservations.length > 0 && <small>{reservations.filter((p) => p.booked).length}/{reservations.length}件 予約済み</small>}
      </SectionTitle>
      {reservations.length === 0 ? (
        <p className="caption">予約が必要な予定はありません。予定の「予約が必要」をオンにすると、ここで予約状況を管理できます。</p>
      ) : (
        <div className="list">
          {reservations.map((p) => (
            <button key={p.id} className="row tight" onClick={() => navigate(`/t/${trip.id}/schedule?open=${p.id}`)}>
              <Glyph icon={PLAN_LABEL[p.type].icon} color={PLAN_LABEL[p.type].color} size="sm" />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="label ellipsis">{p.title}</div>
                <div className="sub">{p.date ? fmtDateShort(p.date) : '日付未定'}{p.startTime ? ` ${p.startTime}` : ''}{p.partySize ? ` · ${p.partySize}名` : ''}{p.bookingRef ? ` · 予約番号 ${p.bookingRef}` : ''}</div>
              </div>
              {p.booked ? <span className="badge ok">予約済み</span> : <span className="badge warn">未予約</span>}
            </button>
          ))}
        </div>
      )}

      <p className="list-footer" style={{ marginTop: 12 }}>この端末のタイムゾーン: {deviceTimeZone()}（{offsetLabel(deviceTimeZone())}）。フライト時刻はすべて現地時刻で入力します。</p>

      {!readOnly && (
        <button className="fab" aria-label="予約を追加" onClick={() => setAdding(true)}>
          <Icon name="plus" stroke={2.25} />
        </button>
      )}
      {adding && (
        <Sheet title="予約を追加" onClose={() => setAdding(false)}>
          <div className="list">
            <button className="row indent" onClick={() => { setAdding(false); setFlight('new'); }}>
              <Glyph icon="plane" color={PLAN_LABEL.flight.color} />
              <div className="grow"><div className="label">フライト</div><div className="sub">便名・時刻・座席・eチケット</div></div>
              <span className="chev"><Icon name="chev" /></span>
            </button>
            <button className="row indent" onClick={() => { setAdding(false); setHotel('new'); }}>
              <Glyph icon="bed" color={PLAN_LABEL.hotel.color} />
              <div className="grow"><div className="label">ホテル</div><div className="sub">チェックイン・予約番号・連絡先</div></div>
              <span className="chev"><Icon name="chev" /></span>
            </button>
          </div>
        </Sheet>
      )}
      {flight && <FlightForm flight={flight === 'new' ? undefined : flight} onClose={() => setFlight(null)} />}
      {hotel && <HotelForm hotel={hotel === 'new' ? undefined : hotel} onClose={() => setHotel(null)} />}
    </div>
  );
}
