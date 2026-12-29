// Individual school notices. These dates never enter the prefectural calendar.
export const privateChecked = "2026-12-30"
export type PrivateDate = {day:string; label:string; detail:string; time?:string; alternative?:string}
type Source = {url:string; label:string; published?:string}
type Guide = {
  title:string
  dates?:PrivateDate[]
  points?:string[]
  caution?:string
  sources?:Source[]
  primaryPublished?:string
}

// "day" is the deadline or the exam date. No time means the source gives a
// date only. Do not infer a midnight deadline or whether applications are open.
const on = (day:string,label:string,detail:string,time?:string):PrivateDate =>
  ({day:"2027-"+day,label,detail,time})
const either = (day:string,alternative:string,label:string,detail:string):PrivateDate =>
  ({...on(day,label,detail),alternative:"2027-"+alternative})

export const privateAdmissions:Readonly<Record<string,Guide>> = {
  "okisho-private":{
    title:"一般A・Bの受験",
    dates:[
      on("01-10","一般A 試験","初回出願の締切は2026年12月19日正午。本校は8時30分入室。宮古・石垣は集合時刻と時間割、東京は別の要項を確認。"),
      on("01-30","一般B 出願締切","1月25日9時から。中3の2学期（または前期）の5教科評定4.0以上で同学年の上位と認められることなどが条件。","12:00"),
      on("02-02","一般B 再受験窓口締切","再受験・再々受験は2月1・2日各9～17時に前回の受験票を持って窓口へ。学力到達度の資料、専願の入学確約書等は2日必着。","17:00"),
      on("02-06","一般B 面接","保護者同伴。推薦・一般Aで面接済みの場合は免除。")
    ],
    points:["一般Bは尚学パイオニアβを除きます。初回のWeb出願時に直近の中3通知表全頁をアップロード。国際文化科学は英検準2級、外国籍の受験者は日本語能力試験N2が必要です。"],
    sources:[
      {label:"一般A 県内3会場（PDF）",url:"https://www.okisho.ed.jp/_/f/2026/09/sr_03_2027.pdf"},
      {label:"一般A 東京（PDF）",url:"https://www.okisho.ed.jp/_/f/2026/09/sr_04_2027.pdf"},
      {label:"一般B 学力資料活用（PDF）",url:"https://www.okisho.ed.jp/_/f/2026/09/sr_05_2027.pdf"}
    ]
  },
  "konan-private":{
    title:"高校前期・後期の出願",
    dates:[
      on("01-20","前期 Web締切・書類必着","2026年12月16日から。書類は簡易書留。総合進学は専願のみ。専願は入学確約書も提出。"),
      on("02-09","前期 試験1日目","国語・英語・数学。"),
      on("02-10","前期 試験2日目","併願者と奨学生審査希望者のみ、社会・理科。"),
      on("03-18","後期 Web締切","3月17日から。専願のみ、コースは選択不可。書類は簡易書留で18日必着または持参。","12:00"),
      on("03-20","後期 試験","国語・英語・数学。")
    ],
    points:["3年間の欠席が30日以上の場合はWeb申込時に理由を記入し、審議の対象になります。"],
    caution:"後期は学校の概要表では正午まで、要項p.21では書類の持参は16時30分までとあります。事前に学校へ確認してください。",
    sources:[
      {label:"高校の入試概要",url:"https://konan-h.ed.jp/admissions-information/high-school/overview/"},
      {label:"募集要項（電子版 p.19～22）",url:"https://my.ebook5.net/konangakuen_1962/bosyuyoko2027/"}
    ]
  },
  "showayakka-private":{
    title:"中高一貫校の転入学",
    points:["高校入試はありません。転入学試験は高3を除き、定員に空きがある場合のみ年3回。対象学年の募集状況は学校に確認してください。"]
  },
  "catholic-private":{
    title:"高校の一般入試",
    dates:[
      on("01-05","前期 Web・検定料締切","2026年12月2日から。期間内に検定料の納入も必要。"),
      on("01-07","前期 調査書受付最終日","1月6日は10～17時、7日は9～17時。","17:00"),
      on("01-09","前期 試験","8時30分から受付。"),
      on("03-14","後期 Web・検定料締切","3月1日から。"),
      on("03-16","後期 調査書受付最終日","3月15・16日各9～17時。","17:00"),
      on("03-19","後期 試験","正午から受付。")
    ],
    points:["高校一般は中学校卒業見込み・既卒者が対象。国語・数学・英語と本人のみの面接。募集定員80名は内部推薦者を含みます。"],
    sources:[{label:"高校募集要項（PDF）",url:"https://www.catholic-okinawa.ed.jp/junior-and-senior-highschool/entrance-exam/pdf/Recruitment_requirements_sh_2027.pdf"}]
  },
  "sendaiikuei-private":{
    title:"沖縄校のUP入試",
    dates:[
      on("02-09","UP2 専願Web締切","2026年12月25日から。受験生・保護者は学校説明会と個別相談会に予約して事前参加。書類は窓口提出か郵送必着。","17:00"),
      on("02-11","UP2 試験","沖縄市胡屋の栄光校舎で保護者同伴の面接。9時30分受付、9時45分開始。"),
      on("03-22","UP3 併願Web締切","2月12日から。","17:00"),
      on("03-23","UP3 試験","9時30分受付、9時45分開始。"),
      on("03-29","UP4 併願Web締切","3月24日から。","17:00"),
      on("03-30","UP4 試験","9時30分受付、9時45分開始。")
    ],
    points:["定員40名に達した時点で募集終了。UP3・4は説明会等への参加と入学確約書は不要。書類は試験当日9時30分までに提出できます。"],
    caution:"要項p.4のUP4入学手続き欄は年と曜日が一致しません。期限は学校に確認してください。",
    sources:[{label:"沖縄校の入試要項（PDF）",url:"https://www.sendaiikuei.ed.jp/media/files/okinawa/admission/2027okinawa_nyushi.pdf"}]
  },
  "enagic-private":{
    title:"アスリートの一般入学",
    primaryPublished:"学校の案内は2026年10月30日掲載",
    dates:[
      on("01-22","一般出願最終日","1月12日から。中学校の許可等が必要。所定の願書・考査料振込控・作文・調査書をレターパックで郵送。"),
      on("02-05","一般入学試験","面接・実技・英数国・書類審査。総合型入試の状況により実技を行わない場合があります。"),
      on("02-26","入学手続き締切","一般入学の合格発表は2月12日。")
    ],
    caution:"確認時の掲載願書は第2回総合型用。一般用の願書と郵送期限は学校へ確認してください。",
    sources:[
      {label:"全日制アスリートの案内",url:"https://www.oshiro.ed.jp/enagicsports-hs/info/admission/"},
      {label:"全日制募集要項（PDF）",url:"https://www.oshiro.ed.jp/enagicsports-hs/wp-content/uploads/2026/09/2027%E5%B9%B4%E5%BA%A6%E5%8B%9F%E9%9B%86%E8%A6%81%E9%A0%85%E5%85%A8%E6%97%A5%E8%AA%B2%E7%A8%8B.pdf"},
      {label:"フロンティア募集見送り",url:"https://www.oshiro.ed.jp/enagicsports-hs/admission/10337/",published:"2026年10月21日発表"}
    ]
  },
  "enagic-correspondence":{
    title:"通信制の出願先と登校先",
    points:["通信制の「入学時提出書類」には転学照会なども含まれます。新入学の出願期間と必要書類は通信制の窓口に確認してください。"],
    sources:[{label:"通信制 名護本校",url:"https://www.oshiro.ed.jp/hs/nago/"}]
  },
  "yashima-correspondence":{
    title:"4月生の新入学",
    dates:[on("04-30","4月生 書類必着","2026年11月1日から。中学校卒業見込みまたは中卒で高校に進学したことがない方が対象。")],
    points:["中学校の卒業証明書または卒業見込書等を指定封筒で書留郵送。沖縄本校・横浜分室は平日9～17時に持参可。転入・編入の2月生の消印有効の期限とは異なります。"]
  },
  "human-correspondence":{
    title:"新入学の書類と試験",
    points:[
      "願書は募集要項に同梱。学校サイトの調査書などは在籍校が記入する様式です。希望受験日の2日前までに学習センターへ持参、郵送は5日前まで。",
      "試験は随時。作文・面接・提出書類で選考し、面接は原則保護者同席。時期や受付状況は希望する学習センターに確認してください。"
    ]
  },
  "n-correspondence":{
    title:"N高の4月新入学",
    dates:[
      on("01-05","第3期 出願締切","2026年11月27日から。"),
      either("01-16","01-17","第3期 試験","リアルキャンパスのみ。日程は会場により異なります。"),
      on("02-09","第4期 出願締切","1月8日から。"),
      either("02-20","02-21","第4期 試験","リアルキャンパスのみ。日程は会場により異なります。")
    ],
    points:[
      "共通要項で志望校を選び、Web出願と調査書の郵送が必要です。第5・6期は転入学のみ。コースやキャンパスによって募集が早く終わることがあります。",
      "N高の本校スクーリングは原則として沖縄伊計本校です。普段の通学先も別に確認してください。"
    ],
    sources:[{label:"生徒募集要項（PDF）",url:"https://nnn.ed.jp/pamphlet/application_guide_2027.pdf?20261015",published:"2026年10月発行 第2版"}]
  },
  "mizuho-correspondence":{
    title:"4月新入学の書類と面接",
    dates:[
      on("01-08","第5期 書類必着","2026年12月14日から。"),
      either("01-16","01-17","第5期 面接","日時は学校からメールで連絡。"),
      on("02-05","第6期 書類必着","1月18日から。"),
      either("02-13","02-14","第6期 面接","日時は学校からメールで連絡。")
    ],
    points:["願書、厳封した調査書、併願者の併願受験申請書等を簡易書留で郵送。第7期以降の募集状況は学校サイトで確認してください。"],
    caution:"石垣島などの通学コースは出願前の個別相談が必要です。専願が優先されたり、定員で募集を停止したりする場合があります。",
    sources:[{label:"新入学用の募集要項（PDF）",url:"https://mizuho-msc.com/wp-content/uploads/2026/07/MSC_shinnyu2027.pdf"}]
  },
  "tsukuba-correspondence":{
    title:"狭域通信制の出願前に",
    points:["県の一覧で確認できるのは学校の所在地や連絡先です。出願できる地域や新入学の締切、登校先は学校へ確認してください。"],
    primaryPublished:"県の一覧ページは2026年10月26日更新"
  },
  "okinawachuo-correspondence":{
    title:"広域通信制の出願前に",
    points:["県の一覧には募集日程が掲載されていません。新入学・転入学・編入学の条件や締切、実際のスクーリング会場は学校へ確認してください。"],
    primaryPublished:"県の一覧ページは2026年10月26日更新"
  }
}
