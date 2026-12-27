// Group the nine subjects by the reference scale used for course filters.
// Individual schools may use unweighted grades or different criteria.
export const subjects=["国語","社会","数学","理科","英語","音楽","美術","保健体育","技術・家庭"] as const
export type GradeDraft={marks:number[],assumed:number}
export function blankGrades():GradeDraft{return {marks:Array(27).fill(0),assumed:0}}
export function evaluateGrades({marks,assumed}:GradeDraft){
 if(marks.length!==27||![...marks,assumed].every(n=>Number.isInteger(n)&&n>=0&&n<=5))
   throw new RangeError("評定は1〜5の整数を入力してください")
 const missing=marks.filter(n=>n===0).length
 const known=marks.length-missing
 const complete=missing===0
 const estimated=!complete&&assumed>0
 const ready=complete||estimated
 let weighted=0,raw=0
 let least=0,most=0
 const years=[0,0,0] as (number|null)[]
 marks.forEach((mark,i)=>{
    const year=i%3
    const weight=i<15?1:1.5
    const value=mark||assumed
    if(!value)years[year]=null
    else if(years[year]!=null)years[year]+=value*weight
    weighted+=value*weight
    raw+=value
    least+=(mark||1)*weight
    most+=(mark||5)*weight
 })
 return {known,missing,complete,estimated,years,least,most,
         total:ready?weighted:null,raw:ready?raw:null,average:ready?raw/27:null}
}
