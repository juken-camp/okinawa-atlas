# 施設の通称・読み・英語名で探す

「住所・施設」で出発地や目的地を入力する。施設名を最後まで入れると、照合した施設を同名の設備・周辺店舗より先に表示する。出発地をほかの島に変えても同じ地点を選べる。市町村と種類だけの検索（例「本部町 港」）は引き続き近い順が基本になる。

| 入力例 | 先頭の候補と区別したい場所 |
| --- | --- |
| とまりこう | とまりん、泊港北岸。泊高校も残る。「とまりこうこう」「泊高等学校」は高校が先頭。 |
| Motobu Port、Zamami Port | 本部港、座間味港フェリーターミナル。水納港や慶留間港とは場所が異なる。 |
| Miyakojima Airport、New Ishigaki Airport | 宮古空港、新石垣空港。下地島空港、新石垣空港の国際線ターミナルは個別に探せる。 |
| イオンライカム、AEON MALL Okinawa Rycom | イオンモール沖縄ライカム。「イオンライカム バス停」「ライカム 給油所」ではそれぞれの設備を探せる。 |
| Okinawa World、せーふぁうたき、OkiMu | おきなわワールドのテーマパーク、斎場御嶽、沖縄県立博物館・美術館。 |
| 県立中部病院、琉大病院 | うるま市宮里の沖縄県立中部病院、宜野湾市喜友名の琉球大学病院。店舗、診療所、過去の停留所は各名称でも選べる。 |

## 支店名を入力したとき

「イオン那覇店」なら店舗の代表点を先頭に出し、店内のカフェも残す。小禄駅からは２階の連絡通路で直結するという店舗の案内を添える。駅、出入口、駐車場はそれぞれの名前で選ぶ。館内の経路や乗降・駐車場所を示す位置には置き換えない。

[イオン琉球の店舗一覧](https://www.aeon-ryukyu.jp/store/)と[英語の店舗一覧](https://world.aeon-ryukyu.jp/en/store/)のほか、各店舗の公開住所を2026年12月に確認した。地図側は[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)の[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)のデータ（[Geofabrik Kyushu](https://download.geofabrik.de/asia/japan/kyushu.html)、2026年12月17日分）。表の各建物は `shop=supermarket` で、名称と `branch` をつなぐと運営者の店名に一致する。

| 公式の店舗案内 | 公表住所 | 既存の地点を特定した根拠 |
| --- | --- | --- |
| [イオン那覇店](https://www.aeon-ryukyu.jp/store/aeon/naha/) | 那覇市金城5-10-2 | [way 93092753](https://www.openstreetmap.org/way/93092753) の町名・街区・号・郵便番号・店舗URL、町丁目「金城五丁目」 |
| [イオン名護店](https://www.aeon-ryukyu.jp/store/aeon/aeon_nago/) | 名護市字名護見取川原4472 | [way 415456937](https://www.openstreetmap.org/way/415456937) の支店名と、同じ外形に含まれる地番「名護市字名護4472」 |
| [イオンスタイルてだこ浦西駅前](https://www.aeon-ryukyu.jp/store/aeon/tedako_uranishi/) | 浦添市前田3-19-40 | [way 1288047382](https://www.openstreetmap.org/way/1288047382) の町名・街区・号・郵便番号・店舗URL、町丁目「前田三丁目」 |
| [マックスバリュ牧志店](https://www.aeon-ryukyu.jp/store/maxvalu/makishi/) | 那覇市牧志2-10-1 | [way 169423591](https://www.openstreetmap.org/way/169423591) の町名・街区・号・郵便番号・店舗URL、町丁目「牧志二丁目」 |
| [マックスバリュ若狭店](https://www.aeon-ryukyu.jp/store/maxvalu/wakasa/) | 那覇市若狭1-19-1 | [way 588222359](https://www.openstreetmap.org/way/588222359) の町名・街区・号・郵便番号、町丁目「若狭一丁目」 |

ほかに、次の２店は2026年12月に公式の店舗案内・支店タグと既存の地番を照合した。それぞれの建物内に、該当するスーパーの代表点が１件だけあり、公表住所の地番も同じ外形内にある。住所を入力した場合は地番のまま扱う。

| 公式の店舗案内 | 公表住所 | 既存の地点を特定した根拠 |
| --- | --- | --- |
| [ユニオン津嘉山店](https://union-okinawa.com/storelist/) | 南風原町字津嘉山1324 | [way 552370397](https://www.openstreetmap.org/way/552370397) の津嘉山店。[改装のお知らせ](https://union-okinawa.com/news/5243/)も確認。店舗と駐車場は別々に選べる。 |
| [サンエー V21食品館 石嶺店](https://www.san-a.co.jp/store/671/) | 那覇市首里石嶺町3-4-1 | [way 1004193939](https://www.openstreetmap.org/way/1004193939) の石嶺店。「丸三 サンエー石嶺店」や石嶺駅とは別の地点。 |

支店の正式名、登録した読み・英字表記の全体が一致する場合だけ、既存の店舗を検索する。元のチェーン名、種類、経緯度と市町村を含む町域が一致したときに限って、結果の表示名を補う。位置を追加せず、近い店舗への置換もしない。「イオン」「スーパー」での一覧やほかの支店、バス停、レンタサイクル、保存地点はそのまま残す。

那覇店とてだこ浦西駅前は、公開住所の番地まで一致し、住所データに個別の位置がない場合だけ代表点の候補にする。住所を収録済みなら番地を優先する。端末内の検査は `node --test tests/retail-branches.test.mjs` で実行できる。

## 位置を確認した検索用の代表点

次の3件は[地点データ](../destination-points.json)で名称と座標を保持する。公式案内で所在地と用途を、地図資料で位置と地物の種類を確認した。座標は [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の [Geofabrik 九州版](https://download.geofabrik.de/asia/japan/kyushu.html) 2026年12月17日分から得た。地点データと別名照合用の地図情報には [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) が適用される。

| 施設・公式案内 | 住所 | OSM節点とタグ | 経路の終点から代表点まで |
| --- | --- | --- | --- |
| [沖縄県立中部病院](https://chubuweb.hosp.pref.okinawa.jp/access/) | うるま市字宮里281 | [1068016324](https://www.openstreetmap.org/node/1068016324)　amenity に hospital を含む | 徒歩・車とも約54 m |
| [沖縄コンベンションセンター](https://www.oki-conven.jp/access/) | 宜野湾市真志喜4-3-1 | [2782750789](https://www.openstreetmap.org/node/2782750789)　amenity=conference_centre | 徒歩約13 m、車約16 m |
| [ガンガラーの谷](https://gangala.com/access/) | 南城市玉城字前川202 | [2002004163](https://www.openstreetmap.org/node/2002004163)　natural=cave_entrance | 徒歩・車とも約9 m |

距離は収録道路で那覇空港から通常の徒歩、階段を避ける徒歩、車を計算したときの未計算区間の直線距離。代表点の座標はそのまま保持する。各棟の入口、外来や救急の受付、見学ツアーの集合場所、駐車位置を示すものではない。現地の案内を優先する。

## 琉球大学病院の移転

[病院の沿革](https://www.hosp.u-ryukyu.ac.jp/about/overview.html)では2020年4月に琉球大学医学部附属病院から琉球大学病院に改称し、2025年1月に西普天間へ移転。[現在の所在地](https://www.hosp.u-ryukyu.ac.jp/about/access.html)は宜野湾市字喜友名1076番地。検索結果の町字は当該施設に限りこの案内に合わせた。

- 新病院は [way 1343773726](https://www.openstreetmap.org/way/1343773726) 内の既存の代表点を使う。旧称でも移転先を優先する。
- [旧敷地](https://www.openstreetmap.org/relation/17656088)にある [node 1423932455](https://www.openstreetmap.org/node/1423932455) は同じ英語名を持つ。施設辞書2種の各精度で名称・種類・座標が一致する旧院の記録だけを検索から除く。「旧琉球大学病院前」と2022年度の「琉球大学病院前」は停留所として残し、後者に移転前の記録であることを補足する。
- 「琉大」は[千原キャンパス](https://www.u-ryukyu.ac.jp/access/)を優先。個人の保存地点、手動のピン、番地検索の座標を移動しない。

## 別名の照合と更新

[施設名の表](../destination-names.ts)は、代表点の**元の名称・種類・経度・緯度**を確認してから別名を使う。照合用の数値を代わりの経路地点として使わない。登録名には検索用の読み、略称、表記違いを含む。全角・半角、英字の大文字・小文字、かな、英字の長音記号や区切りを正規化して語句全体を照合する。対象を確認できない読込中・欠損時は同じ市町村の別の港などで置き換えない。検索語や出発地を外部に送らない。

| 区分 | 名称や位置関係を確認した資料 |
| --- | --- |
| 空港 | [那覇](https://www.naha-airport.co.jp/)、[宮古・下地島と平良港](https://miyako-island.net/access/)、[みやこ下地島空港ターミナル](https://shimojishima.jp/access_bus)、[南ぬ島石垣空港](https://www.ishigaki-airport.co.jp/)、[石垣島の英語案内](https://visitokinawajapan.com/destinations/yaeyama-islands/ishigaki-island/) |
| 港 | [マルエーフェリー](https://www.aline-ferry.com/kagoshima/access/)、[座間味村](https://www.vill.zamami.okinawa.jp/sonsei/intro/traffic/)、[久高島](https://kudaka-island.com/access)、[石垣市](https://www.city.ishigaki.okinawa.jp/soshiki/kowan/yugurenaisigakikouritoutaminaru/index.html)、[安栄観光](https://www.aneikankou.co.jp/timetable)、[那覇の英語案内](https://visitokinawajapan.com/destinations/okinawa-main-island/southern-okinawa-main-island/naha/) |
| 買い物 | [イオンモール沖縄ライカム](https://en.aeonmall.global/mall/okinawarycom)、[那覇メインプレイス](https://www.san-a.co.jp/nahamainplace/)、[サンエー](https://www.san-a.co.jp/store/)、[パルコシティ](https://www.parcocity.jp/access/index.html)、[イーアス](https://toyosaki.iias.jp/)、[あしびなー](https://www.ashibinaa.com/)、[パレットくもじ](https://www.palette-kumoji.co.jp/)、[リウボウ](https://ryubo.jp/) |
| 公共・文化・運動 | [沖縄県](https://www.pref.okinawa.jp/)、[沖縄県立図書館](https://www.library.pref.okinawa.jp/guide/cat10/index.html)、[おきみゅー](https://okimu.jp/en/)、[沖縄サントリーアリーナ](https://okinawa-arena.jp/access)、[沖縄県総合運動公園](https://okinawa-kenso.com/) |
| 観光 | [おきなわワールド](https://en.gyokusendo.co.jp/okinawaworld/)、[ウミカジテラス](https://www.umikajiterrace.com/)、[アメリカンビレッジ](https://www.okinawa-americanvillage.com/access/)、[国際通り](https://naha-kokusaidori.okinawa/)、[沖縄美ら海水族館](https://churaumi.okinawa/en/)、[海洋博公園](https://oki-park.jp/kaiyohaku/)、[首里城](https://oki-park.jp/shurijo/)、[平和祈念公園](https://heiwa-irei-okinawa.jp/)、[沖縄本島南部](https://visitokinawajapan.com/destinations/okinawa-main-island/southern-okinawa-main-island/)、[北部](https://visitokinawajapan.com/destinations/okinawa-main-island/northern-okinawa-main-island/)、[宮古島](https://visitokinawajapan.com/destinations/miyako-islands/miyako-island/) |

港の代表点と乗船場所は異なる場合がある。港名のない船着き場や、港と同名の展望台からは目的地を推定しない。離島間の航路を徒歩や車で接続しない。[空港・港・駅の出入口](passenger-access.md)と[共有できる施設](meeting.md)の範囲は従来どおり。

## 確認

```sh
node --test --test-concurrency=1 tests/destination-names.test.mjs tests/places.test.mjs tests/meeting.test.mjs tests/passenger-access.test.mjs
OSMIUM_POOL_THREADS=1 python3 scripts/check-destination-names.py /path/to/kyushu.osm.pbf
```

Node の試験は配信ファイルで完結する。Python の照合には osmium と同じ日付の原本を使う。辞書の更新で代表点や種類が変わったら、元の施設・公式案内を再確認して照合用の値を更新する。
