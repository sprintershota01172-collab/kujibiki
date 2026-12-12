import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { isLatLng, parseCoords } from '../lib/geo';
import { googleEnabled, resolvePlace, searchable, searchPlaces, type PlaceCandidate, type PlaceKind, type ResolvedPlace } from '../lib/search';
import { Icon, type IconName } from './Icon';
import { errorText } from './toast';

export interface PlaceValue {
  address: string;
  lat: number | null;
  lng: number | null;
}

type Near = { lat: number; lng: number } | null | undefined;

const KIND: Record<PlaceKind, [IconName, string]> = {
  hotel: ['bed', 'ホテル'], airport: ['plane', '空港'], station: ['train', '駅'], beach: ['umbrella', 'ビーチ'], attraction: ['landmark', '観光'],
  museum: ['landmark', '美術館・博物館'], park: ['flag', '公園'], restaurant: ['utensils', '飲食店'], cafe: ['coffee', 'カフェ'], shop: ['shopping', 'ショップ'],
  venue: ['building', '施設'], religious: ['landmark', '寺社・教会'], city: ['building', '都市'], region: ['globe', '地域'], address: ['pin', '住所'], other: ['pin', ''],
};

export function placeMeta(c: PlaceCandidate): string {
  return [KIND[c.kind][1], c.locality, c.country].filter(Boolean).join(' · ') || c.description || '';
}

/**
 * 入力中の語で施設を検索するフック。
 * - 220ms のデバウンス、前の検索は AbortController で中断（古い結果で上書きしない）
 * - 情報源ごとの途中結果を順次反映
 * - 入力欄そのものには一切触れない（再描画・再マウントでフォーカスを失わない）
 */
export function usePlaceSearch(term: string, near: Near, enabled: boolean) {
  const [results, setResults] = useState<PlaceCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [deepTick, setDeepTick] = useState(0);
  const nearKey = near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : '';
  const nearRef = useRef(near);
  nearRef.current = near;

  useEffect(() => {
    if (!enabled || !searchable(term) || parseCoords(term)) {
      setResults([]);
      setLoading(false);
      setError('');
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      void searchPlaces(term, { near: nearRef.current, signal: ctrl.signal, deep: deepTick > 0 }, (s) => {
        if (ctrl.signal.aborted) return;
        setResults(s.results);
        setLoading(s.pending);
        setError(s.error ?? '');
      });
    }, deepTick > 0 ? 0 : 220);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [term, enabled, nearKey, deepTick]);

  useEffect(() => setDeepTick(0), [term]);

  return { results, loading, error, deep: () => setDeepTick((n) => n + 1), deepDone: deepTick > 0 };
}

/** 候補リスト（PlaceField とタイトル欄の候補で共用） */
export function PlaceOptions({ id, results, active, onPick, picking, header }: { id: string; results: PlaceCandidate[]; active: number; onPick: (c: PlaceCandidate) => void; picking: string; header?: ReactNode }) {
  return (
    <div className="place-options" role="listbox" id={id}>
      {header}
      {results.map((c, i) => {
        const [icon] = KIND[c.kind];
        return (
          <button
            key={c.id}
            id={`${id}-${i}`}
            type="button"
            role="option"
            aria-selected={i === active}
            className={i === active ? 'active' : ''}
            // 押した瞬間に入力欄のフォーカスが外れないようにする（iOSでキーボードが閉じるのを防ぐ）
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(c)}
          >
            <span className="po-icon" aria-hidden="true">{picking === c.id ? <span className="spinner" /> : <Icon name={icon} size={17} />}</span>
            <span className="po-text">
              <span className="po-name">
                {c.name}
                {c.altName && c.altName !== c.name && <span className="po-alt">{c.altName}</span>}
              </span>
              <span className="po-meta">{placeMeta(c)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** 住所・施設名の検索入力（入力中にリアルタイムで候補表示 → 選ぶと住所・緯度経度を自動入力） */
export function PlaceField({
  value,
  onChange,
  near,
  title,
  label = '場所',
  onPicked,
}: {
  value: PlaceValue;
  onChange: (v: PlaceValue) => void;
  near?: Near;
  /** 予定名など。場所が空のときはこの語で候補を出す */
  title?: string;
  label?: string;
  /** 候補を選んだとき（名称の自動入力などに使う） */
  onPicked?: (p: ResolvedPlace) => void;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const [picking, setPicking] = useState('');
  const [msg, setMsg] = useState('');
  const [locating, setLocating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // 場所が未入力でフォーカスしたら、予定名で候補を出す
  const fromTitle = !value.address.trim() && !!title?.trim() && !isLatLng(value.lat, value.lng);
  const term = typed ? value.address : fromTitle ? (title ?? '') : '';
  const open = focused && (typed || fromTitle);
  const { results, loading, error, deep, deepDone } = usePlaceSearch(term, near, open);

  useEffect(() => setActive(-1), [results]);

  const pick = async (c: PlaceCandidate) => {
    setPicking(c.id);
    try {
      const p = await resolvePlace(c);
      onChange({ address: p.address, lat: p.lat, lng: p.lng });
      onPicked?.(p);
      setMsg(`「${p.name}」を設定しました`);
      setTyped(false);
      inputRef.current?.blur();
    } catch (e) {
      setMsg(`設定できませんでした（${errorText(e)}）`);
    } finally {
      setPicking('');
    }
  };

  const onText = (v: string) => {
    const c = parseCoords(v);
    if (c) {
      onChange({ address: value.address && !parseCoords(value.address) ? value.address : '', lat: c.lat, lng: c.lng });
      setMsg(`座標を設定しました（${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}）`);
      setTyped(false);
      return;
    }
    setTyped(true);
    setMsg('');
    onChange({ ...value, address: v });
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // 日本語変換中のキーは扱わない
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(-1, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0 && results[active]) void pick(results[active]);
      else if (!deepDone) deep();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setTyped(false);
      setFocused(false);
    }
  };

  const here = () => {
    if (!navigator.geolocation) return setMsg('この端末では現在地を取得できません');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        onChange({ ...value, lat: p.coords.latitude, lng: p.coords.longitude });
        setMsg('現在地を設定しました');
      },
      () => {
        setLocating(false);
        setMsg('現在地を取得できませんでした（位置情報の許可を確認してください）');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const has = isLatLng(value.lat, value.lng);
  const showEmpty = open && searchable(term) && !loading && !results.length;
  const sources = `${googleEnabled() ? 'Google · ' : ''}OpenStreetMap · Wikipedia`;

  return (
    <div className="field place-field">
      <label htmlFor={id}>{label}</label>
      <div className={`place-input${focused ? ' focused' : ''}`}>
        <Icon name="search" size={17} />
        <input
          ref={inputRef}
          id={id}
          value={value.address}
          placeholder="施設名・住所で検索（例: ハレクラニ）"
          maxLength={300}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          onChange={(e) => onText(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKey}
        />
        {loading && open ? (
          <span className="spinner" aria-label="検索中" />
        ) : value.address ? (
          <button type="button" className="place-clear" aria-label="入力を消去" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange({ address: '', lat: null, lng: null }); setTyped(true); setMsg(''); inputRef.current?.focus(); }}>
            <Icon name="xcircle" size={17} />
          </button>
        ) : null}
      </div>

      {open && results.length > 0 && (
        <PlaceOptions
          id={listId}
          results={results}
          active={active}
          picking={picking}
          onPick={pick}
          header={!typed && fromTitle ? <div className="po-head">「{title}」の候補</div> : undefined}
        />
      )}
      {open && results.length > 0 && <div className="po-foot">{sources}{loading ? ' · 検索中…' : ''}</div>}
      {showEmpty && (
        <div className="po-empty">
          {error ? `検索できません（${error}）` : `「${term}」に一致する場所が見つかりません`}
          {!deepDone && !error && (
            <button type="button" className="link-btn" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={deep}>
              さらに詳しく検索
            </button>
          )}
          <div className="caption">英語表記・住所・Googleマップのリンクの貼り付けでも設定できます</div>
        </div>
      )}

      <div className="place-status">
        {has ? (
          <span className="ok"><Icon name="pin" size={14} /> {msg || `地図に表示されます（${value.lat!.toFixed(4)}, ${value.lng!.toFixed(4)}）`}</span>
        ) : (
          <span>{msg || '候補を選ぶと住所と位置が自動で入ります'}</span>
        )}
        <span className="place-actions">
          <button type="button" className="link-btn" onClick={here} disabled={locating}>
            {locating ? <span className="spinner" /> : <Icon name="locate" size={14} />} 現在地
          </button>
          {has && (
            <button type="button" className="link-btn muted" onClick={() => { onChange({ ...value, lat: null, lng: null }); setMsg('位置を解除しました'); }}>
              位置を解除
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * 名称入力欄（予定名・ホテル名）の下に出す場所の候補。
 * 施設名を入力するだけで住所・位置まで入るようにする（場所が未設定のときだけ表示）。
 */
export function NameSuggestions({ term, active, near, onPick }: { term: string; active: boolean; near?: Near; onPick: (p: ResolvedPlace) => void }) {
  const id = useId();
  const { results } = usePlaceSearch(term, near, active && term.trim().length >= 2);
  const [picking, setPicking] = useState('');
  if (!active || !results.length) return null;
  const pick = async (c: PlaceCandidate) => {
    setPicking(c.id);
    try {
      onPick(await resolvePlace(c));
    } catch {
      /* 失敗時は何もしない（場所欄から手動で選べる） */
    } finally {
      setPicking('');
    }
  };
  return <PlaceOptions id={id} results={results.slice(0, 3)} active={-1} picking={picking} onPick={pick} header={<div className="po-head">場所の候補 — 選ぶと住所と位置が入ります</div>} />;
}
