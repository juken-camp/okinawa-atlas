# 比較の固定条件

2026-12-28、道路の変更前に固定。座標は比較する経路上の点、方位は進行方向の真北から時計回り。括弧内は経路長。出発・到着は [courses.mjs](../../scripts/roads/courses.mjs) に公開施設、道路上のピン、既存の体験例を記載した。4つの地域別探索網で本体の Network.route を実行し、スナップした経路を 0〜10000 の本体シークに丸める。距離・方向は経路基準で、左右寄せ後のカメラは別に記録する。校内やピンから道路までの未計算部分は再生に含めない。

|ID|区間・種別|m（全長m）|東経・北緯|方位°|m/単位|局所の確認項目|
|---|---|---:|---|---:|---:|---|
|chatan|安良波公園→デポアイランド・車|25 (2077)|127.7595507,26.3042278|106.08|68.522|北谷の突き当たり、細い側から左折|
|itoman|糸満市役所付近→道の駅・車|0 (1748)|127.6649592,26.1290725|253.16|68.625|左折前、左側、横断と幅の変化|
|nago|名護市役所→名護博物館・徒歩|26 (1691)|127.9780012,26.5917063|24.67|68.351|独立歩道、平行な道路、右折|
|naha|県庁前駅→波上宮・車|310 (1280)|127.6766214,26.2137535|226.88|68.576|那覇の斜めの十字路、道路面|
|shuri|県庁前駅→首里高校・徒歩|3400 (3792)|127.7097021,26.2188109|85.45|68.573|坂、細街路、道路面|
|route58|北谷南側→北谷北側・車|705 (1969)|127.7634365,26.3097616|335.15|68.519|分離した複数車線、橋|
|tunnel|名護東側→西側・車|44 (455)|128.0227936,26.6035308|328.61|68.344|坑口、地形の変化|
|boundary|県庁前駅→首里高校・徒歩|2837 (3792)|127.7050067,26.2189226|38.60|68.573|独立歩道、lanes の区画境界|
|kouri|屋我地島側→古宇利島側・車|220 (2275)|128.0125673,26.6781482|26.03|68.300|駐車場出入口、橋の取り付け、海上|
|kume|兼城港→久米島博物館・車|415 (1505)|126.7567862,26.3415452|38.60|68.500|斜めの多差路、右折|
|kume-school|久米島博物館→久米島高校・徒歩|370 (634)|126.7623464,26.3392237|184.98|68.502|農地沿いの通学路|
|miyako|宮古神社→パイナガマ海空すこやか公園・車|135 (1589)|125.2801899,24.8069568|176.90|69.384|曲線と枝道の境目|
|kurima|来間大橋宮古島側→来間島側・車|145 (2440)|125.2712231,24.7304328|233.62|69.427|海沿い、脇道から橋へ|
|ishigaki|美崎町→石垣島鍾乳洞・車|130 (3031)|124.156136,24.3400851|66.36|69.643|市街の生活道路、続く急角度の曲がり|
|yaeyama|八重山農林高校→八重山高校・徒歩|50 (429)|124.1637168,24.3447645|129.68|69.640|学校間のずれた交差点|

次の6区間は変更前の撮影と経路の成立確認にとどめ、開発用の判定から除外。検証版を決めてから比較する。地域ごとに通学経路を1つとし、道路の重複があり得るため互いに独立な無作為標本とは扱わない。

|ID|区間・種別|m（全長m）|東経・北緯|方位°|m/単位|
|---|---|---:|---|---:|---:|
|nago-school|名護高校→名護市役所・車|100 (2153)|127.9844878,26.6036234|288.68|68.344|
|koza|コザ高校→美里工業高校・徒歩|165 (2010)|127.8192064,26.3336987|34.27|68.505|
|nahasho|那覇商業高校→那覇高校・車|120 (1163)|127.6777927,26.2164227|133.29|68.574|
|kume-port|久米島高校→兼城港・徒歩|75 (1141)|126.7613767,26.3382595|24.14|68.502|
|hirara|宮古高校→宮古総合実業高校・徒歩|80 (1691)|125.2859840,24.7983641|323.10|69.389|
|ishigaki-east|八重山商工高校→美崎町・車|140 (2108)|124.1725329,24.3333336|265.78|69.647|

## ブラウザで再現

Node 24 のリポジトリ直下で実行。比較元は固定の ROAD_BASE のビルド。同一の撮影コードを使い、異なる出力ディレクトリに保存する。127.0.0.1 の未使用ポートを確認してから起動する。

```sh
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4273 --strictPort
```

別シェルで Chromium の実体と Git 外の保存先を指定する。WebKit は Playwright 同梱版を用意して ENGINE=webkit。画面操作や親ページへの復帰は本体の npm run browser も別に実行する。

```sh
export CHROME=/usr/bin/chromium BASE=http://127.0.0.1:4273/
export SHOTS=/tmp/roads-001
SET=all node scripts/roads/courses.mjs
COURSES=chatan,itoman,nago,naha WEATHER=sunset,rain,night node scripts/roads/capture.mjs
RESUME=1 node scripts/roads/capture.mjs
SET=holdout SHOTS="${SHOTS}-blind" node scripts/roads/capture.mjs
COURSES=naha,shuri NO_SURVEY=1 SHOTS="${SHOTS}-mask-off" FRAMES=0 node scripts/roads/capture.mjs
WIDTH=1366 HEIGHT=896 COURSES=chatan,itoman,nago,naha,kurima,ishigaki SHOTS="${SHOTS}-wide" node scripts/roads/capture.mjs
```

- [capture.mjs](../../scripts/roads/capture.mjs) はローカルの親ページから経路をメモリ内で渡し、配信用の drive.html を開く。外部通信を遮断する。Three.js の DevTools イベントで [計測器](../../scripts/roads/probe.mjs) を接続。製品側にテスト依存・カメラ特例を入れない。
- 標準は 393×852 CSS px、DPR 1、タッチ、ja-JP、Asia/Tokyo、視差軽減、乱数初期値 20261228。路面からの目の高さは車 1.449 m・徒歩 1.656 m 相当、縦画角は縦長 83°、横長 62°。真上は 113.85 m、60°。いずれも本体の 69 m/単位の換算値。昼（晴）、夕暮れ、雨、夜はプレイヤーの演出プリセット。実在の日時の日照を再現したものではない。
- eye は案内付き、clear はパノラマ、left は糸満の左見回し、above は真上、return は復帰後。profile.json に頂点対・高さ・車道幅・案内位置・左右の開口・属性・横断・データ由来を保存。stats.json に実際のレンズ・位置・姿勢、要求した描画バッファ、ブラウザ版、描画機器、エラーを記録。
- 走行画面は 200 ms ごとの固定時刻を本体の再生処理に与え、同じ向きと進行率で連続12描画を記録。開始点は順に chatan 37 m、itoman 19 m、nago 46 m、naha 318 m、tunnel 45 m、boundary 2840 m、他は表と同じ。車 30 km/h の2倍、徒歩 4.8 km/h の5倍。シークごとの静止画ではない。ソフトウェア描画時は本体の動的解像度も記録する。
- 初回表示は親がフレームを作ってから painted を受け取るまで（経路探索を除く）。転送は停止位置の確認時までのフレーム内 Resource Timing の transferSize と encodedBodySize。描画時間は RAF コールバックから1画素同期読み戻しまでの経過 ms。JPEG エンコードは計測後。描画回数と三角形は renderer.info.render の画面用パス。影の別パスを含む GPU 時間や実機の FPS は求められない。
- 経路中心は Mercator 投影の at(t) を維持。位置の外部照合には緯度 φ に対する局所係数 40075017 cos(φ) / 524288 を使う。基点の開発用点では 68.300〜69.643 m/単位で、一律 69 と約 −1.0〜+0.93 % の差。16.8 m は描画域で、車道幅・歩道幅は別に集計する。

## 独立資料との見比べ

```sh
export REF=/tmp/roads-reference
FETCH_GSI=1 node scripts/roads/reference.mjs "$REF"
node scripts/roads/overlay.mjs "$REF" "$SHOTS"
```

国土地理院の[ベクトルタイル提供実験](https://maps.gsi.go.jp/development/vt_expt.html)の道路中心線（z15）と道路縁（z16）、[全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html)（z18）を加工。2026-12-28 に調整用の各点付近だけを取得。ファイルのパス・SHA-256・欠測はローカルの各点の JSON に残す。[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)に従い、比較図は出典・加工を表示し原寸写真を Git や配信物に保存しない。端末からこれらの検証用通信は発生しない。

比較図は北が上で各辺 110 m。右の道路面は国土交通省 PLATEAU 那覇市（2020年度）の内周を含む外形、橙の線は [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)（ODbL 1.0）。両者は描画入力。写真や地理院道路の取材時期は地点で異なり、歩道を含む道路縁と車線境界、分離帯を含む中心と片側車道の中心、道路上を通る構造物を混同しない。z15/16 の量子化はそれぞれ約 0.27/0.13 m、z18 の1画素は約 0.53 m で、測量上の位置精度を保証しない。

完全に同じカメラから道路形状だけを比較する場合、別の SHOTS に出力して `PIN_VIEW="$OLD_SHOTS"` を追加する。検証用の描画直前に同じ位置・姿勢を読み、描画後に本来のカメラに戻す。経路と描画物は通常どおり更新し、計測器は距離、画角、ビューポートも照合する。stats.json に pinned と実際のカメラ位置 actual を保存する。この比較は操作や性能の判定には使わない。通常の走行評価は PIN_VIEW を指定せずに実行する。

## 海中道路・上下線

`COURSES=causeway-car,causeway-walk,causeway-car-rev,causeway-walk-rev`。本島側から平安座島方面は北緯26.33169 東経127.911〜26.33722 127.94145、逆向きは26.337129 127.94149〜26.33160 127.911。上下線の別の始終点を道路上に取る。通常検索で車・徒歩とも約3,230 mと約3,234 m。高さや構造物を調整した追加検査用。経路の選択、視点の単位、実装は [bridge-routes.mjs](../../scripts/roads/bridge-routes.mjs) と [capture.mjs](../../scripts/roads/capture.mjs)。

|コース|指定m|動く枚数|海側の診断用視点 FLANK / HEIGHT_M / AIM（m）|
|---|---|---|---|
|causeway-car|384|9|−120 / 14 / 15|
|causeway-walk|475|9|−57 / 9 / 0|
|causeway-car-rev|2608|9|−120 / 14 / 15|
|causeway-walk-rev|2635|9|−57 / 9 / 0|
|causeway-car|2950|6|−57 / 9 / 0|
|causeway-walk-rev|187|6|−57 / 9 / 0|
|causeway-walk|511|6|−120 / 14 / 15|
|causeway-car|682|6|−57 / 9 / 0|
|shore-uruma-car-rev|4357、4640|各6|−57 / 9 / 0|

車の START_M は指定−7、徒歩は指定−4。静止7枚は通常、風景、左右、上空、復帰、診断用側面。手順の例は次の通り。前後の配信ポートは別にする。

```sh
export COURSES=causeway-walk STATION=511 START_M=507 FRAMES=6 SPACE=1 BOTH_SIDES=1 SIDE=1 TRACE_IO=1 FLANK=-120 HEIGHT_M=14 AIM=15
SHOTS="$OUT/before" BASE="$OLD" node scripts/roads/capture.mjs
PIN_VIEW="$OUT/before" PIN_DECK=1 SHOTS="$OUT/after" BASE="$NEW" node scripts/roads/capture.mjs
PIN_VIEW="$OUT/after" SHOTS="$OUT/absolute" BASE="$OLD" node scripts/roads/capture.mjs
```

### 海中道路の盛土の再検査

上下線4経路は上と同じ。橋の間と両端の路肩は次の位置でも記録。通常・風景・左右・真上・復帰・側面と、車は9 m手前、徒歩は4 m手前から連続8枚。環境変数は上の例のうち `TRACE_IO` を外し、`FLANK=-51 HEIGHT_M=6 AIM=0` に変更。左右と回転、路面からの高さを固定した。橋の近くの落差は上の682、4357、4640 mでも再撮影。

|経路|指定 m|
|---|---|
|causeway-car|339、652、2001|
|causeway-car-rev|2863、416|
|causeway-walk|1386|
|causeway-walk-rev|1201、2122|
|shore-uruma-car-rev|6528（開始6516、連続9枚、側面を除き TRACE_IO=1）|
|shore-uruma-walk|615（開始608、連続11枚、側面なし）|

```sh
export COURSES=causeway-car,causeway-walk,causeway-car-rev,causeway-walk-rev
for name in cross-bank branch-contact banks deck-grade route-space overlap contours
do
  node "scripts/roads/$name.mjs" > "$OUT/$name-after.jsonl"
done
python3 scripts/roads/contours.py "$OUT/dem" "$OUT/contours-before.jsonl" "$OUT/contours-after.jsonl" --fetch-gsi
```

前版にも同じ計測スクリプトを複製して使う。対向側は経路を別に探索し、測点12 mから終点の12 m手前まで1 mごとに法線と交わる対応点を探す。間隔7.8～14 m、進行方向のずれ15 cm以下。両端と中央の3点の高低差と欠測を別に数える。支えは100 mごと、半径56 m。見えている脇道の三角形の重心から実際の地形か下側の支持面までの間隔を測る。

### 坂の手前と遠い画素を区別する

```sh
SIGHT=1 DETAIL=1 WALKERS=1 node scripts/roads/temporal.mjs "$PRE" "$POST" > pulses.json
DETAIL=1 node scripts/roads/occlusion.mjs pulses.json "$PRE" "$POST" > hits.json
```

`WALKERS` は撮影時も指定。記録されていない場合、古い歩行者モデルでは解析時の `WALKERS` を省ける。対象コースを `COURSES` で指定できる。比較の総計は全ての射線を含む従来の `totals`。SIGHT を使うとさらに3コマのうち1コマでも次に当てはまるものを優先順に分ける。

1. `behind` は手前の路面に視線が先に当たり、測定対象までの距離との差が25cm超。
2. `uncertain` は記録範囲内に交点がないか、意図した距離より25cm超先の交点しかない。
3. `wide` は中心で同じ路面に当たるが、双一次補間の4点のどれかで前後1mを超えるか、交点がない。
4. `local` はほかの条件に該当しない。全比較版に共通した標本を `matchedLocal` に併記。人物・車体や日影の可能性も含む。人数の少ないフレームを選び直さない。

`profile-rays.mjs` で記録済み左右頂点から元と同じ対角線の三角形を復元し、最初の交点までの距離を調べる。全幅16.8mに含まれる透明領域を避けるため、隣接断面の狭い方の半幅より10cm内側までを直線近似する。曲線や交差点の実際の塗り分け、反射・遮蔽物全てを再現する検査ではない。急坂で測定点が隠れたまま実際の画面が瞬いた可能性も残る。

## 横断歩道脇の点状ブロック

`TACTILE=1` は低速の画質検査専用。実際の運転画面と同じ画面で点の処理だけを旧式に戻したもの、対象を特別な色にしたもの、復帰後を比較する。描画時刻・太陽の影地図を固定し、初回は何も変えない材質の複製と旧式の再描画も確認する。開発用コースの例。各実行の出力先は別にする。

```sh
export BASE=http://127.0.0.1:4273/ ENGINE=webkit WIDTH=393 HEIGHT=852
export QUICK=1 WALKERS=1 TRACE_IO=1 TACTILE=1 FRAMES=6
COURSES=shuri STATION=1066.7 START_M=1062.2 SHOTS=shots/step node scripts/roads/capture.mjs
COURSES=naha STATION=517.6 START_M=508.5 SHOTS=shots/park node scripts/roads/capture.mjs
COURSES=ishigaki STATION=178.7 START_M=169.2 SHOTS=shots/bay node scripts/roads/capture.mjs
COURSES=shuri STATION=1207.4 START_M=1204.5 SHOTS=shots/turn node scripts/roads/capture.mjs
node scripts/roads/tactile-temporal.mjs shots/{step,park,bay,turn}/*/stats.json
unset TACTILE
DETAIL=1 node scripts/roads/ink-check.mjs
WEBKIT=1 DETAIL=1 node scripts/roads/ink-check.mjs
```

ImageMagick 7 の `magick` を使用。各撮影の stats.json に PNG、実描画の行列、道路・歩道の頂点を保存。主経路の帯と立体歩道で視線に最初に当たる点を使う。前後3コマで同じ層、投影し直した差2mm以内、各コマの線形補間の4画素すべてが対象に収まる場合に限り、中央が極値なら前後との差の小さい方を採る。母数は同一地点を追った点数。隣接する画素を含み、独立した事象数ではない。表示サイズと描画バッファは一致しない場合がある。固定環境での比較には別に `TACTILE` を外し、通常のビルド間の `PIN_VIEW` を使う。
