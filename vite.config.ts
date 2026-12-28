import {defineConfig} from 'vite'
export default defineConfig({
 build:{rollupOptions:{input:["index.html","drive.html"],output:{
   manualChunks(id){
     if(id.endsWith("/three/build/three.core.js"))return 'spatial'
     if(id.endsWith("/three/build/three.module.js"))return 'webgl'
   }
 }}}
})
