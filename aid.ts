import {external} from "./ui.ts"
import {sources} from "./sources.ts"

const base="https://www.pref.okinawa.jp/kyoiku/"
const edu=base+"edu/1008819/1008843/"
const privateSchool=base+"gakko/1023180/"
export const aidLinks={
  public:{
    bus:edu+"1025153/1017915.html",
    distance:edu+"1021292.html",
    tuition:edu+"1008850.html",
    supplies:edu+"1008848.html",
  },
  private:{
    bus:privateSchool+"1009427.html",
    distance:privateSchool+"1029927.html",
    tuition:privateSchool+"1009435.html",
    supplies:privateSchool+"1018620/index.html",
  },
  island:base+"gakko/1008814/1024053/index.html",
}

export function assistance(privateSchool:boolean,travel=false){
 const kind=privateSchool?"私立":"県立"
 const links=privateSchool?aidLinks.private:aidLinks.public
 return `<details class="aid" data-aid="${privateSchool?"private":"public"}">
  <summary>${kind}の${travel?"通学費":"通学費・授業料"}の支援を調べる</summary>
  <p class="hint">沖縄県の2026年度の案内です。2027年度の条件や申請時期は、県の最新情報と進学先で確認してください。</p>
  <h4>バス・モノレールで通う場合</h4>
  <p>世帯の状況に応じた支援があります。入学前に手続きができるか確認しておきましょう。</p>
  <div class="links">${external(links.bus,"バス通学費等支援の対象・手続き")}</div>
  <p>月の通学費が15,000円を超える場合は、遠距離等通学費補助金も確認を。所得などの条件があり、定期券の領収書などが必要です。</p>
  <div class="links">${external(links.distance,"遠距離等通学費補助金の対象・手続き")}</div>
  ${travel?"":`<h4>入学後にかかるお金</h4>
  <div class="links">${external(links.tuition,"授業料の就学支援金") }${external(links.supplies,"教材費などの奨学給付金")}
  ${external(aidLinks.island,"離島から進学する方へ・支援センター")}
  ${external(sources.exams+"#okane","受験から入学までの費用を調べる")}</div>`}
 </details>`
}
