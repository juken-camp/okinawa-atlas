# 沿道の小さな樹冠

一つの区画に住宅の屋根、道路、庭木が入ると、約8.6 m間隔の樹冠高だけでは幹を置く位置が数メートルずれる。そこで衛星画像から推定された高さの山と、国土地理院の写真に写る緑のまとまりを約1.08 m間隔で照合した。樹頂の候補には樹木の傾き、写真の時期、位置ずれによる誤差が残る。個々の木の実在、幹の位置、樹種や所有者は確認できない。

## 根拠と加工

- [Meta and World Resources Institute (WRI), 2024. High Resolution Canopy Height Maps (CHM)](https://registry.opendata.aws/dataforgood-fb-forests/). Source imagery for CHM © 2016 Maxar. Accessed 1 January 2027. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). 樹冠高の推定値を抽出して段階化した。公園と同じ[原版と品質判定](street-scene.md#公園と樹冠)を使い、雲のマスクが0で、周囲の樹冠高の95百分位が100～3,600 cmの範囲を対象とした。
- 国土地理院「[全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto)」を加工して、色、周辺の緑、明るさの差を確認した。ズーム17の保存済み783枚に、本島の市街地、沿岸集落、離島などの未収録地点から64枚を加えた。追加分は公園、駐車場、屋根の調査で既に写真の版が確認された範囲で、道路や建物に近い候補が多い地域と地理的な広がりを考慮した。写真と樹冠高の観測時期は一致しない。県内全域で使える手法だが、裏付けのある写真は限られる。
- 個々の樹頂の推定は、固定した写真の範囲でやり直した。[公園・校庭](vegetation.md#公園と学校の小さな樹冠)の樹頂データからの転用はない。高さの分布から7×7画素内の局所的な山を求め、5×5画素で上から3番目の高さを段階化する。符号化した高さが4～12 mで、周囲を含む25画素中12画素以上が代表高のおよそ半分以上であることを求める。
- 写真の中央と隣接8画素のうち4画素以上で緑が認められ、中央5×5画素の緑などに濃淡があることを確認する。判定値1～3を採用し、公園の一部で使う淡い緑の判定値4と写真の欠測地点を除外する。写真間の境界も索引にある写真だけを参照する。緑色の人工物の誤検出や、強い影に隠れた樹冠の見落としは起こりうる。

## 配信と検証を分ける

樹冠高の候補33,648点から写真で何らかの裏付けがある20,187点を得た。上の追加条件を通った11,018点の位置、高さ、密度、写真の判定と周囲の支持数を `public/garden-canopy/` に保存した。PC02形式の56区画、gzip合計51,707バイト、最大8,458バイト。写真の原版や建物・道路の輪郭を新しい樹冠ファイルには含めない。画面上の本数は敷地、道路、既存の並木や建物、画角、描画上限によって変わる。

`scripts/garden-survey.py` は採用の余地を調べる別集計。プロジェクトで使用している [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の地物、PLATEAUを含む建物、国土地理院由来の構造物、ESA WorldCover の地表区分等と照合する。この集計で配信ファイル中の位置を書き換えることはない。公開データの出典と適用範囲は[街路の資料](street-scene.md)を参照。

2027年1月1日の参考集計では水面・農地、学校・公園・競技面、建物・屋根や駐車場の周辺を除外した。推定した道路端から2.45～22 m、建物から32 m以内に残った候補は本島周辺1,416、久米島93、宮古445、八重山293、計2,247点。うち1,233点は推定道路端から12 m以内、790点はWorldCoverの市街地に当たる。地物の縮尺や抽出時期による差があり、走行時の見え方や現地の本数を示す値ではない。

## 再作成と検査

Node 24、Python 3、GDAL、NumPy、SciPy、Pillow を使う。参考集計にはShapely 2.1以降も必要。リポジトリ直下で、空の作業用フォルダを指定する。通常は保存済みの原版を使って外部通信なしで照合する。

```sh
D=work/garden
python3 scripts/garden-canopy.py --work "$D" --sources work/park/cache --reuse work/park/gsi --reuse work/lot-cache --reuse work/roof-cache
diff -qr "$D/garden-canopy" public/garden-canopy
cmp "$D/garden-crowns.json" drive/garden-crowns.json
node --test tests/garden-source.test.mjs
node scripts/firm-input.mjs "$D"
python3 scripts/garden-survey.py --work "$D" --pages "$D/garden-canopy"
```

- `--sources` は `public/canopy/sources.json` のSHA-256に一致するTIFFをまとめた場所。原版は高さ11枚と品質確認2枚、計約605 MiB。今回の写真と重なるのは高さ10枚。未入手の場合だけ `--fetch-heights` を指定できる。
- `--reuse` は `17/x/y.jpg` の上位フォルダ。複数指定可。追加写真は `scripts/garden-photos.json` のキーと、`scripts/park-photos.json`、`scripts/parking-photos.json`、`scripts/roof-finish-audit.json` の既存SHA-256で版を確認する。手元の写真が不足する場合は[利用条件](https://maps.gsi.go.jp/development/ichiran.html)を確認し、必要なときだけ `--fetch-photos` を追加する。既存の写真取得処理で1件ずつ間を空け、追加対象は64枚以内。写真が更新されている場合は作成を止める。別の版の写真を使って同じ結果とみなすことはできない。
- `$D/photos.json` は全847枚のSHA-256索引。`$D/raw` は高さ、`$D/matched` は写真を照合した中間結果。`$D/garden-canopy/sources.json` には区画ごとの件数、圧縮サイズ、展開後のSHA-256を記録する。`$D/garden-survey.json` は地物照合による集計のみ。圧縮ライブラリの版によってgzipのバイト列が異なる場合は、展開した内容と索引も照合する。
