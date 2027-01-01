# 同じ町字にある同名施設の見分け方

ルートとドライブの候補一覧では、表示地域、名称、種類が同じ店や施設が複数ある場合に補足を付ける。該当画面に出ている候補だけが対象。学校、住所、駅、乗降場、駐車場や設備固有の案内は従来どおり。保存名や検索語、候補の選択位置と順序、経路計算には補足を使わない。

- 支店名や階は、既存の地点と名称・種類・座標が一致した場合に限って OpenStreetMap から表示する。例えば那覇空港のローソンは国内線1F店（[node 5885017016](https://www.openstreetmap.org/node/5885017016)）、国内線2F店（[node 11212890019](https://www.openstreetmap.org/node/11212890019)）、国際線ターミナル店の1階（[node 5885017094](https://www.openstreetmap.org/node/5885017094)）。収録時点の表記で、営業状況や入口、建物内の階移動を保証しない。
- 支店名がない、同じ表記が重なる、階だけが確認できる場合は、方角と直線距離の概算を添える。周辺検索では一覧の見出しにある基準点、通常の検索では選択地点または地図の中心を使う。方角は基準点から見た16方位。5m未満は方角を省き、同じ方角と距離に丸まる場合だけ候補同士の相対位置も示す。代表位置が複数ある場合もあり、異なる支店の数を示すものではない。
- 「直線」は地点の見分け用。実際の道のりや所要時間は従来の道路網を使った比較で確認する。敷地内や建物内の歩行は網羅していない。

## 出典と再作成

[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の [Geofabrik Kyushu](https://download.geofabrik.de/asia/japan/kyushu.html) 2026年12月17日版（UTC 21時20分51秒、更新番号3521）。抽出した地点ラベルは [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) で提供する。原本の SHA-256 は `54eb0fd28f9d9bafe82de2f5cd1ecb6752951f813f90de58211dc1f3c293405b`。

Node.js 24、Python 3.11以上、osmium 4.x、Shapely 2.x を使用。既存の `public/places.bin`、`public/destinations.bin`、`public/place-areas.bin` と同じ版を揃えてプロジェクト直下で実行する。[施設・地域データの配布条件と再作成](places.md)も参照。

```sh
python3 scripts/branch-labels.py /path/to/kyushu.osm.pbf --check
node --test tests/place-hints.test.mjs
```

`--check` を外すと `place-branches.json` を更新する。各行は表示名、種類、経度、緯度、補足、OSM 識別子（n はノード、w は閉じたウェイ）。今回は 88 地物から 88 行を抽出した。`scripts/branch-candidates.mjs` が共通の検索処理と `place-venues.ts` を使い、既存の重複統合を経たあとも同じ表示地域に残る同名・同種の候補を確認する。町字別の索引は候補の絞り込みにのみ使う。

座標は各索引の小数5桁または6桁の丸めに合わせる。OSM ノードが `destinations.bin` と一致している場合は [地図のベクトルタイル](data.md) に合わせた Web メルカトルのズーム14、1辺4096の格子への変換も試す。変換後の座標に同名・同種の地点が `places.bin` と実際の候補の両方にある場合に限って採用する。この変換だけで一致したものは 10 件。ポリゴンの重心や近くの別施設を使った推定はしない。

OSM の `branch:ja` または `branch` と、`addr:floor` または `level:ref` に明記された階を用いる。内部の階層番号 `level` から日本の階数を推測しない。情報が衝突する地点、階が矛盾する地点には付けない。各社の公式情報や現地調査で確認した表記とは限らない。
