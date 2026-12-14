import { useEffect, useRef, useState } from 'react';
import { aiReady, getAiSettings, proxyAvailable, setAiSettings, type AiMode, type AiSettings } from '../lib/ai';
import { APP_VERSION, BUILD_ID, cloudEnabled } from '../lib/config';
import { forceUpdate, latestBuild } from '../lib/update';
import { db, getKV, setKV } from '../lib/db';
import { fmtBytes } from '../lib/files';
import type { MapApp } from '../lib/geo';
import { setActorName } from '../lib/repo';
import { joinSharedTrip } from '../lib/sync/manager';
import { importBundle } from '../lib/transfer';
import { addHawaiiSample, listSampleTrips, removeSamples } from '../lib/sample';
import { useLiveQuery } from 'dexie-react-hooks';
import { clean } from '../lib/validate';
import { Field, Segmented } from '../ui/form';
import { Icon } from '../ui/Icon';
import { Glyph, NavBar } from '../ui/kit';
import { navigate } from '../ui/router';
import { LoginForm, useSession } from '../ui/session';
import { Sheet } from '../ui/Sheet';
import { errorText, useToast } from '../ui/toast';

function AiSection() {
  const toast = useToast();
  const [s, setS] = useState<AiSettings | null>(null);
  const [key, setKey] = useState('');
  // アシスタントと資料読み込みを外したので、AIの設定は「すでに使っていた人」がオフにする・キーを消すためだけに残す
  const [show, setShow] = useState(false);
  useEffect(() => {
    void getAiSettings().then((x) => {
      setS(x);
      setKey(x.apiKey);
      setShow(x.mode !== 'off' || !!x.apiKey);
    });
  }, []);
  if (!s || !show) return null;
  const save = async (next: AiSettings) => {
    setS(next);
    await setAiSettings(next);
  };
  const modes: { value: AiMode; label: string }[] = [{ value: 'off', label: '使わない' }, { value: 'key', label: '自分のAPIキー' }];
  if (proxyAvailable()) modes.push({ value: 'proxy', label: 'サーバー経由' });
  return (
    <>
      <div className="section-title">AIアシスタント</div>
      <div className="card form">
        <Segmented value={s.mode} options={modes} onChange={(m) => void save({ ...s, mode: m })} label="AIの利用方法" />
        {s.mode === 'key' && (
          <>
            <Field label="Claude APIキー" hint="キーはこの端末の中だけに保存され、Anthropic のAPI（api.anthropic.com）への送信にのみ使われます。共有・同期・書き出しの対象外です。" htmlFor="ai-key">
              <input id="ai-key" className="input" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-..." value={key} onChange={(e) => setKey(e.target.value.trim())} />
            </Field>
            <div className="hstack" style={{ gap: 8 }}>
              <button
                className="btn"
                style={{ flex: 1 }}
                onClick={async () => {
                  if (!key.startsWith('sk-') || key.length < 20) return toast.show('APIキーの形式が正しくありません', { kind: 'error' });
                  await save({ ...s, apiKey: key });
                  toast.show('APIキーを保存しました');
                }}
              >
                保存
              </button>
              {s.apiKey && (
                <button className="btn secondary" style={{ flex: 1 }} onClick={async () => { setKey(''); await save({ mode: 'off', apiKey: '' }); toast.show('APIキーを削除しました'); }}>
                  キーを削除
                </button>
              )}
            </div>
          </>
        )}
        {s.mode === 'proxy' && <p className="caption" style={{ margin: 0 }}>アプリ提供者のサーバー経由でAIを利用します（ログインが必要です）。</p>}
        <p className="caption" style={{ margin: 0 }}>
          <span className={`badge${aiReady(s) ? " ok" : ""}`} style={{ marginRight: 6 }}>{aiReady(s) ? '利用可能' : '未設定'}</span>
          {aiReady(s) ? '' : 'AI以外の機能はすべて使えます。'}AIには目的地・日程・予定名・ホテル名・天気が送信され、予約番号・書類・パスポート情報は送信されません。
        </p>
      </div>
    </>
  );
}

function AccountSection() {
  const toast = useToast();
  const { session, loading } = useSession();
  const [busy, setBusy] = useState(false);
  if (!cloudEnabled)
    return (
      <>
        <div className="section-title">アカウント・同期</div>
        <LoginForm />
      </>
    );
  return (
    <>
      <div className="section-title">アカウント・同期</div>
      {loading ? (
        <div className="card"><span className="spinner" /></div>
      ) : !session ? (
        <div className="card"><LoginForm /></div>
      ) : (
        <div className="list">
          <div className="row">
            <div className="grow">
              <div className="label">ログイン中</div>
              <div className="sub">{session.user.email}</div>
            </div>
          </div>
          <button
            className="row"
            style={{ color: 'var(--accent)' }}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const { myMemberships } = await import('../lib/sync/cloud');
                const list = await myMemberships();
                let n = 0;
                for (const m of list) {
                  const t = await db.trips.get(m.tripId);
                  if (!t || t._shared !== 1 || t.deleted === 1) {
                    await joinSharedTrip(m.tripId, m.role);
                    n++;
                  }
                }
                toast.show(n ? `${n}件の共有旅行を取り込みました` : '新しい共有旅行はありません');
              } catch (e) {
                toast.show(errorText(e), { kind: 'error' });
              } finally {
                setBusy(false);
              }
            }}
          >
            <Icon name="sync" size={20} />
            <div className="grow"><div className="label">共有旅行をこの端末に取り込む</div><div className="sub">別の端末で参加した旅行を表示します</div></div>
            {busy && <span className="spinner" />}
          </button>
          <button
            className="row"
            style={{ color: 'var(--danger)' }}
            onClick={async () => {
              if (!window.confirm('ログアウトしますか？（この端末のデータは残ります。共有旅行の同期は停止します）')) return;
              const { signOut } = await import('../lib/sync/cloud');
              await signOut();
              toast.show('ログアウトしました');
            }}
          >
            <span className="label">ログアウト</span>
          </button>
        </div>
      )}
    </>
  );
}

function DataSection() {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [usage, setUsage] = useState<string>('');
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [pending, setPending] = useState<File | null>(null);
  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => e.usage !== undefined && setUsage(fmtBytes(e.usage)));
    void navigator.storage?.persisted?.().then(setPersisted);
  }, []);
  const doImport = async (mode: 'copy' | 'overwrite') => {
    if (!pending) return;
    try {
      const id = await importBundle(pending, mode);
      setPending(null);
      toast.show('旅行を読み込みました');
      navigate(`/t/${id}`);
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    }
  };
  return (
    <>
      <div className="section-title">データ</div>
      <div className="list">
        <button className="row indent" onClick={() => input.current?.click()}>
          <Glyph icon="upload" color="#5652D6" />
          <div className="grow">
            <div className="label">旅行ファイルを読み込む</div>
            <div className="sub">「書き出し」で作った旅行ファイル（.json）</div>
          </div>
        </button>
        <div className="row">
          <div className="grow">
            <div className="label">この端末の使用容量</div>
            <div className="sub">{usage || '不明'}{persisted === false ? '（ブラウザが容量不足時に削除する可能性があります。ホーム画面に追加すると保護されます）' : persisted ? '（保護されています）' : ''}</div>
          </div>
        </div>
      </div>
      <p className="list-footer">データはこの端末に自動保存され、オフラインでも使えます（共有中の旅行はクラウドにも保存）。</p>
      <SampleSection />
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setPending(f);
        }}
      />
      {pending && (
        <Sheet title="旅行を読み込む" onClose={() => setPending(null)}>
          <div className="form">
            <p style={{ margin: 0 }}>{pending.name}（{fmtBytes(pending.size)}）</p>
            <button className="btn" onClick={() => void doImport('copy')}>新しい旅行として追加</button>
            <button className="btn secondary" onClick={() => { if (window.confirm('同じ旅行がこの端末にある場合、内容を置き換えます。よろしいですか？')) void doImport('overwrite'); }}>
              同じ旅行を上書き（バックアップから復元）
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

export default function AppSettings() {
  const toast = useToast();
  const { session } = useSession();
  const [name, setName] = useState('');
  const [mapApp, setMapApp] = useState<MapApp>('google');
  const [autoPhotos, setAutoPhotos] = useState(true);
  useEffect(() => {
    void getKV<boolean>('autoPhotos', true).then(setAutoPhotos);
    void getKV<string>('userName', '').then(setName);
    void getKV<MapApp>('mapApp', 'google').then(setMapApp);
  }, []);

  const saveName = async () => {
    const n = clean(name, 40);
    await setKV('userName', n);
    setActorName(n);
    if (session && n) {
      try {
        const { saveProfile } = await import('../lib/sync/cloud');
        await saveProfile(n);
      } catch (e) {
        toast.show(errorText(e), { kind: 'error' });
        return;
      }
    }
    toast.show('保存しました');
  };

  return (
    <div className="screen no-tab">
      <NavBar title="設定" backLabel="旅行" onBack={() => navigate('/')} />

      <div className="section-title" style={{ marginTop: 8 }}>あなた</div>
      <div className="card form">
        <Field label="表示名" hint="共有中の旅行で「誰が更新したか」に表示されます" htmlFor="me-name">
          <div className="hstack" style={{ gap: 8 }}>
            <input id="me-name" className="input" value={name} maxLength={40} placeholder="例: たろう" onChange={(e) => setName(e.target.value)} />
            <button className="btn small" style={{ minHeight: 46 }} onClick={saveName}>保存</button>
          </div>
        </Field>
      </div>

      <div className="section-title">経路案内に使う地図アプリ</div>
      <div className="card">
        <Segmented
          value={mapApp}
          label="地図アプリ"
          options={[{ value: 'google', label: 'Google マップ' }, { value: 'apple', label: 'Apple マップ' }]}
          onChange={(v) => {
            setMapApp(v);
            void setKV('mapApp', v);
          }}
        />
      </div>

      <div className="section-title">旅先の写真</div>
      <div className="list">
        <label className="row" htmlFor="auto-photos">
          <div className="grow">
            <div className="label">目的地・スポットの写真を表示</div>
            <div className="sub">記事名と位置が一致した Wikipedia の自由ライセンス写真だけを表示します。オンの間は目的地名と座標が Wikipedia に送信されます。</div>
          </div>
          <span className="toggle">
            <input
              id="auto-photos"
              type="checkbox"
              checked={autoPhotos}
              onChange={(e) => {
                setAutoPhotos(e.target.checked);
                void setKV('autoPhotos', e.target.checked);
              }}
            />
            <span />
          </span>
        </label>
      </div>

      <AccountSection />
      <AiSection />
      <DataSection />

      <div className="section-title">このアプリについて</div>
      <div className="list">
        <div className="row"><div className="grow label">バージョン</div><span className="sub">v{APP_VERSION}（{BUILD_ID}）</span></div>
        <UpdateRow />
        <div className="row">
          <div className="grow sub">
            地図 © OpenStreetMap contributors／天気・地名検索 Open-Meteo／為替 ExchangeRate-API（open.er-api.com）／場所検索 Nominatim。
            為替レート・天気は参考値です。
          </div>
        </div>
      </div>
    </div>
  );
}

/** 最新版の確認と更新（旅行データは消えない） */
function UpdateRow() {
  const [state, setState] = useState<'idle' | 'checking' | 'latest' | 'offline' | 'updating'>('idle');
  const [latest, setLatest] = useState<string | null>(null);
  const check = async () => {
    setState('checking');
    const l = await latestBuild();
    setLatest(l);
    if (l === null) return setState('offline');
    if (l === BUILD_ID) return setState('latest');
    setState('updating');
    await forceUpdate(l);
  };
  return (
    <button className="row" onClick={() => void check()} disabled={state === 'checking' || state === 'updating'}>
      <div className="grow">
        <div className="label">最新版に更新</div>
        <div className="sub">
          {state === 'idle' && '新しい版があれば入れ替えます（旅行データはそのまま）'}
          {state === 'checking' && '確認しています…'}
          {state === 'latest' && `最新版です（${latest}）`}
          {state === 'offline' && '確認できませんでした。通信状態を確かめてください'}
          {state === 'updating' && `新しい版（${latest}）に更新しています…`}
        </div>
      </div>
      {state === 'checking' || state === 'updating' ? <span className="spinner" /> : <span className="chev"><Icon name="chev" /></span>}
    </button>
  );
}

/** サンプル旅行（ハワイ）の追加・削除。自分で作った旅行には触れない */
function SampleSection() {
  const toast = useToast();
  const samples = useLiveQuery(listSampleTrips, []);
  const [busy, setBusy] = useState(false);
  if (samples === undefined) return null;
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.show(errorText(e), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="section-title">サンプル</div>
      <div className="list">
        {samples.length > 0 ? (
          <>
            <button className="row indent" onClick={() => navigate(`/t/${samples[0].id}`)}>
              <Glyph icon="sparkle" />
              <div className="grow">
                <div className="label">{samples[0].name}</div>
                <div className="sub">使い方を見るための架空のデータです</div>
              </div>
              <span className="chev"><Icon name="chev" /></span>
            </button>
            <button
              className="row danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (!window.confirm('サンプルの旅行を削除しますか？（自分で作った旅行は消えません）')) return;
                  const n = await removeSamples();
                  toast.show(n ? 'サンプルを削除しました' : 'サンプルはありません');
                })
              }
            >
              <Icon name="trash" size={19} />
              <div className="grow label">サンプルを削除</div>
            </button>
          </>
        ) : (
          <button
            className="row indent"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const id = await addHawaiiSample();
                toast.show('ハワイのサンプルを追加しました');
                navigate(`/t/${id}`);
              })
            }
          >
            <Glyph icon="sparkle" />
            <div className="grow">
              <div className="label">ハワイのサンプルを追加</div>
              <div className="sub">5泊7日の架空の旅行（フライト・ホテル・予定・予算・持ち物）</div>
            </div>
          </button>
        )}
      </div>
      <p className="list-footer">サンプルはこの端末にだけ保存されます。削除しても自分で作った旅行には影響しません。</p>
    </>
  );
}
