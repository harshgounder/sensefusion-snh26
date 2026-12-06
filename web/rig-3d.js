import * as THREE from "./vendor/three/three.module.min.js";

const viewport = document.querySelector("#rig-3d");
const fallback = document.querySelector("#rig-cutaway");
const canvasArea = viewport.parentElement;
const overlays = canvasArea.querySelector(".scene-readouts");
const buttons = canvasArea.querySelector(".camera-controls");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const playControl = document.querySelector("#play-button");

function createRenderer() {
  try {
    const context = viewport.getContext("webgl2", {antialias: true});
    if (!context) return null;
    return new THREE.WebGLRenderer({canvas: viewport, context, antialias: true});
  } catch {
    return null;
  }
}

const nearExperiment = new IntersectionObserver(entries => {
  if (!entries.some(entry => entry.isIntersecting)) return;
  nearExperiment.disconnect();
  const renderer = createRenderer();
  if (renderer) mount(renderer);
  else canvasArea.dataset.renderer = "schematic";
}, {rootMargin: "400px"});
nearExperiment.observe(canvasArea);

function mount(view) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x171b19);
  const camera = new THREE.OrthographicCamera();
  const model = new THREE.Group();
  scene.add(model);
  view.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  view.outputColorSpace = THREE.SRGBColorSpace;
  view.toneMapping = THREE.ACESFilmicToneMapping;
  view.toneMappingExposure = 1.32;

  scene.add(new THREE.HemisphereLight(0xf3eee5, 0x58636b, 2.2));
  const light = new THREE.DirectionalLight(0xfff2db, 3.4);
  light.position.set(-7, 9, 6);
  scene.add(light);
  const rimLight = new THREE.DirectionalLight(0xb3e1da, 2.0);
  rimLight.position.set(7, 4, -4);
  scene.add(rimLight);

  const surface = (color, extra = {}) => new THREE.MeshStandardMaterial({
    color, metalness: .27, roughness: .49, ...extra
  });
  const graphite = surface(0x303633);
  const steel = surface(0x64716d, {metalness: .62, roughness: .31});
  const edge = surface(0x9caaa1, {metalness: .57, roughness: .35});
  const bolts = surface(0x4e544d);
  const seal = surface(0x202523);
  const brass = surface(0xbd774a, {metalness: .62});
  const glass = surface(0x89beb1, {transparent: true, opacity: .20, side: THREE.DoubleSide, depthWrite: false});
  const waterMaterial = surface(0x408d85, {metalness: .13, roughness: .20});
  const unavailable = new THREE.MeshBasicMaterial({color: 0xee8158});
  const active = new THREE.MeshBasicMaterial({color: 0x92d8be});
  const inactive = new THREE.MeshBasicMaterial({color: 0x778680});

  function mesh(parent, shape, material, x, y, z) {
    const object = new THREE.Mesh(shape, material);
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  }
  const box = (parent, w, h, d, mat, x, y, z) =>
    mesh(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  function cylinder(parent, r, height, mat, x, y, z, segments = 40) {
    return mesh(parent, new THREE.CylinderGeometry(r, r, height, segments), mat, x, y, z);
  }
  function ring(parent, radius, thickness, material, x, y, z, horizontal = true) {
    const item = mesh(parent, new THREE.TorusGeometry(radius, thickness, 12, 56), material, x, y, z);
    if (horizontal) item.rotation.x = Math.PI / 2;
    return item;
  }
  const v = (x, y, z) => new THREE.Vector3(x, y, z);

  box(model, 13.1, .24, 4.08, graphite, 0, .07, 0);
  box(model, 12.75, .035, 3.82, surface(0x3b423b), 0, .205, 0);
  for (const z of [-1.63, 1.63]) {
    box(model, 12.4, .04, .045, steel, 0, .24, z);
    for (const x of [-5.7, -2.8, 0, 2.8, 5.7]) {
      cylinder(model, .058, .04, bolts, x, .25, z, 6);
    }
  }
  const floor = new THREE.GridHelper(28, 28, 0x4d544d, 0x2a322c);
  floor.position.y = -.07;
  scene.add(floor);

  const groups = new Map();
  function group(name, pos) {
    const node = new THREE.Group();
    node.position.copy(pos);
    groups.set(name, node);
    model.add(node);
    return node;
  }

  const pump = group("pump", v(-4.93, .68, .57));
  box(pump, 1.45, .23, .93, seal, 0, -.31, 0);
  const motor = cylinder(pump, .44, .82, graphite, -.22, .08, -.05);
  motor.rotation.z = Math.PI / 2;
  for (let i = 0; i < 6; i++) {
    const rib = cylinder(pump, .463, .036, steel, -.54 + i * .12, .08, -.05);
    rib.rotation.z = Math.PI / 2;
  }
  const plate = cylinder(pump, .49, .31, steel, .22, .08, .25);
  plate.rotation.x = Math.PI / 2;
  ring(pump, .40, .039, edge, .22, .08, .425, false);
  for (let i = 0; i < 8; i++) {
    const theta = i * Math.PI / 4;
    const bolt = cylinder(pump, .049, .075, bolts,
      .22 + Math.cos(theta) * .43, .08 + Math.sin(theta) * .43, .435, 6);
    bolt.rotation.x = Math.PI / 2;
  }
  const rotor = new THREE.Group();
  rotor.position.set(.22, .08, .451);
  pump.add(rotor);
  mesh(rotor, new THREE.SphereGeometry(.12, 18, 12), brass, 0, 0, 0);
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    const blade = box(rotor, .21, .053, .032, brass, Math.cos(angle) * .20, Math.sin(angle) * .20, 0);
    blade.rotation.z = angle + .24;
  }

  const valve = group("valve", v(-2.83, .96, .56));
  mesh(valve, new THREE.SphereGeometry(.30, 24, 16), brass, 0, 0, 0);
  cylinder(valve, .077, .37, steel, 0, .27, 0);
  const handle = new THREE.Group();
  handle.position.set(0, .46, 0);
  valve.add(handle);
  box(handle, .61, .06, .11, brass, .17, 0, 0);

  const meter = group("meter", v(-1.82, 1.02, .56));
  const collar = cylinder(meter, .22, .39, graphite, 0, -.06, 0);
  collar.rotation.z = Math.PI / 2;
  box(meter, .38, .32, .27, graphite, 0, .27, 0);
  box(meter, .18, .077, .018, unavailable, 0, .27, .146);
  const lamp = meter.children.at(-1);

  function vessel(name, x, z) {
    const tank = group(name, v(x, .44, z));
    const radius = .86;
    const height = 2.15;
    cylinder(tank, .99, .18, graphite, 0, -.15, 0);
    cylinder(tank, radius, .12, steel, 0, -.02, 0);
    mesh(tank, new THREE.CylinderGeometry(radius, radius, height, 64, 1, true), glass, 0, height / 2, 0);
    // The rear half has a solid casing. The clear front exposes the waterline.
    mesh(tank, new THREE.CylinderGeometry(radius, radius, height, 50, 1, true, Math.PI / 2, Math.PI),
      graphite, 0, height / 2, 0);
    ring(tank, radius, .034, edge, 0, height, 0);
    ring(tank, radius, .031, edge, 0, 0, 0);
    for (const angle of [-.94, .94, 2.05, -2.05]) {
      box(tank, .038, height, .038, steel, Math.sin(angle) * radius, height / 2, Math.cos(angle) * radius);
    }
    for (let tick = 1; tick <= 5; tick++) {
      box(tank, tick % 2 ? .13 : .22, .021, .018, edge, -.28, tick * height / 6, radius * .955);
    }
    const water = cylinder(tank, .801, 1, waterMaterial, 0, .05, 0, 56);
    const lip = ring(tank, .801, .016, active, 0, .10, 0);
    return {water, lip, height};
  }
  const tank1 = vessel("tank1", -.12, -.36);
  const tank2 = vessel("tank2", 3.07, -.36);

  function tube(points, radius = .095) {
    const route = new THREE.CatmullRomCurve3(points, false, "catmullrom", .18);
    mesh(model, new THREE.TubeGeometry(route, 82, radius, 13), steel, 0, 0, 0);
    return route;
  }
  const inlet = tube([v(-4.85,.97,.55),v(-4.22,.97,.56),v(-2.83,.97,.56),v(-1.82,.97,.56),
    v(-1.23,.97,.56),v(-1.10,1.1,.56),v(-1.10,2.17,.56),v(-.93,2.31,.54),v(-.23,2.31,.54)]);
  const transfer = tube([v(.15,.7,.49),v(.38,.7,1.12),v(.6,.7,1.25),v(2.25,.7,1.25),
    v(2.58,.7,1.10),v(2.90,.7,.48)]);
  const outlet = tube([v(3.96,.71,-.32),v(4.42,.71,-.32),v(4.64,.71,-.05),
    v(4.64,.71,.86),v(4.85,.71,1.04),v(5.74,.71,1.04)]);
  const outletMeter = cylinder(model, .18, .30, graphite, 5.41, .71, 1.04);
  outletMeter.rotation.z = Math.PI / 2;
  box(model, .29, .14, .26, brass, 5.41, .94, 1.04);

  const signalPaths = [inlet, transfer, outlet];
  const droplets = signalPaths.map(() => Array.from({length: 6}, () =>
    mesh(model, new THREE.SphereGeometry(.039, 10, 8), active, 0, 0, 0)));
  const anchors = {
    meter: v(-1.82, 1.63, .68),
    tank1: v(-.12, 2.80, -.34),
    tank2: v(3.07, 2.80, -.34)
  };
  const location = new THREE.Vector3();
  const renderedPoint = new THREE.Vector3();
  let state = null;
  let levelMax = [];
  let lastTime = 0;
  let framePending = 0;
  let angle = motion.matches ? .22 : .42;
  let targetAngle = .22;
  let tilt = .41;
  let startDrag = null;
  let flowTime = 0;
  let rotorAngle = 0;
  let renderedWidth = 0;
  let renderedHeight = 0;
  const displayed = {levels: [null, null], valve: null};

  function mark() {
    if (!framePending) framePending = requestAnimationFrame(draw);
  }
  function showWater(tank, reading, index) {
    const maxLevel = levelMax.find(node => node.id === "tank" + index)?.max_level_mm ?? 600;
    const available = Number.isFinite(reading);
    const actual = available ? THREE.MathUtils.clamp(reading / maxLevel, 0, 1) * tank.height : 0;
    tank.water.visible = available && actual > .001;
    tank.lip.visible = tank.water.visible;
    tank.water.scale.y = Math.max(.002, actual);
    tank.water.position.y = actual / 2;
    tank.lip.position.y = actual;
  }

  function draw(now) {
    framePending = 0;
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    const span = Math.max(5.65, 14.55 / aspect);
    const elapsed = Math.min((now - lastTime) / 1000, .05);
    lastTime = now;
    const rotate = Math.abs(angle - targetAngle) > .002;
    angle = motion.matches ? targetAngle : angle + (targetAngle - angle) * .16;
    camera.left = -span * aspect / 2; camera.right = span * aspect / 2;
    camera.top = span / 2; camera.bottom = -span / 2;
    camera.near = .2; camera.far = 100;
    camera.position.set(Math.sin(angle) * 16, 1.0 + Math.sin(tilt) * 16, Math.cos(angle) * 16);
    camera.lookAt(.08, 1.03, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const isReplaying = playControl.dataset.playing === "true";
    if (!motion.matches && isReplaying) {
      flowTime += elapsed;
      if (state?.pump_running) rotorAngle -= elapsed * 7;
    }
    rotor.rotation.z = rotorAngle;
    if (state) {
      const blend = motion.matches || !isReplaying ? 1 : Math.min(1, elapsed * 11);
      for (const [i, tank] of [tank1, tank2].entries()) {
        const reading = i === 0 ? state.level : state.level2;
        const old = displayed.levels[i];
        displayed.levels[i] = Number.isFinite(reading) && Number.isFinite(old)
          ? old + (reading - old) * blend : reading;
        showWater(tank, displayed.levels[i], i + 1);
      }
      const valveReading = Number.isFinite(state.valve) ? state.valve : 0;
      displayed.valve = displayed.valve === null ? valveReading
        : displayed.valve + (valveReading - displayed.valve) * blend;
      handle.rotation.y = displayed.valve * Math.PI / 100;
    }
    for (const [index, particles] of droplets.entries()) {
      const flowing = [state?.pump_running, state?.intertank_flow > 0, state?.outlet_flow > 0][index];
      for (const [i, particle] of particles.entries()) {
        particle.visible = flowing && isReplaying && !motion.matches;
        if (!particle.visible) continue;
        signalPaths[index].getPointAt((flowTime * (.48 - .09 * index) + i / particles.length) % 1, location);
        particle.position.set(location.x, location.y + .11, location.z);
      }
    }
    if (width !== renderedWidth || height !== renderedHeight) {
      view.setSize(width, height, false);
      renderedWidth = width;
      renderedHeight = height;
    }
    view.render(scene, camera);
    for (const tag of overlays.children) {
      renderedPoint.copy(anchors[tag.dataset.annotation]).project(camera);
      tag.style.transform = `translate(${(renderedPoint.x * .5 + .5) * width}px,${(.5 - renderedPoint.y * .5) * height}px) translate(-50%,-85%)`;
    }
    if (!motion.matches && (isReplaying || rotate)) mark();
  }

  function restoreFallback() {
    viewport.hidden = true;
    fallback.hidden = false;
    buttons.hidden = true;
    overlays.hidden = true;
    canvasArea.dataset.renderer = "schematic";
  }
  viewport.addEventListener("webglcontextlost", restoreFallback);
  viewport.addEventListener("pointerdown", event => {
    startDrag = {x: event.clientX, y: event.clientY, angle: targetAngle, tilt};
    viewport.setPointerCapture(event.pointerId);
  });
  viewport.addEventListener("pointermove", event => {
    if (!startDrag) return;
    targetAngle = THREE.MathUtils.clamp(startDrag.angle + (event.clientX - startDrag.x) * .005, -.8, .83);
    tilt = THREE.MathUtils.clamp(startDrag.tilt + (event.clientY - startDrag.y) * .002, .24, .81);
    mark();
  });
  viewport.addEventListener("lostpointercapture", () => { startDrag = null; });
  for (const button of buttons.children) {
    button.addEventListener("click", () => {
      if (button.dataset.camera === "0") {targetAngle = .22; tilt = .41;}
      else targetAngle = THREE.MathUtils.clamp(targetAngle + Number(button.dataset.camera) * .24, -.8, .83);
      mark();
    });
  }
  function accept(detail) {
    state = detail.frame;
    levelMax = detail.topology?.nodes ?? [];
    lamp.material = state.recovery === "admitted" ? active : state.recovery === "probation" ? inactive : unavailable;
    overlays.dataset.meter = state.recovery ?? "offline";
    mark();
  }
  document.addEventListener("rig-frame", ({detail}) => accept(detail));
  if (window.latestRigFrame) accept(window.latestRigFrame);
  new MutationObserver(mark).observe(playControl, {attributeFilter: ["data-playing"]});
  new ResizeObserver(mark).observe(viewport);
  motion.addEventListener("change", mark);
  fallback.hidden = true;
  viewport.hidden = false;
  buttons.hidden = false;
  overlays.hidden = false;
  canvasArea.dataset.renderer = "3d";
  mark();
}
