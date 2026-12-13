import { fmtMoney } from '../lib/labels';
import { useMemo, useState } from 'react';
import { addDays, diffDays, fmtDateShort, isValidDate, todayIn } from '../lib/dates';
import { db } from '../lib/db';
import { PACKING_LABEL } from '../lib/labels';
import { suggestPacking } from '../lib/packing';
import { createRecord, removeRecord, restoreRecord, updateRecord } from '../lib/repo';
import { tripPhase } from '../lib/tripStatus';
import { PACKING_CATEGORIES, type PackingCategory, type PackingItem, type Task } from '../lib/types';
import { clean } from '../lib/validate';
import { getWeather } from '../lib/weather';
import { Empty, Field, Segmented } from '../ui/form';
import { useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { useRoute } from '../ui/router';
import { Sheet } from '../ui/Sheet';
import { DateField } from '../ui/pickers';
import { errorText, useToast } from '../ui/toast';
import { SyncBadge, TripHeader, useTripCtx } from './TripShell';

function Check({ on }: { on: boolean }) {
  return (
    <span className={`check${on ? ' on' : ''}`} aria-hidden="true">
      <Icon name="check" stroke={3} />
    </span>
  );
}

function SuggestSheet({ onClose }: { onClose: () => void }) {
  const { trip } = useTripCtx();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const phase = tripPhase(trip);
  const international = trip.countryCode ? trip.countryCode !== 'JP' : trip.timezone !== 'Asia/Tokyo';
  const run = async () => {
    setLoading(true);
    try {
      let avg: number | null = null;
      let rainy = false;
      if (trip.lat !== null && trip.lng !== null) {
        const w = await getWeather(trip.lat, trip.lng).catch(() => null);
        const days = w?.data.days.filter((d) => d.date >= trip.startDate && d.date <= trip.endDate) ?? [];
        if (days.length) {
          avg = days.reduce((s, d) => s + d.max, 0) / days.length;
          rainy = days.some((d) => (d.rain ?? 0) >= 50);
        }
      }
      const list = suggestPacking({ international, nights: phase.nights, avgMaxTemp: avg, rainy });
      const existing = new Set((await db.packing.where('tripId').equals(trip.id).toArray()).filter((p) => p.deleted !== 1).map((p) => p.name));
      const now = Date.now();
      const rows = list.filter((s) => !existing.has(s.name)).map((s, i) => ({ tripId: trip.id, name: s.name, category: s.category, qty: s.qty, checked: false, assignee: null, order: now + i }));
      for (const r of rows) await createRecord('packing', r);
      toast.show(`${rows.length}件を追加しました`);
      onClose();
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
      setLoading(false);
    }
  };
  return (
    <Sheet title="おすすめの持ち物" onClose={onClose}>
      <div className="form">
        <p className="muted" style={{ margin: 0 }}>
          {international ? '海外旅行' : '国内旅行'}・{phase.nights}泊{trip.lat !== null ? '・現地の天気予報' : ''}をもとに、基本の持ち物リストを作成します。すでにある項目は追加されません。
        </p>
        <button className="btn" onClick={run} disabled={loading}>
          {loading ? <span className="spinner" style={{ borderTopColor: '#fff' }} /> : <Icon name="sparkle" />} リストを作成
        </button>
      </div>
    </Sheet>
  );
}

function ItemSheet({ item, onClose }: { item: PackingItem; onClose: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const [d, setD] = useState({ ...item });
  const save = async () => {
    if (!d.name.trim()) return;
    await updateRecord('packing', item.id, { name: clean(d.name), category: d.category, qty: Math.max(1, Math.min(99, d.qty || 1)), assignee: d.assignee });
    onClose();
  };
  return (
    <Sheet title="持ち物" onClose={onClose} action={!readOnly && <button className="text-btn bold" onClick={save}>保存</button>}>
      <fieldset disabled={readOnly} className="form" style={{ border: 0, padding: 0, margin: 0 }}>
        <Field label="名前" htmlFor="pk-name">
          <input id="pk-name" className="input" value={d.name} maxLength={120} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </Field>
        <div className="row2">
          <Field label="カテゴリ" htmlFor="pk-cat">
            <select id="pk-cat" className="select" value={d.category} onChange={(e) => setD({ ...d, category: e.target.value as PackingCategory })}>
              {PACKING_CATEGORIES.map((c) => <option key={c} value={c}>{PACKING_LABEL[c].label}</option>)}
            </select>
          </Field>
          <Field label="数量" htmlFor="pk-qty">
            <input id="pk-qty" className="input" type="number" min={1} max={99} value={d.qty} onChange={(e) => setD({ ...d, qty: Number(e.target.value) })} />
          </Field>
        </div>
        <Field label="担当" htmlFor="pk-who">
          <select id="pk-who" className="select" value={d.assignee ?? ''} onChange={(e) => setD({ ...d, assignee: e.target.value || null })}>
            <option value="">共用</option>
            {trip.travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        {!readOnly && <button type="button" className="btn" onClick={save}>保存</button>}
        {!readOnly && (
          <button type="button" className="btn danger" onClick={async () => { await removeRecord('packing', item.id); onClose(); toast.show(`「${item.name}」を削除しました`, { action: { label: '元に戻す', run: () => void restoreRecord('packing', item.id) } }); }}>
            <Icon name="trash" /> 削除
          </button>
        )}
      </fieldset>
    </Sheet>
  );
}

function TaskList() {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const tasks = (useTripRows('tasks', trip.id) ?? []).sort((a, b) => Number(a.done) - Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999') || a.createdAt - b.createdAt);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const today = todayIn(trip.timezone);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = clean(title);
    if (!t) return;
    try {
      await createRecord('tasks', { tripId: trip.id, title: t, due: isValidDate(due) ? due : '', done: false });
      setTitle('');
      setDue('');
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };
  const presets = ['パスポートの有効期限を確認', 'ESTA・ビザを申請', '海外旅行保険に加入', '両替・現地通貨を用意', 'SIM / eSIMを手配', 'オンラインチェックイン', '郵便・新聞を止める'];
  return (
    <>
      {!readOnly && (
        <form className="card form" onSubmit={add}>
          <input className="input" placeholder="やることを追加（例: ESTAを申請）" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-label="やること" />
          <div className="hstack">
            <div style={{ flex: 1, minWidth: 0 }}>
              <DateField id="task-due" title="期限" placeholder="期限なし" value={due} allowClear max={isValidDate(trip.endDate) ? trip.endDate : undefined} defaultValue={isValidDate(trip.startDate) ? addDays(trip.startDate, -7) : undefined} range={isValidDate(trip.startDate) ? { start: trip.startDate, end: trip.endDate } : undefined} onChange={setDue} />
            </div>
            <button className="btn small" type="submit" disabled={!title.trim()} style={{ minHeight: 46 }}>追加</button>
          </div>
        </form>
      )}
      {!readOnly && tasks.length < 3 && (
        <div className="chips" style={{ marginTop: 10 }}>
          {presets.filter((p) => !tasks.some((t) => t.title === p)).map((p) => (
            <button key={p} className="chip" onClick={() => void createRecord('tasks', { tripId: trip.id, title: p, due: isValidDate(trip.startDate) ? addDays(trip.startDate, -7) : '', done: false })}>
              <Icon name="plus" /> {p}
            </button>
          ))}
        </div>
      )}
      <div className="list" style={{ marginTop: 12 }}>
        {tasks.length === 0 && <div className="row muted"><Icon name="checkcircle" size={18} />やることはありません</div>}
        {tasks.map((t: Task) => {
          const overdue = !t.done && t.due && t.due < today;
          return (
            <div key={t.id} className="row tight">
              <button aria-label={`${t.title}を${t.done ? '未完了' : '完了'}にする`} disabled={readOnly} onClick={() => void updateRecord('tasks', t.id, { done: !t.done })} style={{ minWidth: 38, minHeight: 34, display: 'grid', placeItems: 'center', marginLeft: -8 }}>
                <Check on={t.done} />
              </button>
              <div className="grow">
                <div className="label" style={t.done ? { textDecoration: 'line-through', textDecorationColor: 'var(--text3)', color: 'var(--text3)' } : undefined}>{t.title}</div>
                {t.due && <div className="sub" style={overdue ? { color: 'var(--danger)' } : undefined}>{fmtDateShort(t.due)}まで{overdue ? '（期限切れ）' : isValidDate(t.due) ? `（あと${diffDays(today, t.due)}日）` : ''}</div>}
                {t.src && <div className="sub">資料から登録{t.src.unverified.length ? ' · 要確認' : ''}</div>}
              </div>
              {!readOnly && (
                <button className="icon-btn" style={{ color: 'var(--text3)' }} aria-label={`${t.title}を削除`} onClick={async () => { await removeRecord('tasks', t.id); toast.show('削除しました', { action: { label: '元に戻す', run: () => void restoreRecord('tasks', t.id) } }); }}>
                  <Icon name="trash" size={18} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function SouvenirList() {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const all = useTripRows('packing', trip.id) ?? [];
  const list = all.filter((i) => i.list === 'souvenir').sort((a, b) => Number(a.checked) - Number(b.checked) || a.order - b.order);
  const [name, setName] = useState('');
  const [forWhom, setForWhom] = useState('');
  const [price, setPrice] = useState('');
  const total = list.reduce((s, i) => s + (i.price ?? 0), 0);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = clean(name);
    if (!n) return;
    const p = Number(price.replace(/[,\s]/g, ''));
    try {
      await createRecord('packing', { tripId: trip.id, name: n, category: 'other', checked: false, assignee: null, qty: 1, order: Date.now(), list: 'souvenir', forWhom: clean(forWhom, 60), price: price.trim() && Number.isFinite(p) && p >= 0 ? p : null });
      setName('');
      setForWhom('');
      setPrice('');
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };
  return (
    <>
      {!readOnly && (
        <form className="card form" onSubmit={add}>
          <input className="input" placeholder="お土産を追加（例: パイナップルケーキ）" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-label="お土産" />
          <div className="hstack">
            <input className="input" style={{ flex: 1, minWidth: 0 }} placeholder="渡す相手" value={forWhom} maxLength={60} onChange={(e) => setForWhom(e.target.value)} aria-label="渡す相手" />
            <input className="input" style={{ width: 110 }} inputMode="decimal" placeholder={`予算 ${trip.localCurrency}`} value={price} onChange={(e) => setPrice(e.target.value)} aria-label="予算" />
            <button className="btn small" type="submit" disabled={!name.trim()} style={{ minHeight: 38 }}>追加</button>
          </div>
        </form>
      )}
      {list.length > 0 && <p className="caption" style={{ margin: '10px 0 0' }}>購入済み {list.filter((i) => i.checked).length}/{list.length}{total > 0 ? ` · 予算合計 ${fmtMoney(total, trip.localCurrency)}` : ''}</p>}
      <div className="list" style={{ marginTop: 8 }}>
        {list.length === 0 && <div className="row muted"><Icon name="gift" size={18} />お土産リストは空です</div>}
        {list.map((i) => (
          <div key={i.id} className="row tight">
            <button aria-label={`${i.name}を${i.checked ? '未購入' : '購入済み'}にする`} aria-pressed={i.checked} disabled={readOnly} onClick={() => void updateRecord('packing', i.id, { checked: !i.checked })} style={{ minWidth: 38, minHeight: 34, display: 'grid', placeItems: 'center', marginLeft: -8 }}>
              <Check on={i.checked} />
            </button>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="label ellipsis" style={i.checked ? { textDecoration: 'line-through', textDecorationColor: 'var(--text3)', color: 'var(--text3)' } : undefined}>{i.name}</div>
              {(i.forWhom || i.price !== null && i.price !== undefined) && <div className="sub">{[i.forWhom ? `${i.forWhom}へ` : '', i.price != null ? fmtMoney(i.price, trip.localCurrency) : ''].filter(Boolean).join(' · ')}</div>}
            </div>
            {!readOnly && (
              <button className="icon-btn" style={{ color: 'var(--text3)' }} aria-label={`${i.name}を削除`} onClick={async () => { await removeRecord('packing', i.id); toast.show('削除しました', { action: { label: '元に戻す', run: () => void restoreRecord('packing', i.id) } }); }}>
                <Icon name="trash" size={18} />
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

export default function Packing() {
  const { trip, readOnly } = useTripCtx();
  const { query } = useRoute();
  const toast = useToast();
  const allPack = useTripRows('packing', trip.id) ?? [];
  const items = allPack.filter((i) => i.list !== 'souvenir');
  const souvenirs = allPack.filter((i) => i.list === 'souvenir');
  const tasksAll = useTripRows('tasks', trip.id) ?? [];
  const tasksLeft = tasksAll.filter((t) => !t.done).length;
  const qt = query.get('tab');
  const [tab, setTab] = useState<'items' | 'tasks' | 'souvenir'>(qt === 'tasks' || qt === 'souvenir' ? qt : 'items');
  const [who, setWho] = useState<string>('all');
  const [hideDone, setHideDone] = useState(false);
  // 全部チェック済みのカテゴリは1行に畳む（タップで開く）
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const [name, setName] = useState('');
  const [cat, setCat] = useState<PackingCategory>('other');
  const [suggest, setSuggest] = useState(false);
  const [edit, setEdit] = useState<PackingItem | null>(null);
  const phase = tripPhase(trip);

  const shown = items.filter((i) => (who === 'all' ? true : who === 'shared' ? i.assignee === null : i.assignee === who)).filter((i) => !hideDone || !i.checked);
  const groups = useMemo(() => PACKING_CATEGORIES.map((c) => ({ c, list: shown.filter((i) => i.category === c).sort((a, b) => a.order - b.order) })).filter((g) => g.list.length), [shown]);
  const done = items.filter((i) => i.checked).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = clean(name);
    if (!n) return;
    try {
      await createRecord('packing', { tripId: trip.id, name: n, category: cat, checked: false, assignee: who !== 'all' && who !== 'shared' ? who : null, qty: 1, order: Date.now() });
      setName('');
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };

  return (
    <div className="screen framed packing">
      <TripHeader title="持ち物・準備" right={<SyncBadge />} />
      <section className="frame-top" aria-label="準備の状況">
        <div className="ft-row">
          <b className="ft-k">準備完了 {pct}%</b>
          <div className="bar ok" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
        </div>
        <div className="ft-row">
          <span className="grow ellipsis">
            {phase.phase === 'upcoming' ? `出発まであと${phase.daysUntil}日 · ` : ''}持ち物 残り{items.length - done}件 · やること 残り{tasksLeft}件
          </span>
        </div>
        <div className="ft-row">
          <span className="grow ellipsis">お土産 {souvenirs.length}件{souvenirs.length ? `（用意済み ${souvenirs.filter((i) => i.checked).length}）` : ''}</span>
        </div>
      </section>
      <div className="frame-ctl">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'items', label: `持ち物 ${items.length ? `${done}/${items.length}` : ''}` }, { value: 'tasks', label: 'やること' }, { value: 'souvenir', label: 'お土産' }]} label="表示" />
      </div>
      <div className="frame-main">
      {tab === 'tasks' ? (
        <TaskList />
      ) : tab === 'souvenir' ? (
        <SouvenirList />
      ) : (
        <>
          {trip.travelers.length > 1 && (
            <div className="chips" style={{ marginTop: 12 }}>
              <button className={`chip${who === 'all' ? ' on' : ''}`} onClick={() => setWho('all')}>全員</button>
              <button className={`chip${who === 'shared' ? ' on' : ''}`} onClick={() => setWho('shared')}>共用</button>
              {trip.travelers.map((t) => (
                <button key={t.id} className={`chip${who === t.id ? ' on' : ''}`} onClick={() => setWho(t.id)}>
                  {t.name} <small>{items.filter((i) => i.assignee === t.id && !i.checked).length || ''}</small>
                </button>
              ))}
            </div>
          )}
          {!readOnly && (
            <form className="hstack add-bar" onSubmit={add}>
              <label className="emoji-select" title={PACKING_LABEL[cat].label}>
                <Icon name={PACKING_LABEL[cat].icon} />
                <select value={cat} onChange={(e) => setCat(e.target.value as PackingCategory)} aria-label={`カテゴリ: ${PACKING_LABEL[cat].label}`}>
                  {PACKING_CATEGORIES.map((c) => <option key={c} value={c}>{PACKING_LABEL[c].label}</option>)}
                </select>
              </label>
              <input className="input" placeholder="持ち物を追加" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-label="持ち物の名前" />
              <button className="btn small" type="submit" disabled={!name.trim()} style={{ minHeight: 46 }}>追加</button>
            </form>
          )}
          {items.length === 0 ? (
            <div className="card" style={{ marginTop: 12 }}>
              <Empty icon="suitcase" title="持ち物リストを作りましょう" text="旅行先・日数・天気に合わせたおすすめリストを自動で作成できます。">
                {!readOnly && <button className="btn" onClick={() => setSuggest(true)}><Icon name="sparkle" /> おすすめリストを作成</button>}
              </Empty>
            </div>
          ) : (
            <>
              <div className="hstack" style={{ justifyContent: 'space-between', marginTop: 8 }}>
                <button className="text-btn" onClick={() => setHideDone(!hideDone)}>{hideDone ? '完了済みも表示' : '完了済みを隠す'}</button>
                {!readOnly && <button className="text-btn" onClick={() => setSuggest(true)}><Icon name="sparkle" /> おすすめを追加</button>}
              </div>
              {groups.map(({ c, list }) => {
                const allDone = list.every((i) => i.checked);
                const folded = allDone && !opened.has(c);
                return (
                <div key={c}>
                  {allDone ? (
                    <button
                      className="list-header fold"
                      aria-expanded={!folded}
                      onClick={() => setOpened((prev) => {
                        const next = new Set(prev);
                        if (next.has(c)) next.delete(c);
                        else next.add(c);
                        return next;
                      })}
                    >
                      <Icon name={PACKING_LABEL[c].icon} />{PACKING_LABEL[c].label}
                      <span className="badge ok" style={{ marginLeft: 8 }}>完了</span>
                      <span className="faint tnum" style={{ marginLeft: 'auto', fontWeight: 500 }}>{list.length}/{list.length}</span>
                      <span className={`chev${folded ? '' : ' open'}`} aria-hidden="true"><Icon name="chev" size={14} /></span>
                    </button>
                  ) : (
                    <div className="list-header"><Icon name={PACKING_LABEL[c].icon} />{PACKING_LABEL[c].label}<span className="faint tnum" style={{ marginLeft: 'auto', fontWeight: 500 }}>{list.filter((i) => i.checked).length}/{list.length}</span></div>
                  )}
                  {!folded && <div className="list">
                    {list.map((i) => (
                      <div key={i.id} className="row tight">
                        <button aria-label={`${i.name}を${i.checked ? '未チェック' : 'チェック'}にする`} aria-pressed={i.checked} disabled={readOnly} onClick={() => void updateRecord('packing', i.id, { checked: !i.checked })} style={{ minWidth: 38, minHeight: 34, display: 'grid', placeItems: 'center', marginLeft: -8 }}>
                          <Check on={i.checked} />
                        </button>
                        <button className="grow" style={{ textAlign: 'left', minHeight: 34 }} onClick={() => setEdit(i)}>
                          <div className="label" style={i.checked ? { textDecoration: 'line-through', textDecorationColor: 'var(--text3)', color: 'var(--text3)' } : undefined}>
                            {i.name}{i.qty > 1 && <span className="muted"> ×{i.qty}</span>}
                          </div>
                          {i.assignee && <div className="sub">{trip.travelers.find((t) => t.id === i.assignee)?.name ?? ''}</div>}
                        </button>
                      </div>
                    ))}
                  </div>}
                </div>
                );
              })}
            </>
          )}
        </>
      )}
      </div>
      {suggest && <SuggestSheet onClose={() => setSuggest(false)} />}
      {edit && <ItemSheet item={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
