// Compare the actual road vertex hook with a double precision reference.
// Synthetic ordinary meshes share a material, change their origin and
// receive a fresh model-view matrix for every draw, as Three would.
import assert from "node:assert/strict";
import { webkit, chromium } from "playwright";
import {
  MeshStandardMaterial,
  PerspectiveCamera,
  Vector2,
  Vector3,
} from "three";
import { asphaltFrame } from "../../drive/roads/asphalt.ts";

const camera = new PerspectiveCamera(62, 393 / 852, 0.001, 25);
const m = new MeshStandardMaterial();
const shader = {
  uniforms: {},
  vertexShader: `
    uniform vec3 position;
    uniform mat4 modelViewMatrix, projectionMatrix;
    out vec4 clip;
    void main() {
      vec3 transformed = position;
      #include <project_vertex>
      clip = gl_Position;
    }`,
};
asphaltFrame(m)(shader);
const probes = [];
for (const [x, z] of [
  [-5550, 3355],
  [-385, 2110],
  [0, 0],
]) {
  const g = { userData: x ? { asphaltOrigin: new Vector2(x, z) } : {} };
  for (let i = 0; i < 12; i++) {
    const p = new Vector3(x + 1 / 32, 0, z - 1 / 16);
    camera.position.set(x + i / 457, 0.021, z + 0.009);
    camera.lookAt(x + 0.01, 0, z - 0.16);
    camera.updateMatrixWorld();
    const modelViewMatrix = camera.matrixWorldInverse;
    m.onBeforeRender(null, null, camera, g, { modelViewMatrix });
    const { blockEye, blockOrigin } = shader.uniforms;
    assert.deepEqual(blockOrigin.value.toArray(), [x, z]);
    probes.push({
      origin: blockOrigin.value.toArray(),
      eye: blockEye.value.toArray(),
      position: p.toArray(),
      view: modelViewMatrix.toArray(),
      expected: p.project(camera).toArray(),
    });
  }
}
const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: webkit.executablePath() })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
    });
try {
  const page = await browser.newPage();
  const error = await page.evaluate(
    ({ probes, vertex, projection }) => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const program = gl.createProgram();
      function attach(kind, text) {
        const s = gl.createShader(kind);
        gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + text);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
          throw Error(gl.getShaderInfoLog(s));
        gl.attachShader(program, s);
      }
      attach(gl.VERTEX_SHADER, vertex);
      attach(gl.FRAGMENT_SHADER, "out vec4 col;void main(){col=vec4(1.);}");
      gl.transformFeedbackVaryings(program, ["clip"], gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      const loc = (name) => gl.getUniformLocation(program, name);
      gl.uniformMatrix4fv(loc("projectionMatrix"), false, projection);
      const target = gl.TRANSFORM_FEEDBACK_BUFFER;
      const clip = new Float32Array(4);
      const dest = gl.createBuffer();
      gl.bindBuffer(target, dest);
      gl.bufferData(target, clip.byteLength, gl.STREAM_READ);
      gl.bindBufferBase(target, 0, dest);
      gl.enable(gl.RASTERIZER_DISCARD);
      return probes.map(({ origin, eye, position, view, expected }) => {
        gl.uniform2fv(loc("blockOrigin"), origin);
        gl.uniform3fv(loc("blockEye"), eye);
        gl.uniform3fv(loc("position"), position);
        gl.uniformMatrix4fv(loc("modelViewMatrix"), false, view);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, 1);
        gl.endTransformFeedback();
        gl.getBufferSubData(target, 0, clip);
        if (gl.getError() || gl.isContextLost()) throw Error("WebGL2");
        return Math.hypot(
          ((clip[0] / clip[3] - expected[0]) * 393) / 2,
          ((clip[1] / clip[3] - expected[1]) * 852) / 2,
        );
      });
    },
    {
      probes,
      vertex: shader.vertexShader,
      projection: camera.projectionMatrix.toArray(),
    },
  );
  const max = Math.max(...error);
  console.log({ samples: probes.length, maxPixels: max });
  assert.ok(max < 0.01);
} finally {
  await browser.close();
}
