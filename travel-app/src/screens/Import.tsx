/**
 * 資料を読み込む: PDF・画像 → 読み取り（AI／簡易）→ 自動分類 → 確認リスト → 一括登録
 * 旅行の中（/t/:id/import）と、旅行一覧からの新規作成（/import）の両方で使う。
 */
import { useEffect, useRef, useState } from 'react';
import { aiReady, getAiSettings, type AiSettings } from '../lib/ai';
import { db } from '../lib/db';
import { fmtDateShort, fmtDateTime } from '../lib/dates';
import { kindLabel, buildCandidates, type Candidate, type Target, type TripInfo, type ExistingData } from '../lib/importer/normalize';
import { checkImportFile, extractWithAi, extractWithText, IMPORT_ACCEPT, pdfPageCount, sha256Hex, isPdf } from '../lib/importer/read';
import { docTypeOf, findImported, registerAll, type ImportFile, type RegisterResult } from '../lib/importer/register';
import type { Extraction } from '../lib/importer/schema';
import { fmtMoney, PLAN_LABEL } from '../lib/labels';
import { listByTrip } from '../lib/repo';
import type { TravelDoc, Trip } from '../lib/types';
import { CurrencySelect, Field, Segmented } from '../ui/form';
import { useOnline } from '../ui/hooks';
import { Icon, type IconName } from '../ui/Icon';
import { Glyph, NavBar } from '../ui/kit';
import { DateField, TimeField } from '../ui/pickers';
import { navigate } from '../ui/router';
import { Sheet } from '../ui/Sheet';
import { errorText, useToast } from '../ui/toast';

type Stage = 'pick' | 'reading' | 'review' | 'saving' | 'done';

interface FileState {
  file: File;
  status: 'wait' | 'reading' | 'ok' | 'error';
  error?: string;
  hash?: string;
  pages?: number | null;
  method?: 'ai' | 'text';
  ex?: Extraction;
  already?: { tripId: string; docTitle: string; at: number } | null;
  force?: boolean;
}

const GROUPS: { target: Target; label: string; icon: IconName; dest: string }[] = [
  { target: 'flights', label: 'フライト', icon: 'plane', dest: '予約 › フライト' },
  { target: 'hotels', label: 'ホテル', icon: 'bed', dest: '予約 › ホテル' },
  { target: 'plans', label: '予定（観光・食事・交通）', icon: 'calendar', dest: 'スケジュール' },
  { target: 'expenses', label: '支払い', icon: 'wallet', dest: 'お金' },
  { target: 'tasks', label: 'やること', icon: 'checklist', dest: '持ち物・準備 › やること' },
  { target: 'note', label: 'その他の情報', icon: 'note', dest: '書類のメモ' },
];

const FIELD_LABEL: Record<string, string> = {
  flightNo: '便名', airline: '航空会社', fromCode: '出発空港', toCode: '到着空港', depDate: '出発日', depTime: '出発時刻', arrDate: '到着日', arrTime: '到着時刻', depTz: '出発地の時間帯', arrTz: '到着地の時間帯',
  depTerminal: '出発ターミナル', arrTerminal: '到着ターミナル', seat: '座席', cabin: 'クラス', baggage: '手荷物', bookingRef: '予約番号', price: '料金', cost: '料金', currency: '通貨', amount: '金額',
  name: '名称', title: '名称', address: '住所', checkInDate: 'チェックイン日', checkInTime: 'チェックイン時刻', checkOutDate: 'チェックアウト日', checkOutTime: 'チェックアウト時刻', roomType: '部屋タイプ', guests: '人数', payment: '支払い状況',
  date: '日付', startTime: '開始時刻', endTime: '終了時刻', partySize: '人数', hours: '営業時間', due: '期限', paid: '支払い状況', needsBooking: '予約の要否',
};

function subLine(c: Candidate): string {
  const f = c.fields as Record<string, string | number | boolean | null>;
  const parts: string[] = [];
  if (c.target === 'flights') {
    if (f.depDate) parts.push(`${fmtDateShort(String(f.depDate))} ${f.depTime || ''}→${f.arrDate && f.arrDate !== f.depDate ? fmtDateShort(String(f.arrDate)) + ' ' : ''}${f.arrTime || ''}`.trim());
    if (f.seat) parts.push(`座席 ${f.seat}`);
  } else if (c.target === 'hotels') {
    parts.push(`${f.checkInDate ? fmtDateShort(String(f.checkInDate)) : '日付不明'} → ${f.checkOutDate ? fmtDateShort(String(f.checkOutDate)) : '不明'}`);
    if (f.roomType) parts.push(String(f.roomType));
  } else if (c.target === 'plans') {
    parts.push(f.date ? `${fmtDateShort(String(f.date))}${f.startTime ? ' ' + f.startTime : ''}` : '日付未定');
    parts.push(PLAN_LABEL[(f.type as keyof typeof PLAN_LABEL) ?? 'other']?.label ?? '');
    if (f.needsBooking) parts.push(f.booked ? '予約済み' : '要予約');
  } else if (c.target === 'expenses') {
    parts.push(fmtMoney(Number(f.amount) || 0, String(f.currency)));
    parts.push(f.paid ? '支払い済み' : '未払い');
    if (f.date) parts.push(fmtDateShort(String(f.date)));
  } else if (c.target === 'tasks') {
    if (f.due) parts.push(`期限 ${fmtDateShort(String(f.due))}`);
  } else parts.push(String(f.text ?? ''));
  if (c.money && c.target !== 'expenses') parts.push(fmtMoney(c.money.amount, c.money.currency));
  if (f.bookingRef) parts.push(`予約番号 ${f.bookingRef}`);
  return parts.filter(Boolean).join(' · ');
}

/* ---------- 候補の編集 ---------- */

function CandidateSheet({ c, onClose, onSave }: { c: Candidate; onClose: () => void; onSave: (c: Candidate) => void }) {
  const [f, setF] = useState<Record<string, unknown>>({ ...c.fields });
  const [money, setMoney] = useState(c.money ? { amount: String(c.money.amount), currency: c.money.currency } : { amount: '', currency: 'JPY' });
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const set = (k: string, v: unknown) => {
    setF((x) => ({ ...x, [k]: v }));
    setTouched((t) => new Set(t).add(k));
  };
  const flag = (k: string) => c.unverified.includes(k) && !touched.has(k);
  const text = (k: string, label = FIELD_LABEL[k] ?? k, mode?: 'numeric') => (
    <Field label={`${label}${flag(k) ? '（要確認）' : ''}`} htmlFor={`cf-${k}`}>
      <input id={`cf-${k}`} className={`input${flag(k) ? ' needs-check' : ''}`} inputMode={mode} value={String(f[k] ?? '')} onChange={(e) => set(k, e.target.value)} />
    </Field>
  );
  const date = (k: string) => (
    <Field label={`${FIELD_LABEL[k]}${flag(k) ? '（要確認）' : ''}`} htmlFor={`cf-${k}`}>
      <DateField id={`cf-${k}`} title={FIELD_LABEL[k]} value={String(f[k] ?? '')} onChange={(v) => set(k, v)} allowClear invalid={flag(k)} />
    </Field>
  );
  const time = (k: string) => (
    <Field label={`${FIELD_LABEL[k]}${flag(k) ? '（要確認）' : ''}`} htmlFor={`cf-${k}`}>
      <TimeField id={`cf-${k}`} title={FIELD_LABEL[k]} value={String(f[k] ?? '')} onChange={(v) => set(k, v)} invalid={flag(k)} />
    </Field>
  );
  const moneyFields = (
    <div className="grid2">
      <Field label={`料金${flag('price') || flag('cost') ? '（要確認）' : ''}`} htmlFor="cf-amount">
        <input id="cf-amount" className="input" inputMode="decimal" value={money.amount} onChange={(e) => { setMoney({ ...money, amount: e.target.value }); setTouched((t) => new Set(t).add('price').add('cost')); }} placeholder="なし" />
      </Field>
      <Field label={`通貨${flag('currency') ? '（要確認）' : ''}`} htmlFor="cf-cur">
        <CurrencySelect id="cf-cur" value={money.currency} onChange={(v) => { setMoney({ ...money, currency: v }); setTouched((t) => new Set(t).add('currency')); }} extra={[money.currency]} />
      </Field>
    </div>
  );
  const save = (confirmAll: boolean) => {
    const amount = Number(String(money.amount).replace(/[,\s]/g, ''));
    const m = money.amount.trim() && Number.isFinite(amount) && amount > 0 ? { amount, currency: money.currency, paid: c.money?.paid ?? null } : null;
    const fields = { ...f };
    if (c.target === 'plans') Object.assign(fields, { cost: m?.amount ?? null, currency: m?.currency ?? fields.currency });
    if (c.target === 'expenses') fields.amount = Number(String(fields.amount).replace(/[,\s]/g, '')) || 0;
    if (c.target === 'hotels' || c.target === 'plans') fields.partySize = fields.partySize ? Number(fields.partySize) || null : null;
    const unverified = confirmAll ? [] : c.unverified.filter((k) => !touched.has(k));
    onSave({ ...c, fields, money: c.target === 'expenses' || c.target === 'tasks' || c.target === 'note' ? c.money : m, unverified, title: c.target === 'flights' ? `${fields.flightNo ?? ''} ${fields.fromCode ?? ''} → ${fields.toCode ?? ''}` : String(fields.name ?? fields.title ?? c.title) });
  };
  return (
    <Sheet title={`${kindLabel(c.kind)}を確認`} onClose={onClose} action={<button className="text-btn bold" onClick={() => save(false)}>保存</button>}>
      {c.unverified.length > 0 && (
        <div className="banner warn" style={{ marginBottom: 12 }}>
          <Icon name="alert" />
          <div className="grow">「要確認」の項目は推測または読み取りに自信がない値です。原本と照らし合わせてください。</div>
        </div>
      )}
      {c.evidence && <p className="caption" style={{ margin: '0 0 10px' }}>原文: 「{c.evidence}」{c.page ? `（${c.page}ページ）` : ''}</p>}
      <div className="form">
        {c.target === 'flights' && (
          <>
            <div className="grid2">{text('flightNo')}{text('airline')}</div>
            <div className="grid2">{text('fromCode')}{text('toCode')}</div>
            <div className="grid2">{date('depDate')}{time('depTime')}</div>
            <div className="grid2">{date('arrDate')}{time('arrTime')}</div>
            <div className="grid2">{text('depTerminal')}{text('arrTerminal')}</div>
            <div className="grid2">{text('seat')}{text('cabin')}</div>
            {text('bookingRef')}
            {text('baggage')}
            {moneyFields}
          </>
        )}
        {c.target === 'hotels' && (
          <>
            {text('name')}
            {text('address')}
            <div className="grid2">{date('checkInDate')}{time('checkInTime')}</div>
            <div className="grid2">{date('checkOutDate')}{time('checkOutTime')}</div>
            <div className="grid2">{text('roomType')}{text('guests', '人数', 'numeric')}</div>
            {text('bookingRef')}
            {moneyFields}
          </>
        )}
        {c.target === 'plans' && (
          <>
            {text('title')}
            <div className="grid2">{date('date')}{time('startTime')}</div>
            {text('address')}
            <div className="grid2">{text('bookingRef')}{text('partySize', '人数', 'numeric')}</div>
            <Field label="予約" htmlFor="cf-booking">
              <Segmented
                label="予約"
                value={f.booked ? 'booked' : f.needsBooking ? 'needed' : 'none'}
                onChange={(v) => { set('needsBooking', v !== 'none'); set('booked', v === 'booked'); }}
                options={[{ value: 'booked', label: '予約済み' }, { value: 'needed', label: '要予約' }, { value: 'none', label: '不要' }]}
              />
            </Field>
            {moneyFields}
          </>
        )}
        {c.target === 'expenses' && (
          <>
            {text('title')}
            <div className="grid2">{text('amount', '金額', 'numeric')}
              <Field label={`通貨${flag('currency') ? '（要確認）' : ''}`} htmlFor="cf-ecur"><CurrencySelect id="cf-ecur" value={String(f.currency ?? 'JPY')} onChange={(v) => set('currency', v)} extra={[String(f.currency ?? '')]} /></Field>
            </div>
            {date('date')}
            <Field label={`支払い状況${flag('paid') ? '（要確認）' : ''}`}>
              <Segmented label="支払い状況" value={f.paid ? 'paid' : 'unpaid'} onChange={(v) => { set('paid', v === 'paid'); set('status', v === 'paid' ? 'confirmed' : 'planned'); }} options={[{ value: 'paid', label: '支払い済み' }, { value: 'unpaid', label: '未払い' }]} />
            </Field>
          </>
        )}
        {c.target === 'tasks' && (
          <>
            {text('title', 'やること')}
            {date('due')}
          </>
        )}
        {c.target === 'note' && text('text', 'メモ')}
      </div>
      {c.unverified.length > 0 && (
        <button className="btn secondary" style={{ marginTop: 16 }} onClick={() => save(true)}>
          <Icon name="check" /> 原本と照合済みにして保存
        </button>
      )}
    </Sheet>
  );
}

/* ---------- 画面 ---------- */

export default function ImportScreen({ trip }: { trip: Trip | null }) {
  const toast = useToast();
  const online = useOnline();
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [stage, setStage] = useState<Stage>('pick');
  const [files, setFiles] = useState<FileState[]>([]);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [info, setInfo] = useState<TripInfo | null>(null);
  const [applyInfo, setApplyInfo] = useState(true);
  const [editing, setEditing] = useState<Candidate | null>(null);
  const [result, setResult] = useState<RegisterResult | null>(null);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const backTo = trip ? `/t/${trip.id}` : '/';

  useEffect(() => {
    void getAiSettings().then(setSettings);
    return () => abort.current?.abort();
  }, []);
  const ai = !!settings && aiReady(settings) && useAi;

  const [past, setPast] = useState<TravelDoc[]>([]);
  useEffect(() => {
    if (!trip || stage !== 'pick') return;
    void db.docs
      .where('tripId')
      .equals(trip.id)
      .filter((d) => d.deleted !== 1 && !!d.imported)
      .toArray()
      .then((h) => setPast(h.sort((a, b) => (b.imported?.importedAt ?? 0) - (a.imported?.importedAt ?? 0))));
  }, [trip, stage]);

  const existing = async (): Promise<ExistingData> =>
    trip
      ? { flights: await listByTrip('flights', trip.id), hotels: await listByTrip('hotels', trip.id), plans: await listByTrip('plans', trip.id), expenses: await listByTrip('expenses', trip.id), tasks: await listByTrip('tasks', trip.id) }
      : { flights: [], hotels: [], plans: [], expenses: [], tasks: [] };

  const rebuild = async (list: FileState[]) => {
    const tripLike = trip ?? { startDate: '', endDate: '', localCurrency: 'JPY', homeCurrency: 'JPY', timezone: 'Asia/Tokyo' };
    const exs = list.map((f) => (f.status === 'ok' && f.ex ? f.ex : { documentType: 'other' as const, summary: '', trip: { destination: '', startDate: '', endDate: '', travelers: '', budget: '', totalCost: '', paid: '', balance: '', balanceDue: '', currency: '', notes: '' }, items: [] }));
    const built = buildCandidates(exs, tripLike, await existing());
    // 読み込み済みのファイルから出た候補は、「それでも読み込む」を選ぶまで選択しない
    const blocked = new Set(list.map((f, i) => (f.already && !f.force ? i : -1)).filter((i) => i >= 0));
    setCands(built.candidates.map((c) => (blocked.has(c.fileIndex) ? { ...c, selected: false } : c)));
    setInfo(built.info);
  };

  const start = async (picked: File[]) => {
    const errors = picked.map(checkImportFile).filter(Boolean) as string[];
    const valid = picked.filter((f) => !checkImportFile(f)).slice(0, 10);
    if (errors.length) toast.show(errors.join('\n'), { kind: 'error' });
    if (!valid.length) return;
    let list: FileState[] = valid.map((file) => ({ file, status: 'wait' }));
    setFiles(list);
    setStage('reading');
    abort.current = new AbortController();
    const hint = trip ? `${trip.name} / ${trip.destination || '目的地未設定'} / ${trip.startDate}〜${trip.endDate}` : '';
    for (let i = 0; i < list.length; i++) {
      if (abort.current.signal.aborted) break;
      list = list.map((f, j) => (j === i ? { ...f, status: 'reading' } : f));
      setFiles(list);
      const f = list[i];
      try {
        const hash = await sha256Hex(f.file);
        const already = await findImported(trip?.id ?? null, hash);
        let ex: Extraction;
        let pages: number | null = isPdf(f.file) ? null : 1;
        let method: 'ai' | 'text';
        if (ai) {
          ex = await extractWithAi(settings!, f.file, f.file.name, hint, abort.current.signal);
          if (isPdf(f.file)) pages = await pdfPageCount(f.file);
          method = 'ai';
        } else {
          const r = await extractWithText(f.file, f.file.name);
          ex = r.ex;
          pages = r.numPages;
          method = 'text';
        }
        list = list.map((x, j) => (j === i ? { ...x, status: 'ok', hash, already, ex, pages, method } : x));
      } catch (e) {
        list = list.map((x, j) => (j === i ? { ...x, status: 'error', error: errorText(e) } : x));
      }
      setFiles(list);
    }
    await rebuild(list);
    setStage('review');
  };

  const toggle = (key: string) => setCands((cs) => cs.map((c) => (c.key === key ? { ...c, selected: !c.selected } : c)));
  const selected = cands.filter((c) => c.selected && c.target !== 'note');
  const okFiles = files.filter((f) => f.status === 'ok' && f.hash);

  const register = async () => {
    if (!info) return;
    setStage('saving');
    try {
      const fileIdx = files.map((f, i) => (f.status === 'ok' && f.hash ? i : -1)).filter((i) => i >= 0);
      const remap = new Map(fileIdx.map((orig, i) => [orig, i]));
      const imp: ImportFile[] = fileIdx.map((i) => {
        const f = files[i];
        return { file: f.file, hash: f.hash!, pages: f.pages ?? null, method: f.method!, summary: f.ex?.summary ?? '', docType: docTypeOf(f.ex?.documentType ?? 'other') };
      });
      const res = await registerAll({
        tripId: trip?.id ?? null,
        files: imp,
        candidates: cands.filter((c) => remap.has(c.fileIndex)).map((c) => ({ ...c, fileIndex: remap.get(c.fileIndex)! })),
        info,
        applyTripInfo: applyInfo,
      });
      setResult(res);
      setStage('done');
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
      setStage('review');
    }
  };

  const nav = <NavBar title="資料を読み込む" sub={trip?.name} backLabel={trip ? '概要' : '旅行一覧'} onBack={() => (stage === 'review' && selected.length && !window.confirm('読み取った内容は登録されません。戻りますか？') ? undefined : navigate(backTo))} />;

  if (stage === 'pick')
    return (
      <div className="screen no-tab">
        {nav}
        <p className="lead-text">予約確認書・旅程表・見積書・領収書のPDFや、予約画面のスクリーンショットを読み込むと、フライト・ホテル・予定・支払い・やることに自動で振り分けて登録します。登録の前に内容を確認できます。</p>
        <div className="method-box">
          <div className="hstack" style={{ gap: 8 }}>
            <Glyph icon={ai ? 'sparkle' : 'doc'} size="sm" />
            <b>{ai ? 'AIで読み取り（Claude）' : '簡易読み取り（端末内）'}</b>
          </div>
          <p className="caption" style={{ margin: '4px 0 0' }}>
            {ai
              ? 'ファイルを Anthropic の API に送って読み取ります。PDF・画像どちらも読み取れます。パスポートなどの身分証は送らないでください。'
              : 'ファイルを外部に送らず、PDFの文字情報から便名・日付・予約番号などを拾います。精度は低く、すべて「要確認」になります。画像の読み取りにはAIの設定が必要です。'}
          </p>
          {settings && aiReady(settings) ? (
            <div style={{ marginTop: 8 }}>
              <Segmented label="読み取り方法" value={useAi ? 'ai' : 'text'} onChange={(v) => setUseAi(v === 'ai')} options={[{ value: 'ai', label: 'AIで読み取る' }, { value: 'text', label: '端末内で簡易読み取り' }]} />
            </div>
          ) : (
            <button className="link-btn" style={{ marginTop: 4 }} onClick={() => navigate('/settings')}>
              AIを設定する <Icon name="chev" />
            </button>
          )}
        </div>
        <input ref={input} type="file" accept={IMPORT_ACCEPT} multiple hidden data-testid="import-input" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; void start(fl); }} />
        <button className="btn" style={{ marginTop: 16 }} disabled={ai && !online} onClick={() => input.current?.click()}>
          <Icon name="upload" /> PDF・画像を選ぶ
        </button>
        {ai && !online && <p className="caption">オフラインのためAIで読み取れません。簡易読み取りに切り替えてください。</p>}
        <p className="caption" style={{ marginTop: 8 }}>1回に10ファイルまで・1ファイル15MBまで。元のファイルは「書類」に原本として保存されます。</p>
        {past.length > 0 && (
          <>
            <div className="list-header">読み込んだ資料</div>
            <div className="list">
              {past.slice(0, 8).map((d) => (
                <button key={d.id} className="row tight" onClick={() => navigate(`/t/${trip!.id}/docs?open=${d.id}`)}>
                  <Icon name="doc" size={18} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="label ellipsis">{d.imported!.fileName}</div>
                    <div className="sub">{fmtDateTime(d.imported!.importedAt)} · {d.imported!.records.length}件を登録 · {d.imported!.method === 'ai' ? 'AI' : '簡易'}</div>
                  </div>
                  <span className="chev"><Icon name="chev" /></span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    );

  if (stage === 'reading')
    return (
      <div className="screen no-tab">
        {nav}
        <div className="list" style={{ marginTop: 8 }}>
          {files.map((f, i) => (
            <div key={i} className="row tight">
              {f.status === 'reading' ? <span className="spinner" /> : f.status === 'ok' ? <Icon name="checkcircle" size={18} /> : f.status === 'error' ? <Icon name="alert" size={18} /> : <Icon name="clock" size={18} />}
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="label ellipsis">{f.file.name}</div>
                <div className="sub">{f.status === 'reading' ? (ai ? 'AIが読み取っています…（1〜2分かかることがあります）' : '読み取っています…') : f.status === 'ok' ? `${f.ex?.items.length ?? 0}件` : f.status === 'error' ? f.error : '待機中'}</div>
              </div>
            </div>
          ))}
        </div>
        <button className="btn secondary" style={{ marginTop: 16 }} onClick={() => abort.current?.abort()}>中止</button>
      </div>
    );

  if (stage === 'done' && result)
    return (
      <div className="screen no-tab">
        <NavBar title="登録しました" backLabel={trip ? '概要' : '旅行一覧'} onBack={() => navigate(`/t/${result.tripId}`)} />
        <div className="done-head">
          <Icon name="checkcircle" size={28} />
          <div>
            <b>{Object.values(result.counts).reduce((a, b) => a + (b ?? 0), 0)}件を登録しました</b>
            <div className="caption">原本は「書類」に保存しました。「要確認」の項目は各画面で確認してください。</div>
          </div>
        </div>
        <div className="list">
          {GROUPS.filter((g) => result.counts[g.target]).map((g) => (
            <button
              key={g.target}
              className="row tight"
              onClick={() => navigate(`/t/${result.tripId}/${g.target === 'plans' ? 'schedule' : g.target === 'expenses' ? 'budget' : g.target === 'tasks' ? 'packing?tab=tasks' : 'bookings'}`)}
            >
              <Glyph icon={g.icon} size="sm" />
              <div className="grow label">{g.label}</div>
              <span className="value">{result.counts[g.target]}件</span>
              <span className="chev"><Icon name="chev" /></span>
            </button>
          ))}
          <button className="row tight" onClick={() => navigate(`/t/${result.tripId}/docs`)}>
            <Glyph icon="folder" size="sm" />
            <div className="grow label">書類（原本）</div>
            <span className="value">{result.docIds.length}件</span>
            <span className="chev"><Icon name="chev" /></span>
          </button>
        </div>
        <button className="btn" style={{ marginTop: 16 }} onClick={() => navigate(`/t/${result.tripId}`)}>旅行の概要へ</button>
        <button className="btn plain" style={{ marginTop: 8 }} onClick={() => { setFiles([]); setCands([]); setResult(null); setStage('pick'); if (!trip) navigate(`/t/${result.tripId}/import`); }}>ほかの資料も読み込む</button>
      </div>
    );

  // review / saving
  const needTrip = !trip;
  return (
    <div className="screen no-tab with-bottom-bar">
      {nav}
      {files.map((f, i) => (
        <div key={i} className="file-line">
          <Icon name={f.status === 'error' ? 'alert' : 'doc'} size={16} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="ellipsis"><b>{f.file.name}</b></div>
            <div className="caption">{f.status === 'error' ? f.error : `${f.ex?.summary ?? ''}${f.pages ? ` · ${f.pages}ページ` : ''} · ${f.method === 'ai' ? 'AI' : '簡易読み取り'}`}</div>
            {f.already && (
              <div className="warn-text">
                このファイルは {fmtDateTime(f.already.at)} に読み込み済みです（「{f.already.docTitle}」）。
                {!f.force && (
                  <button className="link-btn" onClick={async () => { const next = files.map((x, j) => (j === i ? { ...x, force: true } : x)); setFiles(next); await rebuild(next); }}>
                    それでも読み込む
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ))}

      {info && (needTrip || info.destination || info.totalCost || info.balance || info.notes || info.warnings.length > 0) && (
        <>
          <div className="list-header"><Icon name="flag" />旅行全体{needTrip ? '（新しい旅行を作成）' : ''}</div>
          <div className="kv">
            <span>旅行先</span><b>{info.destination || '—'}</b>
            <span>期間</span><b>{info.startDate ? `${fmtDateShort(info.startDate)} 〜 ${fmtDateShort(info.endDate)}` : '—'}{info.datesDerived && <em className="tag-check">各予定の日付から推定</em>}</b>
            {info.travelers && <><span>人数</span><b>{info.travelers}人</b></>}
            {info.totalCost !== null && <><span>旅行代金</span><b>{fmtMoney(info.totalCost, info.currency || 'JPY')}</b></>}
            {info.paid !== null && <><span>支払い済み</span><b>{fmtMoney(info.paid, info.currency || 'JPY')}</b></>}
            {info.balance !== null && <><span>残金</span><b>{fmtMoney(info.balance, info.currency || 'JPY')}{info.balanceDue ? `（期限 ${fmtDateShort(info.balanceDue)}）` : ''}</b></>}
          </div>
          {info.warnings.map((w, i) => <div key={i} className="warn-text"><Icon name="alert" size={13} /> {w}</div>)}
          {!needTrip && (
            <label className="row tight" style={{ cursor: 'pointer' }}>
              <input type="checkbox" className="check" checked={applyInfo} onChange={(e) => setApplyInfo(e.target.checked)} />
              <div className="grow"><div className="label">旅行情報に反映</div><div className="sub">空欄の旅行先・予算だけ埋め、代金・注意事項はメモに追記します</div></div>
            </label>
          )}
        </>
      )}

      {cands.length === 0 && okFiles.length > 0 && (
        <div className="banner info" style={{ marginTop: 16 }}>
          <Icon name="info" />
          <div className="grow">登録できる項目は見つかりませんでした。原本だけを「書類」に保存できます。</div>
        </div>
      )}

      {GROUPS.map((g) => {
        const list = cands.filter((c) => c.target === g.target);
        if (!list.length) return null;
        const on = list.filter((c) => c.selected).length;
        return (
          <div key={g.target}>
            <div className="list-header">
              <Icon name={g.icon} />
              {g.label}
              <small className="muted">{on}/{list.length} → {g.dest}</small>
            </div>
            <div className="list">
              {list.map((c) => (
                <div key={c.key} className={`row tight cand${c.selected ? '' : ' off'}`}>
                  {g.target !== 'note' && <input type="checkbox" className="check" aria-label={`${c.title}を登録する`} checked={c.selected} onChange={() => toggle(c.key)} />}
                  <button className="grow cand-body" onClick={() => setEditing(c)}>
                    <div className="label ellipsis">{c.title}</div>
                    <div className="sub">{subLine(c)}</div>
                    <div className="cand-tags">
                      {c.page && <span className="badge">p.{c.page}</span>}
                      {c.unverified.length > 0 && <span className="badge warn">要確認 {c.unverified.length}</span>}
                      {c.confidence === 'low' && <span className="badge warn">読み取り精度 低</span>}
                      {c.duplicate && <span className="badge danger">{c.duplicate.table === 'batch' ? '資料内で重複' : '登録済みと重複'}</span>}
                    </div>
                    {c.warnings.map((w, i) => <div key={i} className="warn-text">{w}</div>)}
                    {c.duplicate && c.duplicate.table !== 'batch' && <div className="warn-text">既存: {c.duplicate.label}</div>}
                  </button>
                  <span className="chev"><Icon name="chev" /></span>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      <div className="bottom-bar">
        <button className="btn" disabled={stage === 'saving' || okFiles.length === 0 || (needTrip && !info?.startDate && selected.length === 0)} onClick={register}>
          {stage === 'saving' ? <span className="spinner" /> : selected.length ? `選んだ${selected.length}件を一括登録` : '原本だけ保存'}
        </button>
      </div>
      {editing && <CandidateSheet c={editing} onClose={() => setEditing(null)} onSave={(n) => { setCands((cs) => cs.map((c) => (c.key === n.key ? n : c))); setEditing(null); }} />}
    </div>
  );
}
