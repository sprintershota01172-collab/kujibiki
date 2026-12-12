import { useEffect, useState } from 'react';
import { summarize } from '../lib/budget';
import { eachDate, fmtDate, fmtDateShort } from '../lib/dates';
import { blankJournal } from '../lib/defaults';
import { EXPENSE_LABEL, fmtMoney, PLAN_LABEL } from '../lib/labels';
import { createRecord, removeRecord, restoreRecord, updateRecord } from '../lib/repo';
import { EXPENSE_CATEGORIES, type JournalEntry } from '../lib/types';
import { clean } from '../lib/validate';
import { tripPhase } from '../lib/tripStatus';
import { AttachmentField, FileViewer, useAttachmentUrl } from '../ui/attachments';
import { Empty, Field, Segmented, ToggleRow } from '../ui/form';
import { useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';
import { DateField } from '../ui/pickers';
import { errorText, useToast } from '../ui/toast';
import { SyncBadge, TripHeader, useTripCtx } from './TripShell';
import { Glyph } from '../ui/kit';

function Stars({ value, onChange, readOnly }: { value: number; onChange: (v: number) => void; readOnly: boolean }) {
  return (
    <div className="stars" role="radiogroup" aria-label="旅行の評価">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n}つ星`} className={n <= value ? 'on' : ''} disabled={readOnly} onClick={() => onChange(value === n ? 0 : n)}>
          <Icon name="star" fill={n <= value} stroke={1.5} />
        </button>
      ))}
    </div>
  );
}

function EntrySheet({ entry, date, onClose }: { entry?: JournalEntry; date: string; onClose: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const [e, setE] = useState(() => (entry ? { ...entry } : { ...blankJournal(trip.id, date) }));
  const [dirty, setDirty] = useState(false);
  const days = eachDate(trip.startDate, trip.endDate);
  const set = (p: Partial<typeof e>) => {
    setE({ ...e, ...p });
    setDirty(true);
  };
  const save = async () => {
    if (!e.text.trim() && !e.title.trim() && e.photoIds.length === 0) return toast.show('写真かメモを入力してください', { kind: 'error' });
    try {
      const f = { ...e, title: clean(e.title), text: clean(e.text, 10000), placeName: clean(e.placeName) };
      if (entry) await updateRecord('journal', entry.id, f);
      else await createRecord('journal', f);
      onClose();
    } catch (x) {
      toast.show(errorText(x), { kind: 'error' });
    }
  };
  return (
    <Sheet title={entry ? '記録を編集' : '記録を追加'} onClose={onClose} full dirty={dirty} action={!readOnly && <button className="text-btn bold" onClick={save}>保存</button>}>
      <fieldset disabled={readOnly} className="form" style={{ border: 0, padding: 0, margin: 0 }}>
        <Field label="写真">
          <AttachmentField tripId={trip.id} ids={e.photoIds} accept="image/*" readOnly={readOnly} onChange={(ids) => set({ photoIds: ids })} label="写真" />
        </Field>
        <Field label="タイトル" htmlFor="j-title">
          <input id="j-title" className="input" value={e.title} maxLength={120} placeholder="例: 夕暮れの港" onChange={(x) => set({ title: x.target.value })} />
        </Field>
        <Field label="日付" htmlFor="j-date">
          <DateField
            id="j-date"
            title="日付"
            value={e.date}
            onChange={(v) => v && set({ date: v })}
            format={(x) => (days.includes(x) ? `${days.indexOf(x) + 1}日目 · ${fmtDate(x)}` : fmtDate(x, true))}
            range={days.length ? { start: days[0], end: days[days.length - 1] } : undefined}
            chips={days.map((d, i) => ({ label: `${i + 1}日目`, date: d }))}
          />
        </Field>
        <Field label="場所" htmlFor="j-place">
          <input id="j-place" className="input" value={e.placeName} maxLength={120} onChange={(x) => set({ placeName: x.target.value })} />
        </Field>
        <Field label="感想・思い出" htmlFor="j-text">
          <textarea id="j-text" className="textarea" rows={5} value={e.text} maxLength={10000} onChange={(x) => set({ text: x.target.value })} />
        </Field>
        <div className="list">
          <ToggleRow label="お気に入り" checked={e.favorite} onChange={(v) => set({ favorite: v })} />
        </div>
        {!readOnly && <button type="button" className="btn" onClick={save}>保存</button>}
        {entry && !readOnly && (
          <button type="button" className="btn danger" onClick={async () => { await removeRecord('journal', entry.id); onClose(); toast.show('記録を削除しました', { action: { label: '元に戻す', run: () => void restoreRecord('journal', entry.id) } }); }}>
            <Icon name="trash" /> 削除
          </button>
        )}
      </fieldset>
    </Sheet>
  );
}

function Photo({ id, onOpen }: { id: string; onOpen: () => void }) {
  const { url } = useAttachmentUrl(id);
  return <button className="ph" style={url ? { backgroundImage: `url(${url})` } : undefined} aria-label="写真を表示" onClick={onOpen} />;
}

export default function Journal() {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const entries = useTripRows('journal', trip.id) ?? [];
  const plans = useTripRows('plans', trip.id) ?? [];
  const expenses = useTripRows('expenses', trip.id) ?? [];
  const [tab, setTab] = useState<'days' | 'photos' | 'summary'>('days');
  const [open, setOpen] = useState<{ entry?: JournalEntry; date: string } | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [review, setReview] = useState(trip.review);
  const phase = tripPhase(trip);
  useEffect(() => setReview(trip.review), [trip.review]);

  const days = eachDate(trip.startDate, trip.endDate);
  const visited = plans.filter((p) => p.visited);
  const favPlans = plans.filter((p) => p.favorite);
  const photos = [...entries.flatMap((e) => e.photoIds), ...plans.flatMap((p) => p.photoIds)];
  const s = summarize(expenses.filter((e) => e.status === 'confirmed'), trip.budget);
  const defaultDate = phase.phase === 'ongoing' ? phase.today : trip.startDate;

  const saveTrip = async (p: { rating?: number; review?: string }) => {
    try {
      await updateRecord('trips', trip.id, p);
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    }
  };

  return (
    <div className="screen">
      <TripHeader title="旅の記録" right={<SyncBadge />} />

      <div className="card">
        <div className="hstack" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 15 }}>旅の評価</b>
          <Stars value={trip.rating} readOnly={readOnly} onChange={(v) => void saveTrip({ rating: v })} />
        </div>
        <textarea
          className="textarea"
          style={{ marginTop: 8 }}
          rows={3}
          value={review}
          maxLength={5000}
          disabled={readOnly}
          placeholder="旅全体の感想（入力を終えると自動保存）"
          aria-label="旅全体の感想"
          onChange={(e) => setReview(e.target.value)}
          onBlur={() => review !== trip.review && void saveTrip({ review: clean(review, 5000) })}
        />
        <div className="stat-row" style={{ marginTop: 10 }}>
          <div><b>{entries.length}</b><span>記録</span></div>
          <div><b>{photos.length}</b><span>写真</span></div>
          <div><b>{visited.length}</b><span>訪問</span></div>
          <div><b>{fmtMoney(s.confirmed, trip.homeCurrency)}</b><span>実費</span></div>
        </div>
      </div>

      <div style={{ height: 12 }} />
      <Segmented value={tab} onChange={setTab} label="表示" options={[{ value: 'days', label: '日ごと' }, { value: 'photos', label: `写真 ${photos.length || ''}` }, { value: 'summary', label: 'まとめ' }]} />
      <div style={{ height: 8 }} />

      {tab === 'days' &&
        (entries.length === 0 && phase.phase !== 'past' && phase.phase !== 'ongoing' ? (
          <div className="card">
            <Empty icon="book" title="旅行中・旅行後に記録しましょう" text="写真・感想・訪れた場所を日ごとに残せます。">
              {!readOnly && <button className="btn" onClick={() => setOpen({ date: defaultDate })}><Icon name="plus" /> 記録を追加</button>}
            </Empty>
          </div>
        ) : (
          days.map((d, i) => {
            const list = entries.filter((e) => e.date === d).sort((a, b) => a.createdAt - b.createdAt);
            const vis = visited.filter((p) => p.date === d);
            return (
              <div key={d}>
                <div className="section-title">
                  <span>{i + 1}日目 · {fmtDateShort(d)}</span>
                  {!readOnly && <button onClick={() => setOpen({ date: d })}>追加</button>}
                </div>
                {list.length === 0 && vis.length === 0 ? (
                  <p className="list-footer" style={{ marginTop: 0 }}>まだ記録がありません</p>
                ) : (
                  <div className="list">
                    {list.map((e) => (
                      <button key={e.id} className="row" style={{ alignItems: 'flex-start', textAlign: 'left' }} onClick={() => setOpen({ entry: e, date: d })}>
                        <div className="grow">
                          <div className="label hstack" style={{ gap: 6 }}>{e.favorite && <Icon name="heart" size={14} fill />}<span>{e.title || e.placeName || '記録'}</span></div>
                          {e.placeName && e.title && <div className="sub">{e.placeName}</div>}
                          {e.text && <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{e.text.slice(0, 200)}</div>}
                          {e.photoIds.length > 0 && (
                            <div className="photos" style={{ marginTop: 8 }} onClick={(x) => x.stopPropagation()}>
                              {e.photoIds.slice(0, 6).map((id) => <Photo key={id} id={id} onOpen={() => setView(id)} />)}
                            </div>
                          )}
                        </div>
                      </button>
                    ))}
                    {vis.map((p) => (
                      <div key={p.id} className="row">
                        <Glyph icon={PLAN_LABEL[p.type].icon} color={PLAN_LABEL[p.type].color} />
                        <div className="grow">
                          <div className="label hstack" style={{ gap: 6 }}>{p.favorite && <Icon name="heart" size={14} fill />}<span>{p.title}</span></div>
                          <div className="sub">訪問済み{p.startTime && ` · ${p.startTime}`}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        ))}

      {tab === 'photos' &&
        (photos.length === 0 ? (
          <div className="card"><Empty icon="image" title="写真はまだありません" text="記録や予定に追加した写真がここにまとまります。" /></div>
        ) : (
          <div className="photos">
            {photos.map((id) => <Photo key={id} id={id} onOpen={() => setView(id)} />)}
          </div>
        ))}

      {tab === 'summary' && (
        <>
          <div className="section-title">お気に入り</div>
          <div className="list">
            {favPlans.length === 0 && entries.every((e) => !e.favorite) && <div className="row"><span className="sub">予定や記録の「お気に入り」がここに表示されます</span></div>}
            {favPlans.map((p) => (
              <a key={p.id} className="row" href={`#/t/${trip.id}/schedule?date=${p.date}&open=${p.id}`}>
                <Glyph icon={PLAN_LABEL[p.type].icon} color={PLAN_LABEL[p.type].color} />
                <div className="grow"><div className="label">{p.title}</div><div className="sub">{fmtDateShort(p.date)}</div></div>
              </a>
            ))}
            {entries.filter((e) => e.favorite).map((e) => (
              <button key={e.id} className="row" onClick={() => setOpen({ entry: e, date: e.date })}>
                <Glyph icon="book" />
                <div className="grow" style={{ textAlign: 'left' }}><div className="label">{e.title || e.placeName || '記録'}</div><div className="sub">{fmtDateShort(e.date)}</div></div>
              </button>
            ))}
          </div>

          <div className="section-title">訪れた場所（{visited.length}）</div>
          <div className="list">
            {visited.length === 0 && <div className="row"><span className="sub">予定の「訪問済み」をオンにすると記録されます</span></div>}
            {visited.map((p) => (
              <div key={p.id} className="row">
                <Glyph icon={PLAN_LABEL[p.type].icon} color={PLAN_LABEL[p.type].color} />
                <div className="grow"><div className="label">{p.title}</div><div className="sub ellipsis">{fmtDateShort(p.date)}{p.address && ` · ${p.address}`}</div></div>
              </div>
            ))}
          </div>

          <div className="section-title">実際にかかった費用</div>
          <div className="list">
            {EXPENSE_CATEGORIES.filter((c) => s.byCategory[c]?.confirmed).map((c) => (
              <div key={c} className="row">
                <Glyph icon={EXPENSE_LABEL[c].icon} color={EXPENSE_LABEL[c].color} />
                <div className="grow label">{EXPENSE_LABEL[c].label}</div>
                <b>{fmtMoney(s.byCategory[c].confirmed, trip.homeCurrency)}</b>
              </div>
            ))}
            <div className="row">
              <div className="grow label"><b>合計（確定分）</b></div>
              <b>{fmtMoney(s.confirmed, trip.homeCurrency)}</b>
            </div>
            {trip.budget > 0 && (
              <div className="row">
                <div className="grow sub">予算 {fmtMoney(trip.budget, trip.homeCurrency)} に対して</div>
                <b style={{ color: s.confirmed > trip.budget ? 'var(--danger)' : 'var(--ok)' }}>
                  {s.confirmed > trip.budget ? '+' : '−'}{fmtMoney(Math.abs(trip.budget - s.confirmed), trip.homeCurrency)}
                </b>
              </div>
            )}
          </div>
        </>
      )}

      {!readOnly && (
        <button className="fab" aria-label="記録を追加" onClick={() => setOpen({ date: defaultDate })}>
          <Icon name="plus" stroke={2.25} />
        </button>
      )}
      {open && <EntrySheet entry={open.entry} date={open.date} onClose={() => setOpen(null)} />}
      {view && <FileViewer id={view} onClose={() => setView(null)} />}
    </div>
  );
}
