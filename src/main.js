import * as THREE from 'three';
import { buildTrack } from './track.js';
import { createRace, readInput } from './gameplay.js';
import { createUI } from './ui.js';
import { createKartRig, getModelDebugNames, loadAssets, installVehicleRenderHooks, unregisterVehicleRig } from './assets.js';
import { createAtmosphere } from './atmosphere.js';
import { createVfx } from './vfx.js';
import { createAudio } from './audio.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(pixelRatio); renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 2400);
const atmosphere = createAtmosphere(scene, renderer, camera);
atmosphere.resize(window.innerWidth, window.innerHeight, pixelRatio);

let world, gdd, race = null, ui, garage = null, vfx = null, phase = 'menu', selected = 0;
const audio = createAudio();
const keys = {}; window.__keys = keys;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(); let camInit = false;
const orbit = { yaw: 0.58, pitch: 0.18, dist: 5.9, drag: false, x: 0, cruise: false };
const garageAnchor = new THREE.Vector3(); let garageYaw = 0;
const overheadRoot = document.getElementById('overhead-ranks');
const overheadBadges = []; const projected = new THREE.Vector3();
const MOOD_ORDER = ['day', 'sunset', 'rain', 'night'];
const MOOD_LABEL = { day: '☀ 晴空万里', sunset: '🌅 黄金黄昏', rain: '🌧 绵绵落雨', night: '🌙 星夜霓虹' };

function setPhase(p) {
  phase = p; document.body.dataset.phase = p;
  document.getElementById('menu').classList.toggle('hidden', p !== 'menu');
  document.getElementById('hud').classList.toggle('hidden', !(p === 'countdown' || p === 'playing' || p === 'pause'));
  document.getElementById('pause').classList.toggle('hidden', p !== 'pause');
  if (p !== 'finished') document.getElementById('result').classList.add('hidden');
  audio.setPhase(p);
}

function setGarage(i) {
  if (garage) { scene.remove(garage.root); unregisterVehicleRig(garage); }
  const drivers = gdd.assets?.drivers || gdd.drivers, karts = gdd.assets?.karts || gdd.karts;
  garage = createKartRig(karts[i], drivers[i], i);
  const p = world.pointAt(26, 0), trackYaw = Math.atan2(p.tx, p.tz);
  garageYaw = trackYaw; garage.root.position.set(p.x, p.y, p.z); garage.root.rotation.y = trackYaw; garage.visualYaw = trackYaw; garage.visualPitch = 0; garage.visualRoll = 0; garage.root.name = 'garageHolder';
  garage.setLod('showcase'); scene.add(garage.root); garageAnchor.copy(garage.root.position);
  orbit.yaw = 0.58; orbit.pitch = 0.18; orbit.dist = 5.9; camInit = false;
}
function startRace(sel = selected, diff = ui.difficulty) {
  selected = sel; if (race) race.dispose(); if (garage) { garage.setLod('runtime'); garage.root.visible = false; scene.remove(garage.root); } camInit = false;
  race = createRace({ scene, world, gdd, difficulty: diff, onEvent: (t, d) => { audio.onEvent(t, d); vfx?.onEvent(t, d); ui.onEvent(t, d); } });
  race.karts?.forEach((k) => k.rig.setLod?.('runtime'));
  vfx?.attachRace(race);
  audio.resetRace();
  setPhase('countdown'); document.getElementById('countdown').textContent = '';
}
function toMenu() { if (race) { race.dispose(); race = null; } audio.resetRace(); vfx?.reset(); if (garage) { if (!garage.root.parent) scene.add(garage.root); garage.root.visible = true; garage.setLod('showcase'); } setPhase('menu'); camInit = false; }
function pause() { if (!race || !['countdown', 'playing'].includes(phase)) return; race.state.phase = 'pause'; ui.showPause(race); setPhase('pause'); }
function resume() { if (!race) return; race.state.phase = race.state.countdown > 0 ? 'countdown' : 'playing'; setPhase(race.state.phase); }

async function boot() {
  const bar = document.querySelector('.loading-line span');
  const [loadedGdd, blueprint, staging] = await Promise.all([fetch('./gdd.json').then((r) => r.json()), fetch('./level_blueprint.json').then((r) => r.json()), fetch('./scene_staging.json').then((r) => r.json())]);
  gdd = loadedGdd;
  await loadAssets((p) => { if (bar) bar.style.width = `${Math.round(p * 100)}%`; });
  world = await buildTrack(scene, blueprint, staging);
  installVehicleRenderHooks(scene);
  vfx = createVfx(scene, camera, world, atmosphere);
  atmosphere.setWorld(world); atmosphere.setMood('day');
  ui = createUI({
    gdd, world, getRace: () => race, onStart: startRace,
    onSelect: (i) => { selected = i; setGarage(i); },
    onDifficulty: (d) => { if (race) race.setDifficulty(d); }, onResume: resume,
    onRestart: () => startRace(selected, ui.difficulty), onMenu: toMenu,
    onNextDifficulty: () => { const order = ['rookie', 'normal', 'master'], next = order[Math.min(2, order.indexOf(ui.difficulty) + 1)]; ui.setDifficulty(next); startRace(selected, next); },
    onWeather: () => { const next = MOOD_ORDER[(MOOD_ORDER.indexOf(atmosphere.mood) + 1) % MOOD_ORDER.length]; atmosphere.setMood(next); ui.toast(MOOD_LABEL[next]); },
    onCruise: () => { orbit.cruise = !orbit.cruise; return orbit.cruise; },
    onCameraReset: () => { orbit.yaw = 0.58; orbit.pitch = 0.18; orbit.dist = 5.9; orbit.cruise = false; camInit = false; },
    onMute: () => audio.toggleMute(), onSound: (kind) => audio.ui(kind),
  });
  setGarage(0); setPhase('menu'); audio.setMuted(audio.muted); const muteBtn = document.querySelector('[data-action="mute"]'); if (muteBtn) { muteBtn.classList.toggle('active', audio.muted); muteBtn.title = audio.muted ? '取消静音' : '静音'; muteBtn.setAttribute('aria-label', muteBtn.title); } document.getElementById('loading').classList.add('hidden');
  window.__RACE_DEBUG__ = {
    scene, world, race: () => race,
    stats: () => {
      let meshes = 0; scene.traverse((o) => { if (o.isMesh) meshes++; });
      const p = race?.player;
      const wheelAudit = p ? p.rig.wheels.map((w) => { const q = w.getWorldPosition(new THREE.Vector3()); p.rig.root.worldToLocal(q); return { name: w.name, x: +q.x.toFixed(3), y: +q.y.toFixed(3), z: +q.z.toFixed(3) }; }) : [];
      const rigAudit = race ? race.karts.map((k) => {
        // 装配求解时已用归一化车身真实顶点得到权威包络；审计直接复用该包络，避免渲染钩子临时旋转污染世界矩阵。
        const d = k.rig.dim, lo = new THREE.Vector3(-d.bodyHalfW, d.bodyClear, -d.halfLen), hi = new THREE.Vector3(d.bodyHalfW, d.bodyClear + d.bodyHeight, d.halfLen);
        return { id: k.rig.id, bodyMin: lo.toArray().map((n) => +n.toFixed(3)), bodyMax: hi.toArray().map((n) => +n.toFixed(3)), meshes: k.rig.bodyGroup.traverse ? (() => { const out = []; k.rig.bodyGroup.traverse((o) => { if (o.isMesh && o.geometry) { o.geometry.computeBoundingBox(); out.push({ name: o.name, min: o.geometry.boundingBox.min.toArray().map((n) => +n.toFixed(2)), max: o.geometry.boundingBox.max.toArray().map((n) => +n.toFixed(2)), pos: o.position.toArray().map((n) => +n.toFixed(2)), parent: o.parent?.name }); } }); return out; })() : [], wheels: k.rig.wheels.map((w) => { const q = k.rig.root.worldToLocal(w.getWorldPosition(new THREE.Vector3())); return { name: w.name, x: +q.x.toFixed(3), y: +q.y.toFixed(3), z: +q.z.toFixed(3) }; }) };
      }) : [];
      return { mode: 'asset_swap', gameMode: 'M2_drift_combo', lookdev: atmosphere.lookdev === true, modelWheelNames: [1, 2, 3].map((i) => ({ id: `kart_body_${i}`, names: getModelDebugNames(`kart_body_${i}`) })), sceneMeshes: meshes, wheelCount: p ? p.rig.wheels.length : 4, wheelAudit, rigAudit, rivalCount: (gdd.assets?.drivers || gdd.drivers).length - 1, distanceMoved: p ? p.distance : 0, speed: p ? p.speed : 0, phase: document.body.dataset.phase, driftScore: p ? Math.round(p.driftScore + p.combo.score) : 0, comboMult: p ? p.combo.mult : 1, maxComboScore: p ? p.combo.max : 0, routeProof: race ? race.routeProof() : { inner: { passed: false, completedRuns: 0 }, outer: { passed: false, completedRuns: 0 } }, audit: { colliderCount: world.colliders.length, shortcutCount: world.shortcutCount, splitForkCount: world.splitForkCount, forkLength: world.fork ? Math.round(world.fork.L) : 0, playerRoute: p ? p.route : 'menu', hasVoidGap: world.hasVoidGap, rampCount: world.ramps.length, ringCount: world.rings.length, itemBoxCount: world.itemBoxes.length, buildingCount: world.audit?.buildingCount || 0, archDebug: world.audit?.archDebug || [], archColliders: world.colliders.filter((c) => String(c.name).startsWith('start_arch_model')).map((c) => ({ name: c.name, x: c.x, z: c.z, r: c.r, half: c.visibleHalfWidth })), treeCount: world.audit?.treeCount || 0, lampCount: world.audit?.lampCount || 0, vistaClearViolations: world.audit?.vistaClearViolations || 0, hasFlatOcean: false, usesStagingPlan: true, showcaseLod: garage?.showcase === true, garageFit: garage ? { frontZ: garage.dim.frontZ, rearZ: garage.dim.rearZ, halfLen: garage.dim.halfLen, wheelR: garage.dim.wheelRadius, bodyClear: garage.dim.bodyClear, frontTrack: garage.dim.frontHalfTrack, rearTrack: garage.dim.rearHalfTrack, archFit: garage.dim.archFit } : null } };
    }
  };
}
boot().catch((e) => { console.error(e); const tip = document.querySelector('#loading p'); if (tip) tip.textContent = `加载失败：${e.message}`; });

window.addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code === 'KeyM' && !e.repeat) { const on = audio.toggleMute(); const b = document.querySelector('[data-action="mute"]'); if (b) { b.classList.toggle('active', on); b.title = on ? '取消静音' : '静音'; b.setAttribute('aria-label', b.title); } ui?.toast(on ? '已静音' : '声音已开启'); } if (e.code === 'Escape') { if (phase === 'pause') resume(); else pause(); } if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); });
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('pointerdown', (e) => { orbit.drag = true; orbit.x = e.clientX; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => { if (!orbit.drag || phase !== 'menu') return; orbit.yaw -= (e.clientX - orbit.x) * 0.006; orbit.x = e.clientX; });
canvas.addEventListener('pointerup', () => { orbit.drag = false; });
canvas.addEventListener('wheel', (e) => { if (phase === 'menu') orbit.dist = Math.max(5, Math.min(14, orbit.dist + e.deltaY * 0.006)); }, { passive: true });
window.addEventListener('resize', () => { const pr = Math.min(window.devicePixelRatio || 1, 1.5); renderer.setPixelRatio(pr); renderer.setSize(window.innerWidth, window.innerHeight); camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); atmosphere.resize(window.innerWidth, window.innerHeight, pr); });

function updateOverheadRanks() {
  // 倒计时阶段也显示：此时车辆已落位，名次标可随发车实时更新；菜单、暂停与结算隐藏。
  const visible = !!race && (phase === 'countdown' || phase === 'playing');
  if (!visible) { overheadBadges.forEach((b) => { b.style.display = 'none'; }); return; }
  race.karts.forEach((k, i) => {
    let badge = overheadBadges[i];
    if (!badge) { badge = document.createElement('div'); badge.className = 'overhead-rank-badge'; badge.setAttribute('data-rank', '1'); overheadRoot.appendChild(badge); overheadBadges[i] = badge; }
    projected.set(k.pos.x, k.pos.y + 2.35, k.pos.z).project(camera);
    const inFront = projected.z > -1 && projected.z < 1;
    const inView = inFront && Math.abs(projected.x) < 1.05 && Math.abs(projected.y) < 1.05;
    badge.style.display = inView ? 'grid' : 'none';
    if (inView) {
      badge.textContent = String(k.rank); badge.dataset.rank = String(k.rank);
      badge.className = `overhead-rank-badge p${k.rank}`;
      badge.style.left = `${(projected.x * 0.5 + 0.5) * window.innerWidth}px`;
      badge.style.top = `${(-projected.y * 0.5 + 0.5) * window.innerHeight}px`;
    }
  });
  overheadBadges.slice(race.karts.length).forEach((b) => { b.style.display = 'none'; });
}

let last = performance.now(), elapsed = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
  world?.update(elapsed);
  const input = readInput();
  if (race && phase !== 'pause') { race.step(dt, input); if (race.state.phase === 'playing' && phase === 'countdown') { phase = 'playing'; document.body.dataset.phase = 'playing'; audio.setPhase('playing'); } if (race.state.phase === 'finished' && phase !== 'finished') { phase = 'finished'; document.body.dataset.phase = 'finished'; audio.setPhase('finished'); } }
  const ap = race?.player;
  audio.update(dt, { phase: race ? (phase === 'pause' ? 'pause' : race.state.phase) : 'menu', player: ap, finalLap: !!ap && ap.lap === race.LAPS - 1 });
  ui?.update(dt);
  let focus = garageAnchor;
  if (race && phase !== 'menu') {
    camera.clearViewOffset();
    const t = race.cameraTarget(); if (!camInit) { camPos.copy(t.pos); camLook.copy(t.look); camInit = true; }
    camPos.lerp(t.pos, Math.min(1, dt * 7)); camLook.lerp(t.look, Math.min(1, dt * 9)); camera.fov += (t.fov - camera.fov) * Math.min(1, dt * 4); focus = race.player.pos;
  } else {
    if (orbit.cruise && !orbit.drag) orbit.yaw += dt * 0.32;
    const a = garageYaw + orbit.yaw, p = new THREE.Vector3(garageAnchor.x + Math.sin(a) * orbit.dist, garageAnchor.y + 0.9 + orbit.pitch * orbit.dist, garageAnchor.z + Math.cos(a) * orbit.dist), l = garageAnchor.clone().add(new THREE.Vector3(0, 0.55, 0));
    camera.clearViewOffset();
    if (!camInit) { camPos.copy(p); camLook.copy(l); camInit = true; } camPos.lerp(p, Math.min(1, dt * 4)); camLook.lerp(l, Math.min(1, dt * 5)); camera.fov += (50 - camera.fov) * Math.min(1, dt * 3);
  }
  camera.position.copy(camPos); camera.lookAt(camLook); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  updateOverheadRanks();
  vfx?.update(dt, { mood: atmosphere.mood, input, active: phase === 'playing' });
  atmosphere.update(dt, focus); atmosphere.render();
}
requestAnimationFrame(frame);
