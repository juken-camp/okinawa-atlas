# 屋根の下が開いた建物

「無壁舎」として収録された輪郭を３Ｄ下見で使います。外壁や窓を立てず、屋根、独立柱、柱脚と梁に分けて描きます。店や玄関、窓への映り込み、壁からの反響など、室内があることを前提とした補完からは除外します。屋根と柱で光を遮り、周囲を歩く操作では柱の位置に当たり判定を設けます。敷地への立ち入り可否はわかりません。経路探索に通行可能な場所を追加する処理はありません。

## 出典と精度

- 国土交通省 [Project PLATEAU](https://www.mlit.go.jp/plateau/open-data/)「3D都市モデル（那覇市）2020年度」の建築物 LOD1。公表済みの街区と同じ順の211ファイルを再展開し、先頭63,475面の輪郭と高さ、4街区のハッシュを照合しました。属性で普通無壁舎34面、堅ろう無壁舎68面。102面は92個の建物IDに属し、すべて高さの取得方法が「点群から取得_中央値」。点群そのものを配信する処理は含みません。鉄筋コンクリート造13面、鉄骨造8面、残り81面は材質不明です。[利用条件](https://www.mlit.go.jp/plateau/site-policy/)。
- [国土地理院ベクトルタイル提供実験](https://maps.gsi.go.jp/development/vt_expt.html) の建物外形と区分を加工。experimental_bvmap ズーム15の1,303タイルから普通無壁舎（3111）7,761面、堅ろう無壁舎（3112）3面を採用。64街区の一部で、全県のすべての屋根を網羅するものではありません。実験ベクトルタイルは基本測量成果には位置付けられていません。[地物分類](https://maps.gsi.go.jp/help/pdf/vector/dataspec.pdf#page=6)・[提供条件](https://github.com/gsi-cyberjapan/gsimaps-vector-experiment)・[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)。
- [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の既存の車庫・カーポート区分のうち、別形式の屋根を除く開放型も同じ形状処理を使います。選別では既存の駐車場や道路との重複も照合します。派生データベース [street-shelters.bin](../public/street-shelters.bin) と [区画索引](../drive/shelter-survey.json) は [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) で提供します。
- 屋根の厚み、柱の本数・位置、色、劣化、梁、重量感は表示上の推定。地理院の高さは短辺と区分から推定しました。実際の通行、車の高さ制限、敷地の境界、雨をしのげるかどうかの判断には使えません。

## 選び方

PLATEAUは区画、行の番号、元の全頂点と高さを照合してから付与します。同じ建物IDの中で高さが等しく接する部材は屋根の基準面をそろえます。離れた建物は別の基準面を保ちます。

地理院の線と面に同じ区分があるため、輪郭線66,331本は使わず、面61,007件のうち単一・穴なし・境界で切れていない53,568件を抽出しました。短辺2.3m以上・最長辺38m以下・面積9〜700㎡で直角に近い四辺形だけを対象にしました。元の頂点は直角に寄せていません。判定はこの順で重複を控除します。

| 段階 | 除外した面 | 残った面 |
| --- | ---: | ---: |
| 四辺形と寸法の条件を通過 |  | 28,970 |
| 別の屋根との間が0.32m以内 | 1,355 | 27,615 |
| 既存の建物に近接 | 12,423 | 15,192 |
| 駐車場 | 115 | 15,077 |
| 既存の詳細物 | 91 | 14,986 |
| 校地 | 188 | 14,798 |
| 学校の代表点 | 3 | 14,795 |
| 車道と歩道の余裕に干渉 | 2,556 | 12,239 |
| 収録した沿道から離れている | 4,475 | 7,764 |

## 再現と確認

既存の [建物照合の環境](firm-buildings.md) を使います。作業フォルダには元となる211件のB3DMファイルと、既存の区画リスト（`scripts/settlements-audit.json` の inputs と `scripts/firm-extra-tiles.json`）に対応する地理院タイルを用意します。`raw/X-Y.pbf` は [15/X/Y.pbf](https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/15/28009/13906.pbf) の手元の保存分です。更新される配信のため [監査記録](../scripts/shelter-audit.json) に入力ハッシュも保持しています。

```sh
# リポジトリのルートで実行。CACHE と B3DM は絶対パスを指定。
node scripts/firm-input.mjs "$CACHE"
python scripts/plateau.py "$B3DM" --shelter-survey "$CACHE/plateau-open.json"
node scripts/open-roof-tiles.mjs "$CACHE"
python scripts/open-roofs.py "$CACHE" --trial "$CACHE/candidate"
python scripts/open-roofs.py "$CACHE" --check
node --test tests/open-roofs.test.mjs
```

`--shelter-survey` では既存の街区を上書きしません。`--trial` は別フォルダだけに出力、`--check` は配信データと比較、`--write` は監査結果を確認後に配信候補を更新します。入力に変更があれば差分を点検します。

配信ファイルはgzip圧縮。展開後は先頭4バイトが OSR1、次の4バイトがリトルエンディアンの件数、その後は1件につき符号なし16ビットの座標8個。区画の1辺は32,768目盛り、最初のXの最上位ビットを3112の印に使います。索引にある区画への訪問でのみ読み込み、応答を共有します。版、長さ、区画内のデータが一致したら、その場所にだけ追加します。遅延・通信失敗時も基本の建物を先に表示します。PLATEAUの分類はこの遅延ファイルに依存しません。
