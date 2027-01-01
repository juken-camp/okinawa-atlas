// Isolated browser check of the live service glass shader. No site, route,
// external textures or network. Fixed wall lighting isolates shelf parallax
// from reflections on the outer glass.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { displayPane, roomFor, serviceRoom, storeInterior } from "../drive/shop-interior.ts";
import { storeKinds } from "../drive/store-survey.ts";

const kinds = ["shops","barber","bank","post","dive","gift","flower","dry"];
assert.deepEqual(storeKinds.filter(k => !roomFor(k)).sort(), [...kinds].sort());
for (const k of storeKinds) {
  const codes = new Set();
  for (let id = 0; id < 64; id++) {
    const n = serviceRoom(k, id << 19);
    codes.add(n);
    if (roomFor(k)) assert.equal(n, 0);
    else assert.equal(Math.floor(-Math.fround(n)), kinds.indexOf(k) + 1);
  }
  assert.equal(codes.size, roomFor(k) ? 1 : 64);
}
const src = readFileSync(new URL("../drive/store-signs.ts", import.meta.url), "utf8")
  .split("export function shopGlass(")[1];
assert(src.includes("+ storeInterior,"));
const fragments = ["map_fragment","roughnessmap_fragment","emissivemap_fragment"].map(name => {
  const tag = "#include <" + name + ">";
  const block = src.split('"' + tag + '",')[1].split(String.fromCharCode(96))[1];
  return block.replace(tag, "").replace("$" + "{reflectedStreet}", "vec3 outdoor=reflection*probe;");
});
const bytes = readFileSync(new URL("../public/entrances.webp", import.meta.url));
const panes = kinds.map(k => [11, 47].map(id => {
  const v = [];
  for (const sign of [-1, 1]) {
    const a = sign * .968, b = sign * 3.6;
    const n = serviceRoom(k, id << 19);
    displayPane(v, Math.min(a,b), Math.max(a,b), 2.2, 3.6, false, n);
    displayPane(v, Math.min(0,a), Math.max(0,a), 2.2, 3.6, true, n);
  }
  assert.equal(v.length, 96);
  return v;
}));
const chrome = process.env.ENGINE === "chromium";
const browser = await (chrome ? chromium : webkit).launch(chrome
  ? { timeout: 520000, executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--enable-unsafe-swiftshader"] }
  : { timeout: 520000, executablePath: webkit.executablePath() });
try {
  const page = await browser.newPage({ offline: true });
  const result = await page.evaluate(async ({ atlas, interior, fragments, panes }) => {
    const c = document.createElement("canvas");
    const w = 120, h = 36, columns = 8;
    c.width = w * columns;
    c.height = h * panes.length;
    const gl = c.getContext("webgl2", { antialias: false });
    if (!gl) throw Error("WebGL2 unavailable");
    const img = new Image();
    img.src = "data:image/webp;base64," + atlas;
    await img.decode();
    if (img.width !== 1254 || img.height !== 1254) throw Error("door atlas layout");
    gl.disable(gl.DITHER);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const p = gl.createProgram();
    function compile(type, lines) {
      const s = gl.createShader(type);
      gl.shaderSource(s, ["#version 300 es","precision highp float;", ...lines].join("\n"));
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    compile(gl.VERTEX_SHADER, [
      "layout(location=0) in vec4 v; uniform vec3 eye;",
      "out vec4 storePos; out vec2 vMapUv; out vec3 vViewPosition;",
      "void main(){ gl_Position=vec4(v.x/abs(v.z),2.*(v.y-.035)/2.165-1.,0.,1.);",
      "storePos=v; vMapUv=v.xy*vec2(.1,.081)+vec2(.5,.768);",
      "vViewPosition=eye-vec3(v.xy,v.z<0.?-.069:0.); }",
    ]);
    compile(gl.FRAGMENT_SHADER, [
      "#define texture2D texture","#define varying in",
      "uniform sampler2D map,glazing;uniform vec3 daylight; uniform float rain,afterDark,probe;uniform bool mask;",
      "in vec2 vMapUv;in vec3 vViewPosition;out vec4 value;const mat4 viewMatrix=mat4(1.);",
      "vec3 inverseTransformDirection(vec3 a,mat4 m){return normalize(a);}",
      "vec3 glassClouds(sampler2D s,vec3 ray,float x){return vec3(.16,.21,.232);}",
      interior,
      "void main(){vec4 diffuseColor=vec4(1.);vec3 normal=vec3(0.,0.,1.);float roughnessFactor=.57;vec3 totalEmissiveRadiance=vec3(0.);",
      ...fragments,
      "vec3 rgb=diffuseColor.rgb*mix(.35,.07,afterDark)+totalEmissiveRadiance;",
      "if(any(isnan(rgb))||any(isinf(rgb))||any(lessThan(rgb,vec3(0.))))value=vec4(0.);",
      "else value=vec4(mask?vec3(shopWindow,roughnessFactor,0.):sqrt(rgb),1.);}",
    ]);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);
    const loc = name => gl.getUniformLocation(p, name);
    panes.forEach((samples, i) => {
      for (let j = 0; j < columns; j++) {
        gl.viewport(j*w, i*h, w, h);
        gl.uniform3f(loc("eye"), j===1 ? .58 : j===5 ? 2.3 : j===7 ? -15 : 0, 1.51, j===7 ? .36 : 5.8);
        gl.uniform3fv(loc("daylight"), j===2 ? [.22,.31,.49] : [1,1,1]);
        gl.uniform1f(loc("afterDark"), +(j===2));
        gl.uniform1f(loc("probe"), +(j!==6));
        gl.uniform1f(loc("rain"), +(j===7));
        gl.uniform1i(loc("mask"), +(j===4 || j===5));
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(samples[+(j===3)]), gl.STREAM_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, 24);
      }
    });
    const bytes = new Uint8Array(c.width*c.height*4);
    gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    if (gl.getError() !== gl.NO_ERROR) throw Error("GL readback");
    return panes.map((_, i) => {
      let move=0, seed=0, night=0, film=0, reflect=0, clipped=0;
      for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
        const base = 4*((i*h+y)*c.width+x);
        for (let n=0; n<columns; n++)
          if (bytes[base+n*4*w+3] !== 255) throw Error("invalid radiance at " + [i,n,x,y]);
        for (let ch=0; ch<3; ch++) {
          const byte = n => bytes[base+n*4*w+ch];
          move += Math.abs(byte(1)-byte(0));
          seed += Math.abs(byte(3)-byte(0));
          night += Math.abs(byte(2)-byte(0));
          reflect += byte(0)-byte(6);
          film += Math.abs(byte(4)-byte(5));
          clipped += +(byte(2)===255 || byte(0)===255);
        }
      }
      return [move,seed,night,reflect,film,clipped].map(t => t/(w*h*3));
    });
  }, { atlas: bytes.toString("base64"), interior: storeInterior, fragments, panes });
  result.forEach(([move,seed,night,reflect,film,clip], i) => {
    assert(move > .5 && seed > .15 && night > 3 && reflect > 5, kinds[i]+" missing room, light or view response");
    assert(film < .04 && clip < .002, kinds[i]+" unstable glazing or clipped highlights");
  });
  console.log(chrome ? "Chromium" : "WebKit", result.length, "registered service kinds");
} finally {
  await browser.close();
}
