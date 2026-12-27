import { roofs } from "./roofs";
import local from "./ortho.json";
import * as T from "three";
type Height = (x: number, z: number) => number;
export async function nahaTerrain() {
  const r = await fetch("./naha-dem.bin");
  if (!r.ok || !r.body) throw Error("DEM");
  const a = new Int16Array(
    await new Response(
      r.body.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer(),
  );
  if (a.length !== 1536 * 1280) throw Error("DEM size");
  for (let i = 0; i < a.length; i++) if (i % 1536) a[i] += a[i - 1];
  return (x: number, z: number) => {
    const u = (x + 1752 * 256) * 8 - 28001 * 128 - 0.5,
      v = (z + 868 * 256) * 8 - 13906 * 128 - 0.5;
    if (u < 0 || u >= 1535 || v < 0 || v >= 1279) return;
    const i = Math.floor(v) * 1536 + Math.floor(u);
    if (Math.min(a[i], a[i + 1], a[i + 1536], a[i + 1537]) <= -32768) return;
    const row = (k: number) => T.MathUtils.lerp(a[k], a[k + 1], u % 1);
    return Math.max(0, T.MathUtils.lerp(row(i), row(i + 1536), v % 1)) / 690;
  };
}

export function inNahaCore(x: number, z: number) {
  return x >= -425 && x <= -398 && z >= 342 && z <= 356;
}


import {coverage,originX,originZ,parentTile,type PhotoCell,type Coverage} from "./aerial-tiles.ts"

// Share each parent texture among all the visible cells that use its pixels.
// No request is made until the visitor explicitly selects the aerial view.
export function aerial(scene:T.Scene,height:Height,redraw:()=>void) {
 const tiles=new Set(local)
 const view=new T.Group()
 scene.add(view)
 const buildings=roofs(view,redraw)
 const label=document.getElementById("imagerySource")!
 const loader=new T.TextureLoader()
 const assets=new Map<string,{users:number,data:Promise<T.Texture>}>()
 type Sheet={mesh:T.Mesh<T.PlaneGeometry,T.MeshBasicMaterial>;file:string;substitute:boolean}
 const live=new Map<string,Sheet>()
 const loading=new Set<string>(),failed=new Set<string>()
 let desired=new Set<string>(),plan:Coverage|undefined,last="",revision=-1
 function acquire(file:string){
   const current=assets.get(file)
   if(current){current.users++;return current.data}
   const url=(tiles.has(file)?"./ortho/":"https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/")+file+".jpg"
   const data=loader.loadAsync(url).then(t=>{
     t.colorSpace=T.SRGBColorSpace
     t.anisotropy=2
     return t
   })
   assets.set(file,{users:1,data})
   return data
 }
 function release(file:string){
   const a=assets.get(file)
   if(!a||--a.users>0)return
   assets.delete(file)
   void a.data.then(t=>t.dispose(),()=>{})
 }
 function discard(k:string,{mesh,file}:Sheet){
   view.remove(mesh)
   mesh.geometry.dispose()
   mesh.material.dispose()
   live.delete(k)
   release(file)
 }
 function drape(g:T.PlaneGeometry){
    const a=g.attributes.position
    for(let p=0;p<a.count;p++)a.setY(p,height(a.getX(p),a.getZ(p))+.002)
    a.needsUpdate=true
    g.computeBoundingSphere()
 }
 async function load(cell:PhotoCell,{zoom,size}:Coverage){
   const {i,j,k}=cell
   loading.add(k)
   const parent=parentTile(cell,zoom,tiles)
   // At a cached campus show the surround from the nearest local parent.
   // Closer zooms still request native GSI detail when it is available.
   let file=!tiles.has(k)&&parent&&parent.scale<=4?parent.key:k
   let keep=false
   try{
     let texture:T.Texture
     try{texture=await acquire(file)}catch{
       if(!parent||file===parent.key||!desired.has(k))throw Error("Missing imagery")
       release(file)
       file=parent.key
       texture=await acquire(file)
     }
     if(!desired.has(k))return
     const g=new T.PlaneGeometry(size,size,24,24).rotateX(-Math.PI/2)
     g.translate((i+.5)*size-originX,0,(j+.5)*size-originZ)
     drape(g)
     if(parent&&file!==k){
        const f=parent.scale
        const uv=g.attributes.uv
        for(let p=0;p<uv.count;p++)
           uv.setXY(p,(uv.getX(p)+(i%f))/f,1-(1+(j%f)-uv.getY(p))/f)
     }
     const mesh=new T.Mesh(g,new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,side:T.DoubleSide}))
     mesh.renderOrder=-1
     live.set(k,{mesh,file,substitute:file!==k})
     view.add(mesh)
     keep=true
   }catch{
     if(desired.has(k))failed.add(k)
   }finally{
     if(!keep)release(file)
     loading.delete(k)
     redraw()
   }
 }
 return(on:boolean,x:number,z:number,span:number,moving:boolean,cam:T.Camera,terrainVersion:number)=>{
   if(!on&&!view.visible&&label.hidden)return
   view.visible=on&&span<=128
   label.hidden=!on
   if(!view.visible){
      buildings(false,x,z,span)
      label.dataset.roofs=label.dataset.tiles=label.dataset.missing=label.dataset.wanted="0"
      label.dataset.ready="false"
      if(on)label.textContent="拡大すると航空写真を表示"
      desired.clear();failed.clear()
      for(const [k,m] of live)discard(k,m)
      plan=undefined
      return
   }
   if(moving){label.dataset.ready="false";return}
   const key=cam.projectionMatrix.elements.join(",")+":"+cam.matrixWorldInverse.elements.join(",")
   if(!plan||key!==last||revision!==terrainVersion){
      const zoom=span<=8.6?18:T.MathUtils.clamp(Math.floor(11+Math.log2(256*(inNahaCore(x,z)?5:3.3)/span)),14,18)
      last=key
      plan=coverage(cam,x,z,span,zoom,height(x,z))
      desired=new Set(plan.wanted.map(a=>a.k))
      for(const [k,m] of live){
        if(!desired.has(k))discard(k,m)
        else if(revision!==terrainVersion)drape(m.mesh.geometry)
      }
      for(const k of failed)if(!desired.has(k))failed.delete(k)
      revision=terrainVersion
   }
   for(const cell of plan.wanted){
     if(loading.size>=4)break
     if(!live.has(cell.k)&&!loading.has(cell.k)&&!failed.has(cell.k))void load(cell,plan)
   }
   const roofCount=buildings(live.size>0&&span<=42,x,z,span)
   const ready=live.size+failed.size===desired.size
   label.dataset.roofs=String(roofCount)
   label.dataset.tiles=String(live.size)
   label.dataset.wanted=String(desired.size)
   label.dataset.missing=String(failed.size)
   label.dataset.ready=String(ready)
   label.dataset.level=String(plan.zoom)
   label.textContent=(live.size?"航空写真 © 国土地理院"+(
     failed.size||plan.clipped?"・一部欠測":
     Array.from(live.values()).some(t=>t.substitute)?"・縮尺調整":""
   ):ready?"写真を取得できません":"国土地理院の航空写真を読込中")+(roofCount?" · PLATEAU":"")
 }
}
