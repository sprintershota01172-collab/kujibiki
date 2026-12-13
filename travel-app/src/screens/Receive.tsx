/** パートナーから送られた旅行プランを受け取る（リンク・ファイル・貼り付け） */
import { useEffect, useState } from 'react';
import { fmtDateShort } from '../lib/dates';
import { db } from '../lib/db';
import { decodePartner, mergePartnerBundle, summarizeBundle } from '../lib/partner';
import type { TripBundle } from '../lib/transfer';
import type { Trip } from '../lib/types';
import { Field } from '../ui/form';
import { Icon } from '../ui/Icon';
import { NavBar } from '../ui/kit';
import { navigate, useRoute } from '../ui/router';
import { errorText, useToast } from '../ui/toast';

export default function Receive() {
  const toast = useToast();
  const { query } = useRoute();
  const [code, setCode] = useState(() => query.get('d') ?? '');
  const [bundle, setBundle] = useState<TripBundle | null>(null);
  const [local, setLocal] = useState<Trip | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState('');

  // 共有データをアドレス欄・履歴に残さない
  useEffect(() => {
    if (query.get('d')) navigate('/receive', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!code) return;
    let alive = true;
    setErr('');
    decodePartner(code)
      .then(async (b) => {
        const mine = (await db.trips.get(b.trip.id)) ?? null;
        if (!alive) return;
        setBundle(b);
        setLocal(mine && mine.deleted !== 1 ? mine : null);
      })
      .catch((e) => alive && (setErr(errorText(e)), setBundle(null)));
    return () => {
      alive = false;
    };
  }, [code]);

  const accept = async () => {
    if (!bundle) return;
    setBusy(true);
    try {
      const s = await mergePartnerBundle(bundle);
      const parts = s.created ? ['旅行を追加しました'] : [`追加 ${s.added}`, `更新 ${s.updated}`, s.removed ? `削除 ${s.removed}` : '', s.kept ? `こちらの方が新しい ${s.kept}` : ''].filter(Boolean);
      toast.show(s.created ? `「${bundle.trip.name}」を受け取りました` : `変更をまとめました（${parts.join('・')}）`);
      navigate(`/t/${s.tripId}`, { replace: true });
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
      setBusy(false);
    }
  };

  const fromText = (text: string) => {
    const m = text.match(/[?&]d=([^&\s]+)/);
    setCode((m ? decodeURIComponent(m[1]) : text).trim());
  };

  const sum = bundle ? summarizeBundle(bundle) : null;
  return (
    <div className="screen no-tab receive">
      <NavBar title="旅行プランを受け取る" backLabel="旅行一覧" onBack={() => navigate('/')} />
      {bundle && sum ? (
        <>
          <section className="card receive-card">
            <div className="eyebrow">
              <Icon name="users" /> パートナーから届いた旅行プラン
            </div>
            <h2 className="ellipsis">{bundle.trip.name}</h2>
            <p className="caption">
              {bundle.trip.destination}
              {bundle.trip.startDate ? ` · ${fmtDateShort(bundle.trip.startDate)}〜${fmtDateShort(bundle.trip.endDate)}` : ''}
            </p>
            <div className="receive-stats">
              <span><b>{sum.plans}</b>予定</span>
              <span><b>{sum.bookings}</b>予約</span>
              <span><b>{sum.expenses}</b>支出</span>
              <span><b>{sum.packing}</b>持ち物・やること</span>
            </div>
            <p className="caption" style={{ marginTop: 8 }}>
              {local
                ? `この端末の「${local.name}」とまとめます。同じ項目は新しく更新された方が残り、相手が削除した項目は削除されます。`
                : 'この端末に新しい旅行として追加します。以後、送り合うたびに変更がまとまります。'}
              書類・添付ファイルは含まれていません。
            </p>
          </section>
          <button className="btn" onClick={accept} disabled={busy}>
            {busy ? <span className="spinner" /> : local ? '変更をまとめる' : 'この旅行を受け取る'}
          </button>
          <button className="btn secondary" style={{ marginTop: 8 }} onClick={() => navigate('/')}>
            受け取らない
          </button>
        </>
      ) : (
        <div className="form">
          {err && (
            <div className="banner danger" role="alert">
              <Icon name="alert" />
              <div className="grow">{err}</div>
            </div>
          )}
          {code && !err && <div className="card"><span className="spinner" /> 読み込み中…</div>}
          <p className="caption">パートナーから届いたリンクを開くと、ここに内容が表示されます。リンクが開けないときは、届いたファイルを選ぶか、リンクを貼り付けてください。</p>
          <Field label="届いたファイル（.tabi）" htmlFor="rcv-file">
            <input
              id="rcv-file"
              className="input"
              type="file"
              accept=".tabi,text/plain,application/octet-stream"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 8 * 1024 * 1024) return setErr('ファイルが大きすぎます');
                fromText(await f.text());
              }}
            />
          </Field>
          <Field label="リンクを貼り付け" htmlFor="rcv-paste">
            <textarea id="rcv-paste" className="textarea" rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="https://…#/receive?d=…" />
          </Field>
          <button className="btn" disabled={!paste.trim()} onClick={() => fromText(paste)}>
            読み込む
          </button>
        </div>
      )}
    </div>
  );
}
