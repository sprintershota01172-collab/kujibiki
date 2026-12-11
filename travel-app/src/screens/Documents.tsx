import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { addMonths, fmtDateShort, isValidDate } from '../lib/dateExtra';
import { validatePin } from '../lib/crypto';
import { db } from '../lib/db';
import { blankDoc } from '../lib/defaults';
import { checkFile, compressImage } from '../lib/files';
import { DOC_LABEL } from '../lib/labels';
import { createRecord, removeRecord, restoreRecord, updateRecord } from '../lib/repo';
import { DOC_TYPES, type DocType, type TravelDoc, type VaultEntry } from '../lib/types';
import { clean } from '../lib/validate';
import { deleteEntry, hasVault, isUnlocked, lock, readEntry, readFile, resetVault, saveEntry, setupVault, unlock, vaultStore, type VaultFields } from '../lib/vault';
import { AttachmentField, FileViewer } from '../ui/attachments';
import { Empty, Field, ToggleRow } from '../ui/form';
import { useTripRows } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { navigate, useRoute } from '../ui/router';
import { Sheet } from '../ui/Sheet';
import { errorText, useToast } from '../ui/toast';
import { MoreButton, SyncBadge, useTripCtx } from './TripShell';

function DocSheet({ doc, onClose }: { doc?: TravelDoc; onClose: () => void }) {
  const { trip, readOnly } = useTripCtx();
  const toast = useToast();
  const [d, setD] = useState(() => (doc ? { ...doc } : { ...blankDoc(trip.id) }));
  const [err, setErr] = useState('');
  const [viewing, setViewing] = useState<string | null>(null);
  const save = async () => {
    if (!d.title.trim()) return setErr('タイトルを入力してください');
    try {
      const f = { ...d, title: clean(d.title), memo: clean(d.memo, 4000) };
      if (doc) await updateRecord('docs', doc.id, f);
      else await createRecord('docs', f);
      onClose();
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    }
  };
  return (
    <Sheet title={doc ? doc.title : '書類を追加'} onClose={onClose} full action={!readOnly && <button className="text-btn bold" onClick={save}>保存</button>}>
      {doc && doc.attachmentIds.length > 0 && (
        <div className="stack" style={{ marginBottom: 16 }}>
          {doc.attachmentIds.map((id, i) => (
            <button key={id} className="btn secondary" onClick={() => setViewing(id)}>
              📄 ファイル{doc.attachmentIds.length > 1 ? ` ${i + 1}` : ''}を表示
            </button>
          ))}
        </div>
      )}
      <fieldset disabled={readOnly} className="form" style={{ border: 0, padding: 0, margin: 0 }}>
        <Field label="種類" htmlFor="dc-type">
          <select id="dc-type" className="select" value={d.type} onChange={(e) => setD({ ...d, type: e.target.value as DocType, title: d.title || DOC_LABEL[e.target.value as DocType].label })}>
            {DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_LABEL[t].emoji} {DOC_LABEL[t].label}</option>)}
          </select>
        </Field>
        <Field label="タイトル" error={err} htmlFor="dc-title">
          <input id="dc-title" className="input" value={d.title} maxLength={120} onChange={(e) => setD({ ...d, title: e.target.value })} />
        </Field>
        <Field label="ファイル（画像・PDF）" hint="共有中の旅行ではメンバー全員が閲覧できます。パスポートなどの個人情報は下の「暗号化保管庫」に保存してください。">
          <AttachmentField tripId={trip.id} ids={d.attachmentIds} readOnly={readOnly} onChange={(ids) => setD({ ...d, attachmentIds: ids })} />
        </Field>
        <div className="list">
          <ToggleRow label="すぐ見る書類に表示" sub="ダッシュボードからワンタップで開けます" checked={d.pinned} onChange={(v) => setD({ ...d, pinned: v })} />
        </div>
        <Field label="メモ" htmlFor="dc-memo">
          <textarea id="dc-memo" className="textarea" value={d.memo} maxLength={4000} onChange={(e) => setD({ ...d, memo: e.target.value })} />
        </Field>
        {!readOnly && <button type="button" className="btn" onClick={save}>保存</button>}
        {doc && !readOnly && (
          <button type="button" className="btn danger" onClick={async () => { await removeRecord('docs', doc.id); onClose(); toast.show('書類を削除しました', { action: { label: '元に戻す', run: () => void restoreRecord('docs', doc.id) } }); }}>
            <Icon name="trash" /> 削除
          </button>
        )}
      </fieldset>
      {viewing && <FileViewer id={viewing} onClose={() => setViewing(null)} />}
    </Sheet>
  );
}

const VAULT_KINDS: Record<VaultEntry['kind'], { label: string; emoji: string; fields: [string, string, string?][] }> = {
  passport: {
    label: 'パスポート',
    emoji: '🛂',
    fields: [['name', '氏名（ローマ字）'], ['number', '旅券番号'], ['nationality', '国籍'], ['birth', '生年月日', 'date'], ['issued', '発行年月日', 'date'], ['expiry', '有効期間満了日', 'date'], ['note', 'メモ']],
  },
  insurance: {
    label: '海外旅行保険',
    emoji: '🛡️',
    fields: [['company', '保険会社'], ['policy', '証券番号'], ['emergency', '緊急連絡先（電話）'], ['coverage', '補償内容'], ['note', 'メモ']],
  },
  card: {
    label: 'カード紛失時の連絡先',
    emoji: '💳',
    fields: [['issuer', 'カード会社'], ['last4', '下4桁（全番号は保存しないでください）'], ['phone', '紛失・盗難の連絡先'], ['note', 'メモ']],
  },
  other: { label: 'その他の重要情報', emoji: '🔐', fields: [['title', 'タイトル'], ['note', '内容']] },
};

function PinSheet({ mode, onClose }: { mode: 'setup' | 'unlock'; onClose: () => void }) {
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (mode === 'setup') {
      const v = validatePin(pin);
      if (v) return setErr(v);
      if (pin !== pin2) return setErr('確認用のPINが一致しません');
      setBusy(true);
      await setupVault(pin);
      onClose();
    } else {
      setBusy(true);
      const ok = await unlock(pin);
      setBusy(false);
      if (!ok) {
        setPin('');
        return setErr('PINが違います');
      }
      onClose();
    }
  };
  return (
    <Sheet title={mode === 'setup' ? '保管庫のPINを設定' : 'ロックを解除'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {mode === 'setup' && (
          <div className="banner info">
            <span>🔐</span>
            <div className="grow">パスポート情報などをこのPINで暗号化（AES-256）し、<b style={{ display: 'inline' }}>この端末の中だけ</b>に保存します。クラウドには送信されません。PINを忘れると復元できません。</div>
          </div>
        )}
        <Field label="PIN（6文字以上）" error={err} htmlFor="pin1">
          <input id="pin1" className="input" type="password" inputMode="numeric" autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
        </Field>
        {mode === 'setup' && (
          <Field label="PIN（確認）" htmlFor="pin2">
            <input id="pin2" className="input" type="password" inputMode="numeric" autoComplete="new-password" value={pin2} onChange={(e) => setPin2(e.target.value)} />
          </Field>
        )}
        <button className="btn" type="submit" disabled={busy || !pin}>
          {busy ? <span className="spinner" /> : mode === 'setup' ? '設定する' : '解除'}
        </button>
        {mode === 'unlock' && (
          <button
            type="button"
            className="text-btn danger"
            onClick={async () => {
              if (!window.confirm('PINを忘れた場合は保管庫を初期化するしかありません。暗号化されたデータはすべて削除されます。よろしいですか？')) return;
              await resetVault();
              toast.show('保管庫を初期化しました');
              onClose();
            }}
          >
            PINを忘れた場合（初期化）
          </button>
        )}
      </form>
    </Sheet>
  );
}

function VaultEntrySheet({ id, kind, onClose }: { id?: string; kind: VaultEntry['kind']; onClose: () => void }) {
  const { trip } = useTripCtx();
  const toast = useToast();
  const [fields, setFields] = useState<VaultFields>({});
  const [file, setFile] = useState<File | null>(null);
  const [hasFile, setHasFile] = useState(false);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!id);
  const [shared, setShared] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const def = VAULT_KINDS[kind];

  useEffect(() => {
    if (!id) return;
    let url: string | null = null;
    (async () => {
      try {
        const r = await readEntry(id);
        setFields(r.fields);
        setShared(r.entry.tripId === null);
        setHasFile(!!r.entry.fileCt);
        const b = await readFile(id);
        if (b) {
          url = URL.createObjectURL(b);
          setFileUrl(url);
        }
        setLoaded(true);
      } catch (e) {
        toast.show(errorText(e), { kind: 'error' });
        onClose();
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const save = async () => {
    try {
      const clean2: VaultFields = {};
      for (const [k] of def.fields) if (fields[k]) clean2[k] = clean(fields[k], 1000);
      if (kind === 'card' && clean2.last4 && !/^\d{4}$/.test(clean2.last4)) return toast.show('下4桁は数字4桁で入力してください', { kind: 'error' });
      let blob: Blob | null = null;
      if (file) {
        checkFile(file);
        blob = await compressImage(file);
      }
      const label = kind === 'other' ? clean2.title || def.label : def.label + (kind === 'passport' && clean2.name ? `（${clean2.name.split(' ')[0]}）` : '');
      await saveEntry({ id, tripId: shared ? null : trip.id, kind, label, fields: clean2, file: blob, keepFile: hasFile && !blob });
      toast.show('暗号化して保存しました');
      onClose();
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    }
  };

  const expiry = fields.expiry;
  const sixMonths = trip.endDate && isValidDate(trip.endDate) ? addMonths(trip.endDate, 6) : '';
  return (
    <Sheet title={`${def.emoji} ${def.label}`} onClose={onClose} full action={<button className="text-btn bold" onClick={save}>保存</button>}>
      {!loaded ? (
        <span className="spinner" />
      ) : (
        <div className="form">
          {kind === 'passport' && expiry && isValidDate(expiry) && sixMonths && expiry < sixMonths && (
            <div className="banner danger">
              <span>⚠️</span>
              <div className="grow">有効期限（{fmtDateShort(expiry)}）が帰国日から6か月未満です。渡航先の入国条件を確認してください。</div>
            </div>
          )}
          {def.fields.map(([k, label, type]) => (
            <Field key={k} label={label} htmlFor={`v-${k}`}>
              {k === 'note' || k === 'coverage' ? (
                <textarea id={`v-${k}`} className="textarea" value={fields[k] ?? ''} maxLength={1000} onChange={(e) => setFields({ ...fields, [k]: e.target.value })} />
              ) : (
                <input id={`v-${k}`} className="input" type={type ?? 'text'} autoComplete="off" value={fields[k] ?? ''} maxLength={k === 'last4' ? 4 : 200} onChange={(e) => setFields({ ...fields, [k]: e.target.value })} />
              )}
            </Field>
          ))}
          <Field label="画像（暗号化して保存）">
            <div className="thumbs">
              {fileUrl && !file && <a className="thumb" href={fileUrl} target="_blank" rel="noopener noreferrer" style={{ backgroundImage: `url(${fileUrl})` }} aria-label="画像を表示" />}
              {file && <div className="thumb">{file.name.slice(0, 10)}</div>}
              <button type="button" className="thumb add" onClick={() => input.current?.click()} aria-label="画像を選択">+</button>
              {(hasFile || file) && <button type="button" className="text-btn danger" onClick={() => { setFile(null); setHasFile(false); setFileUrl(null); }}>画像を削除</button>}
            </div>
            <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
          </Field>
          <div className="list">
            <ToggleRow label="すべての旅行で使う" sub="オフにするとこの旅行でのみ表示" checked={shared} onChange={setShared} />
          </div>
          <button className="btn" onClick={save}>暗号化して保存</button>
          {id && (
            <button className="btn danger" onClick={async () => { if (!window.confirm('削除しますか？元に戻せません。')) return; await deleteEntry(id); onClose(); }}>
              <Icon name="trash" /> 削除
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}

function Vault() {
  const { trip } = useTripCtx();
  useSyncExternalStore(vaultStore.subscribe, vaultStore.version);
  const exists = useLiveQuery(hasVault, [vaultStore.version()]);
  const entries = useLiveQuery(() => db.vault.filter((e) => e.tripId === null || e.tripId === trip.id).toArray(), [trip.id]) ?? [];
  const [pin, setPin] = useState<'setup' | 'unlock' | null>(null);
  const [open, setOpen] = useState<{ id?: string; kind: VaultEntry['kind'] } | null>(null);
  const [adding, setAdding] = useState(false);
  const unlocked = isUnlocked();
  return (
    <>
      <div className="section-title">
        🔐 暗号化保管庫
        {unlocked && <button onClick={lock}>ロック</button>}
      </div>
      <div className="list">
        {!exists ? (
          <button className="row indent" onClick={() => setPin('setup')}>
            <span className="row-icon" style={{ background: '#1c1c1e' }}><Icon name="lock" /></span>
            <div className="grow">
              <div className="label">PINを設定して使い始める</div>
              <div className="sub">パスポート・保険証券などを暗号化して端末内に保存</div>
            </div>
            <span className="chev"><Icon name="chev" /></span>
          </button>
        ) : !unlocked ? (
          <button className="row indent" onClick={() => setPin('unlock')}>
            <span className="row-icon" style={{ background: '#1c1c1e' }}><Icon name="lock" /></span>
            <div className="grow">
              <div className="label">ロック中（{entries.length}件）</div>
              <div className="sub">タップしてPINで解除</div>
            </div>
            <span className="chev"><Icon name="chev" /></span>
          </button>
        ) : (
          <>
            {entries.map((e) => (
              <button key={e.id} className="row indent" onClick={() => setOpen({ id: e.id, kind: e.kind })}>
                <span className="row-icon" style={{ background: 'var(--fill2)' }}>{VAULT_KINDS[e.kind].emoji}</span>
                <div className="grow">
                  <div className="label">{e.label}</div>
                  <div className="sub">{e.tripId ? 'この旅行のみ' : 'すべての旅行'}{e.fileCt ? ' · 画像あり' : ''}</div>
                </div>
                <span className="chev"><Icon name="chev" /></span>
              </button>
            ))}
            <button className="row" onClick={() => setAdding(true)} style={{ color: 'var(--accent)' }}>
              <Icon name="plus" size={20} /> <span className="label">重要情報を追加</span>
            </button>
          </>
        )}
      </div>
      <p className="list-footer">保管庫のデータは暗号化され、この端末だけに保存されます（共有・同期・書き出しの対象外）。5分操作がないか、アプリを閉じると自動でロックされます。</p>
      {pin && <PinSheet mode={pin} onClose={() => setPin(null)} />}
      {adding && (
        <Sheet title="追加する情報" onClose={() => setAdding(false)}>
          <div className="list">
            {(Object.keys(VAULT_KINDS) as VaultEntry['kind'][]).map((k) => (
              <button key={k} className="row indent" onClick={() => { setAdding(false); setOpen({ kind: k }); }}>
                <span className="row-icon" style={{ background: 'var(--fill2)' }}>{VAULT_KINDS[k].emoji}</span>
                <div className="grow label">{VAULT_KINDS[k].label}</div>
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {open && unlocked && <VaultEntrySheet id={open.id} kind={open.kind} onClose={() => setOpen(null)} />}
    </>
  );
}

export default function Documents() {
  const { trip, readOnly } = useTripCtx();
  const { query } = useRoute();
  const docs = useTripRows('docs', trip.id) ?? [];
  const [open, setOpen] = useState<TravelDoc | 'new' | null>(null);
  const [view, setView] = useState<string | null>(null);
  const openId = query.get('open');

  useEffect(() => {
    if (!openId) return;
    const d = docs.find((x) => x.id === openId);
    if (d) {
      if (d.attachmentIds.length === 1) setView(d.attachmentIds[0]);
      else setOpen(d);
      navigate(`/t/${trip.id}/docs`, { replace: true });
    }
  }, [openId, docs, trip.id]);

  const sorted = [...docs].sort((a, b) => Number(b.pinned) - Number(a.pinned) || DOC_TYPES.indexOf(a.type) - DOC_TYPES.indexOf(b.type));
  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" aria-label="概要へ" onClick={() => navigate(`/t/${trip.id}`)}>
          <Icon name="back" />
        </button>
        <div className="title-sm">書類</div>
        <SyncBadge />
        <MoreButton />
      </div>
      <div className="section-title">
        🗂️ 旅行書類 {!readOnly && <button onClick={() => setOpen('new')}>追加</button>}
      </div>
      {sorted.length === 0 ? (
        <div className="card">
          <Empty emoji="🗂️" title="書類はまだありません" text="eチケット・予約確認書・保険・入国書類などを保存して、旅行中すぐに表示できます。">
            {!readOnly && <button className="btn" onClick={() => setOpen('new')}><Icon name="plus" /> 書類を追加</button>}
          </Empty>
        </div>
      ) : (
        <div className="list">
          {sorted.map((d) => (
            <div key={d.id} className="row indent">
              <span className="row-icon" style={{ background: 'var(--fill2)' }}>{DOC_LABEL[d.type].emoji}</span>
              <button className="grow" style={{ textAlign: 'left', minHeight: 44 }} onClick={() => setOpen(d)}>
                <div className="label ellipsis">{d.pinned && '📌 '}{d.title}</div>
                <div className="sub">{DOC_LABEL[d.type].label} · ファイル{d.attachmentIds.length}件</div>
              </button>
              {d.attachmentIds.length > 0 && (
                <button className="btn small secondary" onClick={() => setView(d.attachmentIds[0])}>表示</button>
              )}
            </div>
          ))}
        </div>
      )}
      <Vault />
      {open && <DocSheet doc={open === 'new' ? undefined : open} onClose={() => setOpen(null)} />}
      {view && <FileViewer id={view} onClose={() => setView(null)} />}
    </div>
  );
}
