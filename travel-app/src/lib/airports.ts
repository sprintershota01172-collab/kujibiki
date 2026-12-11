/** 主要空港（IATAコード・名称・タイムゾーン・座標）。フライト入力時のタイムゾーン自動設定に使用。 */
export interface Airport {
  code: string;
  name: string;
  city: string;
  tz: string;
  lat: number;
  lng: number;
}

const RAW = `HND|羽田空港|東京|Asia/Tokyo|35.5494|139.7798
NRT|成田国際空港|東京|Asia/Tokyo|35.7720|140.3929
KIX|関西国際空港|大阪|Asia/Tokyo|34.4347|135.2440
ITM|伊丹空港|大阪|Asia/Tokyo|34.7855|135.4382
UKB|神戸空港|神戸|Asia/Tokyo|34.6328|135.2239
NGO|中部国際空港|名古屋|Asia/Tokyo|34.8584|136.8054
CTS|新千歳空港|札幌|Asia/Tokyo|42.7752|141.6923
FUK|福岡空港|福岡|Asia/Tokyo|33.5859|130.4511
OKA|那覇空港|沖縄|Asia/Tokyo|26.1958|127.6459
KOJ|鹿児島空港|鹿児島|Asia/Tokyo|31.8034|130.7195
HIJ|広島空港|広島|Asia/Tokyo|34.4361|132.9194
SDJ|仙台空港|仙台|Asia/Tokyo|38.1397|140.9170
KMJ|熊本空港|熊本|Asia/Tokyo|32.8373|130.8551
KMQ|小松空港|金沢|Asia/Tokyo|36.3946|136.4067
MYJ|松山空港|松山|Asia/Tokyo|33.8272|132.6997
ISG|新石垣空港|石垣|Asia/Tokyo|24.3964|124.2450
MMY|宮古空港|宮古島|Asia/Tokyo|24.7828|125.2950
HKD|函館空港|函館|Asia/Tokyo|41.7700|140.8219
AKJ|旭川空港|旭川|Asia/Tokyo|43.6708|142.4475
NGS|長崎空港|長崎|Asia/Tokyo|32.9169|129.9136
OIT|大分空港|大分|Asia/Tokyo|33.4794|131.7372
KMI|宮崎空港|宮崎|Asia/Tokyo|31.8772|131.4486
TAK|高松空港|高松|Asia/Tokyo|34.2142|134.0156
OKJ|岡山空港|岡山|Asia/Tokyo|34.7569|133.8553
ICN|仁川国際空港|ソウル|Asia/Seoul|37.4602|126.4407
GMP|金浦国際空港|ソウル|Asia/Seoul|37.5583|126.7906
PUS|金海国際空港|釜山|Asia/Seoul|35.1795|128.9382
CJU|済州国際空港|済州|Asia/Seoul|33.5113|126.4930
TPE|台湾桃園国際空港|台北|Asia/Taipei|25.0777|121.2328
TSA|台北松山空港|台北|Asia/Taipei|25.0694|121.5525
KHH|高雄国際空港|高雄|Asia/Taipei|22.5771|120.3500
PEK|北京首都国際空港|北京|Asia/Shanghai|40.0799|116.6031
PKX|北京大興国際空港|北京|Asia/Shanghai|39.5098|116.4105
PVG|上海浦東国際空港|上海|Asia/Shanghai|31.1443|121.8083
SHA|上海虹橋国際空港|上海|Asia/Shanghai|31.1979|121.3363
CAN|広州白雲国際空港|広州|Asia/Shanghai|23.3924|113.2988
HKG|香港国際空港|香港|Asia/Hong_Kong|22.3080|113.9185
MFM|マカオ国際空港|マカオ|Asia/Macau|22.1496|113.5916
BKK|スワンナプーム国際空港|バンコク|Asia/Bangkok|13.6900|100.7501
DMK|ドンムアン空港|バンコク|Asia/Bangkok|13.9126|100.6068
HKT|プーケット国際空港|プーケット|Asia/Bangkok|8.1132|98.3169
CNX|チェンマイ国際空港|チェンマイ|Asia/Bangkok|18.7668|98.9626
SIN|チャンギ国際空港|シンガポール|Asia/Singapore|1.3644|103.9915
KUL|クアラルンプール国際空港|クアラルンプール|Asia/Kuala_Lumpur|2.7456|101.7099
CGK|スカルノハッタ国際空港|ジャカルタ|Asia/Jakarta|-6.1256|106.6559
DPS|ングラ・ライ国際空港|バリ|Asia/Makassar|-8.7482|115.1672
MNL|ニノイ・アキノ国際空港|マニラ|Asia/Manila|14.5086|121.0194
CEB|マクタン・セブ国際空港|セブ|Asia/Manila|10.3075|123.9790
SGN|タンソンニャット国際空港|ホーチミン|Asia/Ho_Chi_Minh|10.8188|106.6520
HAN|ノイバイ国際空港|ハノイ|Asia/Ho_Chi_Minh|21.2212|105.8072
DAD|ダナン国際空港|ダナン|Asia/Ho_Chi_Minh|16.0439|108.1993
DEL|インディラ・ガンディー国際空港|デリー|Asia/Kolkata|28.5562|77.1000
BOM|チャトラパティ・シヴァージー国際空港|ムンバイ|Asia/Kolkata|19.0896|72.8656
DXB|ドバイ国際空港|ドバイ|Asia/Dubai|25.2532|55.3657
DOH|ハマド国際空港|ドーハ|Asia/Qatar|25.2731|51.6081
IST|イスタンブール空港|イスタンブール|Europe/Istanbul|41.2753|28.7519
LHR|ヒースロー空港|ロンドン|Europe/London|51.4700|-0.4543
LGW|ガトウィック空港|ロンドン|Europe/London|51.1537|-0.1821
CDG|シャルル・ド・ゴール空港|パリ|Europe/Paris|49.0097|2.5479
ORY|オルリー空港|パリ|Europe/Paris|48.7262|2.3652
FRA|フランクフルト空港|フランクフルト|Europe/Berlin|50.0379|8.5622
MUC|ミュンヘン空港|ミュンヘン|Europe/Berlin|48.3537|11.7750
BER|ベルリン・ブランデンブルク空港|ベルリン|Europe/Berlin|52.3667|13.5033
AMS|スキポール空港|アムステルダム|Europe/Amsterdam|52.3105|4.7683
BRU|ブリュッセル空港|ブリュッセル|Europe/Brussels|50.9014|4.4844
ZRH|チューリッヒ空港|チューリッヒ|Europe/Zurich|47.4582|8.5555
GVA|ジュネーブ空港|ジュネーブ|Europe/Zurich|46.2381|6.1090
VIE|ウィーン国際空港|ウィーン|Europe/Vienna|48.1103|16.5697
PRG|プラハ・ヴァーツラフ・ハヴェル空港|プラハ|Europe/Prague|50.1008|14.2600
FCO|フィウミチーノ空港|ローマ|Europe/Rome|41.8003|12.2389
MXP|マルペンサ空港|ミラノ|Europe/Rome|45.6306|8.7281
VCE|マルコ・ポーロ空港|ヴェネツィア|Europe/Rome|45.5053|12.3519
MAD|アドルフォ・スアレス・マドリード＝バラハス空港|マドリード|Europe/Madrid|40.4983|-3.5676
BCN|バルセロナ＝エル・プラット空港|バルセロナ|Europe/Madrid|41.2974|2.0833
LIS|リスボン空港|リスボン|Europe/Lisbon|38.7756|-9.1354
CPH|コペンハーゲン空港|コペンハーゲン|Europe/Copenhagen|55.6180|12.6508
ARN|アーランダ空港|ストックホルム|Europe/Stockholm|59.6498|17.9238
HEL|ヘルシンキ・ヴァンター空港|ヘルシンキ|Europe/Helsinki|60.3172|24.9633
OSL|オスロ空港|オスロ|Europe/Oslo|60.1976|11.1004
ATH|アテネ国際空港|アテネ|Europe/Athens|37.9364|23.9445
DUB|ダブリン空港|ダブリン|Europe/Dublin|53.4264|-6.2499
KEF|ケプラヴィーク国際空港|レイキャビク|Atlantic/Reykjavik|63.9850|-22.6056
JFK|ジョン・F・ケネディ国際空港|ニューヨーク|America/New_York|40.6413|-73.7781
EWR|ニューアーク・リバティー国際空港|ニューヨーク|America/New_York|40.6895|-74.1745
LGA|ラガーディア空港|ニューヨーク|America/New_York|40.7769|-73.8740
BOS|ローガン国際空港|ボストン|America/New_York|42.3656|-71.0096
IAD|ワシントン・ダレス国際空港|ワシントンD.C.|America/New_York|38.9531|-77.4565
ATL|ハーツフィールド・ジャクソン空港|アトランタ|America/New_York|33.6407|-84.4277
MIA|マイアミ国際空港|マイアミ|America/New_York|25.7959|-80.2870
MCO|オーランド国際空港|オーランド|America/New_York|28.4312|-81.3081
ORD|オヘア国際空港|シカゴ|America/Chicago|41.9742|-87.9073
DFW|ダラス・フォートワース国際空港|ダラス|America/Chicago|32.8998|-97.0403
IAH|ジョージ・ブッシュ・インターコンチネンタル空港|ヒューストン|America/Chicago|29.9902|-95.3368
DEN|デンバー国際空港|デンバー|America/Denver|39.8561|-104.6737
LAS|ハリー・リード国際空港|ラスベガス|America/Los_Angeles|36.0840|-115.1537
LAX|ロサンゼルス国際空港|ロサンゼルス|America/Los_Angeles|33.9416|-118.4085
SFO|サンフランシスコ国際空港|サンフランシスコ|America/Los_Angeles|37.6213|-122.3790
SEA|シアトル・タコマ国際空港|シアトル|America/Los_Angeles|47.4502|-122.3088
SAN|サンディエゴ国際空港|サンディエゴ|America/Los_Angeles|32.7338|-117.1933
HNL|ダニエル・K・イノウエ国際空港|ホノルル|Pacific/Honolulu|21.3187|-157.9225
OGG|カフルイ空港|マウイ|Pacific/Honolulu|20.8986|-156.4305
KOA|エリソン・オニヅカ・コナ国際空港|ハワイ島|Pacific/Honolulu|19.7388|-156.0456
GUM|グアム国際空港|グアム|Pacific/Guam|13.4834|144.7960
SPN|サイパン国際空港|サイパン|Pacific/Saipan|15.1190|145.7290
YVR|バンクーバー国際空港|バンクーバー|America/Vancouver|49.1967|-123.1815
YYZ|トロント・ピアソン国際空港|トロント|America/Toronto|43.6777|-79.6248
MEX|メキシコシティ国際空港|メキシコシティ|America/Mexico_City|19.4361|-99.0719
CUN|カンクン国際空港|カンクン|America/Cancun|21.0365|-86.8771
GRU|グアルーリョス国際空港|サンパウロ|America/Sao_Paulo|-23.4356|-46.4731
SYD|シドニー国際空港|シドニー|Australia/Sydney|-33.9399|151.1753
MEL|メルボルン空港|メルボルン|Australia/Melbourne|-37.6690|144.8410
BNE|ブリスベン空港|ブリスベン|Australia/Brisbane|-27.3842|153.1175
OOL|ゴールドコースト空港|ゴールドコースト|Australia/Brisbane|-28.1644|153.5047
CNS|ケアンズ空港|ケアンズ|Australia/Brisbane|-16.8858|145.7552
PER|パース空港|パース|Australia/Perth|-31.9385|115.9672
AKL|オークランド空港|オークランド|Pacific/Auckland|-37.0082|174.7850
NAN|ナンディ国際空港|フィジー|Pacific/Fiji|-17.7554|177.4434
PPT|タヒチ・ファアア国際空港|タヒチ|Pacific/Tahiti|-17.5537|-149.6067
CAI|カイロ国際空港|カイロ|Africa/Cairo|30.1219|31.4056
JNB|O・R・タンボ国際空港|ヨハネスブルグ|Africa/Johannesburg|-26.1392|28.2460`;

export const AIRPORTS: Airport[] = RAW.split('\n').map((line) => {
  const [code, name, city, tz, lat, lng] = line.split('|');
  return { code, name, city, tz, lat: Number(lat), lng: Number(lng) };
});

export function findAirport(code: string): Airport | undefined {
  const c = code.trim().toUpperCase();
  return AIRPORTS.find((a) => a.code === c);
}

export function searchAirports(q: string, limit = 8): Airport[] {
  const s = q.trim().toUpperCase();
  if (!s) return [];
  const exact = AIRPORTS.filter((a) => a.code === s);
  const rest = AIRPORTS.filter((a) => a.code !== s && (a.code.startsWith(s) || a.name.includes(q.trim()) || a.city.includes(q.trim())));
  return [...exact, ...rest].slice(0, limit);
}
