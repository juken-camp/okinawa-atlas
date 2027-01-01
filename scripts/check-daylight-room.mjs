// Verify the physical shader's Float32 path from a packed elevation
// to the fragment mask. Optional file: the actual six-float triangles
// (three new codes, three original) collected by the offline city audit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { roomShading } from "../drive/room-light.ts";

const s = readFileSync(new URL("../drive/streets.ts", import.meta.url), "utf8");
function part(start, end) {
  const i = s.indexOf(start), j = s.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return s.slice(i, j);
}
const vertex = part("elevationID=elevationUV.z<", "eyePos=(");
const grain = part("vNormalMapUv=elevationUV.z<", ";") + ";";
const gate = part("bool officePane=elevationID>=", "vec3 minerals=");
const ids = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : [];
const surveyed = ids.length;
for (let key = 0; key < 127; key++) {
  for (const layout of [0, 2, 3]) {
    const code = layout * 262144 + (4 + 8 * (key % 63)) * 512 + key * 4 + key % 2;
    const marked = code + 4194304;
    ids.push([marked, marked, marked, code, code, code]);
    ids.push(Array(6).fill(code));
  }
}
for (const code of [-98, -61, -59, -49, -1, 0, 2097152, 3155411, 4194303])
  ids.push(Array(6).fill(code));
for (const z of [-61, -114, -720])
  ids.push([z - 60 / 128, z + 0.093, z + 60 / 128, z - 60 / 128, z + 0.093, z + 60 / 128]);
assert.ok(ids.length < 16384);
const chrome = process.env.ENGINE === "chromium";
const browser = await (chrome ? chromium : webkit).launch({
  timeout: 180000,
  executablePath: chrome ? process.env.CHROME || "/usr/bin/chromium" : webkit.executablePath(),
  args: chrome ? ["--enable-unsafe-swiftshader"] : [],
});
try {
  const page = await browser.newPage({ offline: true });
  const report = await page.evaluate(({ ids, vertex, grain, gate, roomShading }) => {
    function require(value, message) {
      if (!value) throw Error(message);
    }
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 8 * Math.ceil(ids.length / 64);
    const gl = canvas.getContext("webgl2", { antialias: false });
    require(gl, "WebGL2");
    const prog = gl.createProgram();
    function attach(kind, code) {
      const sh = gl.createShader(kind);
      gl.shaderSource(sh, code);
      gl.compileShader(sh);
      require(gl.getShaderParameter(sh, gl.COMPILE_STATUS), gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    attach(gl.VERTEX_SHADER, `#version 300 es
      precision highp float;
      layout(location=0) in vec2 codes;
      flat out float elevationID, reference, marker;
      out vec3 wallCoord;
      out vec2 vNormalMapUv, originalNormal;
      out float grade;
      void main() {
        int i=gl_VertexID/3, corner=gl_VertexID%3;
        vec2 q=corner==0?vec2(0.,0.):corner==1?vec2(1.,0.):vec2(0.,1.);
        vec2 cell=vec2(i%64,i/64);
        float w=corner==0?.72:corner==1?1.34:.96;
        gl_Position=vec4((2.*(cell+q)/vec2(64.,${canvas.height / 8}.)-1.)*w,0.,w);
        vec3 elevationUV=vec3(q,codes.x);
        ${vertex}
        ${grain}
        reference=codes.y< -60.5?floor(codes.y+.5):codes.y;
        marker=codes.x!=codes.y?1.:0.;
        grade=(codes.y-reference)*128.;
        elevationUV.z=codes.y;
        ${grain.replaceAll("vNormalMapUv", "originalNormal")}
      }`);
    attach(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      flat in float elevationID, reference, marker;
      in vec3 wallCoord;
      in vec2 vNormalMapUv, originalNormal;
      in float grade;
      out vec4 outColor;
      struct ReflectedLight { vec3 indirectDiffuse; };
      void main() {
        ${gate}
        bool id=facade.z==reference && officePane==(marker>.5);
        bool normal=length(vNormalMapUv-originalNormal)<.00002;
        bool subcode=abs(grade-wallCoord.z)<.0002;
        // A small known room for each code. Include an opaque surface,
        // a door, night and uncovered glass within the same triangle.
        float sampleId=mod(floor(gl_FragCoord.x),4.);
        float night=sampleId==0.?1.:0.;
        float hasEntry=sampleId==1.?1.:0.;
        float pane=sampleId==2.?0.:1.;
        float evening=night, rainGloss=0., shadeID=.44, seed=.28;
        float footprint=.02, depth=.81, ceiling=0., side=0.;
        float covered=0., fabricID=.36, fresnel=.19, nearby=1.;
        float roomLight=1., panel=1., fold=.25;
        vec2 roomUV=vec2(.5,.62), drift=vec2(.05,.17);
        vec2 projected=roomUV+drift*.032, hit=roomUV+drift*depth;
        vec3 room=vec3(.15), totalEmissiveRadiance=vec3(0.);
        ReflectedLight reflectedLight=ReflectedLight(vec3(0.));
        vec3 fabric=vec3(.24), tint=vec3(1.);
        bool curtain=true;
        ${roomShading}
        bool day=marker>.5 && sampleId==3.;
        float sky=reflectedLight.indirectDiffuse.g;
        bool lit=(day ? sky>.002 : sky==0.) && totalEmissiveRadiance.g==0.;
        outColor=vec4(float(id),float(normal),float(subcode),float(lit));
      }`);
    gl.linkProgram(prog);
    require(gl.getProgramParameter(prog, gl.LINK_STATUS), gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const data = new Float32Array(ids.length * 6);
    ids.forEach((row, i) => {
      for (let j=0; j<3; j++) {
        data[6*i+2*j] = row[j];
        data[6*i+2*j+1] = row[j+3];
      }
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.enableVertexAttribArray(0);
    gl.disable(gl.DITHER);
    gl.drawArrays(gl.TRIANGLES, 0, ids.length * 3);
    const raw = new Uint8Array(4 * canvas.width * canvas.height);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    require(!gl.getError(), "readback");
    let checked = 0;
    for (let i=0; i<ids.length; i++) {
      const at=8*(i%64)+8*canvas.width*Math.floor(i/64);
      for (let y=0; y<7; y++) for(let x=0; x+y<7; x++) {
        const j=4*(at+y*canvas.width+x);
        if(raw[j]!==255 || raw[j+1]!==255 || raw[j+2]!==255 || raw[j+3]!==255)
          throw Error("Code / normal / grade / daylight at "+ids[i]+" = "+raw.slice(j,j+4));
        checked++;
      }
    }
    return { triangles: ids.length, checked };
  }, { ids, vertex, grain, gate, roomShading });
  console.log(chrome ? "Chromium" : "WebKit", { surveyed, ...report });
} finally {
  await browser.close();
}
