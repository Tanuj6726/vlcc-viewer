import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/* =========================================================================
   VLCC DIGITAL TWIN — procedural tanker build + interactive viewer
   Units: meters. X = length (bow +X / stern -X). Y = up. Z = beam (port/stbd).
   ========================================================================= */

const LOADING_STEPS = [
  "Initializing vessel geometry…",
  "Building hull plating…",
  "Placing deck machinery…",
  "Rigging mooring equipment…",
  "Loading ship systems…",
  "Preparing navigation interface…",
  "Calibrating instrument overlay…"
];

const loadingBar = document.getElementById('loading-bar');
const loadingStatus = document.getElementById('loading-status');
const loadingScreen = document.getElementById('loading-screen');
let loadStep = 0;
function tickLoading(){
  loadStep++;
  const pct = Math.min(100, Math.round((loadStep/LOADING_STEPS.length)*100));
  loadingBar.style.width = pct + '%';
  if (LOADING_STEPS[loadStep]) loadingStatus.textContent = LOADING_STEPS[loadStep];
}
loadingStatus.textContent = LOADING_STEPS[0];

/* -------------------------------------------------------------------------
   DIMENSIONS (representative VLCC)
   ------------------------------------------------------------------------- */
const LOA   = 332;   // length overall
const BEAM  = 58;    // breadth
const DEPTH = 30.4;  // molded depth (keel to main deck)
const DRAFT = 20.8;  // design draft
const FREEBOARD = DEPTH - DRAFT;

/* -------------------------------------------------------------------------
   RENDERER / SCENE / CAMERA
   ------------------------------------------------------------------------- */
const canvas = document.getElementById('three-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias:true, powerPreference:'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(42, window.innerWidth/window.innerHeight, 0.5, 6000);
camera.position.set(230, 110, 230);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.rotateSpeed = 0.65;
controls.zoomSpeed = 0.85;
controls.panSpeed = 0.65;
controls.minDistance = 35;
controls.maxDistance = 900;
controls.maxPolarAngle = Math.PI * 0.99;   // allow near-full vertical incl. from-below
controls.target.set(0, 8, 0);
controls.update();

function onResize(){
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w/h;
  camera.updateProjectionMatrix();
  renderer.setSize(w,h);
}
window.addEventListener('resize', onResize);
onResize();

/* -------------------------------------------------------------------------
   LIGHTING (day / night)
   ------------------------------------------------------------------------- */
const hemi = new THREE.HemisphereLight(0xbcd6ea, 0x0a1420, 0.85);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff2d9, 2.1);
sun.position.set(260, 300, 120);
sun.castShadow = true;
sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left = -260; sun.shadow.camera.right = 260;
sun.shadow.camera.top = 260; sun.shadow.camera.bottom = -260;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 900;
sun.shadow.bias = -0.0006;
scene.add(sun);

const fillLight = new THREE.DirectionalLight(0x5fa0d0, 0.35);
fillLight.position.set(-200,120,-160);
scene.add(fillLight);

// deck / nav lighting (used mainly at night)
const deckLights = new THREE.Group();
scene.add(deckLights);

scene.fog = new THREE.Fog(0x0a1626, 420, 1500);
scene.background = new THREE.Color(0x0e2138);

/* -------------------------------------------------------------------------
   OCEAN
   ------------------------------------------------------------------------- */
const oceanGeo = new THREE.PlaneGeometry(6000, 6000, 180, 180);
oceanGeo.rotateX(-Math.PI/2);

const oceanUniforms = {
  time: { value: 0 },
  colorDeep: { value: new THREE.Color(0x08192b) },
  colorShallow: { value: new THREE.Color(0x1c6e86) },
  sunDir: { value: new THREE.Vector3(0.5,0.75,0.3).normalize() },
  highlight: { value: new THREE.Color(0xdab968) }
};
const oceanMat = new THREE.ShaderMaterial({
  uniforms: oceanUniforms,
  vertexShader: `
    uniform float time;
    varying float vElev;
    varying vec3 vNormalW;
    varying vec3 vWorldPos;
    void main(){
      vec3 pos = position;
      float f1=0.021, f2=0.017, f3=0.031;
      float s1=0.7, s2=0.55, s3=0.9;
      float a1=0.55, a2=0.4, a3=0.22;
      float w = a1*sin(pos.x*f1+time*s1) + a2*sin(pos.z*f2 - time*s2) + a3*sin((pos.x+pos.z)*f3 + time*s3);
      pos.y += w;
      float dwdx = a1*f1*cos(pos.x*f1+time*s1) + a3*f3*cos((pos.x+pos.z)*f3+time*s3);
      float dwdz = a2*f2*cos(pos.z*f2-time*s2) + a3*f3*cos((pos.x+pos.z)*f3+time*s3);
      vec3 n = normalize(vec3(-dwdx, 1.0, -dwdz));
      vElev = w;
      vec4 worldPos = modelMatrix * vec4(pos,1.0);
      vWorldPos = worldPos.xyz;
      vNormalW = normalize(mat3(modelMatrix) * n);
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `,
  fragmentShader: `
    uniform vec3 colorDeep; uniform vec3 colorShallow; uniform vec3 sunDir; uniform vec3 highlight;
    varying float vElev; varying vec3 vNormalW; varying vec3 vWorldPos;
    void main(){
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float diff = max(dot(vNormalW, normalize(sunDir)), 0.0);
      vec3 base = mix(colorDeep, colorShallow, smoothstep(-0.5,0.65,vElev));
      vec3 refl = reflect(-normalize(sunDir), vNormalW);
      float spec = pow(max(dot(refl, viewDir),0.0), 40.0);
      vec3 col = base * (0.55 + 0.55*diff) + highlight * spec * 0.9;
      float fres = pow(1.0 - max(dot(vNormalW, viewDir),0.0), 3.0);
      col += fres * 0.06;
      gl_FragColor = vec4(col, 1.0);
    }
  `
});
const ocean = new THREE.Mesh(oceanGeo, oceanMat);
ocean.receiveShadow = false;
scene.add(ocean);

/* -------------------------------------------------------------------------
   MATERIALS
   ------------------------------------------------------------------------- */
const MAT = {
  hullLower: new THREE.MeshStandardMaterial({ color:0x6d2a1d, roughness:0.62, metalness:0.18 }),
  hullUpper: new THREE.MeshStandardMaterial({ color:0x11161d, roughness:0.5, metalness:0.25 }),
  hullUpperTech: new THREE.MeshStandardMaterial({ color:0x3a4a58, roughness:0.5, metalness:0.2, transparent:true, opacity:1 }),
  deck: new THREE.MeshStandardMaterial({ color:0x8a8f92, roughness:0.85, metalness:0.1 }),
  deckDark: new THREE.MeshStandardMaterial({ color:0x565c60, roughness:0.85, metalness:0.1 }),
  superstructure: new THREE.MeshStandardMaterial({ color:0xe9ece ? 0xe9ece0 : 0xe9ece0, roughness:0.55, metalness:0.15 }),
  superstructureAccent: new THREE.MeshStandardMaterial({ color:0x1d3a52, roughness:0.5, metalness:0.2 }),
  window: new THREE.MeshStandardMaterial({ color:0x0a1420, roughness:0.2, metalness:0.6, emissive:0x0a1420, emissiveIntensity:0 }),
  steel: new THREE.MeshStandardMaterial({ color:0x7c848a, roughness:0.55, metalness:0.55 }),
  darkSteel: new THREE.MeshStandardMaterial({ color:0x2b3138, roughness:0.5, metalness:0.5 }),
  pipe: new THREE.MeshStandardMaterial({ color:0xb5b9bc, roughness:0.45, metalness:0.6 }),
  pipeYellow: new THREE.MeshStandardMaterial({ color:0xd8a83a, roughness:0.5, metalness:0.4 }),
  pipeRed: new THREE.MeshStandardMaterial({ color:0xa23a30, roughness:0.5, metalness:0.4 }),
  funnel: new THREE.MeshStandardMaterial({ color:0x18232e, roughness:0.5, metalness:0.3 }),
  funnelBand: new THREE.MeshStandardMaterial({ color:0xc9a24a, roughness:0.4, metalness:0.5 }),
  brass: new THREE.MeshStandardMaterial({ color:0xc9a24a, roughness:0.35, metalness:0.7 }),
  boat: new THREE.MeshStandardMaterial({ color:0xd8622c, roughness:0.5, metalness:0.15 }),
  buoyRed: new THREE.MeshStandardMaterial({ color:0xd8402c, roughness:0.4, metalness:0.2, emissive:0x3a0f08, emissiveIntensity:0.15 }),
  buoyGreen: new THREE.MeshStandardMaterial({ color:0x2fae5c, roughness:0.4, metalness:0.2, emissive:0x083a18, emissiveIntensity:0.15 }),
  navWhite: new THREE.MeshStandardMaterial({ color:0xf4f2e8, roughness:0.4, metalness:0.2, emissive:0x333025, emissiveIntensity:0.1 }),
  radome: new THREE.MeshStandardMaterial({ color:0xf0f0ec, roughness:0.35, metalness:0.1 }),
  chain: new THREE.MeshStandardMaterial({ color:0x33383c, roughness:0.5, metalness:0.75 }),
  waterlineStripe: new THREE.MeshStandardMaterial({ color:0xc9a24a, roughness:0.4, metalness:0.3 })
};
MAT.superstructure.color.set(0xe9ece0);

/* -------------------------------------------------------------------------
   TANK COLOR (internal, exploded/cutaway)
   ------------------------------------------------------------------------- */
const TANKMAT = {
  cargo: new THREE.MeshStandardMaterial({ color:0xd8802c, roughness:0.5, metalness:0.1, transparent:true, opacity:0.88 }),
  ballast: new THREE.MeshStandardMaterial({ color:0x2f7fc9, roughness:0.5, metalness:0.1, transparent:true, opacity:0.85 }),
  engine: new THREE.MeshStandardMaterial({ color:0x9aa0a5, roughness:0.55, metalness:0.35, transparent:true, opacity:0.9 }),
  pump: new THREE.MeshStandardMaterial({ color:0x2fae9e, roughness:0.5, metalness:0.2, transparent:true, opacity:0.9 }),
  peak: new THREE.MeshStandardMaterial({ color:0x6a6f9c, roughness:0.5, metalness:0.15, transparent:true, opacity:0.85 })
};

/* -------------------------------------------------------------------------
   Helper: registration queue for click/label/learn system (info wired later)
   ------------------------------------------------------------------------- */
const pendingRegistrations = [];
function registerComponentLater(mesh, key, extra){ pendingRegistrations.push({mesh, key, extra}); }

/* -------------------------------------------------------------------------
   ROOT GROUPS
   ------------------------------------------------------------------------- */
const shipRoot = new THREE.Group();
scene.add(shipRoot);

const hullGroup = new THREE.Group();          // outer shell, deck, bulwarks
const deckFittingsGroup = new THREE.Group();   // pipes, hatches, manifold, vents
const mooringGroup = new THREE.Group();
const superstructureGroup = new THREE.Group();
const funnelGroup = new THREE.Group();
const mastGroup = new THREE.Group();
const lifesavingGroup = new THREE.Group();
const internalTanksGroup = new THREE.Group();
const railingsGroup = new THREE.Group();
const underwaterGroup = new THREE.Group();

shipRoot.add(hullGroup, deckFittingsGroup, mooringGroup, superstructureGroup,
             funnelGroup, mastGroup, lifesavingGroup, internalTanksGroup,
             railingsGroup, underwaterGroup);

// Position the whole ship so the waterline sits at world Y = 0
shipRoot.position.y = -DRAFT;

/* Key deck level in shipRoot-local space */
const DECK_Y = DEPTH;              // main deck top surface
const FC_DECK_Y = DEPTH + 6.4;     // forecastle deck
const HALF_BEAM = BEAM/2;

/* -------------------------------------------------------------------------
   HULL PLANFORM (top-down outline) — smooth bow entry, parallel midbody,
   raked/transom stern
   ------------------------------------------------------------------------- */
function smoothstep(e0,e1,x){ const t = THREE.MathUtils.clamp((x-e0)/(e1-e0),0,1); return t*t*(3-2*t); }

function hullHalfBeamAt(x){
  const bowTip = LOA/2;
  const bowStart = LOA/2 - LOA*0.185;
  const sternTip = -LOA/2;
  const sternTaperStart = -LOA/2 + LOA*0.155;
  const transomFactor = 0.42;
  if (x >= bowStart){
    const t = smoothstep(bowTip, bowStart, x); // 0 at tip -> 1 at bowStart
    return HALF_BEAM * Math.pow(t, 0.72);
  } else if (x <= sternTaperStart){
    const t = smoothstep(sternTip, sternTaperStart, x); // 0 at sternTip -> 1 at start
    return HALF_BEAM * (transomFactor + (1-transomFactor)*t);
  }
  return HALF_BEAM;
}

function buildHullPlanShape(insetTop, insetBottomAdj){
  const shape = new THREE.Shape();
  const N = 56;
  const top = [];
  for (let i=0;i<=N;i++){
    const x = -LOA/2 + (i/N)*LOA;
    const hb = Math.max(0.05, hullHalfBeamAt(x) - (insetTop||0));
    top.push(new THREE.Vector2(x, hb));
  }
  const bottom = top.slice().reverse().map(p=>new THREE.Vector2(p.x, -p.y));
  const pts = top.concat(bottom);
  shape.moveTo(pts[0].x, pts[0].y);
  for (let i=1;i<pts.length;i++) shape.lineTo(pts[i].x, pts[i].y);
  shape.closePath();
  return shape;
}

function extrudeVertical(shape, depth){
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled:false, curveSegments:1 });
  geo.rotateX(-Math.PI/2);
  geo.computeVertexNormals();
  return geo;
}

// Lower (boot-top / anti-fouling red) hull, keel(y=0) to just above waterline
const bootTopY = DRAFT + 1.1;
const lowerHullGeo = extrudeVertical(buildHullPlanShape(0,0), bootTopY);
const lowerHull = new THREE.Mesh(lowerHullGeo, MAT.hullLower);
lowerHull.castShadow = true; lowerHull.receiveShadow = true;
hullGroup.add(lowerHull);

// thin brass/gold waterline stripe
const stripeGeo = extrudeVertical(buildHullPlanShape(0,0), 0.55);
const stripe = new THREE.Mesh(stripeGeo, MAT.waterlineStripe);
stripe.position.y = bootTopY;
hullGroup.add(stripe);

// Upper (black topside) hull, from stripe to main deck
const upperHullGeo = extrudeVertical(buildHullPlanShape(0,0), DECK_Y - (bootTopY+0.55));
const upperHull = new THREE.Mesh(upperHullGeo, MAT.hullUpper);
upperHull.position.y = bootTopY + 0.55;
upperHull.castShadow = true; upperHull.receiveShadow = true;
hullGroup.add(upperHull);
registerComponentLater(upperHull, 'hull');

// Raked bow stem embellishment — angled wedge at the tip for a less blunt silhouette
{
  const stemGeo = new THREE.BoxGeometry(10, DECK_Y-bootTopY-1, 2.4);
  const stem = new THREE.Mesh(stemGeo, MAT.hullUpper);
  stem.position.set(LOA/2 - 2.5, bootTopY + (DECK_Y-bootTopY-1)/2 + 0.55, 0);
  stem.rotation.z = THREE.MathUtils.degToRad(-9);
  stem.castShadow = true;
  hullGroup.add(stem);
}

// Main deck cap (slightly overlaps extrude cap, adds a visible steel deck surface + margin line)
{
  const deckShape = buildHullPlanShape(1.4);
  const deckGeo = new THREE.ShapeGeometry(deckShape, 24);
  deckGeo.rotateX(-Math.PI/2);
  const deckMesh = new THREE.Mesh(deckGeo, MAT.deck);
  deckMesh.position.y = DECK_Y + 0.03;
  deckMesh.receiveShadow = true;
  hullGroup.add(deckMesh);
}

// Bulwark (raised edge plate) along the deck perimeter for the midbody & stern
{
  const bulwarkGeo = extrudeVertical(buildHullPlanShape(0.15), 1.3);
  const bulwark = new THREE.Mesh(bulwarkGeo, MAT.hullUpper);
  bulwark.position.y = DECK_Y;
  hullGroup.add(bulwark);
}

/* Underwater appendages: rudder + propeller (visible from below / stern view) */
{
  const rudderGeo = new THREE.BoxGeometry(0.6, 7.5, 6.5);
  const rudder = new THREE.Mesh(rudderGeo, MAT.darkSteel);
  rudder.position.set(-LOA/2 + 6, -DRAFT + 6, 0);
  underwaterGroup.add(rudder);
  registerComponentLater(rudder, 'rudder');

  const propHub = new THREE.Mesh(new THREE.ConeGeometry(1.1, 3, 16), MAT.brass);
  propHub.rotation.z = Math.PI/2;
  propHub.position.set(-LOA/2 + 2.5, -DRAFT + 6, 0);
  underwaterGroup.add(propHub);
  const bladeGeo = new THREE.BoxGeometry(0.25, 4.6, 2.1);
  for (let i=0;i<4;i++){
    const blade = new THREE.Mesh(bladeGeo, MAT.brass);
    blade.position.copy(propHub.position);
    blade.position.x -= 0.3;
    blade.rotation.x = (Math.PI/2) * i;
    blade.rotation.y = 0.25;
    underwaterGroup.add(blade);
  }
  registerComponentLater(propHub, 'propeller');
}

/* -------------------------------------------------------------------------
   FORECASTLE
   ------------------------------------------------------------------------- */
const forecastleGroup = new THREE.Group();
{
  const fcLen = LOA*0.11;
  const fcShape = new THREE.Shape();
  const xs = LOA/2 - 3;
  const xe = LOA/2 - fcLen;
  const N=16; const pts=[];
  for(let i=0;i<=N;i++){ const t=i/N; const x = xs + (xe-xs)*t; pts.push(new THREE.Vector2(x, Math.max(0.6,hullHalfBeamAt(x)-1.6))); }
  const back = pts.slice().reverse().map(p=>new THREE.Vector2(p.x,-p.y));
  const all = pts.concat(back);
  fcShape.moveTo(all[0].x, all[0].y);
  for(let i=1;i<all.length;i++) fcShape.lineTo(all[i].x, all[i].y);
  fcShape.closePath();
  const fcGeo = extrudeVertical(fcShape, FC_DECK_Y - DECK_Y);
  const fc = new THREE.Mesh(fcGeo, MAT.hullUpper);
  fc.position.y = DECK_Y;
  fc.castShadow = true; fc.receiveShadow = true;
  forecastleGroup.add(fc);
  registerComponentLater(fc, 'forecastle');
}
hullGroup.add(forecastleGroup);

/* -------------------------------------------------------------------------
   TANK HATCHES + VENT RISERS (cargo deck, instanced for perf)
   ------------------------------------------------------------------------- */
const hatchGroup = new THREE.Group();
{
  const hatchGeo = new THREE.BoxGeometry(6.2, 0.55, 5.4);
  const rows = [-HALF_BEAM*0.42, 0, HALF_BEAM*0.42];
  const count = 9;
  const xStart = LOA*0.14, xEnd = -LOA*0.30;
  const inst = new THREE.InstancedMesh(hatchGeo, MAT.deckDark, rows.length*count);
  const dummy = new THREE.Object3D();
  let idx=0;
  const hatchWorldPositions = [];
  for (let r=0;r<rows.length;r++){
    for (let i=0;i<count;i++){
      const t = i/(count-1);
      const x = xStart + (xEnd-xStart)*t;
      dummy.position.set(x, DECK_Y + 0.3, rows[r]);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      hatchWorldPositions.push(dummy.position.clone());
      idx++;
    }
  }
  inst.castShadow = true; inst.receiveShadow = true;
  hatchGroup.add(inst);
  registerComponentLater(inst, 'tankHatches');

  // vent risers (PV valves) — small cylinders beside a subset of hatches
  const ventGeo = new THREE.CylinderGeometry(0.28,0.28,2.1,10);
  const ventCapGeo = new THREE.SphereGeometry(0.42,10,8);
  const ventGroup = new THREE.Group();
  hatchWorldPositions.filter((_,i)=> i%3===1).forEach(p=>{
    const vent = new THREE.Mesh(ventGeo, MAT.pipe);
    vent.position.set(p.x + 2.2, DECK_Y + 1.05, p.z);
    ventGroup.add(vent);
    const cap = new THREE.Mesh(ventCapGeo, MAT.darkSteel);
    cap.position.set(p.x+2.2, DECK_Y+2.1, p.z);
    ventGroup.add(cap);
  });
  hatchGroup.add(ventGroup);
  registerComponentLater(ventGroup, 'pvValves');
}
deckFittingsGroup.add(hatchGroup);

/* -------------------------------------------------------------------------
   CARGO PIPE RACK (fore-aft cargo piping) + MANIFOLD + FIRE MAIN
   ------------------------------------------------------------------------- */
const pipeRackGroup = new THREE.Group();
{
  const railZ = [-HALF_BEAM*0.62, -HALF_BEAM*0.2, HALF_BEAM*0.2, HALF_BEAM*0.62];
  const xStart = LOA*0.155, xEnd = -LOA*0.31;
  const pipeLen = xStart - xEnd;
  const supportGeo = new THREE.BoxGeometry(0.5, 1.6, 0.5);
  const nSupports = 14;
  for (let s=0;s<nSupports;s++){
    const t = s/(nSupports-1);
    const x = xStart - pipeLen*t;
    railZ.forEach(z=>{
      const sup = new THREE.Mesh(supportGeo, MAT.darkSteel);
      sup.position.set(x, DECK_Y+0.8, z);
      pipeRackGroup.add(sup);
    });
  }
  railZ.forEach((z,i)=>{
    const pipeGeo = new THREE.CylinderGeometry(0.34,0.34,pipeLen,10);
    const pipe = new THREE.Mesh(pipeGeo, i<3 ? MAT.pipe : MAT.pipeYellow);
    pipe.rotation.z = Math.PI/2;
    pipe.position.set((xStart+xEnd)/2, DECK_Y+1.55, z);
    pipeRackGroup.add(pipe);
    if (i===0) registerComponentLater(pipe, 'cargoPiping');
  });
  // fire main — thinner red pipe along the outboard rack, elevated slightly above cargo lines
  const fireGeo = new THREE.CylinderGeometry(0.16,0.16,pipeLen,8);
  const fireMain = new THREE.Mesh(fireGeo, MAT.pipeRed);
  fireMain.rotation.z = Math.PI/2;
  fireMain.position.set((xStart+xEnd)/2, DECK_Y+2.05, HALF_BEAM*0.72);
  pipeRackGroup.add(fireMain);
  registerComponentLater(fireMain, 'fireMain');
  // hydrant risers every ~30m
  const hydrantGeo = new THREE.CylinderGeometry(0.15,0.15,0.9,8);
  for (let s=0;s<6;s++){
    const t = s/5;
    const x = xStart - pipeLen*t;
    const hyd = new THREE.Mesh(hydrantGeo, MAT.pipeRed);
    hyd.position.set(x, DECK_Y+0.45, HALF_BEAM*0.72);
    pipeRackGroup.add(hyd);
  }
}
deckFittingsGroup.add(pipeRackGroup);

// Cargo manifold (amidships, port + stbd)
const manifoldGroup = new THREE.Group();
{
  function buildManifold(zSide){
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.5,4.4,12), MAT.pipe);
    trunk.rotation.x = Math.PI/2;
    trunk.position.set(2, DECK_Y+2.0, zSide*(HALF_BEAM*0.78));
    g.add(trunk);
    for (let i=0;i<4;i++){
      const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.28,0.28,2.2,10), MAT.pipeYellow);
      drop.position.set(2 + (i-1.5)*1.1, DECK_Y+1.0, zSide*(HALF_BEAM*0.78+2.1));
      g.add(drop);
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.42,0.42,0.22,14), MAT.brass);
      flange.position.set(2 + (i-1.5)*1.1, DECK_Y+2.1, zSide*(HALF_BEAM*0.78+2.1));
      g.add(flange);
      const valve = new THREE.Mesh(new THREE.SphereGeometry(0.36,10,8), MAT.pipeRed);
      valve.position.set(2 + (i-1.5)*1.1, DECK_Y+1.9, zSide*(HALF_BEAM*0.78+2.1));
      g.add(valve);
    }
    return g;
  }
  const mPort = buildManifold(1);
  const mStbd = buildManifold(-1);
  manifoldGroup.add(mPort, mStbd);
  registerComponentLater(mPort, 'cargoManifold');
}
deckFittingsGroup.add(manifoldGroup);

/* -------------------------------------------------------------------------
   MOORING EQUIPMENT — windlass, anchors, chain, fairleads, bollards, winches
   ------------------------------------------------------------------------- */
// Windlass (forecastle)
{
  const base = new THREE.Mesh(new THREE.BoxGeometry(5.5,1.2,3.2), MAT.steel);
  base.position.set(LOA/2-16, FC_DECK_Y+0.6, 0);
  mooringGroup.add(base);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.1,1.1,3.8,14), MAT.darkSteel);
  drum.rotation.z = Math.PI/2;
  drum.position.set(LOA/2-16, FC_DECK_Y+1.7, 0);
  mooringGroup.add(drum);
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.9,0.9,1.6,12), MAT.steel);
  motor.rotation.z = Math.PI/2;
  motor.position.set(LOA/2-13.4, FC_DECK_Y+1.7, 0);
  mooringGroup.add(motor);
  registerComponentLater(base, 'windlass');
}

// Anchors, hawse pipes, chain (both sides)
[1,-1].forEach(side=>{
  const hawseY = FC_DECK_Y - 1.4;
  const hawseX = LOA/2 - 6;
  const hawseZ = side*(HALF_BEAM-1.4);
  const hawse = new THREE.Mesh(new THREE.TorusGeometry(0.55,0.16,8,16), MAT.darkSteel);
  hawse.rotation.y = Math.PI/2;
  hawse.position.set(hawseX, hawseY, hawseZ);
  mooringGroup.add(hawse);

  // anchor (shank + two curved flukes approximated with boxes/cones)
  const anchorGroup = new THREE.Group();
  const shank = new THREE.Mesh(new THREE.BoxGeometry(0.5,3.4,0.5), MAT.darkSteel);
  anchorGroup.add(shank);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(2.2,0.34,0.34), MAT.darkSteel);
  stock.position.y = 1.35;
  anchorGroup.add(stock);
  [1,-1].forEach(fs=>{
    const fluke = new THREE.Mesh(new THREE.ConeGeometry(0.9,1.8,4), MAT.darkSteel);
    fluke.position.set(fs*0.75,-1.7,0);
    fluke.rotation.z = fs* THREE.MathUtils.degToRad(55);
    fluke.rotation.y = Math.PI/4;
    anchorGroup.add(fluke);
  });
  anchorGroup.position.set(hawseX+1.5, hawseY-2.0, hawseZ + side*1.6);
  anchorGroup.rotation.z = THREE.MathUtils.degToRad(8);
  mooringGroup.add(anchorGroup);
  registerComponentLater(anchorGroup, 'anchor');

  // chain — instanced small torus links from hawse to anchor
  const linkGeo = new THREE.TorusGeometry(0.28,0.09,6,10);
  const nLinks = 7;
  const chainInst = new THREE.InstancedMesh(linkGeo, MAT.chain, nLinks);
  const dummy = new THREE.Object3D();
  for (let i=0;i<nLinks;i++){
    const t = i/(nLinks-1);
    dummy.position.set(hawseX + t*1.3, hawseY - t*1.9, hawseZ + side*1.6*t);
    dummy.rotation.set(0, i%2===0?0:Math.PI/2, 0);
    dummy.updateMatrix();
    chainInst.setMatrixAt(i, dummy.matrix);
  }
  mooringGroup.add(chainInst);

  // fairlead near bulwark edge amidships-fwd
  const fairlead = new THREE.Mesh(new THREE.TorusGeometry(0.7,0.18,8,16), MAT.darkSteel);
  fairlead.rotation.x = Math.PI/2;
  fairlead.position.set(LOA*0.30, DECK_Y+1.2, side*(HALF_BEAM-0.3));
  mooringGroup.add(fairlead);
  registerComponentLater(fairlead, 'fairlead');

  // bollards — pairs at bow, midship, stern
  [LOA*0.36, -LOA*0.05, -LOA*0.34].forEach(bx=>{
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.42,0.5,1.3,12), MAT.darkSteel);
    bollard.position.set(bx, DECK_Y+0.65, side*(HALF_BEAM-1.6));
    mooringGroup.add(bollard);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.46,10,8), MAT.darkSteel);
    cap.position.set(bx, DECK_Y+1.3, side*(HALF_BEAM-1.6));
    mooringGroup.add(cap);
    if (bx===-LOA*0.05) registerComponentLater(bollard, 'bollard');
  });

  // mooring winch amidships
  const winchBase = new THREE.Mesh(new THREE.BoxGeometry(2.6,1.1,1.8), MAT.steel);
  winchBase.position.set(-LOA*0.02, DECK_Y+0.55, side*(HALF_BEAM-3.4));
  mooringGroup.add(winchBase);
  const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.7,0.7,2.0,12), MAT.darkSteel);
  winchDrum.rotation.z = Math.PI/2;
  winchDrum.position.set(-LOA*0.02, DECK_Y+1.35, side*(HALF_BEAM-3.4));
  mooringGroup.add(winchDrum);
  if (side===1) registerComponentLater(winchBase, 'mooringWinch');
});

/* -------------------------------------------------------------------------
   SUPERSTRUCTURE (aft accommodation block + navigation bridge)
   ------------------------------------------------------------------------- */
const SS_X = -LOA*0.365;         // superstructure longitudinal position
const SS_BASE_Y = DECK_Y;
const SS_WIDTH = HALF_BEAM*1.55;
const SS_DEPTH = 22;
const SS_LEVELS = 5;
const SS_LEVEL_H = 3.05;

function buildWindowStrip(width, y, xFace, zHalf, count){
  const g = new THREE.Group();
  const wGeo = new THREE.PlaneGeometry(width/count*0.62, 1.15);
  for (let i=0;i<count;i++){
    const t = (i+0.5)/count - 0.5;
    const w = new THREE.Mesh(wGeo, MAT.window);
    w.position.set(xFace, y, t*zHalf*2);
    w.rotation.y = Math.PI/2;
    g.add(w);
  }
  return g;
}

{
  const ssGroup = new THREE.Group();
  for (let lvl=0; lvl<SS_LEVELS; lvl++){
    const levelWidth = SS_WIDTH * (lvl===SS_LEVELS-1 ? 0.62 : (1 - lvl*0.045));
    const box = new THREE.Mesh(new THREE.BoxGeometry(SS_DEPTH*(lvl===SS_LEVELS-1?0.72:1), SS_LEVEL_H-0.15, levelWidth),
      lvl%2===0 ? MAT.superstructure : MAT.superstructure);
    box.position.set(SS_X, SS_BASE_Y + lvl*SS_LEVEL_H + SS_LEVEL_H/2, 0);
    box.castShadow = true; box.receiveShadow = true;
    ssGroup.add(box);
    // window strip on forward face (+X) and aft face
    const win = buildWindowStrip(levelWidth, SS_BASE_Y+lvl*SS_LEVEL_H+SS_LEVEL_H/2, SS_X+SS_DEPTH*(lvl===SS_LEVELS-1?0.36:0.5)+0.03, levelWidth/2, 7);
    ssGroup.add(win);
    if (lvl===0) registerComponentLater(box, 'accommodation');
  }
  // Navigation bridge (top level) — bridge wings extending to both sides
  const bridgeY = SS_BASE_Y + SS_LEVELS*SS_LEVEL_H;
  const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(SS_DEPTH*0.85, 0.4, SS_WIDTH*0.98), MAT.superstructureAccent);
  bridgeDeck.position.set(SS_X, bridgeY, 0);
  ssGroup.add(bridgeDeck);
  registerComponentLater(bridgeDeck, 'bridge');

  [1,-1].forEach(side=>{
    const wing = new THREE.Mesh(new THREE.BoxGeometry(3.4,0.35,3.0), MAT.superstructureAccent);
    wing.position.set(SS_X, bridgeY-0.1, side*(SS_WIDTH*0.49+1.5));
    ssGroup.add(wing);
    if (side===1) registerComponentLater(wing, 'bridgeWing');
    const wingRail = new THREE.Mesh(new THREE.BoxGeometry(3.4,0.9,0.08), MAT.darkSteel);
    wingRail.position.set(SS_X, bridgeY+0.5, side*(SS_WIDTH*0.49+3.0));
    ssGroup.add(wingRail);
  });

  // funnel casing base merges visually behind superstructure
  superstructureGroup.add(ssGroup);
  superstructureGroup.userData.baseY = SS_BASE_Y;
  superstructureGroup.userData.bridgeY = bridgeY;
}

// Engine room casing (represented as the lower/aft block beneath superstructure, tagged separately)
{
  const casing = new THREE.Mesh(new THREE.BoxGeometry(SS_DEPTH*0.5, 1.4, SS_WIDTH*0.9), MAT.deckDark);
  casing.position.set(SS_X + SS_DEPTH*0.2, DECK_Y+0.7, 0);
  deckFittingsGroup.add(casing);
  registerComponentLater(casing, 'engineCasing');
}

/* -------------------------------------------------------------------------
   FUNNEL
   ------------------------------------------------------------------------- */
{
  const funnelY = SS_BASE_Y + SS_LEVELS*SS_LEVEL_H + 0.4;
  const funnelBase = new THREE.Mesh(new THREE.CylinderGeometry(3.4,4.0,6.5,16), MAT.funnel);
  funnelBase.position.set(SS_X-6.5, funnelY+3.25, 0);
  funnelBase.castShadow = true;
  funnelGroup.add(funnelBase);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(3.5,3.5,1.4,16), MAT.funnelBand);
  band.position.set(SS_X-6.5, funnelY+6.2, 0);
  funnelGroup.add(band);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.0,3.4,0.6,16), MAT.darkSteel);
  cap.position.set(SS_X-6.5, funnelY+6.8, 0);
  funnelGroup.add(cap);
  // exhaust stacks
  for (let i=-1;i<=1;i++){
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.55,0.55,2.2,10), MAT.darkSteel);
    stack.position.set(SS_X-6.5+i*1.2, funnelY+7.9, 0);
    funnelGroup.add(stack);
  }
  registerComponentLater(funnelBase, 'funnel');
  funnelGroup.userData.baseY = funnelY;
}

/* -------------------------------------------------------------------------
   NAVIGATION MAST — radar, antennas, GPS domes, nav lights
   ------------------------------------------------------------------------- */
{
  const bridgeY = superstructureGroup.userData.bridgeY;
  const mastY0 = bridgeY;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22,0.28,7.5,10), MAT.darkSteel);
  pole.position.set(SS_X+3, mastY0+3.75, 0);
  mastGroup.add(pole);

  const yard = new THREE.Mesh(new THREE.BoxGeometry(0.18,0.18,9), MAT.darkSteel);
  yard.position.set(SS_X+3, mastY0+6.4, 0);
  mastGroup.add(yard);

  // radar scanner (rotating look, static mesh)
  const radarArm = new THREE.Mesh(new THREE.BoxGeometry(2.6,0.28,0.5), MAT.radome);
  radarArm.position.set(SS_X+3, mastY0+7.6, 0);
  mastGroup.add(radarArm);
  registerComponentLater(radarArm, 'radar');

  // GNSS / GPS dome
  const gps = new THREE.Mesh(new THREE.SphereGeometry(0.42,12,10,0,Math.PI*2,0,Math.PI/2), MAT.radome);
  gps.position.set(SS_X+3, mastY0+7.0, 3.2);
  mastGroup.add(gps);
  registerComponentLater(gps, 'gnss');

  // VHF / comms whip antennas
  [-2.6,-1.5,3.6].forEach((z,i)=>{
    const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.05,2.6,6), MAT.darkSteel);
    whip.position.set(SS_X+3, mastY0+7.5+1.3, z);
    mastGroup.add(whip);
    if (i===0) registerComponentLater(whip, 'vhf');
  });

  // nav lights (masthead white, + red/green at bridge wings, handled via deckLights)
  const mastheadLight = new THREE.Mesh(new THREE.SphereGeometry(0.22,10,8), MAT.navWhite);
  mastheadLight.position.set(SS_X+3, mastY0+8.9, 0);
  mastGroup.add(mastheadLight);
  const mastPL = new THREE.PointLight(0xfff2d0, 0, 30);
  mastPL.position.copy(mastheadLight.position);
  mastGroup.add(mastPL);
  deckLights.add(mastPL);

  // forward mast (on forecastle) with fwd masthead light
  const fwdPole = new THREE.Mesh(new THREE.CylinderGeometry(0.18,0.24,9,10), MAT.darkSteel);
  fwdPole.position.set(LOA*0.30, FC_DECK_Y+4.5, 0);
  mastGroup.add(fwdPole);
  const fwdLight = new THREE.Mesh(new THREE.SphereGeometry(0.2,10,8), MAT.navWhite);
  fwdLight.position.set(LOA*0.30, FC_DECK_Y+9.2, 0);
  mastGroup.add(fwdLight);
  const fwdPL = new THREE.PointLight(0xfff2d0,0,26);
  fwdPL.position.copy(fwdLight.position);
  mastGroup.add(fwdPL);
  deckLights.add(fwdPL);

  // port/starboard sidelights
  const redLight = new THREE.Mesh(new THREE.SphereGeometry(0.18,10,8), MAT.buoyRed);
  redLight.position.set(SS_X+8, bridgeY-1.5, HALF_BEAM*0.5+2);
  mastGroup.add(redLight);
  const greenLight = new THREE.Mesh(new THREE.SphereGeometry(0.18,10,8), MAT.buoyGreen);
  greenLight.position.set(SS_X+8, bridgeY-1.5, -(HALF_BEAM*0.5+2));
  mastGroup.add(greenLight);

  mastGroup.userData.deckLightRefs = [mastPL, fwdPL];
}

/* -------------------------------------------------------------------------
   LIFESAVING EQUIPMENT — lifeboats, rescue boat, life rafts
   ------------------------------------------------------------------------- */
function buildBoatHull(len, wid, hgt, color){
  const shape = new THREE.Shape();
  shape.moveTo(-len/2, 0);
  shape.quadraticCurveTo(-len/2, wid/2, 0, wid/2);
  shape.quadraticCurveTo(len/2, wid/2, len/2, 0);
  shape.quadraticCurveTo(len/2, -wid/2, 0, -wid/2);
  shape.quadraticCurveTo(-len/2, -wid/2, -len/2, 0);
  const geo = new THREE.ExtrudeGeometry(shape, {depth:hgt, bevelEnabled:false, curveSegments:8});
  geo.rotateX(-Math.PI/2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({color, roughness:0.45, metalness:0.1}));
  return mesh;
}
{
  const bridgeY = superstructureGroup.userData.bridgeY;
  const lbY = SS_BASE_Y + (SS_LEVELS-2)*SS_LEVEL_H;
  [1,-1].forEach(side=>{
    const boat = buildBoatHull(8.5, 2.6, 1.5, 0xd8622c);
    boat.position.set(SS_X+9, lbY, side*(SS_WIDTH*0.5+2.4));
    boat.castShadow = true;
    lifesavingGroup.add(boat);
    // davit arms
    [-1,1].forEach(dx=>{
      const davit = new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,2.2,6), MAT.darkSteel);
      davit.position.set(SS_X+9+dx*3.5, lbY+1.1, side*(SS_WIDTH*0.5+1.2));
      davit.rotation.x = THREE.MathUtils.degToRad(20)*side;
      lifesavingGroup.add(davit);
    });
    if (side===1) registerComponentLater(boat, 'lifeboat');
  });

  // rescue boat (smaller, aft of lifeboats)
  const rescue = buildBoatHull(5.2,1.9,1.1, 0xe8a22c);
  rescue.position.set(SS_X+3, lbY-0.3, -(SS_WIDTH*0.5+2.2));
  lifesavingGroup.add(rescue);
  registerComponentLater(rescue, 'rescueBoat');

  // life rafts (canister cylinders) mounted along superstructure sides
  [1,-1].forEach(side=>{
    for (let i=0;i<2;i++){
      const raft = new THREE.Mesh(new THREE.CylinderGeometry(0.75,0.75,1.1,14), new THREE.MeshStandardMaterial({color:0xd8402c,roughness:0.5}));
      raft.rotation.z = Math.PI/2;
      raft.position.set(SS_X-2-i*2.2, SS_BASE_Y+SS_LEVELS*SS_LEVEL_H-1.4, side*(SS_WIDTH*0.5+0.9));
      lifesavingGroup.add(raft);
      if (side===1 && i===0) registerComponentLater(raft, 'liferaft');
    }
  });
}

/* -------------------------------------------------------------------------
   FIRE-FIGHTING EQUIPMENT (deck monitors) & SAFETY MARKINGS
   ------------------------------------------------------------------------- */
{
  [1,-1].forEach(side=>{
    const monitorBase = new THREE.Mesh(new THREE.CylinderGeometry(0.3,0.34,0.9,10), MAT.pipeRed);
    monitorBase.position.set(LOA*0.16, DECK_Y+0.9, side*(HALF_BEAM*0.7));
    deckFittingsGroup.add(monitorBase);
    const monitorHead = new THREE.Mesh(new THREE.CylinderGeometry(0.14,0.14,0.9,8), MAT.pipeRed);
    monitorHead.rotation.z = Math.PI/2.4;
    monitorHead.position.set(LOA*0.16+0.4, DECK_Y+1.4, side*(HALF_BEAM*0.7));
    deckFittingsGroup.add(monitorHead);
    if (side===1) registerComponentLater(monitorBase, 'fireMonitor');
  });

  // draft / load-line markings near bow & midship (simple plaques)
  [LOA/2-2, 0].forEach(x=>{
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.4,3.2), MAT.brass);
    plaque.position.set(x, DRAFT+0.4, HALF_BEAM-0.02);
    plaque.rotation.y = Math.PI/2;
    hullGroup.add(plaque);
  });
  const loadLinePlaque = hullGroup.children[hullGroup.children.length-1];
  registerComponentLater(loadLinePlaque, 'loadLine');

  // IMO-style ID / vessel name block on bow + stern
  const idMat = new THREE.MeshStandardMaterial({color:0xf0f0ec, roughness:0.6});
}

/* -------------------------------------------------------------------------
   IG SYSTEM VENT MAST (near funnel) + fuel tank vents
   ------------------------------------------------------------------------- */
{
  const funnelY = funnelGroup.userData.baseY;
  const igMast = new THREE.Mesh(new THREE.CylinderGeometry(0.32,0.32,9,10), MAT.pipe);
  igMast.position.set(SS_X-2.5, DECK_Y+4.5, HALF_BEAM*0.55);
  deckFittingsGroup.add(igMast);
  const igCap = new THREE.Mesh(new THREE.ConeGeometry(0.55,1.1,10), MAT.darkSteel);
  igCap.position.set(SS_X-2.5, DECK_Y+9.1, HALF_BEAM*0.55);
  deckFittingsGroup.add(igCap);
  registerComponentLater(igMast, 'igSystem');

  [0.4,-0.4].forEach(zf=>{
    const fv = new THREE.Mesh(new THREE.CylinderGeometry(0.16,0.16,1.6,8), MAT.pipeYellow);
    fv.position.set(SS_X+1, DECK_Y+0.8, zf*HALF_BEAM*0.4);
    deckFittingsGroup.add(fv);
  });
  registerComponentLater(deckFittingsGroup.children[deckFittingsGroup.children.length-1], 'fuelVent');
}

/* -------------------------------------------------------------------------
   RAILINGS (instanced stanchions along the parallel midbody deck edge)
   ------------------------------------------------------------------------- */
{
  const stanchionGeo = new THREE.CylinderGeometry(0.06,0.06,1.05,6);
  const runXStart = LOA*0.30, runXEnd = -LOA*0.30;
  const spacing = 2.4;
  const nStanch = Math.floor(Math.abs(runXStart-runXEnd)/spacing);
  [1,-1].forEach(side=>{
    const inst = new THREE.InstancedMesh(stanchionGeo, MAT.darkSteel, nStanch);
    const dummy = new THREE.Object3D();
    for (let i=0;i<nStanch;i++){
      const x = runXStart - i*spacing;
      dummy.position.set(x, DECK_Y+1.83, side*(HALF_BEAM-0.35));
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    railingsGroup.add(inst);
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(runXStart-runXEnd),0.07,0.07), MAT.darkSteel);
    topRail.position.set((runXStart+runXEnd)/2, DECK_Y+2.3, side*(HALF_BEAM-0.35));
    railingsGroup.add(topRail);
    const midRail = topRail.clone();
    midRail.position.y = DECK_Y+1.6;
    railingsGroup.add(midRail);
  });

  // forecastle + bridge wing perimeter railings (simple box outlines)
  const fcRail = new THREE.Mesh(new THREE.BoxGeometry(LOA*0.11-1, 0.9, 0.06), MAT.darkSteel);
  fcRail.position.set(LOA/2-3-LOA*0.055, FC_DECK_Y+1.0, HALF_BEAM-2.2);
  railingsGroup.add(fcRail.clone().translateZ(0));
  const fcRail2 = fcRail.clone(); fcRail2.position.z = -(HALF_BEAM-2.2);
  railingsGroup.add(fcRail2);
}

/* -------------------------------------------------------------------------
   INTERNAL TANK VOLUMES (visible in cutaway / exploded modes)
   ------------------------------------------------------------------------- */
{
  const cargoBlockStart = LOA*0.30, cargoBlockEnd = -LOA*0.28;
  const cargoLen = cargoBlockStart - cargoBlockEnd;
  const nTankRows = 5;
  const rowLen = cargoLen/nTankRows;
  const laneZ = [-HALF_BEAM*0.62,0,HALF_BEAM*0.62];
  const laneWidth = [HALF_BEAM*0.66, HALF_BEAM*1.0, HALF_BEAM*0.66];
  for (let r=0;r<nTankRows;r++){
    const cx = cargoBlockStart - rowLen*(r+0.5);
    laneZ.forEach((z,li)=>{
      const tank = new THREE.Mesh(new THREE.BoxGeometry(rowLen*0.92, DRAFT*0.78, laneWidth[li]*0.86), TANKMAT.cargo);
      tank.position.set(cx, DRAFT*0.42, z);
      tank.userData.explodeOffset = new THREE.Vector3((li-1)*0.0, 0, (li-1)*4.5);
      internalTanksGroup.add(tank);
      if (r===2 && li===1) registerComponentLater(tank, 'cargoTank');
    });
  }
  // double-hull ballast tanks — thin volumes along both sides + double bottom
  [1,-1].forEach(side=>{
    const bt = new THREE.Mesh(new THREE.BoxGeometry(cargoLen*0.98, DEPTH*0.82, HALF_BEAM*0.16), TANKMAT.ballast);
    bt.position.set((cargoBlockStart+cargoBlockEnd)/2, DEPTH*0.42, side*(HALF_BEAM-HALF_BEAM*0.08));
    bt.userData.explodeOffset = new THREE.Vector3(0,0, side*7);
    internalTanksGroup.add(bt);
    if (side===1) registerComponentLater(bt, 'ballastTank');
  });
  const dbottom = new THREE.Mesh(new THREE.BoxGeometry(cargoLen*0.98, DRAFT*0.12, BEAM*0.9), TANKMAT.ballast);
  dbottom.position.set((cargoBlockStart+cargoBlockEnd)/2, DRAFT*0.08, 0);
  dbottom.userData.explodeOffset = new THREE.Vector3(0,-4,0);
  internalTanksGroup.add(dbottom);

  // engine room + pump room + peaks
  const engine = new THREE.Mesh(new THREE.BoxGeometry(SS_DEPTH*0.62, DEPTH*0.7, BEAM*0.78), TANKMAT.engine);
  engine.position.set(SS_X+SS_DEPTH*0.1, DEPTH*0.4, 0);
  engine.userData.explodeOffset = new THREE.Vector3(0,-3,0);
  internalTanksGroup.add(engine);
  registerComponentLater(engine, 'engineRoom');

  const pump = new THREE.Mesh(new THREE.BoxGeometry(6, DEPTH*0.7, BEAM*0.7), TANKMAT.pump);
  pump.position.set(cargoBlockEnd-4, DEPTH*0.4, 0);
  pump.userData.explodeOffset = new THREE.Vector3(-3,-2,0);
  internalTanksGroup.add(pump);
  registerComponentLater(pump, 'pumpRoom');

  const forepeak = new THREE.Mesh(new THREE.BoxGeometry(LOA*0.16, DEPTH*0.75, BEAM*0.5), TANKMAT.peak);
  forepeak.position.set(LOA*0.40, DEPTH*0.42, 0);
  forepeak.userData.explodeOffset = new THREE.Vector3(3,0,0);
  internalTanksGroup.add(forepeak);
  registerComponentLater(forepeak, 'forepeak');

  const steeringGear = new THREE.Mesh(new THREE.BoxGeometry(7, DEPTH*0.4, BEAM*0.6), TANKMAT.engine);
  steeringGear.position.set(-LOA*0.47, DEPTH*0.22, 0);
  steeringGear.userData.explodeOffset = new THREE.Vector3(-3,0,0);
  internalTanksGroup.add(steeringGear);
  registerComponentLater(steeringGear, 'steeringGear');

  internalTanksGroup.visible = false;
  internalTanksGroup.children.forEach(c=>{ c.userData.basePos = c.position.clone(); });
}

/* =========================================================================
   COMPONENT INFO REGISTRY
   ========================================================================= */
const COMPONENT_INFO = {
  hull: { name:'Hull (Shell Plating)', category:'Structure', location:'Full length of the vessel',
    simple:'The steel outer skin of the ship that keeps the sea out and gives the vessel its shape and strength.',
    technical:'Welded steel plating forming the outer envelope of the hull girder; sized to withstand hydrostatic, wave, and cargo-induced bending and shear loads across the vessel length.',
    terms:['Shell plating','Hull girder','Freeboard'] },
  forecastle: { name:'Forecastle', category:'Structure', location:'Extreme forward, above main deck',
    simple:'A raised deck at the very front of the ship that houses mooring gear and keeps the bow drier in heavy seas.',
    technical:'Raised structure forward of the collision bulkhead that adds reserve buoyancy and freeboard forward, and provides a working platform for anchor and mooring operations clear of green-water shipping.',
    terms:['Forecastle deck','Collision bulkhead','Freeboard'] },
  rudder: { name:'Rudder', category:'Propulsion & Steering', location:'Aft, behind the propeller',
    simple:'A large steel flap that turns to push water sideways, steering the ship left or right.',
    technical:'A high-lift rudder blade attached to the rudder stock and turned by the steering gear; deflection generates a lateral force and yawing moment used to control the vessel\u2019s heading.',
    terms:['Rudder stock','Steering gear','Yaw moment'] },
  propeller: { name:'Propeller', category:'Propulsion & Steering', location:'Aft, below the stern',
    simple:'The large spinning fan-like blades that push water backward to drive the ship forward.',
    technical:'A fixed-pitch propeller converting main-engine shaft power into thrust; blade pitch and diameter are matched to hull resistance and service speed for efficient propulsive performance.',
    terms:['Fixed-pitch propeller','Shaft power','Cavitation'] },
  tankHatches: { name:'Cargo Tank Hatches', category:'Cargo System', location:'Cargo deck, port / centerline / starboard',
    simple:'Sealed access covers on deck that let crew inspect and gauge the crude-oil tanks below without opening them to air.',
    technical:'Gas-tight ullage/sighting and Butterworth hatches fitted to each cargo tank, permitting tank gauging, sampling, and tank cleaning access while maintaining the inert atmosphere.',
    terms:['Ullage hatch','Butterworth plate','Ballast/cargo segregation'] },
  pvValves: { name:'PV Valve / Tank Vents', category:'Cargo System', location:'Cargo deck, beside tank hatches',
    simple:'Pressure-relief valves that let cargo vapor escape safely or let air in, so the tanks never over- or under-pressurize.',
    technical:'Pressure/vacuum relief valves that maintain cargo tank pressure within design limits during loading, discharge, and thermal cycling, venting to atmosphere or a vapor-recovery / mast riser system.',
    terms:['P/V valve','Tank atmosphere','Vapor emission control'] },
  cargoPiping: { name:'Cargo Piping', category:'Cargo System', location:'Fore-and-aft pipe rack on deck',
    simple:'The network of large pipes that carries crude oil between the tanks and the manifold during loading and discharge.',
    technical:'Fixed cargo lines running on deck-mounted pipe racks, connecting the manifold to individual tank suction/filling valves; sized to meet required loading and discharge rates.',
    terms:['Pipe rack','Crossover line','Discharge rate'] },
  fireMain: { name:'Fire Main', category:'Fire-Fighting System', location:'Deck pipe rack, outboard run',
    simple:'A dedicated pipe carrying seawater to hydrants and monitors all over the ship in case of fire.',
    technical:'A pressurized seawater ring/branch main fed by fire pumps, supplying deck hydrants, monitors, and the accommodation fire station in accordance with SOLAS fire-fighting requirements.',
    terms:['Fire pump','Hydrant','SOLAS Ch. II-2'] },
  cargoManifold: { name:'Cargo Manifold', category:'Cargo System', location:'Amidships, port and starboard',
    simple:'The connection point on deck where shore or ship-to-ship hoses hook up to load or discharge crude oil.',
    technical:'A bank of valved flanged connections used to interface ship cargo piping with shore loading arms or hoses; fitted with reducers, blank flanges, and drip trays for spill containment during transfer.',
    terms:['Loading arm','Reducer flange','Drip tray'] },
  windlass: { name:'Windlass', category:'Mooring Equipment', location:'Forecastle deck',
    simple:'The powerful winch that raises and lowers the anchors and their heavy chains.',
    technical:'Electro-hydraulic deck machinery driving a chain wildcat to heave in or veer the anchor cable, and warping drums for mooring line handling, sized to the vessel\u2019s equipment number.',
    terms:['Chain wildcat','Warping drum','Equipment number'] },
  anchor: { name:'Anchor', category:'Mooring Equipment', location:'Bow, port and starboard hawse pipes',
    simple:'A heavy hooked weight dropped to the seabed on a chain to hold the ship in place.',
    technical:'A stockless bower anchor stowed in the hawse pipe, deployed via the windlass; fluke geometry is designed to dig into the seabed and generate holding power proportional to anchor weight and bottom type.',
    terms:['Stockless anchor','Fluke','Hawse pipe'] },
  fairlead: { name:'Fairlead', category:'Mooring Equipment', location:'Bulwark, forward and aft mooring stations',
    simple:'A smooth-edged fitting that guides a mooring rope over the ship\u2019s side without chafing it.',
    technical:'A closed or roller-type fitting set into the bulwark that changes the lead angle of a mooring line from the winch drum to the shore bollard while minimizing line wear.',
    terms:['Bulwark','Roller fairlead','Mooring line'] },
  bollard: { name:'Bollard', category:'Mooring Equipment', location:'Deck edge, fore, mid and aft stations',
    simple:'A short strong post on deck that mooring ropes are tied off to.',
    technical:'A pair of cast steel bitts through-bolted to reinforced deck structure, used to secure mooring lines led from the winch or windlass, rated to the line\u2019s safe working load.',
    terms:['Bitts','Safe working load','Mooring station'] },
  mooringWinch: { name:'Mooring Winch', category:'Mooring Equipment', location:'Deck, forward and aft mooring stations',
    simple:'A motorized drum that reels mooring rope in or out under control.',
    technical:'A hydraulically or electrically driven winch with a warping drum and storage reel, used to heave, render, and hold mooring lines during berthing operations.',
    terms:['Warping drum','Render/recover','Berthing'] },
  accommodation: { name:'Accommodation Block', category:'Superstructure', location:'Aft superstructure',
    simple:'The multi-deck building at the stern where the crew lives, works, and eats.',
    technical:'A multi-tier deckhouse containing cabins, mess rooms, offices and the navigation bridge, isolated from cargo spaces by a gas-tight bulkhead and protected accommodation ventilation system.',
    terms:['Deckhouse','A-60 bulkhead','Citadel'] },
  bridge: { name:'Navigation Bridge', category:'Superstructure', location:'Top of the accommodation block',
    simple:'The command center where officers steer the ship and keep watch, with a clear view over the bow.',
    technical:'The vessel\u2019s primary navigation and command space, housing radar/ARPA, ECDIS, steering console, and communications equipment, positioned for maximum forward and lateral visibility per SOLAS requirements.',
    terms:['ECDIS','ARPA','Conning position'] },
  bridgeWing: { name:'Bridge Wing', category:'Superstructure', location:'Extending from the bridge, port and starboard',
    simple:'An open platform extending out from the bridge so officers can see straight down the ship\u2019s side when docking.',
    technical:'An open extension of the bridge deck providing an unobstructed view of the ship\u2019s side and mooring stations during berthing and pilotage, fitted with repeater instruments.',
    terms:['Docking console','Pilotage','Repeater compass'] },
  funnel: { name:'Funnel', category:'Machinery', location:'Aft, above the engine casing',
    simple:'The tall stack that carries engine and generator exhaust safely up and away from the ship.',
    technical:'The uptake casing routing main engine and auxiliary generator exhaust gas to atmosphere, often integrating the boiler uptakes, silencers, and spark arrestors.',
    terms:['Uptake casing','Exhaust gas','Spark arrestor'] },
  radar: { name:'Radar Antenna', category:'Navigation Equipment', location:'Navigation mast',
    simple:'A rotating antenna that bounces radio waves off other ships and land to show them on a screen.',
    technical:'An X-band or S-band scanner feeding the bridge ARPA/radar display, used for collision avoidance and coastal navigation in restricted visibility.',
    terms:['ARPA','X-band / S-band','Collision avoidance'] },
  gnss: { name:'GNSS / GPS Antenna', category:'Navigation Equipment', location:'Navigation mast',
    simple:'A small dome that receives satellite signals to tell the ship exactly where it is.',
    technical:'A satellite positioning antenna feeding GPS/GNSS position, course and speed data to the bridge navigation systems and voyage data recorder.',
    terms:['GNSS','VDR','Position fixing'] },
  vhf: { name:'VHF / Communication Antenna', category:'Navigation Equipment', location:'Navigation mast',
    simple:'A whip antenna used for short-range radio calls to other ships, pilots, and port control.',
    technical:'A VHF whip antenna supporting bridge-to-bridge and port operations communication, including DSC distress alerting.',
    terms:['VHF/DSC','Bridge-to-bridge','Port control'] },
  lifeboat: { name:'Lifeboat', category:'Life-Saving Appliance', location:'Superstructure, port and starboard',
    simple:'A fully enclosed rescue boat that the whole crew can escape in if the ship must be abandoned.',
    technical:'A totally enclosed lifeboat launched by gravity davit, sized for full complement, meeting SOLAS/LSA Code requirements for survival craft.',
    terms:['LSA Code','Gravity davit','Survival craft'] },
  rescueBoat: { name:'Rescue Boat', category:'Life-Saving Appliance', location:'Superstructure, aft of the lifeboats',
    simple:'A fast, light boat used to recover a person who has fallen overboard.',
    technical:'A dedicated rescue boat, quick to launch, used for man-overboard recovery and marshalling of survival craft, per SOLAS requirements.',
    terms:['Man overboard','Fast rescue craft'] },
  liferaft: { name:'Life Raft', category:'Life-Saving Appliance', location:'Superstructure sides, canister-mounted',
    simple:'An inflatable raft in a hard canister that pops open and inflates automatically if the ship sinks.',
    technical:'A hydrostatic-release inflatable liferaft stowed in a GRP canister, providing additional survival craft capacity beyond the lifeboats.',
    terms:['Hydrostatic release unit','GRP canister'] },
  fireMonitor: { name:'Fire Monitor', category:'Fire-Fighting System', location:'Cargo deck, forward area',
    simple:'A big adjustable nozzle that sprays large volumes of water or foam onto a fire from a distance.',
    technical:'A remotely or manually trained deck fire monitor supplied from the fire main, capable of delivering water or foam solution over the cargo deck for exposure protection and fire-fighting.',
    terms:['Foam monitor','Fire main','Exposure protection'] },
  loadLine: { name:'Load Line / Draft Marks', category:'Safety Markings', location:'Hull sides, bow and midships',
    simple:'Painted marks on the hull that show how deep the ship is sitting in the water and its maximum safe loading depth.',
    technical:'Draft marks and the Plimsoll load line disc/marks indicating maximum permissible draft for given water density and season, assigned per the International Convention on Load Lines.',
    terms:['Plimsoll mark','Draft mark','ICLL'] },
  igSystem: { name:'Inert Gas (IG) System Riser', category:'Cargo Safety System', location:'Deck, near funnel/engine casing',
    simple:'Pipework that fills the empty space above the oil in each tank with low-oxygen gas so it cannot catch fire.',
    technical:'Delivers scrubbed, cooled flue gas (or nitrogen) to cargo tanks to maintain an oxygen content below the flammability threshold, preventing an explosive atmosphere during cargo operations.',
    terms:['Flue gas','Flammability limit','Tank atmosphere'] },
  fuelVent: { name:'Fuel Tank Vent', category:'Fuel System', location:'Deck, near engine casing',
    simple:'A small pipe that lets air in and out of the ship\u2019s own fuel bunker tanks.',
    technical:'A sounding/vent pipe for bunker fuel storage tanks, allowing safe pressure equalization during bunkering and consumption.',
    terms:['Bunker tank','Sounding pipe'] },
  engineCasing: { name:'Engine Room Casing', category:'Machinery Space', location:'Deck level, forward of the funnel',
    simple:'The structure that covers the top of the engine room and lets air and exhaust move in and out.',
    technical:'The trunking enclosing engine room ventilation, exhaust uptakes and escape routes between the machinery space and open deck.',
    terms:['Engine room ventilation','Escape trunk'] },
  cargoTank: { name:'Cargo Tank', category:'Cargo System', location:'Below the cargo deck, port / center / starboard',
    simple:'One of the huge steel compartments inside the hull that actually holds the crude oil.',
    technical:'A subdivided cargo tank forming part of the double-hull arrangement, sized and segregated to limit outflow in the event of hull damage, per MARPOL Annex I requirements.',
    terms:['Double hull','MARPOL Annex I','Segregated ballast tank'] },
  ballastTank: { name:'Ballast Tank', category:'Ballast System', location:'Double-hull wing spaces, port and starboard',
    simple:'Spaces along the ship\u2019s sides that are filled with seawater to keep the ship stable and at the right depth when it isn\u2019t fully loaded with cargo.',
    technical:'Segregated ballast tanks within the double-hull space, filled/emptied via the ballast system to control trim, list, stability and draft independent of the cargo system.',
    terms:['Segregated ballast','Trim and stability','Double-hull space'] },
  engineRoom: { name:'Engine Room', category:'Machinery Space', location:'Aft, below the superstructure',
    simple:'Where the ship\u2019s main engine and generators live, providing the power to move and run the ship.',
    technical:'Houses the main propulsion engine, auxiliary generators, boilers and associated systems; separated from cargo tanks by the engine room bulkhead and cofferdam for safety.',
    terms:['Main engine','Cofferdam','Auxiliary generator'] },
  pumpRoom: { name:'Pump Room', category:'Cargo System', location:'Between the cargo block and engine room',
    simple:'A room holding the powerful pumps that move crude oil out of the tanks during discharge.',
    technical:'A gas-hazardous space containing cargo, stripping and ballast pumps, positioned between the cargo tanks and machinery space with dedicated ventilation and gas-detection arrangements.',
    terms:['Cargo pump','Stripping pump','Gas-hazardous space'] },
  forepeak: { name:'Forepeak Tank', category:'Ballast System', location:'Extreme bow, forward of the collision bulkhead',
    simple:'A tank right at the front of the ship, mainly used for ballast water and trim adjustment.',
    technical:'A ballast tank forward of the collision bulkhead used for trim correction and structural buoyancy reserve in the event of bow damage.',
    terms:['Collision bulkhead','Trim correction'] },
  steeringGear: { name:'Steering Gear Compartment', category:'Machinery Space', location:'Extreme stern, below the poop deck',
    simple:'A compartment at the very back housing the hydraulic machinery that swings the rudder.',
    technical:'Houses the steering gear rams/motors that rotate the rudder stock in response to bridge helm orders, fitted with emergency steering arrangements per SOLAS.',
    terms:['Rudder stock','Emergency steering','Poop deck'] }
};

/* =========================================================================
   SYSTEMS DATA (for the Systems toggle row + panel)
   ========================================================================= */
const SYSTEMS_DATA = {
  cargo: { label:'Cargo System', color:0xff8c42, keys:['cargoPiping','cargoManifold','tankHatches','pvValves','cargoTank','pumpRoom'],
    desc:'Moves crude oil between shore/ship connections and the cargo tanks via the manifold, deck piping and cargo pumps.' },
  ballast: { label:'Ballast System', color:0x3ea7ff, keys:['ballastTank','forepeak'],
    desc:'Fills and empties segregated tanks in the double hull to control draft, trim, list and stability independent of the cargo.' },
  fire: { label:'Fire-Fighting System', color:0xe8544a, keys:['fireMain','fireMonitor'],
    desc:'A pressurized seawater main feeding deck monitors and hydrants, providing fire suppression and exposure protection across the vessel.' },
  inertgas: { label:'Inert Gas System', color:0x8f6fd8, keys:['igSystem','pvValves'],
    desc:'Supplies low-oxygen gas to cargo tanks to keep the atmosphere below the flammability limit throughout cargo operations.' },
  fuel: { label:'Fuel System', color:0xc9a24a, keys:['fuelVent','engineCasing'],
    desc:'Stores and supplies bunker fuel to the main engine and generators, with dedicated venting and sounding arrangements.' },
  navigation: { label:'Navigation Equipment', color:0x5fd0d9, keys:['radar','gnss','vhf','bridge'],
    desc:'Radar, GNSS, VHF and the bridge console together give the watch officer positioning, collision-avoidance and communication capability.' }
};

/* =========================================================================
   FINALIZE COMPONENT REGISTRY — wire pendingRegistrations to real objects
   ========================================================================= */
const registry = []; // { mesh(s), key, info }
const meshToEntry = new Map();
pendingRegistrations.forEach(({mesh,key})=>{
  const info = COMPONENT_INFO[key];
  if (!info) return;
  const entry = { mesh, key, info, worldPos: new THREE.Vector3() };
  registry.push(entry);
  mesh.userData.registryKey = key;
  meshToEntry.set(mesh, entry);
  // also map immediate children so raycasts on sub-meshes resolve to the parent entry
  mesh.traverse ? mesh.traverse(c=>{ if (c!==mesh) meshToEntry.set(c, entry); }) : null;
});

/* =========================================================================
   RAYCAST SELECTION / HOVER
   ========================================================================= */
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
let hoveredEntry = null;
let selectedEntry = null;

// selection reticle (a simple ring + crosshair sprite drawn in 3D, ECDIS-style)
const reticleGroup = new THREE.Group();
{
  const ringGeo = new THREE.RingGeometry(1,1.12,32);
  const ringMat = new THREE.MeshBasicMaterial({ color:0x5fd0d9, side:THREE.DoubleSide, transparent:true, opacity:0.9 });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  reticleGroup.add(ring);
  const tickMat = new THREE.MeshBasicMaterial({ color:0x5fd0d9 });
  [0,90,180,270].forEach(deg=>{
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.16,0.5), tickMat);
    const r = THREE.MathUtils.degToRad(deg);
    tick.position.set(Math.cos(r)*1.35, Math.sin(r)*1.35, 0);
    tick.rotation.z = r;
    reticleGroup.add(tick);
  });
  reticleGroup.visible = false;
  scene.add(reticleGroup);
}

const _box3 = new THREE.Box3();
function getWorldPos(mesh, out){
  // Bounding-box center is robust for both single meshes and groups whose
  // children carry the real local offsets (rather than the group's own origin).
  _box3.setFromObject(mesh);
  _box3.getCenter(out);
  return out;
}

function raycastAt(clientX, clientY){
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.x = ((clientX-rect.left)/rect.width)*2-1;
  pointerNdc.y = -((clientY-rect.top)/rect.height)*2+1;
  raycaster.setFromCamera(pointerNdc, camera);
  const meshes = registry.map(r=>r.mesh);
  const hits = raycaster.intersectObjects(meshes, true);
  if (hits.length===0) return null;
  let obj = hits[0].object;
  while (obj && !meshToEntry.has(obj)) obj = obj.parent;
  return obj ? meshToEntry.get(obj) : null;
}

function setHover(entry){
  if (hoveredEntry === entry) return;
  hoveredEntry = entry;
  renderer.domElement.style.cursor = entry ? 'pointer' : 'grab';
}

function selectEntry(entry){
  selectedEntry = entry;
  if (!entry){ reticleGroup.visible = false; hideInfoPanel(); return; }
  const pos = new THREE.Vector3();
  entry.mesh.updateWorldMatrix(true,false);
  const box = new THREE.Box3().setFromObject(entry.mesh);
  box.getCenter(pos);
  const size = new THREE.Vector3(); box.getSize(size);
  const scale = Math.max(1.4, Math.max(size.x,size.y,size.z)*0.62);
  reticleGroup.position.copy(pos);
  reticleGroup.scale.setScalar(scale);
  reticleGroup.visible = true;
  showInfoPanel(entry);
}

renderer.domElement.addEventListener('pointermove', (e)=>{
  if (e.pointerType === 'touch') return;
  const entry = raycastAt(e.clientX, e.clientY);
  setHover(entry);
});

let downPos = null;
renderer.domElement.addEventListener('pointerdown', (e)=>{ downPos = {x:e.clientX,y:e.clientY}; });
renderer.domElement.addEventListener('pointerup', (e)=>{
  if (!downPos) return;
  const dx = e.clientX-downPos.x, dy = e.clientY-downPos.y;
  downPos = null;
  if (Math.hypot(dx,dy) > 6) return; // treat as a drag, not a click
  const entry = raycastAt(e.clientX, e.clientY);
  if (entry) selectEntry(entry); else selectEntry(null);
});

/* =========================================================================
   INFO PANEL
   ========================================================================= */
const infoPanel = document.getElementById('info-panel');
const infoContent = document.getElementById('info-content');
document.getElementById('info-close').addEventListener('click', ()=> selectEntry(null));

function showInfoPanel(entry){
  const info = entry.info;
  infoContent.innerHTML = `
    <div class="cat-tag">${info.category}</div>
    <h3>${info.name}</h3>
    <div class="loc mono">${info.location}</div>
    <div class="field-lbl">Simple explanation</div>
    <div class="field-txt">${info.simple}</div>
    <div class="field-lbl">Technical explanation</div>
    <div class="tech-box">${info.technical}</div>
    <div class="field-lbl">Maritime terminology</div>
    <div class="terms">${info.terms.map(t=>`<span class="term">${t}</span>`).join('')}</div>
  `;
  infoPanel.classList.add('show');
}
function hideInfoPanel(){ infoPanel.classList.remove('show'); }

/* =========================================================================
   LABELS (toggle) — curated major-component leader-line labels
   ========================================================================= */
const LABEL_KEYS = ['bridge','cargoManifold','tankHatches','accommodation','funnel','mooringWinch','anchor','forecastle'];
const labelDefs = LABEL_KEYS.map(k=>{
  const entry = registry.find(r=>r.key===k);
  return entry ? { text: entry.info.name.toUpperCase(), mesh: entry.mesh } : null;
}).filter(Boolean);
// add STERN as a fixed world-position label (no dedicated mesh)
labelDefs.push({ text:'STERN', worldPos:new THREE.Vector3(-LOA/2, DECK_Y-DRAFT+4, 0), fixed:true });

const labelsLayer = document.getElementById('labels-layer');
let labelsOn = false;
const labelEls = labelDefs.map(def=>{
  const el = document.createElement('div');
  el.className = 'ship-label';
  el.innerHTML = `${def.text}<div class="leader"></div>`;
  el.style.display = 'none';
  labelsLayer.appendChild(el);
  return el;
});

function updateLabels(){
  if (!labelsOn) return;
  const tmp = new THREE.Vector3();
  labelDefs.forEach((def,i)=>{
    if (def.fixed){ tmp.copy(def.worldPos); shipRoot.localToWorld(tmp); }
    else getWorldPos(def.mesh, tmp);
    tmp.project(camera);
    const behind = tmp.z > 1;
    const x = (tmp.x*0.5+0.5)*window.innerWidth;
    const y = (-tmp.y*0.5+0.5)*window.innerHeight;
    const el = labelEls[i];
    if (behind || x<0 || x>window.innerWidth || y<0 || y>window.innerHeight){
      el.style.display='none';
    } else {
      el.style.display='block';
      el.style.left = x+'px';
      el.style.top = (y-14)+'px';
      el.querySelector('.leader').style.height = '14px';
    }
  });
}

/* =========================================================================
   LEARN MODE MARKERS
   ========================================================================= */
const LEARN_KEYS = ['forecastle','windlass','anchor','cargoManifold','cargoTank','ballastTank','pumpRoom',
  'engineRoom','rudder','propeller','mooringWinch','fairlead','igSystem','fireMonitor','bridge','accommodation'];
let learnOn = false;
const learnEls = LEARN_KEYS.map(key=>{
  const entry = registry.find(r=>r.key===key);
  if (!entry) return null;
  const el = document.createElement('div');
  el.className = 'marker-dot';
  el.innerHTML = '<div class="ring"></div><div class="core"></div>';
  el.style.display = 'none';
  el.addEventListener('click', ()=> selectEntry(entry));
  labelsLayer.appendChild(el);
  return { el, entry };
}).filter(Boolean);

function updateLearnMarkers(){
  if (!learnOn) return;
  const tmp = new THREE.Vector3();
  learnEls.forEach(({el,entry})=>{
    getWorldPos(entry.mesh, tmp);
    tmp.project(camera);
    const behind = tmp.z>1;
    const x = (tmp.x*0.5+0.5)*window.innerWidth;
    const y = (-tmp.y*0.5+0.5)*window.innerHeight;
    if (behind){ el.style.display='none'; return; }
    el.style.display='block';
    el.style.left=x+'px'; el.style.top=y+'px';
    el.style.pointerEvents = 'auto';
  });
}

/* =========================================================================
   CAMERA PRESETS + SMOOTH TRANSITIONS
   ========================================================================= */
const shipCenter = new THREE.Vector3(0, DECK_Y-DRAFT-4, 0);
const CAMERA_VIEWS = {
  free:   { pos:new THREE.Vector3(230,110,230), target:shipCenter.clone() },
  top:    { pos:new THREE.Vector3(0.2, 430, 0.15), target:new THREE.Vector3(0,2,0) },
  bow:    { pos:new THREE.Vector3(LOA*0.62, 34, 0), target:new THREE.Vector3(LOA*0.30,8,0) },
  stern:  { pos:new THREE.Vector3(-LOA*0.62, 38, 0), target:new THREE.Vector3(-LOA*0.30,10,0) },
  port:   { pos:new THREE.Vector3(10, 46, 195), target:new THREE.Vector3(0,10,0) },
  starboard: { pos:new THREE.Vector3(10, 46, -195), target:new THREE.Vector3(0,10,0) },
  bridge: { pos:new THREE.Vector3(SS_X+10, superstructureGroup.userData.bridgeY+4-DRAFT, 0), target:new THREE.Vector3(LOA*0.3, 30-DRAFT, 0) },
  cargo:  { pos:new THREE.Vector3(LOA*0.05, 27-DRAFT, 46), target:new THREE.Vector3(-LOA*0.02, 12-DRAFT, 0) }
};

let camTween = null;
function flyTo(viewKey){
  const v = CAMERA_VIEWS[viewKey];
  if (!v) return;
  camTween = {
    t:0, dur:1.15,
    fromPos: camera.position.clone(), toPos: v.pos.clone(),
    fromTarget: controls.target.clone(), toTarget: v.target.clone()
  };
  controls.enabled = false;
}
function easeInOutCubic(t){ return t<0.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2; }
function updateCameraTween(dt){
  if (!camTween) return;
  camTween.t += dt/camTween.dur;
  const e = easeInOutCubic(Math.min(1,camTween.t));
  camera.position.lerpVectors(camTween.fromPos, camTween.toPos, e);
  controls.target.lerpVectors(camTween.fromTarget, camTween.toTarget, e);
  if (camTween.t>=1){ camTween=null; controls.enabled = true; }
}

function fitShipToScreen(){
  const box = new THREE.Box3().setFromObject(shipRoot);
  const size = new THREE.Vector3(); box.getSize(size);
  const center = new THREE.Vector3(); box.getCenter(center);
  const radius = size.length()*0.5;
  const fov = camera.fov * (Math.PI/180);
  const dist = (radius / Math.sin(fov/2)) * 1.05;
  const dir = camera.position.clone().sub(controls.target).normalize();
  camTween = {
    t:0, dur:1.0,
    fromPos: camera.position.clone(), toPos: center.clone().add(dir.multiplyScalar(dist)),
    fromTarget: controls.target.clone(), toTarget: center.clone()
  };
  controls.enabled = false;
}

/* =========================================================================
   MODES — normal / technical / exploded / cutaway
   ========================================================================= */
let currentMode = 'normal';
let explodeAmount = 0; // 0..1, animated
const explodeTargets = { superstructure:new THREE.Vector3(0,0,0), funnel:new THREE.Vector3(0,0,0), mast:new THREE.Vector3(0,0,0) };

function setMode(mode){
  currentMode = mode;
  const cutaway = (mode==='cutaway' || mode==='exploded');
  const exploded = (mode==='exploded');
  const technical = (mode==='technical');

  internalTanksGroup.visible = cutaway;
  upperHull.material = technical ? MAT.hullUpperTech : MAT.hullUpper;
  [lowerHull, upperHull, ...forecastleGroup.children].forEach(m=>{
    if (!m.material) return;
    m.material.transparent = cutaway;
    m.material.opacity = cutaway ? 0.16 : 1;
    m.material.depthWrite = !cutaway;
  });

  explodeTargets.superstructure.set(exploded?-14:0, exploded?22:0, 0);
  explodeTargets.funnel.set(exploded?-18:0, exploded?42:0, 0);
  explodeTargets.mast.set(exploded?-20:0, exploded?58:0, 0);

  document.querySelectorAll('[data-mode]').forEach(el=>el.classList.toggle('active', el.dataset.mode===mode));
  if (mode==='normal') hideSidePanel();
}

/* =========================================================================
   SYSTEMS TOGGLE
   ========================================================================= */
const activeSystems = new Set();
function applySystemHighlight(sysKey, on){
  const sys = SYSTEMS_DATA[sysKey];
  sys.keys.forEach(compKey=>{
    registry.filter(r=>r.key===compKey).forEach(r=>{
      r.mesh.traverse(c=>{
        if (c.material && c.material.emissive){
          c.material.emissive.set(on ? sys.color : 0x000000);
          c.material.emissiveIntensity = on ? 0.85 : (c.userData.baseEmissive || 0);
        }
      });
    });
  });
}
function toggleSystem(sysKey){
  const on = !activeSystems.has(sysKey);
  if (on) activeSystems.add(sysKey); else activeSystems.delete(sysKey);
  applySystemHighlight(sysKey, on);
  document.querySelector(`[data-sys="${sysKey}"]`).classList.toggle('active', on);
  renderSystemsSidePanel();
}
function renderSystemsSidePanel(){
  if (activeSystems.size===0){ if (currentTab==='systems') showSystemsIntro(); return; }
  const items = [...activeSystems].map(k=>{
    const s = SYSTEMS_DATA[k];
    return `<div class="sys-item" style="border-left-color:#${s.color.toString(16).padStart(6,'0')}"><div class="st">${s.label}</div><div class="sd">${s.desc}</div></div>`;
  }).join('');
  showSidePanel(`<h2>Ship Systems</h2><div class="sp-sub mono">${activeSystems.size} active</div>${items}`);
}

/* =========================================================================
   DAY / NIGHT
   ========================================================================= */
let isNight = false;
function setNight(on){
  isNight = on;
  sun.intensity = on ? 0.15 : 2.1;
  hemi.intensity = on ? 0.18 : 0.85;
  fillLight.intensity = on ? 0.05 : 0.35;
  scene.background = new THREE.Color(on ? 0x040810 : 0x0e2138);
  scene.fog.color = new THREE.Color(on ? 0x040810 : 0x0a1626);
  oceanUniforms.colorDeep.value.set(on ? 0x020507 : 0x08192b);
  oceanUniforms.colorShallow.value.set(on ? 0x0b2a38 : 0x1c6e86);
  mastGroup.userData.deckLightRefs.forEach(l=> l.intensity = on ? 2.2 : 0);
  document.getElementById('toggle-night').classList.toggle('on', on);
  [MAT.window].forEach(m=>{ m.emissiveIntensity = on ? 0.9 : 0; m.emissive.set(on?0xf2c56a:0x0a1420); });
}

/* =========================================================================
   SIDE PANEL (Ship Info / Systems intro / About)
   ========================================================================= */
const sidePanel = document.getElementById('side-panel');
function showSidePanel(html){ sidePanel.innerHTML = html; sidePanel.classList.add('show'); }
function hideSidePanel(){ sidePanel.classList.remove('show'); }

function showShipInfo(){
  showSidePanel(`
    <h2>Ship Specifications</h2>
    <div class="sp-sub mono">Representative VLCC — approximate values</div>
    <div class="spec-row"><span class="k">Ship type</span><span class="v">VLCC (Crude Oil Tanker)</span></div>
    <div class="spec-row"><span class="k">Length overall</span><span class="v">${LOA.toFixed(0)} m</span></div>
    <div class="spec-row"><span class="k">Breadth (beam)</span><span class="v">${BEAM.toFixed(0)} m</span></div>
    <div class="spec-row"><span class="k">Molded depth</span><span class="v">${DEPTH.toFixed(1)} m</span></div>
    <div class="spec-row"><span class="k">Design draft</span><span class="v">${DRAFT.toFixed(1)} m</span></div>
    <div class="spec-row"><span class="k">Deadweight</span><span class="v">~318,000 t</span></div>
    <div class="spec-row"><span class="k">Gross tonnage</span><span class="v">~162,000 GT</span></div>
    <div class="spec-row"><span class="k">Cargo capacity</span><span class="v">~2,200,000 bbl</span></div>
    <div class="spec-row"><span class="k">Cargo tanks</span><span class="v">15 (5 rows × 3)</span></div>
    <div class="spec-row"><span class="k">Ballast tanks</span><span class="v">Double-hull segregated</span></div>
    <div class="spec-row"><span class="k">Main engine</span><span class="v">Low-speed 2-stroke diesel</span></div>
    <div class="spec-row"><span class="k">Propulsion</span><span class="v">Single fixed-pitch propeller</span></div>
    <div class="spec-row"><span class="k">Service speed</span><span class="v">~15.5 knots</span></div>
    <div class="spec-row"><span class="k">Complement</span><span class="v">~25–30 crew</span></div>
    <div class="note">Figures are representative of a typical modern VLCC class, not a specific named vessel. Use View → Free / Top and Explore to inspect the model.</div>
  `);
}
function showSystemsIntro(){
  showSidePanel(`
    <h2>Ship Systems</h2>
    <div class="sp-sub mono">Tap a chip in the Systems panel to highlight it</div>
    <p>Each system below routes through dedicated piping, machinery and equipment on the vessel. Activate one or more to highlight its components in the 3D view.</p>
    ${Object.entries(SYSTEMS_DATA).map(([k,s])=>`<div class="sys-item" style="border-left-color:#${s.color.toString(16).padStart(6,'0')}"><div class="st">${s.label}</div><div class="sd">${s.desc}</div></div>`).join('')}
  `);
}
function showAbout(){
  showSidePanel(`
    <h2>About VLCCs</h2>
    <div class="sp-sub mono">Very Large Crude Carrier</div>
    <p>A VLCC is a crude-oil tanker in the 200,000–320,000 deadweight-tonne range — among the largest mobile structures ever built. VLCCs move crude oil in bulk between production terminals and refineries, typically on long deep-sea voyages that don't require Suez or Panama transit.</p>
    <p>Their design centers on the double hull: an outer shell and an inner cargo boundary separated by ballast space, required by MARPOL Annex I to limit oil outflow in the event of hull damage. Cargo is carried in a series of segregated tanks, moved by dedicated pumps through a manifold system, and kept safe from ignition by an inert gas system.</p>
    <p>This viewer is a procedurally built, representative digital twin intended for maritime education — for deck officers, naval architecture students, and anyone exploring how a modern crude carrier is arranged. Dimensions and equipment are illustrative of the class rather than a specific vessel.</p>
  `);
}

/* =========================================================================
   UI WIRING
   ========================================================================= */
document.querySelectorAll('[data-view]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    document.querySelectorAll('[data-view]').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    flyTo(btn.dataset.view);
  });
});
document.getElementById('reset-view-btn').addEventListener('click', ()=>{
  document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active', b.dataset.view==='free'));
  flyTo('free');
});
document.getElementById('fit-view-btn').addEventListener('click', fitShipToScreen);

document.querySelectorAll('[data-mode]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    setMode(btn.dataset.mode);
    if (btn.dataset.mode==='technical') showSidePanel(`<h2>Technical / Schematic Mode</h2><div class="sp-sub mono">Hull rendered semi-transparent</div><p>Use the Systems panel to highlight individual piping and equipment groups against the schematic hull.</p>`);
  });
});

document.querySelectorAll('[data-sys]').forEach(btn=>{
  btn.addEventListener('click', ()=> toggleSystem(btn.dataset.sys));
});

document.getElementById('toggle-labels').addEventListener('click', (e)=>{
  labelsOn = !labelsOn;
  e.currentTarget.classList.toggle('on', labelsOn);
  labelEls.forEach(el=> el.style.display = labelsOn ? 'block' : 'none');
  if (!labelsOn) labelEls.forEach(el=> el.style.display='none');
});
document.getElementById('toggle-learn').addEventListener('click', (e)=>{
  learnOn = !learnOn;
  e.currentTarget.classList.toggle('on', learnOn);
  learnEls.forEach(({el})=> el.style.display = learnOn ? 'block' : 'none');
});
document.getElementById('toggle-night').addEventListener('click', ()=> setNight(!isNight));

let currentTab = 'home';
document.querySelectorAll('.tab-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    currentTab = btn.dataset.tab;
    if (currentTab==='home') hideSidePanel();
    else if (currentTab==='ship-info') showShipInfo();
    else if (currentTab==='explore') showSidePanel(`<h2>Explore the Vessel</h2><p>Tap or click any highlighted part of the ship — hatches, pipework, mooring gear, the bridge, lifeboats and more — to open its inspection panel with plain-language and technical explanations.</p><p>Try the <b>View</b> presets on the right to jump straight to the bow, stern, bridge or cargo deck.</p>`);
    else if (currentTab==='systems') showSystemsIntro();
    else if (currentTab==='learn') { learnOn = true; document.getElementById('toggle-learn').classList.add('on'); learnEls.forEach(({el})=> el.style.display='block'); showSidePanel(`<h2>Learn the Ship</h2><p>Pulsing markers highlight key components across the vessel. Tap any marker to open a plain-language explanation, technical detail, and the maritime terminology behind it.</p>`); }
    else if (currentTab==='about') showAbout();
  });
});

// mobile dock collapse
const dock = document.getElementById('control-dock');
const dockBtn = document.getElementById('dock-collapse-btn');
function checkMobile(){
  const mobile = window.innerWidth <= 720;
  dockBtn.style.display = mobile ? 'flex' : 'none';
  if (mobile) dock.style.display = 'none';
  else dock.style.display = 'flex';
}
dockBtn.addEventListener('click', ()=>{
  dock.style.display = (dock.style.display==='none') ? 'flex' : 'none';
});
window.addEventListener('resize', checkMobile);
checkMobile();

/* =========================================================================
   ANIMATE LOOP
   ========================================================================= */
const clock = new THREE.Clock();
let explodeCurrent = { superstructure:new THREE.Vector3(), funnel:new THREE.Vector3(), mast:new THREE.Vector3() };

function animate(){
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  oceanUniforms.time.value = t;

  updateCameraTween(dt);
  controls.update();

  // ease group offsets toward explode targets
  ['superstructure','funnel','mast'].forEach(g=>{
    const grp = g==='superstructure'?superstructureGroup : g==='funnel'?funnelGroup : mastGroup;
    explodeCurrent[g].lerp(explodeTargets[g], 1-Math.pow(0.001, dt));
    grp.position.copy(explodeCurrent[g]);
  });

  // ease internal tank pieces toward their explode offsets when visible
  if (internalTanksGroup.visible){
    internalTanksGroup.children.forEach(c=>{
      if (!c.userData.basePos) return;
      const target = currentMode==='exploded'
        ? c.userData.basePos.clone().add(c.userData.explodeOffset||new THREE.Vector3())
        : c.userData.basePos;
      c.position.lerp(target, 1-Math.pow(0.0008, dt));
    });
  }

  if (reticleGroup.visible){
    reticleGroup.lookAt(camera.position);
    reticleGroup.rotation.z = t*0.4;
  }

  updateLabels();
  updateLearnMarkers();

  renderer.render(scene, camera);
}

/* =========================================================================
   BOOT SEQUENCE
   ========================================================================= */
let bootIdx = 0;
const bootTimer = setInterval(()=>{
  tickLoading();
  bootIdx++;
  if (bootIdx >= LOADING_STEPS.length){
    clearInterval(bootTimer);
    setTimeout(()=>{
      loadingScreen.classList.add('hidden');
    }, 350);
  }
}, 260);

animate();
