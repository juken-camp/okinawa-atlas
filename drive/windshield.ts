import * as T from "three";

// An optical pass on the inside of the windscreen. Each bead is a small
// convex lens sampling the street just rendered, before any DOM labels,
// controls, dashboard or dial. No readback to JS or second city pass.
const beads = 610;

export function wetGlass() {
  const pane = new T.InstancedBufferGeometry();
  pane.setAttribute(
    "position",
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  pane.setIndex([0, 1, 2, 2, 3, 0]);
  pane.instanceCount = beads;

  // Irregular beads mostly beyond the swept part of the pane. Reserve
  // space around the vanishing point and the approaching traffic.
  const sizes = new Float32Array(beads * 4);
  let state = 974136;
  const random = () =>
    (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < beads; i++) {
    const x = random();
    const y = 0.22 + random() * 0.8;
    const radius = 0.0013 + 0.0065 * random() ** 3;
    sizes.set([x, y, radius, random()], i * 4);
  }
  pane.setAttribute("bead", new T.InstancedBufferAttribute(sizes, 4));

  const frame = new T.FramebufferTexture(1, 1);
  frame.minFilter = frame.magFilter = T.LinearFilter;
  const view = new T.Vector2();
  const uniforms = {
    street: { value: frame },
    size: { value: view },
    moisture: { value: 0 },
    seconds: { value: 0 },
  };
  const glass = new T.ShaderMaterial({
    name: "Windscreen rain",
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    uniforms,
    vertexShader: `
      attribute vec4 bead;
      uniform vec2 size;
      uniform float moisture, seconds;
      varying vec2 local;
      varying vec3 lens;
      void main() {
        float scale=min(size.x,size.y);
        float seed=bead.w;
        // Surface tension holds small drops still. A few heavy beads
        // collect, slowly run down the glass, and leave the frame.
        float phase=fract(seed*5.21+seconds*(.05+.06*seed));
        float slide=smoothstep(.0047,.007,bead.z)*step(.707,seed);
        float run=slide*smoothstep(.23,.92,phase);
        vec2 centre=bead.xy+vec2(.006*sin(phase*11.+seed),-.125)*run*scale/size;
        float wetEdge=smoothstep(.324,.488,length((centre-vec2(.495,.434))*vec2(1.06,1.04)));
        float amp=mix(.18,1.,wetEdge)*smoothstep(.11,.235,distance(centre,vec2(.5,.51)));
        float weight=moisture*amp*(1.-slide+slide*smoothstep(.01,.16,phase)*(1.-smoothstep(.85,.99,phase)));
        float radius=max(1.,scale*bead.z);
        vec2 shape=vec2(.93+.12*seed,1.+.19*seed+.63*run);
        local=position.xy*1.17;
        lens=vec3(radius,seed,weight);
        gl_Position=vec4((centre+local*radius*shape/size)*2.-1.,0.,1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D street;
      uniform vec2 size;
      varying vec2 local;
      varying vec3 lens;
      void main() {
        vec2 p=local;
        p.x*=1.+.12*p.y+.08*(lens.y-.5);
        p.x+=p.y*p.y*(lens.y-.5)*.29;
        float r=length(p);
        float soft=clamp(.87/lens.x,.15,.56);
        float alpha=1.-smoothstep(.92-soft,1.13,r);
        vec2 uv=gl_FragCoord.xy/size;
        // Near focus is deliberately soft. The rounded cap inverts a
        // patch of the scene, with darker upper and brighter lower edges.
        vec2 scale=min(size.x,size.y)/size;
        vec2 bent=uv-p*(.085+.12*r*r)*scale;
        vec2 blur=vec2(.018,.013)*scale;
        vec3 scene=texture2D(street,bent).rgb;
        scene+=texture2D(street,bent+blur).rgb;
        scene+=texture2D(street,bent-blur).rgb;
        float rim=smoothstep(.46,.94,r);
        vec3 shade=scene*(1./3.)*(1.-(.52+.35*p.y)*rim);
        float catchLight=1.-smoothstep(.06,.47,distance(p,vec2(-.28,.48)));
        float caustic=smoothstep(.28,.86,-p.y)*(1.-rim*.54);
        shade+=vec3(.91,.949,1.)*(catchLight*.57+caustic*.42);
        // Both the copy and the destination are already display-referred.
        gl_FragColor=vec4(shade,alpha*lens.z*(.34+.31*smoothstep(1.,3.4,lens.x)));
      }
    `,
  });
  const mesh = new T.Mesh(pane, glass);
  mesh.renderOrder = 500;
  mesh.layers.enable(1);
  mesh.frustumCulled = false;
  mesh.visible = false;
  let configured = false;
  mesh.onBeforeRender = (renderer) => {
    if (!configured) {
      configured = true;
      // Opaque WebKit canvases expose RGB, not RGBA. copyTexSubImage2D
      // cannot synthesize an alpha channel. Keep the same explicit RGB8
      // storage on every resize without querying GL during playback.
      if (renderer.getContext().getContextAttributes()?.alpha === false) {
        frame.format = T.RGBFormat;
        frame.internalFormat = "RGB8";
      }
    }
    renderer.getDrawingBufferSize(view);
    if (frame.image.width !== view.x || frame.image.height !== view.y) {
      frame.dispose();
      frame.image.width = view.x;
      frame.image.height = view.y;
      frame.needsUpdate = true;
    }
    renderer.copyFramebufferToTexture(frame);
  };
  function update(amount: number, dt: number) {
    mesh.visible = amount > 0.003;
    uniforms.moisture.value = amount;
    if (mesh.visible) uniforms.seconds.value += dt;
  }
  function dispose() {
    frame.dispose();
    pane.dispose();
    glass.dispose();
  }
  return { mesh, update, dispose };
}
