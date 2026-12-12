import { useEffect, useMemo, useState } from 'react';
import { categoryTotal, settle, summarize } from '../lib/budget';
import { fmtRate, getRates, rateToHome, type RateTable } from '../lib/currency';
import { fmtDate, fmtDateShort, fmtDateTime, isValidDate, todayIn } from '../lib/dates';
import { blankExpense } from '../lib/defaults';
import { currencyInfo, EXPENSE_LABEL, fmtMoney } from '../lib/labels';
import { createRecord, removeRecord, restoreRecord, updateRecord } from '../lib/repo';
import { EXPENSE_CATEGORIES, type Expense, type ExpenseCategory } from '../lib/types';
import { clean, parseAmount, validateMoney, type Errors } from '../lib/validate';
import { AttachmentField } from '../ui/attachments';
import { AmountInput, CurrencySelect, Empty, Field, Segmented, ToggleRow } from '../ui/form';
import { useOnline, useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { navigate } from '../ui/router';
import { Sheet } from '../ui/Sheet';
import { DateField, tripDayChips } from '../ui/pickers';
import { errorText, useToast } from '../ui/toast';
import { SyncBadge, useTripCtx } from './TripShell';
import { Glyph, NavBar } from '../ui/kit';

function ExpenseForm({ expense, onClose }: { expense?: Expense; onClose: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const online = useOnline();
  const today = todayIn(trip.timezone);
  const defDate = isValidDate(trip.startDate) && today >= trip.startDate && today <= trip.endDate ? today : trip.startDate || today;
  const [d, setD] = useState(() => (expense ? { ...expense } : { ...blankExpense(trip.id, defDate, trip.localCurrency, trip.homeCurrency), paidBy: trip.travelers[0]?.id ?? null }));
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '');
  const [rateText, setRateText] = useState(expense && expense.rate > 0 && expense.currency !== trip.homeCurrency ? String(expense.rate) : '');
  const [rateInfo, setRateInfo] = useState<{ table: RateTable; stale: boolean } | null>(null);
  const [rateErr, setRateErr] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };
  const isHome = d.currency === trip.homeCurrency;

  const loadRate = async (force: boolean) => {
    setRateErr('');
    const r = await getRates(trip.homeCurrency, force);
    if (!r) {
      setRateErr('為替レートを取得できませんでした。レートを手動で入力してください');
      return;
    }
    setRateInfo(r);
    const rate = rateToHome(r.table, d.currency);
    if (!rate) return setRateErr(`${d.currency} のレートがありません。手動で入力してください`);
    // 既存の支出は保存時のレートを維持（再取得ボタンで更新）
    if (force || !expense || expense.currency !== d.currency || expense.rateSource === 'manual' && !rateText) {
      setRateText(String(Math.round(rate * 10000) / 10000));
      setD((x) => ({ ...x, rateSource: 'api', rateFetchedAt: r.table.fetchedAt }));
    }
  };

  useEffect(() => {
    if (!isHome) void loadRate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.currency]);

  const amt = parseAmount(amount);
  const rate = isHome ? 1 : parseAmount(rateText);
  const home = amt !== null && !Number.isNaN(amt) && rate !== null && !Number.isNaN(rate) ? amt * rate : null;

  const save = async () => {
    const e: Errors = { ...validateMoney(amt, 'amount', true) };
    if (amt === 0) e.amount = '金額を入力してください';
    if (!d.title.trim()) e.title = '内容を入力してください';
    if (!isHome && (rate === null || Number.isNaN(rate) || rate <= 0)) e.rate = '為替レートを入力してください';
    if (!isValidDate(d.date)) e.date = '日付を入力してください';
    setErrors(e);
    if (Object.keys(e).length) return;
    const fields = {
      ...d,
      title: clean(d.title),
      memo: clean(d.memo, 4000),
      amount: amt!,
      rate: rate!,
      rateSource: isHome ? ('same' as const) : d.rateSource === 'same' ? ('manual' as const) : d.rateSource,
      rateFetchedAt: isHome ? null : d.rateSource === 'api' ? d.rateFetchedAt : (expense && expense.rate === rate && expense.rateFetchedAt) || Date.now(),
      amountHome: Math.round(amt! * rate! * 100) / 100,
    };
    try {
      if (expense) await updateRecord('expenses', expense.id, fields);
      else await createRecord('expenses', fields);
      toast.show('保存しました');
      onClose();
    } catch (err) {
      toast.show(errorText(err), { kind: 'error' });
    }
  };

  const everyone = d.splitWith.length === 0;
  return (
    <Sheet title={expense ? '支出' : '支出を追加'} onClose={onClose} full dirty={dirty} action={!readOnly && <button className="text-btn bold" onClick={save}>保存</button>}>
      <fieldset disabled={readOnly} className="form" style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="row2" style={{ gridTemplateColumns: '1.4fr 1fr' }}>
          <Field label="金額" error={errors.amount} htmlFor="ef-amt">
            <AmountInput id="ef-amt" value={amount} invalid={!!errors.amount} onChange={(v) => { setAmount(v); setDirty(true); }} />
          </Field>
          <Field label="通貨" htmlFor="ef-cur">
            <CurrencySelect id="ef-cur" value={d.currency} onChange={(v) => set('currency', v)} />
          </Field>
        </div>
        {!isHome && (
          <Field
            label={`為替レート（1 ${d.currency} = ? ${trip.homeCurrency}）`}
            error={errors.rate || rateErr}
            hint={
              rateInfo
                ? `${rateInfo.table.source} · レート更新 ${fmtDateTime(rateInfo.table.updatedAt)} · 取得 ${fmtDateTime(rateInfo.table.fetchedAt)}${rateInfo.stale ? '（オフラインのため前回の値）' : ''}`
                : expense?.rateFetchedAt
                  ? `保存時のレート（${expense.rateSource === 'api' ? '自動取得' : '手動入力'} ${fmtDateTime(expense.rateFetchedAt)}）`
                  : undefined
            }
            htmlFor="ef-rate"
          >
            <div className="hstack">
              <input id="ef-rate" className="input" inputMode="decimal" value={rateText} onChange={(e) => { setRateText(e.target.value); setD((x) => ({ ...x, rateSource: 'manual' })); setDirty(true); }} />
              <button type="button" className="btn small secondary" disabled={!online} onClick={() => loadRate(true)}>
                <Icon name="sync" /> 取得
              </button>
            </div>
          </Field>
        )}
        {home !== null && !isHome && (
          <div className="banner info">
            <Icon name="sync" />
            <div className="grow">
              {fmtMoney(amt!, d.currency)} ≒ <b style={{ display: 'inline' }}>{fmtMoney(home, trip.homeCurrency)}</b>
            </div>
          </div>
        )}
        <Field label="内容" error={errors.title} htmlFor="ef-title">
          <input id="ef-title" className={`input${errors.title ? ' invalid' : ''}`} value={d.title} maxLength={120} placeholder="例: ランチ" onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label="カテゴリ">
          <div className="type-grid" role="radiogroup" aria-label="カテゴリ">
            {EXPENSE_CATEGORIES.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={d.category === c} className={d.category === c ? 'on' : ''} onClick={() => set('category', c)}>
                <Icon name={EXPENSE_LABEL[c].icon} />
                {EXPENSE_LABEL[c].label.replace('・アクティビティ', '').replace('ショッピング', '買い物')}
              </button>
            ))}
          </div>
        </Field>
        <div className="row2">
          <Field label="日付" error={errors.date} htmlFor="ef-date">
            <DateField id="ef-date" title="支出の日付" value={d.date} invalid={!!errors.date} defaultValue={defDate} range={isValidDate(trip.startDate) ? { start: trip.startDate, end: trip.endDate } : undefined} chips={tripDayChips(trip.startDate, trip.endDate)} onChange={(v) => set('date', v)} />
          </Field>
          <Field label="状態">
            <Segmented value={d.status} onChange={(v) => set('status', v)} options={[{ value: 'confirmed', label: '確定' }, { value: 'planned', label: '予定' }]} label="状態" />
          </Field>
        </div>
        <div className="list">
          <ToggleRow label="支払済み" sub={d.paid ? '精算の対象になります' : '未払いとして管理します'} checked={d.paid} onChange={(v) => set('paid', v)} />
        </div>
        {trip.travelers.length > 0 && (
          <>
            <Field label="支払った人" htmlFor="ef-payer">
              <select id="ef-payer" className="select" value={d.paidBy ?? ''} onChange={(e) => set('paidBy', e.target.value || null)}>
                <option value="">（未設定）</option>
                {trip.travelers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            {trip.travelers.length > 1 && (
              <Field label="割り勘する人" hint={everyone ? '全員で均等に割ります' : `${d.splitWith.length}人で均等に割ります`}>
                <div className="hstack wrap">
                  <button type="button" className={`chip${everyone ? ' on' : ''}`} onClick={() => set('splitWith', [])}>
                    全員
                  </button>
                  {trip.travelers.map((t) => {
                    const on = !everyone && d.splitWith.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={`chip${on ? ' on' : ''}`}
                        aria-pressed={on}
                        onClick={() => {
                          const cur = everyone ? [] : d.splitWith;
                          const next = on ? cur.filter((x) => x !== t.id) : [...cur, t.id];
                          set('splitWith', next.length === trip.travelers.length ? [] : next);
                        }}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              </Field>
            )}
          </>
        )}
        <Field label="レシート">
          <AttachmentField tripId={trip.id} ids={d.receiptIds} readOnly={readOnly} onChange={(ids) => set('receiptIds', ids)} />
        </Field>
        <Field label="メモ" htmlFor="ef-memo">
          <textarea id="ef-memo" className="textarea" value={d.memo} maxLength={4000} onChange={(e) => set('memo', e.target.value)} />
        </Field>
        {expense?.source && <p className="caption">この支出は{expense.source.kind === 'plan' ? '予定' : expense.source.kind === 'flight' ? 'フライト' : 'ホテル'}の料金と連動しています。</p>}
        {!readOnly && <button type="button" className="btn" onClick={save}>保存</button>}
        {expense && !readOnly && (
          <button
            type="button"
            className="btn danger"
            onClick={async () => {
              await removeRecord('expenses', expense.id);
              onClose();
              toast.show('支出を削除しました', { action: { label: '元に戻す', run: () => void restoreRecord('expenses', expense.id) } });
            }}
          >
            <Icon name="trash" /> 削除
          </button>
        )}
        {expense && <p className="caption" style={{ textAlign: 'center' }}>最終更新: {expense.updatedBy} · {fmtDateTime(expense.updatedAt)}</p>}
      </fieldset>
    </Sheet>
  );
}

function CategoryBudgetSheet({ cat, onClose }: { cat: ExpenseCategory; onClose: () => void }) {
  const { trip } = useTripCtx();
  const toast = useToast();
  const [v, setV] = useState(trip.categoryBudgets[cat] ? String(trip.categoryBudgets[cat]) : '');
  const save = async () => {
    const n = parseAmount(v);
    if (n !== null && (Number.isNaN(n) || n < 0)) return toast.show('0以上の数値で入力してください', { kind: 'error' });
    const next = { ...trip.categoryBudgets };
    if (n === null || n === 0) delete next[cat];
    else next[cat] = n;
    await updateRecord('trips', trip.id, { categoryBudgets: next });
    onClose();
  };
  return (
    <Sheet title={`${EXPENSE_LABEL[cat].label}の予算`} onClose={onClose} action={<button className="text-btn bold" onClick={save}>保存</button>}>
      <div className="form">
        <Field label={`予算（${trip.homeCurrency}）`} hint="空欄にするとカテゴリ予算を設定しません">
          <AmountInput value={v} onChange={setV} />
        </Field>
        <button className="btn" onClick={save}>保存</button>
      </div>
    </Sheet>
  );
}

export default function Budget() {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const expenses = useTripRows('expenses', trip.id) ?? [];
  const [tab, setTab] = useState<'list' | 'category' | 'settle'>('list');
  const [filter, setFilter] = useState<'all' | 'confirmed' | 'planned' | 'unpaid'>('all');
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [catEdit, setCatEdit] = useState<ExpenseCategory | null>(null);
  const s = summarize(expenses, trip.budget);
  const H = trip.homeCurrency;
  const noRate = expenses.filter((e) => e.currency !== H && !(e.rate > 0));

  const filtered = expenses.filter((e) => (filter === 'all' ? true : filter === 'unpaid' ? !e.paid : e.status === filter));
  const byDate = useMemo(() => {
    const m = new Map<string, Expense[]>();
    for (const e of [...filtered].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return [...m.entries()];
  }, [filtered]);
  const st = settle(expenses, trip.travelers);
  const name = (id: string | null) => trip.travelers.find((t) => t.id === id)?.name ?? '未設定';
  const used = s.confirmed + s.planned;

  return (
    <div className="screen">
      <NavBar title="お金" sub={trip.name} backLabel="概要" onBack={() => navigate(`/t/${trip.id}`)} right={<SyncBadge />} />

      <div className="card money-card">
        <div className="hstack" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <div style={{ minWidth: 0 }}>
            <div className="caption">{trip.budget > 0 ? '残り予算' : '合計（確定＋予定）'}</div>
            <div className="money-big" style={{ color: trip.budget > 0 && s.remaining < 0 ? 'var(--danger)' : undefined }}>{fmtMoney(trip.budget > 0 ? s.remaining : used, H)}</div>
          </div>
          {trip.budget > 0 && (
            <div className="caption" style={{ textAlign: 'right', flex: 'none' }}>
              予算 {fmtMoney(trip.budget, H)}
              <br />
              <b style={{ color: used > trip.budget ? 'var(--danger)' : 'var(--text)' }}>{Math.round((used / trip.budget) * 100)}%</b> 使用
            </div>
          )}
        </div>
        {used > 0 && (
          <div className="stackbar" style={{ marginTop: 12 }} aria-label="カテゴリ別の内訳">
            {EXPENSE_CATEGORIES.map((c) => {
              const v = categoryTotal(s, c);
              return v > 0 ? <span key={c} title={EXPENSE_LABEL[c].label} style={{ width: `${(v / Math.max(used, trip.budget || 0)) * 100}%`, background: EXPENSE_LABEL[c].color }} /> : null;
            })}
          </div>
        )}
        <div className="money-facts">
          <div><span>確定</span><b>{fmtMoney(s.confirmed, H)}</b></div>
          <div><span>予定</span><b>{fmtMoney(s.planned, H)}</b></div>
          <div><span>未払い</span><b style={{ color: s.unpaid > 0 ? 'var(--warn)' : undefined }}>{fmtMoney(s.unpaid, H)}</b></div>
        </div>
      </div>
      {noRate.length > 0 && (
        <div className="banner warn" style={{ marginTop: 12 }}>
          <Icon name="alert" />
          <div className="grow">為替レート未設定の支出が{noRate.length}件あります（円換算に含まれていません）。タップしてレートを入力してください。</div>
        </div>
      )}

      <div style={{ margin: '16px 0 10px' }}>
        <Segmented value={tab} onChange={setTab} options={[{ value: 'list', label: '支出' }, { value: 'category', label: 'カテゴリ' }, { value: 'settle', label: '精算' }]} label="表示" />
      </div>

      {tab === 'list' && (
        <>
          <div className="chips">
            {([['all', 'すべて'], ['confirmed', '確定'], ['planned', '予定'], ['unpaid', '未払い']] as const).map(([k, l]) => (
              <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>
                {l}
              </button>
            ))}
          </div>
          {byDate.length === 0 ? (
            <div className="card">
              <Empty icon="receipt" title="支出はまだありません" text="現地通貨で入力すると自動で円換算されます。">
                {!readOnly && <button className="btn" onClick={() => setEditing('new')}><Icon name="plus" /> 支出を追加</button>}
              </Empty>
            </div>
          ) : (
            byDate.map(([date, list]) => (
              <div key={date}>
                <div className="list-header" style={{ justifyContent: 'space-between' }}>
                  <span>{fmtDate(date)}</span>
                  <span className="tnum" style={{ fontWeight: 500 }}>{fmtMoney(list.reduce((a, e) => a + e.amountHome, 0), H)}</span>
                </div>
                <div className="list">
                  {list.map((e) => (
                    <button key={e.id} className="row indent" onClick={() => setEditing(e)}>
                      <Glyph icon={EXPENSE_LABEL[e.category].icon} color={EXPENSE_LABEL[e.category].color} />
                      <div className="grow">
                        <div className="label ellipsis">{e.title}</div>
                        <div className="sub hstack" style={{ gap: 4 }}>
                          <span className="ellipsis">{e.paidBy ? `${name(e.paidBy)}が支払い` : EXPENSE_LABEL[e.category].label}</span>
                          {e.status === 'planned' && <span className="badge">予定</span>}
                          {!e.paid && <span className="badge warn">未払い</span>}
                          {e.receiptIds.length > 0 && <Icon name="receipt" size={13} />}
                        </div>
                      </div>
                      <div className="value">
                        <div className="tnum" style={{ color: 'var(--text)', fontWeight: 600 }}>{fmtMoney(e.amount, e.currency)}</div>
                        {e.currency !== H && <div className="caption">{e.rate > 0 ? `≒${fmtMoney(e.amountHome, H)}` : 'レート未設定'}</div>}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </>
      )}

      {tab === 'category' && (
        <div className="list">
          {EXPENSE_CATEGORIES.map((c) => {
            const v = categoryTotal(s, c);
            const b = trip.categoryBudgets[c] ?? 0;
            const pct = b > 0 ? Math.min(100, (v / b) * 100) : 0;
            return (
              <button key={c} className="row indent" disabled={readOnly} onClick={() => setCatEdit(c)} style={{ flexWrap: 'wrap' }}>
                <Glyph icon={EXPENSE_LABEL[c].icon} color={EXPENSE_LABEL[c].color} />
                <div className="grow">
                  <div className="hstack" style={{ justifyContent: 'space-between' }}>
                    <span className="label">{EXPENSE_LABEL[c].label}</span>
                    <b className="tnum" style={{ fontWeight: 600 }}>{fmtMoney(v, H)}</b>
                  </div>
                  {b > 0 ? (
                    <>
                      <div className={`progress${v > b ? ' over' : ''}`} style={{ marginTop: 6 }}><span style={{ width: `${pct}%`, background: v > b ? undefined : EXPENSE_LABEL[c].color }} /></div>
                      <div className="sub">予算 {fmtMoney(b, H)} · 残り {fmtMoney(b - v, H)}</div>
                    </>
                  ) : (
                    <div className="sub">タップしてカテゴリ予算を設定</div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {tab === 'settle' && (
        <>
          {trip.travelers.length < 2 ? (
            <div className="card">
              <p className="caption" style={{ margin: 0 }}>割り勘・精算には、旅行の基本情報で同行者を2人以上登録してください。</p>
            </div>
          ) : (
            <>
              <div className="list-header">支払い状況（支払済みの支出）</div>
              <div className="list">
                {st.balances.map((b) => (
                  <div key={b.travelerId} className="row">
                    <span className="avatar" style={{ background: trip.travelers.find((t) => t.id === b.travelerId)?.color }}>{name(b.travelerId).slice(0, 1)}</span>
                    <div className="grow">
                      <div className="label">{name(b.travelerId)}</div>
                      <div className="sub">支払 {fmtMoney(b.paid, H)} · 負担 {fmtMoney(b.owed, H)}</div>
                    </div>
                    <b style={{ color: b.net > 0 ? 'var(--ok)' : b.net < 0 ? 'var(--danger)' : undefined }}>{b.net > 0 ? '+' : ''}{fmtMoney(b.net, H)}</b>
                  </div>
                ))}
              </div>
              <div className="list-header">精算方法</div>
              <div className="list">
                {st.transfers.length === 0 ? (
                  <div className="row"><Icon name="checkcircle" size={18} /><span className="muted">精算は不要です</span></div>
                ) : (
                  st.transfers.map((t, i) => (
                    <div key={i} className="row">
                      <span className="avatar sm" style={{ background: trip.travelers.find((x) => x.id === t.from)?.color }}>{name(t.from).slice(0, 1)}</span>
                      <div className="grow label hstack" style={{ gap: 6 }}>{name(t.from)} <Icon name="arrow" size={14} /> {name(t.to)}</div>
                      <b className="tnum">{fmtMoney(t.amount, H)}</b>
                    </div>
                  ))
                )}
              </div>
              {st.excluded > 0 && <p className="list-footer">支払った人が未設定の支出 {st.excluded} 件は精算に含まれていません。</p>}
              {st.transfers.length > 0 && (
                <button
                  className="btn secondary"
                  style={{ marginTop: 14 }}
                  onClick={async () => {
                    const text = [`【${trip.name} 精算】`, ...st.transfers.map((t) => `${name(t.from)} → ${name(t.to)}: ${fmtMoney(t.amount, H)}`)].join('\n');
                    try {
                      if (navigator.share && /iPhone|iPad|Android/.test(navigator.userAgent)) await navigator.share({ text });
                      else {
                        await navigator.clipboard.writeText(text);
                        toast.show('精算内容をコピーしました');
                      }
                    } catch {
                      /* キャンセル */
                    }
                  }}
                >
                  <Icon name="share" /> 精算内容を共有
                </button>
              )}
            </>
          )}
        </>
      )}
      {trip.localCurrency !== H && <RateFooter />}

      {!readOnly && (
        <button className="fab" aria-label="支出を追加" onClick={() => setEditing('new')}>
          <Icon name="plus" stroke={2.25} />
        </button>
      )}
      {editing && <ExpenseForm expense={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {catEdit && <CategoryBudgetSheet cat={catEdit} onClose={() => setCatEdit(null)} />}
    </div>
  );
}

function RateFooter() {
  const { trip } = useTripCtx();
  const [r, setR] = useState<{ table: RateTable; stale: boolean } | null | undefined>(undefined);
  useEffect(() => {
    void getRates(trip.homeCurrency).then(setR);
  }, [trip.homeCurrency]);
  if (r === undefined) return null;
  const rate = r ? rateToHome(r.table, trip.localCurrency) : null;
  return (
    <p className="list-footer" style={{ marginTop: 16 }}>
      {rate ? `1 ${trip.localCurrency} = ${fmtRate(rate)} ${trip.homeCurrency}（${r!.table.source}・${fmtDateShort(new Date(r!.table.updatedAt).toISOString().slice(0, 10))}更新${r!.stale ? '・オフライン' : ''}）` : '為替レートを取得できません（オフライン）。支出ごとに手動で入力できます。'}
      {' '}{currencyInfo(trip.localCurrency).name}
    </p>
  );
}
