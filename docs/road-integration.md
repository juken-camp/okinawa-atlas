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
