import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const canvasHost = document.getElementById("robot-canvas");
const loading = document.getElementById("loading");
const error = document.getElementById("error");
if (!canvasHost) {
  if (loading) loading.hidden = true;
  if (error) error.hidden = false;
  throw new Error("Robot preview canvas was not found.");
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 50);
camera.position.set(0, 2.38, 9.6);
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
} catch (rendererError) {
  if (loading) loading.hidden = true;
  if (error) error.hidden = false;
  console.warn("WebGL is not available for the robot preview.", rendererError);
  throw rendererError;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
renderer.domElement.setAttribute("aria-hidden", "true");
canvasHost.append(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enabled = true;
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.enablePan = false;
controls.minDistance = 6.2;
controls.maxDistance = 14;
controls.minPolarAngle = Math.PI * 0.22;
controls.maxPolarAngle = Math.PI * 0.77;
controls.target.set(0, 2.18, 0);
controls.update();

scene.add(new THREE.HemisphereLight(0xf4fbff, 0x6e8298, 2.05));
const keyLight = new THREE.DirectionalLight(0xfffbff, 3.1);
keyLight.position.set(-4.2, 6.8, 6.2);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x8bdcf2, 2.15);
fillLight.position.set(4.5, 3.8, 4.1);
scene.add(fillLight);
const rimLight = new THREE.DirectionalLight(0x94d9ef, 2.8);
rimLight.position.set(0.8, 4.8, -4.5);
scene.add(rimLight);
const material = (color, roughness = 0.42, metalness = 0.05, extras = {}) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...extras });
const shellMat = material(0xf4f8ff, 0.27, 0.17, { clearcoat: 0.5, clearcoatRoughness: 0.22 });
const shellShadeMat = material(0xd2dceb, 0.32, 0.24, { clearcoat: 0.35 });
const jointMat = material(0x14202e, 0.27, 0.67, { clearcoat: 0.45 });
const darkScreenMat = material(0x03111e, 0.17, 0.46, { clearcoat: 1, clearcoatRoughness: 0.09 });
const tealMat = material(0x07a7b2, 0.24, 0.22, { clearcoat: 0.6 });
const cyanGlowMat = new THREE.MeshStandardMaterial({ color: 0x63fbff, emissive: 0x00dfff, emissiveIntensity: 4.4, roughness: 0.2, metalness: 0.1, toneMapped: false });
const cyanSoftMat = new THREE.MeshStandardMaterial({ color: 0x70f7ff, emissive: 0x00c9ed, emissiveIntensity: 2.2, roughness: 0.26, toneMapped: false });
const silverMat = material(0xaebdca, 0.21, 0.78, { clearcoat: 0.65 });
const coatMat = material(0xf7f9ff, 0.36, 0.06, { clearcoat: 0.24 });
const coatShadowMat = material(0xd8e2ef, 0.42, 0.09);
const gloveMat = material(0x202c3d, 0.3, 0.52, { clearcoat: 0.28 });

const robot = new THREE.Group();
scene.add(robot);
const floatRig = new THREE.Group();
robot.add(floatRig);
const headRig = new THREE.Group();
headRig.position.set(0, 3.17, 0);
floatRig.add(headRig);

function rounded(parent, size, radius, mat, position, options = {}) {
  const geometry = new RoundedBoxGeometry(size[0], size[1], size[2], options.segments || 6, radius);
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.set(...position);
  if (options.rotation) mesh.rotation.set(...options.rotation);
  if (options.scale) mesh.scale.set(...options.scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function sphere(parent, mat, position, scale, segments = 28) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, segments, Math.max(12, Math.floor(segments * 0.7))), mat);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function cylinder(parent, mat, radiusTop, radiusBottom, length, position, axis = "y", segments = 32) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, length, segments), mat);
  mesh.position.set(...position);
  if (axis === "x") mesh.rotation.z = Math.PI / 2;
  if (axis === "z") mesh.rotation.x = Math.PI / 2;
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function tube(parent, points, radius, mat, tubularSegments = 48) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, tubularSegments, radius, 10, false), mat);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function capsule(parent, mat, position, radius, length, rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 7, 24), mat);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function shapePanel(parent, points, z, mat, bevel = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  points.slice(1).forEach(([x, y]) => shape.lineTo(x, y));
  shape.closePath();
  const geometry = bevel > 0
    ? new THREE.ExtrudeGeometry(shape, { depth: 0.025, steps: 1, bevelEnabled: true, bevelSegments: 2, bevelSize: bevel, bevelThickness: 0.018 })
    : new THREE.ShapeGeometry(shape);
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.z = z;
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

// Oversized rounded helmet shell and the curved, dark glass face.
const helmet = rounded(headRig, [2.22, 1.66, 1.34], 0.48, shellMat, [0, 0.08, 0], { segments: 9 });
helmet.material = shellMat;
rounded(headRig, [1.91, 1.01, 0.18], 0.39, shellShadeMat, [0, -0.035, 0.616], { segments: 8 });
rounded(headRig, [1.82, 0.92, 0.17], 0.36, darkScreenMat, [0, -0.02, 0.704], { segments: 8 });
// A narrow glancing highlight gives the visor a glassy dome reflection.
const eyeRigs = [];
for (const side of [-1, 1]) {
  const eye = new THREE.Group();
  const homeX = side * 0.46;
  const homeY = 0.015;
  eye.position.set(homeX, homeY, 0.805);
  headRig.add(eye);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.232, 0.022, 14, 64), cyanSoftMat);
  eye.add(halo);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.197, 0.022, 14, 64), cyanGlowMat);
  eye.add(ring);
  const pupilRig = new THREE.Group();
  eye.add(pupilRig);
  sphere(pupilRig, darkScreenMat, [0, 0, 0.014], [0.112, 0.112, 0.067], 32);
  sphere(pupilRig, cyanSoftMat, [-0.032, 0.047, 0.079], [0.034, 0.025, 0.016], 16);
  sphere(pupilRig, material(0xffffff, 0.12, 0.04, { emissive: 0xbfffff, emissiveIntensity: 0.65 }), [0.024, -0.034, 0.079], [0.016, 0.012, 0.008], 12);
  eyeRigs.push({ eye, pupilRig, halo, ring, homeX, homeY });
}

const smileGroup = new THREE.Group();
smileGroup.position.set(0, -0.335, 0.81);
headRig.add(smileGroup);
const smileMat = new THREE.MeshStandardMaterial({ color: 0xc4ffff, emissive: 0x3ecdda, emissiveIntensity: 1.5, roughness: 0.23, toneMapped: false });
tube(smileGroup, [[-0.17, 0.045, 0.01], [-0.115, -0.028, 0.015], [0, -0.065, 0.02], [0.115, -0.028, 0.015], [0.17, 0.045, 0.01]], 0.032, smileMat, 24);
const speakingMouth = rounded(smileGroup, [0.3, 0.19, 0.048], 0.075, jointMat, [0, -0.01, 0.035], { segments: 6 });
const innerMouth = sphere(smileGroup, cyanSoftMat, [0, -0.017, 0.064], [0.15, 0.038, 0.018], 20);
speakingMouth.visible = false;
innerMouth.visible = false;

// Thick two-piece ear cups, soft pads, cyan controls, and the arched head band.
for (const side of [-1, 1]) {
  cylinder(headRig, jointMat, 0.39, 0.39, 0.19, [side * 1.11, 0.025, 0], "x");
  cylinder(headRig, shellMat, 0.335, 0.335, 0.22, [side * 1.22, 0.025, 0], "x");
  cylinder(headRig, shellShadeMat, 0.275, 0.275, 0.035, [side * 1.355, 0.025, 0], "x");
  sphere(headRig, tealMat, [side * 1.386, 0.025, 0], [0.028, 0.085, 0.085], 20);
}

// Neck joint and turquoise scrub collar.
cylinder(floatRig, jointMat, 0.43, 0.48, 0.15, [0, 2.295, 0.01], "y", 40);
shapePanel(floatRig, [[-0.42, 2.25], [0.42, 2.25], [0, 1.78]], 0.382, tealMat);
shapePanel(floatRig, [[-0.53, 2.23], [-0.13, 2.11], [-0.28, 1.68], [-0.67, 2.02]], 0.414, coatMat, 0.02);
shapePanel(floatRig, [[0.53, 2.23], [0.13, 2.11], [0.28, 1.68], [0.67, 2.02]], 0.416, coatMat, 0.02);

// Tailored white coat with flared hem and readable front details.
const coatShape = new THREE.Shape();
coatShape.moveTo(-0.57, 0.75);
coatShape.lineTo(0.57, 0.75);
coatShape.lineTo(0.78, -0.76);
coatShape.lineTo(0.82, -1.14);
coatShape.quadraticCurveTo(0.82, -1.24, 0.70, -1.24);
coatShape.lineTo(-0.70, -1.24);
coatShape.quadraticCurveTo(-0.82, -1.24, -0.82, -1.14);
coatShape.lineTo(-0.78, -0.76);
coatShape.closePath();
const coat = new THREE.Mesh(new THREE.ExtrudeGeometry(coatShape, { depth: 0.62, steps: 1, bevelEnabled: true, bevelSegments: 4, bevelSize: 0.055, bevelThickness: 0.04 }), coatMat);
coat.position.set(0, 1.52, -0.31);
coat.castShadow = true;
floatRig.add(coat);
shapePanel(floatRig, [[-0.53, 2.23], [-0.13, 2.11], [-0.28, 1.68], [-0.67, 2.02]], 0.405, coatMat, 0.025);
shapePanel(floatRig, [[0.53, 2.23], [0.13, 2.11], [0.28, 1.68], [0.67, 2.02]], 0.407, coatMat, 0.025);

// Pocket seams, teal trims, coat buttons, and the Nabda chest badge.
for (const side of [-1, 1]) {
  rounded(floatRig, [0.48, 0.39, 0.07], 0.075, coatShadowMat, [side * 0.405, 1.18, 0.411], { segments: 5 });
  rounded(floatRig, [0.49, 0.075, 0.075], 0.025, tealMat, [side * 0.405, 1.392, 0.415], { segments: 4 });
}
for (const y of [1.49, 1.11]) {
  sphere(floatRig, silverMat, [-0.085, y, 0.43], [0.064, 0.064, 0.027], 18);
  sphere(floatRig, tealMat, [-0.085, y, 0.453], [0.025, 0.025, 0.012], 14);
}
// Raise the enamel badge above the lapel and place it over the pocket so the logo stays unobstructed.
rounded(floatRig, [0.52, 0.205, 0.065], 0.045, shellMat, [0.405, 1.55, 0.458], { segments: 6 });
const logoTexture = new THREE.TextureLoader().load("/images/nabda-transparent-logo-v12.png");
logoTexture.colorSpace = THREE.SRGBColorSpace;
logoTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
const logoBadge = new THREE.Mesh(
  new THREE.PlaneGeometry(0.46, 0.134),
  new THREE.MeshBasicMaterial({ map: logoTexture, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide, toneMapped: false })
);
logoBadge.position.set(0.405, 1.55, 0.497);
floatRig.add(logoBadge);

// A soft, transparent contact shadow keeps the figure grounded without a backdrop card.
const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.84, 64), new THREE.MeshBasicMaterial({ color: 0x42677b, transparent: true, opacity: 0.095, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2;
shadow.position.set(0, 0.014, 0.06);
shadow.scale.set(1.08, 0.6, 1);
floatRig.add(shadow);

const pointer = new THREE.Vector2();
const pointerTarget = new THREE.Vector2();
let pointerInside = false;
let robotState = "idle";
let nextBlink = 2.2;
let blinkStart = -10;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const stateButtons = [...document.querySelectorAll(".state-button[data-state]")];
stateButtons.forEach(button => button.addEventListener("click", () => {
  robotState = button.dataset.state || "idle";
  stateButtons.forEach(item => {
    const active = item === button;
    item.classList.toggle("is-active", active);
    item.setAttribute("aria-pressed", String(active));
  });
}));
const pointerSurface = canvasHost;
pointerSurface.addEventListener("pointermove", event => {
  const rect = pointerSurface.getBoundingClientRect();
  pointerTarget.x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
  pointerTarget.y = (0.5 - (event.clientY - rect.top) / rect.height) * 2;
  pointerInside = true;
});
pointerSurface.addEventListener("pointerleave", () => { pointerInside = false; });
document.getElementById("reset-view")?.addEventListener("click", () => {
  camera.position.set(0, 2.38, 9.6);
  controls.target.set(0, 2.18, 0);
  controls.update();
});

function resize() {
  const width = canvasHost.clientWidth;
  const height = canvasHost.clientHeight;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}
const observer = new ResizeObserver(resize);
observer.observe(canvasHost);
resize();
if (loading) loading.hidden = true;

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const delta = Math.min(clock.getDelta(), 0.04);
  const elapsed = clock.elapsedTime;
  pointer.lerp(pointerInside ? pointerTarget : new THREE.Vector2(0, 0), Math.min(1, delta * 4.2));
  floatRig.position.y = reducedMotion ? 0 : Math.sin(elapsed * 1.35) * 0.055;
  headRig.rotation.y += ((pointer.x * 0.12) - headRig.rotation.y) * Math.min(1, delta * 4.5);
  headRig.rotation.x += ((-pointer.y * 0.055) - headRig.rotation.x) * Math.min(1, delta * 4.2);

  if (elapsed > nextBlink) { blinkStart = elapsed; nextBlink = elapsed + 3.6 + Math.random() * 2.2; }
  const blinkPhase = elapsed - blinkStart;
  const blink = blinkPhase >= 0 && blinkPhase < 0.14 ? Math.sin(Math.PI * blinkPhase / 0.14) : 0;
  eyeRigs.forEach(({ eye, pupilRig, homeX, homeY }) => {
    eye.scale.y = 1 - blink * 0.92;
    const gazeFollow = Math.min(1, delta * 7);
    eye.position.x += (homeX + pointer.x * 0.025 - eye.position.x) * gazeFollow;
    eye.position.y += (homeY + pointer.y * 0.02 - eye.position.y) * gazeFollow;
    pupilRig.position.x += ((pointer.x * 0.056) - pupilRig.position.x) * gazeFollow;
    pupilRig.position.y += ((pointer.y * 0.047) - pupilRig.position.y) * gazeFollow;
  });
  const eyePulse = robotState === "listening"
    ? 1 + Math.sin(elapsed * 8) * 0.10
    : robotState === "thinking" ? 1 + Math.sin(elapsed * 4) * 0.045 : 1;
  eyeRigs.forEach(({ halo, ring }) => {
    halo.scale.setScalar(eyePulse);
    ring.scale.setScalar(robotState === "listening" ? 1.04 + Math.sin(elapsed * 8) * 0.035 : 1);
  });

  const speaking = robotState === "speaking";
  smileGroup.children.forEach(child => { child.visible = !speaking; });
  speakingMouth.visible = speaking;
  innerMouth.visible = speaking;
  if (speaking) {
    const mouthOpen = 0.72 + (0.5 + 0.5 * Math.sin(elapsed * 12)) * 0.78;
    speakingMouth.scale.y = mouthOpen;
    innerMouth.scale.y = 0.035 + mouthOpen * 0.026;
  }
  if (robotState === "thinking" && !reducedMotion) headRig.rotation.z = Math.sin(elapsed * 2.4) * 0.035;
  else headRig.rotation.z += (0 - headRig.rotation.z) * Math.min(1, delta * 2.5);
  controls.update();
  renderer.render(scene, camera);
});

window.addEventListener("pagehide", () => {
  observer.disconnect();
  controls.dispose();
  renderer.setAnimationLoop(null);
  scene.traverse(object => {
    if (object.geometry) object.geometry.dispose();
    if (object.material) for (const value of Array.isArray(object.material) ? object.material : [object.material]) value.dispose();
  });
  renderer.dispose();
}, { once: true });
