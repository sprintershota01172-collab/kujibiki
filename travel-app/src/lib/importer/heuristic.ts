/**
 * AIを使わない簡易読み取り（端末内で完結・データを外部に送らない）。
 * PDFの文字情報から、便名・空港コード・日付・時刻・予約番号・ホテル・金額を規則で拾う。
 * 精度はAIより低いため、取り出した値はすべて「要確認」として扱う。
 */
import { findAirport } from '../airports';
import { isValidDate } from '../dates';
import type { Extraction, ExtractedItem } from './schema';

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const z2 = (n: number) => String(n).padStart(2, '0');

export function blankItem(kind: ExtractedItem['kind']): ExtractedItem {
  return {
    kind, page: 0, confidence: 'medium', uncertainFields: [], evidence: '', title: '',
    airline: '', flightNo: '', fromCode: '', fromName: '', toCode: '', toName: '', depDate: '', depTime: '', arrDate: '', arrTime: '', timeBasis: 'unknown',
    depTerminal: '', arrTerminal: '', seat: '', cabin: '', baggage: '', checkin: '',
    checkInDate: '', checkInTime: '', checkOutDate: '', checkOutTime: '', guests: '', roomType: '', paymentStatus: 'unknown', requests: '',
    address: '', phone: '', date: '', startTime: '', endTime: '', durationMin: '', hours: '', partySize: '', bookingStatus: 'unknown', url: '',
    bookingRef: '', amount: '', currency: '', paidAmount: '', dueDate: '', notes: '',
  };
}

/** 文中の日付を順に取り出す（年がない表記は baseYear で補う） */
export function findDates(text: string, baseYear: number): { date: string; index: number; guessedYear: boolean }[] {
  const out: { date: string; index: number; guessedYear: boolean }[] = [];
  const push = (y: number, m: number, d: number, index: number, guessedYear: boolean) => {
    const s = `${y}-${z2(m)}-${z2(d)}`;
    if (isValidDate(s) && !out.some((o) => o.index === index)) out.push({ date: s, index, guessedYear });
  };
  for (const m of text.matchAll(/(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})\s*日?/g)) push(+m[1], +m[2], +m[3], m.index!, false);
  for (const m of text.matchAll(/(?<![\d/年])(\d{1,2})\s*月\s*(\d{1,2})\s*日/g)) push(baseYear, +m[1], +m[2], m.index!, true);
  for (const m of text.matchAll(/\b(\d{1,2})\s?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?\s?(\d{4}|\d{2})?\b/gi)) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : baseYear;
    push(y, MONTHS[m[2].toLowerCase()], +m[1], m.index!, !m[3]);
  }
  for (const m of text.matchAll(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[a-z]*\.?\s(\d{1,2}),?\s(\d{4})\b/gi)) push(+m[3], MONTHS[m[1].toLowerCase()], +m[2], m.index!, false);
  return out.sort((a, b) => a.index - b.index);
}

export function findTimes(text: string): { time: string; index: number }[] {
  const out: { time: string; index: number }[] = [];
  for (const m of text.matchAll(/(?<![\d:])([01]?\d|2[0-3])[:：]([0-5]\d)(?![\d:])/g)) out.push({ time: `${z2(+m[1])}:${m[2]}`, index: m.index! });
  return out;
}

const REF_RE = /(予約番号|予約確認番号|確認番号|予約コード|予約ID|申込番号|Booking\s*(?:ref(?:erence)?|number|no\.?|ID)|Confirmation\s*(?:number|no\.?|code)?|Reservation\s*(?:number|no\.?|code)|PNR)\s*[:：#]?\s*([A-Z0-9][A-Z0-9-]{4,19})/gi;
export function findRefs(text: string): { ref: string; index: number }[] {
  return [...text.matchAll(REF_RE)].map((m) => ({ ref: m[2], index: m.index! }));
}

const FLIGHT_RE = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{2,4})\b/g;
const NOT_AIRLINE = new Set(['NO', 'TO', 'AM', 'PM', 'ID', 'TEL', 'FAX', 'JR', 'GW']);

function nearest<T extends { index: number }>(list: T[], at: number, maxDist = 400): T | undefined {
  let best: T | undefined;
  for (const x of list) if (Math.abs(x.index - at) <= maxDist && (!best || Math.abs(x.index - at) < Math.abs(best.index - at))) best = x;
  return best;
}

/** ページごとの文字列から読み取り結果を作る */
export function parseText(pages: string[], now = new Date()): Extraction {
  const items: ExtractedItem[] = [];
  const all = pages.join('\n');
  const years = [...all.matchAll(/(20\d{2})\s*[年/.-]/g)].map((m) => +m[1]);
  const baseYear = years[0] ?? now.getFullYear();
  const usedRefs = new Set<string>();

  pages.forEach((text, pi) => {
    const page = pi + 1;
    const refs = findRefs(text);

    // フライト: 便名の近く（同じ行〜数行）に既知の空港コードが2つあるもの
    for (const m of text.matchAll(FLIGHT_RE)) {
      if (NOT_AIRLINE.has(m[1]) || /^\d+$/.test(m[1])) continue;
      const win = text.slice(m.index!, m.index! + 220);
      const codes = [...win.matchAll(/\b([A-Z]{3})\b/g)].map((x) => x[1]).filter((c) => !!findAirport(c));
      if (codes.length < 2) continue;
      const it = blankItem('flight');
      it.page = page;
      it.flightNo = `${m[1]} ${m[2]}`;
      it.title = it.flightNo;
      it.fromCode = codes[0];
      it.toCode = codes.find((c) => c !== codes[0]) ?? codes[1];
      const winStart = Math.max(0, m.index! - 160);
      const wDates = findDates(text.slice(winStart, m.index! + 260), baseYear);
      const wTimes = findTimes(text.slice(m.index!, m.index! + 260));
      if (wDates[0]) {
        it.depDate = wDates[0].date;
        it.arrDate = (wDates[1] ?? wDates[0]).date;
      }
      if (wTimes[0]) it.depTime = wTimes[0].time;
      if (wTimes[1]) it.arrTime = wTimes[1].time;
      const r = nearest(refs, m.index!);
      if (r) {
        it.bookingRef = r.ref;
        usedRefs.add(r.ref);
      }
      it.timeBasis = 'local';
      it.evidence = win.replace(/\s+/g, ' ').slice(0, 60);
      it.uncertainFields = ['depDate', 'depTime', 'arrDate', 'arrTime', 'bookingRef', 'fromCode', 'toCode'];
      if (!items.some((x) => x.kind === 'flight' && x.flightNo === it.flightNo && x.depDate === it.depDate)) items.push(it);
    }

    // ホテル: 名称行 + チェックイン/アウトの日付
    const hm = text.match(/([^\n]{0,30}(?:ホテル|旅館|Hotel|HOTEL|Inn|INN|Resort|RESORT|Hostel)[^\n]{0,30})/);
    const ci = text.match(/(?:チェックイン|Check[-\s]?in)[^\n\d]{0,12}([^\n]{4,30})/i);
    const co = text.match(/(?:チェックアウト|Check[-\s]?out)[^\n\d]{0,12}([^\n]{4,30})/i);
    if (hm && (ci || co)) {
      const it = blankItem('hotel');
      it.page = page;
      it.title = hm[1].replace(/^(宿泊先|ホテル名|施設名|Hotel name)\s*[:：]?\s*/i, '').trim();
      const ciD = ci ? findDates(ci[1], baseYear)[0] : undefined;
      const coD = co ? findDates(co[1], baseYear)[0] : undefined;
      it.checkInDate = ciD?.date ?? '';
      it.checkOutDate = coD?.date ?? '';
      it.checkInTime = ci ? findTimes(ci[1])[0]?.time ?? '' : '';
      it.checkOutTime = co ? findTimes(co[1])[0]?.time ?? '' : '';
      const r = refs.find((x) => !usedRefs.has(x.ref));
      if (r) {
        it.bookingRef = r.ref;
        usedRefs.add(r.ref);
      }
      it.evidence = hm[1].trim().slice(0, 60);
      it.uncertainFields = ['title', 'checkInDate', 'checkOutDate', 'checkInTime', 'checkOutTime', 'bookingRef'];
      items.push(it);
    }

    // 金額: 合計・旅行代金・お支払い金額
    for (const m of text.matchAll(/(旅行代金|ご旅行代金|合計金額|お支払い?金額|ご請求金額|総額|合計|Total(?:\s*amount)?)\s*[:：]?\s*(¥|￥|JPY|円)?\s*([\d,]{3,})\s*(円|JPY)?/gi)) {
      const it = blankItem('payment');
      it.page = page;
      it.title = m[1];
      it.amount = m[3].replace(/,/g, '');
      it.currency = m[2] || m[4] ? 'JPY' : '';
      it.evidence = m[0].slice(0, 60);
      it.uncertainFields = ['amount', 'currency'];
      items.push(it);
      break;
    }
  });

  // どの項目にも結びつかなかった予約番号はメモとして残す
  for (const [pi, text] of pages.entries()) {
    for (const r of findRefs(text)) {
      if (usedRefs.has(r.ref)) continue;
      usedRefs.add(r.ref);
      const it = blankItem('other');
      it.page = pi + 1;
      it.title = '予約番号';
      it.bookingRef = r.ref;
      it.evidence = text.slice(r.index, r.index + 40).replace(/\s+/g, ' ');
      items.push(it);
    }
  }

  return {
    documentType: items.some((i) => i.kind === 'flight') ? 'flight' : items.some((i) => i.kind === 'hotel') ? 'hotel' : 'other',
    summary: items.length ? `簡易読み取りで ${items.length} 件の候補が見つかりました（すべて要確認）` : '読み取れる旅行情報が見つかりませんでした',
    trip: { destination: '', startDate: '', endDate: '', travelers: '', budget: '', totalCost: '', paid: '', balance: '', balanceDue: '', currency: '', notes: '' },
    items,
  };
}
