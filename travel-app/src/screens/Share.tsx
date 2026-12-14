import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { cloudEnabled } from '../lib/config';
import { db } from '../lib/db';
import { shareOrDownload } from '../lib/files';
import { fmtDateTime } from '../lib/dates';
import { removeRecord, restoreRecord, updateRecord } from '../lib/repo';
import type { Member } from '../lib/sync/cloud';
import { getSyncStatus, startSharing, stopSharingLocal, subscribeSync, syncNow, syncVersion } from '../lib/sync/manager';
import { exportTrip } from '../lib/transfer';
import { buildPartnerBundle, encodePartner, MAX_LINK } from '../lib/partner';
import { getKV, setKV } from '../lib/db';
import { navigate } from '../ui/router';
import { exportOpenJson } from '../lib/openExport';
import type { ConflictLog, Role } from '../lib/types';
import { Empty, Field, Segmented } from '../ui/form';
import { Icon } from '../ui/Icon';
import { LoginForm, useSession } from '../ui/session';
import { Sheet } from '../ui/Sheet';
import { errorText, useToast } from '../ui/toast';
import { openTripEdit, ScreenWrap, useTripCtx } from './TripShell';
import { Glyph } from '../ui/kit';

const ROLE_LABEL: Record<Role, string> = { owner: 'オーナー', editor: '編集できる', viewer: '閲覧のみ' };
const TABLE_LABEL: Record<string, string> = { trips: '旅行', plans: '予定', flights: 'フライト', hotels: 'ホテル', expenses: '支出', packing: '持ち物', tasks: 'やること', docs: '書類', journal: '記録', attachments: 'ファイル' };

function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '（空）';
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 120);
  return String(v).slice(0, 120);
}

function Conflicts() {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const list = useLiveQuery(() => db.conflicts.where('tripId').equals(trip.id).reverse().sortBy('at'), [trip.id]) ?? [];
  if (list.length === 0) return null;
  const restore = async (c: ConflictLog) => {
    try {
      if (c.reason === 'both-edited') {
        await updateRecord(c.table, c.recordId, { [c.field]: c.discarded } as never);
        toast.show('別の値に戻しました');
      } else {
        await removeRecord(c.table, c.recordId);
        toast.show('削除しました', { action: { label: '元に戻す', run: () => void restoreRecord(c.table, c.recordId) } });
      }
      await db.conflicts.delete(c.id);
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    }
  };
  return (
    <>
      <div className="section-title">
        <span>同時編集の記録（{list.length}）</span>
        <button onClick={() => void db.conflicts.where('tripId').equals(trip.id).delete()}>すべて確認済み</button>
      </div>
      <div className="list">
        {list.map((c) => (
          <div key={c.id} className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <div className="label">{TABLE_LABEL[c.table] ?? c.table}{c.reason === 'both-edited' ? `・${c.field}` : ''}</div>
              <div className="sub">
                {c.reason === 'both-edited' ? '同じ項目が同時に編集されました' : c.reason === 'remote-deleted' ? '他の人が削除した項目をこの端末で編集していたため、削除せずに残しました' : 'この端末で削除した項目が他の人に編集されていたため、残しました'}
              </div>
              {c.reason === 'both-edited' && <div className="sub">採用: {show(c.kept)} ／ 保存された別の値: {show(c.discarded)}</div>}
              <div className="caption">{fmtDateTime(c.at)}</div>
            </div>
            <div className="stack" style={{ gap: 6 }}>
              {!readOnly && c.table !== 'trips' && (
                <button className="btn small secondary" onClick={() => restore(c)}>{c.reason === 'both-edited' ? '別の値に戻す' : 'やはり削除'}</button>
              )}
              {!readOnly && c.table === 'trips' && c.reason === 'both-edited' && <button className="btn small secondary" onClick={() => restore(c)}>別の値に戻す</button>}
              <button className="btn small secondary" onClick={() => void db.conflicts.delete(c.id)}>確認済み</button>
            </div>
          </div>
        ))}
      </div>
      <p className="list-footer">同時に編集された場合もデータは自動では捨てられず、ここに記録されます。</p>
    </>
  );
}

function InviteSheet({ onClose }: { onClose: () => void }) {
  const { trip } = useTripCtx();
  const toast = useToast();
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [email, setEmail] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const m = email.trim();
      if (m && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) throw new Error('メールアドレスの形式が正しくありません');
      const { createInvite } = await import('../lib/sync/cloud');
      const token = await createInvite(trip.id, role, m || null);
      setLink(`${location.origin}${location.pathname}#/join/${token}`);
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const text = `「${trip.name}」の旅行プランに招待します。リンクを開いて参加してください（14日間有効）`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'タビ 旅行への招待', text, url: link });
        return;
      } catch {
        /* キャンセル */
      }
    }
    await navigator.clipboard?.writeText(`${text}\n${link}`);
    toast.show('招待リンクをコピーしました');
  };
  return (
    <Sheet title="メンバーを招待" onClose={onClose}>
      {!link ? (
        <div className="form">
          <Field label="権限">
            <Segmented value={role} onChange={setRole} options={[{ value: 'editor', label: '編集できる' }, { value: 'viewer', label: '閲覧のみ' }]} />
          </Field>
          <Field label="相手のメールアドレス（任意）" hint="入力すると、そのメールでログインした人だけが参加できます。" htmlFor="inv-email">
            <input id="inv-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <button className="btn" onClick={create} disabled={busy}>{busy ? <span className="spinner" /> : '招待リンクを作成'}</button>
        </div>
      ) : (
        <div className="form">
          <div className="banner ok"><Icon name="checkcircle" /><div className="grow">招待リンクを作成しました（14日間・1回限り有効）。LINEやメールで送ってください。</div></div>
          <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="招待リンク" />
          <button className="btn" onClick={send}><Icon name="share" /> 送る</button>
          <button className="btn secondary" onClick={async () => { await navigator.clipboard?.writeText(link); toast.show('コピーしました'); }}><Icon name="copy" /> コピー</button>
        </div>
      )}
    </Sheet>
  );
}

function Members() {
  const { trip } = useTripCtx();
  const toast = useToast();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [err, setErr] = useState('');
  const [invite, setInvite] = useState(false);
  const isOwner = trip._role === 'owner';
  const load = async () => {
    try {
      const { listMembers } = await import('../lib/sync/cloud');
      setMembers(await listMembers(trip.id));
      setErr('');
    } catch (e) {
      setErr(errorText(e));
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);
  const change = async (m: Member, role: 'editor' | 'viewer' | 'remove') => {
    try {
      const cloud = await import('../lib/sync/cloud');
      if (role === 'remove') {
        if (!window.confirm(`${m.display_name || m.email} をこの旅行から外しますか？`)) return;
        await cloud.removeMember(trip.id, m.user_id);
      } else await cloud.setMemberRole(trip.id, m.user_id, role);
      await load();
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    }
  };
  return (
    <>
      <div className="section-title">
        <span>メンバー</span>
        {isOwner && <button onClick={() => setInvite(true)}>招待</button>}
      </div>
      <div className="list">
        {err && <div className="row"><span className="sub" style={{ color: 'var(--danger)' }}>{err}</span><button className="btn small secondary" onClick={load}>再読み込み</button></div>}
        {!members && !err && <div className="row"><span className="spinner" /></div>}
        {members?.map((m) => (
          <div key={m.user_id} className="row">
            <span className="avatar" style={{ background: 'var(--text3)' }}>{(m.display_name || m.email).slice(0, 1).toUpperCase()}</span>
            <div className="grow">
              <div className="label">{m.display_name || m.email.split('@')[0]}</div>
              <div className="sub">{m.email}</div>
            </div>
            {isOwner && m.role !== 'owner' ? (
              <select className="select" style={{ width: 'auto', minHeight: 34, fontSize: 14, padding: '6px 30px 6px 10px' }} value={m.role} aria-label="権限" onChange={(e) => change(m, e.target.value as 'editor' | 'viewer' | 'remove')}>
                <option value="editor">編集できる</option>
                <option value="viewer">閲覧のみ</option>
                <option value="remove">外す</option>
              </select>
            ) : (
              <span className="badge">{ROLE_LABEL[m.role]}</span>
            )}
          </div>
        ))}
        {isOwner && (
          <button className="row" style={{ color: 'var(--accent)' }} onClick={() => setInvite(true)}>
            <Icon name="plus" size={20} /> <span className="label" style={{ color: 'var(--accent)' }}>メンバーを招待</span>
          </button>
        )}
      </div>
      {invite && <InviteSheet onClose={() => setInvite(false)} />}
    </>
  );
}

function CloudSection() {
  const { trip } = useTripCtx();
  const toast = useToast();
  const { session, loading } = useSession();
  useSyncExternalStore(subscribeSync, syncVersion);
  const [busy, setBusy] = useState(false);
  const status = getSyncStatus(trip.id);

  if (!cloudEnabled) return <div style={{ marginTop: 8 }}><LoginForm /></div>;
  if (loading) return <div className="card"><span className="spinner" /></div>;
  if (!session)
    return (
      <div className="card">
        <b>ログインして共有</b>
        <p className="caption" style={{ margin: '4px 0 12px' }}>同行者とリアルタイムで予定・支出・持ち物を共同編集できます。</p>
        <LoginForm />
      </div>
    );

  if (trip._shared !== 1)
    return (
      <div className="card">
        <b>この旅行はまだこの端末だけに保存されています</b>
        <p className="caption" style={{ margin: '4px 0 12px' }}>共有を始めるとクラウドに保存され、招待した人と共同編集できます（{session.user.email} としてログイン中）。</p>
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await startSharing(trip.id);
              toast.show('共有を開始しました。メンバーを招待しましょう');
            } catch (e) {
              toast.show(errorText(e), { kind: 'error' });
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <span className="spinner" /> : <><Icon name="cloud" /> 共有を開始</>}
        </button>
      </div>
    );

  const stateText: Record<string, string> = { idle: '同期済み', syncing: '同期中…', error: '同期エラー', offline: 'オフライン（復帰後に自動で送信）', 'signed-out': '未ログイン' };
  return (
    <>
      <Members />
      <div className="section-title">同期</div>
      <div className="list">
        <div className="row">
          <span className={`dot-status ${status.state === 'idle' ? 'ok' : status.state === 'error' ? 'danger' : status.state === 'syncing' ? 'accent' : 'warn'}`} />
          <div className="grow">
            <div className="label">{stateText[status.state]}</div>
            <div className="sub">
              {status.lastSync ? `最終同期 ${fmtDateTime(status.lastSync)}` : 'まだ同期していません'}
              {status.pending > 0 && ` · 未送信 ${status.pending}件`}
            </div>
            {status.error && <div className="sub" style={{ color: 'var(--danger)' }}>{status.error}</div>}
          </div>
          <button className="btn small secondary" disabled={status.state === 'syncing'} onClick={() => void syncNow(trip.id)}>
            <Icon name="sync" size={16} /> 今すぐ同期
          </button>
        </div>
        <div className="row">
          <div className="grow">
            <div className="label">あなたの権限</div>
            <div className="sub">{ROLE_LABEL[trip._role ?? 'owner']}</div>
          </div>
        </div>
        <button
          className="row danger"
          onClick={async () => {
            if (!window.confirm('この端末での同期を停止しますか？（データはこの端末に残り、クラウド上の旅行やほかのメンバーには影響しません）')) return;
            await stopSharingLocal(trip.id);
          }}
        >
          <span className="label">この端末で同期を停止</span>
        </button>
      </div>
    </>
  );
}

/** クラウドなしで、リンク（またはファイル）を送り合って同じ旅行プランを持つ */
function PartnerSection() {
  const { trip } = useTripCtx();
  const toast = useToast();
  const [busy, setBusy] = useState<'' | 'link' | 'file'>('');
  const sentAt = useLiveQuery(() => getKV<number>(`partnerSent:${trip.id}`, 0), [trip.id]) ?? 0;
  const safe = trip.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'trip';
  const make = async () => encodePartner(await buildPartnerBundle(trip.id));
  const sendFile = async (code?: string) => {
    const r = await shareOrDownload(new Blob([code ?? (await make())], { type: 'text/plain' }), `${safe}.tabi`);
    if (r !== 'cancelled') {
      await setKV(`partnerSent:${trip.id}`, Date.now());
      toast.show('旅行プランのファイルを用意しました');
    }
  };
  const sendLink = async () => {
    setBusy('link');
    try {
      const code = await make();
      const url = `${location.origin}${location.pathname}#/receive?d=${code}`;
      if (url.length > MAX_LINK) {
        toast.show('データが多いのでファイルで送ります');
        await sendFile(code);
        return;
      }
      const text = `「${trip.name}」の旅行プランを送ります。タビで開いてください。`;
      let done = false;
      if (navigator.share) {
        try {
          await navigator.share({ title: 'タビ 旅行プラン', text, url });
          done = true;
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
        }
      }
      if (!done) {
        await navigator.clipboard?.writeText(url);
        toast.show('共有リンクをコピーしました。LINEなどに貼り付けて送ってください');
      }
      await setKV(`partnerSent:${trip.id}`, Date.now());
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <div className="section-title">
        <span>パートナーと共有</span>
        {sentAt > 0 && <small>前回送った: {fmtDateTime(sentAt)}</small>}
      </div>
      <div className="card partner-card">
        <p className="caption" style={{ margin: '0 0 10px' }}>
          リンクを送るだけで、相手の端末にこの旅行が入ります。相手が予定を直して送り返すと、届いたリンクを開くだけで<b>新しく更新された方が自動でまとまります</b>（削除も反映）。アカウント登録は不要で、データはどこのサーバーにも保存されません。
        </p>
        <div className="partner-actions">
          <button className="btn" onClick={sendLink} disabled={!!busy}>
            {busy === 'link' ? <span className="spinner" /> : <><Icon name="link" /> リンクで送る</>}
          </button>
          <button
            className="btn secondary"
            disabled={!!busy}
            onClick={async () => {
              setBusy('file');
              try {
                await sendFile();
              } catch (e) {
                toast.show(errorText(e), { kind: 'error' });
              } finally {
                setBusy('');
              }
            }}
          >
            {busy === 'file' ? <span className="spinner" /> : <><Icon name="share" /> ファイルで送る</>}
          </button>
        </div>
        <button className="link-btn" style={{ marginTop: 6 }} onClick={() => navigate('/receive')}>
          <Icon name="download" /> 届いたリンク・ファイルを受け取る
        </button>
        <p className="caption faint" style={{ margin: '6px 0 0' }}>
          パスポートなどの書類・添付ファイルは送りません。予約番号は含まれるので、信頼できる相手にだけ送ってください。ホーム画面に追加したアプリで使っている場合は、届いたリンクをコピーして「受け取る」に貼り付けると、アプリの方に入ります。
        </p>
      </div>
    </>
  );
}

export default function Share({ embedded = false }: { embedded?: boolean }) {
  const { trip } = useTripCtx();
  const toast = useToast();
  return (
    <ScreenWrap embedded={embedded} title="パートナーと共有">

      <div className="section-title" style={{ marginTop: 8 }}>
        <span>旅のメンバー</span>
        <button onClick={openTripEdit}>編集</button>
      </div>
      <div className="card">
        {trip.travelers.length === 0 ? (
          <Empty icon="users" title="メンバーが未登録です" text="割り勘・精算や持ち物の担当に使います。" />
        ) : (
          <div className="hstack wrap" style={{ gap: 8 }}>
            {trip.travelers.map((t) => (
              <span key={t.id} className="person-chip">
                <span className="avatar sm" style={{ background: t.color }}>{t.name.slice(0, 1)}</span>
                {t.name}
              </span>
            ))}
          </div>
        )}
        <p className="caption" style={{ margin: '10px 0 0' }}>アプリのアカウントを持っていない同行者も登録できます。</p>
      </div>

      <PartnerSection />

      <div className="section-title">クラウド共有（リアルタイム）</div>
      <CloudSection />
      <Conflicts />

      <div className="section-title">ファイルで共有・バックアップ</div>
      <div className="list">
        <button
          className="row indent"
          onClick={async () => {
            try {
              const blob = await exportTrip(trip.id);
              const safe = trip.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'trip';
              const r = await shareOrDownload(blob, `${safe}.tabi.json`);
              if (r !== 'cancelled') toast.show('書き出しました');
            } catch (e) {
              toast.show(errorText(e), { kind: 'error' });
            }
          }}
        >
          <Glyph icon="download" color="#5652D6" />
          <div className="grow">
            <div className="label">旅行を書き出す</div>
            <div className="sub">予定・予約・支出・写真を1つのファイルに（暗号化保管庫は含みません）</div>
          </div>
        </button>
        <button
          className="row indent"
          onClick={async () => {
            try {
              const blob = await exportOpenJson(trip.id);
              const safe = trip.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'trip';
              const r = await shareOrDownload(blob, `${safe}.trip.json`);
              if (r !== 'cancelled') toast.show('連携用データを書き出しました');
            } catch (e) {
              toast.show(errorText(e), { kind: 'error' });
            }
          }}
        >
          <Glyph icon="share" />
          <div className="grow">
            <div className="label">連携用データ（JSON）を書き出す</div>
            <div className="sub">フライト・宿泊・予定・支払い・やること・書類の対応関係を、外部のAIや旅行サービスが読める形式で（ファイル本体・保管庫は含みません）</div>
          </div>
        </button>
      </div>
      <p className="list-footer">書き出したファイルは「設定 → 旅行ファイルを読み込む」から取り込めます。予約番号などが含まれるため、信頼できる相手にだけ送ってください。</p>
    </ScreenWrap>
  );
}
