/**
 * 日時ピッカー（入力欄に文字を打たずに、スワイプとタップだけで日時を決める）
 * - Wheel: iPhone の時計アプリのような縦スクロールのホイール（ループ）
 * - TimeSheet / TimeField: 時・分を別々のホイールで選ぶ
 * - CalendarSheet / DateField: カレンダーをタップ、左右スワイプで月移動
 * - DurationStepper: 所要時間を 15分単位で増減
 * 値の形式は従来どおり 日付 'YYYY-MM-DD'・時刻 'HH:MM'（データ構造は変更なし）。
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { addDays, diffDays, eachDate, fmtDate, fmtDuration, fromMinutes, isValidDate, toMinutes, weekday } from '../lib/dates';
import { addMonths, deltaLabel, localToday, monthGrid, nowRounded } from '../lib/datetime';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

const ITEM = 44; // 1行の高さ
const REP = 7; // ループ用に項目を繰り返す回数
const MID = 3; // 通常はこの周回を表示する
const mod = (n: number, m: number) => ((n % m) + m) % m;
const pad2 = (n: number) => String(n).padStart(2, '0');

type SheetApi = { current: { close: (force?: boolean) => void } | null };

/* ================= ホイール ================= */

export function Wheel({ count, value, onChange, label, format = pad2, unit }: { count: number; value: number; onChange: (v: number) => void; label: string; format?: (v: number) => string; unit?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(MID * count + value); // 中央にある項目（絶対位置）
  const liveRef = useRef(live);
  const settled = useRef(value); // ホイールが止まっている（向かっている）値
  const timer = useRef<number | undefined>(undefined);
  const touching = useRef(false);
  // ボタン操作などで回している最中の目標位置。到着するまでは途中の値を確定しない
  const pending = useRef<number | null>(null);
  const pendingTimer = useRef<number | undefined>(undefined);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const setLiveIdx = (i: number) => {
    if (i === liveRef.current) return;
    liveRef.current = i;
    setLive(i);
  };

  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = (MID * count + value) * ITEM;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 止まった位置の値を確定する。端の周回まで来ていたら中央の周回へ戻す（見た目は変わらない）
  const settle = () => {
    const el = ref.current;
    if (!el) return;
    if (pending.current !== null) {
      if (Math.abs(el.scrollTop - pending.current * ITEM) > 2) return;
      pending.current = null;
    }
    const idx = Math.round(el.scrollTop / ITEM);
    const v = mod(idx, count);
    const copy = Math.floor(idx / count);
    if (copy < 2 || copy > REP - 3) {
      const n = MID * count + v;
      el.scrollTop = n * ITEM;
      setLiveIdx(n);
    }
    if (v !== settled.current) {
      settled.current = v;
      onChangeRef.current(v);
    }
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      setLiveIdx(Math.round(el.scrollTop / ITEM));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (!touching.current) settle();
      }, 160);
    };
    const onEnd = () => {
      window.clearTimeout(timer.current);
      settle();
    };
    const onTouchStart = () => {
      touching.current = true;
      pending.current = null; // 指で触ったら指の操作を優先
    };
    const onTouchEnd = () => {
      touching.current = false;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(settle, 220);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('scrollend', onEnd);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(pendingTimer.current);
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('scrollend', onEnd);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 外から値が変わったとき（ボタン操作など）は、近い方向へなめらかに回す
  useEffect(() => {
    if (value === settled.current) return;
    settled.current = value;
    const el = ref.current;
    if (!el) return;
    const cur = Math.round(el.scrollTop / ITEM);
    const base = cur - mod(cur, count);
    const target = [base + value - count, base + value, base + value + count].reduce((a, b) => (Math.abs(b - cur) < Math.abs(a - cur) ? b : a));
    setLiveIdx(target);
    pending.current = target;
    el.scrollTo({ top: target * ITEM, behavior: 'smooth' });
    // アニメーションが途中で止まっても、最終的に目標位置へ揃える
    window.clearTimeout(pendingTimer.current);
    pendingTimer.current = window.setTimeout(() => {
      if (pending.current === target && ref.current) {
        ref.current.scrollTop = target * ITEM;
        pending.current = null;
      }
    }, 900);
  }, [value, count]);

  const step = (d: number) => onChange(mod(value + d, count));

  const items = [];
  for (let i = 0; i < count * REP; i++) {
    const dist = Math.abs(i - live);
    if (dist > 40) {
      items.push(<div key={i} className="wheel-item" aria-hidden="true" />);
      continue;
    }
    const v = mod(i, count);
    items.push(
      <div
        key={i}
        className={`wheel-item${dist === 0 ? ' on' : dist === 1 ? ' near' : ''}`}
        aria-hidden="true"
        onClick={() => {
          if (v !== value) onChange(v);
        }}
      >
        {format(v)}
      </div>,
    );
  }

  return (
    <div className="wheel-col">
      <button type="button" className="wheel-step" aria-label={`${label}を1つ増やす`} onClick={() => step(1)}>
        <Icon name="chev" className="ic-up" />
      </button>
      <div className="wheel-wrap">
        <div className="wheel-band" aria-hidden="true" />
        <div
          ref={ref}
          className="wheel"
          role="spinbutton"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={count - 1}
          aria-valuenow={value}
          aria-valuetext={`${value}${unit ?? ''}`}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') step(1);
            else if (e.key === 'ArrowDown') step(-1);
            else if (e.key === 'PageUp') step(10);
            else if (e.key === 'PageDown') step(-10);
            else return;
            e.preventDefault();
          }}
        >
          {items}
        </div>
        {unit && <span className="wheel-unit" aria-hidden="true">{unit}</span>}
      </div>
      <button type="button" className="wheel-step" aria-label={`${label}を1つ減らす`} onClick={() => step(-1)}>
        <Icon name="chevdown" />
      </button>
    </div>
  );
}

/* ================= 時刻 ================= */

/** 変更前と比べた差（「変更前 09:00 · +30分」） */
function Diff({ before, delta, text }: { before: string; delta: string; text?: string }) {
  return (
    <div className="dt-diff" aria-live="polite">
      {text ?? (
        <>
          変更前 <b>{before}</b>
          {delta && <span className="dt-delta">{delta}</span>}
        </>
      )}
    </div>
  );
}

export function TimeSheet({ title, value, onDone, onClose, allowClear, defaultValue }: { title: string; value: string; onDone: (v: string) => void; onClose: () => void; allowClear?: boolean; defaultValue?: string }) {
  const orig = toMinutes(value);
  const [m, setM] = useState<number>(() => orig ?? toMinutes(defaultValue ?? '') ?? toMinutes(nowRounded(5))!);
  const api: SheetApi = useRef(null);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const done = (v: string) => {
    onDone(v);
    api.current?.close(true);
  };
  const shift = (d: number) => setM((x) => mod(x + d, 1440));
  let delta = 0;
  if (orig !== null) {
    delta = m - orig;
    if (delta > 720) delta -= 1440;
    if (delta < -720) delta += 1440;
  }

  return (
    <Sheet title={title} onClose={onClose} leftLabel="キャンセル" api={api} className="picker-sheet" action={<button type="button" className="text-btn bold" onClick={() => done(fromMinutes(m))}>設定</button>}>
      <div className="dt-sheet">
        <div className="dt-big num" data-testid="time-big">
          {pad2(h)}
          <span className="dt-colon">:</span>
          {pad2(mm)}
        </div>
        {orig === null ? <Diff before="" delta="" text="未設定 → 新しく設定します" /> : delta ? <Diff before={fromMinutes(orig)} delta={deltaLabel(delta)} /> : <Diff before="" delta="" text="変更なし" />}
        <div className="wheels">
          <Wheel count={24} value={h} label="時" unit="時" onChange={(nh) => setM(nh * 60 + mm)} />
          <div className="wheel-colon" aria-hidden="true">:</div>
          <Wheel count={60} value={mm} label="分" unit="分" onChange={(nm) => setM(h * 60 + nm)} />
        </div>
        <div className="dt-quick" role="group" aria-label="すばやく変更">
          <button type="button" className="chip" onClick={() => shift(-15)}>−15分</button>
          <button type="button" className="chip" onClick={() => shift(15)}>+15分</button>
          <button type="button" className="chip" onClick={() => shift(30)}>+30分</button>
          <button type="button" className="chip" onClick={() => shift(60)}>+1時間</button>
          <button type="button" className="chip" onClick={() => setM(toMinutes(nowRounded(1))!)}>
            <Icon name="clock" /> 現在
          </button>
        </div>
        <button type="button" className="btn dt-done" onClick={() => done(fromMinutes(m))}>
          設定
        </button>
        {allowClear && orig !== null && (
          <button type="button" className="text-btn danger dt-clear" onClick={() => done('')}>
            時刻を未設定にする
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** 入力欄の見た目のボタン。タップで時刻ホイールが開く */
export function TimeField({ id, value, onChange, title, placeholder = '未設定', allowClear = true, defaultValue, invalid, disabled }: { id?: string; value: string; onChange: (v: string) => void; title: string; placeholder?: string; allowClear?: boolean; defaultValue?: string; invalid?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const valid = toMinutes(value) !== null;
  return (
    <>
      <FieldButton id={id} value={value} invalid={invalid} disabled={disabled} onOpen={() => setOpen(true)} icon="clock" ariaLabel={`${title}: ${valid ? value : placeholder}`}>
        {valid ? <span className="num">{value}</span> : <span className="dt-ph">{placeholder}</span>}
      </FieldButton>
      {open && <TimeSheet title={title} value={value} defaultValue={defaultValue} allowClear={allowClear} onClose={() => setOpen(false)} onDone={onChange} />}
    </>
  );
}

/** 値が変わったら一瞬ハイライトする入力欄風ボタン */
function FieldButton({ id, value, invalid, disabled, onOpen, icon, children, ariaLabel }: { id?: string; value: string; invalid?: boolean; disabled?: boolean; onOpen: () => void; icon: 'clock' | 'calendar'; children: ReactNode; ariaLabel: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = ref.current;
    if (!el) return;
    el.classList.remove('changed');
    void el.offsetWidth; // アニメーションを最初から
    el.classList.add('changed');
  }, [value]);
  return (
    <button ref={ref} id={id} type="button" className={`input dt-field${invalid ? ' invalid' : ''}`} disabled={disabled} onClick={onOpen} aria-haspopup="dialog" aria-label={ariaLabel} data-value={value}>
      <Icon name={icon} />
      <span className="dt-val">{children}</span>
      <Icon name="chevdown" className="dt-caret" />
    </button>
  );
}

/* ================= 日付 ================= */

export interface DayChip {
  label: string;
  date: string;
}

export function CalendarSheet({ title, value, onDone, onClose, min, max, range, chips, allowClear, defaultValue }: { title: string; value: string; onDone: (v: string) => void; onClose: () => void; min?: string; max?: string; range?: { start: string; end: string }; chips?: DayChip[]; allowClear?: boolean; defaultValue?: string }) {
  const today = localToday();
  const minD = min && isValidDate(min) ? min : '';
  const maxD = max && isValidDate(max) ? max : '';
  const allowed = (x: string) => isValidDate(x) && (!minD || x >= minD) && (!maxD || x <= maxD);
  const clamp = (x: string) => (minD && x < minD ? minD : maxD && x > maxD ? maxD : x);
  const orig = isValidDate(value) ? value : '';
  const [sel, setSel] = useState<string>(() => orig || clamp(defaultValue && isValidDate(defaultValue) ? defaultValue : today));
  const [month, setMonth] = useState(() => sel.slice(0, 7));
  const [anim, setAnim] = useState<'' | 'next' | 'prev'>('');
  const [dx, setDx] = useState(0);
  const api: SheetApi = useRef(null);
  const drag = useRef<{ x: number; y: number; id: number; horiz: boolean | null } | null>(null);
  const dragged = useRef(false);

  const go = (n: number) => {
    setAnim(n > 0 ? 'next' : 'prev');
    setMonth((mo) => addMonths(mo, n));
  };
  const pick = (x: string) => {
    if (!allowed(x)) return;
    setSel(x);
    if (x.slice(0, 7) !== month) {
      setAnim(x.slice(0, 7) > month ? 'next' : 'prev');
      setMonth(x.slice(0, 7));
    }
  };
  const done = (v: string) => {
    onDone(v);
    api.current?.close(true);
  };

  // 左右スワイプで月を移動（指に追従し、離した位置で判定）
  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, horiz: null };
    dragged.current = false;
  };
  const onMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const mx = e.clientX - g.x;
    const my = e.clientY - g.y;
    if (g.horiz === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
      g.horiz = Math.abs(mx) > Math.abs(my);
      if (g.horiz) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    if (g.horiz) {
      dragged.current = true;
      setDx(mx);
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    drag.current = null;
    if (g.horiz) {
      const mx = e.clientX - g.x;
      setDx(0);
      if (mx <= -50) go(1);
      else if (mx >= 50) go(-1);
    }
  };

  const days = monthGrid(month);
  const [y, mo] = month.split('-').map(Number);
  const inRange = (x: string) => !!range && isValidDate(range.start) && isValidDate(range.end) && x >= range.start && x <= range.end;
  const delta = orig ? diffDays(orig, sel) : 0;

  return (
    <Sheet title={title} onClose={onClose} leftLabel="キャンセル" api={api} className="picker-sheet" action={<button type="button" className="text-btn bold" onClick={() => done(sel)}>設定</button>}>
      <div className="dt-sheet">
        <div className="dt-big date" data-testid="date-big">
          <small className="num">{sel.slice(0, 4)}年</small>
          {fmtDate(sel)}
        </div>
        {!orig ? <Diff before="" delta="" text="未設定 → 新しく設定します" /> : delta ? <Diff before={fmtDate(orig)} delta={deltaLabel(delta * 1440)} /> : <Diff before="" delta="" text="変更なし" />}

        <div className="cal-head">
          <button type="button" className="cal-nav" aria-label="前の月" onClick={() => go(-1)}>
            <Icon name="back" />
          </button>
          <div className="cal-title num" aria-live="polite">
            {y}年{mo}月
          </div>
          <button type="button" className="cal-nav" aria-label="次の月" onClick={() => go(1)}>
            <Icon name="chev" />
          </button>
          <button type="button" className="chip cal-today" onClick={() => (allowed(today) ? pick(today) : (setAnim(today.slice(0, 7) > month ? 'next' : 'prev'), setMonth(today.slice(0, 7))))}>
            今日
          </button>
        </div>
        <div className="cal-dow" aria-hidden="true">
          {['日', '月', '火', '水', '木', '金', '土'].map((w, i) => (
            <span key={w} className={i === 0 ? 'sun' : i === 6 ? 'sat' : ''}>
              {w}
            </span>
          ))}
        </div>
        <div className="cal-swipe" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} data-testid="cal-swipe">
          <div
            key={month}
            className={`cal-grid${anim ? ' in-' + anim : ''}`}
            role="grid"
            aria-label={`${y}年${mo}月`}
            style={dx ? { transform: `translateX(${dx}px)`, transition: 'none', opacity: Math.max(0.4, 1 - Math.abs(dx) / 400) } : undefined}
          >
            {days.map((x) => {
              const out = x.slice(0, 7) !== month;
              const dis = !allowed(x);
              const wd = weekday(x);
              const cls = ['cal-day', out && 'out', x === today && 'today', x === sel && 'sel', inRange(x) && 'range', inRange(x) && x === range!.start && 'r-start', inRange(x) && x === range!.end && 'r-end', wd === '日' && 'sun', wd === '土' && 'sat'].filter(Boolean).join(' ');
              return (
                <button
                  key={x}
                  type="button"
                  role="gridcell"
                  className={cls}
                  disabled={dis}
                  aria-selected={x === sel}
                  aria-label={`${fmtDate(x, true)}${x === today ? '（今日）' : ''}`}
                  data-date={x}
                  onClick={() => {
                    if (dragged.current) return;
                    pick(x);
                  }}
                >
                  <span className="num">{Number(x.slice(8))}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="dt-quick" role="group" aria-label="すばやく変更">
          <button type="button" className="chip" disabled={!allowed(addDays(sel, -1))} onClick={() => pick(addDays(sel, -1))}>
            前日
          </button>
          <button type="button" className="chip" disabled={!allowed(addDays(sel, 1))} onClick={() => pick(addDays(sel, 1))}>
            翌日
          </button>
          {chips && chips.length > 0 && chips.length <= 31 && (
            <div className="dt-chips">
              {chips.map((c) => (
                <button key={c.date} type="button" className={`chip${c.date === sel ? ' on' : ''}`} disabled={!allowed(c.date)} onClick={() => pick(c.date)}>
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" className="btn dt-done" onClick={() => done(sel)}>
          設定
        </button>
        {allowClear && orig && (
          <button type="button" className="text-btn danger dt-clear" onClick={() => done('')}>
            日付を未設定にする
          </button>
        )}
      </div>
    </Sheet>
  );
}

export function DateField({ id, value, onChange, title, placeholder = '未設定', format, invalid, disabled, ...rest }: { id?: string; value: string; onChange: (v: string) => void; title: string; placeholder?: string; format?: (v: string) => string; invalid?: boolean; disabled?: boolean; min?: string; max?: string; range?: { start: string; end: string }; chips?: DayChip[]; allowClear?: boolean; defaultValue?: string }) {
  const [open, setOpen] = useState(false);
  const valid = isValidDate(value);
  const text = valid ? (format ? format(value) : shortDate(value)) : '';
  return (
    <>
      <FieldButton id={id} value={value} invalid={invalid} disabled={disabled} onOpen={() => setOpen(true)} icon="calendar" ariaLabel={`${title}: ${valid ? text : placeholder}`}>
        {valid ? text : <span className="dt-ph">{placeholder}</span>}
      </FieldButton>
      {open && <CalendarSheet title={title} value={value} onClose={() => setOpen(false)} onDone={onChange} {...rest} />}
    </>
  );
}

/** 欄に収まる日付表記（今年なら「12月11日(金)」、それ以外は「2027/1/5(火)」） */
export function shortDate(x: string): string {
  if (!isValidDate(x)) return '';
  if (x.slice(0, 4) === localToday().slice(0, 4)) return fmtDate(x);
  const [y, m, d] = x.split('-').map(Number);
  return `${y}/${m}/${d}(${weekday(x)})`;
}

/** 旅行の日程を「1日目」「2日目」…のチップにする */
export function tripDayChips(start: string, end: string): DayChip[] {
  return eachDate(start, end).map((date, i) => ({ label: `${i + 1}日目`, date }));
}

/* ================= 所要時間 ================= */

export function DurationStepper({ id, value, onChange, step = 15, max = 2880, label = '所要時間', note }: { id?: string; value: number | null; onChange: (v: number | null) => void; step?: number; max?: number; label?: string; note?: string }) {
  const v = value ?? 0;
  const change = (d: number) => {
    // 15分の倍数にそろえながら増減
    const next = d > 0 ? Math.floor(v / step) * step + step : Math.ceil(v / step) * step - step;
    const c = Math.min(max, Math.max(0, next));
    onChange(c === 0 ? null : c);
  };
  return (
    <div className="stepper" id={id} role="group" aria-label={label}>
      <button type="button" className="stepper-btn" aria-label={`${label}を${step}分短く`} disabled={v <= 0} onClick={() => change(-1)}>
        <Icon name="minus" />
      </button>
      <div className="stepper-val" aria-live="polite">
        <b className="num">{v > 0 ? fmtDuration(v) : 'なし'}</b>
        {note && <small>{note}</small>}
      </div>
      <button type="button" className="stepper-btn" aria-label={`${label}を${step}分長く`} disabled={v >= max} onClick={() => change(1)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
