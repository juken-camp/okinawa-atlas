import {coverage,originX,originZ} from "../aerial-tiles.ts"
import {PerspectiveCamera,OrthographicCamera} from "three"
import {catalog} from "../catalog.ts"
import {pathToFileURL} from "node:url"

// Match the default school view, north-up reset, top-down and tilt controls.
// Also used by verify.mjs, which independently casts rays into the terrain.
export function* schoolViews(s){
  const x=(s.lon+180)/360*524288-originX,z=(1-Math.asinh(Math.tan(s.lat*Math.PI/180))/Math.PI)*262144-originZ
  const core=x>=-425&&x<=-398&&z>=342&&z<=356
  const y=s.height/69
  for(const aspect of [.49,1,1.37,2.15])for(const pitch of [core?.76:1.18,.68,Math.PI/2]){
    const span=Math.max(12*Math.max(aspect,1),core?19:36)
    const extent=span/Math.max(aspect,1)
    const distance=extent*1.86/Math.max(.001,Math.cos(pitch))
    for (const yaw of [-.42,0]){
    const cam=pitch===Math.PI/2?new OrthographicCamera(-extent*aspect/2,extent*aspect/2,extent/2,-extent/2,1,20000):new PerspectiveCamera(2*Math.atan(extent/(2*distance))*180/Math.PI,aspect,distance*.08,distance*6+200)
    const radius=pitch===Math.PI/2?9000:distance
    cam.position.set(x+radius*Math.sin(yaw)*Math.cos(pitch),y+radius*Math.sin(pitch),z+radius*Math.cos(yaw)*Math.cos(pitch))
    cam.up.set(-Math.sin(yaw)*Math.sin(pitch),Math.cos(pitch),-Math.cos(yaw)*Math.sin(pitch))
    cam.lookAt(x,y,z)
    cam.updateMatrixWorld()
    const prefer=Math.min(18,Math.max(14,Math.floor(11+Math.log2(256*(core?5:3.3)/span))))

    yield {cam,aspect,pitch,y,plan:coverage(cam,x,z,span,prefer,y)}
   }
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const keys=new Set()
 for(const s of catalog) for(const {plan} of schoolViews(s))
  for(const cell of plan.wanted)keys.add(cell.k)
 console.log(JSON.stringify([...keys].sort()))
}
