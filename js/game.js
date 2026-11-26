/* =====================================================================
   GAMING MINIGAME — 3D neon highway (Three.js)
   Contract used by app.js:
     createGame(rootEl, { onEnd(results) }) -> { destroy() }
     results = { upgrades: string[], timeSec, crashes, frames: { before, after } }

   Every "performance" effect (low fps, low resolution, stutter) is
   SIMULATED, so it looks the same on any PC. The simulation always runs
   at a smooth fixed step; only what gets drawn is throttled.
   ===================================================================== */
(() => {
const { sprite } = window.Sprites;

/* Three.js modules (vendored in js/vendor/three, see the importmap in index.html). */
let THREE, RoundedBoxGeometry, EffectComposer, RenderPass, UnrealBloomPass, OutputPass, Reflector;
let loading = null;
function loadGame() {
  loading ??= Promise.all([
    import('three'),
    import('three/addons/geometries/RoundedBoxGeometry.js'),
    import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),
    import('three/addons/postprocessing/OutputPass.js'),
    import('three/addons/objects/Reflector.js'),
  ]).then(([three, rb, ec, rp, ub, op, rf]) => {
    THREE = three;
    ({ RoundedBoxGeometry } = rb); ({ EffectComposer } = ec); ({ RenderPass } = rp);
    ({ UnrealBloomPass } = ub); ({ OutputPass } = op); ({ Reflector } = rf);
    return { createGame, COPY };
  });
  return loading;
}

/* ---------- Copy shown in-game (edit freely) ---------- */
const COPY = {
  kicker: 'UPGRADE ACQUIRED!',
  upgrades: [
    { title: 'AI Frame Generation', note: 'Intel XeSS Frame Generation uses AI to create extra frames for smoother gameplay.' },
    { title: 'AI Upscaling',        note: 'Intel XeSS Super Resolution uses AI to render sharp, detailed visuals.' },
    { title: 'Reduced lag',         note: 'Intel Xe Low Latency cuts the delay between your input and the screen.' },
  ],
  modes: ['NORMAL PC', 'AI FRAME GEN', 'AI UPSCALED', 'AI PC: MAX'],
  lag: 'LAG DETECTED',
  traffic: 'HEAVY TRAFFIC AHEAD!',
  trafficSub: 'Your PC is struggling...',
  crash: 'CRASH!',
  crashSub: 'Slowed down',
  finish: 'FINISH!',
  signs: ['AI PC', 'CORE ULTRA', 'NPU', 'LEVEL UP', 'XeSS', 'INTEL'],
};

/* ---------- Tuning ---------- */
const CFG = {
  speed: 26,                 // player speed, units/s
  trafficSpeed: 6,           // traffic moves forward too, so it approaches at speed - this
  lanes: [-3, 0, 3],
  spawnZ: -165,
  despawnZ: 16,
  lowResHeight: 170,         // internal render height in the "normal PC" stages
  basicFps: 15,
  smoothFps: 60,
  coin1After: 190,
  coin2After: 230,
  congestionAfter: 170,
  stutterAfter: 40,
  coin3After: 250,
  finishAfter: 210,
  crashSlow: 0.3,
  crashRecover: 1.6,
  invulnerable: 1.4,
};

const COL = {
  navy: 0x030814, blue: 0x1a73ff, blueHi: 0x6aaeff, deep: 0x0b2f9e,
  gold: 0xffc83d, white: 0xffffff,
};

/* Auto quality for the AI PC stages. Weaker PCs step down one tier at a
   time: reflection resolution first, then shadows, then bloom.        */
const QUALITY = [
  { pr: 2,    reflect: 0.5,  shadow: 2048, bloom: 1   },
  { pr: 1.5,  reflect: 0.35, shadow: 2048, bloom: 1   },
  { pr: 1.5,  reflect: 0.22, shadow: 2048, bloom: 0.8 },
  { pr: 1.25, reflect: 0,    shadow: 2048, bloom: 0.8 },
  { pr: 1.25, reflect: 0,    shadow: 1024, bloom: 0.6 },
  { pr: 1,    reflect: 0,    shadow: 0,    bloom: 0.5 },
  { pr: 1,    reflect: 0,    shadow: 0,    bloom: 0   },
];

const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

/* =====================================================================
   Canvas textures
   ===================================================================== */
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function tex(c, { srgb = true, repeat = false, nearest = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (nearest) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  else t.anisotropy = 8;
  return t;
}

// kind: 'basic' opaque flat, 'wet' asphalt is half transparent over the reflection, 'lines' emissive
function roadTexture(kind) {
  const [c, g] = canvas(128, 128);
  g.clearRect(0, 0, 128, 128);
  if (kind === 'lines') { g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128); }
  else {
    g.fillStyle = kind === 'wet' ? 'rgba(8,14,36,0.52)' : '#0a1230';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 300; i++) {
      g.fillStyle = `rgba(90,130,230,${Math.random() * (kind === 'wet' ? 0.12 : 0.08)})`;
      g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
    }
  }
  g.fillStyle = kind === 'lines' ? '#fff' : '#1a73ff';
  g.fillRect(2, 0, 4, 128); g.fillRect(122, 0, 4, 128);
  g.fillStyle = kind === 'lines' ? '#fff' : '#9cc6ff';
  g.fillRect(41, 0, 3, 64); g.fillRect(84, 0, 3, 64);
  const t = tex(c, { srgb: kind !== 'lines', nearest: kind === 'basic' });
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 40);
  return t;
}

// Building facade: 8x8 windows per tile; one map for the wall, one for the lit windows
function windowTextures() {
  const [c1, g1] = canvas(256, 256);
  const [c2, g2] = canvas(256, 256);
  g1.fillStyle = '#081231'; g1.fillRect(0, 0, 256, 256);
  g2.fillStyle = '#000'; g2.fillRect(0, 0, 256, 256);
  const lit = ['#d8e8ff', '#d8e8ff', '#9cc6ff', '#6aaeff', '#ffffff'];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const px = x * 32 + 7, py = y * 32 + 8;
      g1.fillStyle = '#0f1d45'; g1.fillRect(px, py, 18, 16);
      if (Math.random() < 0.32) {
        const col = pick(lit);
        g2.fillStyle = col; g2.globalAlpha = rand(0.45, 1);
        g2.fillRect(px, py, 18, 16);
        g1.fillStyle = col; g1.globalAlpha = 0.35; g1.fillRect(px, py, 18, 16); g1.globalAlpha = 1;
        g2.globalAlpha = 1;
      }
    }
  }
  return [tex(c1, { repeat: true }), tex(c2, { repeat: true })];
}

function signTexture(text, i) {
  const [c, g] = canvas(512, 128);
  const accent = i % 5 === 3 ? '#ffc83d' : i % 2 ? '#6aaeff' : '#ffffff';
  g.fillStyle = 'rgba(3,8,20,0.82)'; g.fillRect(6, 6, 500, 116);
  g.shadowColor = '#1a73ff'; g.shadowBlur = 18;
  g.strokeStyle = '#1a73ff'; g.lineWidth = 6; g.strokeRect(10, 10, 492, 108);
  g.shadowColor = accent; g.shadowBlur = 22;
  g.fillStyle = accent;
  g.font = '44px "Press Start 2P", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 44;
  while (g.measureText(text).width > 440 && size > 20) { size -= 4; g.font = `${size}px "Press Start 2P", monospace`; }
  g.fillText(text, 256, 68);
  return tex(c);
}

function skylineTexture() {
  const [c, g] = canvas(2048, 256);
  g.clearRect(0, 0, 2048, 256);
  let x = 0;
  while (x < 2048) {
    const w = rand(30, 110), h = rand(40, 220);
    g.fillStyle = '#040b22';
    g.fillRect(x, 256 - h, w, h);
    g.fillStyle = 'rgba(106,174,255,0.18)';
    g.fillRect(x, 256 - h, w, 2);
    for (let i = 0; i < w * h / 500; i++) {
      g.fillStyle = Math.random() < 0.85 ? 'rgba(160,200,255,0.55)' : 'rgba(255,200,61,0.6)';
      g.fillRect(x + rand(3, w - 5), 256 - h + rand(6, h - 4), 2, 2);
    }
    if (Math.random() < 0.15) { g.fillStyle = '#6aaeff'; g.fillRect(x + w / 2, 256 - h - 14, 2, 14); }
    x += w + rand(-10, 8);
  }
  return tex(c);
}

function coinFaceTexture() {
  const [c, g] = canvas(256, 256);
  const grd = g.createRadialGradient(100, 90, 10, 128, 128, 128);
  grd.addColorStop(0, '#fff1b8'); grd.addColorStop(0.45, '#ffc83d'); grd.addColorStop(1, '#a8740a');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(120,80,0,.7)'; g.lineWidth = 10;
  g.beginPath(); g.arc(128, 128, 108, 0, Math.PI * 2); g.stroke();
  // raised chip emblem
  const chip = (dx, dy, fill) => {
    g.fillStyle = fill;
    for (let i = 0; i < 4; i++) {
      const o = -36 + i * 24;
      g.fillRect(128 + o - 5 + dx, 52 + dy, 10, 22); g.fillRect(128 + o - 5 + dx, 182 + dy, 10, 22);
      g.fillRect(52 + dx, 128 + o - 5 + dy, 22, 10); g.fillRect(182 + dx, 128 + o - 5 + dy, 22, 10);
    }
    g.fillRect(72 + dx, 72 + dy, 112, 112);
  };
  chip(4, 5, 'rgba(110,70,0,.8)');      // shadow
  chip(0, 0, '#ffe08a');                 // raised face
  g.fillStyle = '#c98f12'; g.fillRect(86, 86, 84, 84);
  g.fillStyle = '#fff4cc';
  g.font = 'bold 50px "Press Start 2P", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('AI', 130, 134);
  return tex(c);
}

// vertical white→transparent gradient (top bright), for cones and trails
function fadeTexture() {
  const [c, g] = canvas(4, 128);
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 4, 128);
  return tex(c);
}

function glowTexture() {
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return tex(c);
}

function horizonTexture() {
  const [c, g] = canvas(4, 128);
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, 'rgba(3,8,20,0)');
  grd.addColorStop(0.7, 'rgba(26,115,255,.35)');
  grd.addColorStop(1, 'rgba(106,174,255,.6)');
  g.fillStyle = grd; g.fillRect(0, 0, 4, 128);
  return tex(c);
}

/* Wet-road reflection shader: the mirror image is softened vertically and
   rippled slightly, so it reads as rain on asphalt, not a perfect mirror. */
function wetShader() {
  return {
    name: 'WetRoadShader',
    uniforms: {
      color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
      strength: { value: 0.85 }, scroll: { value: 0 },
    },
    vertexShader: /* glsl */`
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      varying vec3 vPos;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vUv = textureMatrix * vec4(position, 1.0);
        vPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform float strength;
      uniform float scroll;
      varying vec4 vUv;
      varying vec3 vPos;
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        vec2 uv = vUv.xy / vUv.w;
        float z = vPos.z + scroll;
        float n = sin(z * 1.7) * sin(vPos.x * 3.1 + z * 0.6) + 0.5 * sin(z * 4.3 + vPos.x * 1.3);
        uv.x += n * 0.0011;
        vec3 c = texture2D(tDiffuse, uv).rgb * 0.3;
        c += texture2D(tDiffuse, uv + vec2(0.0, 0.009)).rgb * 0.2;
        c += texture2D(tDiffuse, uv - vec2(0.0, 0.009)).rgb * 0.2;
        c += texture2D(tDiffuse, uv + vec2(0.0, 0.022)).rgb * 0.15;
        c += texture2D(tDiffuse, uv - vec2(0.0, 0.022)).rgb * 0.15;
        gl_FragColor = vec4(c * color * strength, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
}

/* Player car side profile (z forward-negative, y up) with wheel arches. */
function carProfile() {
  const s = new THREE.Shape();
  s.moveTo(-2.1, 0.32);
  s.lineTo(-2.16, 0.58);
  s.quadraticCurveTo(-2.12, 0.78, -1.8, 0.8);
  s.lineTo(-0.72, 0.94);
  s.lineTo(0.02, 1.3);
  s.quadraticCurveTo(0.48, 1.37, 0.95, 1.29);
  s.lineTo(1.72, 0.99);
  s.lineTo(2.12, 0.93);
  s.quadraticCurveTo(2.2, 0.62, 2.14, 0.36);
  s.lineTo(1.8, 0.3);
  s.absarc(1.3, 0.38, 0.47, 0, Math.PI, false);
  s.lineTo(0.83, 0.3);
  s.lineTo(-0.83, 0.3);
  s.absarc(-1.3, 0.38, 0.47, 0, Math.PI, false);
  s.lineTo(-1.8, 0.3);
  s.lineTo(-2.1, 0.32);
  return s;
}
function glassProfile() {
  const s = new THREE.Shape();
  s.moveTo(-0.66, 0.93);
  s.lineTo(0.02, 1.3);
  s.quadraticCurveTo(0.48, 1.37, 0.95, 1.29);
  s.lineTo(1.68, 0.99);
  s.lineTo(1.6, 0.93);
  s.lineTo(-0.66, 0.93);
  return s;
}
function extrudeSide(shape, depth, bevel) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.72, bevelSegments: 5, curveSegments: 20,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate(depth / 2, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

/* =====================================================================
   HUD
   ===================================================================== */
const HUD_HTML = `
  <canvas class="game-canvas is-pixelated"></canvas>
  <div class="hud">
    <canvas class="wipe-shot" data-wipe hidden></canvas>
    <div class="wipe-line" data-wipeline hidden></div>
    <div class="hud-fps hex">
      <div class="hud-fps-row"><span class="hud-k">FPS</span><span class="hud-v" data-fps>--</span></div>
      <div class="hud-mode" data-hudmode>NORMAL PC</div>
    </div>
    <div class="hud-top">
      <div class="hud-coins">
        <span class="hud-slot" data-slot="0" data-sprite-coin></span>
        <span class="hud-slot" data-slot="1" data-sprite-coin></span>
        <span class="hud-slot" data-slot="2" data-sprite-coin></span>
      </div>
      <div class="hud-meta"><span data-time>0:00</span><span class="hud-sep">·</span><span>CRASHES <b data-crashes>0</b></span></div>
    </div>
    <div class="hud-warn" data-warn hidden>&#9888; ${COPY.lag}</div>
    <div class="hud-banner" data-banner>
      <div class="banner-kicker" data-bkicker></div>
      <div class="banner-title" data-btitle></div>
      <div class="banner-note" data-bnote></div>
    </div>
    <div class="hud-flash" data-flash></div>
    <button class="hex hex-btn touch-btn touch-btn--left" data-steer="-1" aria-label="Steer left">&#9664;</button>
    <button class="hex hex-btn touch-btn touch-btn--right" data-steer="1" aria-label="Steer right">&#9654;</button>
  </div>`;

/* =====================================================================
   Game
   ===================================================================== */
function createGame(root, { onEnd }) {
  root.innerHTML = HUD_HTML;
  root.querySelectorAll('[data-sprite-coin]').forEach(el => { el.innerHTML = sprite('coin'); });
  const $ = s => root.querySelector(s);
  const ui = {
    canvas: $('canvas.game-canvas'), fps: $('[data-fps]'), mode: $('[data-hudmode]'),
    time: $('[data-time]'), crashes: $('[data-crashes]'), warn: $('[data-warn]'),
    banner: $('[data-banner]'), bKicker: $('[data-bkicker]'), bTitle: $('[data-btitle]'), bNote: $('[data-bnote]'),
    flash: $('[data-flash]'), wipe: $('[data-wipe]'), wipeLine: $('[data-wipeline]'),
    slots: [...root.querySelectorAll('[data-slot]')],
  };

  /* ---------- Renderer ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas: ui.canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const navy = new THREE.Color(COL.navy);
  scene.background = navy;
  scene.fog = new THREE.Fog(COL.navy, 55, 165);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
  camera.position.set(0, 3.7, 8.4);
  let baseFov = 62;

  /* ---------- Textures & materials (basic = normal PC, rich = AI PC) ---------- */
  const [winMap, winGlow] = windowTextures();
  const T = {
    roadBasic: roadTexture('basic'), roadWet: roadTexture('wet'), roadSolid: roadTexture('basic'),
    roadLines: roadTexture('lines'), win: winMap, winGlow, glow: glowTexture(), horizon: horizonTexture(),
    skyline: skylineTexture(), coin: coinFaceTexture(), fade: fadeTexture(),
  };
  T.roadSolid.magFilter = THREE.LinearFilter; T.roadSolid.minFilter = THREE.LinearMipmapLinearFilter; T.roadSolid.generateMipmaps = true;
  const B = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
  const S = o => new THREE.MeshStandardMaterial(o);
  const roadWetMat = S({ map: T.roadWet, transparent: true, roughness: 0.35, metalness: 0.2, emissive: 0xffffff, emissiveMap: T.roadLines, emissiveIntensity: 0.35, depthWrite: false });
  const roadSolidMat = S({ map: T.roadSolid, roughness: 0.32, metalness: 0.45, emissive: 0xffffff, emissiveMap: T.roadLines, emissiveIntensity: 0.35 });
  const MATS = {
    basic: {
      road: B(0xffffff, { map: T.roadBasic }),
      ground: B(0x050c22),
      building: B(0x0c1c48),
      lampPole: B(0x22305a),
      lampCap: B(COL.blueHi),
    },
    rich: {
      road: roadWetMat,
      ground: S({ color: 0x040a1c, roughness: 0.95, metalness: 0 }),
      building: S({ map: T.win, emissive: 0xffffff, emissiveMap: T.winGlow, emissiveIntensity: 1.1, roughness: 0.45, metalness: 0.5 }),
      lampPole: S({ color: 0x1b2440, roughness: 0.4, metalness: 0.8 }),
      lampCap: S({ color: COL.blueHi, emissive: COL.blueHi, emissiveIntensity: 1.8 }),
    },
  };
  const RECEIVE = new Set(['road', 'ground']);

  let mode = 'basic';
  const swaps = new Set();
  function skin(mesh, key) {
    mesh.userData.mk = key;
    mesh.material = MATS[mode][key];
    mesh.receiveShadow = mode === 'rich' && RECEIVE.has(key);
    swaps.add(mesh);
    return mesh;
  }
  function applyMode(m) {
    mode = m;
    swaps.forEach(mesh => skin(mesh, mesh.userData.mk));
  }

  // Shared rich materials for cars
  const paintMat = new THREE.MeshPhysicalMaterial({ color: 0x0e4fd6, metalness: 0.75, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 2.2 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x03060f, metalness: 0.9, roughness: 0.04, envMapIntensity: 2.2, clearcoat: 1 });
  const tireMat = S({ color: 0x0b0e16, roughness: 0.85 });
  const rimMat = S({ color: 0xc9d6f2, metalness: 1, roughness: 0.2 });
  const headMat = S({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 3 });
  const brakeMat = S({ color: COL.blueHi, emissive: COL.blueHi, emissiveIntensity: 2.6 });
  const trafPaint = new THREE.MeshPhysicalMaterial({ color: 0x5d6d96, metalness: 0.6, roughness: 0.3, clearcoat: 0.8, envMapIntensity: 1.3 });
  const trafTail = S({ color: 0xdfe9ff, emissive: 0xcfe0ff, emissiveIntensity: 2.4 });
  const trailMat = new THREE.MeshBasicMaterial({ map: T.fade, color: new THREE.Color(0.6, 0.8, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const basicCarMats = { body: B(COL.blue), cabin: B(COL.deep), wheel: B(0x0b0f1a), trafBody: B(0x8091b8), trafCabin: B(0x26324f), trafLight: B(0xdfe8ff) };

  /* ---------- Lights (affect rich materials only) ---------- */
  const hemi = new THREE.HemisphereLight(COL.blueHi, COL.navy, 0.6);
  const sun = new THREE.DirectionalLight(0xdfe9ff, 1.5);
  sun.position.set(6, 14, 4);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 });
  sun.shadow.bias = -0.0005;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(hemi, sun, sun.target);

  /* ---------- Sky (AI PC stages): gradient dome + distant skyline ---------- */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x01030a) }, mid: { value: new THREE.Color(0x071a4a) }, bottom: { value: new THREE.Color(0x0e3a9c) } },
    vertexShader: 'varying vec3 vW; void main(){ vW = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vW;
      void main(){ float h = vW.y; vec3 c = mix(mid, top, smoothstep(0.02, 0.45, h));
        c = mix(c, bottom, smoothstep(0.12, 0.0, abs(h)) * 0.9);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  scene.add(sky);
  const skyline = new THREE.Mesh(new THREE.PlaneGeometry(900, 110),
    new THREE.MeshBasicMaterial({ map: T.skyline, transparent: true, fog: false, depthWrite: false }));
  skyline.position.set(0, 40, -300);
  scene.add(skyline);
  const horizon = new THREE.Mesh(new THREE.PlaneGeometry(600, 60),
    new THREE.MeshBasicMaterial({ map: T.horizon, transparent: true, fog: false, depthWrite: false }));
  horizon.position.set(0, 18, -230);
  scene.add(horizon);

  /* ---------- Road, reflection, ground ---------- */
  const ROAD_LEN = 400;
  const roadGeo = new THREE.PlaneGeometry(10, ROAD_LEN);
  const road = skin(new THREE.Mesh(roadGeo), 'road');
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.01, -ROAD_LEN / 2 + 20);
  road.renderOrder = 1;
  scene.add(road);

  const reflector = new Reflector(new THREE.PlaneGeometry(10, ROAD_LEN), {
    textureWidth: 512, textureHeight: 512, color: 0x9fb4e0, clipBias: 0.003, shader: wetShader(), multisample: 0,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(0, 0, -ROAD_LEN / 2 + 20);
  {
    const orig = reflector.onBeforeRender;
    reflector.onBeforeRender = (...args) => {
      // hide the road surface + overlays while the mirror image is drawn
      road.visible = false; rain.visible = false;
      orig.apply(reflector, args);
      road.visible = true; rain.visible = stage >= 3;
    };
  }
  scene.add(reflector);

  const ground = skin(new THREE.Mesh(new THREE.PlaneGeometry(400, ROAD_LEN)), 'ground');
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.02, -ROAD_LEN / 2 + 20);
  scene.add(ground);

  const grid = new THREE.GridHelper(400, 100, COL.blue, COL.blue);
  grid.material.transparent = true;
  grid.material.opacity = 0.22;
  grid.position.set(0, -0.01, -170);
  scene.add(grid);

  /* ---------- City (recycled) ---------- */
  const SPAN = 200;
  const buildings = [];
  const signs = [];
  const edgeMat = new THREE.LineBasicMaterial({ color: COL.blue, transparent: true, opacity: 0.85 });
  const signGeo = new THREE.PlaneGeometry(1, 0.25);
  const signMats = COPY.signs.map((t, i) => new THREE.MeshBasicMaterial({ map: signTexture(t, i), transparent: true }));
  let signIdx = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 18; i++) {
      const w = rand(3, 6), h = rand(6, 22), d = rand(4, 9);
      const geo = new THREE.BoxGeometry(w, h, d);
      // scale UVs so windows stay the same size on every building; roofs get plain wall
      const uv = geo.attributes.uv;
      for (let f = 0; f < 6; f++) {
        for (let k = 0; k < 4; k++) {
          const idx = f * 4 + k;
          if (f === 2 || f === 3) { uv.setXY(idx, 0.02, 0.02); continue; }
          uv.setXY(idx, uv.getX(idx) * (f < 2 ? d : w) / 8.8, uv.getY(idx) * h / 8.8);
        }
      }
      const m = skin(new THREE.Mesh(geo), 'building');
      m.position.set(side * rand(11, 22), h / 2, -i * (SPAN / 18) + 10);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
      m.add(edges);
      m.userData.edges = edges;
      if (Math.random() < 0.45) {
        const sw = Math.min(d * 0.85, 6.5);
        const sign = new THREE.Mesh(signGeo, signMats[signIdx++ % signMats.length]);
        sign.scale.set(sw, sw, 1);
        sign.position.set(-side * (w / 2 + 0.06), clamp(rand(-h / 2 + 4, h / 2 - 2), -h / 2 + 3, h / 2 - 1), 0);
        sign.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        m.add(sign);
        signs.push(sign);
      }
      scene.add(m);
      buildings.push(m);
    }
  }

  const lamps = [];
  const poleGeo = new THREE.BoxGeometry(0.18, 3.2, 0.18);
  const capGeo = new THREE.BoxGeometry(0.9, 0.16, 0.3);
  for (let i = 0; i < 20; i++) {
    for (const side of [-1, 1]) {
      const g = new THREE.Group();
      const pole = skin(new THREE.Mesh(poleGeo), 'lampPole');
      pole.position.y = 1.6;
      const cap = skin(new THREE.Mesh(capGeo), 'lampCap');
      cap.position.set(-side * 0.35, 3.2, 0);
      g.add(pole, cap);
      g.position.set(side * 5.8, 0, -i * 10);
      scene.add(g);
      lamps.push(g);
    }
  }

  /* ---------- Player car: blocky (normal) and detailed (AI upscaled) ---------- */
  const car = new THREE.Group();
  scene.add(car);

  const basicCar = new THREE.Group();
  {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 3.8), basicCarMats.body);
    body.position.y = 0.6;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 1.8), basicCarMats.cabin);
    cabin.position.set(0, 1.25, 0.3);
    basicCar.add(body, cabin);
    for (const [x, z] of [[-0.95, -1.25], [0.95, -1.25], [-0.95, 1.25], [0.95, 1.25]]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.55, 0.8), basicCarMats.wheel);
      w.position.set(x, 0.3, z);
      basicCar.add(w);
    }
  }
  car.add(basicCar);

  const richCar = new THREE.Group();
  const richWheels = [];
  const underglowMat = new THREE.MeshBasicMaterial({ color: COL.blue, map: T.glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const coneMat = new THREE.MeshBasicMaterial({ map: T.fade, color: 0xcfe0ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const cones = [];
  {
    const body = new THREE.Mesh(extrudeSide(carProfile(), 1.62, 0.16), paintMat);
    const glass = new THREE.Mesh(extrudeSide(glassProfile(), 1.62, 0.172), glassMat);
    richCar.add(body, glass);
    for (const x of [-1, 1]) {
      const mirror = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.14, 0.12, 2, 0.05), paintMat);
      mirror.position.set(x * 1.03, 1.0, -0.55);
      richCar.add(mirror);
    }
    // rear wing on two posts, diffuser and a full-width light bar
    const wing = new THREE.Mesh(new RoundedBoxGeometry(1.9, 0.07, 0.42, 2, 0.03), paintMat);
    wing.position.set(0, 1.27, 2.02);
    const postGeo = new RoundedBoxGeometry(0.07, 0.2, 0.16, 2, 0.02);
    for (const x of [-0.55, 0.55]) { const post = new THREE.Mesh(postGeo, glassMat); post.position.set(x, 1.15, 2.02); richCar.add(post); }
    const diffuser = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.16, 0.12, 2, 0.05), glassMat);
    diffuser.position.set(0, 0.42, 2.3);
    const bar = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.04, 0.04, 1, 0.015), brakeMat);
    bar.position.set(0, 0.84, 2.32);
    richCar.add(wing, diffuser, bar);

    const tireGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 28);
    const rimGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.32, 14);
    for (const [x, z] of [[-0.84, -1.3], [0.84, -1.3], [-0.84, 1.3], [0.84, 1.3]]) {
      const w = new THREE.Group();
      w.add(new THREE.Mesh(tireGeo, tireMat), new THREE.Mesh(rimGeo, rimMat));
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.4, z);
      richCar.add(w);
      richWheels.push(w);
    }
    const coneGeo = new THREE.ConeGeometry(2.4, 15, 24, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 0, -7.5);
    for (const x of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.12, 0.1, 2, 0.04), headMat);
      hl.position.set(x, 0.66, -2.2);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: 0xdfeaff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
      glow.scale.set(1.6, 1.0, 1);
      glow.position.set(x, 0.66, -2.35);
      const spot = new THREE.SpotLight(0xe6efff, 60, 45, 0.38, 0.6, 1.4);
      spot.position.set(x, 0.7, -2.1);
      spot.target.position.set(x * 1.5, 0, -22);
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(x, 0.66, -2.3);
      cone.rotation.x = -0.06;
      cone.visible = false;
      cones.push(cone);
      const brake = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.13, 0.08, 2, 0.04), brakeMat);
      brake.position.set(x * 1.2, 0.84, 2.3);
      richCar.add(hl, glow, spot, spot.target, cone, brake);
    }
    const under = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 5.4), underglowMat);
    under.rotation.x = -Math.PI / 2;
    under.position.y = 0.03;
    richCar.add(under);
    richCar.traverse(o => { if (o.isMesh && o.material !== coneMat && o.material !== underglowMat) o.castShadow = true; });
  }
  richCar.visible = false;
  car.add(richCar);
  const carMeshes = [];
  car.traverse(o => { if ((o.isMesh || o.isSprite) && !cones.includes(o)) carMeshes.push(o); });
  let carShown = true;

  /* ---------- Player light trails (stage 4) ---------- */
  const TRAIL_N = 16;
  const trailHist = new Array(TRAIL_N).fill(0);
  const trailPos = new Float32Array(2 * TRAIL_N * 2 * 3);
  const trailCol = new Float32Array(2 * TRAIL_N * 2 * 3);
  const trailIdx = [];
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < TRAIL_N; i++) {
      const k = 1 - i / (TRAIL_N - 1);
      const c = new THREE.Color(COL.blueHi).multiplyScalar(1.3 * k * k);
      for (let s = 0; s < 2; s++) trailCol.set([c.r, c.g, c.b], ((r * TRAIL_N + i) * 2 + s) * 3);
      if (i < TRAIL_N - 1) {
        const a = (r * TRAIL_N + i) * 2;
        trailIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
  trailGeo.setIndex(trailIdx);
  const trails = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  trails.frustumCulled = false;
  trails.visible = false;
  scene.add(trails);

  /* ---------- Traffic: blocky + detailed versions ---------- */
  const TG = {
    body: new THREE.BoxGeometry(1.9, 0.8, 3.9), cabin: new THREE.BoxGeometry(1.6, 0.6, 2.0), light: new THREE.BoxGeometry(1.7, 0.22, 0.06),
    rBody: new RoundedBoxGeometry(1.95, 0.62, 4.0, 4, 0.24), rCabin: new RoundedBoxGeometry(1.6, 0.55, 2.0, 4, 0.24),
    rTail: new RoundedBoxGeometry(1.7, 0.1, 0.08, 2, 0.04), axle: new THREE.CylinderGeometry(0.38, 0.38, 1.86, 20),
    trail: new THREE.PlaneGeometry(0.22, 4.5),
  };
  TG.axle.rotateZ(Math.PI / 2);
  TG.trail.rotateX(-Math.PI / 2);
  const traffic = [];
  function spawnTraffic(lane, zOffset = 0) {
    const g = new THREE.Group();
    const basic = new THREE.Group();
    const b1 = new THREE.Mesh(TG.body, basicCarMats.trafBody); b1.position.y = 0.62;
    const b2 = new THREE.Mesh(TG.cabin, basicCarMats.trafCabin); b2.position.set(0, 1.3, 0.3);
    const b3 = new THREE.Mesh(TG.light, basicCarMats.trafLight); b3.position.set(0, 0.8, 1.97);
    basic.add(b1, b2, b3);
    const rich = new THREE.Group();
    const r1 = new THREE.Mesh(TG.rBody, trafPaint); r1.position.y = 0.62;
    const r2 = new THREE.Mesh(TG.rCabin, glassMat); r2.position.set(0, 1.12, 0.3);
    const r3 = new THREE.Mesh(TG.rTail, trafTail); r3.position.set(0, 0.8, 2.0);
    const a1 = new THREE.Mesh(TG.axle, tireMat); a1.position.set(0, 0.38, -1.3);
    const a2 = new THREE.Mesh(TG.axle, tireMat); a2.position.set(0, 0.38, 1.3);
    [r1, r2, a1, a2].forEach(m => { m.castShadow = true; });
    rich.add(r1, r2, r3, a1, a2);
    for (const x of [-0.6, 0.6]) {
      const t = new THREE.Mesh(TG.trail, trailMat);
      t.position.set(x, 0.8, 2.0 + 2.25);
      rich.add(t);
    }
    basic.visible = mode === 'basic';
    rich.visible = mode === 'rich';
    g.add(basic, rich);
    g.userData = { hit: false, vx: 0, vy: 0, spin: 0, basic, rich };
    g.position.set(CFG.lanes[lane], 0, CFG.spawnZ + zOffset);
    scene.add(g);
    traffic.push(g);
  }
  function removeTraffic(i) {
    scene.remove(traffic[i]);
    traffic.splice(i, 1);
  }

  /* ---------- Coin ---------- */
  const coinGeo = new THREE.CylinderGeometry(0.85, 0.85, 0.16, 40);
  const coinRimGeo = new THREE.TorusGeometry(0.84, 0.07, 10, 40);
  const coinBasicMat = B(COL.gold);
  const coinFace = S({ map: T.coin, bumpMap: T.coin, bumpScale: 3, metalness: 1, roughness: 0.25, emissive: COL.gold, emissiveIntensity: 0.12, envMapIntensity: 1.8 });
  const coinEdge = S({ color: COL.gold, metalness: 1, roughness: 0.2, envMapIntensity: 2 });
  const coinGlowMat = new THREE.SpriteMaterial({ map: T.glow, color: COL.gold, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.75 });
  let coin = null;
  function styleCoin() {
    if (!coin) return;
    const rich = mode === 'rich';
    coin.userData.disc.material = rich ? [coinEdge, coinFace, coinFace] : coinBasicMat;
    coin.userData.rim.material = rich ? coinEdge : coinBasicMat;
    coin.userData.glow.visible = rich;
  }
  function spawnCoin() {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(coinGeo);
    disc.rotation.x = Math.PI / 2;
    disc.rotation.y = Math.PI / 2;
    const rim = new THREE.Mesh(coinRimGeo);
    const glow = new THREE.Sprite(coinGlowMat);
    glow.scale.set(4, 4, 1);
    g.add(disc, rim, glow);
    g.userData = { disc, rim, glow };
    g.position.set(CFG.lanes[randInt(0, 2)], 1.3, CFG.spawnZ);
    scene.add(g);
    coin = g;
    styleCoin();
    coinSpawned = true;
    spawnAcc = -20;
  }

  /* ---------- Particles ---------- */
  function lineField(n, len, fill) {
    const pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) fill(pos, i);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return geo;
  }
  const STREAKS = 110;
  const streakGeo = lineField(STREAKS, 3, (p, i) => {
    const x = (Math.random() < 0.5 ? -1 : 1) * rand(5, 20), y = rand(0.3, 6), z = rand(-160, 12), l = rand(2, 5);
    p.set([x, y, z, x, y, z - l], i * 6);
  });
  const streaks = new THREE.LineSegments(streakGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(0.5, 0.8, 1.6), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
  streaks.frustumCulled = false;
  streaks.visible = false;
  scene.add(streaks);

  const RAIN = 700;
  const rainGeo = lineField(RAIN, 0.6, (p, i) => {
    const x = rand(-16, 16), y = rand(0, 14), z = rand(-60, 10);
    p.set([x, y, z, x + 0.05, y + 0.55, z - 0.3], i * 6);
  });
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xa9c8ff, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false }));
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  const BURST = 90;
  const burstPos = new Float32Array(BURST * 3);
  const burstVel = new Float32Array(BURST * 3);
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPos, 3));
  const burstMat = new THREE.PointsMaterial({ color: COL.gold, size: 0.28, map: T.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const burst = new THREE.Points(burstGeo, burstMat);
  burst.visible = false;
  burst.frustumCulled = false;
  scene.add(burst);
  let burstLife = 0;
  function fireBurst(at) {
    for (let i = 0; i < BURST; i++) {
      burstPos[i * 3] = at.x; burstPos[i * 3 + 1] = at.y; burstPos[i * 3 + 2] = at.z;
      const a = Math.random() * Math.PI * 2, u = rand(-1, 1), s = rand(4, 10), r = Math.sqrt(1 - u * u);
      burstVel[i * 3] = r * Math.cos(a) * s; burstVel[i * 3 + 1] = Math.abs(u) * s + 2; burstVel[i * 3 + 2] = r * Math.sin(a) * s;
    }
    burstGeo.attributes.position.needsUpdate = true;
    burstLife = 1;
    burst.visible = true;
  }

  /* ---------- Post-processing (stage 4 bloom) ---------- */
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.45, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---------- State ---------- */
  let stage = 0;                // 0 normal, 1 +frame gen, 2 +AI upscaling, 3 +reduced lag
  let quality = 0;
  let dist = 0, stageDist = 0, congDist = 0, elapsed = 0;
  let congestion = false, stutter = false, coinSpawned = false, ending = false;
  let spawnAcc = -70, nextGap = 28, prevFree = 1;
  let lane = 1, carX = 0, carTilt = 0;
  let crashT = 0, invulnT = 0, crashes = 0, shake = 0;
  let raf = 0, last = performance.now(), lastRender = 0;
  let hitchUntil = 0, nextHitch = 0, stutterInterval = 40;
  let framesWin = 0, fpsWinStart = performance.now();
  let perfAcc = 0, perfFrames = 0, perfWinStart = performance.now(), perfHoldUntil = 0;
  let endTimer = 0, bannerTimer = 0, wipeTimer = 0;
  let destroyed = false;
  const frames = { before: null, after: null };

  /* ---------- Stage visuals ---------- */
  function setStage(s) {
    stage = s;
    const rich = s >= 2, neon = s >= 3;
    applyMode(rich ? 'rich' : 'basic');
    basicCar.visible = !rich;
    richCar.visible = rich;
    for (const t of traffic) { t.userData.basic.visible = !rich; t.userData.rich.visible = rich; }
    styleCoin();
    hemi.visible = sun.visible = rich;
    scene.background = rich ? null : navy;
    sky.visible = skyline.visible = rich;
    buildings.forEach(b => { b.userData.edges.visible = rich; });
    signs.forEach(sg => { sg.visible = rich; });
    ui.canvas.classList.toggle('is-pixelated', !rich);
    streaks.visible = rain.visible = trails.visible = neon;
    cones.forEach(c => { c.visible = neon; });
    trailMat.visible = neon;
    underglowMat.opacity = neon ? 0.9 : 0;
    edgeMat.color.setRGB(...(neon ? [0.25, 0.7, 2.4] : [0.1, 0.45, 1]));
    MATS.rich.lampCap.emissiveIntensity = neon ? 2.6 : 1.8;
    MATS.rich.building.emissiveIntensity = neon ? 1.5 : 1.1;
    roadWetMat.emissiveIntensity = roadSolidMat.emissiveIntensity = neon ? 0.7 : 0.35;
    signMats.forEach(m => m.color.setScalar(neon ? 1.6 : 1));
    grid.material.opacity = neon ? 0.45 : 0.22;
    ui.mode.textContent = COPY.modes[s];
    root.classList.toggle('is-neon', neon);
    perfHoldUntil = performance.now() + 1500;
    applyQuality(quality);
  }

  function applyQuality(q) {
    quality = q;
    const Q = QUALITY[q];
    const rich = stage >= 2;
    reflector.visible = rich && Q.reflect > 0;
    MATS.rich.road = Q.reflect > 0 ? roadWetMat : roadSolidMat;
    if (mode === 'rich') skin(road, 'road');
    sun.castShadow = rich && Q.shadow > 0;
    if (Q.shadow && sun.shadow.mapSize.x !== Q.shadow) {
      sun.shadow.mapSize.set(Q.shadow, Q.shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    perfHoldUntil = performance.now() + 1500;
    resize();
  }

  function resize() {
    const w = root.clientWidth || window.innerWidth;
    const h = root.clientHeight || window.innerHeight;
    const Q = QUALITY[quality];
    const pr = stage < 2 ? CFG.lowResHeight / h : Math.min(window.devicePixelRatio || 1, Q.pr);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    const bs = Math.max(Q.bloom, 0.3);
    bloom.resolution.set(w * pr * bs, h * pr * bs);
    if (Q.reflect > 0) reflector.getRenderTarget().setSize(Math.round(w * pr * Q.reflect), Math.round(h * pr * Q.reflect));
    camera.aspect = w / h;
    baseFov = w / h < 1 ? 78 : 62;
    camera.updateProjectionMatrix();
  }

  /* ---------- HUD helpers ---------- */
  function showBanner(kicker, title, note, ms = 2800, kind = '') {
    ui.bKicker.textContent = kicker;
    ui.bTitle.textContent = title;
    ui.bNote.textContent = note;
    ui.banner.className = `hud-banner ${kind}`;
    void ui.banner.offsetWidth;
    ui.banner.classList.add('is-on');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => ui.banner.classList.remove('is-on'), ms);
  }
  function flash(kind) {
    ui.flash.className = 'hud-flash';
    void ui.flash.offsetWidth;
    ui.flash.classList.add(`is-${kind}`);
  }

  /* Freeze the current (pixelated) frame on top, then scan it away left→right. */
  function startWipe() {
    render();
    const src = renderer.domElement;
    ui.wipe.width = src.width; ui.wipe.height = src.height;
    ui.wipe.getContext('2d').drawImage(src, 0, 0);
    ui.wipe.hidden = ui.wipeLine.hidden = false;
    ui.wipe.classList.remove('is-wiping'); ui.wipeLine.classList.remove('is-wiping');
    void ui.wipe.offsetWidth;
    ui.wipe.classList.add('is-wiping'); ui.wipeLine.classList.add('is-wiping');
    clearTimeout(wipeTimer);
    wipeTimer = setTimeout(() => { ui.wipe.hidden = ui.wipeLine.hidden = true; }, 1100);
  }

  /* Small still for the game over before/after comparison. */
  function captureFrame() {
    render();
    const src = renderer.domElement;
    const [c, g] = canvas(480, 270);
    g.imageSmoothingEnabled = stage >= 2;
    const ar = 16 / 9;
    let sw = src.width, sh = src.width / ar;
    if (sh > src.height) { sh = src.height; sw = sh * ar; }
    g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, 480, 270);
    return c.toDataURL('image/jpeg', 0.85);
  }

  /* ---------- Input ---------- */
  function steer(dir) { if (!ending) lane = clamp(lane + dir, 0, 2); }
  function onKey(e) {
    if (e.repeat) return;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { steer(-1); e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { steer(1); e.preventDefault(); }
  }
  function onSteerBtn(e) {
    const b = e.target.closest('[data-steer]');
    if (!b) return;
    e.preventDefault();
    steer(Number(b.dataset.steer));
  }
  window.addEventListener('keydown', onKey);
  root.addEventListener('pointerdown', onSteerBtn);
  window.addEventListener('resize', resize);

  /* ---------- Spawning ---------- */
  function spawnRow(base = 0) {
    if (congestion) {
      const free = clamp(prevFree + randInt(-1, 1), 0, 2);
      prevFree = free;
      for (let l = 0; l < 3; l++) if (l !== free) spawnTraffic(l, base + rand(-1.5, 1.5));
      return;
    }
    if (Math.random() < 0.15) return;
    const l = randInt(0, 2);
    spawnTraffic(l, base + rand(-2, 2));
    if (stage >= 1 && Math.random() < 0.3) {
      const other = l === 1 ? (Math.random() < 0.5 ? 0 : 2) : 1;
      spawnTraffic(other, base + rand(6, 9));
    }
  }

  /* ---------- Story events ---------- */
  function collectCoin() {
    const idx = stage;
    fireBurst(coin.position.clone());
    scene.remove(coin);
    coin = null;
    coinSpawned = false;
    ui.slots[idx].classList.add('is-filled');
    flash('gold');
    showBanner(COPY.kicker, COPY.upgrades[idx].title, COPY.upgrades[idx].note, 3400, 'is-upgrade');
    if (idx === 2) { congestion = false; stutter = false; ui.warn.hidden = true; }
    if (idx === 1) startWipe();
    setStage(idx + 1);
    stageDist = 0;
  }

  function crash(obs) {
    crashes++;
    ui.crashes.textContent = crashes;
    crashT = CFG.crashRecover;
    invulnT = CFG.invulnerable;
    shake = 0.6;
    Object.assign(obs.userData, {
      hit: true, vx: Math.sign(obs.position.x - carX || (Math.random() - 0.5)) * rand(8, 12), vy: rand(5, 8), spin: rand(-6, 6),
    });
    flash('hit');
    showBanner('', COPY.crash, COPY.crashSub, 1200, 'is-crash');
  }

  function finish() {
    ending = true;
    if (!frames.after) frames.after = captureFrame();
    showBanner('', COPY.finish, '', 2200, 'is-upgrade');
    endTimer = setTimeout(() => {
      if (destroyed) return;
      onEnd({ upgrades: COPY.upgrades.map(u => u.title), timeSec: Math.round(elapsed), crashes, frames });
    }, 2000);
  }

  /* ---------- Simulation step (always smooth, fixed step) ---------- */
  function update(h) {
    elapsed += ending ? 0 : h;
    if (crashT > 0) crashT = Math.max(0, crashT - h);
    if (invulnT > 0) invulnT = Math.max(0, invulnT - h);
    const speedMul = crashT > 0 ? CFG.crashSlow + (1 - CFG.crashSlow) * (1 - crashT / CFG.crashRecover) : 1;
    const sp = CFG.speed * speedMul * (ending ? 0.6 : 1);
    const rel = Math.max(sp - CFG.trafficSpeed, 3);
    const d = sp * h;
    dist += d; stageDist += d;
    if (congestion) congDist += d;

    // Scrolling world
    T.roadBasic.offset.y = T.roadWet.offset.y = T.roadSolid.offset.y = T.roadLines.offset.y = dist / 10;
    reflector.material.uniforms.scroll.value = dist;
    grid.position.z = -170 + (dist % 4);
    for (const b of buildings) { b.position.z += d; if (b.position.z > 25) b.position.z -= SPAN; }
    for (const l of lamps) { l.position.z += d; if (l.position.z > 15) l.position.z -= 200; }

    if (!ending) {
      spawnAcc += rel * h;
      if (spawnAcc >= nextGap) {
        spawnRow();
        spawnAcc = 0;
        nextGap = congestion ? rand(13, 16) : rand(24, 34);
      }
    }

    // Player
    const dx = CFG.lanes[lane] - carX;
    carX += dx * Math.min(1, 11 * h);
    carTilt += (-dx * 0.12 - carTilt) * Math.min(1, 10 * h);
    car.position.x = carX;
    car.rotation.y = carTilt;
    car.rotation.z = -carTilt * 0.4;
    const blinkOn = invulnT <= 0 || Math.floor(invulnT * 12) % 2 === 0;
    if (blinkOn !== carShown) { carShown = blinkOn; carMeshes.forEach(m => { m.visible = blinkOn; }); }
    for (const w of richWheels) w.rotation.x -= d / 0.4;

    // Light trails follow where the car has been
    trailHist.pop(); trailHist.unshift(carX);
    if (trails.visible) {
      for (let r = 0; r < 2; r++) {
        const off = r ? 0.7 : -0.7;
        for (let i = 0; i < TRAIL_N; i++) {
          const x = trailHist[i] + off, z = 2.35 + i * sp / 60, base = ((r * TRAIL_N + i) * 2) * 3;
          trailPos[base] = x - 0.05; trailPos[base + 1] = 0.84; trailPos[base + 2] = z;
          trailPos[base + 3] = x + 0.05; trailPos[base + 4] = 0.84; trailPos[base + 5] = z;
        }
      }
      trailGeo.attributes.position.needsUpdate = true;
    }

    // Traffic
    for (let i = traffic.length - 1; i >= 0; i--) {
      const o = traffic[i];
      const u = o.userData;
      if (u.hit) {
        o.position.x += u.vx * h; o.position.y += u.vy * h; u.vy -= 22 * h;
        o.rotation.y += u.spin * h; o.rotation.z += u.spin * 0.5 * h;
        o.position.z += rel * 0.5 * h;
        if (o.position.y < -6) removeTraffic(i);
        continue;
      }
      o.position.z += rel * h;
      if (o.position.z > CFG.despawnZ) { removeTraffic(i); continue; }
      if (invulnT <= 0 && !ending && Math.abs(o.position.x - carX) < 1.7 && Math.abs(o.position.z) < 3.8) crash(o);
    }

    // Coin drifts toward the player once close, so it is always collected
    if (coin) {
      coin.position.z += rel * h;
      coin.rotation.y += 3 * h;
      if (coin.position.z > -45) coin.position.x += (carX - coin.position.x) * Math.min(1, 3.5 * h);
      if (Math.abs(coin.position.z) < 2.6 && Math.abs(coin.position.x - carX) < 1.8) collectCoin();
      else if (coin && coin.position.z > 4) { coin.position.z = -2; coin.position.x = carX; }
    }

    // Story
    if (!ending) {
      if (stage === 0 && !frames.before && stageDist > 140) frames.before = captureFrame();
      if (stage === 3 && !frames.after && stageDist > 90) frames.after = captureFrame();
      if (stage === 0 && !coinSpawned && stageDist > CFG.coin1After) spawnCoin();
      if (stage === 1 && !coinSpawned && stageDist > CFG.coin2After) spawnCoin();
      if (stage === 2) {
        if (!congestion && stageDist > CFG.congestionAfter) {
          congestion = true; congDist = 0;
          showBanner('WARNING', COPY.traffic, COPY.trafficSub, 2600, 'is-warn');
        }
        if (congestion && !stutter && congDist > CFG.stutterAfter) { stutter = true; ui.warn.hidden = false; }
        if (congestion && !coinSpawned && congDist > CFG.coin3After) spawnCoin();
      }
      if (stage === 3 && stageDist > CFG.finishAfter) finish();
    }

    // Particles
    if (streaks.visible) {
      const p = streakGeo.attributes.position.array;
      for (let i = 0; i < STREAKS; i++) {
        const o = i * 6, m = sp * 2.2 * h;
        p[o + 2] += m; p[o + 5] += m;
        if (p[o + 2] > 14) { p[o + 2] -= 175; p[o + 5] -= 175; }
      }
      streakGeo.attributes.position.needsUpdate = true;
    }
    if (rain.visible) {
      const p = rainGeo.attributes.position.array;
      for (let i = 0; i < RAIN; i++) {
        const o = i * 6, fy = 16 * h, fz = sp * 0.55 * h;
        p[o + 1] -= fy; p[o + 4] -= fy; p[o + 2] += fz; p[o + 5] += fz;
        if (p[o + 1] < 0 || p[o + 2] > 10) {
          const x = rand(-16, 16) + carX * 0.5, y = rand(8, 14), z = rand(-60, 6);
          p.set([x, y, z, x + 0.05, y + 0.55, z - 0.3], o);
        }
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
    if (burstLife > 0) {
      burstLife -= h * 1.1;
      for (let i = 0; i < BURST; i++) {
        burstPos[i * 3] += burstVel[i * 3] * h;
        burstPos[i * 3 + 1] += burstVel[i * 3 + 1] * h;
        burstPos[i * 3 + 2] += burstVel[i * 3 + 2] * h + rel * h;
        burstVel[i * 3 + 1] -= 12 * h;
      }
      burstGeo.attributes.position.needsUpdate = true;
      burstMat.opacity = Math.max(0, burstLife);
      if (burstLife <= 0) burst.visible = false;
    }

    // Camera (+ a small FOV kick for speed once fully upgraded)
    shake = Math.max(0, shake - h * 1.5);
    const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
    camera.position.x += (carX * 0.55 - camera.position.x) * Math.min(1, 5 * h);
    camera.position.y = 3.7 + sy;
    camera.lookAt(carX * 0.4 + sx, 0.9, -14);
    const fovTarget = baseFov + (stage >= 3 ? 7 * speedMul : 0);
    if (Math.abs(camera.fov - fovTarget) > 0.01) {
      camera.fov += (fovTarget - camera.fov) * Math.min(1, 2.5 * h);
      camera.updateProjectionMatrix();
    }
    sun.position.set(carX + 6, 14, 4);
    sun.target.position.set(carX, 0, -2);
  }

  /* ---------- Frame pacing (the simulated performance) ---------- */
  function shouldRender(now) {
    if (stage === 0) return now - lastRender >= 1000 / CFG.basicFps - 4;
    if (stutter) {
      if (now < hitchUntil) return false;
      if (now >= nextHitch) {
        hitchUntil = now + rand(150, 360);
        nextHitch = hitchUntil + rand(320, 900);
        return false;
      }
      if (now - lastRender < stutterInterval) return false;
      stutterInterval = rand(30, 75);
      return true;
    }
    return now - lastRender >= 1000 / CFG.smoothFps - 4;
  }

  function render() {
    if (stage >= 3 && QUALITY[quality].bloom > 0) composer.render();
    else renderer.render(scene, camera);
  }

  function frame(now) {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    let t = dt;
    while (t > 1e-6) { const h = Math.min(t, 1 / 60); update(h); t -= h; }

    if (shouldRender(now)) {
      render();
      lastRender = now;
      framesWin++;
    }
    // Real-performance guard: only in the smooth AI PC stages, never during the intended lag
    if (stage >= 2 && !stutter && !ending && now > perfHoldUntil) { perfAcc += dt * 1000; perfFrames++; }

    if (now - fpsWinStart >= 500) {
      const fps = Math.min(60, Math.round(framesWin * 1000 / (now - fpsWinStart)));
      ui.fps.textContent = fps;
      ui.fps.className = `hud-v ${fps < 30 ? 'is-low' : fps >= 55 ? 'is-high' : ''}`;
      framesWin = 0; fpsWinStart = now;
      const s = Math.floor(elapsed);
      ui.time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    if (now - perfWinStart >= 1500) {
      if (perfFrames > 25 && perfAcc / perfFrames > 20.5 && quality < QUALITY.length - 1) applyQuality(quality + 1);
      perfAcc = 0; perfFrames = 0; perfWinStart = now;
    }
  }

  /* ---------- Boot ---------- */
  // Capture the lit city as the reflection map for car paint, glass and coins.
  setStage(2);
  {
    car.visible = false; reflector.visible = false;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(scene, 0.02, 0.1, 400).texture;
    pmrem.dispose();
    car.visible = true;
    reflector.visible = QUALITY[quality].reflect > 0;
  }
  // Pre-compile the rich + neon materials so upgrades don't hitch.
  setStage(3);
  renderer.compile(scene, camera);
  composer.render();
  setStage(0);
  // Dev shortcut: index.html#game&stage=2 starts with upgrades already unlocked
  const devStage = Number((location.hash.match(/stage=(\d)/) || [])[1] || 0);
  for (let i = 0; i < Math.min(devStage, 3); i++) ui.slots[i].classList.add('is-filled');
  if (devStage) setStage(Math.min(devStage, 3));
  if (devStage === 2 && /jam/.test(location.hash)) { stageDist = CFG.congestionAfter; congDist = CFG.stutterAfter; congestion = stutter = true; ui.warn.hidden = false; }
  if (devStage) { // traffic already on the road
    for (let z = -26; z > CFG.spawnZ + 10; z -= congestion ? 14 : 28) spawnRow(z - CFG.spawnZ);
    spawnAcc = 0;
  }
  resize();
  raf = requestAnimationFrame(t => { last = t; lastRender = 0; frame(t); });

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      clearTimeout(endTimer); clearTimeout(bannerTimer); clearTimeout(wipeTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', resize);
      root.removeEventListener('pointerdown', onSteerBtn);
      const mats = new Set();
      scene.traverse(o => {
        o.geometry?.dispose();
        [].concat(o.material || []).forEach(m => mats.add(m));
      });
      Object.values(TG).forEach(g => g.dispose());
      [coinGeo, coinRimGeo].forEach(g => g.dispose());
      [...Object.values(MATS.basic), ...Object.values(MATS.rich), roadWetMat, roadSolidMat, coinFace, coinEdge, coinBasicMat,
        ...Object.values(basicCarMats), trafPaint, trafTail, trailMat, ...signMats].forEach(m => mats.add(m));
      mats.forEach(m => m.dispose());
      Object.values(T).forEach(t => t.dispose());
      signMats.forEach(m => m.map?.dispose());
      scene.environment?.dispose();
      reflector.dispose();
      composer.dispose();
      rt.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      root.innerHTML = '';
    },
  };
}

window.LevelUpGame = { load: loadGame, COPY };
})();
