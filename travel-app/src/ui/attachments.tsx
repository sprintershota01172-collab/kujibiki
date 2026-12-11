import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cloudEnabled } from '../lib/config';
import { db } from '../lib/db';
import { ACCEPT_ATTR, addAttachments, shareOrDownload } from '../lib/files';
import type { ID } from '../lib/types';
import { useRecord } from './hooks';
import { Icon } from './Icon';
import { errorText, useToast } from './toast';

const urlCache = new Map<ID, string>();

/** 添付ファイルの表示用URL。端末にない場合は共有旅行ならクラウドから取得 */
export function useAttachmentUrl(id: ID | null | undefined): { url: string | null; mime: string; name: string; missing: boolean } {
  const att = useRecord('attachments', id);
  const [url, setUrl] = useState<string | null>(id ? (urlCache.get(id) ?? null) : null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!id || !att) return;
    if (urlCache.has(id)) {
      setUrl(urlCache.get(id)!);
      return;
    }
    let alive = true;
    (async () => {
      let row = await db.blobs.get(id);
      if (!row && cloudEnabled) {
        const trip = await db.trips.get(att.tripId);
        if (trip?._shared === 1) {
          const { downloadBlob } = await import('../lib/sync/cloud');
          const blob = await downloadBlob(att.tripId, id).catch(() => null);
          if (blob) {
            row = { id, blob };
            await db.blobs.put(row);
            await db.attachments.update(id, { _uploaded: 1 });
          }
        }
      }
      if (!alive) return;
      if (!row) {
        setMissing(true);
        return;
      }
      const u = URL.createObjectURL(row.blob);
      urlCache.set(id, u);
      setUrl(u);
    })();
    return () => {
      alive = false;
    };
  }, [id, att]);
  return { url, mime: att?.mime ?? '', name: att?.name ?? '', missing };
}

export function Thumb({ id, onOpen, onRemove }: { id: ID; onOpen?: () => void; onRemove?: () => void }) {
  const { url, mime, name, missing } = useAttachmentUrl(id);
  const isImg = mime.startsWith('image/');
  return (
    <div className="thumb" style={isImg && url ? { backgroundImage: `url(${url})` } : undefined}>
      <button type="button" style={{ position: 'absolute', inset: 0 }} aria-label={`${name}を開く`} onClick={onOpen} />
      {!isImg && <span className="pdf">{missing ? '未同期' : `PDF\n${name.slice(0, 14)}`}</span>}
      {isImg && missing && <span className="pdf">未同期</span>}
      {onRemove && (
        <button type="button" className="x" aria-label={`${name}を削除`} onClick={onRemove}>
          ×
        </button>
      )}
    </div>
  );
}

export function FileViewer({ id, onClose }: { id: ID; onClose: () => void }) {
  const { url, mime, name } = useAttachmentUrl(id);
  const toast = useToast();
  return createPortal(
    <div className="viewer" role="dialog" aria-modal="true" aria-label={name}>
      <header>
        <button className="text-btn" style={{ color: '#fff' }} onClick={onClose}>
          閉じる
        </button>
        <span className="name">{name}</span>
        <button
          className="icon-btn"
          style={{ color: '#fff' }}
          aria-label="共有・保存"
          onClick={async () => {
            const row = await db.blobs.get(id);
            if (!row) return toast.show('ファイルがこの端末にありません', { kind: 'error' });
            await shareOrDownload(row.blob, name);
          }}
        >
          <Icon name="share" />
        </button>
      </header>
      <div className="content">
        {!url ? <span className="spinner" /> : mime === 'application/pdf' ? <iframe src={url} title={name} /> : <img src={url} alt={name} />}
      </div>
    </div>,
    document.body,
  );
}

/** 添付ファイルの一覧＋追加ボタン */
export function AttachmentField({ tripId, ids, onChange, accept = ACCEPT_ATTR, readOnly, label = '追加' }: { tripId: ID; ids: ID[]; onChange: (ids: ID[]) => void; accept?: string; readOnly?: boolean; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState<ID | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <div className="thumbs">
      {ids.map((id) => (
        <Thumb key={id} id={id} onOpen={() => setViewing(id)} onRemove={readOnly ? undefined : () => onChange(ids.filter((x) => x !== id))} />
      ))}
      {!readOnly && (
        <button type="button" className="thumb add" aria-label={`ファイルを${label}`} disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <span className="spinner" /> : '+'}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple
        hidden
        onChange={async (e) => {
          const files = e.target.files;
          if (!files?.length) return;
          setBusy(true);
          try {
            const r = await addAttachments(tripId, files);
            if (r.ids.length) onChange([...ids, ...r.ids]);
            if (r.errors.length) toast.show(r.errors.join(' / '), { kind: 'error', ms: 5000 });
          } catch (err) {
            toast.show(errorText(err), { kind: 'error' });
          } finally {
            setBusy(false);
            e.target.value = '';
          }
        }}
      />
      {viewing && <FileViewer id={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
