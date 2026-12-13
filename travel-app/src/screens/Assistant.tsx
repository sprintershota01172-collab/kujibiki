import { useEffect, useRef, useState } from 'react';
import { aiReady, askAssistant, getAiSettings, sanitizeProposals, sanitizeTodos, sanitizeUpdates, type AiSettings, type ChatTurn, type Proposal, type TodoProposal, type TripContext, type UpdateProposal } from '../lib/ai';
import { answer, detectIntent, QUICK, type AnswerData, type Intent } from '../lib/answers';
import { summarize } from '../lib/budget';
import { fmtDateShort, todayIn } from '../lib/dates';
import { db, getKV, setKV } from '../lib/db';
import { blankPlan } from '../lib/defaults';
import { fmtMoney, PLAN_LABEL } from '../lib/labels';
import { MODE_LABEL } from '../lib/geo';
import { createRecord, listByTrip, updateRecord } from '../lib/repo';
import { orderForInsert, sortPlans } from '../lib/schedule';
import { getWeather, weatherLabel } from '../lib/weather';
import { useOnline } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { navigate } from '../ui/router';
import { errorText, useToast } from '../ui/toast';
import { TripHeader, useTripCtx } from './TripShell';
import { Glyph } from '../ui/kit';

interface Msg extends ChatTurn {
  id: string;
  proposals?: Proposal[];
  todos?: TodoProposal[];
  updates?: (UpdateProposal & { planId: string; title: string })[];
  added?: boolean;
  /** 端末内の即答（AIを使っていない） */
  local?: boolean;
}

async function loadData(tripId: string): Promise<AnswerData> {
  const trip = (await db.trips.get(tripId))!;
  const [plans, flights, hotels, expenses, tasks] = await Promise.all([listByTrip('plans', tripId), listByTrip('flights', tripId), listByTrip('hotels', tripId), listByTrip('expenses', tripId), listByTrip('tasks', tripId)]);
  return { trip, plans, flights, hotels, expenses, tasks };
}

const PRESETS = [
  { icon: 'calendar' as IconName, label: '日程を作って', text: '旅行期間全体のおすすめ日程を、移動時間を考慮して1日ごとに作ってください。' },
  { icon: 'landmark' as IconName, label: '観光スポット', text: '目的地のおすすめ観光スポットを、登録済みの予定と重ならないように提案してください。' },
  { icon: 'utensils' as IconName, label: 'ご当地グルメ', text: 'ご当地のおすすめの食事・レストランを、予定の空き時間に合わせて提案してください。' },
  { icon: 'sort' as IconName, label: '予定を改善', text: '登録済みの予定を見て、移動時間や順番に無理がないか確認し、改善案を出してください。' },
  { icon: 'umbrella' as IconName, label: '雨の日プラン', text: '天気予報を踏まえて、雨の日でも楽しめる代替プランを提案してください。' },
  { icon: 'wallet' as IconName, label: '予算の立て方', text: 'この旅行の予算配分（交通・宿泊・食事・観光・お土産など）の目安を教えてください。' },
];

async function buildContext(tripId: string, shareDetails: boolean): Promise<{ ctx: TripContext; refMap: Map<string, string> }> {
  const { trip, plans, hotels, flights, expenses, tasks } = await loadData(tripId);
  const s = summarize(expenses, trip.budget);
  let weather: TripContext['weather'] = [];
  if (trip.lat !== null && trip.lng !== null) {
    const w = await getWeather(trip.lat, trip.lng).catch(() => null);
    weather = (w?.data.days ?? [])
      .filter((d) => d.date >= trip.startDate && d.date <= trip.endDate)
      .map((d) => ({ date: d.date, summary: `${weatherLabel(d.code).label} ${Math.round(d.min)}〜${Math.round(d.max)}℃${d.rain !== null ? ` 降水${d.rain}%` : ''}` }));
  }
  const sorted = sortPlans(plans).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')).slice(0, 150);
  const refMap = new Map(sorted.map((p, i) => [`P${i + 1}`, p.id]));
  const ctx: TripContext = {
    name: trip.name,
    destination: trip.destination || '未設定',
    startDate: trip.startDate,
    endDate: trip.endDate,
    timezone: trip.timezone,
    travelers: Math.max(1, trip.travelers.length),
    budget: trip.budget ? fmtMoney(trip.budget, trip.homeCurrency) : '未設定',
    spent: fmtMoney(s.confirmed + s.planned, trip.homeCurrency),
    localCurrency: trip.localCurrency,
    moveMode: MODE_LABEL[trip.moveMode],
    plans: sorted.map((p, i) => ({ id: `P${i + 1}`, date: p.date, time: p.startTime ? `${p.startTime}${p.endTime ? '-' + p.endTime : ''}` : '', title: p.title, type: PLAN_LABEL[p.type].label, address: p.address, booking: p.needsBooking ? (p.booked ? '予約済み' : '要予約・未予約') : '' })),
    hotels: hotels.map((h) => ({ name: h.name, address: h.address, checkIn: `${h.checkInDate} ${h.checkInTime}`, checkOut: `${h.checkOutDate} ${h.checkOutTime}` })),
    flights: flights.map((f) => ({ route: `${f.fromCode || f.fromName}→${f.toCode || f.toName} ${f.airline} ${f.flightNo}`.trim(), dep: `${f.depDate} ${f.depTime}`, arr: `${f.arrDate} ${f.arrTime}` })),
    weather,
    today: todayIn(trip.timezone),
  };
  // 予約番号・支払い・やることは、ユーザーが許可したときだけ送る（パスポート等の書類・金庫の情報は送らない）
  if (shareDetails)
    ctx.details = {
      refs: [...flights.map((f) => `航空券 ${f.flightNo} ${f.depDate}: ${f.bookingRef || '未登録'}`), ...hotels.map((h) => `${h.name}: ${h.bookingRef || '未登録'}`), ...plans.filter((p) => p.bookingRef).map((p) => `${p.title}: ${p.bookingRef}`)],
      payments: expenses.map((e) => `${e.title} ${fmtMoney(e.amount, e.currency)} ${e.paid ? '支払い済み' : '未払い'}${e.date ? ` ${e.date}` : ''}`).slice(0, 80),
      todos: tasks.filter((t) => !t.done).map((t) => `${t.title}${t.due ? `（${t.due}まで）` : ''}`),
    };
  return { ctx, refMap };
}

function ProposalCard({ msg, onAdded }: { msg: Msg; onAdded: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const list = msg.proposals ?? [];
  const todos = msg.todos ?? [];
  const updates = msg.updates ?? [];
  const keys = [...list.map((_, i) => `p${i}`), ...todos.map((_, i) => `t${i}`), ...updates.map((_, i) => `u${i}`)];
  const [sel, setSel] = useState<Set<string>>(() => new Set(keys));
  const [busy, setBusy] = useState(false);
  if (keys.length === 0) return null;
  const flip = (k: string) => {
    const s = new Set(sel);
    if (s.has(k)) s.delete(k);
    else s.add(k);
    setSel(s);
  };
  const add = async () => {
    setBusy(true);
    try {
      const existing = await listByTrip('plans', trip.id);
      let n = 0;
      for (const [i, p] of list.entries()) {
        if (!sel.has(`p${i}`)) continue;
        const sameDay = existing.filter((x) => x.date === p.date);
        const rec = await createRecord('plans', {
          ...blankPlan(trip.id, p.date, p.currency ?? trip.localCurrency),
          type: p.type,
          title: p.title,
          startTime: p.startTime ?? '',
          endTime: p.endTime ?? '',
          address: p.address ?? '',
          memo: `${p.memo ?? ''}${p.memo ? '\n' : ''}（AIの提案から追加。営業時間・料金は要確認）`.slice(0, 4000),
          cost: p.estimatedCost,
          order: orderForInsert(sameDay, p.startTime ?? ''),
        });
        existing.push(rec);
        n++;
      }
      for (const [i, t] of todos.entries()) {
        if (!sel.has(`t${i}`)) continue;
        await createRecord('tasks', { tripId: trip.id, title: t.title, due: t.due, done: false });
        n++;
      }
      for (const [i, u] of updates.entries()) {
        if (!sel.has(`u${i}`)) continue;
        const cur = existing.find((x) => x.id === u.planId);
        if (!cur) continue;
        const patch: Partial<typeof cur> = {};
        if (u.date && u.date !== cur.date) {
          patch.date = u.date;
          patch.order = orderForInsert(existing.filter((x) => x.date === u.date), u.startTime || cur.startTime);
        }
        if (u.startTime) patch.startTime = u.startTime;
        if (u.endTime) patch.endTime = u.endTime;
        await updateRecord('plans', cur.id, patch);
        n++;
      }
      onAdded();
      toast.show(`${n}件を反映しました`, { action: list.length ? { label: '予定を見る', run: () => navigate(`/t/${trip.id}/schedule?date=${list.find((_, i) => sel.has(`p${i}`))?.date ?? ''}`) } : todos.length ? { label: 'やることを見る', run: () => navigate(`/t/${trip.id}/packing?tab=tasks`) } : undefined });
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const box = (k: string) =>
    !msg.added && <input type="checkbox" className="check" checked={sel.has(k)} onChange={() => flip(k)} />;
  return (
    <div className="card flush" style={{ alignSelf: 'stretch' }}>
      <div className="list" style={{ margin: 0 }}>
        {list.map((p, i) => (
          <label key={`p${i}`} className="row tight" style={{ alignItems: 'flex-start', cursor: msg.added ? 'default' : 'pointer' }}>
            {box(`p${i}`)}
            <div className="grow">
              <div className="label hstack" style={{ gap: 8 }}><Glyph icon={PLAN_LABEL[p.type].icon} color={PLAN_LABEL[p.type].color} size="sm" /><span>{p.title}</span></div>
              <div className="sub">
                予定を追加 · {fmtDateShort(p.date)} {p.startTime ?? '時刻未定'}{p.endTime ? `〜${p.endTime}` : ''}
                {p.estimatedCost !== null && ` · 約${fmtMoney(p.estimatedCost, p.currency ?? trip.localCurrency)}`}
              </div>
              {p.address && <div className="sub">{p.address}</div>}
              {p.memo && <div className="sub">{p.memo}</div>}
            </div>
          </label>
        ))}
        {todos.map((t, i) => (
          <label key={`t${i}`} className="row tight" style={{ cursor: msg.added ? 'default' : 'pointer' }}>
            {box(`t${i}`)}
            <Glyph icon="checklist" size="sm" />
            <div className="grow"><div className="label">{t.title}</div><div className="sub">やることに追加{t.due ? ` · ${fmtDateShort(t.due)}まで` : ''}</div></div>
          </label>
        ))}
        {updates.map((u, i) => (
          <label key={`u${i}`} className="row tight" style={{ cursor: msg.added ? 'default' : 'pointer' }}>
            {box(`u${i}`)}
            <Glyph icon="edit" size="sm" />
            <div className="grow">
              <div className="label">{u.title}</div>
              <div className="sub">予定を変更 → {[u.date && fmtDateShort(u.date), u.startTime && `${u.startTime}${u.endTime ? `〜${u.endTime}` : ''}`].filter(Boolean).join(' ')}{u.reason ? ` · ${u.reason}` : ''}</div>
            </div>
          </label>
        ))}
      </div>
      <div style={{ padding: 10 }}>
        {msg.added ? (
          <div className="caption hstack" style={{ gap: 6, color: 'var(--ok)' }}><Icon name="checkcircle" size={16} />反映済み</div>
        ) : readOnly ? (
          <div className="caption">閲覧のみの権限のため反映できません</div>
        ) : (
          <button className="btn" disabled={busy || sel.size === 0} onClick={add}>
            {busy ? <span className="spinner" /> : `選んだ${sel.size}件を反映`}
          </button>
        )}
      </div>
    </div>
  );
}

export default function Assistant() {
  const { trip } = useTripCtx();
  const online = useOnline();
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [share, setShare] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const key = `aiChat:${trip.id}`;

  useEffect(() => {
    void getAiSettings().then(setSettings);
    void getKV<Msg[]>(key, []).then(setMsgs);
    void getKV<boolean>('aiShareDetails', false).then(setShare);
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);

  const persist = (m: Msg[]) => {
    setMsgs(m);
    void setKV(key, m.slice(-40));
  };
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs.length, busy]);

  const ready = !!settings && aiReady(settings);

  const send = async (q: string, forced?: Intent) => {
    const t = q.trim().slice(0, 2000);
    if (!t || busy || !settings) return;
    setErr('');
    const userMsg: Msg = { id: crypto.randomUUID(), role: 'user', text: t };
    const next = [...msgs, userMsg];
    persist(next);
    setText('');
    // 登録データで答えられる質問は端末内で即答（AIに送らない）
    const intent = forced ?? (!ready || !online ? detectIntent(t) : null);
    if (intent || !ready || !online) {
      const reply = intent
        ? answer(intent, await loadData(trip.id))
        : !ready
          ? 'この質問に答えるにはAIの設定が必要です（設定 → AIアシスタント）。上の質問ボタンは、登録済みのデータから端末内ですぐに答えられます。'
          : 'オフラインのためAIに質問できません。上の質問ボタンは端末内で答えられます。';
      persist([...next, { id: crypto.randomUUID(), role: 'assistant', text: reply, local: true }]);
      return;
    }
    setBusy(true);
    abort.current = new AbortController();
    try {
      const { ctx, refMap } = await buildContext(trip.id, share);
      const reply = await askAssistant(settings, ctx, msgs.map(({ role, text }) => ({ role, text })), t, abort.current.signal);
      const proposals = sanitizeProposals(reply.proposals, trip.startDate, trip.endDate);
      const todos = sanitizeTodos(reply.todos ?? []);
      const plans = await listByTrip('plans', trip.id);
      const updates = sanitizeUpdates(reply.updates ?? [], new Set(refMap.keys())).map((u) => ({ ...u, planId: refMap.get(u.ref)!, title: plans.find((p) => p.id === refMap.get(u.ref))?.title ?? '' }));
      persist([...next, { id: crypto.randomUUID(), role: 'assistant', text: reply.message, proposals, todos, updates }]);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen no-tab with-composer">
      <TripHeader
        title="アシスタント"
        right={msgs.length > 0 ? <button className="text-btn" onClick={() => { if (window.confirm('会話をすべて消去しますか？')) persist([]); }}>消去</button> : undefined}
      />
      {msgs.length === 0 && (
        <div className="assist-intro">
          <p className="caption" style={{ margin: 0 }}>
            登録済みの予定・予約・支払い・やることから答えます。下の質問ボタンは端末内ですぐに答え、データを外部に送りません。
            {ready ? '自由な質問・日程の提案・「〜を追加して」「〜に変更して」はAI（Claude）が答え、あなたが選んでから反映されます。' : ''}
          </p>
          {settings && !ready && (
            <button className="link-btn" onClick={() => navigate('/settings')}>
              AIを設定すると自由な質問や日程の提案もできます <Icon name="chev" />
            </button>
          )}
        </div>
      )}
      <div className="chips" style={{ marginTop: 10 }}>
        {QUICK.map((qk) => (
          <button key={qk.intent} className="chip" disabled={busy} onClick={() => void send(qk.label, qk.intent)}>
            {qk.label}
          </button>
        ))}
      </div>
      {ready && (
        <div className="chips" style={{ marginTop: 6, marginBottom: 6 }}>
          {PRESETS.map((p) => (
            <button key={p.label} className="chip" disabled={busy || !online} onClick={() => void send(p.text)}>
              <Icon name={p.icon} /> {p.label}
            </button>
          ))}
        </div>
      )}
      {ready && (
        <label className="row tight" style={{ cursor: 'pointer' }}>
          <input type="checkbox" className="check" checked={share} onChange={(e) => { setShare(e.target.checked); void setKV('aiShareDetails', e.target.checked); }} />
          <div className="grow"><div className="label" style={{ fontSize: 11.5 }}>予約番号・支払い・やることもAIに送る</div><div className="sub">オフのときは目的地・日程・予定・ホテル・フライトの時刻だけを送ります。パスポートなどの書類は送りません。</div></div>
        </label>
      )}
      <div className="chat">
        {msgs.map((m) => (
          <div key={m.id} style={{ display: 'contents' }}>
            <div className={`bubble ${m.role}`}>{m.text}{m.local && <small className="bubble-note">登録データから回答</small>}</div>
            {m.role === 'assistant' && ((m.proposals?.length ?? 0) + (m.todos?.length ?? 0) + (m.updates?.length ?? 0)) > 0 && (
              <ProposalCard msg={m} onAdded={() => persist(msgs.map((x) => (x.id === m.id ? { ...x, added: true } : x)))} />
            )}
          </div>
        ))}
        {busy && (
          <div className="bubble assistant">
            <span className="spinner" /> 考えています…
            <button className="text-btn" style={{ marginLeft: 8 }} onClick={() => abort.current?.abort()}>中止</button>
          </div>
        )}
        {err && (
          <div className="banner danger">
            <Icon name="alert" />
            <div className="grow">{err}</div>
          </div>
        )}
        <div ref={bottom} />
      </div>
      <div className="composer">
        <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <textarea
            rows={1}
            value={text}
            maxLength={2000}
            placeholder={ready ? '例: 2日目の午後にカフェを追加して' : '例: 明日の予定は？'}
            aria-label="アシスタントへの質問"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) {
                e.preventDefault();
                void send(text);
              }
            }}
          />
          <button type="submit" aria-label="送信" disabled={busy || !text.trim()}>
            <Icon name="send" />
          </button>
        </form>
      </div>
    </div>
  );
}
