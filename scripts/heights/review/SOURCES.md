# 国内の建物高資料と利用条件

2026年12月30日時点で公開元と配信例を確認。取得URL、取得時刻、HTTP応答、ファイルサイズ、SHA-256は public-sources.json と gsi-manifest.json に記載しました。那覇市外で無償・商用利用可、かつ棟ごと又は10m程度の高さを県域で直接与える国内資料は、調査先からは確認できませんでした。未公開・未検索分の存在を否定するものではありません。

## 今回の参考値と建物分類

### 那覇市のPLATEAU

[国土交通省 PLATEAUウェブサイト](https://www.mlit.go.jp/plateau/open-data/)の[配信カタログ](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets)で datasets 7,920件中、pref_code が47のものは17件。city はすべて那覇市で建築物は3件、いずれも2020年度。[LOD1配信](https://assets.cms.plateau.reearth.io/assets/47/475c4c-bc8a-46aa-a443-332d4be8d1bb/47201_naha-shi_city_2020_citygml_7_op_bldg_3dtiles_lod1/tileset.json)を加工した既存街区のうち確認済みの行だけを抽出しました。属性値や立体形状の推定を含みます。

[利用条件](https://www.mlit.go.jp/plateau/site-policy/)は原則[公共データ利用規約第1.0版](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0)準拠。地方公共団体が権利を持つ3D都市モデルを含みます。出典と加工の明示、第三者権利や個別条件の確認を行います。表示例は「国土交通省 Project PLATEAU『3D都市モデル（那覇市）2020年度』を加工して建物高の推定に使用」。

### 地理院地図Vector提供実験

[提供ページ](https://maps.gsi.go.jp/development/vt_expt.html)と[公開元の説明](https://github.com/gsi-cyberjapan/gsimaps-vector-experiment)により、[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)に従い利用できます。実験ベクトルタイルは基本測量成果と位置付けられていません。原則PDL1.0、出典・加工明示。表示例は「国土地理院ベクトルタイル提供実験の建物外形・分類を加工。高さは推定」。

- [浦添の配信例](https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/15/28009/13906.pbf)をはじめ100タイルを照合。市外の宮古島・石垣等にも配信があります。
- [地物分類表](https://maps.gsi.go.jp/help/pdf/vector/dataspec.pdf#page=6)を参照。building の ftCode は3101普通建物、3102堅ろう建物、3103高層建物。3111・3112の無壁舎等は除外。orgGILvl は原典地図情報レベル、lvOrder は表示順に関する値で、高さ・階数の値としては使えません。[属性資料](https://maps.gsi.go.jp/help/pdf/vector/attribute.pdf)も参照。
- [地形図図式の規程](https://www.gsi.go.jp/common/000218186.pdf#page=31)第36条の区分では、非木造で3階相当以上かつ高さ60m未満等の区分と、高さ60m以上等の区分があります。[公共測量作業規程の準則](https://www.gsi.go.jp/gijyutukanri/gijyutukanri41018.html)の[付録7](https://www.gsi.go.jp/common/000258741.pdf#page=61)には地図情報レベル2500の分類3002で観覧席等を含む定義もあります。資料ごとにコード体系が異なり、3102だけから建物高や階数を断定できません。

## 高さの直接補完を見送った資料

| 資料 | 確認結果 | 判断 |
|---|---|---|
| [地理院標高タイル](https://maps.gsi.go.jp/development/hyokochi.html) | DEM1A・5Aの標高標準偏差は地表の計測点ありで0.3m以内、なしで2.0m以内。5Bは0.7m、5Cは1.4m、10Bは5m以内 | 地表の標高が対象。建物の屋根高は得られません。那覇・浦添・沖縄・宜野湾・名護・宮古島・石垣の各1地点で、調査時はDEM1A・5Aとも7地点とも未配信応答、5Bは名護を除く6地点、DEM10Bは7地点で配信。各市全体を表す標本ではありません。[5Bの配信例](https://cyberjapandata.gsi.go.jp/xyz/dem5b/15/28009/13906.txt) |
| [国土地理院の点群](https://www.gsi.go.jp/gazochosa/tengun.html) | 1㎡あたり4点以上、高さ精度は調整点で25cm程度 | 購入・申請の手続があり、今回の無償資料の条件から除外 |
| [JAXA AW3D30 v4.1](https://data.earth.jaxa.jp/app/mcp/catalog.v2.md) | 2024年4月版の1秒角、約30m DSM。沖縄本島・宮古島・石垣島を含む各1度角のDSMとマスクで先頭部分のHTTP 206応答を確認 | 解像度が10m条件を満たしません。複数棟・樹木・地形が混在し、個々の高さの推定には不適。[利用条件](https://earth.jaxa.jp/ja/data/policy/)2.1節に出所表示、2.3節に無償商用利用時の事前連絡が必要とあります。連絡や製品組み込みは行っていません |
| [沖縄市の市営住宅一覧](https://data.bodik.jp/dataset/472115_6-4shieijyutakuichiran_20221231) | [令和6年度版CSV](https://data.bodik.jp/ja/dataset/45c97115-6c01-45b1-9ca7-6b77051044d7/resource/617afd29-7868-48b1-960f-ce3c3c4c568a/download/upload)は7団地、32組、128行、CC BY 4.0。団地名・所在地・棟・建築面積・延床面積など | 延床面積÷建築面積は階数や高さを保証せず、同じ所在地に複数棟。地図への自動割り当てを見送り |
| [都市計画基礎調査](https://www.mlit.go.jp/toshi/city_plan/toshi_city_plan_tk_000049.html)・[BODIK](https://data.bodik.jp/) | BODIKの organization:47* を[先頭1,000件](https://data.bodik.jp/api/3/action/package_search?fq=organization:47*&rows=1000&fl=name,title,license_id,notes,organization)と[続き](https://data.bodik.jp/api/3/action/package_search?fq=organization:47*&rows=1000&start=1000&fl=name,title,license_id,notes,organization)で取得し、40組織1,199件の名称・概要を確認 | 今回の調査範囲では建物一棟ごとの屋根高を無償公開する十分な地域資料を確認できず。避難場所の標高や避難階も対象外。G空間情報センターの検索APIはHTTP 403で未確認 |

AW3D30の配信例は [沖縄本島のメタデータ](https://s3.ap-northeast-1.wasabisys.com/je-pds/cog/v1/JAXA.EORC_ALOS.PRISM_AW3D30.v4.1_global/2024-04/3/E127.00-E128.00/N26.00-N27.00.json)と[本島](https://s3.ap-northeast-1.wasabisys.com/je-pds/cog/v1/JAXA.EORC_ALOS.PRISM_AW3D30.v4.1_global/2024-04/3/E127.00-E128.00/E127.00-N26.00-E128.00-N27.00-DSM.tiff)、[宮古](https://s3.ap-northeast-1.wasabisys.com/je-pds/cog/v1/JAXA.EORC_ALOS.PRISM_AW3D30.v4.1_global/2024-04/3/E125.00-E126.00/E125.00-N24.00-E126.00-N25.00-DSM.tiff)、[石垣](https://s3.ap-northeast-1.wasabisys.com/je-pds/cog/v1/JAXA.EORC_ALOS.PRISM_AW3D30.v4.1_global/2024-04/3/E124.00-E125.00/E124.00-N24.00-E125.00-N25.00-DSM.tiff)のGeoTIFF。全画像のダウンロードは行っていません。

## 県内での追加照合に限って使った資料

- [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) [Geofabrik九州版](https://download.geofabrik.de/asia/japan/kyushu.html)、2026年12月17日。OSM由来の照合用表およびOSMと地理院の結合データベースは [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) に従います。座標や名称、way識別子、編集者情報は同梱の比較用CSVに含めていません。タイル番号と市町村の識別子は残ります。
- 市町村判定は[国土交通省「国土数値情報・行政区域データ」](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html)を簡略化した public/districts.bin の境界を利用。元データの版とハッシュは source-versions.json。入力の地理院分類、那覇参考高、OSMを照合した結果はすべて加工・推定で、公開機関による認定結果ではありません。
