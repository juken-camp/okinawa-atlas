# 掲載データ・利用条件・更新手順

2026年12月28日版。年度が異なるデータを重ねています。出願判断には沖縄県と各校の最新の発表を使ってください。

## 学校・学科・選抜

- [沖縄県の学校一覧](https://www.pref.okinawa.jp/kyoiku/edu/1008451/1008452.html)の[高校一覧（2026年9月版）](https://www.pref.okinawa.jp/_res/projects/default_project/_page_/001/008/452/202609_03.pdf)を加工。通信制・定時制の併置等を含む80行から県立59校・私立12校の所在地、郵便番号、電話番号、在籍数を突き合わせています。`contacts.json` 内の読み、略称、URL、検索用の別名等は編集情報です。通信制の学習センターや県外の本校は対象外です。高校からの募集を実施しない学校もあります。
- [国土数値情報 学校データ 令和5年度 沖縄県](https://nlftp.mlit.go.jp/ksj/gml/data/P29/P29-23/P29-23_47_GML.zip)を加工し、59県立校と私立10校の代表点を採用。エナジックスポーツ高等学院は[学校所在地](https://www.oshiro.ed.jp/enagicsports-hs/access/)の名護市瀬嵩296、沖縄中央高校は[開校に関する地元報道](https://www.miyakomainichi.com/news/news-191038/)と住所を照合し、旧伊良部高校校地内の[建物](https://www.openstreetmap.org/way/717053147)の中心付近を採用しました。校門までの徒歩距離や現時点の移転を保証するものではありません。イラスト・校舎模型は目印で、現物の形や敷地面積を示しません。
- [令和9年度 沖縄県立高等学校入学者選抜](https://www.pref.okinawa.jp/kyoiku/gakko/1008883/1008887/1041122.html)の募集学科、定員、特色上限、一般選抜の調査書と学力検査の比重、特別枠、通学区域規則・図、出願手順、日程を編集。参照元は `sources.ts`。全日制・定時制164課程で定員14,720人。通信制の泊250人・宜野湾80人は転編入者等を含む別枠です。私立は12校13課程。計179件の選択肢には、県立と代表的指標の統一ができない課程を含みます。
- JUKEN CAMP の [学校別データブック 3ed52c9](https://github.com/juken-camp/okinawa-koukou/tree/3ed52c9) と [入試情報 d1cd066](https://github.com/juken-camp/okinawa-nyushi/tree/d1cd066) を学科IDで照合。学校ガイド、年度別指標と選抜情報の要約を利用し、[高校図鑑](https://okinawa-zukan.jp/)、[入試のしくみ](https://okinawa-shikumi.jp/)、[合格に向けた学習](https://okinawa-goukaku.jp/) と役割を分担しています。合否追跡の個票は収録していません。
- `schools.json` の `courses[].v` は順に2026年度参考の偏差値・内申点・一般志願倍率、2027年度募集定員・特色選抜割合上限です。`special` は2026年度特色志願倍率。偏差値・内申点はJUKEN CAMPの目安です。`programs.json` に2025年度一般倍率、2027年度課程と比重等を収録。欠測は `null` とし、0や他学科の値で補いません。定員と実際の募集人員には差があります。学科再編により前年度と直接比較できない場合があります。
- `selection.json` は県立164課程の特色選抜の要約と学校資料ページ。学校別データブック等の情報をベースに、164課程すべてに学校公表資料に基づく要約を掲載しています。照合した資料は[入試案内の確認記録](admission-2027.md)を参照。出典区分、資料確認日、訂正・差し替えの注意点を持ちます。提出書類や資格条件すべてを網羅するものではありません。学区は41市町村と区域の追加指定を扱います。境界にある住所や特別な事情は学校へご相談ください。
- 更新には Python と Poppler の `pdftotext` が必要です。地図の位置と公式URLの有効性、各校の資料改訂日、学区指定、入力と掲載の年度、定員・欠測集計、各ページの案内文を再確認し、テストの期待値も見直します。

```sh
python scripts/directory-check.py 202609_03.pdf
python scripts/admission-check.py koukou-index.html nyushi-index.html 09hijyu4.pdf
```

## 誰が撮影した写真か

学校詳細の「写真・出典」と [photos.json](../photos.json) に写真ごとの作者・原典・ライセンスを記録しています。県立57校のJPEGは[学校別データブックの掲載ファイル](https://github.com/juken-camp/okinawa-koukou/tree/b70b8653047f773d0e40b199f1eaa66ca1e803bf/images)を利用。私立は沖縄尚学・興南・昭和薬科大学附属・沖縄カトリック・八洲学園大学国際・ヒューマンキャンパス・Nの7校を Wikimedia Commons の縮小画像から収録。トリミング・縮小・WebP形式への変換を含む加工分も原典と同じ条件です。利用条件の確認ができなかった学校は模型を使います。

## 通学経路・交通

- 徒歩圏は学校側の道路上の点を終点とし、徒歩経路と同じ道路網の辺を逆順に探索します。片道の向き、段差の回避指定、つながっていない立体交差を保持し、道路の途中で時間を超えた部分は描きません。塗り分けは地表標高に合わせた目印です。標高差は所要時間に加算しません。道路までの未計算区間は画面に表示します。校内の独立した64節点以下の経路しか見つからない場合は、100m以内でより大きな道路網につながる候補を優先します。通学区域や学校が指定した通学路を示すものではありません。

- 全71校について、駅・バス停から学校までの326区間を学校へ向かう順で計算しています。バス停283件のうち98件は国土交通省「[国土数値情報 バス停留所（2022年度）](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P11-2022.html)」（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)）の沖縄県分2,874件から補った参考地点です。停留所名、座標、事業者、当時の系統を抽出し整理したものが `public/p11-22.bin` です。版の異なる2010年度版は使用していません。検索結果と学校案内に年度を表示し、現行の直通候補の判定には利用しません。
- 学科比較では、同じ出発地、徒歩速度、階段の指定で、徒歩・ゆいレール・バスごとにそれぞれの通学ルート画面と同じ計算の先頭候補を使います。[直通バスの対象](bus-days.md)は沖縄本島、久米島、宮古、石垣の一部です。対象日と乗降順に合う事業者資料を優先します。「候補なし」は収録データと設定の範囲で候補を返せなかった場合の表示です。運行時刻は案内しません。乗車前と降車後の徒歩を別々に分に切り上げます。比較表ではゆいレールのみ標準乗車時間を加え、バスは徒歩合計だけを表示します。停留所名や乗降駅、バス系統、入力した時刻は比較表の印刷にも共有リンクにも含めません。

- [Geofabrik 九州版](https://download.geofabrik.de/asia/japan/kyushu.html)の `kyushu-261217.osm.pbf` を加工。`public/walk-*.bin`、`public/road-labels.bin`、`public/bus.bin`、`rail.json` の線形と駅位置、OSM由来の位置や地物データは [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の派生データベースで [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) に従います。リポジトリで加工データと手順を提供します。
- 4地域の道路網707,190点を地域別に圧縮。Web Worker の A* で2地点間、Dijkstra 法で到達圏内の学校を探索します。歩行禁止タグ等を扱いますが、道の幅、現況、通行可否や安全性は現地で確認してください。登録漏れ、工事、私道、海を隔てる移動等により検索できないことがあります。端点から検索道路までの区間・信号待ちなどを含まない参考値です。
- 通学路の下見は同じOSMの歩行用道路に紐付けた `public/walk-info-0.bin` 〜 `walk-info-3.bin` を使います。`scripts/paths.py` と `scripts/walk-pack.py` で道路網と同時に生成。対応する道路網の件数とSHA-256を検査し、不一致時は道路の記録を表示しません。通り名・照明（`lit=yes/no`）・路面（未舗装等の明示）・道の種類（歩行者用の道、横断、階段、歩道属性）は独立した項目です。`sidewalk=left/right` などは片側の記録も含みます。記録がない場合に歩道なし・照明なしとはみなしません。開始・終了位置が道路の途中にあるときは実際の経路と重なる部分だけを集計します。区間表示の端数は丸めるため、合計とわずかに異なることがあります。道幅、夜間の安全や現在の通行可否は現地で確認してください。
- [国土地理院の標高タイル](https://maps.gsi.go.jp/development/demtile.html)を加工。DEM10Bと一部の5mメッシュから標高を補間した `public/elevation-*.bin` に706,584地点分を収録。606地点は欠測です。格納単位0.1mは精度を示しません。地形は道路面と異なるため橋・トンネル等の不確かな区間を集計から除き、短い距離の急変動を平滑化します。坂道の目安としてご覧ください。
- [バスの事業者資料](bus-days.md)はOTTOPと情報提供者のGTFSデータを加工したもので、乗る日と乗降制限を確認します。[配信ごとの出典](../public/bus-days/NOTICE.txt)を確認できます。従来の地図資料は経路がつながる265区間から乗車順に合う直通候補を抽出したもので、日付・利用制限が未確認です。運賃・乗り換え・発車時刻や実際の運行状況は案内しません。[ゆいレール](https://www.yui-rail.co.jp/)の各駅の運賃案内から普通運賃・通学1か月と3か月・標準乗車時間の数値を参照し、19駅342方向の整合性を確認。照合できない6か月の金額は掲載しません。駅や停留所までの道路距離と、乗車区間を分けて表示します。時刻・定期券の適用条件や実際の費用は事業者へご確認ください。

### 水辺の目印

[地名・代表点と別名](../public/guide-shores.bin)は © OpenStreetMap contributors の九州版から抽出した [ODbL 1.0](https://www.openstreetmap.org/copyright) の派生データです。[元のノード・ウェイ番号](../scripts/guide-shores-osm.json)と並びが一致します。区域の外側にある代表点には、国土数値情報の行政区域（N03）を加工し、約160m内で市町村が一つのときだけ検索用に「周辺」を添えます。住所・町名・乗船口を推定して案内するものではありません。

```sh
# districts.bin と walk-{0,1,2,3}.bin を上記と同じ版で用意し、更新内容を照合する
python scripts/guide-shores.py kyushu.osm.pbf .geodata/marks
cmp public/guide-shores.bin .geodata/marks/guide-shores.bin
cmp scripts/guide-shores-osm.json .geodata/marks/guide-shores-osm.json
```

## 地図、標高、航空写真

- `public/shore-materials.bin` は © OpenStreetMap contributors の海岸線・砂浜と、国土地理院 [地理院地図ベクトル提供実験](https://github.com/gsi-cyberjapan/gsimaps-vector-experiment)（experimental_bvmap、ズーム14、548枚）の海岸区分、桟橋、砂礫地を加工した派生データベース（ODbL 1.0）。基本測量成果ではありません。砂の範囲・人工岸の連続性・色・濡れ方は推定を含みます。[分類と再現手順](street-scene.md#波打ち際と桟橋)。

- [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)を加工。[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)に従います。広域地形は標高タイル（ズーム11）を平滑化。那覇周辺はDEM5Aのズーム15を2×2画素で平均し、約9m間隔の1,555,954標本を格納。標高は表示時に補間しています。色・地形の見え方には強調と縮尺による間引きがあります。
- ３Ｄドライブの通常区間の遠景は[地理院の標高タイル](https://maps.gsi.go.jp/development/demtile.html)のズーム14（DEM10B、欠測部の一部にDEM5A・5B）の902枚と ESA WorldCover 2021 の103区画を加工。標高が確認できた442,188セルを約69m間隔、標高0.5m刻みで保存し、欠測は広域地形で補います。格納単位は測量精度を示しません。森林の高さや斜面の色、遠くの窓は演出です。詳細は[景観の検証方法](street-scene.md#遠景の検証)を参照してください。
- 全国最新写真（シームレス）の2,582枚を同梱（ズーム13〜17の1,928枚と、より詳細な18の654枚）。学校周辺などを収録し、海上など一部の未配布区画には広域写真を適用します。カメラの視野に合わせ一度に4枚まで取得し、視野を覆う解像度を調整します。収録外では地理院タイルを直接取得することがあります。撮影日は地点により異なり、雲やつなぎ目、屋根の位置のずれがあります。
- [国土交通省 Project PLATEAU](https://www.mlit.go.jp/plateau/open-data/)の[公開データ](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets)を加工。[利用規約](https://www.mlit.go.jp/plateau/site-policy/)。那覇市2020年度の建築物LOD1配信211タイルから63,475件の輪郭を抽出。重複するOSMの輪郭を除き、面積と高さに応じて選別したものを那覇周辺4タイルに使用。高度は属性値や形状に由来し、欠測・推定があります。詳細な3Dモデルを沖縄全域に配置しているわけではありません。
- 那覇市の県庁前駅から牧志駅付近のLOD2建物24タイル（4,320件、209,193三角形、テクスチャあり21タイル）を拡大した航空表示で使用。建物を地形に合わせ、底部は隙間を隠すため延長。写真のない面は単色です。時期や縮尺が異なるため、建物、写真と道路の間にずれが生じます。
- [国土数値情報 学校データ](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P29-v2_0.html)の令和3年度の小中学校等437件を収録。[国土数値情報利用規約](https://nlftp.mlit.go.jp/ksj/other/agreement.html)。校名は編集・統合しています。
- [国土数値情報 行政区域](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html)（国土交通省、2025年）を簡略化。`addresses.json` は [Geolonia 住所データ](https://github.com/geolonia/japanese-addresses)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)）の沖縄県分から市町村・町名を結合し、代表点を抽出したものです。番地ごとの位置は収録していません。
- 広域道路・市街地・水域は [OpenFreeMap](https://openfreemap.org/) の [© OpenMapTiles](https://openmaptiles.org/) 形式のベクトルタイルと地形・海岸から作成。詳細表示はズーム12と14の道路、施設、主要な建物を編集してデータの種類ごとに圧縮。`public/map/`、`public/places.bin`、`map-index.json`、`landmarks.json` は [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の派生データベースで [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) のもとで提供します。建物高には推定値を含みます。地名の一部を短縮・統合しており、すべての住所・店舗や営業状況は網羅していません。

### 学校周辺を拡大した地図

- 同じ九州版の OpenStreetMap を加工した [街区データ](https://github.com/juken-camp/okinawa-atlas/tree/main/public/streets)（© OpenStreetMap contributors、[ODbL](https://www.openstreetmap.org/copyright)）。ズーム14相当の756区画で、境界の重複を除く411,974件。歩行者用の道、階段、横断箇所、信号、建物などの記録です。信号の色は記号です。記録のない施設や、現況と異なる位置、通行制限があります。道路幅は記録値がない場合は見やすさを考慮した表現です。経路計算は別の歩行網を使います。
- [国土地理院の地理院地図Vector提供実験](https://maps.gsi.go.jp/development/vt_expt.html) の建物外形（experimental_bvmap、ズーム15、198タイル、[利用条件](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)）を加工。71校の周囲おおむね450mで、OSMの建物や道路に重なる候補などを除き20,985件を補足。区画境界の欠けや撮影時期の差があるため完全な棟数ではありません。地図の凡例で表示範囲付近の出典内訳が分かります。
- OSM由来の建物242,408件のうち数値の高さの記録は718件、階数の記録を使うのは10,830件（1階あたり3.25mで換算）。残りと地理院由来の高さは、用途や面積に基づく目安です。屋根形状や日照の実測には使えません。データは圧縮した ODV1 形式で、`detail-kinds.json` の gsi を区別し、`street-source.ts` で復号します。現在地の送信や地図APIへの問い合わせは不要です。

## ３Ｄドライブ試験版

- ３Ｄプレイヤーに渡すのは車または徒歩の1経路だけです。通学ルートのバス画面と、任意の2地点で開く「直通バスの乗り降りを確認」では同じ `bus.bin` から乗降場所と停留所を表示します。乗車地点からの距離は当該方向の路線形状上で加算し、同名の停留所があっても並び順を維持します。図上の概算で、運賃計算用の距離や時刻表ではありません。バスを調べても３Ｄ再生は始まりません。

- 道路・通行方向は [OpenStreetMap](https://www.openstreetmap.org/copyright) の Geofabrik 九州版（2026-12-17）を加工。`public/car-{0,1,2,3}.bin` は本島周辺、久米島、宮古、石垣の有向グラフ（ODbL 1.0）。歩行者網と別のファイル識別子で検証します。歩行者専用の道を車でつなぎません。右左折規制、時間帯、工事、通行止め等は網羅していません。接続点は道路上で検索し、道路外の移動は再生から省きます。信号、対向車、人通り、速度は演出です。
- `public/blocks` の那覇市内4区画には国土交通省 [Project PLATEAU](https://www.mlit.go.jp/plateau/open-data/) の建物輪郭・高さを加工して収録しました。`scripts/plateau-audit.json` の原版照合時の件数・ファイルと再照合します。国際通りの約500 mは専用の写真付き面・立体形状を使用。通常経路は地図からの復元を基本とし、建物外観や樹木、店舗名、路側物は演出を含みます。県全域で写真付き3Dモデルを使っているわけではありません。公開元、ライセンス、加工内容は[素材の出典](../public/kokusai/credits.txt)に記載。
- 通常経路の `public/frontage` には従来の国土地理院由来69,693件に加え、学校周辺の地理院外形20,985件から2,064件を15区画に追加。`public/blocks` や従来の補足と重なるもの、駐車場、推定した道路幅に近接するもの、重なりの判別がつかない組を除外しました。外形の頂点は学校地図と同じです。高さは面積85㎡未満を3.3m、305㎡未満を6.6m、その他を9.9mとする目安で、用途・店名は追加していません。路面・家屋の新旧やデータ欠落による位置ずれは残り得ます。
- `public/ground-colour` は[国土地理院の全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)を加工した３Ｄ用の地表・海面の参考色です。ズーム14の747枚分（学校地図と共通242枚分、追加505枚分）を98区画に集約しました。海岸線・潮位・水深を写真の色から割り出していません。詳しくは[水面の色と欠測範囲](street-scene.md#水面の色と欠測範囲)を参照してください。
- `public/roof-finish` は[地理院タイルの全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)を加工して推定した屋根の色と、OpenStreetMapの屋根・外壁の記録です。通常の街並みで写真からの推定色69,152棟、タグをもとに傾斜させた屋根52棟、写真の濃淡で傾斜を補った屋根72棟。件数の重なりがあります。那覇のPLATEAUは色のみの補足です。勾配、素材の見え方、汚れの強弱は推定表現で、現在の外観や日照は保証できません。[照合の方法](street-scene.md#屋根の形と色)
- [屋根の下が開いた建物](open-roofs.md)は PLATEAU 那覇市の属性と輪郭・高さが一致する102面、国土地理院「地理院地図Vector提供実験」の無壁舎7,764面（`public/street-shelters.bin`）、OSM の屋根区分を使用。地理院の高さ、柱や梁の配置、用途は推定です。通り抜けの可否は判定しません。
- `public/settlements` は[国土地理院「地理院地図Vector提供実験」](https://maps.gsi.go.jp/development/vt_expt.html) の建物外形（experimental_bvmap、ズーム15、[利用条件](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)）を追加加工。県内の建物データが薄い市街地や集落を中心に1,283タイルを照合し、既存のPLATEAU・OSM・地理院の建物や駐車場、道路に近い候補などを除いて115,062件を86区画に収録しました。実測の階数・入口・外観は含みません。普通建物は面積から、堅ろう建物は[区分と面積を使った推定](regional-heights.md)で高さを表示します。全棟の網羅や現況との一致は保証できません。処理の再現方法と読み込み時の挙動は[街路の検証](street-scene.md#地理院の建物外形の照合)に記載しています。
- 旧街区でも、地理院の堅ろう建物区分と照合できた地理院外形3,357棟、階数・高さの記録がないOSM外形537棟に[同じ推定高を適用](firm-buildings.md)しています。PLATEAUの建物高は維持しています。
- 再検査はNode.js 24、Python、NumPy、Shapely 2（GEOS 3.10以上）で `python scripts/drive-footprints.py --check` 。外部通信は不要です。先にオプションなしで候補数を確認し、必要時だけ `--write` で補足行を置換します。第5要素はこの処理で末尾に追加した行数で、未追加の区画は従来の4要素のままです。`npm test` は外形の全頂点・重複・件数を検査します。通常経路の `canvas.dataset.schoolBuildings` はそのフレームで描画に渡した街区メッシュに含まれる追加外形数で、遮蔽や画角を考慮した可視棟数とは異なります。
- 公園・遊び場 1,023 件、学校敷地 372 件と周辺の競技場・駐車場・プールの輪郭は © OpenStreetMap contributors。通常地図から [ODbL 1.0 の派生データ](../public/street/green-spaces.bin)を作成し、道路の形状・通学経路とは独立した植生判定に使用しています。
- 平面駐車場 [`public/street/parking.bin`](../public/street/parking.bin) は © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の外形・個別枠・通路等を加工した [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) の派生データベースです。Geofabrik 九州版（2026-12-17）と国土地理院「[全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)」の加工結果を使用。7,937外形のうち個別の四隅が得られたのは12か所、計336枠です。それ以外の線や植栽の位置、車止め、停車中の車は演出を含みます。空きや料金、私有地に入れるかの判定には使えません。[加工・再現手順と識別方法](street-scene.md#平面駐車場と植栽)。
- 樹冠の高さ・分布は [WRI / Meta, High Resolution Canopy Height Maps 2024](https://registry.opendata.aws/dataforgood-fb-forests/)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)、2026-12-28 取得、元画像 © 2016 Maxar）を約 9 m の格子に加工した推定値です。公園・学校周辺の [細かな樹冠](vegetation.md#公園と学校の小さな樹冠) には同じ資料の約 1 m 間隔の推定値と、国土地理院の全国最新写真（シームレス）から加工した色・濃淡の判定を加えています。元画像は配布していません。別に処理した地理院の航空写真、ESA WorldCover、OSM と現地の表示時に照合します。時期や解像度は資料ごとに異なり、樹種、一本ごとの位置や現況を保証しません。[出典と手順](street-scene.md#公園と樹冠)
- 座標は親ページから同じオリジンのプレイヤーへメモリ内で渡します。入力地点・検索語をアドレス、分析イベント、共有リンクに書き込みません。地図、町名や道路名の案内、経路計算、通常の街並みは同一サイトの静的データを使います。読み込む地図の区画からおおよその地域が配信元に分かります。通常経路で「建物補完」を明示的に許可した場合のみ、追加の建物タイルの番号が国土地理院に送信されます。閉じると解除します。地図本体の航空写真とは別設定です。
- 描画と素材は保存済みの[試作ブランチ](https://github.com/juken-camp/okinawa-atlas/tree/archive/drive-lab-20261227)の資産を再使用。旧スクリプトで生成し直す場合は別の作業ディレクトリで検証後、街区と属性のインデックスが揃った状態でまとめて更新します。`npm test` は建物、道路、車両、航空写真、町名、経路の整合性を確認。実画面は README のブラウザ試験で別に検証します。

## 再作成

通常ビルドでは以下の実行は不要です。更新時だけ、対象データに対応する手順を実行します。作業用にPython、requests、numpy、Pillow、DracoPy、pyproj、Shapely 2.1以降、osmium、画像の縮小にImageMagickを使います。配布元が変更されると件数が変わるため、差分と利用条件を確認してください。

```sh
python scripts/paths.py kyushu.osm.pbf .geodata/walk
python scripts/drive-roads.py kyushu.osm.pbf
# 環境光を更新する場合。Chromium、Three.js r180と scripts/sky.hdr を使用
node scripts/drive-light.mjs
# 詳細図。新規の作業用フォルダで作成し、配布用ディレクトリの旧区画は差分確認
python scripts/street-detail.py kyushu.osm.pbf .geodata/roads
mkdir -p public/streets
cp .geodata/roads/*.bin public/streets/
cp .geodata/roads/index.json detail-index.json
node scripts/gsi-lots.mjs .geodata/lots
python scripts/gsi-supplement.py .geodata/lots .geodata/roads .geodata/walk
python scripts/walk-pack.py .geodata/walk
python scripts/walk-elevation.py .geodata/dem .geodata/walk
cp .geodata/walk/road-labels.bin public/
python scripts/bus.py kyushu.osm.pbf
# 公式サイトの各駅情報の運賃ページを手元に保管したフォルダ（ファイル名は各駅のslug.html）
python scripts/rail.py kyushu.osm.pbf ../rail-source
python scripts/districts.py N03-20250101_47_GML.zip
python scripts/addresses.py
python scripts/fetch_twin.py ../twin-cache
python scripts/twin.py ../twin-cache
python scripts/roofs.py ../twin-cache/detailed
python scripts/buildings.py kyushu.osm.pbf
python scripts/plateau.py ../twin-cache/data
python scripts/plateau.py ../twin-cache/data --audit
python scripts/overview.py
python scripts/aerial.py
# 学校の並びや模型を変えた場合
node thumbnails.mjs
sh scripts/compact-images.sh
node scripts/brand.mjs
```

## ソフトウェア

- 描画に[Three.js](../public/three-LICENSE.txt)、地図の処理に[ベクトルタイル関連ライブラリ](../public/vector-LICENSE.txt)を利用。
- 操作アイコンに[Lucide](../public/lucide-LICENSE.txt)、端末内のQRコード生成に[uqr](../public/uqr-LICENSE.txt)を利用。
