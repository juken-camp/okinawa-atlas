# 沖縄の高校３Ｄマップ

Designed by JUKEN CAMP

沖縄の県立高校59校・164学科／課程と私立高校11校を、立体地形と学校を示すミニチュア校舎や立体グラフで比較する静的Webサイトです。Three.js と TypeScript で描画し、Vite で配信用のファイルを作ります。地形と学校データは同一サイトから配信します。APIキー・DBは不要です。

## 開発・検証

Node.js 24 と npm を使用します。

```sh
npm ci
npm run dev
```

```sh
npm run check
npm test
npm run build
npm run preview
```

別の端末で CHROME にChromium実行ファイルのパスを指定して npm run browser を実行します。既定は /usr/bin/chromium と http://localhost:4173 です。スクリーンショットは shots に保存します。PlaywrightでPCとタッチ画面の4地域と那覇周辺の投影位置、連続した傾きの調整、校舎・グラフの切替、検索と詳細を確認します。テストはモーション軽減を有効にしています。

写真は `node photo-browser.mjs` で検証します。初回表示での一括読み込みがないこと、64枚のデコード、私立の写真拡大と出典、320px・393px幅での全70校の校名と画像の対応、ボタンとの重なりを確認します。

## 公開

静的成果物は dist です。本番URLは https://okinawa-map.jp/ です。Vercelで main ブランチを配信し、このURLを既定の canonical・OGP・サイトマップに使用します。Google Analytics（G-FQL9J1QTR8）は本番ホストのみで動作します。GitHub Pages を使う場合のURLは https://juken-camp.github.io/okinawa-atlas/ です。GitHubでの保存と一般公開は別の操作です。公開承認後に公開リポジトリで Settings → Pages → Source を GitHub Actions に設定し、Actions → Publish atlas → Run workflow を実行します。自動公開は無効です。カスタムドメインなどで配信する場合は末尾に / を付けた絶対URLを SITE_URL に設定して再ビルドしてください。サブディレクトリ配下ではドメイン直下の robots.txt が優先されるため、Search ConsoleにはサイトマップのURLを直接登録してください。

## データと更新

- [沖縄県の私立学校一覧](https://www.pref.okinawa.lg.jp/kyoiku/gakko/1009425/1018925.html)（2024年9月19日更新）の高校を掲載。全日制6校・通信制6校でエナジックスポーツ高等学院は両課程に掲載。私立10校の座標は国土数値情報の本校代表点、同学院は[学校所在地](https://www.oshiro.ed.jp/enagicsports-hs/access/)の名護市瀬嵩296を使用。各校の private に課程、電話、参照URLと注意点を保持し、県立の指標集計から除外。通信制の学習センターは対象外。連絡先・募集条件・年度別リンクは更新時に再確認してください。
- 学校追加時は motifs.ts も更新し、node thumbnails.mjs で画像を再生成。地図の絞り込みと入学案内はプレビュー起動中に node admissions.mjs で検証。

- juken-camp/okinawa-koukou の b70b865 の index.html の SCHOOLS と R9_PREF をIDで結合しています。okinawa-nyushi の 4e4a1e6 で2026年度の4数値を照合しました。合否追跡の個票は含めていません。okinawa-zukan の 6755482 は真和志の2課程が旧名称、okinawa-goukaku の dfeed1f は159件でした。okinawa-shikumi の 8b9f76a は制度解説の導線としています。
- schools.json の courses[].v は順に2026年度の偏差値、内申点、一般選抜志願倍率、2027年度の募集定員、特色選抜割合上限です。special は2026年度の特色選抜志願倍率です。17課程の欠測は null とし、校内最大値から除外します。定員は校内合計です。年度で学科名称や編成が変わるため、2026年度の数値は参考情報です。
- [沖縄県の令和9年度資料](https://www.pref.okinawa.jp/_res/projects/default_project/_page_/001/041/122/09hijyu4.pdf)から学校別に定員と割合の組み合わせを照合しました。更新時は学校・学科ID、年度、募集上限、欠測、定員合計、凡例範囲、テストを一緒に見直してください。
- [国土数値情報 学校データ 令和5年度 沖縄県](https://nlftp.mlit.go.jp/ksj/gml/data/P29/P29-23/P29-23_47_GML.zip) を加工。校名末尾で一意照合し59地点が陸上にあることを確認。代表点は校門や現時点の移転を現地確認したものではありません。
- [国土地理院 標高タイル](https://maps.gsi.go.jp/development/ichiran.html) dem_png ズーム11を加工。tiles.json は左上タイル座標と原画像の幅・高さです。0〜3は本島、久米島、宮古島、石垣島周辺です。PNGは平滑化した標高の平方根を11倍し、3画素ごとに格納した高さデータです。メルカトル投影で、3Dの高さ係数は0.019です。航法には利用できません。
- WebPは標高・海岸からの距離に基づく彩色と、[OpenFreeMap](https://openfreemap.org/) の [© OpenMapTiles](https://openmaptiles.org/) 形式のベクトルタイル（ズーム12、© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)、ODbL）から作成した道路・市街地・水域の画像です。地名は代表位置に配置し、校名との重なりに応じて表示を間引きます。拡大時の表示精度には限界があり、車道の幅や海岸線は概略です。
- 地図はWebGL 2対応が必要です。非対応時は一覧・検索が利用でき、JavaScriptが無効な場合は静的HTMLの詳細一覧を表示します。

## 詳細地図

本島は北部・中部・那覇・南部へ移動できます。広域地図では地域ごとに校名の表示順を日替わりにし、重なりを避けて表示します。掲載順は学校の評価やおすすめ順を示すものではありません。近づくと現在の画面に必要な地図データを読み込み、道路や街区を縮尺に応じて再描画します。上下のドラッグで真上まで傾けられます。真上は正射投影、そのほかは透視投影です。コンパスで北を上に戻せます。斜めの視点では主要な建物の外周を立ち上げ、屋根と外壁を描きます。建物の高さはデータに含まれる推定値を含み、見やすさのため強調しています。再現対象は主な建物です。全棟の形状や現況を保証するものではありません。学校の詳細には種類が異なる周辺の目印を最大3件表示し、選ぶと徒歩経路を調べられます。

- 詳細地図は [OpenFreeMap](https://openfreemap.org/) の [© OpenMapTiles](https://openmaptiles.org/) 形式のデータを編集したものです。© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。地図の派生データベース（public/map、map-index.json、landmarks.json）は [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) のもとで提供します。元の道路・市街地・施設名などを取捨選択し、一部の名称を短縮しています。
- map-index.json はズーム12のタイル座標 x-y の一覧です。public/map の各 .bin は gzip 圧縮したUTF-8のJSONです。data は地物別の座標列です。左上を原点とし、1辺4096単位（local、lane、mono は16384単位）の x,y の繰り返しです。build は那覇周辺の4タイルに限り下記の統合データを使用し、それ以外はズーム14から抽出した主要な建物の輪郭で、先頭に高さの参考値、その後に16384単位の座標列を格納しています。landmarks.json の各行は名称、経度、緯度、種類、表示する縮尺の閾値です。
- 詳細描画に DecompressionStream が必要です。利用できない場合も広域地図と目印を表示します。徒歩経路にも同じ解凍機能が必要です。

## 島から探す

トップでは島のカードから地域へ、高校一覧と検索から学校詳細へ進めます。地図への直リンクは `#map` です。地形や地図の描画は地図を開いた時に開始します。「気になる高校」は閲覧ブラウザの localStorage に校名だけを保存します。学校の詳細から再度押すと解除できます。

トップと島の風景はこのサイト用の生成イラストです。実際の学校や通学路を示す資料ではありません。見出しのフォントは Shippori Mincho ExtraBold のサブセットです。ライセンスは public/ShipporiMincho-LICENSE.txt を参照してください。見出しを変更する際は収録文字を更新してください。

## 校舎とグラフ

3Dの「校舎」は学科や地域をもとにした12種類のモチーフを70校分に作り分けた模型です。実際の校舎の外観・向き・敷地面積を表すものではありません。各校の代表点に配置し、台座に選択指標の色を設定します。画面上で近接する学校や操作パネル付近では丸印に切り替えます。「グラフ」で同じ指標を高さでも比較できます。グラフの高さが読めるよう、グラフ時のみ傾きの範囲を制限します。

学校を選ぶと詳細カードと周辺地図を表示します。スマホでカードの上端にある校名部分を下へスワイプするか、閉じるボタンを押すと地図に戻ります。

模型の割当は motifs.ts、形状は campus.ts で管理します。一覧と詳細で使用する public/campuses.webp は node thumbnails.mjs で再生成できます。模型の変更や学校の並べ替え後に実行してください。縮小表示用の画像の色は装飾です。

高校一覧で「模型で探す」を押すと校舎のギャラリーが開きます。校名・学科・住所のほか「灯台」「温室」「赤瓦」などのモチーフでも検索できます。学校詳細から一覧に戻ると直前の検索・表示形式・スクロール位置を復元します。

## 3D地図での場所検索

- 施設・地名・道路の検索と現在地の表示には既存の Three.js シーンを使用します。場所の名前を押すと選択した地点に再度移動します。高校・現在地・駅・バス停から目的地付近への徒歩経路を同じ地図で表示します。
- public/places.bin は OpenFreeMap の OpenMapTiles 形式のズーム14から抽出した施設名・地名・道路名等の派生データベースです。© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。gzip 圧縮の JSON で各行は名前、経度、緯度、分類です。検索時に landmarks.json と towns.ts の表示名称も加え、近接する同名スポットをまとめます。全住所・全店舗の検索や営業状況の保証はありません。
- 現在地は明示操作時のみ取得し、自宅に登録した位置だけを localStorage に保存します。「自宅設定」から削除できます。自宅の登録・再読込・学校への徒歩経路・削除は npm run preview 起動中に node home-browser.mjs で検証できます。HTTPS とブラウザの許可が必要です。npm run preview の起動中に node walking.mjs で同じキャンバスでの検索・拡大・徒歩経路・模擬現在地を検証できます。

## 徒歩経路と周辺表示

- [Geofabrik 九州版](https://download.geofabrik.de/asia/japan/kyushu.html) の kyushu-261217.osm.pbf を加工。public/foot-*.bin と public/road-labels.bin は [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の派生データベースで、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) で提供します。再生成は Python の osmium を導入して `python scripts/paths.py kyushu-261217.osm.pbf` を実行します。
- [国土数値情報 行政区域](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html)（国土交通省、2025年）の沖縄県データを簡略化。Shapely を導入し `python scripts/districts.py N03-20250101_47_GML.zip` で再生成できます。境界や海岸の近くでは市町村判定に誤差があります。
- Web Worker 内で該当地域の道路網を読み、各地点から200 m以内の最寄りの道路上で A* 探索します。学校代表点が小さな孤立道路網に近い場合に限り、相手側とつながる100 m以内の道路を再検索します。徒歩禁止等のタグを考慮しますが、通行可否や安全性を保証できません。分速80 mで計算し、両端から道路までの区間・勾配・信号待ちは含めません。学校や施設の代表点は入口と異なります。道路がつながらない場合は推定しません。近隣3.5 km以内の駅・バス停は同名をまとめ最大8件で、時刻表や乗換案内は含みません。

## 学校写真

県立57校の JPEG は [学校別データブック](https://github.com/juken-camp/okinawa-koukou/tree/b70b8653047f773d0e40b199f1eaa66ca1e803bf/images) の掲載用ファイルをそのまま使用しています。元サイトの IMAGE_CREDITS にある学校名とファイル名で照合し、各 Wikimedia Commons ファイルページの撮影者とライセンスを photos.json に記録しました。縮小・トリミング済みの各写真は原典と同じ利用条件で提供します。複数のライセンスから選択できる写真は CC BY-SA を採用しました。学校詳細の「写真・出典」と「出典・使い方」の出典一覧で確認できます。

久米島・宮古総合実業は元サイトで許諾確認が必要とされるため未収録です。私立は沖縄尚学・興南・昭和薬科大学附属・沖縄カトリック・八洲学園大学国際・ヒューマンキャンパス・Nの7校を Wikimedia Commons の縮小画像から直接収録しました。photos.json の direct が true の写真が対象です。仙台育英学園沖縄・エナジックスポーツ高等学院・つくば開成国際・瑞穂MSCは利用条件を確認できる写真がなく、写真未掲載時と取得失敗時は校舎の模型を表示します。

## 通学トリップ

トップの通学トリップで高校を選び、住所や施設、現在地、自宅から経路を作成します。逆方向は「⇅」で再計算します。直接試すには `#commute` を開きます。県庁前駅から首里高校までの例です。再生中にドラッグすると停止して見回せます。正面復帰、等速・倍速・全体を1分、時速変更、シーク、高めの視点、乗降区間への移動に対応します。

- 車道データは `python scripts/paths.py kyushu.osm.pbf --car` で生成します。車道種別、アクセス、一方通行を考慮します。右左折規制、動的規制、渋滞は未反映です。
- `python scripts/bus.py kyushu.osm.pbf` で OSM バスリレーションの連続する道路と順方向の停留所を抽出します。出発地と目的地から各850m以内の直通候補を絞り、前後を歩道網で探索します。候補のない場合や欠測があります。待ち時間や乗換、実際の運行時刻には対応しません。シミュレーション専用です。
- public/car-*.bin と public/bus.json は © OpenStreetMap contributors の Geofabrik 九州データから加工した派生データベースで、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) に従います。
- addresses.json は [Geolonia 住所データ](https://github.com/geolonia/japanese-addresses)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)）の沖縄県分から市町村と町名を結合して代表点を抽出したものです。更新は python scripts/addresses.py を使います。
- 現地映像ではありません。建物の外装、車内、街路樹、街灯、空、路面は演出です。道路への接続部分は再生しません。地図データの欠損や道路と建物の重なりがあり得ます。
- npm run preview の起動中に node tour-browser.mjs でモバイル Chromium の操作を検証します。

### トリップの周辺地図

左上の地図は進行方向を上にして移動します。青い矢印はトリップ上の再生位置で、端末のGPS位置ではありません。扇形は視線、グレーは通過した道、青はこの先の道、オレンジはバス区間です。左上をタップすると再生を止めて北を上にした地図が開きます。現在位置・全経路の切り替え、ドラッグ、ピンチ、＋と−、矢印キーで操作できます。閉じると直前の再生・一時停止状態に戻ります。

通常地図と同じ島の画像と public/map のベクトル地図を共有します。周辺地図専用の外部通信や有料APIはありません。小縮尺と詳細地図がない場所では島の画像を表示します。施設名は表示範囲や文字の重なりで絞り込みます。[スマホでの見え方](https://okinawa-map.jp/review/routes/#map)を参照。

プレビュー起動中に `node scripts/trip-map-browser.mjs 2m 4 busm` で那覇・石垣・首里高校へのバスの地図を検証できます。引数の m はタッチ画面、w は徒歩。環境変数 QUICK=1 で一時停止中の確認に限定できます。

### 街の実況と町名の判定

トリップの再生座標を使って端末内で町名・通り名・進行方向・周囲の目印を照合します。トリップに入ったときだけ静的な圧縮ファイルを読み込みます。外部の逆ジオコーディングや生成AIのAPIは使用しません。地名欄でも周辺地図を開けます。

- [『国勢調査町丁・字等別境界データセット』（CODH作成）](https://geoshape.ex.nii.ac.jp/ka/)「令和2年国勢調査町丁・字等別境界データ」（e-Stat）を加工、doi:10.20676/00000450、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。県内41市町村の共有辺を簡略化し、名称のある陸地の区域を public/guide-towns.bin に収録。渡名喜村のように該当する町名がない場合は市町村名まで表示します。統計上の町丁・字で、境界上や埋立地では現住所と異なり得ます。
- public/guide-roads.bin は [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) の道路名と線形の派生データベース（[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)）。経路に近く向きも一致する道路だけを表示。徒歩で約1.2〜12 m離れた候補は「沿い」を付けます。立体交差や並走路では誤差があります。
- 公園・学校・駅などは施設の代表点を使い、左右は経路に沿った進行方向が基準です。先の町名は同じ区間内で徒歩は最大45 m、車とバスは最大100 m先の経路上を照合します。ほかに目印がないときは最大500 m先（徒歩は300 m先）の町名も距離付きで表示します。実際に視界に入ることや、通行可否は保証しません。
- 再生成には Python 3 と osmium、shapely 2 が必要です。経路と同じ Geofabrik 九州データを用意して `python scripts/street-guide.py /path/to/kyushu.osm.pbf /tmp/codh-okinawa` を実行します。第2引数はCODHのTopoJSONキャッシュです。

## 沖縄トリップと街中の建物

トップの「沖縄トリップ」または `#trip` で高校を経由せず出発地と目的地を決められます。検索・現在地・地図でのピン指定に対応します。地図での指定はタップまたはドラッグで赤いピンを合わせて決定します。経路がないときは「地点変更」で近くの道路や出入口を選び直してください。`#naha` は県庁前駅から牧志駅の例です。npm run preview 起動中に node travel-browser.mjs または DESKTOP=1 node travel-browser.mjs で確認できます。

public/blocks/*.bin は那覇市のPLATEAUと [Geofabrik 九州](https://download.geofabrik.de/asia/japan/kyushu.html) の © OpenStreetMap contributors から作成した派生データベースです。[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) に従います。pyosmium を導入し、python scripts/buildings.py kyushu.osm.pbf でOSM部分を再生成し、下記手順で那覇の建物を統合してください。OSMでは約15㎡以上の閉じた建物の輪郭が対象で、複合ポリゴンや未収録の建物に欠落があります。建物の階数・高さが未登録の場合は面積による推定です。外壁、舗装、植栽、空は表現用の素材で、現地写真とは異なります。

### 分岐・交差点と車窓

`python scripts/streetscape.py kyushu.osm.pbf` で Geofabrik 九州の OpenStreetMap データから public/lanes/*.bin を再生成します。© OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。道路区間は幅の目安と両端、信号・横断地点は種別と位置を地図タイル内の相対座標で格納します。沿道の道路と選択経路が交差する地点で歩道を開きます。道路の幅、立体交差、信号柱の向き・点灯、車両、植栽、店舗風の外観や計器類は簡略化した演出です。現地の店舗や交通状況を示すものではありません。走行中の案内には使えません。

`npm run preview` 起動中に `node drive-browser.mjs` と `DESKTOP=1 node drive-browser.mjs` で那覇の車道を6地点で確認できます。

### 走行中の操作と経路の検証

- 車と徒歩は画面上の「徒歩へ」「車へ」で変更できます。再生位置を起点に目的地までの経路を再検索し、距離と時間をリセットします。起点から40m以内に接続できない場合は元の再生を一時停止します。バスは乗車・下車地点を選べます。
- 速度計はシミュレーションの設定速度を示します。停止時は0、再生倍率は映像の進む速さだけに影響します。「移動」をタップするとパネルの位置が変わります。ドラッグでも動かせます。
- 道路幅は道路種別に基づく目安です。タイルの幅コードが13～19の場合は10を引いた幅のトンネルです。走行視点では簡易の内壁を表示し、上空では内部の線を表示します。再生中の経路の中心から約2.6m以内にかかる建物は視界を確保するため省略します。
- `python scripts/check_bus.py` は全収録バス区間の両端を道路タイルと照合します。座標圧縮の差として各軸1単位まで許容します。実際の運行や時刻表の検証は含みません。
- `npm run preview` 起動中に `node cockpit-browser.mjs` と `DESKTOP=1 node cockpit-browser.mjs` で速度計、移動、上空表示、経路再検索を検証できます。

## 公開データによる地形と街並み

地図で「航空」を押すと同じ地点と経路の上に空中写真を重ねます。那覇の例は `/#naha` です。「地図」で通常の表示に戻ります。徒歩・車・バスの再生画面では「昼」から夕暮れ、夜、雨を選べます。時刻と天候は手動で選ぶ映像表現です。

### 調査結果と構成

既存の学校・経路・地物は、Web メルカトルのズーム11で左上のタイル (1752, 868) を基準にしています。国土地理院のXYZタイルは同じ投影法で重ねられます。PLATEAUの3D Tilesはビルド前にDracoを復号し、地球中心座標をpyprojで経緯度に変換してから同じ座標系に投影します。ブラウザでは既存のThree.jsとWebGLを共有し、別の地球儀や有料配信サービスは起動しません。

| 出典と利用条件 | 地域、精度と加工 | 使用箇所 |
| --- | --- | --- |
| [国土交通省 PLATEAU](https://www.mlit.go.jp/plateau/open-data/)・[利用規約](https://www.mlit.go.jp/plateau/site-policy/) | [公開カタログ](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets)で確認できた沖縄県内の建物は那覇市2020年度。LOD1配信211タイルから63,475件の輪郭を抽出し、高さを属性値または形状から取得。座標は約54cm単位。重なるOSMの輪郭は除外 | 街中では統合後の244,826件を区画単位で読み込み。通常地図の那覇周辺4タイルでは面積と高さに応じて絞り、高さを強調 |
| [那覇市の道路モデル](https://api.plateauview.mlit.go.jp/datacatalog/mvt/47201-tran-lod1-2020/tilejson.json) | PLATEAU 2020年度 tran:Road LOD1。ズーム14の21区画、28,620個の地物ID。10cm単位で格納。実測精度を意味しない | 通常トリップの道路外周。経路と車道にはOSMを使い、車線や路肩は推定 |
| 同じ那覇市のLOD2配信 | 県庁前駅から牧志駅周辺の末端24タイル。4,320件、209,193三角形。21タイルにテクスチャあり。個々の建物の詳細度は異なる。建物単位でDEMに接地し、底部は地面との隙間を隠すために延長 | 拡大した航空表示。写真のない面は単色。街中の再生にはLOD1と共通の外壁素材を使用 |
| [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)・[利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html) | 那覇周辺のDEM5A PNGのズーム15を2×2画素で平均し約9m間隔、標高10cm単位で格納。1,555,954標本。表示時は補間。地形の描画メッシュは縮尺により間引き | 詳細地形、経路、建物の高さの基準。欠測域と他地域には既存の広域標高を使用 |
| 国土地理院 全国最新写真（シームレス） | 全70校の中心を含むズーム14と17、那覇中心部の15・16など計664枚収録。撮影時期・解像度は場所により異なる | 通常ルートは同梱写真を使用。「航空」選択時の未収録区画は国土地理院のサーバーにタイル番号を送信。失敗時は収録した親画像または通常地図に戻す |
| [国土数値情報 学校データ](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P29-v2_0.html)・[利用規約](https://nlftp.mlit.go.jp/ksj/other/agreement.html) | 令和3年度の沖縄県分のうち、収録域内の小中学校等437件を抽出。名称と位置で重複を整理 | 地点検索と経路の候補。高校の入試情報・所在地は既存の学校データを維持 |
| [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | 道路・建物に加え電柱445点、電線1,638区間。未登録箇所あり。柱の高さ、支柱の追加、たるみは表現上の仮定 | public/power.json と統合後の public/blocks、public/map の派生DBはODbL 1.0で提供 |
| Poly Haven [CC0](https://polyhaven.com/license) | [Island Tree 01](https://polyhaven.com/a/island_tree_01)、[Street Lamp 01](https://polyhaven.com/a/street_lamp_01) のglTFをgltfpackで軽量化。[Kloppenheim 06 Pure Sky](https://polyhaven.com/a/kloppenheim_06_puresky) の1K HDR | 近景の植栽・街灯と環境反射。遠景には既存の簡易モデルを使用 |

「航空」表示の写真の同時取得は4件まで、保持は最大49枚です。那覇の詳細建物は2区画ずつ、スマホ幅で最大8区画、PCで14区画を保持し、表示外のGPUリソースを解放します。樹木と街灯は種類ごとに最大12本をインスタンス描画し、日中と夕方の影はスマホ幅で512px、PCで1024pxです。車両、窓の灯り、濡れた路面、信号の点灯はシミュレーションです。異なる年代の資料を重ねているため、建物と道路のずれや欠落があります。現況確認、測量、運転案内には使用できません。

### データの再作成

通常のサイトビルドは同梱データだけで行えます。以下はデータを更新するときだけ実行します。Python 3.12、requests、numpy、Pillow、DracoPy、pyproj、shapely 2.1、osmiumを使用します。配信元が更新されると件数が変わるため、差分と利用条件を確認してください。

```sh
python scripts/fetch_twin.py ../twin-cache
python scripts/twin.py ../twin-cache
python scripts/roofs.py ../twin-cache/detailed
python scripts/buildings.py kyushu.osm.pbf
python scripts/plateau.py ../twin-cache/data
python scripts/plateau.py ../twin-cache/data --audit
node scripts/naha-roads.mjs ../twin-cache/tran
python scripts/overview.py
python scripts/power.py kyushu.osm.pbf
python scripts/roadside.py kyushu.osm.pbf
python scripts/aerial.py
python scripts/street_photos.py
blender -b -t 2 -P scripts/roof_models.py
npm run check
npm test
npm run build
```

`npm run preview` を起動し、別の端末で `node twin-browser.mjs` と `DESKTOP=1 node twin-browser.mjs` を実行します。Chromiumで那覇の写真と立体モデル、時間帯・天候の4種類の切り替え、終了操作を確認し、画像を /tmp に出力します。

## 国際通り 500 m の実証区間

[比較画面](public/review/kokusai/index.html) は `/review/kokusai/` で確認できます。スライダーで歩行者や店先の改修前後、PLATEAUの有無、上階の壁面写真の合成前後、昼と夕暮れを比較できます。

トップの「沖縄トリップ」から「国際通りをドライブ」を選ぶか、`/#kokusai` で起動します。松尾付近から牧志方面へ進みます。「徒歩へ」で同じ地点の歩道に移り、「車へ」で車線に戻ります。切り替え時に再生位置と一時停止状態を維持し、速度と所要時間の表示は選んだ移動手段に合わせて更新します。「風景のみ」で計器と操作パネルを隠せます。通常の経路探索・学校情報・ドライブは従来の広域データを使います。実証用のコード、モデル、航空写真の切り出しは選択時に読み込みます。走行案内や通行可否の確認には使えません。

### 描画方式を選んだ理由

[Three.js](https://threejs.org/) の WebGL 2 と glTF を継続し、実証区間の建物、路面、街路の描画処理を `kokusai.ts` に分けました。従来の建物を押し出す処理と上から重ねる経路リボンはこの区間では非表示です。[3D Tiles Renderer](https://github.com/NASA-AMMOS/3DTilesRendererJS) は広域のタイル選択に向いています。今回の範囲は固定なので、ビルド前に B3DM の Draco メッシュを展開し、街路から近い部分を抽出しています。[Babylon.js](https://www.babylonjs.com/) の併用はカメラと素材処理が重複するため見送りました。[Gaussian Splats 3D](https://github.com/mkkellogg/GaussianSplats3D) も候補にしましたが、この500 mを地上視点で連続的に覆い、配布条件まで確認済みの撮影画像・点群・スプラットは確保できていません。航空写真から見えない部分は推定を含みます。

| 情報源 | 使用内容と限界 |
| --- | --- |
| PLATEAU 那覇市 2020年度 LOD2配信 | 7タイルに含まれる622個の建物ID。写真の有無で分かれた1,238個の面群、32,391三角形。屋根などの水平・傾斜面と、写真を持つ上階の壁面に配信元のUVと写真を使用。壁面を分割した頂点のUVは辺上で補間。航空写真の解像度や焼き付いた影を考慮し、近景は窓などの補完テクスチャを主体に実データの色味を反映。遠景は元の写真の比率を高めます。地点によって形状の精細度が異なります。高さの基準は道路沿いの標高に合わせ、底部は隙間を埋めるため延長。 |
| 国土地理院 | DEM5Aの道路沿いの標高を平滑化して5mごとに標本化。横断勾配は再現していません。ズーム17の空中写真を街路座標に再投影し、道路・建物の下に表示。画像の再標本化間隔は地図上の精度を保証しません。 |
| OpenStreetMap | 道路中心線、支道80区間、駐車場14区画、信号点10件、樹木37点と、建物が欠ける区画の19個の輪郭を使用。ホテルコレクティブの高層部は way 1284397775 の高さ53m、低層部は way 736240917 の4階を14.8mに換算。高さ属性のない建物は1階あたり3.7m、階数不明は2階と仮定。建物の年代は揃っていません。 |
| 推定・演出 | 窓、生成画像による8種類の店舗、商品台、看板・店名、バルコニー、室外機、歩道と車線の幅、信号機の向きや点灯、横断歩道、電線・支柱、植栽の樹種と追加位置、鉄ぶた、歩行者、車種・動き、天候と光。OSMの木は道路の左右と通り方向の位置を参照し、横位置はモデルの歩道に合わせています。 |

路面と歩道には Poly Haven のカラー、法線、アンビエントオクルージョン、粗さを使用。外壁の汚れはコンクリート素材を重ねています。影は移動式のシャドウマップ、反射は HDR 環境マップ、接地影は半透明のテクスチャです。車の塗装・ガラスや窓、雨の日の車道には、PLATEAUの建物と店先を通りの左右から事前描画した環境テクスチャも使用します。左右各640m×40mの平面と視線の反射ベクトルの交点から近似しています。店舗の奥行き、動く車や人物、時刻による個々の照明の変化までは反映しません。ポリゴンを削減した Island Tree 02 と、ヤシの葉を立体的に組んだ補完モデルをインスタンス描画します。車はBlender製の軽自動車・タクシーと [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) を軽量化し塗装とガラスを調整。© 2024 Darmstadt Graphics Group GmbH, Eric Chadwick, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。素材ごとの出典は [credits.txt](public/kokusai/credits.txt) に記載しています。

比較資料は [Japan Guide の国際通り](https://www.japan-guide.com/e/e7114.html)、[那覇市国際通り商店街](https://naha-kokusaidori.okinawa/)、[ホテルコレクティブ](https://www.hotelcollective.jp/) の写真です。写真の再配布、テクスチャへの転用はしていません。撮影位置・時刻を一致させた測量精度の比較ではありません。街路の幅感、植栽、舗装、陰影、建物の有無を目視で確認しています。

歩行者は MakeHuman のCC0素材をBlenderで4体に組み合わせ、各約7,850三角形に軽量化しています。12段階の歩行姿勢を補間し、足ごとの接地影と交互に振る腕を再現します。時刻は再生中の速度に合わせて進みます。人物と車両、店舗と商品は演出です。実在の店舗や交通状況を示すものではありません。

歩道の中心は道路中心から左へ6.88mと仮定しました。散策時に店の前の段差や商品台をすり抜けにくいよう、壁面の当たり判定を広げています。果物と編みかごは Poly Haven のCC0素材を加工して使用。店先の提灯は立体の紙に文字を描き、夜間は内側から照らす表現です。スマホでは前後46mの歩行者を、全端末で前後41mの果物と編みかごをインスタンス描画します。

### 歩行者・店先の素材の再作成

コンパクト化した素材はリポジトリに含まれます。再生成する場合は Blender 4.3、ImageMagick、gltfpack（-kv 対応版）が必要です。作業フォルダを `../market` とした場合は次の手順です。

1. [MakeHuman](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data) の `3dobjs/base.obj` を `../market/base` に、`targets/macrodetails/` の `asian-male-young.target` と `asian-female-young.target` を `../market/` に保存します。[公式システム素材のCC0版](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html)を `../market/pack/` に展開して `blender -b -t 2 --python-exit-code 1 -P scripts/walkers.py -- ../market` を実行します。
2. [素材の出典](public/kokusai/credits.txt)にある Poly Haven の `food_lime_01`、`food_apple_01`、`food_lychee_01`、`wicker_basket_01` の1K glTF一式を `../market/素材名/` ごとに置きます。`python scripts/produce.py ../market` で画像の座標を保ったまま軽量化します。
3. `node scripts/sidewalk.mjs` はテスト用のローカルサーバーにだけ固定カメラを追加し、同じ目の高さから5枚の比較画像を `/tmp/` に保存します。ファイル名の接頭辞は環境変数 `TAG` で変更できます。

### 再作成と検証

上記の那覇市の詳細形状・航空写真・標高データを用意した後で以下を実行します。OSMのway IDや範囲が更新された場合は抽出条件と件数を再確認してください。

```sh
python scripts/kokusai_osm.py kyushu.osm.pbf ../twin-cache/osm.json
python scripts/kokusai.py ../twin-cache/osm.json ../twin-cache/detailed
# 建物や店舗を更新した場合は左右の反射用テクスチャも更新（ChromiumのパスはCHROMEで指定可能）
node scripts/bake-street.mjs
npm run check
npm test
npm run build
npm run preview
# 別の端末で実行
node kokusai-browser.mjs
MOBILE=1 node kokusai-browser.mjs
```

Chromiumで実際に再生し、地上3地点・上空・夕景などの画像を /tmp に出力します。PCでは181m地点でPLATEAUの建物と、それに付属する店先や看板、街路の反射を非表示にして再撮影します。写真を用いた壁面の三角形数も data-photo-walls で別に計数し、壁面の写真だけを無効にした場合は総三角形数が変わらず写真使用分が0になることを検査します。建物の描画完了時に加算する `data-plateau-triangles` は描画命令に渡された三角形数です。壁面を店先と上階に分割し、画面外のメッシュは除外するため、元の面数や可視ピクセル数とは異なります。

## 通常ルートと周辺散策

`/#naha` は県庁前駅から牧志駅の経路選択、`/#commute` はバスも試せる経路選択です。車や徒歩で「周辺を歩く」を押すと経路再生を止めて現在の視点付近を半径35mまで散策できます。左の操作パッドか W・A・S・D で移動し、景色をドラッグすると向きが変わります。「経路に戻る」か Esc で元の位置に戻ります。続けるには「再生」を押してください。

- カメラ位置の高さは道路近くでは走行面、それ以外は地形から推定します。国際通りの専用区間では区間の縦断標高と歩道の段差を使用します。
- 散策に入ったときに周辺の建物の壁を抽出して通り抜けを抑制します。道路を塞ぐ形状は従来どおり除外しています。車、植栽や柵、立体交差などの当たり判定はありません。実際の通行可否は判定できません。
- 通常ルートでは那覇周辺のPLATEAU建物輪郭とOSMなどの広域データを使います。収録済みの地理院ズーム14航空写真を地面の色に反映します。ズーム17がある場所では地表の色と屋上の明暗に使います。近傍の最大9枚を1枚の共有テクスチャにまとめ、走行時に差し替えます。未収録区画は土地利用に対応する素材を使用します。「建物補完」を入れると国土地理院の区画を追加で取得します。PLATEAUの詳細メッシュと屋根の写真を用いた500m区間は `/#kokusai` です。
- 車道は縦断方向の地形を中央値と勾配制限で平滑化し、交差道路を近くの走行面になじませています。橋桁・勾配の実測値ではありません。店舗入口や窓、植栽、車両、天候は演出です。車道の法線と粗さにはPoly Havenの素材、窓には環境マップを使います。
- 初期表示は近隣データと画像のデコード、WebGLの最初の描画を待ちます。12秒を超えて応答のない素材は代替色等で始め、届き次第更新します。準備中は走行時計を停止し、終了操作を受け付けます。

車両モデルを再作成する場合は Blender 4.3 と gltfpack を使います。メッシュの軽量化後も材質名を維持してください。

```sh
blender -b -t 2 -P scripts/street_models.py
for car in kei taxi; do
  gltfpack -i public/street/$car.glb -o public/street/$car.compact.glb -si 0.42 -kn -km
  mv public/street/$car.compact.glb public/street/$car.glb
done
```

`npm run preview` でビルド結果を配信し、別端末から `node arrival-browser.mjs` と `DESKTOP=1 node arrival-browser.mjs` で初期画像の応答を保留し、時計の停止、再生開始、風景表示、散策・復帰を確認できます。車・徒歩・バス・上空切替は `node ride-browser.mjs` で検査します。画像は /tmp に出力します。


### 県内の通常ルートの街並み

- [沖縄トリップ](https://okinawa-map.jp/#trip) で任意の2地点を指定できます。那覇、北谷、宮古、石垣、名護、糸満、久米島はそれぞれ `/#naha`、`/#chatan`、`/#miyako`、`/#ishigaki`、`/#nago`、`/#itoman`、`/#kume` から例を開けます。対応範囲は既存の徒歩・車道網とバスデータの範囲です。海をまたぐ移動や未接続の道は補完しません。
- 通常ルート共通の `neighbourhood.ts` は、建物の道路側の壁に日よけや室外機、手すりを追加します。商店・飲食店などの点に近い建物には国際通りと共通の店舗素材、提灯、商品台を配置します。実際の営業状況や屋号の再現ではありません。歩行者は道の幅と向き、移動時間に応じて配置します。路線や標高が変わる場所での接地と遮蔽は近似です。
- `public/wayside/*.bin` は © OpenStreetMap contributors の海岸線、ベンチ、街灯、生け垣、街路樹、防護柵などを加工した派生データベースです（ODbL 1.0）。`scripts/roadside.py` で収録区画別に gzip 圧縮した JSON に変換します。樹種や形、高さは演出で、国土地理院の収録済みズーム14航空写真の色を参考に追加の植栽を配置します。道路付近の表示地形は `verge.ts` で細分し、路面へのはみ出しを抑えます。標高データ自体の解像度は変わりません。
- 「建物補完」は初期状態でオフです。許可後、表示区画に限って[国土地理院 地理院地図Vector 提供実験](https://maps.gsi.go.jp/vector/)の `experimental_bvmap` ズーム15を取得し、建物ポリゴンを加工します。経路、住所、氏名は送信しません。タイル番号からおおよその場所が分かります。同時2リクエスト、メモリ内9枚までで、切ると通信を中止します。既存輪郭の外接矩形と重なるもの、進路にかかるもの、穴のある形状や小片などを除外します。タイル境界では形状が分割されることがあります。高さは面積による1〜3階の仮定です。提供元の変更・欠測・通信失敗時には同梱データで続行します。
- 本番ビルドのプレビューで `node scripts/regions-browser.mjs 1w 3`、`MOBILE=1 node scripts/regions-browser.mjs bus` を実行すると、通常ルートでの徒歩・車と乗降の描画を検証します。比較画面は `/review/routes/` です。

[描画の評価基準・参照資料・同一視点での確認手順](docs/streets-review.md)

### 沖縄トリップの建物と敷地

通常ルートの103区画に、道路と建物の関係をまとめた `public/frontage/*.bin` を追加しました。既存の `public/blocks` 244,826件はそのまま使います。国土地理院ベクトルタイル提供実験の104区画（ズーム15）から、建物の少なかった学校周辺とサンプル経路周辺に69,693件の外周を追加しました。追加対象はズーム12換算で21区画の一部です。全県の建物を網羅するものではありません。収録した輪郭は「建物補完」をオフにしていても使われます。オンにした場合だけ表示区画の番号を送ってさらに取得します。

- [国土地理院ベクトルタイル提供実験](https://github.com/gsi-cyberjapan/gsimaps-vector-experiment) の建物外周を加工。[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)に基づき出典を表示します。高さは外周の面積から3.3、6.6、9.9 mのいずれかに推定しています。中庭、極小・巨大な輪郭、既存の建物や抽出した道路の中心線に接近するものは除きます。描画時にも走行経路との衝突を検査します。
- © OpenStreetMap contributors の建物用途・施設・道路・土地利用・駐車場・砂浜を加工。`public/frontage` と `public/shores.bin` は [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) の派生データベースです。住宅・店舗などは建物内の地点や用途を優先し、根拠がない場合は外周・高さ等から外観を推定します。29万件余りで近くの道路に向いた面を選択しました。入口の位置・階数・外装・区画線や現地の営業状況は保証しません。
- 建物データは `[元の件数, 追加外周, 面と用途, 平面駐車場の外周]` の gzip JSON。座標は既存の建物と同じズーム12タイル内の1/16384単位です。面と用途は低位3ビットが分類で、上位が外周の辺番号（1始まり、0は未推定）です。元の件数が異なるときは既存形状のみ使います。外周の並びを変える場合も必ず再生成してください。
- 7,937件の駐車場と835件の砂地は面として登録された範囲のみ収録。駐車場の舗装と白線は接地影のテクスチャに格納し、地形に投影します。砂浜の小さな輪郭は地図解像度に合わせて丸めています。高さと外観は現地の測量や写真に基づくものとは限りません。

再生成時は Node.js 24、Python の osmium、Shapely 2.2、NumPy を使用します。地理院データは `scripts/frontage-tiles.json` の [x,y] に対応する `experimental_bvmap/15/{x}/{y}.pbf` を `cache/{x}-{y}.pbf` として用意します。再生成専用の入力は配信不要です。元データの更新で件数や位置が変わる場合は重複と比較画面を再確認してください。

```sh
python scripts/frontage_osm.py kyushu.osm.pbf /tmp/streets-osm.gz
node scripts/frontage_tiles.mjs cache > /tmp/outlines.json
python scripts/frontage.py /tmp/streets-osm.gz /tmp/outlines.json
python scripts/shores.py kyushu.osm.pbf
npm run check && npm test && npm run build
# 別の端末で npm run preview を起動後
REVIEW=1 SEEK=6720 node scripts/regions-browser.mjs 5
```

### 街路の植栽と描画範囲

- 樹皮の質感と法線、花と草は Poly Haven の CC0 素材です。出典は [素材一覧](public/kokusai/credits.txt)。同じ植栽を個別の地点へ手作業で配置する必要はありません。ヤシは3Dの幹と枝、低木・草花は Blender の Cycles で立体モデルを事前に描いた透過素材を斜めに組み合わせ、太陽方向による陰影を実行時に加えます。樹種・株ごとの形や位置は推定です。
- 再生成は Blender 4.3、ImageMagick とネット接続のある環境で `blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/verge-assets.py -- /tmp/okinawa-plants`。キャッシュには原本を残します。ブラウザでは生成済み WebP だけを使います。
- `instance-view.ts` は毎フレーム、カメラと太陽から見た範囲により、同じ形を複数配置する車体、樹木、人物等の描画対象を絞ります。画面の外から影だけ落とす木も残します。行列・車色・歩行アニメーションのデータは描画後に元へ戻し、再生位置や散策に影響を与えません。描画枚数は `scripts/roof-browser.mjs` で影を含めて数えます。

### 土地被覆を使った通常ルートの地表

- © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. [Zanaga et al. (2022), ESA WorldCover 10 m 2021 v200](https://doi.org/10.5281/zenodo.7254221)、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。[公式配布案内](https://esa-worldcover.org/en/data-access)と指定表記、加工内容は[素材一覧](public/kokusai/credits.txt)を参照。
- 収録地図の103区画それぞれに、元の分類値のまま地図に合わせて最近傍法で再標本化した 1024×1024 の8ビット配列を保存。Web メルカトルのズーム12単位、北から南、各行は西から東。衛星による推定であり、現地調査や各樹木の実測ではありません。ダウンロードは合計 2,000,713 バイトですが、ブラウザは表示区画の分だけ読みます。学校やユーザーの地点を外部に送りません。
- `relief.ts` と `cover.ts` が樹林、低い植生、耕作地、裸地などの重みを処理。写真がある場所では地理院のズーム17の緑を参照。写真がないことと、緑が写っていないことを区別します。航空写真や衛星分類の欠測時も手元の他の地図データで表示します。建物、道路、駐車場と重なる植栽を抑制。日照に対応する近距離の立体モデルと、遠くで交差する樹冠と上空用の葉を使い分けます。遠くの木を横から見た形、木の密度、道路への張り出し等は不正確な場合があります。
- ブラウザでは座標変換済みの同梱ファイルのみを利用。素材を再構築する場合は Python + GDAL と numpy で `python3 scripts/landcover.py /tmp/worldcover`、Blender で `blender -b --factory-startup -t 2 --python-exit-code 1 -P scripts/canopy.py -- /tmp/trees`、ImageMagick で `node scripts/soil-assets.mjs /tmp/soils` を実行します。元の GeoTIFF はチェックサムを検証します。
- Chromium での比較に `CHECK_COVER=1 TAG=habitat node scripts/roof-browser.mjs 7:5600 6:6100 3 1m:7000` を使用。テスト中だけ土地被覆の応答を空にした比較は `NO_COVER=1 TAG=missing GROUND=1 node scripts/roof-browser.mjs 7:5600`。カメラ直下の分類値と、周辺の景観用に配置した樹冠や草むらの数は別の値です。

### トリップの土地利用と街路の境界

- 地理院のズーム17写真では日陰で青みがかった葉の色と近隣4点の明暗差を使い、衛星分類や地図から植生が見込める場所を補います。`node scripts/photo-audit.mjs` で収録分を検証できます（ImageMagick 6）。衛星分類との一致度で、実地調査による精度評価ではありません。
- 海岸線は `public/wayside` の OSM の向きに従い、近傍に符号付き距離を投影します。海岸の色や波打ち際は地表の一部として描き、地面を透かして別の海面が見えるのを防ぎます。潮位や水深は再現していません。

- `public/plots/*.bin` は [Geofabrik 九州版](https://download.geofabrik.de/asia/japan/kyushu.html) 2026-12-17 21:20 UTC を加工した独立の派生データベースです。© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。`python scripts/parcels.py /path/to/kyushu.osm.pbf` で再作成できます（pyosmium、Shapely 2）。103区画、gzip JSON。`[種別, 高さdm（0なら不明）, 外周または線, ...内周]`。座標はズーム12タイルの北西から右・下向きに1/16384刻み。区画で切り分けた後の面と線の数を数えます。
- 周囲384 m四方だけを端末でラスタ化し、草木の配置と地表材質が同じ境界を参照します。地図の区画の外では ESA、国土地理院の写真による推定を使用します。塀の線に沿って地形に馴染ませ、道路にかかる部分は省略します。登録高さがあれば表示範囲で利用し、欠損時は塀1.34 m、擁壁1.08 m、フェンス1.62 mを仮定します。寸法や工法、個々の植物は実測を保証しません。
- 表示検証は `TAG=mapped CHECK_WALLS=1 GROUND=1 node scripts/roof-browser.mjs 1:4300 7:3000`、同一視点の比較には `NO_PLOTS=1` を使います。
