// The 3D room: turntable, table, fireplace. One unit is 10 cm. The table top is y = 0.
import * as T from './lib/three.js';

const V = (x, y, z) => new T.Vector3(x, y, z);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const DECK_H = 0.62, REC_Y = DECK_H + 0.27, REC_R = 1.5;
const SPIN = V(-0.534, REC_Y, 0), PIVOT = V(1.7, REC_Y + 0.24, -1.02), ARM_L = 2.52;
const HEARTH = -4.2, FIRE_Z = -12.6;
const HOME = { eye: V(-0.95, 7.2, 7.3), look: V(-0.95, 0.35, -1.5) };

export async function createScene(canvas) {
  const gl = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = T.PCFShadowMap;
  const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const scene = new T.Scene();
  scene.background = new T.Color('#0a0503');
  const cam = new T.PerspectiveCamera(44, 1, 0.5, 60);
  const loader = new T.TextureLoader();

  const names = ['walnut', 'table', 'table_n', 'table_rough', 'brick', 'brick_n', 'char', 'char_n', 'ember', 'grain'];
  const tex = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await loader.loadAsync(`textures/${n}.jpg`)])));
  for (const [n, t] of Object.entries(tex)) {
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = aniso;
    if (['walnut', 'table', 'brick', 'char'].includes(n)) t.colorSpace = T.SRGBColorSpace;
  }
  const rep = (t, x, y, ox = 0, oy = 0) => { const c = t.clone(); c.repeat.set(x, y); c.offset.set(ox, oy); return c; };

  /* ----- materials ----- */
  const std = (o) => new T.MeshStandardMaterial(o);
  const metal = std({ color: '#d6d0c6', metalness: 1, roughness: 0.24 });
  const satin = std({ color: '#bdb6aa', metalness: 1, roughness: 0.42 });
  const brass = std({ color: '#d0a052', metalness: 1, roughness: 0.27 });
  const black = std({ color: '#131110', roughness: 0.42, metalness: 0.2 });
  const rubber = std({ color: '#171412', roughness: 0.92, normalMap: rep(tex.grain, 2, 2), normalScale: new T.Vector2(0.4, 0.4) });

  const add = (parent, geo, mat, x = 0, y = 0, z = 0, cast = true) => {
    const m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const cyl = (r1, r2, h, seg = 64) => new T.CylinderGeometry(r1, r2, h, seg);
  const lathe = (pts, seg = 96) => new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), seg);

  /* ----- reflections: a tiny lit room baked into an environment map ----- */
  {
    const env = new T.Scene();
    const box = (w, h, d, x, y, z, c, k = 1) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide }));
      m.position.set(x, y, z);
      env.add(m);
    };
    box(30, 16, 30, 0, 4, 0, '#1d1009');
    box(30, 0.1, 30, 0, -3.8, 0, '#2c190e');
    box(22, 0.1, 22, 0, 11.6, 0, '#6b5240', 1.6);
    box(6, 4, 0.2, 0, -0.5, -13, '#ff6a18', 9);
    box(3, 2, 0.2, 0, -1.4, -12.8, '#ffc36a', 16);
    box(3.4, 0.2, 3.4, -8, 10, 3, '#ffc78a', 16);
    box(0.2, 7, 4, 14.5, 4, 2, '#5f7fb4', 1.1);
    box(5, 0.2, 1.2, 4, 11, 4, '#ffb671', 6);
    const pm = new T.PMREMGenerator(gl);
    scene.environment = pm.fromScene(env, 0.02).texture;
    pm.dispose();
  }

  /* ----- lights ----- */
  const lamp = new T.SpotLight('#ffdcb8', 1350, 40, 0.5, 0.75, 2);
  lamp.position.set(-7.5, 11, 4.6);
  lamp.target.position.set(0.9, 0, -0.6);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.camera.near = 4; lamp.shadow.camera.far = 26;
  lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.015; lamp.shadow.radius = 5;
  const glow = new T.SpotLight('#ffa866', 900, 40, 0.62, 0.8, 2);   // firelight reaching the table
  glow.position.set(0, 1.6, FIRE_Z + 2.4);
  glow.target.position.set(-0.4, 0, 0);
  glow.castShadow = true;
  glow.shadow.mapSize.set(1024, 1024);
  glow.shadow.camera.near = 3; glow.shadow.camera.far = 24;
  glow.shadow.bias = -0.0006; glow.shadow.normalBias = 0.02; glow.shadow.radius = 6;
  const inside = new T.PointLight('#ff8a3c', 60, 9, 2);               // the brick inside the firebox
  inside.position.set(0, HEARTH + 1.5, FIRE_Z + 0.4);
  const spill = new T.PointLight('#ff9350', 130, 15, 2);              // hearth, floor and surround
  spill.position.set(0, HEARTH + 1.7, FIRE_Z + 3);
  const wallWash = new T.PointLight('#ffb070', 70, 14, 2);
  wallWash.position.set(-6.5, 3.5, FIRE_Z + 4.5);
  scene.add(lamp, lamp.target, glow, glow.target, inside, spill, wallWash);

  /* ----- table and room ----- */
  const tableMat = new T.MeshPhysicalMaterial({
    map: rep(tex.table, 1.1, 0.8, 0.1, 0.06), normalMap: rep(tex.table_n, 1.1, 0.8, 0.1, 0.06), roughnessMap: rep(tex.table_rough, 1.1, 0.8, 0.1, 0.06),
    color: '#d9d2c8', roughness: 0.72, clearcoat: 0.22, clearcoatRoughness: 0.38,
  });
  const top = add(scene, new T.RoundedBoxGeometry(17, 0.5, 8.4, 4, 0.09), tableMat, 0.2, -0.25, 1.1);
  { // map the board texture straight down on to the top
    const p = top.geometry.attributes.position, uv = top.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 17, 0.5 - p.getZ(i) / 8.4 + p.getY(i) * 0.12);
  }
  const floorMat = std({ map: rep(tex.table, 2.2, 2.4), normalMap: rep(tex.table_n, 2.2, 2.4), color: '#7a5a45', roughness: 0.6 });
  const floor = add(scene, new T.PlaneGeometry(44, 30), floorMat, 0, HEARTH - 0.35, -4, false);
  floor.rotation.x = -Math.PI / 2;

  const brickUV = (g, s = 5.4) => { // world-sized bricks on any box
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
      uv.setXY(i, x / s, (Math.abs(n.getY(i)) > 0.5 ? p.getZ(i) : p.getY(i)) / s);
    }
    return g;
  };
  const brickMat = std({ map: tex.brick, normalMap: tex.brick_n, normalScale: new T.Vector2(1.5, 1.5), roughness: 0.94, color: '#c9a58f' });
  const sootMat = std({ map: tex.brick, normalMap: tex.brick_n, normalScale: new T.Vector2(1.5, 1.5), roughness: 1, color: '#5a4339' });
  const OW = 6.4, OH = 4.3, face = FIRE_Z + 1.5;
  const wall = (w, h, d, x, y, z, m = brickMat) => add(scene, brickUV(new T.BoxGeometry(w, h, d)), m, x, y, z);
  wall(3.2, 14, 1, -OW / 2 - 1.6, HEARTH + 7, face - 0.5);
  wall(3.2, 14, 1, OW / 2 + 1.6, HEARTH + 7, face - 0.5);
  wall(OW, 9.7, 1, 0, HEARTH + OH + 4.85, face - 0.5);
  wall(OW, OH + 1, 0.3, 0, HEARTH + OH / 2, face - 3.4, sootMat);
  for (const s of [-1, 1]) { const w = wall(0.3, OH + 1, 3.2, s * (OW / 2 - 0.1), HEARTH + OH / 2, face - 1.9, sootMat); w.rotation.y = s * -0.14; }
  wall(OW, 0.2, 3.4, 0, HEARTH - 0.1, face - 1.8, sootMat);
  // a course of upright bricks over the opening
  for (let i = 0; i < 13; i++) {
    const g = brickUV(new T.RoundedBoxGeometry(0.47, 1.15, 0.5, 2, 0.05));
    for (let j = 0, uv = g.attributes.uv; j < uv.count; j++) uv.setXY(j, 0.3 + ((i * 0.37) % 1) * 0.05 + uv.getY(j) * 0.7, 0.04 + (i % 8) / 8 + uv.getX(j) * 0.7);
    const a = (i - 6) / 6;
    add(scene, g, brickMat, a * 3.15, HEARTH + OH + 0.42, face + 0.1).rotation.z = -a * 0.13;
  }
  const plaster = std({ color: '#7d6350', roughness: 0.96, normalMap: rep(tex.grain, 3, 2), normalScale: new T.Vector2(0.35, 0.35) });
  for (const x of [-1, 1]) add(scene, new T.PlaneGeometry(18, 18), plaster, x * 14, HEARTH + 8, face - 0.95, false);
  const stone = std({ color: '#6f655c', roughness: 0.82, normalMap: rep(tex.grain, 3, 1) });
  add(scene, new T.RoundedBoxGeometry(11.5, 0.45, 3, 3, 0.07), stone, 0, HEARTH - 0.2, face + 1.3);
  const beam = add(scene, new T.RoundedBoxGeometry(12.4, 0.9, 1.7, 4, 0.1), std({ map: rep(tex.walnut, 1, 0.4), color: '#8b6549', roughness: 0.72 }), 0, HEARTH + OH + 2.2, face + 0.55);
  beam.rotation.z = 0.003;

  /* ----- logs, embers, flames ----- */
  const emberU = { t: { value: 0 }, heat: { value: 1 } };
  const char = std({ map: rep(tex.char, 2, 1), normalMap: rep(tex.char_n, 2, 1), normalScale: new T.Vector2(1.6, 1.6), roughness: 1, emissive: '#ff4a0c', emissiveMap: rep(tex.ember, 2, 1), emissiveIntensity: 3.4 });
  char.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uT: emberU.t, uHeat: emberU.heat });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;uniform float uT,uHeat;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pulse=.62+.38*sin(uT*1.7+vW.x*3.1+vW.z*2.)*sin(uT*.93+vW.x*1.3-vW.y*4.);
        float low=smoothstep(${(HEARTH + 2).toFixed(2)},${(HEARTH + 0.35).toFixed(2)},vW.y);
        totalEmissiveRadiance*=pulse*uHeat*(.22+1.5*low);`);
  };
  const log = (len, r, x, y, z, ry, rz, seed) => {
    const g = cyl(r, r * 0.92, len, 28, 12), full = new T.CylinderGeometry(r, r * 0.9, len, 28, 14), p = full.attributes.position;
    g.dispose();
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)), yy = p.getY(i);
      const k = 1 + 0.07 * Math.sin(a * 3 + seed + yy * 1.2) + 0.05 * Math.sin(a * 7 + yy * 3 + seed * 2);
      p.setXYZ(i, p.getX(i) * k + 0.07 * Math.sin(yy + seed), yy, p.getZ(i) * k);
    }
    full.computeVertexNormals();
    const m = add(scene, full, char, x, HEARTH + y, FIRE_Z + z);
    m.rotation.set(0, ry, Math.PI / 2 + rz, 'YXZ');
  };
  log(4.3, 0.42, 0, 0.62, 0.55, 0.06, 0.02, 1);
  log(4.1, 0.4, -0.1, 0.6, -0.55, -0.1, -0.03, 2.4);
  log(3.5, 0.36, 0.1, 1.22, 0.05, 0.42, 0.09, 4);
  log(2.7, 0.29, -0.3, 1.66, -0.1, -0.5, -0.17, 5.5);
  const bed = new T.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), bp = bed.attributes.position;
  for (let i = 0; i < bp.count; i++) bp.setY(i, bp.getY(i) * (0.8 + 0.3 * Math.sin(bp.getX(i) * 17) * Math.sin(bp.getZ(i) * 13)));
  bed.computeVertexNormals();
  add(scene, bed, char, 0, HEARTH, FIRE_Z, false).scale.set(2.35, 0.32, 1.05);
  for (const s of [-1, 1]) { // andirons
    add(scene, cyl(0.07, 0.1, 1.5, 16), black, s * 1.75, HEARTH + 0.75, FIRE_Z + 1.25);
    add(scene, new T.SphereGeometry(0.17, 24, 16), brass, s * 1.75, HEARTH + 1.6, FIRE_Z + 1.25);
    add(scene, new T.BoxGeometry(0.1, 0.1, 2.4), black, s * 1.75, HEARTH + 0.25, FIRE_Z + 0.1);
  }

  // Flames: a small volume marched through 3D noise, coloured by temperature.
  const N = 32, nd = new Uint8Array(N ** 3);
  {
    const g = Float32Array.from({ length: N ** 3 }, () => Math.random()), at = (x, y, z) => g[((x + N) % N) + N * ((y + N) % N) + N * N * ((z + N) % N)];
    for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
      nd[i] = 255 * clamp(0.5 + ((at(x, y, z) * 2 + at(x + 1, y, z) + at(x - 1, y, z) + at(x, y + 1, z) + at(x, y - 1, z) + at(x, y, z + 1) + at(x, y, z - 1)) / 8 - 0.5) * 1.7, 0, 1);
    }
  }
  const noise3 = new T.Data3DTexture(nd, N, N, N);
  Object.assign(noise3, { format: T.RedFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, wrapR: T.RepeatWrapping, unpackAlignment: 1, needsUpdate: true });
  const FB = V(5.6, 5, 3);
  const flameMat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.BackSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
    uniforms: { uN: { value: noise3 }, uT: emberU.t, uH: { value: 1 }, uCam: { value: V(0, 0, 0) } },
    vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `precision highp float;precision highp sampler3D;varying vec3 vP;uniform sampler3D uN;uniform float uT,uH;uniform vec3 uCam;
      const vec3 B=vec3(${FB.x / 2},${FB.y / 2},${FB.z / 2});
      float n(vec3 p){return texture(uN,p/32.).r;}
      float flame(vec3 p){
        float h=p.y+B.y;                                      // height above the embers
        float up=uT*5.2;
        vec3 q=vec3(p.x*1.5,h*.9-up*.8,p.z*1.5);
        vec2 sway=vec2(n(q+7.),n(q+31.))-.5;
        p.xz+=sway*(.12+.5*h);
        // where along the logs a tongue is standing, and how tall it is right now
        float t1=n(vec3(p.x*2.1+3.,uT*1.1,p.z*1.3)),t2=n(vec3(p.x*4.6+11.,uT*2.1,p.z*3.));
        float tall=(.7+4.3*smoothstep(.2,.8,t1*.7+t2*.3))*uH*(1.-.11*p.x*p.x);
        float k=h/max(tall,.15);
        float rag=n(vec3(p.x*4.2,h*1.5-up*1.3,p.z*4.2))*.6+n(vec3(p.x*9.5,h*3.4-up*2.4,p.z*9.5+9.))*.4;
        float side=length(vec2(p.x/2.5,p.z/(1.25-.5*min(k,1.))));
        float d=1.05-k*1.05+(rag-.5)*(1.1+.9*k)-side*side*.75;
        return smoothstep(.12,.95,d)*smoothstep(0.,.25,h);
      }
      vec3 fire(float t){return mix(vec3(1.,.16,.015),mix(vec3(1.,.36,.05),vec3(1.,.60,.19),smoothstep(.5,1.,t)),smoothstep(.05,.5,t))*mix(.45,3.4,t*t);}
      void main(){
        vec3 rd=normalize(vP-uCam),inv=1./rd,a=(-B-uCam)*inv,b=(B-uCam)*inv,lo=min(a,b),hi=max(a,b);
        float t0=max(max(lo.x,lo.y),max(lo.z,0.)),t1=min(hi.x,min(hi.y,hi.z));
        const int S=34;float dt=(t1-t0)/float(S);if(dt<=0.)discard;
        float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+uT)*43758.5453);
        vec3 col=vec3(0.);float tr=1.;
        for(int i=0;i<S;i++){
          vec3 p=uCam+rd*(t0+(float(i)+j)*dt);float d=flame(p);
          if(d>.004){float k=d*dt*1.7;col+=tr*fire(d)*k*1.5;tr*=exp(-k*1.1);}
        }
        gl_FragColor=vec4(col,(1.-tr)*.5);
      }`,
  });
  const flames = new T.Mesh(new T.BoxGeometry(FB.x, FB.y, FB.z), flameMat);
  flames.position.set(0, HEARTH + 0.45 + FB.y / 2, FIRE_Z + 0.45);
  flames.renderOrder = 5;
  scene.add(flames);

  // sparks
  const SP = 90, sp = new Float32Array(SP * 3), sv = Array.from({ length: SP }, () => ({ life: 0, v: V(0, 0, 0) })), sb = new Float32Array(SP);
  const sg = new T.BufferGeometry();
  sg.setAttribute('position', new T.BufferAttribute(sp, 3));
  sg.setAttribute('b', new T.BufferAttribute(sb, 1));
  const sparkMat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uS: { value: 1 } },
    vertexShader: 'attribute float b;varying float vB;uniform float uS;void main(){vB=b;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=max(1.5,uS*.055*(.5+b)/-p.z);gl_Position=projectionMatrix*p;}',
    fragmentShader: 'varying float vB;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(vec3(1.,.42,.1)*9.*vB*smoothstep(1.,.1,d),1.);}',
  });
  const sparks = new T.Points(sg, sparkMat);
  sparks.frustumCulled = false;
  scene.add(sparks);
  let burst = 0;
  function stepSparks(dt, level) {
    for (let i = 0; i < SP; i++) {
      const s = sv[i];
      if (s.life <= 0) {
        sb[i] = 0;
        if (Math.random() < (burst > 0 ? 0.35 : 0.0035 * level)) {
          s.life = s.max = 0.7 + Math.random() * 1.3;
          sp.set([(Math.random() - 0.5) * 2.8, HEARTH + 1 + Math.random(), FIRE_Z + (Math.random() - 0.3) * 1.4], i * 3);
          s.v.set((Math.random() - 0.5) * 1.3, 1.7 + Math.random() * 2.6, Math.random() * 0.8);
        }
        continue;
      }
      s.life -= dt;
      s.v.x += (Math.random() - 0.5) * 9 * dt;
      s.v.z += (Math.random() - 0.5) * 6 * dt;
      for (let k = 0; k < 3; k++) sp[i * 3 + k] += s.v.getComponent(k) * dt;
      sb[i] = clamp(s.life / s.max, 0, 1) ** 0.7;
    }
    burst -= dt;
    sg.attributes.position.needsUpdate = sg.attributes.b.needsUpdate = true;
  }

  /* ----- turntable ----- */
  const deck = new T.Group();
  scene.add(deck);
  const walnut = new T.MeshPhysicalMaterial({ map: tex.walnut, color: '#efe2d4', roughness: 0.46, clearcoat: 0.45, clearcoatRoughness: 0.2, bumpMap: tex.walnut, bumpScale: 0.5 });
  const plinth = add(deck, new T.RoundedBoxGeometry(4.85, DECK_H - 0.12, 3.69, 5, 0.085), walnut, 0, 0.12 + (DECK_H - 0.12) / 2, 0);
  {
    const p = plinth.geometry.attributes.position, n = plinth.geometry.attributes.normal, uv = plinth.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.abs(n.getX(i)) > 0.7 ? p.getZ(i) : p.getX(i)) / 5.4 + 0.5, (Math.abs(n.getY(i)) > 0.7 ? -p.getZ(i) : p.getY(i) + 0.9) / 3.9 + 0.5);
  }
  for (const x of [-2, 2]) for (const z of [-1.45, 1.45]) add(deck, cyl(0.24, 0.2, 0.13, 32), black, x, 0.065, z);

  const at = (px, py, y = DECK_H) => V((px - 500) / 206, y, (py - 380) / 206);
  const platter = new T.Group();
  platter.position.set(SPIN.x, 0, SPIN.z);
  deck.add(platter);
  add(platter, lathe([[0, DECK_H + 0.03], [1.55, DECK_H + 0.03], [1.6, DECK_H + 0.055], [1.61, DECK_H + 0.2], [1.585, DECK_H + 0.225], [1.52, DECK_H + 0.23], [0, DECK_H + 0.23]], 128), satin);
  { // strobe dots, instanced round the rim
    const dots = new T.InstancedMesh(new T.CircleGeometry(0.019, 12), std({ color: '#2a211b', roughness: 0.5 }), 360), m = new T.Object3D();
    for (let i = 0; i < 360; i++) {
      const a = (Math.floor(i / 3) / 120) * Math.PI * 2 + (i % 3) * 0.004;
      m.position.set(Math.sin(a) * 1.612, DECK_H + 0.082 + (i % 3) * 0.048, Math.cos(a) * 1.612);
      m.rotation.y = a;
      m.updateMatrix();
      dots.setMatrixAt(i, m.matrix);
    }
    platter.add(dots);
  }
  add(platter, lathe([[0, REC_Y - 0.035], [1.49, REC_Y - 0.035], [1.5, REC_Y - 0.025], [1.5, REC_Y - 0.012], [1.49, REC_Y - 0.008], [0, REC_Y - 0.008]]), rubber, 0, 0, 0, false);
  for (let r = 0.55; r < 1.46; r += 0.09) { const g = add(platter, new T.TorusGeometry(r, 0.009, 6, 96), rubber, 0, REC_Y - 0.008, 0, false); g.rotation.x = Math.PI / 2; }
  add(platter, lathe([[0.035, REC_Y - 0.03], [0.035, REC_Y + 0.09], [0.02, REC_Y + 0.115], [0, REC_Y + 0.12]], 32), metal);

  // Grooves: polar UVs so the highlights stretch into the bow-tie shine real vinyl has.
  const groove = (() => {
    const c = document.createElement('canvas');
    c.width = 8; c.height = 1024;
    const g = c.getContext('2d');
    const gaps = [0.02, 0.24, 0.41, 0.63, 0.8, 0.985];
    for (let y = 0; y < 1024; y++) {
      const v = y / 1024, quiet = gaps.some((k) => Math.abs(k - v) < 0.0045) || v > 0.965 || v < 0.03;
      const k = quiet ? 60 : 150 + 60 * Math.sin(v * 90) * Math.sin(v * 37) + (Math.random() - 0.5) * 50;
      g.fillStyle = `rgb(0,${k | 0},0)`;
      g.fillRect(0, y, 8, 1);
    }
    const t = new T.CanvasTexture(c);
    t.anisotropy = aniso;
    return t;
  })();
  const vinylMat = new T.MeshPhysicalMaterial({ color: '#060505', roughness: 0.4, roughnessMap: groove, metalness: 0.1, anisotropy: 0.92, clearcoat: 0.25, clearcoatRoughness: 0.12, envMapIntensity: 0.75 });
  function makeRecord() {
    const g = new T.Group(), r0 = 0.5, seg = 160, tan = [], pos = [], nor = [], uv = [], idx = [];
    for (let i = 0; i <= seg; i++) for (const [r, v] of [[r0, 0], [REC_R - 0.012, 1]]) {
      const a = (i / seg) * Math.PI * 2;
      pos.push(Math.cos(a) * r, 0.012, Math.sin(a) * r); nor.push(0, 1, 0); tan.push(-Math.sin(a), 0, Math.cos(a), 1); uv.push((i / seg) * 4, v);
    }
    for (let i = 0; i < seg; i++) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setAttribute('tangent', new T.Float32BufferAttribute(tan, 4));
    geo.setIndex(idx);
    add(g, geo, vinylMat, 0, 0, 0, false);
    add(g, lathe([[0, -0.008], [REC_R - 0.01, -0.008], [REC_R, 0], [REC_R - 0.01, 0.0115], [0, 0.0105]], 160), black);
    const label = new T.MeshPhysicalMaterial({ roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.35 });
    const l = add(g, new T.CircleGeometry(0.505, 72), label, 0, 0.0135, 0, false);
    l.rotation.x = -Math.PI / 2;
    g.userData.label = label;
    return g;
  }
  const record = makeRecord(), ghost = makeRecord();
  record.position.y = REC_Y;
  record.visible = ghost.visible = false;
  platter.add(record);
  scene.add(ghost);

  /* tonearm, built pointing towards +z */
  const armRoot = new T.Group(), armTilt = new T.Group();
  armRoot.position.copy(PIVOT);
  add(deck, lathe([[0, 0], [0.33, 0], [0.33, 0.03], [0.3, 0.055], [0.2, 0.06], [0.185, 0.3], [0.17, 0.32], [0, 0.32]], 64), satin, PIVOT.x, DECK_H, PIVOT.z);
  add(armRoot, new T.RoundedBoxGeometry(0.34, 0.09, 0.2, 3, 0.025), black, 0, -0.12, 0);
  for (const s of [-1, 1]) add(armRoot, new T.RoundedBoxGeometry(0.055, 0.25, 0.17, 3, 0.02), metal, s * 0.145, 0, 0);
  const curve = new T.CatmullRomCurve3([V(0, 0, 0), V(0, 0, 0.55), V(0.05, 0, 0.95), V(0.13, 0, 1.4), V(0.1, 0, 1.85), V(0, 0, 2.16)]);
  add(armTilt, new T.TubeGeometry(curve, 80, 0.034, 18), metal);
  const bar = (r1, r2, h, m, z) => { const b = add(armTilt, cyl(r1, r2, h, 48), m, 0, 0, z); b.rotation.x = Math.PI / 2; return b; };
  bar(0.075, 0.075, 0.22, metal, 0);
  bar(0.03, 0.03, 0.62, metal, -0.32);
  bar(0.155, 0.155, 0.3, satin, -0.5); bar(0.158, 0.158, 0.035, black, -0.38); bar(0.12, 0.155, 0.03, satin, -0.665);
  bar(0.046, 0.046, 0.1, brass, 2.14);
  const head = new T.Group();
  head.position.set(0, 0, 2.18);
  head.rotation.y = 0.32;
  add(head, new T.RoundedBoxGeometry(0.17, 0.03, 0.42, 3, 0.012), black, 0, 0.012, 0.18);
  add(head, new T.RoundedBoxGeometry(0.13, 0.12, 0.24, 3, 0.02), std({ color: '#a33a1c', roughness: 0.35 }), 0, -0.065, 0.23);
  const lift = add(head, new T.TorusGeometry(0.13, 0.011, 8, 24, 1.9), metal, 0.1, 0.02, 0.22);
  lift.rotation.set(-Math.PI / 2, 0, -0.9);
  add(head, new T.ConeGeometry(0.012, 0.06, 8), metal, 0, -0.15, 0.31).rotation.x = Math.PI;
  armTilt.add(head);
  armRoot.add(armTilt);
  deck.add(armRoot);
  const rest = at(805, 428);
  add(deck, cyl(0.045, 0.06, 0.4, 24), satin, rest.x, DECK_H + 0.2, rest.z);
  add(deck, new T.TorusGeometry(0.055, 0.018, 12, 28, Math.PI), black, rest.x, DECK_H + 0.45, rest.z).rotation.set(0, -0.17, Math.PI);

  /* controls */
  const icon = (draw, size = 128) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.fillStyle = '#1d1712';
    draw(g);
    const t = new T.CanvasTexture(c);
    t.anisotropy = aniso;
    return new T.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  };
  const tri = (g, x, d) => { g.beginPath(); g.moveTo(x, 40); g.lineTo(x, 88); g.lineTo(x + d * 36, 64); g.fill(); };
  const buttons = {};
  const button = (name, p, r, mat, draw) => {
    const b = new T.Group();
    b.position.copy(p);
    add(deck, lathe([[r + 0.05, 0], [r + 0.05, 0.02], [r + 0.03, 0.026], [0, 0.026]], 64), black, p.x, DECK_H, p.z, false);
    add(b, lathe([[r, 0], [r, 0.078], [r - 0.008, 0.092], [r - 0.028, 0.1], [0, 0.1]], 64), mat);
    const i = add(b, new T.PlaneGeometry(r * 1.5, r * 1.5), icon(draw), 0, 0.103, 0, false);
    i.rotation.x = -Math.PI / 2;
    deck.add(b);
    buttons[name] = { g: b, y: p.y, down: 0 };
  };
  button('start', at(80, 676), 0.215, brass, (g) => { tri(g, 26, 1); g.fillRect(74, 40, 10, 48); g.fillRect(92, 40, 10, 48); });
  button('prev', at(872, 512), 0.135, metal, (g) => { tri(g, 92, -1); g.fillRect(34, 40, 11, 48); });
  button('next', at(944, 512), 0.135, metal, (g) => { tri(g, 36, 1); g.fillRect(83, 40, 11, 48); });
  const knob = new T.Group();
  knob.position.copy(at(908, 632));
  add(deck, lathe([[0.32, 0], [0.32, 0.02], [0.27, 0.028], [0, 0.028]], 64), black, knob.position.x, DECK_H, knob.position.z, false);
  add(knob, lathe([[0.245, 0.02], [0.245, 0.04], [0.23, 0.225], [0.22, 0.243], [0.2, 0.25], [0, 0.25]], 72), brass);
  add(knob, new T.BoxGeometry(0.022, 0.012, 0.13), black, 0, 0.252, -0.12, false);
  deck.add(knob);
  for (let i = 0; i <= 10; i++) { // volume marks
    const a = ((-135 + i * 27) * Math.PI) / 180, m = add(deck, new T.BoxGeometry(0.014, 0.004, i % 5 ? 0.04 : 0.07), brass, knob.position.x + Math.sin(a) * 0.385, DECK_H + 0.002, knob.position.z - Math.cos(a) * 0.385, false);
    m.rotation.y = -a;
  }
  // power lamp
  const led = std({ color: '#200', emissive: '#ff5a1a', emissiveIntensity: 0.2 });
  add(deck, new T.SphereGeometry(0.028, 16, 12), led, at(168, 716).x, DECK_H + 0.01, at(168, 716).z, false);

  /* ----- sleeve on the table, and a glass of whiskey ----- */
  const sleeveMat = new T.MeshPhysicalMaterial({ color: '#4a3526', roughness: 0.6, clearcoat: 0.3, clearcoatRoughness: 0.35 });
  const card = std({ color: '#d9c7ab', roughness: 0.9 });
  const sleeve = new T.Group();
  add(sleeve, new T.RoundedBoxGeometry(3.12, 0.05, 3.12, 2, 0.015), card, 0, 0.025, 0);
  const art = add(sleeve, new T.PlaneGeometry(3.09, 3.09), sleeveMat, 0, 0.0525, 0, false);
  art.rotation.x = -Math.PI / 2;
  sleeve.position.set(-4.3, 0.002, 0.25);
  sleeve.rotation.y = 0.11;
  sleeve.visible = false;
  scene.add(sleeve);

  const glass = new T.Group();
  const glassMat = new T.MeshPhysicalMaterial({ color: '#000000', roughness: 0.03, transparent: true, opacity: 0.22, envMapIntensity: 4, side: T.DoubleSide, depthWrite: false });
  add(glass, lathe([[0, 0], [0.36, 0], [0.385, 0.03], [0.4, 0.9], [0.385, 0.905], [0.36, 0.89], [0.34, 0.16], [0, 0.13]], 72), glassMat, 0, 0, 0, false);
  const whiskey = new T.MeshPhysicalMaterial({ color: '#3a1300', emissive: '#c4560a', emissiveIntensity: 0.16, roughness: 0.12, envMapIntensity: 0.5, transparent: true, opacity: 0.9 });
  add(glass, lathe([[0, 0.14], [0.335, 0.165], [0.348, 0.42], [0, 0.42]], 64), whiskey);
  glass.position.set(3.3, 0, -1.0);
  scene.add(glass);
  { // coaster
    const c = add(scene, lathe([[0.52, 0], [0.52, 0.015], [0.5, 0.03], [0, 0.03]], 64), std({ color: '#3a2418', roughness: 0.9, normalMap: tex.grain }), 3.3, 0.001, -1.0);
    glass.position.y = 0.03;
    c.receiveShadow = true;
  }

  /* ----- labels and covers ----- */
  await Promise.all(['700 40px Archivo', '500 40px Archivo'].map((f) => document.fonts.load(f)));
  function labelTexture(item, colour) {
    const S = 512, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = colour; g.fillRect(0, 0, S, S);
    const sh = g.createRadialGradient(256, 256, 60, 256, 256, 256);
    sh.addColorStop(0, '#fff1'); sh.addColorStop(1, '#0003');
    g.fillStyle = sh; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#fff8'; g.lineWidth = 2.5;
    g.beginPath(); g.arc(256, 256, 236, 0, 7); g.stroke();
    g.fillStyle = '#fff8ee'; g.textAlign = 'center'; g.fontStretch = 'condensed';
    const fit = (str, y, size, weight, max) => {
      g.font = `${weight} ${size}px Archivo`;
      while (g.measureText(str).width > max && str.length > 2) str = str.slice(0, -2).trimEnd() + '…';
      g.fillText(str, 256, y);
    };
    let a = item.title, b = '';
    g.font = '700 46px Archivo';
    if (g.measureText(a).width > 350) {
      const w = item.title.split(' ');
      a = w.shift();
      while (w.length && g.measureText(a + ' ' + w[0]).width < 310) a += ' ' + w.shift();
      b = w.join(' ');
    }
    if (b) { fit(a, 128, 46, 700, 330); fit(b, 180, 46, 700, 400); } else fit(a, 166, 50, 700, 370);
    fit(item.artist, 366, 36, 500, 380);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = aniso;
    return t;
  }
  function dress(rec, item, colour) {
    const m = rec.userData.label;
    m.map?.dispose();
    m.map = labelTexture(item, colour);
    m.needsUpdate = true;
  }
  let coverFor = null;
  async function setCover(item) {
    if (coverFor === item?.art && sleeve.visible === Boolean(item)) return;
    coverFor = item?.art;
    sleeve.visible = Boolean(item);
    if (!item) return;
    let t = null;
    if (item.art) try {
      t = await new T.TextureLoader().setCrossOrigin('anonymous').loadAsync(item.art);
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = aniso;
    } catch { /* plain card sleeve */ }
    if (coverFor !== item.art) return t?.dispose();
    sleeveMat.map?.dispose();
    sleeveMat.map = t;
    sleeveMat.color.set(t ? '#b9b2aa' : '#4a3526');
    sleeveMat.needsUpdate = true;
  }

  /* ----- camera lens: depth of field, bloom, grade ----- */
  let rt, dofRT, W = 2, H = 2, quality = 1;
  const quad = new T.FullScreenQuad();
  const vs = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,1.,1.);}';
  const dof = new T.ShaderMaterial({
    vertexShader: vs, depthTest: false, depthWrite: false,
    uniforms: { tC: { value: null }, tD: { value: null }, px: { value: new T.Vector2() }, nf: { value: new T.Vector2(cam.near, cam.far) }, focus: { value: 9 }, maxR: { value: 8 } },
    fragmentShader: `varying vec2 vUv;uniform sampler2D tC,tD;uniform vec2 px,nf;uniform float focus,maxR;
      float z(vec2 u){float d=texture2D(tD,u).r;return nf.x*nf.y/(nf.y-d*(nf.y-nf.x));}
      float coc(float d){return clamp((d-focus-2.6)/d*1.9,0.,1.);}
      void main(){
        float d0=z(vUv),c0=coc(d0);vec4 base=texture2D(tC,vUv);
        if(c0<.03){gl_FragColor=base;return;}
        vec3 s=min(base.rgb,vec3(14.));float w=1.;
        float a=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*6.283;
        for(int i=1;i<30;i++){
          float r=sqrt(float(i)/30.);a+=2.39996;vec2 u=vUv+vec2(cos(a),sin(a))*r*c0*maxR*px;
          float cs=coc(z(u)),k=smoothstep(r*c0*.6,r*c0,cs)+.0001;
          s+=min(texture2D(tC,u).rgb,vec3(14.))*k;w+=k;
        }
        gl_FragColor=vec4(s/w,1.);
      }`,
  });
  const bloom = new T.UnrealBloomPass(new T.Vector2(2, 2), 0.3, 0.7, 1.9);
  const grade = new T.ShaderMaterial({
    vertexShader: vs, depthTest: false, depthWrite: false, uniforms: { tC: { value: null }, t: { value: 0 }, exposure: { value: 1 } },
    fragmentShader: `varying vec2 vUv;uniform sampler2D tC;uniform float t,exposure;
      vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
      void main(){
        vec3 c=texture2D(tC,vUv).rgb*exposure;vec2 q=vUv-.5;
        c*=1.-dot(q,q)*.85;
        c=aces(c*.72);
        c=pow(c,vec3(1./2.2));
        c+=(fract(sin(dot(gl_FragCoord.xy+t,vec2(12.9898,78.233)))*43758.5453)-.5)*.022;
        gl_FragColor=vec4(c,1.);
      }`,
  });
  gl.toneMapping = T.NoToneMapping;

  let cssW = 2, cssH = 2, shiftX = 0, shiftTo = 0, first = true;
  function allocate() {
    const dpr = Math.min(devicePixelRatio, 1.5) * quality;
    gl.setPixelRatio(dpr);
    gl.setSize(cssW, cssH, false);
    W = Math.max(2, Math.round(cssW * dpr)); H = Math.max(2, Math.round(cssH * dpr));
    rt?.depthTexture.dispose(); rt?.dispose(); dofRT?.dispose();
    rt = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, samples: 4, depthTexture: new T.DepthTexture(W, H, T.UnsignedIntType) });
    dofRT = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType });
    bloom.setSize(W, H);
    dof.uniforms.px.value.set(1 / W, 1 / H);
    dof.uniforms.maxR.value = H * 0.0042;
    sparkMat.uniforms.uS.value = H / Math.tan((cam.fov * Math.PI) / 360) / 2;
  }

  /* ----- pointer ----- */
  const ray = new T.Raycaster(), m2 = new T.Vector2();
  const aim = (x, y) => { m2.set((x / cssW) * 2 - 1, 1 - (y / cssH) * 2); ray.setFromCamera(m2, cam); return ray.ray; };
  const onPlane = (x, y, h) => aim(x, y).intersectPlane(new T.Plane(V(0, 1, 0), -h), V(0, 0, 0));
  const fromSpindle = (p) => (p ? Math.hypot(p.x - SPIN.x, p.z - SPIN.z) : 99);
  const hit = (cx, cy, cz, r, h = 0) => new T.Sphere(V(cx, cy, cz), r).radius && ray.ray.distanceToPoint(V(cx, cy + h, cz)) < r;

  function pick(x, y) {
    aim(x, y);
    for (const [n, b] of Object.entries(buttons)) if (hit(b.g.position.x, DECK_H + 0.08, b.g.position.z, n === 'start' ? 0.26 : 0.165)) return n;
    if (hit(knob.position.x, DECK_H + 0.14, knob.position.z, 0.32)) return 'knob';
    const p = onPlane(x, y, PIVOT.y);
    if (p) { // distance from the arm, seen from above
      const a = -armRoot.rotation.y, dx = p.x - PIVOT.x, dz = p.z - PIVOT.z, along = -dx * Math.sin(a) + dz * Math.cos(a), off = Math.abs(dx * Math.cos(a) + dz * Math.sin(a));
      if (along > 0.35 && along < ARM_L + 0.25 && off < (along > 1.9 ? 0.27 : 0.15)) return 'arm';
    }
    if (fromSpindle(onPlane(x, y, REC_Y)) < 1.55) return record.visible ? 'record' : 'platter';
    const f = aim(x, y).intersectBox(new T.Box3(V(-OW / 2, HEARTH, FIRE_Z - 1), V(OW / 2, HEARTH + OH, FIRE_Z + 1)), V(0, 0, 0));
    if (f && !(onPlane(x, y, 0)?.z > -3.1)) return 'fire';
    return null;
  }

  /* ----- per-frame state ----- */
  let fire = 1, fireTo = 1, flare = 0, time = Math.random() * 50, tilt = 0, armUp = true, armDeg = 10, playing = false;
  const look = { yaw: 0, pitch: 0, zoom: 1, y: 0, p: 0, z: 1 };
  const gh = { on: false, x: 0, y: 0, pos: V(0, 0, 0), k: 0, size: 1, land: null };
  const flat = new T.Quaternion(), face3 = new T.Quaternion();
  const ease = (a, b, dt, s) => a + (b - a) * (1 - Math.exp(-dt * s));

  function placeCamera(dt) {
    shiftX = first ? shiftTo : ease(shiftX, shiftTo, dt, 7);
    first = false;
    look.y = ease(look.y, look.yaw, dt, 8); look.p = ease(look.p, look.pitch, dt, 8); look.z = ease(look.z, look.zoom, dt, 8);
    const free = Math.max(0.3, (cssW - shiftX) / cssH), off = HOME.eye.clone().sub(HOME.look);
    const s = new T.Spherical().setFromVector3(off);
    s.theta += look.y;
    s.phi = clamp(s.phi + look.p, 0.12, 1.28);
    s.radius *= Math.max(1, 1.36 / free) * look.z;
    cam.position.setFromSpherical(s).add(HOME.look);
    cam.lookAt(HOME.look);
    cam.aspect = cssW / cssH;
    cam.setViewOffset(cssW, cssH, shiftX / 2, 0, cssW, cssH);
    cam.updateMatrixWorld();
  }

  // stylus height: down in the groove, or lifted clear; over the rest it sits level
  const tiltFor = (up) => Math.asin(((up ? 0.05 : PIVOT.y - REC_Y - 0.012 - 0.18)) / ARM_L);

  let slow = 0, quick = 0, lastDt = 0;
  function render(dt, capped) {
    time += dt;
    fire = ease(fire, fireTo, dt, 1.4);
    flare = Math.max(0, flare - dt / 7);
    const level = clamp(fire * (1 + flare * 0.7), 0, 1.6);
    const flick = 1 + 0.1 * Math.sin(time * 7.1) * Math.sin(time * 3.3 + 1) + 0.07 * Math.sin(time * 13.7 + 2) + 0.05 * Math.sin(time * 23.1);
    emberU.t.value = time;
    emberU.heat.value = 0.12 + Math.min(1.5, level) * 1.05;
    flameMat.uniforms.uH.value = 0.35 + level * 0.8;
    flames.visible = level > 0.04;
    const L = level * flick;
    glow.intensity = 430 * L; inside.intensity = 13 * L + 0.6; spill.intensity = 105 * L + 2;
    glow.position.x = 0.25 * Math.sin(time * 5.3) * Math.sin(time * 2.1);
    glow.position.y = 1.6 + 0.12 * Math.sin(time * 6.7);
    scene.environmentIntensity = 0.34 + 0.2 * L;
    stepSparks(dt, level);

    armRoot.rotation.y = (-armDeg * Math.PI) / 180;
    tilt = ease(tilt, tiltFor(armUp || armDeg < 31), dt, 9);
    armTilt.rotation.x = tilt;
    for (const b of Object.values(buttons)) { b.down = Math.max(0, b.down - dt * 5); b.g.position.y = b.y - Math.sin(Math.min(1, b.down) * Math.PI * 0.5) * 0.055; }
    led.emissiveIntensity = ease(led.emissiveIntensity, playing ? 7 : 0.2, dt, 8);

    placeCamera(dt);
    if (ghost.visible) {
      const r = aim(gh.x, gh.y), centre = V(SPIN.x, REC_Y + 1.1, SPIN.z);
      const near = clamp(1.6 - fromSpindle(onPlane(gh.x, gh.y, REC_Y + 0.5)) / 2, 0, 1);
      gh.k = ease(gh.k, near, dt, 10);
      const fwd = cam.getWorldDirection(V(0, 0, 0));
      const p = r.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(fwd, centre), V(0, 0, 0)) || centre;
      p.lerp(onPlane(gh.x, gh.y, REC_Y + 0.55) || p, gh.k);
      if (gh.land) {
        gh.land.t = Math.min(1, gh.land.t + dt / 0.26);
        const k = gh.land.t * gh.land.t * (3 - 2 * gh.land.t);
        p.copy(gh.land.from).lerp(gh.land.to, k);
        gh.k = Math.max(gh.k, gh.land.on ? k : 0);
        gh.size = gh.land.on ? 1 : 1 - k * 0.95;
      } else gh.size = ease(gh.size, 1, dt, 14);
      ghost.position.copy(p);
      face3.copy(cam.quaternion).multiply(new T.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2 - 0.35));
      ghost.quaternion.copy(face3).slerp(flat, gh.k);
      ghost.scale.setScalar(Math.max(0.02, gh.size));
      if (gh.land?.t === 1) { ghost.visible = false; gh.land.done(); gh.land = null; }
    }

    flameMat.uniforms.uCam.value.copy(cam.position).sub(flames.position);
    dof.uniforms.focus.value = cam.position.distanceTo(V(SPIN.x, REC_Y, SPIN.z));
    gl.setRenderTarget(rt);
    gl.clear();
    gl.render(scene, cam);
    dof.uniforms.tC.value = rt.texture; dof.uniforms.tD.value = rt.depthTexture;
    quad.material = dof; gl.setRenderTarget(dofRT); quad.render(gl);
    bloom.render(gl, null, dofRT, dt, false);
    grade.uniforms.tC.value = dofRT.texture; grade.uniforms.t.value = time % 7;
    quad.material = grade; gl.setRenderTarget(null); quad.render(gl);

    // Trade resolution for smoothness if this machine cannot keep up.
    if (lastDt && dt < 1 && !capped) { if (dt > 1 / 42) slow++; else if (++quick > 240) { quick = 0; slow = 0; } }
    lastDt = dt;
    if (slow > 45 && quality > 0.5) { quality = Math.max(0.5, quality - 0.17); slow = quick = 0; allocate(); }
  }

  const api = {
    render, pick,
    resize(w, h, panel) { shiftTo = panel; if (w !== cssW || h !== cssH) { cssW = w; cssH = h; allocate(); } },
    setRecord(item, colour) { record.visible = Boolean(item); if (item) dress(record, item, colour); setCover(item); },
    setSpin(deg) { platter.rotation.y = (-deg * Math.PI) / 180; },
    setArm(deg, up) { armDeg = deg; armUp = up; },
    setVolume(v) { knob.rotation.y = (-(-135 + v * 2.7) * Math.PI) / 180; },
    setPlaying(on) { playing = on; },
    setFire(v) { fireTo = v; },
    stoke() { flare = 1; burst = 0.5; },
    press(n) { if (buttons[n]) buttons[n].down = 2; },
    armAngleAt(x, y) { const p = onPlane(x, y, PIVOT.y); return p ? (Math.atan2(p.z - PIVOT.z, p.x - PIVOT.x) * 180) / Math.PI - 90 : 10; },
    overPlatter: (x, y) => fromSpindle(onPlane(x, y, REC_Y + 0.3)) < 1.75,
    orbit(dx, dy) { look.yaw = clamp(look.yaw - dx * 0.004, -0.75, 0.75); look.pitch = clamp(look.pitch - dy * 0.004, -0.6, 0.5); },
    zoom(d) { look.zoom = clamp(look.zoom * (1 + d), 0.55, 1.25); },
    resetView() { look.yaw = look.pitch = 0; look.zoom = 1; },
    hold(item, colour, x, y, fromDeck) { dress(ghost, item, colour); Object.assign(gh, { x, y, k: fromDeck ? 1 : 0, size: fromDeck ? 1 : 0.35, land: null }); ghost.visible = true; },
    drag(x, y) { gh.x = x; gh.y = y; },
    release(on) { return new Promise((done) => { gh.land = { t: 0, on, from: ghost.position.clone(), to: on ? V(SPIN.x, REC_Y, SPIN.z) : ghost.position.clone().add(V(0, 1.5, 0)), done }; }); },
    screenOf(name, a) { // where something is on screen, in CSS pixels
      const arm = (d) => { const r = ((d + 90) * Math.PI) / 180; return V(PIVOT.x + Math.cos(r) * 2.3, PIVOT.y, PIVOT.z + Math.sin(r) * 2.3); };
      const p = { platter: V(SPIN.x, REC_Y, SPIN.z), knob: knob.position, fire: V(0, HEARTH + 2, FIRE_Z), arm: arm(a ?? armDeg) }[name] || buttons[name].g.position;
      const q = p.clone().project(cam);
      return [((q.x + 1) / 2) * cssW, ((1 - q.y) / 2) * cssH];
    },
    info: () => ({ quality, W, H }),
  };
  return api;
}
