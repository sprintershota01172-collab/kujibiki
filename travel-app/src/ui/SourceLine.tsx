/** 資料から自動登録したレコードの出どころ表示（原本を開く・要確認の項目・確認済みにする） */
import { useState } from 'react';
import { updateRecord } from '../lib/repo';
import type { ID, Provenance, SyncTable } from '../lib/types';
import { FileViewer } from './attachments';
import { useRecord } from './hooks';
import { Icon } from './Icon';

const LABEL: Record<string, string> = {
  flightNo: '便名', airline: '航空会社', fromCode: '出発空港', toCode: '到着空港', depDate: '出発日', depTime: '出発時刻', arrDate: '到着日', arrTime: '到着時刻', depTz: '出発地の時間帯', arrTz: '到着地の時間帯',
  depTerminal: 'ターミナル', arrTerminal: 'ターミナル', seat: '座席', cabin: 'クラス', baggage: '手荷物', bookingRef: '予約番号', price: '料金', cost: '料金', currency: '通貨', amount: '金額',
  name: '名称', title: '名称', address: '住所', checkInDate: 'チェックイン日', checkInTime: 'チェックイン時刻', checkOutDate: 'チェックアウト日', checkOutTime: 'チェックアウト時刻', roomType: '部屋', guests: '人数', payment: '支払い状況',
  date: '日付', startTime: '開始時刻', endTime: '終了時刻', partySize: '人数', hours: '営業時間', due: '期限', paid: '支払い状況', needsBooking: '予約の要否',
};
export function fieldLabel(k: string): string {
  return LABEL[k] ?? k;
}

/** 要確認の項目名の一覧（重複を除く） */
export function unverifiedLabels(src: Provenance | undefined): string[] {
  return [...new Set((src?.unverified ?? []).map(fieldLabel))];
}

export function SourceLine({ src, table, id, readOnly }: { src: Provenance | undefined; table: SyncTable; id: ID | undefined; readOnly?: boolean }) {
  const doc = useRecord('docs', src?.docId ?? null);
  const [open, setOpen] = useState(false);
  if (!src) return null;
  const labels = unverifiedLabels(src);
  const att = doc && doc.deleted !== 1 ? doc.attachmentIds[0] : undefined;
  return (
    <div className="src-box">
      <div className="src-line">
        <Icon name="doc" size={14} />
        <span>
          資料{doc ? `「${doc.imported?.fileName ?? doc.title}」` : ''}
          {src.page ? ` ${src.page}ページ` : ''}から自動登録
        </span>
        {att && (
          <button type="button" className="link-btn" onClick={() => setOpen(true)}>
            原本を開く
          </button>
        )}
      </div>
      {labels.length > 0 && (
        <div className="src-line warn">
          <Icon name="alert" size={14} />
          <span>要確認: {labels.join('・')}</span>
          {!readOnly && id && (
            <button type="button" className="link-btn" onClick={() => void updateRecord(table, id, { src: { ...src, unverified: [] } } as never)}>
              確認済みにする
            </button>
          )}
        </div>
      )}
      {open && att && <FileViewer id={att} onClose={() => setOpen(false)} />}
    </div>
  );
}
