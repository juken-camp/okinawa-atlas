import {Box3,Camera,Frustum,Matrix4} from "three"
export const originX=1752*256
export const originZ=868*256

export type PhotoCell={i:number;j:number;k:string;d:number}
export type Coverage={zoom:number;size:number;wanted:PhotoCell[];clipped:boolean}
export const cellKey=(zoom:number,i:number,j:number)=>zoom+"/"+i+"/"+j
// The far edge of a tilted camera can see well beyond an axis-aligned
// square around the school's point. Use the actual view volume, including
// lens offsets on narrow route screens. Reduce the zoom if over budget.
export function coverage(camera:Camera,x:number,z:number,span:number,zoom:number,altitude:number):Coverage{
  const frustum=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
  const box=new Box3()
  const relief=.1+Math.min(7,span*.13)
  const low=Math.max(0,altitude-relief),high=altitude+relief
  for(;;zoom--){
    const size=256*2**(11-zoom),u=(x+originX)/size,v=(z+originZ)/size
    const wanted:PhotoCell[]=[]
    // All camera tilts are at least 0.43 radians above the horizontal.
    const n=Math.min(26,Math.ceil((span*3.7+high*2.5)/size)+1)
    for(let i=Math.floor(u)-n;i<=Math.floor(u)+n;i++){
      for(let j=Math.floor(v)-n;j<=Math.floor(v)+n;j++){
        const a=i*size-originX,b=j*size-originZ
        box.min.set(a,low,b)
        box.max.set(a+size,high,b+size)
        if(frustum.intersectsBox(box))wanted.push({i,j,k:cellKey(zoom,i,j),d:(i+.5-u)**2+(j+.5-v)**2})
      }
    }
    if(wanted.length>49&&zoom>14)continue
    wanted.sort((a,b)=>a.d-b.d)
    return {zoom,size,wanted:wanted.slice(0,64),clipped:wanted.length>64}
  }
}
export function parentTile(cell:PhotoCell,zoom:number,local:Set<string>){
  for(let level=zoom-1;level>=13;level--){
    const scale=2**(zoom-level)
    const key=cellKey(level,Math.floor(cell.i/scale),Math.floor(cell.j/scale))
    if(local.has(key))return {key,scale}
  }
}
