# 道路専用ブランチの受け渡し

## 分担

[新しいPersistentスレッドに渡す全文](road-lab-goal.md) は `/goal` から始まるファイルです。道路用の初回の基点は `d2a88ade162cd471f45e1c1939751ce65cf22638` 。この案内自体は基点より後の main にあります。専用ブランチ名は `feature/drive-roads-v1` です。

| 担当 | 作業場所と責任 |
| --- | --- |
| 本体 | 現在のcloneの main。学校、進路、ルート探索、車・徒歩の３Ｄ再生とバスの乗降データ、建物、沿道、カメラ、共有する型と配信を担当。道路側の専用ファイルの編集は統合時まで留保。 |
| 道路 | 別cloneの専用ブランチ。`drive/roads/` と道路用の既存8ファイル、専用の資料、試験、配信用素材のみ。正確な範囲は `scripts/check-road-scope.mjs`。進捗は `docs/roads/PROGRESS.md`。 |
| 統合 | 本体側が成果のSHA、差分、出典、試験を確認。最新の main に対する別の統合用作業ツリーでリハーサル後に判断。 |

[４地点のブラウザ画面と再現手順](road-baseline/README.md) は本体の記録です。道路側は `docs/roads/` に新しい検証記録を残します。専用ブランチが完成するまで、本体のコミット前にも `node scripts/check-road-scope.mjs --main d2a88ade162cd471f45e1c1939751ce65cf22638` で、分岐以降の本体差分・作業ファイルに道路担当分が入っていないか確認できます。`--main` は本体側の予約範囲を調べるためのオプションです。統合済みの成果や道路専用ブランチの合否判定には使いません。

## 互換性

道路側が提供する `roadGeometry(at, length, walking, height)` は Three.js の BufferGeometry を返します。`at` は0〜1の進行率からワールド座標を返し、`length` はm、`height(x,z)` はワールド座標での地面の高さです。時間・経路順・視点は本体が制御します。各標本は左右2頂点、隣接標本間は6インデックス。`position`、`normal`、`uv`、`roadWidth`、`crossingM`、`offsetM`、`junction`、`streetInfo`、`userData.deck`、`tags`、`under`、`walk`、`fallback` ほか、参照元と型、更新順を維持します。主な参照先は `drive/tour.ts`、`drive/scenery.ts`、`drive/streets.ts`、`drive/neighbourhood.ts`。目線・上空の切り替え、車と徒歩の切り替え、シーク時の作り直し・解放も対象です。

この契約を変える必要がある場合、道路側は `docs/roads/INTEGRATION.md` に変更案を書きます。本体側で適用可否と互換策を決め、別コミットに分けます。データは元の `public/lanes`、`tran`、`car-*.bin` 等を書き換えず、バージョンを区別できる新しい `public/roads/` 下に置きます。追加データを読めなくても元のルート探索と学校地図を保持します。

## 旧版で分岐済みの場合

新規の道路ブランチは上記の車・徒歩版の基点を使います。旧版 `48e1f715744260c0166db18f4f4e5201786fb9dd` からすでに同一の専用作業を始めていた場合に限り、候補の系譜と差分を照合したうえで、以下の `ROAD_BASE` に既存の分岐元を使用してください。本体が予約領域に触れていないことを `--main` で確かめ、最新の本体との統合試験で `driveItoman` を実行します。バスの車窓や乗降再生を復活させません。

## 本体が受け取るとき

1. 受け渡し報告にある完全なSHAとリモート先端を突き合わせます。固定基点からの差分と、並行開発で本体側が行った差分を別々に確認します。候補を実行する前に本体側の検査スクリプトでパスを確認し、依存関係、外部通信、権利表示、バイナリ・データ量、カメラと経路の互換性をレビューします。範囲検査はコードや素材の安全性・出典そのものは検査しません。
2. 専用ブランチがGitHubに届いた後、以下を**本体側のリポジトリ直下**で実行します。候補のSHAが報告と違う場合は対象を取り違えないよう先に確認します。

```sh
ROAD_BASE=d2a88ade162cd471f45e1c1939751ce65cf22638
git fetch origin main feature/drive-roads-v1
CANDIDATE=$(git rev-parse origin/feature/drive-roads-v1)
MAIN=$(git rev-parse origin/main)
node scripts/check-road-scope.mjs --main "$ROAD_BASE" "$MAIN"
node scripts/check-road-scope.mjs "$ROAD_BASE" "$CANDIDATE"
git diff --check "$ROAD_BASE" "$CANDIDATE"
git diff --stat "$ROAD_BASE" "$CANDIDATE"
git diff --stat "$ROAD_BASE" "$MAIN"
```

3. 合格後、本体の作業ディレクトリを残し、未使用の場所で試します。以下は一時的な統合で、main の移動も本番への反映も行いません。

```sh
git worktree add --detach ../atlas-road-review "$MAIN"
cd ../atlas-road-review
git merge --no-ff --no-commit "$CANDIDATE"
```

4. 競合時は該当ファイルと必要な判断を整理します。競合がなくても、候補の資料に従い新しい道路テストを実行し、`npm ci`、`npm run check`、`npm test`、`node --test scripts/road-scope.test.mjs`、`npm run build`、通常のブラウザ試験、`DRIVE=1` の動作試験を行います。別ポートを使い、同じ経路・方向・時刻・端末で最新 main 単独と統合候補の画像・映像・性能を比較します。とくに地域境界、データ欠測、車から徒歩、バスを選んだときは乗降情報だけが表示されること、地図からの起動・終了、経路再計算を確認します。道路の専用素材が通常の学校画面で取得されないことも再確認します。
   道路の幅や属性の扱いを変更した場合、本体側で `python scripts/drive-footprints.py --check`（環境は [データの説明](data.md) 参照）も実行します。学校周辺の補足建物の採否に影響する場合は差分と現地資料を照合し、必要な再生成だけを本体側の独立コミットで実施します。道路側は `public/frontage` を直接更新しません。
5. 最終確認時に main と候補の先端が試験済みの組み合わせと一致するか再確認してください。本体側が統合を決めた場合だけ、確認済みの履歴を保持する独立のマージコミットにまとめ、公開前の main と候補のSHA、ビルド結果を記録します。公開後も配信内容とブラウザでの再生を照合します。問題時には他の本体変更を残し、対象マージの第1親が直前の本体であることを確認したうえで `git revert -m 1 <対象マージSHA>` の差分を検証して戻します。強制pushや過去の本体丸ごとの復元は行いません。


## 共有側で確認している描画の境界

- 地表素材の GLSL は `vec3 soilSample(highp sampler2DArray atlas,vec2 coords,vec2 tile)` を共有する。本体の地面でも同じ関数を必ず通す。型検査と静的ビルドだけでは統合時のシェーダー不一致を検出できない。統合ツリーで地表、設備と坑内の実描画を確認する。
- 内壁を持つ候補では `cover.getX(2 * k)` の正規化した値で降雨、前照灯、空気、音を変える。0.95を超えた断面だけ、従来の背面を外へ46 cm退ける。幅員、当たり判定用の車線や道路側の内壁は触らない。`cover` がない旧版では `under` と歩行位置を使い、側壁に視点が入るのを防ぐ。
- [同一経路の再生検査](street-scene.md#トンネルでの視界と音)で左右と上空を確認。道路候補側で `BACKING=1` に `RECESS=1` を加えた場合と外した場合の両方で `node scripts/roads/tunnel-space.mjs` を実行する。さらに `THROUGH=1` も比較する。これらは視点と壁の数値検査。実画面の隙間・透過と光は別に確認する。

### 地面が部分的に消える現象の再現と検査

2026-12-29 に本体 `a38cf83e801af14649acdc23ba9d9505de45caa9` と候補 `d81cf87468397772f435e6221dba047703d1b9e9` を別の作業ツリーで検証した。これは統合前の試験記録で、候補の採用を意味しない。

- 久米島空港の駐車場側にある通路を徒歩で再生し、上空へ。候補では停止後、駐車場と横断部の一部が空色に抜けた。地面だけを単色にし、両面描画・深度無効も比較して、地形の61,009頂点は残るのに描画対象から面が抜けることを確認した。画面左上を原点とする393×852で (180,315)、(251,268)、(287,378)、(297,487) の4本の視線が地面と交わらず、対照の (125,316)、(176,487) は交わった。
- 本体の `drive/terrain-view.ts` では、地形の供給元が持つ元のインデックスと、描画用に詰めたインデックスは別物。供給元の順序変更を検知すると変更された範囲の境界を測り直し、同じ視野でも詰め直す。高さの変更や差分が追えない場合は全範囲を再計算する。元の配列や更新範囲は書き換えない。修正後は6点とも地面と交わり、検査コードを付けない通常ビルドでも下記3視点で連続した地面を確認した。
- 海中道路 `26.33169,127.911000` → `26.337220,127.941450` の徒歩4291、830×470、PAN=9。候補の標高を道路だけに適用すると駐車場側と段差が生じる。候補が提供する共有標高の試験用ビルドで段差が解消し、追加データを遮断しても従来表示で再生できた。候補の受け取り時は建物・地面・道路を同時に確認し、追加データなしでも動作することを再検査する。試験用の一時的なソース置換を本体に持ち込まない。

```sh
node --test tests/elevations.test.mjs
BASE=http://127.0.0.1:4184/ ENGINE=webkit WIDTH=393 HEIGHT=852 WEATHER=sun \
  TRIPS='{"a":["26.364469, 126.717957","26.364977, 126.718034"]}' \
  HUD=1 AERIAL=1 PAN=-9 LOTS=required PROBE=1 SHOTS=/tmp/airport \
  node scripts/scene-gallery.mjs aw:2490,5350,7063
```

### 標高ファイルの欠落時も同じ地面を使う統合試験

本体 `b2fd0e5fff16d2a6bf49139ca1851b8c58d98e3c` と道路候補 `7d6f3c76ca5e5e281999be4313f6e2528e7b83f6` を別の作業ツリーで検証した時点の記録です。道路側の共有関数を使った状態で、海中道路付近の `f1` のみ取得に失敗すると、`b2` による道路の高さと地面の高さに差が残りました。両方を遮断した場合は元の地面と一致しました。

試験用の `scripts/rehearse-terrain.mjs` は候補の標高カタログ、復号関数、ハッシュ照合、サンプラーを使います。乗車前の一度だけ、該当する `f1` を取得できなかった場合に、ビルド時に照合した同一の圧縮データから復元します。高さは走行中に差し替えません。試験した圧縮量は19,896バイトです。合計32,768バイトを超える候補ではビルドを中止し、島ごとの分割などを再検討します。この処理は別出力の試験用で、本体の通常ビルドに予備データや候補への依存を追加しません。

前述の専用作業ツリーで統合してから実行します。新しい候補では、カタログ、対象経路、取得順、時間制限を照合してから利用します。

```sh
out=$(mktemp -d)
node scripts/rehearse-terrain.mjs "$out/site"
python3 -m http.server 4195 --bind 127.0.0.1 --directory "$out/site"
```

別端末でのWebKit検査例です。

```sh
export BASE=http://127.0.0.1:4195/ ENGINE=webkit WEATHER=sun PROBE=1
shots=$(mktemp -d)
for mode in on b2 f1 f1,b2; do
  WIDTH=830 HEIGHT=470 PAN=9 TERRAIN_TRIAL="$mode" TERRAIN_PROFILE=1 \
    SHOTS="$shots/$mode" TRIPS='{"a":["26.33169, 127.911000","26.337220, 127.941450"]}' \
    node scripts/scene-gallery.mjs aw:4291 || exit 1
done
WIDTH=640 HEIGHT=370 TERRAIN_TRIAL=outside SHOTS="$shots/outside" \
  node scripts/scene-gallery.mjs 3c:1850
```

`on` は通常取得、`f1` と `b2` は指定したファイルを遮断します。共有標高に含まれる道路の情報で足りれば `b2` への通信は0件です。`outside` は宮古島で標高の予備を使わないことを確認します。海中道路ではいずれも共有標高が有効になり、標高の通信を遮断した場合だけ予備が使われることと、道路・駐車場・地面の間に段差が復活しないことを確認します。
