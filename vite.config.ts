import {defineConfig} from 'vite'
export default defineConfig({
 build:{rollupOptions:{input:["index.html","drive.html"],output:{
   manualChunks(id){
     if(id.endsWith("/drive/structure-uses.json") || id.endsWith("/drive/work-material.ts"))return 'structures'
     if(id.endsWith("/three/build/three.core.js"))return 'spatial'
     if(id.endsWith("/three/build/three.module.js"))return 'webgl'
   }
 }}}
})
