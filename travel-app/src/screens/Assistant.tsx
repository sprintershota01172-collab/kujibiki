import { useEffect, useRef, useState } from 'react';
import { aiReady, askAssistant, getAiSettings, sanitizeProposals, type AiSettings, type ChatTurn, type Proposal, type TripContext } from '../lib/ai';
import { summarize } from '../lib/budget';
import { fmtDateShort, todayIn } from '../lib/dates';
import { db, getKV, setKV } from '../lib/db';
import { blankPlan } from '../lib/defaults';
import { fmtMoney, PLAN_LABEL } from '../lib/labels';
import { MODE_LABEL } from '../lib/geo';
import { createRecord, listByTrip } from '../lib/repo';
import { orderForInsert, sortPlans } from '../lib/schedule';
import { getWeather, weatherLabel } from '../lib/weather';
import { Empty } from '../ui/form';
import { useOnline } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { navigate } from '../ui/router';
import { errorText, useToast } from '../ui/toast';
import { TripHeader, useTripCtx } from './TripShell';
import { Glyph } from '../ui/kit';

interface Msg extends ChatTurn {
  id: string;
  proposals?: Proposal[];
  added?: boolean;
}

const PRESETS = [
  { icon: 'calendar' as IconName, label: '日程を作って', text: '旅行期間全体のおすすめ日程を、移動時間を考慮して1日ごとに作ってください。' },
  { icon: 'landmark' as IconName, label: '観光スポット', text: '目的地のおすすめ観光スポットを、登録済みの予定と重ならないように提案してください。' },
  { icon: 'utensils' as IconName, label: 'ご当地グルメ', text: 'ご当地のおすすめの食事・レストランを、予定の空き時間に合わせて提案してください。' },
  { icon: 'sort' as IconName, label: '予定を改善', text: '登録済みの予定を見て、移動時間や順番に無理がないか確認し、改善案を出してください。' },
  { icon: 'umbrella' as IconName, label: '雨の日プラン', text: '天気予報を踏まえて、雨の日でも楽しめる代替プランを提案してください。' },
  { icon: 'wallet' as IconName, label: '予算の立て方', text: 'この旅行の予算配分（交通・宿泊・食事・観光・お土産など）の目安を教えてください。' },
];

async function buildContext(tripId: string): Promise<TripContext> {
  const trip = (await db.trips.get(tripId))!;
  const [plans, hotels, flights, expenses] = await Promise.all([listByTrip('plans', tripId), listByTrip('hotels', tripId), listByTrip('flights', tripId), listByTrip('expenses', tripId)]);
  const s = summarize(expenses, trip.budget);
  let weather: TripContext['weather'] = [];
  if (trip.lat !== null && trip.lng !== null) {
    const w = await getWeather(trip.lat, trip.lng).catch(() => null);
    weather = (w?.data.days ?? [])
      .filter((d) => d.date >= trip.startDate && d.date <= trip.endDate)
      .map((d) => ({ date: d.date, summary: `${weatherLabel(d.code).label} ${Math.round(d.min)}〜${Math.round(d.max)}℃${d.rain !== null ? ` 降水${d.rain}%` : ''}` }));
  }
  return {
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
    // 予約番号・書類・メモ（個人情報を含みうる）は送らない
    plans: sortPlans(plans).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 120).map((p) => ({ date: p.date, time: p.startTime ? `${p.startTime}${p.endTime ? '-' + p.endTime : ''}` : '', title: p.title, type: PLAN_LABEL[p.type].label, address: p.address })),
    hotels: hotels.map((h) => ({ name: h.name, address: h.address, checkIn: h.checkInDate, checkOut: h.checkOutDate })),
    flights: flights.map((f) => ({ route: `${f.fromCode || f.fromName}→${f.toCode || f.toName} ${f.airline} ${f.flightNo}`.trim(), dep: `${f.depDate} ${f.depTime}`, arr: `${f.arrDate} ${f.arrTime}` })),
    weather,
    today: todayIn(trip.timezone),
  };
}

function ProposalCard({ msg, onAdded }: { msg: Msg; onAdded: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const list = msg.proposals ?? [];
  const [sel, setSel] = useState<Set<number>>(() => new Set(list.map((_, i) => i)));
  const [busy, setBusy] = useState(false);
  if (list.length === 0) return null;
  const add = async () => {
    setBusy(true);
    try {
      const existing = await listByTrip('plans', trip.id);
      let n = 0;
      for (const [i, p] of list.entries()) {
        if (!sel.has(i)) continue;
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
      onAdded();
      toast.show(`${n}件の予定を追加しました`, { action: { label: '予定を見る', run: () => navigate(`/t/${trip.id}/schedule?date=${list.find((_, i) => sel.has(i))?.date ?? ''}`) } });
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card" style={{ alignSelf: 'stretch', padding: 0, overflow: 'hidden' }}>
      <div className="list" style={{ boxShadow: 'none', margin: 0 }}>
        {list.map((p, i) => (
          <label key={i} className="row" style={{ alignItems: 'flex-start', cursor: msg.added ? 'default' : 'pointer' }}>
            {!msg.added && (
              <input
                type="checkbox"
                className="check"
                checked={sel.has(i)}
                onChange={() => {
                  const s = new Set(sel);
                  if (s.has(i)) s.delete(i);
                  else s.add(i);
                  setSel(s);
                }}
              />
            )}
            <div className="grow">
              <div className="label hstack" style={{ gap: 8 }}><Glyph icon={PLAN_LABEL[p.type].icon} color={PLAN_LABEL[p.type].color} size="sm" /><span>{p.title}</span></div>
              <div className="sub">
                {fmtDateShort(p.date)} {p.startTime ?? '時刻未定'}{p.endTime ? `〜${p.endTime}` : ''}
                {p.estimatedCost !== null && ` · 約${fmtMoney(p.estimatedCost, p.currency ?? trip.localCurrency)}`}
              </div>
              {p.address && <div className="sub">{p.address}</div>}
              {p.memo && <div className="sub">{p.memo}</div>}
            </div>
          </label>
        ))}
      </div>
      <div style={{ padding: 12 }}>
        {msg.added ? (
          <div className="caption hstack" style={{ gap: 6, color: 'var(--ok)' }}><Icon name="checkcircle" size={16} />スケジュールに追加済み</div>
        ) : readOnly ? (
          <div className="caption">閲覧のみの権限のため追加できません</div>
        ) : (
          <button className="btn" disabled={busy || sel.size === 0} onClick={add}>
            {busy ? <span className="spinner" /> : `選んだ${sel.size}件をスケジュールに追加`}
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
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const key = `aiChat:${trip.id}`;

  useEffect(() => {
    void getAiSettings().then(setSettings);
    void getKV<Msg[]>(key, []).then(setMsgs);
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

  const send = async (q: string) => {
    const t = q.trim().slice(0, 2000);
    if (!t || busy || !settings) return;
    setErr('');
    const userMsg: Msg = { id: crypto.randomUUID(), role: 'user', text: t };
    const next = [...msgs, userMsg];
    persist(next);
    setText('');
    setBusy(true);
    abort.current = new AbortController();
    try {
      const ctx = await buildContext(trip.id);
      const reply = await askAssistant(settings, ctx, msgs.map(({ role, text }) => ({ role, text })), t, abort.current.signal);
      const proposals = sanitizeProposals(reply.proposals, trip.startDate, trip.endDate);
      persist([...next, { id: crypto.randomUUID(), role: 'assistant', text: reply.message, proposals }]);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = settings && aiReady(settings);
  return (
    <div className="screen no-tab with-composer">
      <TripHeader
        title="AIアシスタント"
        right={msgs.length > 0 ? <button className="text-btn" onClick={() => { if (window.confirm('会話をすべて消去しますか？')) persist([]); }}>消去</button> : undefined}
      />

      {settings && !ready ? (
        <div className="card">
          <Empty icon="sparkle" title="AIアシスタントは未設定です" text="設定でAIを有効にすると、日程の作成やスポット提案、予定の改善ができます。AIを使わなくても他の機能はすべて使えます。">
            <button className="btn" onClick={() => navigate('/settings')}>
              <Icon name="gear" /> 設定を開く
            </button>
          </Empty>
        </div>
      ) : (
        <>
          {msgs.length === 0 && (
            <div className="card">
              <div className="hstack" style={{ gap: 10 }}>
                <Glyph icon="sparkle" color="#5B57C9" />
                <b>{trip.destination || trip.name}の旅をお手伝いします</b>
              </div>
              <p className="caption" style={{ margin: '6px 0 0' }}>
                目的地・日程・登録済みの予定・天気予報をもとに回答します。提案された予定は、あなたが選んで追加するまでスケジュールに入りません。予約番号や書類・パスポート情報はAIに送信されません。
              </p>
            </div>
          )}
          <div className="chips" style={{ marginTop: 12, marginBottom: 12 }}>
            {PRESETS.map((p) => (
              <button key={p.label} className="chip" disabled={busy || !online} onClick={() => void send(p.text)}>
                <Icon name={p.icon} /> {p.label}
              </button>
            ))}
          </div>
          <div className="chat">
            {msgs.map((m) => (
              <div key={m.id} style={{ display: 'contents' }}>
                <div className={`bubble ${m.role}`}>{m.text}</div>
                {m.role === 'assistant' && m.proposals && m.proposals.length > 0 && (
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
            {!online && <div className="banner warn"><Icon name="wifi" /><div className="grow">オフラインのため送信できません</div></div>}
            <div ref={bottom} />
          </div>
          <div className="composer">
            <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
              <textarea
                rows={1}
                value={text}
                maxLength={2000}
                placeholder="例: 2日目の午後におすすめのカフェは？"
                aria-label="AIへの質問"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) {
                    e.preventDefault();
                    void send(text);
                  }
                }}
              />
              <button type="submit" aria-label="送信" disabled={busy || !text.trim() || !online}>
                <Icon name="send" />
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
