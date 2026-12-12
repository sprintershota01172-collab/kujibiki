import { useId, useState } from 'react';
import { isLatLng, parseCoords } from '../lib/geo';
import { searchPlace, type PlaceResult } from '../lib/geocode';
import { Field } from './form';
import { Icon } from './Icon';
import { errorText } from './toast';

export interface PlaceValue {
  address: string;
  lat: number | null;
  lng: number | null;
}

/** 住所入力＋場所検索（OpenStreetMap）＋Googleマップのリンク/座標貼り付け＋現在地 */
export function PlaceField({ value, onChange, near, title, label = '住所・場所' }: { value: PlaceValue; onChange: (v: PlaceValue) => void; near?: { lat: number; lng: number } | null; title?: string; label?: string }) {
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();

  const search = async () => {
    const q = value.address.trim() || title?.trim() || '';
    if (q.length < 2) return setMsg('検索する場所の名前か住所を入力してください');
    setBusy(true);
    setMsg('');
    try {
      const r = await searchPlace(q, near);
      setResults(r);
      if (!r.length) setMsg('見つかりませんでした。別の表記や、Googleマップのリンク貼り付けもお試しください');
    } catch (e) {
      setMsg(`検索できません（${errorText(e)}）`);
    } finally {
      setBusy(false);
    }
  };

  const onText = (v: string) => {
    const c = parseCoords(v);
    if (c) {
      onChange({ address: value.address && !parseCoords(value.address) ? value.address : '', lat: c.lat, lng: c.lng });
      setMsg(`座標を設定しました（${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}）`);
      return;
    }
    onChange({ ...value, address: v });
  };

  const here = () => {
    if (!navigator.geolocation) return setMsg('この端末では現在地を取得できません');
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(false);
        onChange({ ...value, lat: p.coords.latitude, lng: p.coords.longitude });
        setMsg('現在地を設定しました');
      },
      () => {
        setBusy(false);
        setMsg('現在地を取得できませんでした（位置情報の許可を確認してください）');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const has = isLatLng(value.lat, value.lng);
  return (
    <Field label={label} hint={msg || (has ? `地図に表示されます（${value.lat!.toFixed(4)}, ${value.lng!.toFixed(4)}）` : '検索すると地図・移動時間に使われます。Googleマップのリンクを貼り付けてもOK')} htmlFor={id}>
      <input id={id} className="input" value={value.address} placeholder="住所・施設名・Googleマップのリンク" maxLength={300} onChange={(e) => onText(e.target.value)} />
      <div className="hstack wrap">
        <button type="button" className="btn small secondary" onClick={search} disabled={busy}>
          {busy ? <span className="spinner" /> : <Icon name="search" />} 場所を検索
        </button>
        <button type="button" className="btn small plain" onClick={here} disabled={busy}>
          <Icon name="locate" /> 現在地
        </button>
        {has && (
          <button type="button" className="btn small plain" onClick={() => onChange({ ...value, lat: null, lng: null })}>
            位置を解除
          </button>
        )}
      </div>
      {results.length > 0 && (
        <div className="suggest" role="listbox">
          {results.map((r, i) => (
            <button
              key={i}
              type="button"
              role="option"
              aria-selected="false"
              onClick={() => {
                onChange({ address: r.address, lat: r.lat, lng: r.lng });
                setResults([]);
                setMsg(`「${r.name}」を設定しました`);
              }}
            >
              <div>{r.name}</div>
              <div className="caption ellipsis">{r.address}</div>
            </button>
          ))}
        </div>
      )}
    </Field>
  );
}
