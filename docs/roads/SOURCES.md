# 道路に使う資料と精度

2026-12-28 取得・照合。既存の[地図・道路・街路の資料](../data.md)、[素材の出典](../../public/kokusai/credits.txt)を併用。ユーザーの検索語や出発地、走行ログを収集せず、配信元の静的データだけで補足する。追加の地図データは [利用条件](../../public/roads/NOTICE.txt) を同梱。標識や通行可否の判断に使える精度はない。

## 追加した三つのデータベース

[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。派生データベースと生成処理をこのリポジトリで提供する。取得元は [Geofabrik 九州版](https://download.geofabrik.de/asia/japan/kyushu.html)。ファイルは gzip 内の JSON。v2 と w1 の区画は元の lanes と同じ Web Mercator z12。1区画の辺がワールド128単位で、ワールド座標の原点は (3504, 1736) 区画の北西隅。各辺の中点を含む区画に格納し、周辺も読んで境界をつなぐ。距離換算は [撮影条件](COURSES.md) 参照。以下の格納刻みは地図の実精度ではない。

### 車道属性 v2

基点の 2026-12-17 版 lanes に [2026-12-21 版の PBF](https://download.geofabrik.de/asia/japan/kyushu/kyushu-261221.osm.pbf) を照合。取得時に同じ17日版はアーカイブから取得できなかった。21日版の配布元 MD5 は `473f746b8f4c2e2d448d61e66235b4dd`、取得品 SHA-256 は `1545ccc17564354c289a2f33acbe087470b363da4f35c5cc0019fa57d6f4a9cb`。過去版は配布終了することがある。

- 方向を保った両端を **1/128 単位**（約0.54 m）の元の刻みで丸め、道路分類・トンネル区分・区画を含めて一意に一致した線分594,833/594,889行、点13,515/13,516行が対象。期間中の編集、同じ位置の重複、不一致を最近傍で補わない。地図記録も現地調査時期はまちまち。
- 追加属性がある線分121,770行。幅の数値978、概算幅の区分19,022、旧インポートの文字で書かれた幅区分79,441、左側情報8,659、右側7,330、表面のコンクリート397、左右の歩道素材1,168、車線標示あり／なし8,467、条件指定のない非対称の車線配分1,365、逆方向1、層5,807、方向付き停止位置625。量子化で別の節点が重なった133行には元の節点番号を保持。件数は重複する。
- 点の追加記録は無標示705、標示あり3,751、信号付き横断4,304、点字ブロックなし407、あり303。信号単独と横断を分ける。横断標示の分類は [変換規則](../../scripts/roads/pack.py) による。横断の種類が記録されていてもゼブラの寸法や色は未確認。防護柵134線分の座標は元の区画内 1/1024 単位に量子化。
- 配列は順に版2、対応する lanes 展開バイト列のSHA-256、行数、追加線分、追加点、別節点、防護柵。追加線分は元の0始まりの行番号、左、右、幅dm、幅区分、車線標示、コンクリート、層、逆方向、順方向車線数、歩道素材、停止位置ビットの順で末尾0は省略。左右は元の線の向きで 0不明・1なし・2あり・3別経路・4路側帯。幅区分の境界は1.5、3、5.5、13 mで古い記録には10を加算。素材は左＋右×4、停止位置は始点逆方向1・終点順方向2。追加点は行番号と横断種別＋点字区分×4。続く値が一つなら歩行線の向き（+xから+z向きに0〜179°）、二つなら同じ横断歩道上の対となる点への差分 x, z（1/128単位）。別節点は行番号と始終の識別子。
- 21日版で `highway=footway`、`footway=crossing` の両方があり、線と点それぞれに標示の記録がある箇所を節点番号で照合。橋・トンネル・別層・立入不可・明示の安全島は延長しない。一本の線が二つの標示点を中間節点なしに通る場合、両方向の参照を格納（1,326点）。それ以外は点の前後が1 m以上で向きの内積0.965以上のときに角度を格納（3,613点）。一意でない角度や点の情報がない信号では推定しない。角度を採用しない場合は車道の法線を使う。
- 88区画、363,282 B。開発中の v1（352,051 B）を v2 で置き換えた。空の区画はリクエストしない。読み出す前に版・ハッシュ・行番号・範囲を検査し、Web Crypto 非対応、欠測、破損、タイムアウト時は追加属性を捨て、元の車道情報を使用する。元の線分もない時は既存経路の帯を残す。

### 歩道 w1

基点の 2026-12-17 版 `walk-*` と `walk-info-*` の組を既存の読取器（SHA-256照合あり）で結合。歩道が併設された車道と、独立した歩行者用の道を区別し、歩行者の照合時にだけ取得する。経路探索には使わない。

- 有向辺の重複を統合し、分類が衝突する同一点対と丸めて潰れた4行は除外。近い車道との誤対応が起き得る独立歩道、未舗装の独立歩道、階段、横断を保持。遠く離れた単独の道では幅2 mの簡易表現が元からある。
- 版1、区画ID、行配列。各行は始点 x, z、差分 dx, dz（1/256 単位、約0.27 m）、種別 1歩行者用、2階段、3横断に未舗装なら8を加算。種別順に63,387、3,443、11,554行。76区画、626,373 B、最大131,497 B。歩行者の経路上で距離と向きが一致する辺だけを候補とする。氏名、道路名、通学先、移動履歴を含めない。

### 車道に沿う別線の歩道 s1

v2 と同じ21日版のうち `highway=footway` と `footway=sidewalk` の両方が記録された線を使用。閉じた輪、通り抜け不可や私有の指定、面、トンネル、層が不明な文字列または絶対値6以上は対象外。自動車でも歩道の**位置**を引くための別表で、通行許可や道路の接続は推測しない。

- 119,255線分を平面上で0.18 m以内で簡略化。長い線を各軸120 m以下で分割し、中点の Web Mercator z14 に振り分ける。元の収録区画内の非空274区画、13,028列、101,276線分、386,859 B。最大16,246 B。橋1,790、素材6,134、幅349線分。いずれも分割後の数で延長比ではない。
- 版1、区画ID、行配列。各行は属性、北西端からの x, z、後続の dx, dz 組（すべて1/256単位）。属性の下3ビットは 2不明・3コンクリート・4アスファルト・5敷石、8は橋、次の4ビットは層＋5、256以上の桁は幅dm。取得は経路付近のみ。車道との位置関係は [照合処理](../../drive/roads/sidewalks.ts) および [比較結果](ITERATIONS.md) を参照。外縁や切り下げの実測ではない。

### 再現手順

Node 24.22.3、Python 3.12、osmium 4.2.0。リポジトリ直下で既存の公開データを入力とし、空の一時ディレクトリを出力先にする。Vite や再生側には Python 依存を追加していない。

```sh
OUT=$(mktemp -d)
python3 -m venv "$OUT/venv"
"$OUT/venv/bin/pip" install osmium==4.2.0
"$OUT/venv/bin/python" scripts/roads/pack.py /path/to/kyushu-261221.osm.pbf "$OUT/v2"
node scripts/roads/paths.mjs "$OUT/w1"
"$OUT/venv/bin/python" scripts/roads/sidewalks.py /path/to/kyushu-261221.osm.pbf "$OUT/s1"
python3 scripts/roads/bridges.py "$OUT/b2"
diff -qr "$OUT/b2" public/roads/b2
diff -qr "$OUT/v2" public/roads/v2
diff -qr "$OUT/w1" public/roads/w1
diff -qr "$OUT/s1" public/roads/s1
node scripts/roads/manifest.mjs --check
node --test tests/roads/*.test.mjs
```

同じ環境で2回生成し全438ファイルがバイト一致。圧縮ライブラリの差がある環境では展開後で比較する。静的配信では元の lanes と同様に .bin を展開せずそのまま配信する。派生データを更新する場合だけ版を分け、対象区画のリストと読取器・照合用試験も一緒に見直す。

## 形状と演出の区別

- 国土交通省 [Project PLATEAU の公開データ](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets) の県内の道路面として確認できたのは那覇市2020年度 LOD1。基点の tran を使用。[利用規約](https://www.mlit.go.jp/plateau/site-policy/)。道路の輪郭と内周が入力。塗装や車線数、歩道の段差、橋面の高さは含まない。
- [道路標識、区画線及び道路標示に関する命令](https://laws.e-gov.go.jp/law/335M50004002003) 別表第4・第6の図（中央線、車線境界線、車道外側線、横断歩道201、停止線203）を確認。表示例は区画線幅0.13 m、破線4 m・間隔4 m、外側線0.15 m、横断白帯0.47 m・間隔0.53 m、停止線0.36 m。信号付き横断で停止位置が不明な時の中心からの後退3.18 mは演出。実際の規制や信号の現示を表さない。無標示の記録を優先し、条件付き車線や黄色規制線を推測で描かない。
- 既存の [Poly Haven asphalt_02](https://polyhaven.com/a/asphalt_02) は [CC0](https://polyhaven.com/license)。舗装の粒度、目地、濡れ、汚れ、接地影は演出。国際通り固有の建物や広告、他社の地図・ゲームのテクスチャは移植しない。
- [国土地理院の道路縁、中心線、全国最新写真](COURSES.md#独立資料との見比べ) は検証用で、推定の正解を保証しない。実験配信の位置ずれ、取材時期、歩道や中央分離帯を含む区間に注意。地図情報レベルによる集計も併記し、大きな相違がある区間を一律に除外しない。

## 沖縄の幅員・車線数

国土交通省 [令和3年度全国道路・街路交通情勢調査](https://www.mlit.go.jp/road/census/r3/) の [沖縄県の箇所別基本表](https://www.mlit.go.jp/road/census/r3/data/csv/kasyo47.csv) を加工して集計した。[項目の解説](https://www.mlit.go.jp/road/census/r3/data/pdf/kasyorep.pdf) の (38) 幅員構成、(39) 車線数を参照。[利用条件](https://www.mlit.go.jp/link.html)。元ファイルは同梱しない。2026-12-28取得時 SHA-256 `5f835319609e847b34ea30f9a826c95398ff1c47058a8d7c7d2033a71dd55c79`。再集計は `python3 scripts/roads/census.py /path/to/kasyo47.csv`。1,102区間。延長では重み付けしていない。

- **車道幅員** は両側を合わせた値。中央帯・路肩は別で停車帯を含む。右左折のための付加車線は **車線数** に含まない。県内一般国道の2車線152区間で中央値6.5 m、4車線141区間で13.0 m、6車線24区間で19.6 m。主要地方道・一般県道の2車線は231・385区間でいずれも6.0 m。[道路構造令](https://laws.e-gov.go.jp/law/345CO0000000320) 第5条の区分ごとの車線幅も参照。
- 北谷町の一般国道58号の4区間（47300580320〜350）は6車線、車道幅員19 m、中央帯3.6 m。1方向に単純に割ると車道は9.5 m。古宇利屋我地線（47602470010〜20）は車道部7.25 m、車道6.25 m、歩道は片側3 mで反対側0 m。
- 調査年が古く、値は区間の代表値。信号直前の増幅や橋ごとの局所断面を保証しない。個々の地点への貼り付けや正解データとしての誤差集計はせず、県内の寸法の妥当性を検討する材料にとどめる。

### 橋の縦断・横断 b2

[橋の資料、採用値、照合範囲と不足](BRIDGES.md)。2026-12-28、29に県の公表した橋長・幅員等と地図を照合。基点の `lanes` の橋の行を順にたどり、橋単位で推定した断面・高さ曲線を区画に分けた。© OpenStreetMap contributors、ODbL 1.0。県の写真や図面の転載・変形はしていない。経路探索、勾配の案内や通行の判断には用いない。

### 歩道と縁石の高さ

2026-12-28に [e-Gov 法令検索・平成十八年国土交通省令第百十六号](https://laws.e-gov.go.jp/law/418M60000800116) の[条文](https://laws.e-gov.go.jp/api/1/lawdata/418M60000800116)を確認した。第7条第2項は一般部の縁石高さを15 cm以上、第8条は縁石を除く歩道等の高さを標準5 cm、第9条は横断歩道への縁端の段差を標準2 cmとしている。いずれも車道等との差。第17条には乗合自動車停留所を設ける部分について別の標準がある。

- この寸法を一般部のセミフラット形式のモデルに使った。地図で歩道が確認でき、交差点の開口と干渉しない場合に限る。橋は断面ごとの余白に推定12 cmの歩道。道路への乗り入れ口、停留所の乗降面、道路ごとの設計基準や整備年を特定していない。実測や法令適合性を示すモデルではない。
- 側溝幅、縁石の面取り・目地、集水桝の形と間隔、舗装色、汚れは近接描画のための表現。施設台帳や通行可否としては使わない。条文・図面や写真の同梱なし。

## 既存の沿道データに対応する防護柵

2026-12-28、上記の九州版 OSM の `barrier=guard_rail` と、基点の `public/wayside` の rail を照合。z12の座標から原点を引き、8,832倍してシーン上の m に換算した両端を0.1 mで丸め、区画・向きも含めて両方で一意の場合だけ採用。134線分が一致。v2 に区画原点からの差を1/1024単位で収め、再生時に0.1 mに戻して支柱の位置をそろえる。両方とも OSM に由来する。同じ柵を重複して置かないための照合で、独立した位置検証は別途必要。

- 西原町千原周辺の長い柵（way 1486764658）、北東の短い柵（1503488773, 1503488776）、国頭村辺戸周辺（1148413032〜1148413034）を追加撮影。[撮影区間](../../scripts/roads/barrier-routes.mjs) の地理院航空写真の横断を照合した。大学西側の約9 mの道路に沿う緑地帯、北東の樹木の影、国頭村北部で幅約4〜6 mから約3.5 mへ細くなる道を確認。樹冠下で個々の支柱や板の色・形式は判別できない。地理院画像は同梱していない。
- [国土交通省の基準一覧](https://www.mlit.go.jp/road/sign/kijyun/bunya06.html)から[防護柵の設置基準](https://www.mlit.go.jp/road/sign/kijyun/pdf/20040331bougosaku.pdf)で、車両用防護柵の高さの原則（路面から上端0.6〜1.0 m）と端部処理を参照。既存の上下二段の板と支柱に合わせて、上端約0.86 mの波形鋼板、ボルト、足元、終端の折り返しを道路側で作図。断面・基礎・色・端部形状は表現上の推定。実物の寸法や防護性能を示さない。

## 電線の支点と通行位置

2026-12-28、基点の `public/power.json` の単独点445個と電線1,638区間を、`drive/scenery.ts` が柱にする両端座標で重複除去。緯度経度を同じメルカトル座標に変換し小数第4位に丸めて、上記の九州版 PBF のノードを照合した。再現は `python scripts/roads/power-records.py kyushu-261221.osm.pbf > /tmp/supports.jsonl`。OSM の更新で結果は変わる。

- 柱として描画される1,706地点のうち、単独の `power=tower` が1,115、`pole` が445、`transformer` が3、`portal` が1。残る126地点に power 属性なし、16地点には複数ノード。端点が必ず柱とは限らない。電線を含む既存データと同系統の検算。新規配信なし。
- [辺戸付近の柱](https://www.openstreetmap.org/node/10685030067) は `pole`。一方、[琉球大学の南側にある点](https://www.openstreetmap.org/node/14086967686) は送電線 1548771574 と 1548771584 に共通し、柱のタグなし。独立の照合には地理院の航空写真を使用。[追加コース](../../scripts/roads/support-routes.mjs) の gate 78 m と corner 80 m で舗装が左右に開く角、逆向き gate 129 m 付近では側道を確認した。影と解像度の制限があり、個別の柱の有無・直径・実際のすみ切り半径は確定できない。公道上の有効幅と通行位置は再生用の推定で、現地の道幅や運転判断には使えない。

## 一般道の法面

2026-12-28、基点の標高場と既存の土地利用の区画を使用。`public/street/soil.webp` と `soil-normal.webp` は [本体クレジット](../../public/kokusai/credits.txt) の地表用の色・凹凸・粗さの統合素材。Poly Haven の [Gravel Ground 01](https://polyhaven.com/a/gravel_ground_01)、[Grass Path 3](https://polyhaven.com/a/grass_path_3) 等、[CC0](https://polyhaven.com/license)。本体の地形と同じテクスチャを共有し、追加配布なし。盛土・法尻の位置や仕上げは標高の不整合を埋める視覚的な推定。施工状況や擁壁の位置を表す測量データではない。

### 全幅と外側の余白

同じ沖縄県の調査を列112〜117（先頭0）で再集計した。2026-12-28確認。2車線の一般国道152区間で、全幅・車道部・車道の中央値は13・8・6.5 m、幅が正の歩道233側は3 m。一般県道385区間は12・7.5・6 m、574側は2.6 m。一般県道で調査表上の歩道が0・1・2側の区間はそれぞれ59・78・248、全幅の中央値は7・10・13.45 m。地図の歩道線の欠落を、この調査の0側に読み替えることはできない。

- [道路構造令第8条](https://laws.e-gov.go.jp/law/345CO0000000320#Mp-At_8)の路肩の区分（第三種の0.75〜1.25 m、第四種の0.5 m等）も参照。両側に空地があり他の根拠が乏しい通過道路では推定1.25 mまで、片側の歩道が長く続く場合は対岸の未確認の余白を0.71 mまでとする試算に使った。道路の種級、現地の寸法、歩行可否を確定したものではない。
- 地理院の[実験用ベクトルタイルの属性](https://github.com/gsi-cyberjapan/gsimaps-vector-experiment#属性等の仕様詳細)、[属性コード一覧](https://maps.gsi.go.jp/help/pdf/vector/attribute.pdf)、[データ仕様](https://maps.gsi.go.jp/help/pdf/vector/dataspec.pdf)を2026-12-28に確認。`orgGILvl` は出典地理情報レベル。精度の保証値ではない。`rnkWidth` 0〜4 は幅員区分で境界は3、5.5、13、19.5 m。実幅員 `Width` とは区別する。z15中心線の幅員区分とz16左右縁の間隔が一致するかも確認。調査時期や取得対象の違いがあり、道路縁が区分を外れる点も集計に残した。ゲームはこれらの中心線・縁・写真を取得しない。

## トンネル

[坑口のデータと制限](TUNNELS.md)。2026-12-28に国土地理院の[標高タイル](https://maps.gsi.go.jp/development/demtile.html)を取得し坑外の道路上で標高を補間、集計。出典「国土地理院」、地理院タイル（標高タイル（基盤地図情報数値標高モデル））を加工して作成。[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)（公共データ利用規約第1.0版に準拠）、出典と加工の旨を[配布データの表示](../../public/roads/NOTICE.txt)にも記載。標高タイルそのものの再配布はない。元の経路網と地図は変えない。

- `public/roads/t1` の線と接続は基点の `public/lanes`（2026-12-17版）、[試験点](../../scripts/roads/tunnel-routes.mjs)は九州の2026-12-21版の坑口と接続道路上。© OpenStreetMap contributors、ODbL 1.0。試験の経路検索も本体のもの。現実との照合には名護市の[トンネル点検結果と長寿命化修繕計画](https://www.city.nago.okinawa.jp/kurashi/2018071800601/)を参照。記載寸法との比較のみ。図面・写真の転載なし。
- 国交省[道路照明施設設置基準](https://www.mlit.go.jp/road/sign/kijyun/pdf/20251001syoumei.pdf)5章をトンネル内の明るさの変化の参考にした。個別の灯具配置、調光や気象は不明。資料の確認日はいずれも2026-12-28。

## 立体交差の照合

- 基点の `public/lanes` のうち点・長さゼロ・種別10を超えるものを除き、投影整数座標で交差を集計。`python scripts/roads/bridge-crossings.py`（NumPy、Shapely 2）。594,180行、橋フラグ5,199行。内点同士で交わる組934件のうち、片方だけ橋のもの912件、両方が橋のもの22件（両向きにカウント）。同じ橋に複数の行、方向、交差道路が含まれ得る。この数は橋の数でも立体交差の確定数でもない。
- OpenStreetMap © OpenStreetMap contributors、[ODbL](https://www.openstreetmap.org/copyright)。前掲のGeofabrik九州抽出と照合。名護東道路・幸地川橋付近 (127.9979031, 26.5834436) は [橋](https://www.openstreetmap.org/way/274795867) が layer=1・2車線、[下道](https://www.openstreetmap.org/way/1282072489) と別。糸満 (127.6652925, 26.1291560) は国道331号の [1車線のランプ](https://www.openstreetmap.org/way/479845132) と [2車線の本線](https://www.openstreetmap.org/way/124890039) が一方通行・橋・layer=1、[下道](https://www.openstreetmap.org/way/993559151) は2車線。OSM由来の経路・線・タグ相互の一致は独立検証に含めない。
- [国土地理院の地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)の全国最新写真（シームレス、z18）・地図情報・標高タイルを2026-12-29に手元で参照。名護東道路約1,998 mの前後16 m、糸満約468 mの前後16 mで上の道の連続と並走を確認。名護のDEM5A（z15）で交点付近28.74 m、下道方向おおむね±20 mで28.39〜30.33 m。基点の広域地形では約58 mになる。DEMは路面や橋桁の実測高として使わず、橋の相対高、影、形状は演出上の推定とした。カメラから見えない下部構造や遮蔽された道は写真で実証できない。写真とDEMの追加配信なし。再照合には各区間別のローカル保存先を用意。

```sh
COURSES=pass-okita-car STATION=1998 FETCH_GSI=1 node scripts/roads/reference.mjs "$REF_NAGO"
COURSES=pass-okita-car STATION=1998 node scripts/roads/transects.mjs "$REF_NAGO" "$SLICES"
COURSES=itoman STATION=468 FETCH_GSI=1 node scripts/roads/reference.mjs "$REF_331"
COURSES=itoman STATION=468 node scripts/roads/transects.mjs "$REF_331" "$SLICES"
```

## 経路全体での歩道の選択

2026-12-29 作成。© OpenStreetMap contributors、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。この節では上記の `lanes` と、行番号を照合済みの `v2`、独立した歩道線を表す `s1`、橋の断面 `b2` を再利用。道路台帳や歩道の実測資料を追加したものではない。地理院の全国最新写真 z18 は国頭村の道路両端と名護の山側・市街側を見比べるために利用。写真から歩道の指定や段差は確定できない。画像はデータに含めていない。

- `node scripts/roads/walk-votes.mjs "$NEW_DIR"` で新規ディレクトリに出力し、`diff -qr public/roads/a1 "$NEW_DIR"` で一致を確認。元の線分594,889行のうちグラフに採用した594,847件と点記録を調べた。交差点の全てを横断可能とは扱わない。塗装の記録と向きの対応が取れた点7,804件、道路に沿った歩道線が一方に寄る線分29,751件、左右の地図属性で差がつく線分3,124件、歩道が片側にある断面既知の橋44件の計40,723件（反復87で慶留間橋8辺増）。歩道線の判定は約1.5 mごとに最低4標本かつ55%以上に片側の根拠があり、反対側を支持する標本のない場合に限る。
- `a1` は gzip JSON 145区画、計431,023 B、最大38,380 B。親の `lanes` 区画を縦横2分割し中点で所属を決定。先頭に版1・区画名・親の展開後SHA-256、続いて親の行番号順に、左右の強さ（線分の左を正、絶対値は歩道線1、属性2、橋3、点0）、親内座標 x,z、差分 dx,dz または点に対応する道路方向（180°周期）。単位は親同様ワールド座標の1/128、模型で約0.54 m。生成時とテストで親に照合。通常再生時は経路沿いだけをリクエストし、親を余計に取得せず区画・形式・値域を検査する。新しいデータに差し替える場合は版と `tiles.json` を更新する。
- 230 mを超える徒歩行程のみ。測線と投影先の差0.63 m以内、接線の内積絶対値0.88以上。塗装点は経路まで0.53 m以内とする。時期差や平行道、歩道線の中断で誤る場合がある。歩く側の映像上の推定に限り、交通規制、経路や横断歩道の位置・標示を上書きしない。

### 地形・海沿いの断面 h1

2026-12-29 作成。出典は国土地理院の[標高タイル](https://maps.gsi.go.jp/development/demtile.html)（[利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)）と © OpenStreetMap contributors（[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)）。[配布メモ](../../public/roads/NOTICE.txt)を同梱。基点[データ説明](../data.md)の2026-12-17九州版と本節の上で記した追加属性を使う。元の写真、標高タイル、経路網を別途配布せず、道路の描画に必要な区画を切り出す。

- 基点の `public/walk-0..3.bin` の座標と `elevation-0..3.bin` の高さを同じノード番号で読む。元の標高は [walk-elevation.py](../../scripts/walk-elevation.py) が z14 の DEM10B と欠測補完の DEM5A/B/C から算出。基点での個々の標高タイルの測量年・ダウンロード日は不明。707,190点中606点が欠測。階段・構造物への接続と範囲外の15,509点を除き、691,075点を使用。車の経路探索、徒歩時間、バスの情報は変更しない。
- [ground.mjs](../../scripts/roads/ground.mjs) で経路と同じ投影を使用し、シーン1単位四方（換算約69 m）の観測点の平均と重心、計155,832セルにまとめる。格納座標はセル内を8分割した小区画の中心、標高は0.1 m刻み。入力以上の精度を意味しない。道路の向きや上下が違う点を同じセルに含むので、近傍の傾向だけを採用。橋の非接続交差と `b2`・`t1` の構造物、`v2` 防護柵と基点の `power.json` の柱位置を保護セル2,418個にまとめる（反復96Aで2,405個から再生成）。後者は電線の両端を含む。
- [strand.mjs](../../scripts/roads/strand.mjs) は基点の `public/wayside` の有向海岸線を向きを変えず約68 m以下に分け、上記セル近傍に絞る。区画内の始点・方向を1単位の1/32（約2.16 m）刻みで記録、同じ断片と長さ0を除いて80,523本。投影座標で南が +Z、外積が正の側が海。地図の汀線は、撮影時の潮位、防波堤上面、海底の高さを示さない。
- `h1` は一辺64単位（換算約4.4 km）のgzip JSON。257区画964,556バイト、最大11,490バイト。配列は版、区画ID、重心位置の差分とデシメートル標高の対、保護セル、海岸片の順。6番目がある場合は、海岸片の添字と標高上限（デシメートル）の対の列。対象経路に沿う区画のみ読み、準備に間に合わない、IDが異なる、数値・範囲が不正などの場合は既存の高さを使う。乗り物の移動開始後に遅れた補助地形を適用しない。
- [reefs.py](../../scripts/roads/reefs.py) で海岸片を接合。全辺の向きが原データに一致し、内周がなく、面積180 m²以上、周長450 m以下、約5.7 m内側にも陸地が残る小さな閉領域337個を抽出。このうち道路の線が約13 m以内にある2個は除外。地理院[標高タイル](https://maps.gsi.go.jp/development/demtile.html)の DEM10B z14（2026-12-29取得）で各領域の内側に入る画素中心を調べ、有効2,618、欠測787。有効3点以上かつ半数以上、最高点0.1～80 mを満たした214領域だけ、最高点に0.3 mの余裕を足して0.1 m単位で切り上げた。86区画の3,111片に記録し、15,075バイト増。岩礁の形や頂上の測量値ではない。細い尖峰や小さい護岸、標高原典より新しい造成や海岸線には特に不確実性がある。欠測を海面とは扱わない。利用条件・表示は上記の地理院資料と同じ。元タイルは配布しない。
- 検査は2026-12-29に取得した地理院 DEM5A/B/C の z15 をピクセル中心で双線形補間。構造物、欠測、異なるDEMの境を分離。これも地表面であり、z14と原典が重なる可能性がある。独立な道路面の標高検証には数えない。海岸からの距離も同じOSMに対する描画の整合性検査。地理院の航空写真とは形状・周辺土地利用を照合。検査用の元タイルはGitの外に置く。

```sh
node scripts/roads/ground.mjs "$OUT/raw"
python3 scripts/roads/reefs.py "$OUT/raw" "$OUT/dem" "$OUT/h1" --fetch-gsi
diff -qr "$OUT/h1" public/roads/h1
node scripts/roads/manifest.mjs --check
node --test tests/roads/{ground,ground-pages,shore,tide,retaining,grade-response}.test.mjs
```

### 海中道路の標高

2026-12-29取得。出典は国土地理院 [標高タイル（基盤地図情報数値標高モデル）](https://maps.gsi.go.jp/development/demtile.html) DEM5A、z15、[利用条件](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)。地図行と追加DBは上記 b2 と同じ。橋以外の限られた区間の推定に使用。公表標高は地表を示し、橋の路面、舗装の厚さや車道ごとの傾斜を測ったものではない。航空写真、標高タイル原本は配信しない。

[formation.py](../../scripts/roads/formation.py) が既存の東行の線をたどり、約40 m間隔で距離方向の前後8 m内、4 m刻みの有効値の中央値を cm で保管する。各点は地理院タイルの画素中心から欠測を除いた重み付き補間。重み0.55未満、欠測点あり、または区間内の標高差1.15 m超なら作成を中断する。元の路面と同じ0.138 mのオフセットを付ける。西行には同じ標高を距離比で転写。両方向とも同一の地理院標高での再検査は整合性検査であり、別の正解による評価には数えない。

[反復50](ITERATIONS.md#50海中道路の独立歩道と合流部) で両側の上下線の合流点まで延長。橋の西・中間・東の各線で24・57・40点を使う。[bank-paths.mjs](../../scripts/roads/bank-paths.mjs) が既存の OSM 由来の `walk-0.bin` と `walk-info-0.bin` の並びと連結を読み、地表の歩道と横断歩道を照合する。未舗装の明記、階段、橋、トンネルを除外。舗装指定のない歩道を舗装確認済みとは数えない。横断歩道の一端が車道線まで0.8 m未満で、もう一端から歩道網がつながることを要求する。歩道の両端と中点が同じ車道線の同じ側、横2.2〜8.5 m以内、車道への投影長が歩道長の0.91〜1.08倍の線分だけを採用した。端点は1/256シーン単位丸め。配信時は車道線と同じ1/128単位で x,z と親の縦断距離 m を保持。独立した5列62線分の投影長は合計3,108.372 m。路線検索用の点と辺には手を加えない。

`bridges.py` は同梱した [標高と照合用ハッシュ](../../scripts/roads/formation-heights.json) と照合した上記の徒歩網から、Node.js 24 と Python でオフライン再生成可能。地理院の配信と照合する場合は個別の作業ディレクトリで次を実行する。再配信で元データが変化した場合は差分を調査してから採否を決める。

```sh
python3 scripts/roads/formation.py "$OUT/dem" "$OUT/check-heights.json" --fetch-gsi
cmp "$OUT/check-heights.json" scripts/roads/formation-heights.json
python3 scripts/roads/bridges.py "$OUT/check-b2"
diff -qr "$OUT/check-b2" public/roads/b2
node scripts/roads/manifest.mjs --check
```

## 海中道路の地盤の高さを共有する実験

2026-12-29、国土地理院 [標高タイル DEM5A](https://maps.gsi.go.jp/development/demtile.html) z15、[利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)。橋などの構造物で値がないことがあり、5 m メッシュの DEM に細い縁石や側溝の高さを求められない。実景判読には[地理院の全国最新写真](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)も使用した。原画像と生の標高は配信しない。

`scripts/roads/earthwork.mjs` が `b2` の両側の取付道路を使い、z15 の画素中心をシーンの 1/16 単位で復元。同じ区画の lanes との照合に失敗した場合は生成しない。対象は海中道路周辺だけ。近い道路から81〜99 m、陸側で次の構造物につながらない端から145 mで徐々に元の島に戻す。地表が低い場合だけ推定車道高の13.8 cm下までを上限に加算する。海岸線は OSM 由来の `h1` を参照。標高0.30 m以下や欠測は除外。地図の汀線が取付部を斜めに横切るところは、標高1.2 m超の陸側から近傍2画素以上の支持が連続する場合に限って最大3画素分まで採用。低地には置かない。

`public/roads/f1/3503-1737.bin` は gzip 圧縮した版・区画・島・行・生成元の道路データの配列。各行は z・開始 x・東向きの加算値（5 cm 単位）で、値0と欠測を区別。370行21,684点。反復55から5要素目に同一区画の b2 の展開内容を収録。© OpenStreetMap contributors（[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)）、地理院標高と上記の橋梁資料を使用。従来の地形単独14,411 Bから19,896 Bになり、同じ地形が読み込めた場合は別途5,279 Bの道路ファイルを取得しない。地形の4要素と地表のサンプル値は変わらない。SHA-256 は `drive/roads/earthwork-index.json` に記録。基準の `public/0.png` は `ae83d93b9d6ea93c185e9ef9a88a582fb28e1fbfbcdf3c6cb65a0c8ca52ed005`。島や b2・h1 の変更時は再生成と照合が必要。配布条件は [NOTICE](../../public/roads/NOTICE.txt)。地盤の推定で、道路や駐車車両を測量した値ではない。

```sh
PYTHON=python3 node scripts/roads/earthwork.mjs DEM_CACHE fresh-folder --fetch-gsi
cmp fresh-folder/index.json drive/roads/earthwork-index.json
cmp fresh-folder/3503-1737.bin public/roads/f1/3503-1737.bin
```

Python に Pillow と、島の標高画像を読む ImageMagick を使用。取得済みキャッシュでは `--fetch-gsi` を省く。配信元の更新は区別する。ブラウザでの採用条件は [接続案](INTEGRATION.md#海中道路での共通標高の試作) を参照。

### 盛土の進入路を横断する独立歩道

反復54、2026-12-29 再処理。© OpenStreetMap contributors（[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)）。上記の基点の徒歩網と同じ属性ファイルを照合。進入路中心の共有点から、歩道網への横断辺が同じ側で丁度2本あり、地上の車道の辺が盛土上の車道線に直接つながる場合に限る。横断辺は各2〜10 m、地図に記録のある横断表示を要求。上記の縦断距離への投影長による選別も実施。実際に描く段階で v2 の横断位置・向きと描画中の車道端も再確認する。

この条件を満たす海中道路の1か所の横断2辺（投影長13.240 m）によって、184.102 mの独立歩道7辺が追加で対応。b2 は計6列69辺3,292.474 mと横断2辺。11ページ9,008 B。ここでの長さは盛土の線への投影距離。歩道幅2 m・勾配・切り下げ・表面色は描画用推定。地図の確認点が増えたことと実測幅の有無は区別する。海中道路の標高と同じ再生成手順を使う。

## 路面の寸法と傷み方

2026-12-29に確認。反復57以降で使う素材は基点の `public/kokusai/` にある [asphalt_02](https://polyhaven.com/a/asphalt_02) と [concrete_pavement](https://polyhaven.com/a/concrete_pavement)。Poly Haven の[ライセンス](https://polyhaven.com/license)は素材が CC0。配布ページやサンプル写真の再配布は行わない。公称の範囲は一辺3,000 mm、1,800 mm。既存の768 px WebP の色、法線、AOと粗さを使用する。1画素あたり約3.9 mm、2.3 mmは撮影範囲からの換算。沖縄での実測値や路線別の舗装状態には対応しない。場面の1単位を69 mとして適用する。

沖縄県土木建築部「沖縄県道路舗装及び小規模構造物長寿命化修繕計画」（令和5年3月、[掲載元](https://www.pref.okinawa.lg.jp/machizukuri/dorokotsu/1012976/1013002/1035616/1013003.html)）を目視で照合した。

- [道路舗装編](https://www.pref.okinawa.lg.jp/_res/projects/default_project/_page_/001/013/003/hosouchoujumyouka.pdf)の写真1は補修・更新検討例。ひび割れやわだち掘れの集中が見える。修繕方法として切削オーバーレイを挙げている。劣化の強い写真を全路面の基準にはできないので、同じ大割れが等間隔で繰り返す表現を抑え、濃淡と光沢差を主体にした。
- [小規模構造物編](https://www.pref.okinawa.lg.jp/_res/projects/default_project/_page_/001/013/003/syoukibokouzoubutsuchoujumyouka.pdf)の写真2-1〜2-3で照明、標識、水平方向の白線と灰色の路面を確認。写真から個々の線や標識の位置を算出していない。写真の取り込みもなし。

雨の濃さ、端の湿り、車輪の通る帯、粒の大きさの揺らぎとパッチの配置は見た目の推定。自治体の点検履歴、実際のひび割れや水たまりの分布ではない。

## 破線の連続位置（2026-12-29）

`drive/roads/paint-index.json` は基点の `public/lanes`（© OpenStreetMap contributors、ODbL）だけから生成。対象は同じ車線数で方向の近い舗装路の線分列。1/128単位の端点で追跡し、区画を出入りする列の開始行（符号で向き）、元の行列の照合値、8 m周期の描画ずれ（1/1024 m刻み）を格納。欠測や列の変更ではその区画の線分列の端から始める。地図にない規制を示す情報や実測した塗装位置は含めない。`node scripts/roads/paint-seams.mjs --write` で再生成、同コマンドの引数なしで照合。基点と同じ出典・ライセンス。

## 車道のコンクリート（2026-12-29）

- 材質を選ぶ条件は既存の道路補足 v2 の `surface=concrete` 系（`pack.py` がコロンより前を参照）。参照した OpenStreetMap の地物は [那覇市の市道石嶺福祉センター線](https://www.openstreetmap.org/way/124867855) と [宮古島市の橋](https://www.openstreetmap.org/way/165924827)。双方に車線数2の記録あり。使用した属性はこの作業で配布済みの対応表から読み、最新の個別地物から直接上書きしない。OSMは入力であり外部正解には使わない。
- 国土地理院の航空写真 z18 を同じ進行方向で切り出して照合。石嶺は98、114、130 m、宮古島は3、19、35 m地点。石嶺は樹木・影と薄灰色の面、宮古島の橋は水に挟まれた明るい帯と横方向の暗い筋が見える。細かい舗装の種類、白線の種類・位置、目地の距離は写真から確定できない。補足なしでこの写真を使って材質を選ばない。
- 基点の地表素材 `street/soil.webp` と `street/soil-normal.webp` の同じ区画にある [Concrete Floor Damaged 01](https://polyhaven.com/a/concrete_floor_damaged_01)。[本体クレジット](../../public/kokusai/credits.txt)と[CC0](https://polyhaven.com/license)、提供元の公称寸法 5,000×5,000 mm を確認。既存の縮小・統合画像で明度、法線、粗さを参照し、色と濡れを演出する。舗装の劣化状況や目地割りは現地の記録ではない。追加の画像配布なし。

### 独立歩道の出力精度

反復62、2026-12-29。上記「盛土の進入路を横断する独立歩道」と同じ基点の `walk-0.bin` と付随する歩道情報を再処理。© OpenStreetMap contributors（[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)）。接続の採否を固定し、採用した節点の量子化をシーン単位の1/256から1/8,192（換算約8.42 mm、元データの位置精度ではない）へ変更。6列69辺の投影長合計3,292.474→3,292.787 m、うち横断2辺13.176 m。材質は上記の同梱済みCC0の石板を流用。歩道の幅と石板の模様は演出であり、写真からの仕上げ判定はしていない。

### 東側進入路

反復63、2026-12-29。同じ [OSM](https://www.openstreetmap.org/copyright) の徒歩網・横断属性・地上道の共有節点で確認、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。駐車場東側の歩道（東経127.947683 北緯26.340248〜127.949235 26.340349）を往復。横断中央付近（127.948404 26.340330）と航空写真の道路が交わることを確認。独立資料は国土地理院「全国最新写真（シームレス）」z18の224240〜224241、111177〜111178。白帯の本数・幅・退色までは判読困難。地図から横断の属性を採用し、描く幅は推定。位置の正解を同じ徒歩網から作らない。

`bank-paths.mjs` の横断の採否にも細かい座標を使用。歩道1辺と横断2辺を追加。歩道6列70辺、投影延長3,295.109 m。これに接続する横断2か所は各2辺、投影長13.176 m・14.157 m。横断は歩道板の延長に含めない。

### 海岸近くで地面を残す位置

反復79、2026-12-29。基点の `drive/wayside.json` と `public/wayside/*.bin`（© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)）を h1 の収録海岸線と突き合わせた。海岸自身は除外し、点または線を端から3 m以下ごとに調べ、18 m内に一つでも入る地物を全長残す。街路樹や生垣、灯具等の足元を不用意に切り崩さないための位置一覧で、標高値や傾斜を含まない。`drive/roads/shore-fixtures.json` は [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)、35点と59線分。既存の東・南座標を0.1シーンmに丸め、線は後ろ2値に終点までの差を同じ単位で格納。2,033バイト、再生成して照合。道路の初期モジュールに含み、個別通信なし。

```sh
node scripts/roads/shore-fixtures.mjs > "$OUT/shore-fixtures.json"
cmp drive/roads/shore-fixtures.json "$OUT/shore-fixtures.json"
```

### 低地で粗い標高が支路を持ち上げる場合

反復84、2026-12-30。基点の `public/naha-dem.bin`（Git上の追加 b0a993a、SHA256 `b605749a4d6af46f086fc9f241ce17917ac62b30e3d7f9820cd54c82ebbfb98e`）。出典は国土地理院 [標高タイル DEM5A](https://maps.gsi.go.jp/development/demtile.html) z15、[利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)。原資料の計測年や基点での取得日をGitの格納日からは推定しない。既存 `scripts/twin.py` が (28001,13906) を左上に2×2画素平均、dmで丸め、行内差分・gzip化したものを読む。読み出しは1536×1280、符号付き16ビット。元ファイルを再配布用に複製しない。

`node scripts/roads/level-ground.mjs` は各ワールド格子（この付近で一辺約69 m）の8×8標本とh1の既存値を比較。64標本すべて1.5～15 m、高低差2.5 m以下、h1が最高点より1.5 m以上高いときだけ中央値をdmに丸める。`drive/roads/level-ground.json` のキーは `floor(x)*65536+floor(z)`。204区画、3,881 B（gzip -n 883 B）。歩道段差を直接測った値ではない。DEM5Aと同じ系統の照合は自己整合性、別系統のDEM5Bや地理院ベクトルの道路縁は参考値として区別。未収録・海・細密造成・構造物保護域は既存処理のまま。アプリが通常検索でこのバイナリを新たに取得することはない。

### 共通標高での低地の補正

反復91、2026-12-30。反復84と同じ国土地理院の標高タイルに由来する既存の `public/naha-dem.bin`、広域標高 `public/0.png`、h1と判定済み204区画を使用。既存資料の年次・誤差を引き継ぐ。調整用に取得した新しいDEM画像は配布しない。主路面と独立した現地測量ではない。経路と補足の道路網は © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)、ODbL 1.0。 [地理院タイル利用上の注意](https://maps.gsi.go.jp/development/ichiran.html) に従い「国土地理院の標高タイルを加工」と表示する。

- 各区画中心から276 m以内、基準の傾き2%以下で強い不一致のない範囲。64地点で水面、無効値、標高18 m超、起伏2.5 m超を除外。海岸・構造物を避け、20 cm以上余裕を取り、1.5%勾配で抑制し平滑化。連続面積の条件を満たす3領域のみ。34.5 m格子の下げ幅をdm単位で切り捨て、同一行の連続値を圧縮。未記録は0。実際の補正勾配は量子化後最大1.739%。
- `node scripts/roads/lowland.mjs > "$OUT/lowland.json" && cmp drive/roads/lowland.json "$OUT/lowland.json"`。Node 24と既存のImageMagickを使用。1,300格子点、4,605 B、gzip -9n で1,355 B。共有標高を有効にする場合のみコードに含む。追加のページ取得なし。

### 両坑口の連動補正

反復96B、2026-12-30。© OpenStreetMap contributors（ODbL 1.0）の坑道・道路線を含む既存 t1、[国土地理院の標高タイル](https://maps.gsi.go.jp/development/demtile.html) DEM5A/5B（z15）を加工。両端の地表を共通の高さで調整する。実測した坑内の縦断はない。地理院の[利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)を参照。

- `pass-grid.mjs` は登録68本のうち長さ280 m以上、坑口両側の同系列の標高標本が各25 m以上・散らばり1 m以下・取付の勾配6%以内、共通の上方ずれが10 m以上あるものを選ぶ。h1の近傍点も両端で5 mを超える過大値を示し、半径700 m内に別の坑道・橋・立体交差がない4本。
- `pass-cuts.py` は地表の高さを17.25 m間隔（アプリ換算）で調べる。島の広域地形が1 m超高い点でのみ切り下げる。欠測は3格子より近い値を減衰させて推定し、それ以遠では切らない。平滑化後も局所の上限超過は0.5 m以内。坑口の半径最大600 m、外側35%で0に戻す。Webメルカトル座標、格納は0.1 m単位。既存の切り下げ量を重複加算しない。ダムの水面・トンネル内部・橋の下は道路面資料として用いない。
- `passes.json` は補正格子と既存t1の5枚、46,185 B（gzip -n9で17,433 B）。任意の共有標高モジュール内のみ。通常のマップ・道路版に格子を加えない。別照合に [地理院ベクトルタイル提供実験](https://maps.gsi.go.jp/development/vt_expt.html) のz15等高線を使用。開発3区間と別の1区間で13枚。生成・配信には含めない。DEMと由来が重なる場合がある。元資料の測量年は不明。
- 再生成の出力先を入力元から分ける。Python環境にPillowが必要。地理院のキャッシュがない初回だけ `pass-cuts.py` に `--fetch-gsi`、等高線の取得に `FETCH_GSI=1` を指定。等高線の入力名とSHA-256は標準エラーに出力する。

```sh
node scripts/roads/pass-grid.mjs > "$OUT/grid.json"
python3 scripts/roads/pass-cuts.py "$CACHE" < "$OUT/grid.json" > "$OUT/passes.json"
cmp "$OUT/passes.json" drive/roads/passes.json
node scripts/roads/height-locks.mjs
node scripts/roads/pass-contours.mjs "$CACHE"
node --test tests/roads/pass-ground.test.mjs
```

### 山道の補正の照合

2026-12-30、[地理院タイル・標高](https://maps.gsi.go.jp/development/ichiran.html) の DEM5A/B/C PNG z15、DEM10B PNG z14 で、切土前の地表と実際の舗装高さを別々に比較。参照できたのは10B。タイルをリポジトリや配布物へ含めない。画素中心を基準に双線形補間し、有効な重みが55%を下回る場合は除外。路面の左右対から描画上の0.002単位を引く。隣接標本には相関がある。地理院の地盤標高は舗装の測量値ではなく、歩行網・h1の由来と重なる。ここで示す値は独立検証に数えない。写真と道路中心は[慶留間の斜面](ITERATIONS.md#97慶留間の山道の法面と短い盛土)参照。

```sh
COURSES=shore-tokashiki-walk,kume,kume-school node scripts/roads/hill-elevation.mjs > /tmp/climb.jsonl
python3 scripts/roads/hill-score.py "$CACHE" /tmp/climb.jsonl --fetch-gsi
# 二度目以降は --fetch-gsi を外して同じタイルを使う
SHARED_HEIGHT=1 PORTAL_PAIRS=1 HILLSIDE=1 node scripts/roads/short-bank-contact.mjs
node scripts/roads/height-locks.mjs
node --test tests/roads/hillside.test.mjs
```

両案の地表または舗装で5 mm超変わる地点を同じ母集団として集計。出力配列は絶対差の平均、中央値、P95、最大（m）。`uncutGap` は元地表と造成後の路面との差で、切土・盛土を作った後の隙間の測定は別の `short-bank-contact` を使う。

### またきな大橋（2026-12-30）

- [名護市 管理施設の計画](https://www.city.nago.okinawa.jp/kurashi/2018071800601/)。[修繕計画](https://www.city.nago.okinawa.jp/kurashi/2018071800601/file_contents/712.pdf)と[もう一方の計画](https://www.city.nago.okinawa.jp/kurashi/2018071800601/file_contents/kyouryousyuuzenkeikaku.pdf)の市道羽地大川線、151番を照合。国土交通省[令和4年度道路メンテナンス年報](https://www.mlit.go.jp/road/sisaku/yobohozen/yobohozen_maint_r04.html)の点検表01-3、143745行でも2000年、橋長200m、幅11.3m。市資料2025年11月版の11頁は22・30頁と径間数が食い違う。旧版と詳細な設計・完成後の資料から2径間と判断。[PC建協 橋梁管理DB](https://www.pcken.or.jp/publications/database/)で旧工事名を照合。0118261と0125013の全幅は8.6mと6.5mで市の値と異なり、位置・幅員には使わない。
- 川崎秀明ほか「[羽地ダム湖水橋の設計](https://jpci.or.jp/data/symposium/1998/0810110.pdf)」1998年第8回プレストレストコンクリートの発展に関するシンポジウム論文集569〜570頁。同「[またきな大橋の動的解析による耐震設計と振動実験](https://jpci.or.jp/data/symposium/2000/1014130.pdf)」2000年第10回691頁。工事概要、支間、主塔と定着部の寸法、桁の勾配と常時満水位を照合。寸法の事実のみ使用。図面・写真・資料本文は配布しない。
- © OpenStreetMap contributors、ODbL 1.0。既存 lanes/3504-1733.bin の行4225と東側の2691、[way 164171568](https://www.openstreetmap.org/way/164171568)。整数座標を既存ローカル格子に直し、上の寸法と方向の推定を添えた1件。`python3 scripts/roads/extradosed.py | cmp - drive/roads/extradosed.json`。生成条件とデータは同梱。別の経路や追加の通信は不要。写真と図上の端の比較は[橋の資料](BRIDGES.md#またきな大橋の東側の取付け)参照。

### 比謝川大橋（2026-12-30）

- 嘉手納町 [橋梁長寿命化修繕計画](https://www.town.kadena.okinawa.jp/life/be7b88a152991b19f6f5abecc54a6a20a6ced2ca.pdf) 令和7年4月改訂版PDF4頁11番、7頁。[平成30年版](https://www.town.kadena.okinawa.jp/life/d6ae3d2b0166a1404dd5a8ac66c12f8fdcb4745c.pdf) PDF18、19、22頁で位置も確認。水釜大木線、橋長93m、幅員12.8m、2径間、1991年、下路の単純ランガー桁＋単純合成鈑桁。国交省[令和3年度の市町村橋梁](https://www.mlit.go.jp/road/sisaku/yobohozen/xls/r03/01-3.xlsx) 153178行と照合。[日本橋梁建設協会の橋梁年鑑](https://www.jasbc.or.jp/kyoryodb/detail.php?id=11281) に最大支間75.4mとRC床版、完工1990年。完工と架設は別欄。
- 国土地理院 [2023年度撮影](https://cyberjapandata.gsi.go.jp/xyz/nendophoto2023/18/224095/111158.png) と[全国最新写真](https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/18/224095/111158.jpg)。同じ画に見えるため1資料として照合。北の短い桁と南に寄った赤系の上弦材、横構の並び。約0.535m/画素で全長約169画素、上部工約136画素。遠近・視差・画像の位置ずれを含む概寸。画像を配布せず寸法の事実と方向の判断に限る。
- © OpenStreetMap contributors、ODbL 1.0。既存 lanes/3501-1736.bin 行3848、車道[170432613](https://www.openstreetmap.org/way/170432613)、橋外形1317119307、西歩道1459973239、東歩道1459973257を照合。北端127.7482328,26.3644934、南端127.7483032,26.3636831。既存の軸を使い `python3 scripts/roads/through-arch.py | cmp - drive/roads/through-arch.json`。元の道路データは独立した採点には使わない。

### 宮古の横断標示（2026-12-30）

`miyako-bars` は公開道路の開発用追加経路。既存の車道網で検索し、© OpenStreetMap contributors（ODbL 1.0）の lanes/3473-1757.bin 行576〜580にある交差点の前後を利用。[国土地理院 全国最新写真](https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/18/222302/112467.jpg)の同一画面で、交差点・沿道と横断の明るい帯を確認。タイル内の概略画素は東から (174,99)、(143,87)、(82,64)。z18はこの緯度で約0.54m/画素。個々の塗装幅や退色を実測できる解像度ではない。画像は再配布せず、横断の追加・位置調整には使用しない。

## 東平安名崎と海沿いの高台（2026-12-30）

- [宮古島市の景勝地](https://www.city.miyakojima.lg.jp/kanko/annai/keisyouchi.html)と[燈光会の平安名埼灯台](https://www.tokokai.org/tourlight/tourlight15/)。灯火の平均水面上43mから地上23mを引いた約20mは周囲が高台であることの傍証。測定経路から約1.4km離れているため、道路高の正解や補正値には使わない。
- [地理院の標高タイル](https://maps.gsi.go.jp/development/demtile.html)、[利用条件](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)。東平安名崎の例は [DEM5B](https://cyberjapandata.gsi.go.jp/xyz/dem5b_png/15/27803/14059.png)。標高の検査はz15の5A、欠測なら5B、画素中心から双線形補間して有効重み0.55以上。10Bの代用はしない。h1や元の地形画像と同じ系統の資料を含む。地表の推定値であり路面測量ではない。
- 宮古島北岸は[地理院ベクトルタイル](https://maps.gsi.go.jp/development/vt_expt.html) `experimental_bvmap/16/55579/28096.pbf` と `seamlessphoto/18/222318/{112384,112385}.jpg` を照合。shelf-06前半は作業場の可能性があり、後半の15〜20m等高線は内陸寄り。既存の標高が高いことだけで路面を上げない判断材料とした。画像や等高線の転写・再配布はない。

### 海岸の補助検査

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)、ODbL 1.0。既存の歩行網の観測位置をセルごとに集約したh1から高台の群を抽出し、各群で最も離れた2点の経緯度を小数7位に丸めた。これを車の通常検索に渡す。通行の可否は未確認。実装にこの経路表を渡さない。17本中、04、08、12、16の4本は候補固定後の採点用。最終保留の6本とは別。

`PRIOR` を82fbd73、`AFTER` を反復129の作業用複製とし、前者にも後者の `scripts/roads/shelf-*` をコピーする。Node 24、ImageMagick、Python＋Pillow、同じ本体データが必要。`OUT` と `DEM` は絶対パス。DEMキャッシュを新規に作る場合だけ採点コマンドの末尾に `--fetch-gsi` を追加する。

```sh
mkdir -p "$OUT" "$DEM"
for phase in development post; do
  (cd "$PRIOR" && node scripts/roads/shelf-profile.mjs "$phase") > "$OUT/prior-$phase.jsonl" || exit 1
  (cd "$AFTER" && node scripts/roads/shelf-profile.mjs "$phase") > "$OUT/after-$phase.jsonl" || exit 1
  python3 "$AFTER/scripts/roads/shelf-score.py" "$DEM" "$OUT/prior-$phase.jsonl" "$OUT/after-$phase.jsonl" || exit 1
done
```

5m間隔、橋と坑内を除き、主路面から舗装の設定値0.138mを引いた標高の絶対差と、5mずつずらした30mの勾配の絶対差。開発13本は5A 822点、5B 256点、照合SHA256 `26308a7667e1498e4b0cb315ad9ccf43818502283cc51e7cdd0776f1990b7d54`。事後4本は227点、86点、`2ceace9d75267dd8b4d69e1824cdf8fc1c38d9d18308eb277c9cd0fc06e742a9`。1mmの位置ずれ、経路の不足や群の混在、DEM欠測での中断も確認した。

### 橋と独立して記録された歩道

2026-12-30 UTC に既存の徒歩網、OSM 12月21日版の橋属性、[沖縄県の幅員・縦断](BRIDGES.md)を突き合わせた。OpenStreetMap contributors、ODbL 1.0。地図データであり歩道中心の現地測量ではない。既存登録16車道の周辺の歩行用道1,319本から、橋の全区間で `highway=footway`、`bridge=yes`、`layer=1`、位置・向き・長さ・歩道側と幅が整合した6橋8本だけに限定。路肩側の街路、短い接近、立体交差は対象外。

- [変換](../../scripts/roads/span-footways.mjs)の先頭に車道と歩道の way、始終点、節点数を明記。基点の walk・walk-info を実際に探索し、構造・歩道フラグを確認、既存 b2 の橋測点へ写す。1m以下の間隔で横断上の余裕を検査し、最も狭い来間でも25.6cm。実際の歩行者位置はさらに調整する。軸と断面を含む [対応表](../../drive/roads/span-footways.json) は2,396バイト、旧版の違う断面・軸や欠測時には使用しない。
- `node scripts/roads/span-footways.mjs | cmp - drive/roads/span-footways.json` で再生成確認。元の歩行経路に変更があれば抽出条件から再確認する。b2の縦断は推定を含み、地図の歩道中心に標高観測値があるわけではない。
- 瀬底は沖縄県『沖縄の橋梁2016』7〜10頁、国土地理院「全国最新写真（シームレス）」z18 [東](https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/18/224191/110925.jpg)・[中央](https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/18/224189/110926.jpg)・[西](https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/18/224186/110926.jpg)で高欄・橋脚・アーチ・車道と歩道の並びを確認。画像や図面の転用なし。撮影年・現況や通行許可の保証なし。

### またきな大橋下の湖面（2026-12-30）

[前掲の設計図](#またきな大橋2026-12-30)の常時満水位65mを橋脚との位置関係の参考にする。国土地理院「全国最新写真」[z17](https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/17/112148/55483.jpg)、[z18](https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/18/224297/110966.jpg) とその南隣を目視。色は濃い青灰から反射で明るくなる部分まであり、桁の影はその付近だけに落ちている。潮間帯のような浅瀬の帯は見えない。写真の撮影時点・貯水量・反射率は不明。参照写真を再配布しない。

再生成は固定基点の公開データから、NumPy・Shapely 2 で `python3 scripts/roads/reservoir.py`、`node scripts/roads/manifest.mjs`。配布する l1 の2つの距離は実行時にだけ併用する。[権利表記](../../public/roads/NOTICE.txt)参照。

- © OpenStreetMap contributors、ODbL 1.0。地図・街路は基点の `map`、`lanes` の3504-1733。橋の1辺、同じ区画の水域14、建物・道路・樹林。橋の登録と方位の照合は既存のまま。別の道路は中心から14m以上、建物から12m、樹林から4m控えた水域の外縁までの距離を下に丸める。地図線そのものに誤差、欠測、時点差がある。
- © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium。[10m 2021 v200](https://doi.org/10.5281/zenodo.7254221)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。基点の `land` を同じ格子で読み、80（水域）・50（橋面も含む人工地物）以外のセルへの距離を別に格納。50だけで水域とはしない。衛星の混合画素や位置差を含む。2021年の分類で現在の岸を確定できない。
- 格子の間隔はアプリの換算で8.625m、176×176点、距離を0.5m刻みで切り捨て。位置の精度は入力に依存する。湿った岸の幅、斜面と岩の色、光の減衰量は描画上の仮定。設計水位も上記地図も独立した評価用の標高データには数えない。

## 歩行位置の照合に使う街灯（p1）

2027-01-01に固定基点の `public/wayside` 103区画を照合。© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。元の `light` 行2,454本を17区画に分けた検索用の部分集合。収録済みの位置をそのまま使う。記録のない地域で本数・位置を補ったり、柱や規制を追加したりしない。点の年次と現存状況は個別には不明。柱の太さ、見た目、経路からの横距離の測り方は本体側の表現。地図の真値とみなす検証には使用しない。

- 再生成は `node scripts/roads/lights.mjs` と `node scripts/roads/manifest.mjs`。いずれも `--check` で書込みなしの照合。入力の街灯と列の比較、タイル違い・行順・範囲異常を `node --test tests/roads/street-lights.test.mjs` で検査する。
- 格納は gzip JSON の `[1,区画名,配列]`。各行は `[waysideの0始まりの行番号,東,南]`。基点と同じ投影で区画の北西起点を引いたアプリ上の0.1m単位の整数。1辺8,832m、3504-1736が投影原点。元の小数1桁を復元する単位で、測量精度ではない。元データとは別の17ファイルで合計19,723 B。徒歩時に位置が収録範囲の矩形から各軸345m以内なら、その区画を読み込む。欠測・取得失敗時は通常の幅と既知の支柱による配置を保つ。
- [地理院地図の全国最新写真とベクトルタイル提供実験](https://maps.gsi.go.jp/development/ichiran.html)、那覇市のPLATEAU地表マスクと既存の道路を重ねて確認。首里方面1,187m、`waylight-3490-1736-0` 50.1m、`waylight-3500-1738-5` 70.4m、`waylight-3501-1738-0` 1,124.05m。最後の2区間では、並行する独立歩道と車道、交差点に続く右左の歩道を区別。久米島では画像上の道路と地図の位置に差があり、路肩幅や街灯位置の十数cmの違いは判別できない。資料は検証専用で、写真はp1に含まない。
