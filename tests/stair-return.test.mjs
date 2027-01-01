import {test} from "node:test";
import assert from "node:assert/strict";
import {appearance, combine} from "../drive/frontage.ts";
import {elevation} from "../drive/elevations.ts";
import {unitSite} from "../drive/gallery-plan.ts";
import {lowWindows} from "../drive/window-wash.ts";
import {frontageGrid,wallGrid} from "../drive/reflection-grid.ts";

const side = (height=13.4, depth=29) => [height,0,0,36,0,36,depth,0,22];
const metres=69/128;
const column = ({id,role}) => role===0 ? (id>>12)&63 : 0;
function office(b=side(),use=0,edge=0,school=false){
 const code=(edge+1)*8+use;
 if(school)combine([], [0,[b],[code],[],1]);
 else combine([b],[1,[],[code],[]]);
 return b;
}

test("推定の階段室は広い側面の１列だけ。正面と住宅、店舗、学校、工業、狭い壁を除く",()=>{
 for(const b of [office(side(),1),office(side(),2),office(side(),3),office(side(),4),
   office(side(),0,-1),office(side(),0,0,true),office(side(3.4)),office([12,0,0,45,0,42,12,0,12])]){
   assert.equal(appearance(b,0).stair,0);
 }
 const b=office(), f=appearance(b,0);
 assert.equal(f.stair,-2);
 assert.equal(column(elevation(f,0,0,36*metres,b[0])),0);
 assert.equal(column(elevation(f,0,3,22*metres,b[0])),0);
 const long=office(side(54));
 assert(!column(elevation(appearance(long,0),0,1,29*metres,long[0])));
 const two=office([13.4,0,0,36,0,36,17,0,16]);
 const seed=6<<16;
 assert(!column(elevation(appearance(two,seed),seed,1,17*metres,two[0])));
});

test("白い壁の室外機と配管を分断せず、反射用IDと取付位置を保持する",()=>{
 const b=office(), width=29*metres, grid=wallGrid();
 const ring=Array.from({length:4},(_,j)=>({x:b[1+2*j]*metres,y:b[2+2*j]*metres}));
 const choices=new Set();
 for(let i=0;i<127;i++){
   const seed=i<<6,style=appearance(b,seed);
   const wall=elevation(style,seed,1,width,b[0]);
   const old=elevation({...style,stair:0},seed,1,width,b[0]);
   const index=column(wall)-1;
   choices.add(index);
   const strip=Math.floor(index/3);
   const key=Math.fround(i*Math.fround(.618034))%1;
   const flip=(strip*113+Math.floor(key*256)*47)%256>=128;
   assert.equal(flip?2-index%3:index%3,2);
   assert.deepEqual({...wall,id:wall.id-(index+1)*4096},old);
   assert.equal(Math.fround(wall.id+4194304),wall.id+4194304);
   const unit=w=>unitSite(style,w,seed,width,b[0],0,1,0);
   assert.deepEqual(unit(wall),unit(old));
   if(unit(wall))assert(unit(wall).y+.61<b[0]/wall.stories);
   grid.reset();grid.add({ring,style,seed,height:b[0],floor:0,rise:0,sign:1},0);
   assert.equal(grid.data[frontageGrid**2*4+8+7],wall.id);
 }
 assert.deepEqual([...choices].sort(),[3,5]);
});

test("階段室は２階の照り返しに出ず、１階と隣の部屋の発光は維持する",()=>{
 const b=office(),width=29*metres;
 const ring=Array.from({length:4},(_,j)=>({x:b[1+2*j]*metres,y:b[2+2*j]*metres}));
 let changed=0;
 for(let i=0;i<127;i++){
   const seed=i<<6,style=appearance(b,seed);
   const wall=elevation(style,seed,1,width,b[0]);
   const z=(column(wall)-.5)*width/(3*wall.span);
   const lamps=s=>lowWindows({x:0,z:0,buildings:[{ring,seed,style:s,height:b[0],floor:0,rise:0,sign:1}]});
   const previous=lamps({...style,stair:0});
   const expected=previous.filter(p=>!(p.nx===1 && p.y>b[0]/wall.stories && Math.abs(p.z-z)<1e-7));
   changed+=previous.length-expected.length;
   assert.deepEqual(lamps(style),expected);
 }
 assert(changed>0&&changed<127);
});
