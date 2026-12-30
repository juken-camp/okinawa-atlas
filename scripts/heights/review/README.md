# 沖縄の建物高検証を再現する

調査日 2026-12-30。結果は [REPORT.md](REPORT.md)、出典と利用条件は [SOURCES.md](SOURCES.md)。アプリのファイルを変更しない単独の調査資料です。出力先は毎回、新しいディレクトリを指定してください。

## オフライン再集計

このフォルダの親で、次のコマンドを実行します。Python 3.12 と NumPy 2.5.5 で確認しました。NumPy以外の依存、アプリ本体、ネット接続は不要です。OSMと地理院の生の輪郭に代えて、座標を落とした照合後の数表を読みます。

~~~sh
python -B review/replay.py new-metrics
~~~

既存比較表と出力をファイルごとに照合し、すべて一致すると「Verified every output against the reference files.」と表示します。異なるNumPy・GEOS版では浮動小数の端数などが異なる場合があります。

## 那覇の照合から再計算する

既存の成果と同じ版のリポジトリを用意し、付属の scripts/heights/review を使います。Node 24.22.3、@mapbox/vector-tile 3.0.0、pbf 5.2.1、Python 3.12.14、NumPy 2.5.5、Shapely 2.2.0 を使用しました。Node依存はリポジトリと共通です。生の地理院タイルは同梱していません。キャッシュに gsi-manifest.json と同じ名前で保存済みの場合は再取得不要です。

~~~sh
cd scripts/heights
python -B review/replay.py new-naha --atlas ../.. --tiles .
~~~

キャッシュがない環境で地理院タイルを取得する場合だけ、明示的に次を実行します。36枚・約6.77MBを1.1秒以上の開始間隔で照合し、不足分だけを取得します。配信内容が変わっていたら停止し、入力の版を混ぜません。過去版のタイルが入手できない場合も、同梱した集計用の入力から統計結果は再現できます。

~~~sh
python -B review/replay.py new-naha-download --atlas ../.. --tiles cache --fetch
~~~

- 参照したリポジトリの版とファイル照合値は [source-versions.json](source-versions.json)。scripts/plateau-audit.json と public/blocks/*.bin の元の4ファイルが必要です。各区画の先頭33,871・8,203・21,000・401行が対象です。
- [gsi-manifest.json](gsi-manifest.json) の calibration が true のものを使います。decode.mjs でPBFから建物の外周を復元し、prepare.py が対象範囲を、train-data.py と measures.py が対応関係を求めます。照合後CSVと入力表の展開後バイト列を比較します。元の那覇LOD1は再ダウンロードしません。
- 那覇の再計算時も市外は既存の照合済み表を使い、全数表を再評価します。

## 市外の照合と既存集落の構成も再計算する

別途、地図生成に使った[Geofabrik九州版](https://download.geofabrik.de/asia/japan/kyushu.html)の kyushu-261217.osm.pbf または osm-extract.py による中間ファイルが必要です。OSMファイルやキャッシュは同梱せず、自動取得もしません。元のOSMファイルから処理する場合のみ osmium 4.4.0 が必要です。次の2通りのうち、手元のデータに対応する一方を実行します。

~~~sh
python -B review/replay.py new-all --atlas ../.. --tiles . --osm-source /path/to/kyushu-261217.osm.pbf --stock
python -B review/replay.py new-from-cache --atlas ../.. --tiles . --osm-cache osm-tags.json.gz --stock
~~~

- 生タイル100枚計13,922,304バイト。calibration 36枚、external 64枚、prospective 12枚で、前2群に12枚の重複があります。OSM元ファイルの複製は不要です。--fetch の追加で地理院の未取得分をダウンロードできます。
- osm-plan.py は市町村境界、samples.txt と calibrate.txt の既存タイル集合から選定を再現します。これらテキストファイルのURLを一括取得する必要はありません。external-evaluate.py が高さ・階数別に検証します。
- --stock は当時の drive/settlements.ts と86個の public/settlements/*.bin を読み取り、settlement-impact.mjs で面積帯と件数を照合します。新しい高さロジックを導入済みの場合は --stock を外し、当時の集計表を使います。
- 生データの照合と地域別集計では一時的にメモリを多く使います。低負荷で確認する場合は、まずオフライン再集計を実行してください。

## 主要な数表

| ファイル | 内容 |
|---|---|
| inputs/calibration.csv.gz | 那覇49,225件。z15のタイル、区分、面積、円形度、IoU、地図情報レベル、頂点数、参考高 |
| inputs/*-matches.csv.gz | 市外照合のIoU 0.65以上。高さと階数は別の列。0は欠測。町の対応は *-towns.json |
| reference/validation.csv | 那覇の4条件・13方式の平均絶対差、偏り、二乗平均平方根誤差、中央値、90%点、過大・過小の割合 |
| reference/validation-folds.csv、spatial-summary.csv | 各検証区画ごとの数値、区画を等重みにした集計 |
| reference/deployment-table.json | 那覇全件で計算した参考中央値と件数。那覇内の評価には取り置き区画ごとに学習し直した値を使用 |
| reference/{external,prospective}-validation.csv、*-summary.json | 市外の照合条件別・区分別誤差と市町村別の件数 |
| reference/proxy-sensitivity.csv、sample-support.csv | 階数の換算係数を変えた結果、既存集落と照合標本の件数の違い |
| reference/stock-impact.json | 方式ごとの高さ候補、変更対象件数、平均の変化。firm_blend3 が控えめな中間案 |
| inputs/settlement-impact.json | 既存集落の面積帯別件数。proposed は初期調査の両区分各5帯を当てた平均で、最終候補は stock-impact.json に収録 |

CSVの主結果は那覇で run=naha_z14_iou0.8、group=pooled、subset=all、市外で run=osm_levels_proxy_iou0.8、group=disjoint14、subset=all。高さそのものは osm_height_iou0.8 です。subset=3101、3102、各 size1〜3 で区分別・面積帯別に読めます。単位はm、面積は㎡、末尾 pct はパーセント。bias は推定値−基準値、過大・過小はそれぞれ正・負の差。丸め誤差を避けるため over_pct と under_pct は0.01mを超える差、over_3m3_pct と under_3m3_pct は3.3mを超える差です。形状基準や補正の式は REPORT.md と models.py を参照してください。
