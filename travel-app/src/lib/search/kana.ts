/**
 * 検索語の正規化とローマ字化。
 * 「ハレクラニ」→ harekurani / halekulani、「ワイキキビーチ」→ waikiki beach のように
 * 日本語（カタカナ・ひらがな）の検索語から、海外の施設名に当たりやすい表記の候補を作る。
 */

const KANA_RE = /[ぁ-ゖァ-ヺー]/;
const KANJI_RE = /[㐀-鿿豈-﫿]/;
const LATIN_RE = /[a-z]/i;

export const hasKana = (s: string) => KANA_RE.test(s);
export const hasKanji = (s: string) => KANJI_RE.test(s);
export const hasLatin = (s: string) => LATIN_RE.test(s);
export const isJapanese = (s: string) => hasKana(s) || hasKanji(s);

/** ひらがな → カタカナ */
export function toKatakana(s: string): string {
  return s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

/** 比較用の正規化: 全角→半角(NFKC)・小文字化・アクセント除去・ひらがな→カタカナ・記号と空白の除去 */
export function normalize(s: string): string {
  return toKatakana(
    s
      .normalize('NFKC')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .normalize('NFC'),
  )
    .replace(/[\s　・･\-‐–—_.,、。'’"“”()（）［］\[\]{}「」『』!！?？&＆+＋/／:：;；~〜]/g, '')
    .replace(/ヴ/g, 'ブ');
}

/** 表示や単語分割用の軽い正規化（空白は1つに） */
export function tidy(s: string): string {
  return s.normalize('NFKC').replace(/[\s　]+/g, ' ').trim();
}

// ---- カタカナ → ローマ字（ヘボン式＋外来音） ----
const DIGRAPHS: Record<string, string> = {
  キャ: 'kya', キュ: 'kyu', キョ: 'kyo', シャ: 'sha', シュ: 'shu', ショ: 'sho', チャ: 'cha', チュ: 'chu', チョ: 'cho',
  ニャ: 'nya', ニュ: 'nyu', ニョ: 'nyo', ヒャ: 'hya', ヒュ: 'hyu', ヒョ: 'hyo', ミャ: 'mya', ミュ: 'myu', ミョ: 'myo',
  リャ: 'rya', リュ: 'ryu', リョ: 'ryo', ギャ: 'gya', ギュ: 'gyu', ギョ: 'gyo', ジャ: 'ja', ジュ: 'ju', ジョ: 'jo',
  ビャ: 'bya', ビュ: 'byu', ビョ: 'byo', ピャ: 'pya', ピュ: 'pyu', ピョ: 'pyo', ヂャ: 'ja', ヂュ: 'ju', ヂョ: 'jo',
  ファ: 'fa', フィ: 'fi', フェ: 'fe', フォ: 'fo', フュ: 'fyu', ティ: 'ti', ディ: 'di', トゥ: 'tu', ドゥ: 'du',
  テュ: 'tyu', デュ: 'dyu', ウィ: 'wi', ウェ: 'we', ウォ: 'wo', ヴァ: 'va', ヴィ: 'vi', ヴェ: 've', ヴォ: 'vo',
  シェ: 'she', ジェ: 'je', チェ: 'che', ツァ: 'tsa', ツィ: 'tsi', ツェ: 'tse', ツォ: 'tso', イェ: 'ye', クァ: 'kwa',
  クィ: 'kwi', クェ: 'kwe', クォ: 'kwo', グァ: 'gwa', スィ: 'si', ズィ: 'zi',
};
const MONO: Record<string, string> = {
  ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o', カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko', サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so',
  タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to', ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no', ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
  マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo', ヤ: 'ya', ユ: 'yu', ヨ: 'yo', ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro', ワ: 'wa', ヰ: 'i', ヱ: 'e', ヲ: 'o', ン: 'n',
  ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go', ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo', ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do',
  バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo', パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po', ヴ: 'vu',
  ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'ya', ュ: 'yu', ョ: 'yo', ヮ: 'wa', ヵ: 'ka', ヶ: 'ke',
};

/**
 * カタカナ（ひらがな可）をローマ字に。
 * long: 'repeat' は長音を母音の重ねに（biichi）、'drop' は長音を無視（bichi）
 */
export function toRomaji(input: string, long: 'repeat' | 'drop' = 'repeat'): string {
  const s = toKatakana(input);
  let out = '';
  let sokuon = false;
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    let r = DIGRAPHS[two];
    if (r) i++;
    else r = MONO[s[i]];
    if (s[i] === 'ッ') {
      sokuon = true;
      continue;
    }
    if (s[i] === 'ー') {
      const v = out.match(/[aeiou]$/)?.[0];
      if (v && long === 'repeat') out += v;
      continue;
    }
    if (r === undefined) {
      // カナ以外（英数字・漢字など）はそのまま
      out += s[i];
      sokuon = false;
      continue;
    }
    if (sokuon) {
      out += r.startsWith('ch') ? 't' : r[0];
      sokuon = false;
    }
    out += r;
  }
  return out;
}

/** 外来語カタカナ → 英単語（施設名に頻出するもの）。長い語から照合する */
const LOANWORDS: [string, string][] = Object.entries({
  ホテル: 'hotel', リゾート: 'resort', イン: 'inn', スイート: 'suites', スイーツ: 'suites', ホステル: 'hostel', ヴィラ: 'villa', ビラ: 'villa', ロッジ: 'lodge', スパ: 'spa',
  ビーチ: 'beach', ベイ: 'bay', アイランド: 'island', マウンテン: 'mountain', レイク: 'lake', リバー: 'river', パーク: 'park', ガーデン: 'garden', ガーデンズ: 'gardens',
  タワー: 'tower', センター: 'center', プラザ: 'plaza', スクエア: 'square', ストリート: 'street', アベニュー: 'avenue', ロード: 'road', ブリッジ: 'bridge', ポート: 'port', ハーバー: 'harbor',
  ステーション: 'station', エアポート: 'airport', ターミナル: 'terminal', モール: 'mall', マーケット: 'market', ショッピング: 'shopping', アウトレット: 'outlets', ストア: 'store',
  レストラン: 'restaurant', カフェ: 'cafe', バー: 'bar', グリル: 'grill', キッチン: 'kitchen', ベーカリー: 'bakery', ダイナー: 'diner',
  ミュージアム: 'museum', ギャラリー: 'gallery', シアター: 'theater', アリーナ: 'arena', スタジアム: 'stadium', キャッスル: 'castle', パレス: 'palace', チャーチ: 'church', テンプル: 'temple',
  ユニバーサル: 'universal', スタジオ: 'studios', スタジオズ: 'studios', ディズニー: 'disney', ランド: 'land', シー: 'sea', ワールド: 'world', シティ: 'city', タウン: 'town', ヒルズ: 'hills', ビレッジ: 'village',
  ロイヤル: 'royal', グランド: 'grand', インターナショナル: 'international', ニュー: 'new', オールド: 'old', ノース: 'north', サウス: 'south', イースト: 'east', ウエスト: 'west', ウェスト: 'west',
  セントラル: 'central', ハワイアン: 'hawaiian', ハワイ: 'hawaii', ビレッジ_: 'village', オーシャン: 'ocean', ビュー: 'view', サンセット: 'sunset', サンライズ: 'sunrise', パシフィック: 'pacific',
  ヒルトン: 'hilton', シェラトン: 'sheraton', マリオット: 'marriott', ハイアット: 'hyatt', ウェスティン: 'westin', リッツ: 'ritz', カールトン: 'carlton', フォーシーズンズ: 'four seasons',
  インターコンチネンタル: 'intercontinental', ペニンシュラ: 'peninsula', マンダリン: 'mandarin', オリエンタル: 'oriental', シャングリラ: 'shangri-la', ヒルトンハワイアンビレッジ: 'hilton hawaiian village',
  アウトリガー: 'outrigger', モアナ: 'moana', サーフライダー: 'surfrider', アストン: 'aston', トランプ: 'trump', ホクラニ: 'hokulani', カハラ: 'kahala', アラモアナ: 'ala moana',
  スターバックス: 'starbucks', マクドナルド: 'mcdonalds', コストコ: 'costco', ターゲット: 'target', ウォルマート: 'walmart', ティファニー: 'tiffany', ルイヴィトン: 'louis vuitton',
  ニューヨーク: 'new york', ロサンゼルス: 'los angeles', サンフランシスコ: 'san francisco', ラスベガス: 'las vegas', ロンドン: 'london', パリ: 'paris', ソウル: 'seoul', バンコク: 'bangkok',
  シンガポール: 'singapore', ホノルル: 'honolulu', ワイキキ: 'waikiki', グアム: 'guam', サイパン: 'saipan', バリ: 'bali', セブ: 'cebu', タイペイ: 'taipei', ダイヤモンドヘッド: 'diamond head',
  ナショナル: 'national', ユニオン: 'union', マーケットプレイス: 'marketplace', ショップス: 'shops', ゴルフ: 'golf', クラブ: 'club', カントリー: 'country', ウェディング: 'wedding', チャペル: 'chapel',
}).map(([k, v]) => [k.replace(/_$/, ''), v] as [string, string]).sort((a, b) => b[0].length - a[0].length);

/** カタカナ語を外来語辞書で英語に置き換え、残りはローマ字化（r→l の揺れ版も返す） */
export function loanwordVariants(input: string): string[] {
  const s = toKatakana(tidy(input));
  if (!hasKana(s) || hasKanji(s)) return [];
  const words: { en?: string; kana: string }[] = [];
  for (const chunk of s.split(/[\s・･=＝]+/).filter(Boolean)) {
    let i = 0;
    let rest = '';
    while (i < chunk.length) {
      const hit = LOANWORDS.find(([k]) => chunk.startsWith(k, i));
      if (hit) {
        if (rest) words.push({ kana: rest });
        rest = '';
        words.push({ en: hit[1], kana: hit[0] });
        i += hit[0].length;
      } else {
        rest += chunk[i];
        i++;
      }
    }
    if (rest) words.push({ kana: rest });
  }
  if (!words.some((w) => w.en)) return [];
  const plain = words.map((w) => w.en ?? toRomaji(w.kana, 'drop')).join(' ');
  const lish = words.map((w) => w.en ?? toRomaji(w.kana, 'drop').replace(/r/g, 'l')).join(' ');
  return [...new Set([lish, plain])];
}

/**
 * 検索語から、外部サービスに投げる表記の候補を作る（重複なし・優先順）。
 * - そのままの語
 * - 外来語を英語に置き換えた語（ワイキキビーチ → waikiki beach）
 * - ローマ字の r→l 揺れ版（ハレクラニ → halekulani）※ハワイ語などの地名に強い
 * - 素のローマ字（harekurani）
 */
export function queryVariants(q: string): { original: string; latin: string[] } {
  const original = tidy(q);
  const latin: string[] = [];
  if (hasKana(original) && !hasKanji(original)) {
    latin.push(...loanwordVariants(original));
    const kana = toKatakana(original).replace(/[\s・･]+/g, '');
    const r = toRomaji(kana, 'drop');
    latin.push(r.replace(/r/g, 'l'), r);
  } else if (hasLatin(original) && !isJapanese(original)) {
    latin.push(original.toLowerCase());
  }
  return { original, latin: [...new Set(latin.filter((x) => x && x !== original))] };
}

/** 比較用の形を全部列挙（カナ名はローマ字形も含める） */
export function comparableForms(name: string): string[] {
  const n = normalize(name);
  const forms = new Set<string>([n]);
  if (hasKana(n) && !hasKanji(n)) {
    const r = toRomaji(n, 'drop');
    forms.add(r);
    forms.add(r.replace(/r/g, 'l'));
  }
  return [...forms].filter(Boolean);
}
