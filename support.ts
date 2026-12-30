import {accessCredit} from "./access-view.ts"
import {assistance} from "./aid.ts"
import {dateJP,milestones,scheduleAt} from "./calendar.ts"
import {icon,external} from "./ui.ts"
import {academicNote,datesNote} from "./school-view.ts"
import {sources,dataDate,railChecked} from "./sources.ts"
import {zoneCaution} from "./zones.ts"
import {travelHelp} from "./route-view.ts"

const s=sources
export function dates(now=Date.now()){
 const {next,past,label}=scheduleAt(now)
 const row=(m:typeof milestones[number])=>{
   const change=m.group==="出願";
   const source=m.reference??(s.admissions+"#page="+(change?4:12));
   return `<li class="${m===next?"today":""}">
     <div class="between"><time datetime="${m.start}"><span>${dateJP(m.start)}</span>${m.end!==m.start?"〜<wbr><span>"+dateJP(m.end)+"</span>":""}</time><small>${label(m)}</small></div>
     <b>${m.title}</b>
     ${m.hours?`<span class="exam-hours">${icon("time",15)}<span>${m.hours}</span></span>`:""}
     <p>${m.note}</p>
     ${m.conditions?`<details class="exam-rule"><summary>${change?"志願変更ができる条件":"追検査の申し出方法"}</summary><p>${m.conditions}</p>${external(source,"実施要項の該当箇所（PDF）")}</details>`:""}
     ${m.reference?external(source,"県外・海外からの出願手続き（PDF）"):""}
     <button data-act="download" data-id="${milestones.indexOf(m)}" aria-label="${m.title}をカレンダーに追加">${icon("calendarAdd",17)}予定を保存</button>
   </li>`
 }
 return `<p class="eyebrow">2027年度（令和9年度）県立全日制・定時制</p>
 <p>時刻は日本時間です。中学校の締切が先に来ることがあるので、担任の先生に確認しましょう。私立・通信制は別日程です。</p>
 <div class="row-actions"><button class="primary" data-act="download">${icon("download",17)}全日程を保存</button>${external(s.schedule,"県の原典（PDF）","light")}</div>
 <p class="hint">終日の予定（.ics）として保存されます。時刻や手続きは予定の説明欄に記載しています。</p>
 ${milestones.some(past)?`<details><summary>終了した日程</summary><ol class="schedule">${milestones.filter(past).map(row).join("")}</ol></details>`:""}
 <ol class="schedule">${milestones.filter(m=>!past(m)).map(row).join("")}</ol>
 <div class="links">${external(s.admissions,"全日制・定時制の実施要項（PDF）")}${external(s.entries,"県の入試実施要項・訂正情報")}${external(s.remote,"通信制の実施要項（PDF）")}${external(s.exams+"#schedule","入試日程と受験準備")}</div>`
}
export function metricHelp(){
 return `<p>${datesNote}</p><h3>学校と学科の数字の違い</h3>
 <p>地図では検索に一致した学科のうち、募集定員は合計、ほかの数値は最高値を表示します。一覧では最低〜最高を併記し、比較表では学科別に表示します。徒歩時間は出発地から学校までの道路上の目安です。</p>
 <p>紫の「私立」は共通の入試数値を掲載していません。灰色の「—」はデータ未掲載です。グラフは数値に合わせた相対的な高さです。</p>
 <h3>入試データの読み方</h3>
 <p>${academicNote} 一般倍率が低くても、必ず全員が合格するわけではありません。</p>
 <button data-act="gradeHelp" class="light">${icon("book",17)}通知表から内申点を計算して探す</button>
 <p>特色上限は特別枠を含む募集割合の上限です。調査書：学力は調査書と学力検査等の成績の比重です。併設中学校からの進学者を含む場合があります。</p>
 <p>${zoneCaution}</p>
 <div class="links">${external(s.ratio,"募集割合と選抜の比重（PDF）")}${external(s.district,"通学区域規則（PDF）")}${external(s.exams+"#naishin","JUKEN CAMPの内申点計算")}</div>`
}
export function help(){
 return `<p class="eyebrow">沖縄の高校３Ｄマップ　${dataDate}更新</p><p>県立59校と私立12校の本校を掲載。県立の全日制・定時制164学科等に加え、通信制2課程を別に掲載しています。</p>
 <h3>地図と通学の使い方</h3>
 <ul><li>ドラッグで移動、ピンチ・ホイールで拡大縮小、2本指で回転。パソコンはShift＋ドラッグで回転・傾斜も調整できます。</li>
 <li>「真上」「立体」で視点を切り替え。コンパスで北を上に、丸い矢印で表示位置を戻します。地図上で矢印キー、＋、−も使えます。</li>
 <li>広域では校名を地域ごとに日替わりで表示。拡大すると校舎や目印が増えます。ミニチュアは位置を示す記号です。</li>
 <li>学校詳細の「徒歩圏を見る」で、学校に向かって5〜20分で歩ける道路を色分けします。分速のボタンで速度や階段回避を変更できます。色の付いた道を押して、そこからの通学ルートを確認できます。道路と学校の代表点の間や信号待ちは含みません。</li>
 <li>「住所・施設」から目的地を選び、出発地を設定すると、徒歩・車・バス・ゆいレールを切り替えて確認できます。高校は選ばずに使えます。地図上の駅・施設からも「行き方」を開けます。</li>
 <li>「場所から場所」の「待ち合わせ」では、駅や空港、公園などの掲載施設をリンクや二次元コードで送れます。相手は自分の出発地から経路を調べられます。自宅、現在地、入力した住所はリンクに入りません。</li>
 <li>施設名が分からないときは「地図で指定」を押すか、検索欄に緯度と経度を貼り付けます。例えば「26.21438, 127.67933」で県庁前駅付近を指定できます。乗り場や入口は地図でもご確認ください。</li>
 <li>通学では「ルート」から「高校への通学」を選び、学校と出発地を設定します。徒歩時間は出発地を選ぶと利用できます。</li></ul>
 <details><summary>３Ｄドライブ（試験版）の使い方</summary>
 <p>地図上部の「入試日程」の左にある「３Ｄドライブ」を押します。まずは「国際通りを体験する」で、那覇の街を走ってみましょう。</p>
 <p>操作パネルの「昼」から「日時指定」を選ぶと、沖縄の日付と時刻で日差しを試せます。「日の入り」→「太陽の方角」で夕日が沈む方向を見渡せます。向きは確認中だけ変わります。空や雲は演出で、実際の天気や眺望は保証できません。</p>
 <p>再生中に左上の地図を開くと一時停止します。経路の線をタップするか、地図の下のつまみを動かすと、移動先の地名と出発地点からの距離を確認できます。「ここから再生」または「ここを見る」で移動します。右上の「×」で元の位置に戻ります。</p>
 <p><button class="light" data-act="drive" data-key="help">${icon("car",18)}３Ｄドライブを開く</button></p>
 <ul><li>「場所を選ぶ」から住所や施設を２つ指定すると、車か徒歩でその道をたどれます。通学ルートの徒歩経路からも「３Ｄ体験」を開けます。</li>
 <li>ドラッグで見回せます。周辺の地図を見るには、左上のミニ地図を押します。</li>
 <li>直通バスは「場所を選ぶ」の「直通バスの乗り降りを確認」か、通学ルートの「バス」で乗降場所と途中の停留所を確認できます。</li></ul>
 <p>地図をもとにしたシミュレーションです。建物の形や高さには推定を含みます。店舗の位置や種類は地図を参考にし、外観、店内、人、信号、車の動きはイメージで描いています。駐車場の区画には推定を含み、車の台数は空き状況を示すものではありません。停留所名は地図データに基づき、標識の形と位置は目安です。<strong>運転案内には使えません。運転中の操作・閲覧はおやめください。</strong>実際の通学時間や安全性、バスの運行は現地や交通機関にご確認ください。</p>
 <p>経路は端末内で計算します。「建物補完」を許可すると、周辺の地図の区画番号が国土地理院に送信されます。通信量や発熱にご注意ください。</p>
 <div class="links"><a href="./kokusai/credits.txt" target="_blank" rel="noopener noreferrer">３Ｄ素材・地図データの出典</a></div></details>
 <details><summary>道路と建物の凡例</summary>${streetKey()}</details>
 <details><summary>入試の年度・数値・学区</summary>${metricHelp()}</details>
 <details><summary>徒歩・バス・ゆいレールの出典</summary>${travelHelp()}<p>道路・バスおよびモノレールの線形はOpenStreetMap。モノレールの標準時間・普通運賃・通学定期は沖縄都市モノレールの19駅公式表によります（${railChecked}確認）。</p>${external("https://www.yui-rail.co.jp/","ゆいレール")}　${external("https://www.busnavi-okinawa.com/top","バスなび沖縄")}</details>
 ${assistance(false)}${assistance(true)}
 <details><summary>駐車場の探し方・料金・出典</summary>
 <p>「ルート」で出発地と目的地を選び、「車」から「駐車場と徒歩時間を比較」を開きます。駐車場を選ぶと、車道と徒歩区間を１枚の地図で確認できます。各区間を３Ｄで下見することもできます。</p>
 <p>場所の検索では「沖縄県庁 周辺 駐車場」「那覇空港 駐車場」「車いす用 駐車場」「沖縄市 公営駐車場」などで探せます。空き状況・開放条件・現在の料金は現地でご確認ください。車いす用区画の表示は経路の段差や利用可否を保証しません。</p>
 <div class="links">${external("./parking.txt","駐車場データの出典と加工の内容")}</div></details>
 <details><summary>トイレや自販機の探し方・出典</summary>
 <p>「住所・施設」や「ルート」で「トイレ」「自販機」「ATM」などを選びます。「那覇市 トイレ」「車いす対応トイレ」のように地名や設備で絞れます。「なご ホテル」「Chatan beach」「Naha ATM」も検索できます。出発地を選ぶと、徒歩か車で所要時間を比較できます。</p>
 <p>市町村資料には公園や建物の代表点を含みます。地図上の設備も、現在の利用可否や営業時間は確認できません。車いすや乳幼児向け設備は、記載がある場所だけを表示します。出入口・段差・鍵の有無は施設にご確認ください。</p>
 <p>沖縄データプラットフォームの公衆トイレ一覧（主に2022〜23年）を加工。その他の登録地点は © OpenStreetMap contributors（2026年12月）。「付近」は位置の目安です。</p>
 <div class="links">${external("./amenities.txt","提供元・加工の内容")}</div></details>
 <details><summary>学校情報・写真・地図の出典</summary>
 <p>${datesNote} 校名は略称、学校の位置は代表点です。教育機関の所在地は県の学校一覧、個別の入試情報は各校の資料をご確認ください。写真は学校詳細の「写真・出典」で撮影者とライセンスを表示。写真のない学校にはイラストを表示します。</p>
 <div class="links">${external(s.contacts,"沖縄県の学校一覧（PDF）")}${external(s.entries,"令和9年度 入学者選抜")}${external(s.capacity,"募集学科等一覧（PDF）")}${external(s.drawing,"通学区域図（PDF）")}</div>
 <p>地形・標高・航空写真は国土地理院の地理院タイル（標高タイル、全国最新写真等）を加工。建物の高さには推定を含みます。那覇中心部の詳細建物は国土交通省の3D都市モデル（Project PLATEAU）を加工。撮影時期、解像度、整備範囲に差があります。</p>
 <p>${accessCredit()} 「近くの駅・バス停から歩く」の参考位置は道路上で3km以内を対象にしています。2022年度の停留所は現在の運行を確認できていません。</p>
 <p>学校周辺の緑の線は OpenStreetMap（2026年12月17日）に登録された校地・共用校地・旧校地や、学校の代表点を含む建物の概形です。敷地の境界や建物の用途を保証するものではありません。入口の記号は輪郭上の登録地点で、通行不可・関係者限定等の指定のある地点を除外しています。利用できる門と道路は学校にご確認ください。</p>
 <p>施設名の下の町名は、代表位置を${external("https://geoshape.ex.nii.ac.jp/ka/","CODH『国勢調査町丁・字等別境界データセット』")}（令和2年国勢調査、${external("https://creativecommons.org/licenses/by/4.0/deed.ja","CC BY 4.0")}）と照合した目安です。店舗の正式住所や入口は現地でご確認ください。</p>
 <p>番地はデジタル庁アドレス・ベース・レジストリを基にした ${external("https://github.com/geolonia/japanese-addresses-v2","Geolonia 住所データ v2")}（${external("https://creativecommons.org/licenses/by/4.0/deed.ja","CC BY 4.0")}、配布ファイル生成は2024年12月）を抽出・検査・圧縮して使用しています。35市町村の一部に対応。住居表示や地番の位置は施設の入口と異なることがあります。町名・丁目だけの候補は代表点です。</p>
 <p>町名・丁目の代表点は ${external("https://github.com/geolonia/japanese-addresses","Geolonia 住所データ")}（CC BY 4.0）と住所データ v2 を加工。伊良部字佐和田・長浜の代表点は CODH の令和2年国勢調査の町域境界から計算しました。郵便の町域と統計の区域は異なる場合があります。英字検索には住所データ v2、${external("https://www.post.japanpost.jp/service/search/zipcode/download/roman-zip.html","日本郵便の町域データ")}（2026年11月）と読み仮名から作った別名を使います。郵便番号での検索は一部の町域のみ。事業所専用の番号は対象外です。</p>
 <p>道路・施設・建物は © OpenStreetMap contributors（ODbL）、OpenFreeMap、OpenMapTilesなど。学校等は国土数値情報、行政界・町名の代表点も加工して利用しています。施設検索には OpenStreetMap の名称・別名と代表点を追加しています。${external("./destinations.bin","追加施設データ（gzip 圧縮 JSON、ODbL）")}</p>
 <div class="links">${external("https://www.openstreetmap.org/copyright","OpenStreetMap")}${external("https://maps.gsi.go.jp/development/ichiran.html","国土地理院")}${external("https://www.mlit.go.jp/plateau/open-data/","PLATEAU")}${external("https://nlftp.mlit.go.jp/ksj/","国土数値情報")}${external("https://openfreemap.org/","OpenFreeMap")}${external("https://openmaptiles.org/","OpenMapTiles")}${external("https://github.com/juken-camp/okinawa-atlas","データとライセンスの詳細")}</div>
 </details>
 <details><summary>個人情報とこの端末のデータ</summary>
 <p>現在地はボタンを押した時だけ取得します。経路・検索はブラウザ内で処理し、出発地の座標やメモを経路検索サービスへ送りません。地図の拡大時は表示範囲に応じた区画のデータを当サイトから読み込みます。「航空」では表示範囲の地理院タイルを取得することがあります。</p>
 <p>保存した高校・場所（位置と呼び名）・比較中の学科・自分用メモと登録した自宅は、このブラウザにだけ保存します。保存した場所は「ルート」の「場所の保存」から編集・削除できます。共有リンクに住所、呼び名やメモは含めません。共用端末では利用後に削除してください。</p>
 <p>本番サイトでは利用状況の改善のためにGoogle Analyticsを使用しています。${external("https://policies.google.com/privacy?hl=ja","Googleプライバシーポリシー")}</p>
 <button class="light" data-act="deleteData">この端末の保存データを削除</button></details>
 <h3>受験準備に役立つサイト</h3><div class="links">
 ${external(s.book,"学校別データブック")}${external(s.exams,"沖縄高校入試・内申点計算")}${external(s.guide,"高校入試の仕組み")}${external(s.zukan,"沖縄の高校図鑑")}${external(s.camp,"Designed by JUKEN CAMP")}</div>`
}

type LocalCounts={total:number;height:number;levels:number;gsi:number}
export function streetKey(counts?:LocalCounts,failed=false){
 const sample=(text:string,art:string)=>`<div><svg viewBox="0 0 48 24" aria-hidden="true">${art}</svg>${text}</div>`
 const stroke=(color:string,width:number,dash="")=>`<path d="M2 12H46" stroke="${color}" stroke-width="${width}" ${dash?`stroke-dasharray="${dash}"`:""}/>`
 const note=counts?.total?`<div class="detail-provenance"><b>この周辺の建物　${counts.total.toLocaleString("ja-JP")}件</b>
 <p>高さの登録あり ${counts.height}件、階数から推定 ${counts.levels}件、形や用途から推定 ${counts.total-counts.height-counts.levels}件。画面の少し外側も含みます。</p>
 ${counts.gsi?`<p>国土地理院の地図から補った建物が${counts.gsi}件あります。これらの高さは推定です。</p>`:""}</div>`:""
 return `${failed?'<p>詳細図を読み込めなかったため、広域図を表示しています。通信状況が良くなってから再度お試しください。</p>':""}
 <p>拡大した地図の主な記号です。位置や幅は目安で、表示を間引く場合があります。</p>
 <div class="street-key">
 ${sample("信号の記録",'<rect x="9" y="4" width="30" height="16" rx="7" fill="#264659"/><circle cx="16" cy="12" r="3" fill="#38e6cd"/><circle cx="24" cy="12" r="3" fill="#ffda65"/><circle cx="32" cy="12" r="3" fill="#ff788a"/>')}
 ${sample("横断箇所",stroke("#647789",13)+stroke("#fff",10,"4 4"))}
 ${sample("歩行者用の道・小道",stroke("#a0bab8",9)+stroke("#fff",7)+stroke("#538e86",2,"5 4"))}
 ${sample("階段",stroke("#967db2",12)+stroke("#fff",10,"3 3"))}
 ${sample("モノレール",stroke("#796e95",8)+stroke("#fff",4,"7 5"))}
 ${sample("制限のある道",stroke("#a5adb0",4,"5 4"))}
 </div>
 <p class="hint">信号の色は地図上の記号です。歩行者用信号の有無や現在の点灯状況は分かりません。図にない道や建物、工事、通行規制もあるため、現地の表示を優先してください。</p>
 ${note}
 <p class="hint">道路と建物の登録情報は © OpenStreetMap contributors を加工。一部の建物の外形は国土地理院「地理院地図Vector提供実験」を加工しています。一部の堅ろう建物の高さは、国土交通省「PLATEAU」の那覇市の建物データを参考に、面積と区分から推定しています。外形や高さには誤差があります。</p>`
}
