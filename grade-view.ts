import {evaluateGrades,subjects,blankGrades,type GradeDraft} from "./grades.ts"
import {external,icon,options} from "./ui.ts"
import {sources} from "./sources.ts"

function inputChoice(current:number){
 return options(["1","2","3","4","5"],String(current),"—")
}
function totals(draft:GradeDraft){
 const g=evaluateGrades(draft)
 const assumed=g.estimated?`空欄${g.missing}個をすべて「${draft.assumed}」とした試算`:""
 return `<div class="marks-summary">
  <div class="marks-first"><span>${g.estimated?"仮の内申点":"内申点の目安"}</span><b>${g.total??"—"}<small> / 165点</small></b></div>
  <div class="marks-years">${g.years.map((n,i)=>`<span>中${i+1}　<b>${n??"—"}</b></span>`).join("")}</div>
  ${g.total!=null?`<p>評定合計 <b>${g.raw} / 135</b>　評定平均 <b>約${g.average!.toFixed(2)}</b></p>`:
    `<p>入力済み ${g.known} / 27 教科分。${g.known?"残りの評定で "+g.least+"〜"+g.most+" 点の範囲になります。":"空欄は0点として扱いません。"}</p>`}
  ${assumed?`<strong>${assumed}</strong>`:""}</div>
 <p class="hint">国数英理社はそのまま、音楽・美術・保健体育・技術家庭は1.5倍。評定合計と平均は倍率をかける前の値です。選抜での扱いや端数処理は各校の要項をご確認ください。</p>
 ${g.total==null?"":`<button type="button" class="primary full" data-grade-apply>${g.estimated?"試算の":""}${g.total}点を内申の上限に設定</button>
 <p class="hint">学科の目安がこの点数以下の候補を表示します。合否や出願資格の判定には使えません。</p>`}`
}
export function gradeCalculator(draft:GradeDraft){
 return `<details class="mark-book">
 <summary>${icon("book",17)}通知表から内申点を計算${icon("down",16)}</summary>
 <p class="hint">中1〜中3の各学年の評定を1〜5で入力。教科ごとの値は条件画面を閉じるまで端末内でのみ使用します。</p>
 <table><thead><tr><th scope="col">教科</th><th scope="col">中1</th><th scope="col">中2</th><th scope="col">中3</th></tr></thead><tbody>
 ${subjects.map((name,i)=>`<tr><th scope="row">${name}</th>${[0,1,2].map(j=>`<td><select aria-label="中${j+1} ${name}" autocomplete="off" data-mark="${i*3+j}">${inputChoice(draft.marks[i*3+j])}</select></td>`).join("")}</tr>`).join("")}
 </tbody></table>
 <label class="simulate">未入力の教科を仮定<select data-assume autocomplete="off">${options([1,2,3,4,5].map(n=>[String(n),"すべて "+n] as const),String(draft.assumed),"仮定しない")}</select></label>
 <div class="mark-total" aria-live="polite">${totals(draft)}</div>
 <div class="links">${external(sources.exams+"#naishin","内申点の考え方を詳しく見る")}</div>
 <button type="button" class="text-link" data-grade-clear>評定の入力を消す</button></details>`
}

export function bindCalculator(form:HTMLFormElement,draft:GradeDraft,apply:(value:number)=>void){
 const box=form.querySelector<HTMLDetailsElement>(".mark-book")!
 const marks=Array.from(box.querySelectorAll<HTMLSelectElement>("[data-mark]"))
 const assumed=box.querySelector<HTMLSelectElement>("[data-assume]")!
 const show=()=>{
   assumed.disabled=draft.marks.every(Boolean)
   if(assumed.disabled){assumed.value="";draft.assumed=0}
   box.querySelector<HTMLElement>(".mark-total")!.innerHTML=totals(draft)
 }
 box.addEventListener("change",e=>{
   const input=e.target as HTMLSelectElement
   if(input===assumed)draft.assumed=Number(input.value)
   else if(input.dataset.mark!=null)draft.marks[Number(input.dataset.mark)]=Number(input.value)
   show()
 })
 box.addEventListener("click",e=>{
   const button=(e.target as HTMLElement).closest("button")
   if(button?.hasAttribute("data-grade-apply")){
      const total=evaluateGrades(draft).total
      if(total!=null){box.open=false;apply(total)}
   }
   if(button?.hasAttribute("data-grade-clear")){
     Object.assign(draft,blankGrades())
     for(const field of [...marks,assumed])field.value=""
     show()
     marks[0].focus()
   }
 })
 show()
}
