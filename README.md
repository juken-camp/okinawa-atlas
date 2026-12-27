# 沖縄の高校３Ｄマップ

[公開サイト](https://okinawa-map.jp/) で、沖縄県立59校と私立12校の学科や通学のしやすさを比べられます。中学生と保護者が一緒に候補を探し、先生との進路面談まで持ち込めるように設計しています。

## 使い方

1. **学校を探す**　学校名・読み・地名・学科で検索。地図と一覧は同じ絞り込みを使用します。県立の普通科は保護者の住所をもとに学区と特例を調べます。区域の一部や学区外出願、個別の出願資格は要項と中学校で確認してください。
2. **学科を確認する**　[首里高校の例](https://okinawa-map.jp/school/shuri/) のように、個別のURLで学科、募集情報、特色選抜のポイント、学校の資料、周辺地図を開けます。2027年度の募集情報と2026年度の参考値は区別しています。合格を予測する機能はありません。
3. **通学を確かめる**　町名・駅・施設・現在地・地図のピンから出発地を指定。学校の位置は代表点なので、利用する門に合わせて到着点を変えられます。地図上の道の色と標高断面で坂を確認し、帰りの向きも試せます。通り名・歩道・照明の記録を徒歩区間から地図上でたどれます。階段の回避は登録された情報の範囲です。バスの候補やゆいレールの所要時間には待ち時間などが含まれません。
4. **家族・先生と比べる**　最大4学科を選び、比較表を印刷、またはURL・QRコードで共有。[比較例](https://okinawa-map.jp/#compare/shuri-f,nahakok-f,nahasho-sho,okisho-private) に含めるのは学科IDだけです。メモや出発地を相手に渡さずに候補の組み合わせを再現できます。「通学を比較」で出発地を指定すると、徒歩・ゆいレールと通学定期・直通バスの前後の徒歩を調べられます。時間を押すと経路を確認でき、比較表に戻れます。直通バスは本島と久米島に収録した路線の一部で、乗車時間は含みません。印刷物には駅・停留所名や個人の設定時刻を載せません。
5. **日程を確認する**　県立入試の日程・提出先・注意点を確認し、必要な日をカレンダーに取り込めます。私立の日程と中学校の校内締切は別に確認してください。

WebGL 2 を利用できないときは一覧が使えます。JavaScriptを無効にした場合も、学校一覧と71校分の個別情報を静的HTMLで読めます。地図の航空表示は同じ画面で操作できます。実測データの範囲・欠測・表現上の補完は[データと更新方法](docs/data.md)をご覧ください。

## 開発・検証

Node.js 24 と npm を使用します。通常ビルドに外部APIのキーや地理データの再取得は不要です。

```sh
npm ci
npm run check
npm test
npm run build
npm run preview
```

- 開発中は `npm run dev` を使用します。`npm run build` は `dist/` に全ページを作成し、サイトマップ、canonical、OGP、構造化データ、主要な参照ファイル、課程ごとの掲載内容を検査します。
- プレビュー起動中に別端末で `CHROME=/usr/bin/chromium npm run browser` を実行すると端末幅別に実画面を検証して `shots/` に記録します。例　`WIDTHS="320 393 1366" ONLY=geo,aerial,commute npm run browser`。WebKit のブラウザを準備済みなら `ENGINE=webkit`、横画面は `WIDTHS="667 852" HEIGHT=375`、画像の軽量化には `IMAGE_FORMAT=jpeg` を指定できます。外部タイルとアクセス解析はブラウザ検査時に遮断します。公開先を検査する場合は `BASE=https://okinawa-map.jp/` を指定します。
- 本番は GitHub の main と連携した静的配信です。別の環境に公開する場合は `SITE_URL=https://example.org/atlas/ npm run build` を実行し、サブディレクトリの `index.html` を配信できるようにしてください。GitHub Pages 用手動ワークフローもあります。
- 位置・経路の計算は端末内で実行します。現在地は明示操作時のみ取得し、自宅・保存校・比較・メモはこのブラウザの保存機能を使います。共有端末では使い終わったら「出典・使い方」から削除してください。航空写真を選んだとき、未収録範囲では国土地理院に表示区域のタイルを要求することがあります。本番のアクセス解析は生成HTMLの設定を参照してください。

## 校地と航空写真

- 「校地と周辺道路」などのボタンで学校の周囲を拡大できます。緑はOpenStreetMapの登録形状、A〜Cは登録された門または入口の位置です。校地・共用校地・旧校地・代表点を含む建物を区別し、出典へのリンクを付けています。写真や地図の時点は異なります。学校が指定する通用門や通行可否は各校へご確認ください。
- `school-sites.json` は © OpenStreetMap contributors（[ODbL](https://www.openstreetmap.org/copyright)）を加工。2026年12月17日のGeofabrik九州抽出から `python scripts/school-sites.py kyushu.osm.pbf` で再現します。更新時は way ID、学校ノード、利用制限および地理院写真を再照合します。
- `python scripts/aerial.py` は国土地理院の[全国最新写真（シームレス）](https://maps.gsi.go.jp/development/ichiran.html)を学校の周囲中心に取得。学校代表点と登録入口の周囲はズーム18の原画像を用意し、ユーザーが航空写真を選んだ場合のみ読み込みます。

## 学校まで歩ける範囲を見る

学校ページの「徒歩圏を見る」から、5・10・15・20分までに到着できる道路を3D地図と航空写真で確認できます。色の付いた道を押すと、そこから学校へ向かう時間・距離と詳しいルートを開けます。歩く速さや階段回避は通学比較と共通です。紺色の点が学校側で計算できる道路の端です。学校の代表点と離れている場合は、自分で利用する門に近い道路を指定できます。

## 駅・バス停から歩く

- 駅と学校を結ぶ道路と、バス停から学校へ向かう道路を分けて調べます。同名の乗り場は道路距離が短い側を例示します。運行日、利用できる乗り場、校内や道路までの移動時間は別に確認してください。
- 国土交通省「[国土数値情報 バス停留所（2022年度）](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P11-2022.html)」沖縄県データ（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)）を変換・抽出し、駅とOpenStreetMap停留所を補足。2010年版は対象外です。`python scripts/ksj-stops.py P11-22_47_GML.zip`、`node scripts/school-access.mjs`、`node scripts/school-access.mjs --check` の順に再現できます。
- 2022年度資料の候補には年を付け、路線名・事業者は当時の情報として参照できます。現在の乗車・降車候補を探す直通バスの計算にはこの資料を使いません。学校側の地点や階段の条件を変えた場合は、ブラウザのワーカーで再計算します。

## 更新と復元

[開発記録](PROGRESS.md)・[データの出典、利用条件、更新手順](docs/data.md)を併せて確認してください。写真・地図・プログラムのライセンスは個別に異なります。

娯楽用ドライブ・散策は別の履歴に保存しました。[以前の公開版](https://github.com/juken-camp/okinawa-atlas/tree/drive-release-20261226) と [街路の試作](https://github.com/juken-camp/okinawa-atlas/tree/archive/drive-lab-20261227) を独立して復元できます。次の操作で現行版を上書きせずに以前の公開版を検証できます。

```sh
git fetch origin --tags
git worktree add --detach ../atlas-drive drive-release-20261226
cd ../atlas-drive
npm ci && npm run check && npm test && npm run build
npm run preview
```

Designed by [JUKEN CAMP](https://www.juken-camp.online/)
