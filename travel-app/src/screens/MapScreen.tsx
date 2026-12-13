import L from 'leaflet';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { eachDate, fmtDateShort, fmtDuration } from '../lib/dates';
import { getKV } from '../lib/db';
import { directionsUrl, distanceKm, estimateMinutes, fmtKm, isLatLng, MODE_LABEL, placeUrl, suggestMode, type MapApp } from '../lib/geo';
import { PLAN_LABEL } from '../lib/labels';
import { hotelForNight, sortPlans } from '../lib/schedule';
import { tripPhase } from '../lib/tripStatus';
import type { Hotel, MoveMode, Plan } from '../lib/types';
import { Empty, Segmented } from '../ui/form';
import { Glyph, NavBar } from '../ui/kit';
import { useOnline, useTripRows } from '../ui/hooks';
import { Icon, iconSvg } from '../ui/Icon';
import { navigate } from '../ui/router';
import { MoreButton, ScheduleViewSwitch, useTripCtx } from './TripShell';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export default function MapScreen() {
  const { trip } = useTripCtx();
  const online = useOnline();
  const plans = useTripRows('plans', trip.id) ?? [];
  const hotels = useTripRows('hotels', trip.id) ?? [];
  const mapApp = useLiveQuery(() => getKV<MapApp>('mapApp', 'google'), []) ?? 'google';
  const days = eachDate(trip.startDate, trip.endDate);
  const phase = tripPhase(trip);
  const [day, setDay] = useState<string>(phase.phase === 'ongoing' ? phase.today : 'all');
  const [mode, setMode] = useState<MoveMode>(trip.moveMode);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [locErr, setLocErr] = useState('');
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const fit = useRef<(() => void) | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  const located = useMemo(() => {
    const src = day === 'all' ? plans : plans.filter((p) => p.date === day);
    const byDay = new Map<string, Plan[]>();
    for (const p of src) byDay.set(p.date, [...(byDay.get(p.date) ?? []), p]);
    const out: { p: Plan; n: number }[] = [];
    for (const d of [...byDay.keys()].sort()) sortPlans(byDay.get(d)!).filter((p) => isLatLng(p.lat, p.lng)).forEach((p, i) => out.push({ p, n: i + 1 }));
    return out;
  }, [plans, day]);
  const hotelList: Hotel[] = useMemo(() => {
    const hs = hotels.filter((h) => isLatLng(h.lat, h.lng));
    if (day === 'all') return hs;
    const h = hotelForNight(day, hs) ?? hs.find((x) => x.checkOutDate === day);
    return h ? [h] : [];
  }, [hotels, day]);
  const unlocated = (day === 'all' ? plans : plans.filter((p) => p.date === day)).filter((p) => !isLatLng(p.lat, p.lng));
  const baseHotel = hotelList[0];

  useEffect(() => {
    if (!el.current || map.current) return;
    const center: [number, number] = isLatLng(trip.lat, trip.lng) ? [trip.lat!, trip.lng!] : [35.681, 139.767];
    const m = L.map(el.current, { zoomControl: false, attributionControl: true }).setView(center, 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    // 画面の読み込み・回転・PC幅で地図の大きさが変わったら再計算して全地点が収まるようにする
    let lastW = 0;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      m.invalidateSize();
      // 高さだけの変化（iOSのツールバー開閉）ではユーザーの表示位置を保つ
      if (w && w !== lastW) {
        lastW = w;
        fit.current?.();
      }
    });
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
    };
  }, [trip.lat, trip.lng]);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const pts: L.LatLngExpression[] = [];
    const byDay = new Map<string, [number, number][]>();
    for (const { p, n } of located) {
      const ll: [number, number] = [p.lat!, p.lng!];
      pts.push(ll);
      byDay.set(p.date, [...(byDay.get(p.date) ?? []), ll]);
      const icon = L.divIcon({ className: '', html: `<div class="marker-num" style="background:${PLAN_LABEL[p.type].color}">${n}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] });
      L.marker(ll, { icon, title: p.title })
        .bindPopup(`<b>${esc(p.title)}</b><br>${esc(fmtDateShort(p.date))} ${esc(p.startTime)}`)
        .addTo(g);
    }
    for (const line of byDay.values()) if (line.length > 1) L.polyline(line, { color: '#1b4332', weight: 2.5, opacity: 0.7, dashArray: '5 7' }).addTo(g);
    for (const h of hotelList) {
      const ll: [number, number] = [h.lat!, h.lng!];
      pts.push(ll);
      L.marker(ll, { icon: L.divIcon({ className: '', html: `<div class="marker-hotel">${iconSvg('bed', 16)}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }), title: h.name })
        .bindPopup(`<b>${esc(h.name)}</b><br>${esc(fmtDateShort(h.checkInDate))}〜${esc(fmtDateShort(h.checkOutDate))}`)
        .addTo(g);
    }
    if (me) {
      L.marker([me.lat, me.lng], { icon: L.divIcon({ className: '', html: '<div class="marker-me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), title: '現在地' }).addTo(g);
      pts.push([me.lat, me.lng]);
    }
    fit.current = () => {
      if (pts.length === 1) m.setView(pts[0], 15);
      else if (pts.length > 1) m.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 });
    };
    fit.current();
  }, [located, hotelList, me]);

  const locate = () => {
    setLocErr('');
    if (!navigator.geolocation) return setLocErr('現在地を取得できません');
    navigator.geolocation.getCurrentPosition(
      (p) => setMe({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setLocErr('現在地を取得できませんでした（位置情報の許可を確認してください）'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="screen">
      <NavBar title="地図" sub={trip.name} backLabel="概要" onBack={() => navigate(`/t/${trip.id}`)} right={<MoreButton />} />
      <ScheduleViewSwitch view="map" />
      <div className="chips" style={{ marginBottom: 10 }}>
        <button className={`chip${day === 'all' ? ' on' : ''}`} onClick={() => setDay('all')}>
          全日程
        </button>
        {days.map((d, i) => (
          <button key={d} className={`chip${day === d ? ' on' : ''}`} onClick={() => setDay(d)}>
            {i + 1}日目 <small>{fmtDateShort(d)}</small>
          </button>
        ))}
      </div>
      <div className="map-wrap">
        <div ref={el} style={{ width: '100%', height: '100%' }} role="region" aria-label="予定の地図" />
        <div className="map-overlay">
          <button aria-label="現在地を表示" onClick={locate}>
            <Icon name="locate" />
          </button>
          <button aria-label="拡大" onClick={() => map.current?.zoomIn()}>
            <Icon name="plus" />
          </button>
          <button aria-label="縮小" onClick={() => map.current?.zoomOut()}>
            <Icon name="minus" />
          </button>
          <button aria-label="すべての地点を表示" onClick={() => fit.current?.()}>
            <Icon name="expand" />
          </button>
        </div>
        {!online && <div className="map-note">オフライン: 表示したことのある地図だけ表示されます</div>}
        {locErr && <div className="map-note">{locErr}</div>}
      </div>

      <div style={{ marginTop: 12 }}>
        <Segmented
          label="移動手段"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'walk', label: '徒歩' },
            { value: 'transit', label: '公共交通' },
            { value: 'car', label: '車' },
          ]}
        />
      </div>

      {located.length === 0 && hotelList.length === 0 ? (
        <div className="card" style={{ marginTop: 12 }}>
          <Empty icon="pin" title="地図に表示できる場所がありません" text="予定やホテルの「住所・場所」で場所を検索すると、ここに番号付きで表示されます。" />
        </div>
      ) : (
        <>
          <div className="section-title"><span>訪問順</span>{day !== 'all' && baseHotel ? <small className="ellipsis" style={{ maxWidth: '60%' }}>基点: {baseHotel.name}</small> : null}</div>
          <div className="list">
            {located.map(({ p, n }, i) => {
              const prev = i > 0 && located[i - 1].p.date === p.date ? located[i - 1].p : null;
              const ref = prev ?? (day !== 'all' && baseHotel ? baseHotel : null);
              const km = ref ? distanceKm({ lat: ref.lat!, lng: ref.lng! }, { lat: p.lat!, lng: p.lng! }) : null;
              const m = km !== null ? suggestMode(km, mode) : mode;
              const fromHotel = baseHotel && day !== 'all' ? distanceKm({ lat: baseHotel.lat!, lng: baseHotel.lng! }, { lat: p.lat!, lng: p.lng! }) : null;
              const dir = directionsUrl(p, mode, mapApp);
              const leg = ref ? directionsUrl(p, m, mapApp, ref.lat !== null ? { lat: ref.lat, lng: ref.lng } : undefined) : null;
              return (
                <div key={p.id} className="row" style={{ alignItems: 'flex-start' }}>
                  <span className="marker-num" style={{ background: PLAN_LABEL[p.type].color, flex: 'none', marginTop: 2 }}>{n}</span>
                  <div className="grow">
                    <div className="label ellipsis">{p.title}</div>
                    <div className="sub">
                      {day === 'all' && `${fmtDateShort(p.date)} `}
                      {p.startTime}
                      {km !== null && ` · ${prev ? '前から' : 'ホテルから'} ${fmtKm(km)}・${MODE_LABEL[m]}約${fmtDuration(estimateMinutes(km, m))}`}
                      {fromHotel !== null && prev && ` · ホテルから${fmtKm(fromHotel)}`}
                    </div>
                    <div className="hstack" style={{ marginTop: 6 }}>
                      {dir && (
                        <a className="btn small secondary" href={dir} target="_blank" rel="noopener noreferrer">
                          <Icon name="nav" /> 現在地から
                        </a>
                      )}
                      {leg && (
                        <a className="btn small plain" href={leg} target="_blank" rel="noopener noreferrer">
                          {prev ? '前の場所から' : 'ホテルから'}
                        </a>
                      )}
                      <a className="btn small plain" href={placeUrl(p, mapApp) ?? '#'} target="_blank" rel="noopener noreferrer" aria-label={`${p.title}を地図アプリで開く`}>
                        <Icon name="external" />
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
            {hotelList.map((h) => (
              <div key={h.id} className="row">
                <span className="marker-hotel"><Icon name="bed" /></span>
                <div className="grow">
                  <div className="label ellipsis">{h.name}</div>
                  <div className="sub">{fmtDateShort(h.checkInDate)}〜{fmtDateShort(h.checkOutDate)}</div>
                </div>
                {directionsUrl(h, mode, mapApp) && (
                  <a className="btn small secondary" href={directionsUrl({ ...h, title: h.name }, mode, mapApp)!} target="_blank" rel="noopener noreferrer">
                    <Icon name="nav" /> 帰る
                  </a>
                )}
              </div>
            ))}
          </div>
          <p className="list-footer">移動時間は直線距離からの目安です。正確な経路・時間は「経路」から地図アプリで確認できます。</p>
        </>
      )}

      {unlocated.length > 0 && (
        <>
          <div className="list-header">場所が未設定の予定（{unlocated.length}）</div>
          <div className="list">
            {unlocated.slice(0, 8).map((p) => (
              <button key={p.id} className="row" onClick={() => navigate(`/t/${trip.id}/schedule?date=${p.date}&open=${p.id}`)}>
                <Glyph icon={PLAN_LABEL[p.type].icon} color={PLAN_LABEL[p.type].color} />
                <div className="grow label ellipsis">{p.title}</div>
                <span className="caption">{fmtDateShort(p.date)}</span>
                <span className="chev"><Icon name="chev" /></span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
