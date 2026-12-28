# ３Ｄの景観と検証方法

## 観察対象と合格条件

学校写真は `photos.json` に記載した現地写真、路上風景は国土交通省の PLATEAU VIEW 那覇市と[地理院地図の空中写真](https://maps.gsi.go.jp/)を参照する。住宅・校舎の外壁は淡いコンクリートだけで均一に光らず、梁・庇の下の暗がりと開口部の映り込み、花ブロック、室外機、潮風によるくすみがある。`public/schools/21.jpg`・`52.jpg` の廊下の奥行き、`03.jpg`・`09.jpg` の樹冠と地面の明暗を手がかりにした。これらは建物の外観と光の参考例。路上の同じ視点を撮影した正解画像ではない。

- 学校と街区の座標・高さ・候補経路を動かさず、同じ標本の表示町名と方位を確認する。
- 中層街区では隣接棟の全面が同じ窓の反復にならない。幅2.7m未満の壁に広い窓を貼らず、入口は正面一か所に絞る。再訪・視点移動・昼夜切替でも模様は固定する。
- 輪郭と樹皮の割れ、低木が浮く見え方、人物の足底、木陰と庇の影、太陽の方向を静止画と再生の両方で確認する。画面外の建物の影を落とさない不具合がないこと。
- WebKit と Chromium の少なくとも一方で比較画像を保存する。シェーダーエラー、地図失敗、真っ暗な初期表示、欠けた操作ボタンを見逃さない。性能は同一機材・同じ画角・同じブラウザで比較し、実機以外の結果を実機の速度として公表しない。

## データと推定

那覇市の４区画は `scripts/plateau.py B3DM_DIR --audit` で元の211ファイルから取り出した先頭の63,475件を照合済み。`npm test` で公開バイナリのハッシュを再検査する。同じ区画内のOSM、国土地理院補完は別扱い。追加取得を選ばない場合も同じ処理で判別できる。`canvas.dataset.plateauBuildings` はカメラの視野と外接箱が交わり Three.js の色パスに送った該当物件数。他の建物による遮蔽は判別していない。国際通りの実証区間は別方式で `plateauFeatures`・`plateauTriangles`・`photoWalls` に記録される。

都市全体の輪郭・高さの出典、標高・航空写真・地表被覆の範囲は [データ仕様](data.md) を参照。通常区間で窓、店舗、壁材、柱や換気口、屋上設備、屋根の汚れを実測とは扱わない。外観や用途の参考になりそうな地図属性がなければ、寸法と安定した座標ハッシュから立面を選ぶ。花や樹種、枝葉の揺れ、太陽と空気の色は演出。太陽は撮影日時の再現ではない。

## 再現

1. Node.js 24 で `npm ci`、`npm run check`、`npm test` と `npm run build` を実行。`npm run preview -- --port 4173` で同じビルドを配信する。
2. Playwright の WebKit が利用できる環境で次を実行。コース番号に `c`（車）か `w`（徒歩）を付け、コロンの後は経路の進捗率を１万分率で指定。スライダーで停止し、再生速度の揺れを除く。`stations.json` に視点と描画統計を記録。Chromium は `ENGINE=chromium CHROME=/path/to/chromium` で選択できる。

```sh
SHOTS=shots/after node scripts/scene-gallery.mjs 1c:0,800,3200 5w:0,5500 3c:1850,4500 4w:500,6200 6c:0,4700 7c:1700,7500 2w:1500,5200 0c:1000
WIDTH=393 HEIGHT=852 MEASURE=7 SHOTS=shots/mobile node scripts/scene-gallery.mjs 1c:800 2w:1500 3c:1850 7c:1700
WEATHER=sun,sunset,rain,night SHOTS=shots/light node scripts/scene-gallery.mjs 1c:800 3c:1850 4w:6200
```

`MEASURE` は指定回数の静止再描画を行い、影と色を含む WebGL の描画呼び出し、三角形数、連続フレームの間隔を集計する。ブラウザのキャッシュやソフトウェア描画の負荷に時間は左右される。計測用のAPIラッパーを本番のページには含めない。

## 樹木の再生成

[Poly Haven Island Tree 01](https://polyhaven.com/a/island_tree_01)・[02](https://polyhaven.com/a/island_tree_02)（CC0）各1KのglTFと参照画像を、元のファイル構成のまま同じディレクトリに保存。Blender 4.3.2のCyclesで元モデルの葉から密度の違う16種類の枝葉を焼き、元の葉の三次元分布に沿って配置する。Blender はバックグラウンド実行でジオメトリ、UV、カメラ、レンダリングを制御できるので、常駐のMCPサーバーは必要としない。

```sh
blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/leaf-bake.py -- /path/to/ASSETS
python scripts/tree-canopy.py /path/to/ASSETS /path/to/OUT
```

後段はNumPy、ImageMagick、meshoptimizer の gltfpack（npm 1.3.0）を使用。幹と枝の比率を別に指定し、幹は色・法線・粗さ・遮蔽を保持。`tree.glb` が `public/tree.glb`、`broad.glb` が `public/kokusai/tree.glb` に対応。テストと上記の目視確認を実施してから採用する。

## 天空と反射

昼は [Kloofendal 48d Partly Cloudy](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)、夕方は [Qwantani Sunset](https://polyhaven.com/a/qwantani_sunset_puresky) の全天球HDR（ともにPoly Haven、CC0）。同じ雲を反転して継ぐ方式を外し、空、建物の窓、車のガラスに同じ方角を使う。方位は演出で、太陽高度は素材に合わせる。日中の間接光に使うHDRは1Kを `scripts/sky.hdr` に保存。太陽円盤に相当する上限を抑えて直接光との二重計上を避けている。夕方・夜間・雨の間接光はこれに色と強度を付けた近似。

```sh
node scripts/sky-dome.mjs kloofendal_48d_partly_cloudy_puresky_4k.hdr qwantani_sunset_puresky_2k.hdr public/trip-sky.webp
node scripts/drive-light.mjs
```

## 描画の負荷を抑える仕組み

建物をカメラと光源の視野に分け、両方で必要な建物は同じ頂点とインデックスを共有する。画面外から影だけが落ちる場合も残す。地形は既存の頂点・法線と三角形の順序を維持したまま、視野に重なる部分を描く。道路側の地形生成やデータの形式には依存しない。

歩行者４人の表示用メッシュは各7,852〜7,853面。影と画面で小さく映る人物は、同じ関節・足の位置・動作に追従する別インデックスを使う。`node scripts/actor-shadows.mjs` で、同梱のMakeHuman由来モデルとmeshoptimizer 0.22.0から `public/kokusai/walker-shadows.bin` を再生成可能。全員分25,192バイト。初期姿勢での簡略化誤差の指標は最大11mm、各1,048〜1,050面。追加ファイルの読み込みに失敗した場合は元のモデルで影を作る。

車両・樹木・街灯は `node scripts/street-levels.mjs` で33組の軽量なインデックスを生成する。GLBを読み込んで前輪を分ける処理は本番と共通。位置、UV、色、操舵、回転、風は元モデルと共有し、枝葉の透過テクスチャは維持する。追加分は `public/street/silhouettes.bin` の95,040バイト。形状が変わった場合やファイルが破損した場合は元のインデックスで描画する。手前の人や車を含むまとまりは詳細なモデルを使う。切替は実際の描画バッファでの投影寸法と前回の状態で判定する。建物は遠くの推定の庇・柱だけを省き、屋根・壁と出典の集計は維持する。

スマホの解像度は静止時132万画素、再生中81万画素を上限とする。負荷が続く間だけ段階的に下げ、余力が戻ってから上げる。GPUが詰まるときは WebGL 2 の同期状態を待ち時間ゼロで照会し、古いフレームを積み上げない。入力、停止や復帰、向きの変更を評価に含める。`node --test tests/performance.test.mjs` で段階的な回復、インデックスの復元、実モデルの整合、屋根の維持を確認する。

## 動きと音

- 一般ルートのすれ違いは再生中の秒数と道に沿った距離を使う。移動速度を変更しても舞台の時間を巻き戻さず、停止時は人物と車の位置を固定する。実際の交通量・走行・交通規制の再現や運転案内には使えない。
- 進行する車の前後軸の高さを既存の道路面から取得。左右の前輪の旋回軸をタイヤから求め、走行距離に応じて回す。３車種ともBlenderで作った架空の車。一般ルートの駐車枠と対向車に小型車を追加した。外装塗料の映り込みはPMREMと周辺建物の高さから求めた近似。
- 歩行者のMakeHuman素材は肌や靴を保って衣類の色を変える。歩道のすれ違いでは前後約4 mで少しずつ脇へ寄せ、建物・植栽に入る候補は避ける。すべての個体に衝突判定や交通行動を持たせてはいない。
- 車道・歩道での移動方向と見回す向きを分け、カーブで少し先を向く。正面に戻す操作では短い回転を選ぶ。動きを減らす端末設定では補間や揺れを抑える。
- 環境音は利用者が選んだときだけ Web Audio を初期化する。エンジンの燃焼パルス、風、接地音、雨などは合成。車種・速度・天候・距離による音の違いも演出で、現地録音や生の交通情報を含まない。一般ルートで海岸線を読み込んだときは最寄り94 m以内の線分から波の方向を決め、近くの演出車両は距離差で左右と音高を変える。バックグラウンドと一時停止で出力を止め、終了時にグラフを閉じる。ブラウザに音声出力がなくても地図と再生を利用できる。

小型車の再作成は Blender 4.3 と gltfpack を使用。試験用の出力をそのまま本番に置かず、車軸名・材質名・容量・表示を確認する。

```sh
mkdir -p /tmp/atlas-hatch
blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/hatch.py -- /tmp/atlas-hatch
gltfpack -i /tmp/atlas-hatch/hatch.glb -o public/street/hatch.glb -si 0.61 -kn -km
node --test tests/motion.test.mjs
BASE=http://127.0.0.1:4173/ ENGINE=webkit node scripts/scene-audio.mjs
```

音の試験は実際のブラウザ上で、初期状態、再生、雨、一時停止、目線と上空の往復、徒歩への切り替え、消音と終了を検査する。音量は出力ノード直前のサンプルを測定する。スマートフォンの実機スピーカーによる確認は別途必要。

## 遠景の検証

通常区間は島ごとの圧縮データを1ファイルだけ追加で読む。本島、久米島、宮古、八重山の順に 439,707 / 20,696 / 59,548 / 133,720 バイト。各観測点の住所・緯度経度を配信元に送る必要はない。国際通りの実証区間は既存の専用モデルを維持する。遠景の取得に失敗したら同梱済みの広域地形を利用する。

- `scripts/distant-land.py` は `scripts/walk-elevation.py` の標高画像キャッシュと `public/land` を同じ投影の128×128セルに集約する。欠測と海面を区別する。樹冠の高さは森林・マングローブ被覆率から最大6.6mを加えた表現。個々の木や外観を実測として扱わない。
- 地表から見える山並みには [Mapbox Martini](https://github.com/mapbox/martini)（[ISC](../public/martini-LICENSE.txt)）を使用。カメラの基準点を固定格子に置き、距離で傾斜の許容誤差を変え、遠方では地球の曲率を加味する。地形は最大14,800三角形。通常の街路の描画距離の外まで地形だけを表示する。視野判定は同じ地形の連続する面をまとめて行う。
- 数百m圏の建物は読み込み済みの調査・地図データの外形から、近景9区画との重なりを除いて描く。精細モデルの描画数（`plateauBuildings`）に合算しない。`farHouses` は作成済み外形の数、`farGroves` は視野内の樹群候補数。`distantCells` は受信した区画数、`distantSamples` は簡略化後の全方位地形に使うズーム14由来の頂点数。いずれも画面上で実際に見える物体の数ではない。
- 石垣市の県道208号、久米島、名護、那覇などの同じ位置で、山並みの欠落、林の白浮き、天候間の見え方、視点を上げたときの接続を確認する。自動試験では地形の境界を除く全辺が２面で共有されること、画面外の建物を間引き、振り返って復元できることも確認する。

```sh
python scripts/distant-land.py /path/to/walk-elevation-cache /tmp/terrain-audit
node --test tests/distant-terrain.test.mjs
BASE=http://127.0.0.1:4173/ WEATHER=sun,sunset,rain,night node scripts/scene-gallery.mjs 4w:6200 7c:7500 5w:0 2w:1500
BASE=http://127.0.0.1:4173/ AERIAL=1 node scripts/scene-gallery.mjs 4w:6200 1c:800 6c:4700
```

## 地理院の建物外形の照合

`public/settlements` は通常の街路の追加レイヤー。市街地の目安に ESA WorldCover の人工被覆を使い、既存建物の総面積が小さく道路のある場所を選ぶ。人工被覆を建物に変換することはない。地理院のズーム15の建物面（分類コード3101〜3103）のうち、面積17〜2,400㎡の有効な輪郭を元の頂点精度で保持する。タイルの切断面や穴を含む候補は除く。区画をまたぐ既存建物や駐車区画も含めて近接を検査する。道路幅の目安からさらに0.6〜0.98m以内、追加候補同士が0.32m以内などの紛らわしい組は除く。`lanes` は読み取りのみで、経路や路面の形状に影響しない。

2026年12月の処理では929タイルの503,292件の候補から111,400件を採用。面積から1〜3階、近くに道路がある87,145件はその位置から正面を推定した。道路や建物の位置ずれ、除外による空白はあり得る。74区画の合計1,599,858バイト、最大の区画は205,039バイト。通常の区画と並行し同一オリジンから必要な範囲を取得する。遅着時は関係する区画だけ作り直し、取得できなければ基本データで継続する。`regionalBuildings` は視錐台内で描画に渡した追加外形数。遮蔽は引かず、`plateauBuildings` には含めない。

`scripts/settlements-audit.json` は入力建物列と圧縮出力のSHA-256を記録する。原典が更新されたときは件数と差分を確認のうえ、`OUTPUT/*.bin` を `public/settlements`、`index.json` を `drive/settlements.json`、`audit.json` を `scripts/settlements-audit.json` に配置する。再現には Node.js 24、Python、NumPy、Shapely 2.1以降が必要。

```sh
python scripts/settlements.py plan CACHE
WORK=CACHE node scripts/settlement-tiles.mjs --download
python scripts/settlements.py pack CACHE OUTPUT
python scripts/settlements.py check CACHE OUTPUT
node --test tests/settlements.test.mjs
export BASE=http://127.0.0.1:4173/ TRIPS='{"9":["開邦高校","南風原町役場"]}'
SURVEY=required node scripts/scene-gallery.mjs 9w:4400,8200
SURVEY=hold node scripts/scene-gallery.mjs 9w:4400
SURVEY=off RELIEF=off node scripts/scene-gallery.mjs 9w:4400
```

## 水面・草地・人通り

同一視点で色・法線・照明・航空写真を別々に描いたところ、糸満の水面の格子状の点は拡散色に含まれていた。近景の砂の表面を波にも繰り返していたことと、縮小された地表の画像に隣の材質が混ざることを分けて処理した。

- `drive/ground-atlas.ts` は砂・舗装・葉などを、読み込み時に４層のテクスチャ配列に分ける。各層は別々に縮小する。読み込みが失敗しても１画素の代替を持たせる。手前と遠景は同じテクスチャを共有する。
- `drive/island-surface.ts` は海岸のマスクを維持する。風による波の傾きに２つの向きと周期を使い、照明と環境マップで反射を変える。地理院写真の水と整合する色だけをごく一部に使う。波の傾きと畑の色むらは１枚の256角画像の別チャンネル。粒子の追加・別カメラ・時間更新専用のタイマーは使わない。波・風・収穫時期・水深を観測したデータではない。
- `drive/meadow.ts` は[Poly Haven の Grass Medium 01](https://polyhaven.com/a/grass_medium_01)（CC0）の４つのメッシュを使用。各三角形の内側から採色し、頂点色に変換した。草葉の詳細は16m以内、計2,080三角形（PC 3,980）以下。茎の根元を固定し、同じ風と視点で本体と影を更新する。森林や草地等の候補範囲は従来の土地被覆、地理院写真と地図から選び、個々の株は演出とする。
- `drive/street-life.ts` は中心線から左右15・31mの計８点で土地被覆を読み、沿道の建物・店舗数と合わせて人通りの目安にする。１棟の差や表示範囲の更新で、カメラのそばの通行人数が急に変わらないようにする。狭い場所ですれ違うときは歩道の範囲で間隔を取る。実際の利用者数や交通量ではない。

`scripts/field-check.py` は固定した上空画像の海面と畑を切り出し、高周波成分の周期的なピークを調べる。比較範囲は橋・岸・文字を避けた画素単位の固定矩形で、向きや高さ・解像度を変更したら位置を再確認する。単色化で合格しないよう輝度と分散も調べる。画像の写実性を保証する指標ではない。傾き、海岸の位置、木の影、遠景との接続は目視で比較する。

```sh
# Python 3 / NumPy / Pillow。ビルド時の再生成だけに使用
python scripts/island-texture.py
python scripts/meadow.py /tmp/grass-medium --download
node --test tests/island-surface.test.mjs
export BASE=http://127.0.0.1:4173/
AERIAL=1 WEATHER=sun,sunset,rain,night SHOTS=/tmp/shores node scripts/scene-gallery.mjs 4w:6200 6c:4700
python scripts/field-check.py /tmp/shores
FIELDS=required node scripts/scene-gallery.mjs 4w:6200 7c:7500
FIELDS=off node scripts/scene-gallery.mjs 4w:6200
```

## 住宅の前庭

玄関脇の花ブロックは正面・背面・面取りと開口の内側を持つ形状。Blender 4.3.2 で `blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/hana.py` を実行すると `drive/hana.json` を生成する。一片396 mm、厚さ124 mmの架空のモジュール。近くは288三角形、遠景と影は80三角形で貫通・面方向を検査。画面と太陽の範囲ごとに描く部材を絞る。建物に合わせて4〜6列×2段、側面への折り返しと基礎。材質は既存 CC0 コンクリートと低木を再利用。塀・鉢と植物はそれぞれインスタンスを共有する。スマホ幅で最大3面と9鉢。位置も用途も演出であり、実際の花壇や門を示さない。

- 近景の外壁前（67 m以内）に限る。入口中央2.5 mを確保して左右の候補を検討。建物、駐車場、水面、公共施設・既存の植生・設備や通行空間を除外。9点で高さ、道路と他の物体からの離れを検査し、高低差が中心から9.5 cm超の地点には置かない。歩行と散策の衝突回避に四辺を渡す。
- `BASE=http://127.0.0.1:4173/ PAN=14 COURTS=required node scripts/scene-gallery.mjs 1c:800` で北谷の同じ地点・西向きを再現。`PAN` は操作画面の左矢印の回数（負なら右）。`WEATHER=sun,sunset,rain,night` でも比較。初案の歩道寄りの小さな独立壁は、建物寄りの折り返しを持つ塀と別の幅の鉢に変更した。

## 走行地点の地名

車の視点は車線に寄せる一方、通り名は経路の中心線で照合する。候補の接線と進行方向（逆向きも可）の一致度0.93以上、横ずれ1.2 m未満。同じ地点で見回しても通り名を変えない。歩行は近くの平行な道を12 m以内で「沿い」と区別し、自由散策に経路の通り名は出さない。橋・トンネルの名前は当該種別の経路かつ同方向の線がある場合だけ追加。海上の町名がないときは、この先の経路上で町名の分かる距離と町名を添える。行政界までの正確な距離ではない。主となる地名と進行方向はタップすると周辺地図とともに全文を表示する。

- `PYTHONPATH=... python scripts/guide-structures.py /path/to/kyushu.osm.pbf` で `public/guide-structures.bin` を再作成する。地名照合用の地物、© OpenStreetMap contributors / ODbL、[九州版](https://download.geofabrik.de/asia/japan/kyushu.html) 2026-12-17。橋289名称390区間、トンネル39名称52区間、道路の別称12名称101区間。一般道グラフの道順や描画には無関係。追加の名称データは任意で、未取得でも通り名・町名・走行は使用できる。
- `HUD=1 WIDTH=393 HEIGHT=852 BASE=http://127.0.0.1:4173/ node scripts/scene-gallery.mjs 6c:4700,5100` で糸満を再撮影。国道331号（糸満道路）。「糸満道路」は橋の名前ではなく、地図に記録された道路の別称。走行中の実用ナビには対応しない。

## 足元と日影

- 通常コースの人には、既存の描画用地表を読み取り、進行位置の左右にある三角形から求めた局所の高さ・勾配を適用する。身体の縦軸は直立したまま靴底と接地影の両方に同じ勾配を使う。高さが大きく違う別の層や急斜面を足場にしない。先行実証区間では従来の高さ関数と段差を参照する。歩道・通行規制や実在の人の位置を測ったものではない。
- 読み込み時に４体の衣服付きMakeHumanモデルの靴底をポーズごとに抽出し、着地するかかとから離れるつま先へ重心を移す。靴ごとの接触位置の違いは同じモーフの比率で補間し、ひとつのバッチで描画する。歩幅1.14m/周期を身長に応じて調整。テストは `node --test tests/footing.test.mjs` で実際の靴形状に対して行う。
- 同じ宮古の3c:1850で接地影、日影を片方ずつ無効化して比較。脚だけ影が途切れて見える問題は簡略モデルを解除しても残り、影の解像度に依存した。影マップは初期描画と通常再生を小型512px・普通1024px、静止時はそれぞれ1024px・2048pxとし、光源のグリッドとバイアスも変更する。再生中は23ms未満が1.75秒続いたときだけ1.5倍を試し、負荷が高まれば戻す。フレームバッファの解像度は既存の別制御。実際に確保した幅は `canvas.dataset.shadowWidth`（日影なしは0）。
- 比較対象は宮古3cの1750、1820、1850、1900、4500、北谷1cの760、800、960、開邦高校→南風原町役場の徒歩4400、名護高校→名護市役所の車7200。WebKit 960×540、晴れで同一経路・同一進捗。靴底低部の重心にある三角形の高さと低いほうの靴の最下点の差を、表示縁の外を除いて概算。画面周辺を含む延べ55人で中央値が9mmから1mmに変化した。サンプル数も位置も限定的で、実際の測量精度や全場面での無干渉を示す値ではない。

## 沿道のヤシ

- 公開写真（那覇空港周辺）と宮古島市3c:4500を並べ、葉の中肋から空が透けること、重なった葉が一枚の板にならないこと、歩行者の顔に葉先が来ないことを目安とした。幹の質感と風の制御は既存のものを使い、葉を22本の螺旋配置にして弧長に沿って小葉を展開。若い葉・下垂した古い葉の伸び、反り、葉先の傷みや欠落には再現可能なばらつきを持たせた。樹種や植栽位置の実測ではない。
- 同一のインスタンスに近・遠２組のインデックス。近くは一つの小葉に３面、遠景と影は同じ根元・先端を使う１面。幹・葉とも１マテリアルで、色と影の変形には同じ時計と風を使う。従来と同じ通信量と呼び出し数を目標に、追加画像は使っていない。小葉の中央のハイライトと幹の葉痕は画面上の幅で減衰する。
- `node --test tests/fronds.test.mjs` は葉先の共用、モデル寸法、ランダム種ごとの形状、最小スケール・傾き・強風の仮定に対する高さ、影の切替と描画範囲の復元を検査。傾斜地での樹冠と周辺物件すべての衝突を保証するものではない。`WEATHER=sun,sunset,rain,night BASE=http://127.0.0.1:4173/ node scripts/scene-gallery.mjs 3c:4500 0c:1000` で同じ視点を再現できる。
