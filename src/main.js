import * as THREE from 'three';
import { createFigure } from './figure.js';
import { startTracking } from './hands.js';
import { clamp, smoothstep } from './filters.js';
import { createAudioReactive } from './audio.js';

const CFG = {
  hover: 2.3, // figure hovers this many palm lengths above the palm centre
  radius: 0.8, // figure radius in palm lengths at scale 1
  followK: 180, // position spring: stiff enough to feel responsive...
  followC: 16, // ...underdamped enough to trail and overshoot a little
  gravity: 1400, // px/s^2, pulls the figure down once the lead hand is gone
  scaleMin: 0.35,
  scaleMax: 3.2,
  idleSpin: 0.9, // rad/s
  spinFriction: 0.7,
  spinGain: 0.84,
  maxBlur: 3,
};

const video = document.getElementById('cam');
const sceneCanvas = document.getElementById('scene');
const skeleton = document.getElementById('skeleton');
const statusEl = document.getElementById('status');
const hud = document.getElementById('hud');
const audioButton = document.getElementById('audio-toggle');
const audioButtonLabel = document.getElementById('audio-button-label');
const audioStatus = document.getElementById('audio-status');
const audioBars = [...document.querySelectorAll('#audio-meter i')];
const componentSelect = document.getElementById('component-mode');
const qualitySelect = document.getElementById('quality-mode');
const shapeSelect = document.getElementById('shape-mode');
const themeSelect = document.getElementById('theme-select');
const visualFilterSelect = document.getElementById('visual-filter');
const motionInput = document.getElementById('motion-amount');
const motionValue = document.getElementById('motion-value');
const trailInput = document.getElementById('trail-strength');
const trailValue = document.getElementById('trail-strength-value');
const figureSizeInput = document.getElementById('figure-size');
const figureSizeValue = document.getElementById('figure-size-value');
const interfaceSizeInput = document.getElementById('interface-size');
const interfaceSizeValue = document.getElementById('interface-size-value');
const skeletonToggle = document.getElementById('skeleton-toggle');
const trackInput = document.getElementById('track-file');
const trackPlayer = document.getElementById('track-player');
const cameraToggle = document.getElementById('camera-toggle');
const cameraStatus = document.getElementById('camera-status');
const fullscreenToggle = document.getElementById('fullscreen-toggle');
const studioPanel = document.getElementById('studio-panel');
const hidePanelButton = document.getElementById('panel-hide');
const showPanelButton = document.getElementById('show-controls');
const resetControlsButton = document.getElementById('reset-controls');
const presetButtons = [...document.querySelectorAll('[data-preset]')];
const sk = skeleton.getContext('2d');

const view = { W: innerWidth, H: innerHeight };
const renderer = new THREE.WebGLRenderer({ canvas: sceneCanvas, alpha: true, antialias: false });
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 1, 10000);
const figure = createFigure(scene);
let renderScaleCap = Number(qualitySelect.value);

function resize() {
  view.W = innerWidth;
  view.H = innerHeight;
  const dpr = Math.min(devicePixelRatio, renderScaleCap);
  renderer.setPixelRatio(dpr);
  renderer.setSize(view.W, view.H, false);
  skeleton.width = view.W * dpr;
  skeleton.height = view.H * dpr;
  sk.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Camera distance is chosen so that 1 world unit == 1 CSS pixel on the z = 0 plane.
  camera.aspect = view.W / view.H;
  camera.position.set(view.W / 2, -view.H / 2, view.H / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  camera.updateProjectionMatrix();
  figure.resize(view.W, view.H);
}
addEventListener('resize', resize);
resize();

// --- simulation state -------------------------------------------------------
const pos = { x: view.W / 2, y: view.H / 2 };
const vel = { x: 0, y: 0 };
let radius = 90;
let scale = 1;
let scaleV = 0;
let scaleTarget = 1;
let pop = 1; // extra scale spring used for appear / morph "pop"
let popV = 0;
let visibility = 0;
let pulse = 0; // decaying kick after the shape changes
let blur = 0;
let sides = -1;
let spinY = 0;
const omega = new THREE.Vector3();
const qUser = new THREE.Quaternion();
const qTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5);
const qSpin = new THREE.Quaternion();
const qBank = new THREE.Quaternion();
const dq = new THREE.Quaternion();
const axis = new THREE.Vector3();
const euler = new THREE.Euler();
const Y = new THREE.Vector3(0, 1, 0);
const poses = [];
const audio = { rms: 0, bass: 0, mid: 0, treble: 0 };
let audioKick = 0;
let previousBass = 0;
let audioActive = false;
let trailStrength = Number(trailInput.value) / 100;
let shapeMode = shapeSelect.value;
let motionAmount = Number(motionInput.value) / 100;
let manualFigureSize = Number(figureSizeInput.value) / 100;
let cameraFacing = 'user';
let sceneFilter = '';

const VISUAL_FILTERS = {
  clean: {
    camera: 'brightness(0.48) saturate(0.8)',
    scene: '',
  },
  prism: {
    camera: 'brightness(0.5) saturate(1.12) hue-rotate(12deg)',
    scene: 'saturate(1.4) hue-rotate(18deg) contrast(1.08)',
  },
  frost: {
    camera: 'brightness(0.52) saturate(0.85) hue-rotate(12deg)',
    scene: 'saturate(0.76) brightness(1.16) hue-rotate(15deg)',
  },
  noir: {
    camera: 'brightness(0.5) grayscale(1) contrast(1.2)',
    scene: 'grayscale(1) contrast(1.3)',
  },
  dreamwave: {
    camera: 'brightness(0.51) saturate(1.25) hue-rotate(-14deg)',
    scene: 'saturate(1.55) hue-rotate(24deg) contrast(1.05)',
  },
};

function applyVisualFilter() {
  const filter = VISUAL_FILTERS[visualFilterSelect.value];
  if (!filter) throw new Error(`Unknown scene filter: ${visualFilterSelect.value}`);
  video.style.filter = filter.camera;
  skeleton.style.filter = filter.scene;
  sceneFilter = filter.scene;
}

applyVisualFilter();

figure.setTheme(themeSelect.value);
figure.setComponent(componentSelect.value);

componentSelect.addEventListener('change', () => {
  figure.setComponent(componentSelect.value);
});

qualitySelect.addEventListener('change', () => {
  renderScaleCap = Number(qualitySelect.value);
  resize();
});

shapeSelect.addEventListener('change', () => {
  shapeMode = shapeSelect.value;
});

themeSelect.addEventListener('change', () => {
  figure.setTheme(themeSelect.value);
});

visualFilterSelect.addEventListener('change', applyVisualFilter);

motionInput.addEventListener('input', () => {
  motionAmount = Number(motionInput.value) / 100;
  motionValue.textContent = `${motionInput.value}%`;
});

trailInput.addEventListener('input', () => {
  trailStrength = Number(trailInput.value) / 100;
  trailValue.textContent = `${trailInput.value}%`;
});

figureSizeInput.addEventListener('input', () => {
  manualFigureSize = Number(figureSizeInput.value) / 100;
  figureSizeValue.textContent = `${figureSizeInput.value}%`;
});

interfaceSizeInput.addEventListener('input', () => {
  const size = Number(interfaceSizeInput.value);
  interfaceSizeValue.textContent = `${size}%`;
  studioPanel.style.fontSize = `${12 * size / 100}px`;
});

const settingsPresets = {
  flow: { component: 'prism', quality: '1', shape: 'auto', theme: 'aurora', filter: 'clean', motion: '62', trail: '68', figureSize: '100' },
  pulse: { component: 'star-orbit', quality: '1', shape: 'auto', theme: 'neon', filter: 'dreamwave', motion: '100', trail: '100', figureSize: '125' },
  orbit: { component: 'orbit', quality: '0.65', shape: '5', theme: 'glacier', filter: 'frost', motion: '48', trail: '55', figureSize: '110' },
};

function setControlValue(control, value, eventName = 'input') {
  control.value = value;
  control.dispatchEvent(new Event(eventName, { bubbles: true }));
}

function applySettings(settings, activePreset = null) {
  setControlValue(componentSelect, settings.component, 'change');
  setControlValue(qualitySelect, settings.quality, 'change');
  setControlValue(shapeSelect, settings.shape, 'change');
  setControlValue(themeSelect, settings.theme, 'change');
  setControlValue(visualFilterSelect, settings.filter, 'change');
  setControlValue(motionInput, settings.motion);
  setControlValue(trailInput, settings.trail);
  setControlValue(figureSizeInput, settings.figureSize);
  presetButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.preset === activePreset));
  });
}

presetButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const preset = settingsPresets[button.dataset.preset];
    if (!preset) throw new Error(`Unknown studio preset: ${button.dataset.preset}`);
    applySettings(preset, button.dataset.preset);
  });
});

document.querySelectorAll('#studio-panel select, #studio-panel input').forEach((control) => {
  for (const eventName of ['input', 'change']) {
    control.addEventListener(eventName, () => {
      presetButtons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
    });
  }
});

resetControlsButton.addEventListener('click', () => {
  applySettings({
    component: 'prism',
    quality: '1',
    shape: 'auto',
    theme: 'aurora',
    filter: 'clean',
    motion: '75',
    trail: '70',
    figureSize: '50',
  });
  setControlValue(interfaceSizeInput, '100');
  skeletonToggle.checked = true;
  skeletonToggle.dispatchEvent(new Event('change', { bubbles: true }));
});

skeletonToggle.addEventListener('change', () => {
  skeleton.style.visibility = skeletonToggle.checked ? 'visible' : 'hidden';
});

hidePanelButton.addEventListener('click', () => {
  studioPanel.hidden = true;
  showPanelButton.hidden = false;
  showPanelButton.focus();
});

showPanelButton.addEventListener('click', () => {
  studioPanel.hidden = false;
  showPanelButton.hidden = true;
  hidePanelButton.focus();
});

const fullscreenAvailable =
  typeof document.documentElement.requestFullscreen === 'function' ||
  typeof document.documentElement.webkitRequestFullscreen === 'function';
fullscreenToggle.hidden = !fullscreenAvailable;

fullscreenToggle.addEventListener('click', async () => {
  const isFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const target = isFullscreen ? document : document.documentElement;
  const method = isFullscreen
    ? document.exitFullscreen || document.webkitExitFullscreen
    : target.requestFullscreen || target.webkitRequestFullscreen;
  if (!method) return;

  try {
    await method.call(target);
  } catch (error) {
    cameraStatus.textContent = `Unable to change fullscreen: ${error.message}`;
  }
});

const updateFullscreenLabel = () => {
  fullscreenToggle.textContent = document.fullscreenElement || document.webkitFullscreenElement
    ? 'Exit fullscreen'
    : 'Enter fullscreen';
};
document.addEventListener('fullscreenchange', updateFullscreenLabel);
document.addEventListener('webkitfullscreenchange', updateFullscreenLabel);

cameraToggle.addEventListener('click', async () => {
  const previousFacing = cameraFacing;
  cameraFacing = cameraFacing === 'user' ? 'environment' : 'user';
  cameraToggle.disabled = true;
  cameraStatus.textContent = 'Switching camera…';
  try {
    await openCamera(previousFacing);
  } catch (error) {
    cameraFacing = previousFacing;
    cameraStatus.textContent = `Unable to switch camera: ${error.message}`;
    cameraToggle.disabled = false;
  }
});

const audioReactive = createAudioReactive(
  (frame) => {
    audio.rms = clamp(frame.rms || 0, 0, 1);
    audio.bass = clamp(frame.bass || 0, 0, 1);
    audio.mid = clamp(frame.mid || 0, 0, 1);
    audio.treble = clamp(frame.treble || 0, 0, 1);
    if (audio.bass > 0.22 && audio.bass - previousBass > 0.08) audioKick = Math.min(1, audioKick + 0.35);
    previousBass = audio.bass;
    const bands = [audio.bass, audio.mid, audio.treble];
    audioBars.forEach((bar, i) => {
      const level = bands[i % bands.length] * 0.72 + audio.rms * 0.28;
      bar.style.height = `${4 + level * (12 + (i % 5) * 2)}px`;
    });
  },
  (message, active) => {
    audioStatus.textContent = message;
    audioActive = active;
    audioButton.setAttribute('aria-pressed', String(active));
    audioButton.setAttribute('aria-label', active ? 'Stop audio' : 'Listen to sound');
    audioButtonLabel.textContent = active ? 'Stop audio' : 'Listen to sound';
    audioButton.disabled = false;
  },
);

audioButton.addEventListener('click', async () => {
  audioButton.disabled = true;
  if (audioActive) {
    try {
      await audioReactive.stop();
    } catch (error) {
      audioStatus.textContent = `Unable to stop audio: ${error.message}`;
      audioButton.disabled = false;
    }
  } else {
    try {
      await audioReactive.start();
    } catch {
      // The audio status callback already displays the permission or device error.
    } finally {
      audioButton.disabled = false;
    }
  }
});

trackInput.addEventListener('change', async () => {
  const file = trackInput.files?.[0];
  if (!file) return;
  trackInput.value = '';

  trackPlayer.hidden = false;
  try {
    await audioReactive.playTrack(file, trackPlayer);
  } catch (error) {
    audioStatus.textContent = `Unable to play this track: ${error.message}`;
  }
});

function step(input, dt, t) {
  const { lead, tool } = input;
  audioKick *= Math.exp(-5 * dt);

  if (lead) {
    radius += (lead.size * CFG.radius - radius) * (1 - Math.exp(-10 * dt));
    // Target: above the hand, with a small orbit and bob so it never sits dead still.
    const tx = lead.x + Math.cos(t * 1.7) * lead.size * 0.12;
    const ty = lead.y - lead.size * CFG.hover + Math.sin(t * 2.3) * lead.size * 0.08;
    if (visibility < 0.05) {
      pos.x = tx;
      pos.y = ty;
      vel.x = vel.y = 0;
      pop = 0.3;
    }
    vel.x += (CFG.followK * (tx - pos.x) - CFG.followC * vel.x) * dt;
    vel.y += (CFG.followK * (ty - pos.y) - CFG.followC * vel.y) * dt;
    visibility += (1 - visibility) * (1 - Math.exp(-8 * dt));

    const nextSides = shapeMode === 'auto' ? lead.fingers : Number(shapeMode);
    if (nextSides !== sides) {
      const first = sides < 0;
      sides = nextSides;
      figure.setSides(sides);
      if (!first) {
        pulse = 1;
        popV += 5;
        omega.y += 5;
      }
    }
  } else {
    vel.y += CFG.gravity * dt;
    visibility *= Math.exp(-4 * dt);
  }
  pos.x += vel.x * dt;
  pos.y += vel.y * dt;

  if (tool?.fresh) {
    scaleTarget = CFG.scaleMin + (CFG.scaleMax - CFG.scaleMin) * tool.open;
    // Trackball: fast finger flicks drag the surface, slow return strokes barely touch it.
    // Ignored while the hand is opening/closing so scaling does not spin the figure.
    const steady = 1 - smoothstep(1, 2.5, Math.abs(tool.openRate));
    const r = Math.max(40, radius * scale);
    const wSwipe = smoothstep(150, 900, Math.hypot(tool.vx, tool.vy)) * steady;
    const kSwipe = 1 - Math.exp(-14 * wSwipe * dt);
    omega.x += ((tool.vy / r) * CFG.spinGain - omega.x) * kSwipe;
    omega.y += ((tool.vx / r) * CFG.spinGain - omega.y) * kSwipe;
    const kTwist = 1 - Math.exp(-14 * smoothstep(1, 5, Math.abs(tool.twist)) * steady * dt);
    omega.z += (-tool.twist * CFG.spinGain - omega.z) * kTwist;
  }
  scaleV += (320 * (scaleTarget - scale) - 20 * scaleV) * dt;
  scale += scaleV * dt;
  popV += (260 * (1 - pop) - 14 * popV) * dt;
  pop += popV * dt;

  omega.clampLength(0, 21).multiplyScalar(Math.exp(-CFG.spinFriction * dt));
  const angle = omega.length() * dt;
  if (angle > 1e-6) qUser.premultiply(dq.setFromAxisAngle(axis.copy(omega).normalize(), angle)).normalize();
  spinY += (CFG.idleSpin + audio.bass * 1.8 * motionAmount) * dt;
  popV += audioKick * 3 * motionAmount * dt;
  qSpin.setFromAxisAngle(Y, spinY);
  // Lean into the motion, like something light being dragged through the air.
  qBank.setFromEuler(euler.set(clamp(vel.y * 0.00045, -0.5, 0.5), 0, clamp(vel.x * 0.00045, -0.5, 0.5)));

  figure.update(dt);
  pulse *= Math.exp(-5 * dt);
}

// Once per rendered frame: record the pose for the ghost trail and set the blur.
function present(dt) {
  const speed = Math.hypot(vel.x, vel.y);
  const spin = omega.length();
  const pose = poses.length > figure.ghosts ? poses.pop() : { q: new THREE.Quaternion() };
  pose.x = pos.x;
  pose.y = -pos.y;
  pose.r = Math.max(
    1,
    radius * scale * pop * manualFigureSize * (1 + (audio.bass * 0.14 + audioKick * 0.12) * motionAmount),
  );
  pose.q.copy(qBank).multiply(qUser).multiply(qTilt).multiply(qSpin);
  poses.unshift(pose);
  figure.place(
    poses,
    visibility,
    clamp((speed / 700 + spin / 8 + pulse + audio.rms * 0.5 + audioKick) * motionAmount * trailStrength, 0, 1),
  );

  const blurTarget = clamp(
    speed / 450 + spin * 0.35 + Math.abs(scaleV) * 0.5 + pulse * 4 + audio.bass * 0.4 * motionAmount,
    0,
    CFG.maxBlur,
  );
  blur += (blurTarget - blur) * (1 - Math.exp(-18 * dt));
  const glowSize = 12 + (audio.rms * 24 + audioKick * 20) * motionAmount;
  const glow = `drop-shadow(0 0 ${glowSize.toFixed(1)}px #${figure.color.getHexString()})`;
  const motionFilter = blur > 0.25 ? `blur(${blur.toFixed(2)}px) ${glow}` : glow;
  sceneCanvas.style.filter = `${motionFilter} ${sceneFilter}`.trim();
}

// --- hand skeleton overlay --------------------------------------------------
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11],
  [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

function drawHands(hands) {
  sk.clearRect(0, 0, view.W, view.H);
  hands.forEach((pts, i) => {
    sk.strokeStyle = sk.fillStyle = i === 0 ? 'rgba(125,249,255,0.45)' : 'rgba(255,107,214,0.45)';
    sk.lineWidth = 1;
    sk.beginPath();
    for (const [a, b] of BONES) {
      sk.moveTo(pts[a].x, pts[a].y);
      sk.lineTo(pts[b].x, pts[b].y);
    }
    sk.stroke();
    for (const p of pts) {
      sk.beginPath();
      sk.arc(p.x, p.y, 2, 0, Math.PI * 2);
      sk.fill();
    }
  });
}

// --- input ------------------------------------------------------------------
// `?demo` drives the figure with a synthetic hand, to check rendering without a camera.
function demoInput(t) {
  const fast = Math.sin(t * 0.5) > 0.3 ? 2 : 0.6;
  return {
    lead: {
      x: view.W / 2 + Math.sin(t * 1.1 * fast) * view.W * 0.25,
      y: view.H * 0.7 + Math.cos(t * 0.8) * view.H * 0.08,
      size: 110,
      fingers: Math.floor(t / 2) % 6,
    },
    tool: t % 12 > 6 && {
      open: 0.5 + 0.5 * Math.sin(t * 1.5),
      openRate: 0.75 * Math.cos(t * 1.5),
      vx: 700 * Math.sin(t * 2),
      vy: 0,
      twist: 0,
      fresh: true,
    },
    hands: [],
  };
}

async function openCamera(previousFacingHint = cameraFacing) {
  const previousStream = video.srcObject;
  const previousSettings = previousStream?.getVideoTracks?.()[0]?.getSettings?.();
  const previousFacing = previousSettings?.facingMode || previousFacingHint;
  if (previousStream?.getTracks) {
    previousStream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: cameraFacing }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
    });
    video.srcObject = stream;
    await video.play();
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    if (previousStream?.getTracks) {
      try {
        const restoredStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: previousFacing }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
        });
        video.srcObject = restoredStream;
        await video.play();
      } catch (restoreError) {
        video.srcObject = null;
        throw new Error(`${error.message}; camera restore failed: ${restoreError.message}`);
      }
    }
    throw error;
  }

  const actualFacing = stream.getVideoTracks()[0]?.getSettings?.().facingMode;
  const cameraName = actualFacing === 'user' ? 'Front' : actualFacing === 'environment' ? 'Rear' : 'Selected';
  cameraStatus.textContent = `${cameraName} camera ready`;
  cameraToggle.textContent = cameraFacing === 'user' ? 'Switch to rear camera' : 'Switch to front camera';
  cameraToggle.disabled = false;
}

async function main() {
  let read;
  if (new URLSearchParams(location.search).has('demo')) {
    cameraToggle.closest('.control-card').hidden = true;
    read = (now) => demoInput(now / 1000);
  } else {
    const [, tracker] = await Promise.all([openCamera(), startTracking(video, view)]);
    read = tracker.read;
  }

  let last = performance.now();
  let fps = 60;
  let frame = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const rawDt = (now - last) / 1000;
    last = now;
    const input = read(now);
    // Substeps keep the springs stable when a frame is dropped.
    const dt = Math.min(rawDt, 0.05);
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < n; i++) step(input, dt / n, now / 1000 - dt + ((i + 1) * dt) / n);
    present(dt);
    renderer.render(scene, camera);
    drawHands(input.hands);
    fps += (1 / Math.max(rawDt, 1e-3) - fps) * 0.05;
    if (frame++ % 10 === 0) {
      statusEl.style.opacity = input.lead ? 0 : 1;
      statusEl.textContent = 'Show your hand in frame';
      hud.textContent = input.lead
        ? `Lead hand: ${input.lead.fingers} fingers · Figure: ${Math.round(manualFigureSize * 100)}% · Second hand: ${input.tool ? `scale ×${scale.toFixed(2)}` : 'none'} · ${fps.toFixed(0)} fps`
        : `${fps.toFixed(0)} fps`;
    }
  }
  requestAnimationFrame(loop);
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}service-worker.js`)
    .catch((error) => console.error('Unable to register the offline app worker:', error));
}

const installButton = document.getElementById('install-button');
let installPrompt;
const isIos = (/iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  && !window.matchMedia('(display-mode: standalone)').matches;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
  installButton.textContent = 'Install app';
});

if (isIos) {
  installButton.hidden = false;
  installButton.textContent = 'Add to Home Screen';
}

installButton.addEventListener('click', async () => {
  if (!installPrompt) {
    audioStatus.textContent = 'In Safari, tap Share, then choose “Add to Home Screen”.';
    return;
  }

  await installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = undefined;
  installButton.hidden = true;
});

window.addEventListener('appinstalled', () => {
  installPrompt = undefined;
  installButton.hidden = true;
});

main().catch((err) => {
  console.error(err);
  statusEl.style.opacity = 1;
  statusEl.textContent =
    err.name === 'NotAllowedError'
      ? 'Camera access denied. Allow camera access for this page and refresh.'
      : `Unable to start: ${err.message}`;
});
