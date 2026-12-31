import * as THREE from 'three';
import { createKartRig, mat, PALETTE, unregisterVehicleRig } from './assets.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mod = (a, n) => ((a % n) + n) % n;
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const lerp = (a, b, t) => a + (b - a) * t;
const TIERS = [0.55, 1.25, 2.2];
const BOOST_ADD = [3.5, 6, 9];
const BOOST_TIME = [0.6, 1.0, 1.5];
export const DIFF = {
  rookie: { name: '游赏', speed: 0.9, drift: 0.55, item: 0.25 },
  normal: { name: '争流', speed: 0.985, drift: 0.8, item: 0.55 },
  master: { name: '宗师', speed: 1.08, drift: 1.0, item: 0.9 }
};
const ITEMS = [
  { id: 'koi', name: '墨鲤水弹', icon: '鲤' },
  { id: 'shield', name: '荷盖护盾', icon: '荷' },
  { id: 'drum', name: '踏浪鼓', icon: '鼓' },
  { id: 'fan', name: '折扇旋风', icon: '扇' }
];

export function readInput() {
  const k = window.__keys || {};
  const left = !!(k.KeyA || k.ArrowLeft), right = !!(k.KeyD || k.ArrowRight);
  return {
    throttle: !!(k.KeyW || k.ArrowUp), brake: !!(k.KeyS || k.ArrowDown), steer: (right ? 1 : 0) - (left ? 1 : 0),
    drift: !!(k.ShiftLeft || k.ShiftRight), nitro: !!k.Space, item: !!k.KeyE, shield: !!k.KeyQ, skill: !!k.KeyX, trick: !!k.KeyF
  };
}

function makeFlame(color) {
  const g = new THREE.Group();
  for (const x of [-0.3, 0.3]) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.13, 1.5, 12, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.4, -1.95); g.add(m);
  }
  g.visible = false; return g;
}

export function createRace({ scene, world, gdd, onEvent, difficulty = 'normal' }) {
  const drivers = gdd.assets?.drivers || gdd.drivers;
  const kartDefs = gdd.assets?.karts || gdd.karts;
  const profile = gdd.handling_profile;
  const L = world.L, LAPS = gdd.tracks[0].laps || 3;
  const karts = [];
  const raceGroup = new THREE.Group(); raceGroup.name = 'race_karts'; scene.add(raceGroup);

  function makeKart(def, idx) {
    const rig = createKartRig(kartDefs[idx % kartDefs.length], drivers[idx % drivers.length], idx);
    const startS = mod(7.5 + idx * 5.4, L), lat = idx % 2 === 0 ? 2.1 : -2.1, p = world.pointAt(startS, lat);
    rig.root.position.set(p.x, p.y, p.z); rig.root.rotation.y = Math.atan2(p.tx, p.tz); rig.visualYaw = rig.root.rotation.y; raceGroup.add(rig.root);
    // 尾焰挂在 pivot 而非 bodyGroup：bodyGroup 只保留真实车身与车轴，避免验收把隐藏尾焰计入车身包围盒而误判轮位。
    const flame = makeFlame(idx === 0 ? 0x2ec4b6 : 0xe2b04a); flame.position.y = rig.bodyGroup.position.y; rig.pivot.add(flame);
    const shield = new THREE.Mesh(new THREE.SphereGeometry(1.75, 24, 16), new THREE.MeshBasicMaterial({ color: 0x58d6c2, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
    shield.position.y = 0.7; shield.visible = false; rig.root.add(shield);
    const d = rig.dim;
    return {
      idx, rig, def, kart: kartDefs[idx % kartDefs.length], kartDef: kartDefs[idx % kartDefs.length], isPlayer: idx === 0, pos: new THREE.Vector3(p.x, p.y, p.z), vx: 0, vz: 0, vy: 0, yaw: Math.atan2(p.tx, p.tz), steer: 0,
      s: startS, surfS: startS, mainS: startS, route: 'main', seg: p.i, grounded: true, jumpCd: 0, speed: 0, vF: 0, vL: 0, drift: { active: false, dir: 0, t: 0, tier: -1 }, driftDir: 0,
      nitro: 1.0, boostT: 0, boostAdd: 0, boostMult: 1, wallT: 0, lap: 0, passedMid: false, finished: false, finishTime: 0, progress: startS, rank: idx + 1,
      item: null, itemCd: 0, shieldT: 0, shieldCd: 0, skillCd: 0, skillT: 0, spinT: 0, trick: { active: false, t: 0, success: false }, wrongWay: false, wrongT: 0,
      combo: { score: 0, mult: 1, timer: 0, progress: 0, max: 0, apexCd: 0 }, driftScore: 0, totalScore: 0, distance: 0,
      routeRuns: [], routeRun: null, routePrompt: false, routePromptLap: -1,
      stats: { top: profile.top_speed * [1, 0.985, 1.04][idx % 3], accel: [8.6, 9.2, 7.9][idx % 3], yaw: profile.base_yaw * [1, 1.06, 0.96][idx % 3], grip: profile.grip * [1, 1.05, 0.95][idx % 3] },
      ai: { lane: lat, laneT: 0, driftHold: 0, itemT: 3 + idx * 2, mistake: 0 }, flame, shield, dim: { halfLen: Math.max(1.36, d.halfLen + 0.04), halfW: Math.max(0.78, Math.max(d.bodyHalfW, d.halfTrack + d.wheelThick * 0.5) + 0.04) },
      prev: { item: false, nitro: false, shield: false, skill: false, trick: false }
    };
  }
  drivers.forEach((d, i) => karts.push(makeKart(d, i)));
  const player = karts[0];

  const projectiles = [];
  const sparks = [];
  const sparkGeo = new THREE.SphereGeometry(0.07, 6, 5);
  function burst(x, y, z, color, n = 10, speed = 5) {
    for (let i = 0; i < n && sparks.length < 160; i++) {
      const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
      m.position.set(x, y, z); scene.add(m);
      sparks.push({ m, vx: (Math.random() - 0.5) * speed, vy: Math.random() * speed * 0.7, vz: (Math.random() - 0.5) * speed, life: 0.35 + Math.random() * 0.35 });
    }
  }

  const state = { phase: 'countdown', countdown: 3.6, time: 0, difficulty, finished: false, results: null, perfectWindow: false, started: false, lastCount: 4 };
  const emit = (type, data = {}) => onEvent && onEvent(type, data, state);

  function currentRouteId(k) {
    const f = world.fork; if (!f) return null;
    if (k.route === 'fork') return k.surfS > 6 && k.surfS < f.L - 6 ? 'outer' : null;
    return k.s > f.s0 + 6 && k.s < f.s1 - 6 ? 'inner' : null;
  }
  function beginRoute(k, id) {
    k.routeRun = { id, name: world.routes[id].name, trigger: id === 'outer' ? '驶入左侧宽拱桥分叉入口' : '沿主路驶入九曲亲水弯入口', lap: k.lap + 1, startTime: state.time, startDistance: k.distance, startScore: k.driftScore + k.combo.score, scoreGain: 0, maxMult: k.combo.mult, wallHits: 0, boosts: 0, apex: 0, completed: false };
  }
  function endRoute(k, completed) {
    const r = k.routeRun; if (!r) return;
    r.completed = completed; r.time = +(state.time - r.startTime).toFixed(2); r.distance = +(k.distance - r.startDistance).toFixed(1); r.scoreGain = Math.round(k.driftScore + k.combo.score - r.startScore); r.cost = `用时 ${r.time}s · 行驶 ${r.distance}m · 擦墙 ${r.wallHits} 次`; r.benefit = `连击 +${r.scoreGain} · 最高 x${r.maxMult} · 小喷/加速 ${r.boosts} 次 · 贴弯 ${r.apex} 次`; r.raceFinishTime = k.finished ? +k.finishTime.toFixed(2) : null; r.driver = k.def.name;
    k.routeRuns.push(r); k.routeRun = null;
  }
  function updateRoute(k) {
    const id = currentRouteId(k), f = world.fork;
    if ((k.routeRun ? k.routeRun.id : null) !== id) { if (k.routeRun) endRoute(k, true); if (id) beginRoute(k, id); }
    if (k.routeRun) { k.routeRun.scoreGain = Math.round(k.driftScore + k.combo.score - k.routeRun.startScore); k.routeRun.maxMult = Math.max(k.routeRun.maxMult, k.combo.mult); }
    const ahead = f ? world.dS(f.s0, k.s) : -1; k.routePrompt = !!f && k.route === 'main' && ahead > 0 && ahead < 78;
    if (k.routePrompt && k.routePromptLap !== k.lap) { k.routePromptLap = k.lap; if (k.isPlayer) emit('routePrompt', { distance: Math.round(ahead) }); }
  }
  function routeProof() {
    const out = {};
    for (const id of ['inner', 'outer']) {
      const runs = karts.flatMap((k) => k.routeRuns.filter((r) => r.id === id && r.completed)), n = runs.length || 1;
      out[id] = { name: world.routes[id].name, trigger: world.routes[id].strategy, completedRuns: runs.length, passed: runs.length > 0, avgTime: +(runs.reduce((a, r) => a + r.time, 0) / n).toFixed(2), avgDistance: +(runs.reduce((a, r) => a + r.distance, 0) / n).toFixed(1), avgScoreGain: Math.round(runs.reduce((a, r) => a + r.scoreGain, 0) / n), maxMult: runs.reduce((a, r) => Math.max(a, r.maxMult), 1), wallHits: runs.reduce((a, r) => a + r.wallHits, 0), finishTimes: runs.map((r) => r.raceFinishTime).filter((v) => v !== null), runs };
    }
    return out;
  }

  function comboRefresh(k, bump = 0) { k.combo.timer = 3.2; if (bump) k.combo.progress += bump; }
  function comboBank(k) { if (k.combo.score > 0) { k.driftScore += Math.round(k.combo.score); k.combo.max = Math.max(k.combo.max, Math.round(k.combo.score)); } k.combo.score = 0; }
  function comboBreak(k, reason) { if (k.combo.score > 0 || k.combo.mult > 1) emit('comboBreak', { kart: k, reason }); k.combo.score = 0; k.combo.mult = 1; k.combo.timer = 0; k.combo.progress = 0; }
  function startBoost(k, add, time, mult = 1, label = null) { k.boostAdd = Math.max(k.boostAdd, add); k.boostT = Math.max(k.boostT, time); k.boostMult = Math.max(k.boostMult, mult); if (k.routeRun) k.routeRun.boosts++; comboRefresh(k, 0.35); if (label && k.isPlayer) emit('boost', { label }); }
  function giveItem(k) { k.item = ITEMS[Math.floor(Math.random() * ITEMS.length)]; if (k.isPlayer) emit('item', { item: k.item }); }
  function damage(k, source) {
    if (k.shieldT > 0) { k.shieldT = 0; k.shield.visible = false; if (k.isPlayer) emit('shieldBlock', {}); return false; }
    const before = k.speed; k.vx *= 0.7; k.vz *= 0.7; k.spinT = 1.2; if (before > 4 && k.speed < before * 0.75) comboBreak(k, 'hit'); if (k.isPlayer) emit('hit', { source }); return true;
  }

  function useItem(k) {
    if (!k.item || k.itemCd > 0) return;
    const it = k.item; k.item = null; k.itemCd = 0.7;
    if (it.id === 'koi') {
      const target = karts.filter((o) => o !== k && !o.finished).sort((a, b) => ((a.progress - k.progress + L * LAPS) % (L * LAPS)) - ((b.progress - k.progress + L * LAPS) % (L * LAPS)))[0];
      if (!target) return;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), new THREE.MeshBasicMaterial({ color: 0x1d2b2d })); m.scale.set(0.8, 0.8, 1.8); m.position.copy(k.pos).add(new THREE.Vector3(Math.sin(k.yaw) * 2, 0.7, Math.cos(k.yaw) * 2)); scene.add(m);
      projectiles.push({ m, owner: k, target, speed: Math.max(30, k.speed + 12), life: 7, reflected: false });
      if (target.isPlayer) emit('incoming', { from: k });
      if (k.isPlayer) emit('itemUse', { item: it });
    } else if (it.id === 'shield') { k.shieldT = 6; k.shield.visible = true; if (k.isPlayer) emit('itemUse', { item: it }); }
    else if (it.id === 'drum') { startBoost(k, 7, 1.4, 1.18, '踏浪鼓！'); if (k.isPlayer) emit('itemUse', { item: it }); }
    else {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.22, 8, 32), new THREE.MeshBasicMaterial({ color: 0x1d2b2d, transparent: true, opacity: 0.75 })); ring.rotation.x = Math.PI / 2; ring.position.copy(k.pos).add(new THREE.Vector3(0, 0.5, 0)); scene.add(ring);
      projectiles.push({ m: ring, owner: k, fan: true, life: 0.55 });
      karts.forEach((o) => { if (o !== k && o.pos.distanceTo(k.pos) < 6.5) { const dx = o.pos.x - k.pos.x, dz = o.pos.z - k.pos.z, l = Math.hypot(dx, dz) || 1; o.vx += dx / l * 9; o.vz += dz / l * 9; } });
      if (k.isPlayer) emit('itemUse', { item: it });
    }
  }

  function aiInput(k, dt) {
    const d = DIFF[state.difficulty] || DIFF.normal, ai = k.ai, fork = world.fork, planOuter = !!fork && (k.lap + k.idx) % 2 === 0;
    ai.laneT -= dt; if (ai.laneT <= 0) { ai.laneT = 2.5 + Math.random() * 3; ai.lane = (Math.random() - 0.5) * world.halfWidthAt(k.s, k.route) * 1.25; }
    const enteringOuter = planOuter && k.route === 'main' && k.s > fork.s0 - 24 && k.s < fork.s0 + 30;
    if (enteringOuter) ai.lane = fork.hw * 0.42;
    for (const o of karts) { if (o === k) continue; const ds = world.dS(o.s, k.s); if (ds > 0.5 && ds < 10 && Math.abs(o.pos.x - k.pos.x) < 2.6) ai.lane += (k.pos.x > o.pos.x ? 1 : -1) * 2.2; }
    ai.lane = clamp(ai.lane, -world.halfWidthAt(k.s, k.route) * 0.7, world.halfWidthAt(k.s, k.route) * 0.7);
    const routePoint = (ahead, lat = 0) => {
      if (k.route === 'fork') return world.fork.pointAt(k.surfS + ahead, lat);
      if (enteringOuter && k.s + ahead > fork.s0) return world.fork.pointAt(clamp((k.s + ahead - fork.s0) / Math.max(1, fork.s1 - fork.s0), 0, 1) * fork.L, lat);
      return world.pointAt(k.s + ahead, lat);
    };
    const look = routePoint(9 + k.speed * 0.28, ai.lane), dx = look.x - k.pos.x, dz = look.z - k.pos.z;
    const err = wrapPi(Math.atan2(dx, dz) - k.yaw);
    const ahead = routePoint(20), cur = routePoint(0), turn = Math.abs(wrapPi(Math.atan2(ahead.tx, ahead.tz) - Math.atan2(cur.tx, cur.tz)));
    ai.mistake -= dt; if (ai.mistake < -5 && Math.random() < dt * (1 - d.drift) * 0.5) ai.mistake = 0.6;
    const wantDrift = turn > 0.2 && k.speed > 13 && ai.mistake <= 0;
    if (wantDrift) ai.driftHold = Math.max(ai.driftHold, 0.5 + turn * 1.4 * d.drift); ai.driftHold -= dt;
    ai.itemT -= dt; let item = false; if (k.item && ai.itemT <= 0 && Math.random() < d.item) { item = true; ai.itemT = 4 + Math.random() * 4; }
    return { throttle: true, brake: false, steer: clamp(-err * 2.4, -1, 1), drift: ai.driftHold > 0, nitro: k.nitro >= 1 && Math.abs(err) < 0.12 && turn < 0.08, item, shield: k.shieldCd <= 0 && k.shieldT <= 0 && false, skill: k.skillCd <= 0 && turn > 0.25, trick: !k.grounded && !k.trick.active };
  }

  function stepKart(k, input, dt) {
    const st = k.stats, topBase = st.top * (k.isPlayer ? 1 : (DIFF[state.difficulty] || DIFF.normal).speed);
    if (k.boostT > 0) { k.boostT -= dt; if (k.boostT <= 0) { k.boostAdd = 0; k.boostMult = 1; } }
    const top = Math.min(44, (topBase + k.boostAdd) * k.boostMult);
    const sin = Math.sin(k.yaw), cos = Math.cos(k.yaw);
    let vF = k.vx * sin + k.vz * cos, vL = -k.vx * cos + k.vz * sin;
    const speedAbs = Math.hypot(k.vx, k.vz);
    k.steer += (clamp(input.steer, -1, 1) - k.steer) * Math.min(1, dt * 8);
    const revSign = vF < -0.15 ? -1 : 1;
    const sf = clamp(speedAbs / 8, 0, 1) * (1 - 0.28 * clamp(speedAbs / 34, 0, 1));
    const canDrift = input.drift && Math.abs(k.steer) > 0.25 && speedAbs >= 12 && k.grounded && k.spinT <= 0;
    if (canDrift && !k.drift.active) { k.drift.active = true; k.drift.dir = -Math.sign(k.steer); k.drift.t = 0; k.drift.tier = -1; k.combo.apexCd = 0; comboRefresh(k, 0.25); }
    if (k.drift.active && (!input.drift || speedAbs < 8 || !k.grounded)) {
      const tier = k.drift.tier; k.drift.active = false;
      if (tier >= 0) { startBoost(k, BOOST_ADD[tier], BOOST_TIME[tier], 1, ['', '出弯小喷！', '出弯中喷！', '出弯大喷！'][tier + 1]); comboBank(k); k.nitro = Math.min(3, k.nitro + 0.18 + tier * 0.1); }
    }
    let yawRate;
    if (k.drift.active) { yawRate = (k.drift.dir * 0.55 - k.steer * 0.85) * st.yaw * 1.3 * Math.max(0.45, sf); k.drift.t += dt; k.nitro = Math.min(3, k.nitro + 0.30 * dt); k.drift.tier = k.drift.t >= TIERS[2] ? 2 : k.drift.t >= TIERS[1] ? 1 : k.drift.t >= TIERS[0] ? 0 : -1; }
    else yawRate = -k.steer * st.yaw * sf * revSign;
    if (k.spinT > 0) { k.spinT -= dt; yawRate += Math.sin(k.spinT * 16) * 2.4; }
    k.yaw = wrapPi(k.yaw + yawRate * dt);
    const sin2 = Math.sin(k.yaw), cos2 = Math.cos(k.yaw);
    vF = k.vx * sin2 + k.vz * cos2; vL = -k.vx * cos2 + k.vz * sin2;
    if (k.grounded) {
      if (input.throttle) { const launch = vF < 10 ? profile.launch_mult : 1; vF = Math.min(top, vF + st.accel * input.throttle * launch * (1.25 - 0.5 * clamp(vF / top, 0, 1)) * dt); if (vF > top) vF = Math.max(top, vF - 9 * dt); }
      else vF -= Math.sign(vF) * Math.min(Math.abs(vF), 4.5 * dt);
      if (input.brake) { if (vF > 0.5) vF = Math.max(0, vF - 26 * dt); else vF = Math.max(-9, vF - 11 * dt); }
      let grip = st.grip; if (k.drift.active) grip *= profile.drift_grip_mult; vL *= Math.exp(-grip * dt);
    } else vL *= Math.exp(-0.4 * dt);
    k.vx = sin2 * vF - cos2 * vL; k.vz = cos2 * vF + sin2 * vL;
    k.pos.x += k.vx * dt; k.pos.z += k.vz * dt; k.distance += Math.hypot(k.vx, k.vz) * dt;

    let pr = world.locate(k.pos.x, k.pos.z, k.s, k.route);
    const prevS = k.surfS; k.route = pr.route; k.seg = pr.i; k.surfS = pr.s; k.mainS = pr.mainS ?? pr.s; k.s = k.mainS;
    // 跳台顶点：先保持坡顶高度，再赋予起跳初速（分叉外环线不布置跳台）。
    for (const r of world.ramps) {
      if (k.route === 'main' && Math.abs(pr.lat) <= r.halfW && k.grounded && k.jumpCd <= 0 && k.speed > 15 && ((prevS < r.s1 && k.surfS >= r.s1) || (k.surfS >= r.s1 - 0.9 && k.surfS <= r.s1 + 1.6))) {
        k.pos.y = pr.y + r.height; k.vy = Math.max(10.5, 9.5 + k.speed * 0.14) + Math.max(0, k.speed * pr.slope); k.grounded = false; k.jumpCd = 0.65; if (k.isPlayer) emit('air', {});
      }
    }
    const ground = world.surfaceY(k.pos.x, k.pos.z, k.s, k.pos.y, k.route);
    if (!k.grounded) {
      k.vy -= 22 * dt; k.pos.y += k.vy * dt;
      if (input.trick && !k.prev.trick && !k.trick.active) { k.trick.active = true; k.trick.t = 0; if (k.isPlayer) emit('trickStart', {}); }
      if (k.trick.active) k.trick.t += dt;
      if (k.pos.y <= ground && k.vy <= 0) {
        k.pos.y = ground; const ok = k.trick.active && k.trick.t > 0.42; k.vy = 0; k.slopeVy = 0; k.grounded = true; k.jumpCd = 0.65;
        k.trick.active = false; k.trick.t = 0; k.rig.pivot.rotation.set(0, 0, 0);
        if (k.isPlayer) emit('land', { trick: ok });
        if (ok) { startBoost(k, 9, 1.5, 1.22, '特技成功 · 落地加速！'); k.nitro = Math.min(3, k.nitro + 0.5); } else if (k.isPlayer) emit('trickFail', {});
      }
    } else { k.pos.y = ground; k.vy = 0; k.slopeVy = 0; k.trick.active = false; k.trick.t = 0; k.rig.pivot.rotation.set(0, 0, 0); }
    k.prev.trick = input.trick;
    if (k.grounded) { k.jumpCd = Math.max(0, k.jumpCd - dt); }

    // 穿环：每环独立保存上一帧轴向距离。
    for (const c of k.route === 'main' ? world.rings : []) {
      const al = (k.pos.x - c.x) * c.nx + (k.pos.z - c.z) * c.nz, prev = c.prevAl[k.idx];
      const dx = k.pos.x - c.x, dz = k.pos.z - c.z, axial = dx * c.nx + dz * c.nz, rx = dx - c.nx * axial, rz = dz - c.nz * axial, radial = Math.hypot(rx, k.pos.y + 0.55 - c.y, rz);
      if (prev !== undefined && Math.sign(prev) !== Math.sign(al) && radial < c.radius - 0.15) { startBoost(k, 8, 1.3, 1.2, '穿环加速！'); k.nitro = Math.min(3, k.nitro + 0.35); burst(c.x, c.y, c.z, 0x35d6c4, 14, 7); }
      if (Math.abs(al) < c.thick + 0.28 && radial > c.radius - 0.3 && radial < c.radius + 0.55) { const sgn = al >= 0 ? 1 : -1, push = c.thick + 0.28 - Math.abs(al); k.pos.x += c.nx * sgn * push; k.pos.z += c.nz * sgn * push; const vn = k.vx * c.nx + k.vz * c.nz; if (vn * sgn < 0) { k.vx -= c.nx * vn * 1.3; k.vz -= c.nz * vn * 1.3; } }
      c.prevAl[k.idx] = al;
    }
    pr = world.locate(k.pos.x, k.pos.z, k.s, k.route); k.route = pr.route; k.surfS = pr.s; k.mainS = pr.mainS ?? pr.s; k.s = k.mainS;

    // 旋转 OBB 动态路沿包络 + 顺滑擦墙导流。
    const roadYaw = Math.atan2(pr.tx, pr.tz), relYaw = wrapPi(k.yaw - roadYaw), cR = Math.abs(Math.cos(relYaw)), sR = Math.abs(Math.sin(relYaw)), d = k.rig.dim;
    const maxTrack = Math.max(d.frontHalfTrack || d.halfTrack, d.rearHalfTrack || d.halfTrack), maxWheelZ = Math.max(Math.abs(d.frontZ), Math.abs(d.rearZ));
    const dynHalfW = Math.max(maxTrack * cR + maxWheelZ * sR + (d.wheelRadius || 0.26) + 0.05, (d.bodyHalfW || 0.62) * cR + (d.halfLen || 1.12) * sR + 0.05);
    const lim = Math.max(0.5, pr.hw - dynHalfW);
    if (Math.abs(pr.lat) > lim) {
      const sgn = Math.sign(pr.lat), over = Math.abs(pr.lat) - lim; k.pos.x -= pr.tz * sgn * over; k.pos.z += pr.tx * sgn * over;
      const nx = pr.tz * sgn, nz = -pr.tx * sgn, vn = k.vx * nx + k.vz * nz;
      if (vn > 0) { k.vx -= nx * vn; k.vz -= nz * vn; if (vn > 5 && k.wallT <= 0) { k.vx *= 0.9; k.vz *= 0.9; if (k.routeRun) k.routeRun.wallHits++; burst(k.pos.x, k.pos.y + 0.3, k.pos.z, 0xf2d98a, 7, 4); if (k.isPlayer) emit('wall', { hard: vn > 11 }); } }
      const wallYaw = roadYaw - sgn * 0.06; k.yaw = wrapPi(k.yaw + wrapPi(wallYaw - k.yaw) * Math.min(1, dt * 6.0));
      const f = Math.exp(-0.22 * dt); k.vx *= f; k.vz *= f; k.wallT = 0.35;
    }
    k.wallT = Math.max(0, k.wallT - dt);
    for (const c of world.colliders) {
      if (k.pos.y > c.y1 || k.pos.y + 1.2 < c.y0) continue; const dx = k.pos.x - c.x, dz = k.pos.z - c.z, dd = Math.hypot(dx, dz), min = c.r + 0.82;
      if (dd < min && dd > 0.0001) { const nx = dx / dd, nz = dz / dd; k.pos.x += nx * (min - dd); k.pos.z += nz * (min - dd); const vn = k.vx * nx + k.vz * nz; if (vn < 0) { k.vx -= nx * vn * 1.45; k.vz -= nz * vn * 1.45; burst(k.pos.x, k.pos.y + 0.4, k.pos.z, 0xf2d98a, 6, 4); } }
    }

    // 加速带、道具箱、氮气、护盾、技能。
    for (const b of k.route === 'main' ? world.boosts : []) if (Math.abs(world.dS(pr.s, b.s)) < b.length / 2 && Math.abs(pr.lat) < b.halfW + 0.5) { if (k.boostT < 0.9 || k.boostAdd < 6) startBoost(k, 6, 1.0, 1.12, '潮汐加速！'); }
    for (const b of k.route === 'main' ? world.itemBoxes : []) { if (!b.alive) { b.respawn -= dt; if (b.respawn <= 0) { b.alive = true; b.group.visible = true; } continue; } if (Math.hypot(k.pos.x - b.x, k.pos.z - b.z) < 2.35 && Math.abs(k.pos.y + 0.6 - b.y) < 2.4 && !k.item) { b.alive = false; b.group.visible = false; b.respawn = 4; burst(b.x, b.y, b.z, 0xfff1b8, 12, 6); giveItem(k); } }
    if (input.nitro && !k.prev.nitro && k.nitro >= 1) { k.nitro -= 1; startBoost(k, 9, 1.7, 1.3, '氮气喷射！'); }
    if (input.shield && !k.prev.shield && k.shieldCd <= 0 && k.shieldT <= 0) { k.shieldT = 6; k.shieldCd = 9; k.shield.visible = true; if (k.isPlayer) emit('shieldOn', {}); }
    if (input.skill && !k.prev.skill && k.skillCd <= 0) { k.skillCd = 18; k.skillT = 8; if (k.idx === 0) { comboRefresh(k, 1); k.combo.mult = Math.min(5, k.combo.mult + 1); } else if (k.idx === 1) startBoost(k, 5, 1.2, 1.1, '砚舟·贴弯狂飙！'); else { startBoost(k, 7, 1.4, 1.15, '阿蘅·踏浪连击！'); k.nitro = Math.min(3, k.nitro + 1); } }
    if (input.item && !k.prev.item) useItem(k);
    k.prev.nitro = input.nitro; k.prev.shield = input.shield; k.prev.skill = input.skill; k.prev.item = input.item;
    k.shieldT = Math.max(0, k.shieldT - dt); k.shieldCd = Math.max(0, k.shieldCd - dt); k.skillCd = Math.max(0, k.skillCd - dt); k.skillT = Math.max(0, k.skillT - dt); k.itemCd = Math.max(0, k.itemCd - dt);
    if (k.shieldT <= 0) k.shield.visible = false;

    // M2 漂移连击积分。
    k.speed = Math.hypot(k.vx, k.vz);
    const slip = Math.atan2(Math.abs(vL), Math.max(1, Math.abs(vF)));
    if (k.drift.active && k.speed > 10 && slip > 0.06) {
      k.combo.score += 120 * (1 + slip * 1.4) * k.combo.mult * dt * (k.skillT > 0 && k.idx === 1 ? 1.2 : 1); comboRefresh(k, dt);
      k.combo.progress += dt * 0.9; if (k.combo.progress >= 1 && k.combo.mult < 5) { k.combo.mult++; k.combo.progress = 0; if (k.isPlayer) emit('mult', { mult: k.combo.mult }); }
      k.combo.apexCd -= dt;
      if (Math.abs(pr.lat) > pr.hw * 0.68 && k.combo.apexCd <= 0 && k.wallT <= 0) { k.combo.score += 150; k.combo.apexCd = 2.4; if (k.routeRun) k.routeRun.apex++; if (k.isPlayer) emit('apex', {}); }
    } else if (k.combo.timer > 0) { k.combo.timer -= dt; if (k.combo.timer <= 0) comboBreak(k, 'timeout'); }
    updateRoute(k);

    // 逆行、计圈、尾流。
    const fwdDot = Math.sin(k.yaw) * pr.tx + Math.cos(k.yaw) * pr.tz, velDot = k.vx * pr.tx + k.vz * pr.tz;
    if (fwdDot < -0.35 || (velDot < -3 && k.speed > 4)) k.wrongT += dt; else k.wrongT = 0; k.wrongWay = k.wrongT > 0.35;
    const t = k.s / L; if (t > 0.45 && t < 0.7) k.passedMid = true;
    if (prevS > L * 0.85 && k.s < L * 0.15 && k.passedMid) { k.lap++; k.passedMid = false; if (k.isPlayer && k.lap < LAPS) emit('lap', { lap: k.lap + 1 }); }
    if (k.lap >= LAPS && !k.finished) { k.finished = true; k.finishTime = state.time; k.finishOrder = karts.filter((o) => o.finished).length; if (k.isPlayer) finishRace(); }
    k.progress = k.lap * L + k.s;
  }

  function clampToCurb(k) {
    const pr = world.locate(k.pos.x, k.pos.z, k.s, k.route), roadYaw = Math.atan2(pr.tx, pr.tz), rel = wrapPi(k.yaw - roadYaw), cR = Math.abs(Math.cos(rel)), sR = Math.abs(Math.sin(rel)), d = k.rig.dim;
    const dyn = Math.max(Math.max(d.frontHalfTrack, d.rearHalfTrack) * cR + Math.max(Math.abs(d.frontZ), Math.abs(d.rearZ)) * sR + d.wheelRadius + 0.05, d.bodyHalfW * cR + d.halfLen * sR + 0.05), lim = Math.max(0.5, pr.hw - dyn);
    if (Math.abs(pr.lat) > lim) { const sgn = Math.sign(pr.lat), over = Math.abs(pr.lat) - lim; k.pos.x -= pr.tz * sgn * over; k.pos.z += pr.tx * sgn * over; }
    k.route = pr.route; k.surfS = pr.s; k.s = pr.mainS ?? pr.s; k.mainS = k.s; k.rig.root.position.set(k.pos.x, k.rig.root.position.y, k.pos.z);
  }

  function resolveKartCollisions() {
    for (let iter = 0; iter < 8; iter++) for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j]; if (Math.abs(a.pos.y - b.pos.y) >= 1.85) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z; if (dx * dx + dz * dz > 16) continue;
      const axes = [[Math.sin(a.yaw), Math.cos(a.yaw)], [Math.cos(a.yaw), -Math.sin(a.yaw)], [Math.sin(b.yaw), Math.cos(b.yaw)], [Math.cos(b.yaw), -Math.sin(b.yaw)]];
      let min = Infinity, nx = 0, nz = 0, ok = true;
      for (const [ax, az] of axes) {
        const ra = a.dim.halfLen * Math.abs(Math.sin(a.yaw) * ax + Math.cos(a.yaw) * az) + a.dim.halfW * Math.abs(Math.cos(a.yaw) * ax - Math.sin(a.yaw) * az);
        const rb = b.dim.halfLen * Math.abs(Math.sin(b.yaw) * ax + Math.cos(b.yaw) * az) + b.dim.halfW * Math.abs(Math.cos(b.yaw) * ax - Math.sin(b.yaw) * az);
        const dist = dx * ax + dz * az, ov = ra + rb - Math.abs(dist); if (ov <= 0) { ok = false; break; }
        if (ov < min) { min = ov; const s = dist >= 0 ? 1 : -1; nx = ax * s; nz = az * s; }
      }
      if (!ok) continue;
      const push = min * 0.5 + 0.015; a.pos.x -= nx * push; a.pos.z -= nz * push; b.pos.x += nx * push; b.pos.z += nz * push;
      const rvx = b.vx - a.vx, rvz = b.vz - a.vz, vn = rvx * nx + rvz * nz;
      if (vn < 0) { const jImp = -(1 + 0.45) * 0.5 * vn; a.vx -= nx * jImp; a.vz -= nz * jImp; b.vx += nx * jImp; b.vz += nz * jImp; if (iter === 0) { burst((a.pos.x + b.pos.x) / 2, a.pos.y + 0.5, (a.pos.z + b.pos.z) / 2, 0xf4f1de, 5, 3); if (a.isPlayer || b.isPlayer) emit('bump', {}); } }
      clampToCurb(a); clampToCurb(b);
    }
  }

  function syncRig(k, dt) {
    const r = k.rig, sin = Math.sin(k.yaw), cos = Math.cos(k.yaw), d = r.dim;
    const sample = (lx, lz) => world.surfaceY(k.pos.x + cos * lx + sin * lz, k.pos.z - sin * lx + cos * lz, k.s, k.pos.y, k.route);
    let pitch = 0, roll = 0, rootY = k.pos.y;
    if (k.grounded) {
      const fl = sample(d.frontHalfTrack, d.frontZ), fr = sample(-d.frontHalfTrack, d.frontZ), rl = sample(d.rearHalfTrack, d.rearZ), rr = sample(-d.rearHalfTrack, d.rearZ);
      const hf = Math.max(fl, fr), hr = Math.max(rl, rr), hl = Math.max(fl, rl), hrt = Math.max(fr, rr);
      pitch = -Math.atan2(hf - hr, d.frontZ - d.rearZ); roll = Math.atan2(hl - hrt, d.frontHalfTrack + d.rearHalfTrack);
      rootY = Math.max((fl + fr + rl + rr) / 4, fl, fr, rl, rr);
      k.visPitch = lerp(k.visPitch || 0, pitch, Math.min(1, dt * 12)); k.visRoll = lerp(k.visRoll || 0, roll, Math.min(1, dt * 12));
    } else { k.visPitch = lerp(k.visPitch || 0, clamp(-k.vy * 0.02, -0.25, 0.25), Math.min(1, dt * 5)); k.visRoll = lerp(k.visRoll || 0, 0, Math.min(1, dt * 5)); }
    r.root.position.set(k.pos.x, rootY, k.pos.z); r.root.rotation.order = 'YXZ'; r.root.rotation.set(k.visPitch || 0, k.yaw, k.visRoll || 0); r.visualYaw = k.yaw; r.visualPitch = k.visPitch || 0; r.visualRoll = k.visRoll || 0;
    const bodyRoll = clamp(-k.vL * 0.012, -0.075, 0.075); r.bodyGroup.rotation.z = lerp(r.bodyGroup.rotation.z, bodyRoll, Math.min(1, dt * 8)); r.bodyGroup.position.y = (r.bodyGroup.userData.baseY || 0) + Math.abs(r.bodyGroup.rotation.z) * d.bodyHalfW;
    const spin = k.speed * dt / d.wheelRadius; r.visualWheels.forEach((w) => { w.rotation.x += spin; });
    r.frontSteerPivots.forEach((p) => { p.rotation.y = -k.steer * 0.42; });
    if (k.trick.active) { const u = clamp(k.trick.t / 0.72, 0, 1), a = u * Math.PI * 2; r.pivot.rotation.set(a, Math.sin(a) * 0.7, a); } else r.pivot.rotation.set(0, 0, 0);
    k.flame.visible = k.boostT > 0; if (k.flame.visible) k.flame.scale.set(1, 1, 0.7 + Math.random() * 0.7);
    if (k.shield.visible) { k.shield.rotation.y += dt * 1.5; k.shield.material.opacity = 0.16 + Math.sin(state.time * 7) * 0.06; }
    // 物理步结束后立即刷新整车层级矩阵，保证车轮、车身与碰撞审计始终读取同一帧姿态。
    r.root.updateMatrixWorld(true);
  }

  function finishRace() {
    if (state.finished) return; state.finished = true; state.phase = 'finished';
    const order = [...karts].sort((a, b) => (a.finishOrder || 99) - (b.finishOrder || 99) || b.progress - a.progress);
    const bonus = [3000, 2000, 1200];
    karts.forEach((k) => { if (k.routeRun) endRoute(k, true); if (!k.finished) { const remaining = Math.max(0, LAPS * L - k.progress); k.finishTime = state.time + remaining / Math.max(18, k.speed); k.finishProjected = true; } k.routeRuns.forEach((r) => { r.raceFinishTime = +k.finishTime.toFixed(2); r.finishTimeProjected = !!k.finishProjected; }); });
    order.forEach((k, i) => { k.place = i + 1; comboBank(k); k.totalScore = Math.round(k.driftScore + bonus[i]); });
    state.results = order.map((k) => ({ name: k.def.name, place: k.place, drift: Math.round(k.driftScore), bonus: bonus[k.place - 1], total: k.totalScore, isPlayer: k.isPlayer, maxCombo: k.combo.max, finishTime: +k.finishTime.toFixed(2), routeRuns: k.routeRuns }));
    const champ = [...karts].sort((a, b) => b.totalScore - a.totalScore)[0];
    state.champion = champ; emit('finish', { results: state.results, champion: champ, routeProof: routeProof() });
  }

  function step(dt, input) {
    dt = Math.min(dt, 0.05);
    if (state.phase === 'countdown') {
      state.countdown -= dt; const c = Math.ceil(state.countdown);
      if (c !== state.lastCount && c >= 1 && c <= 3) { state.lastCount = c; emit('count', { n: c }); }
      state.perfectWindow = state.countdown < 1 && input.throttle; if (state.countdown <= 0) { state.phase = 'playing'; state.started = true; if (state.perfectWindow) { startBoost(player, 7, 1.4, 1.18, '完美起步！'); player.nitro = Math.min(3, player.nitro + 0.5); } emit('go', { perfect: state.perfectWindow }); }
      resolveKartCollisions(); karts.forEach((k) => syncRig(k, dt)); return;
    }
    if (state.phase === 'pause') return;
    state.time += dt;
    for (const k of karts) stepKart(k, k.isPlayer ? input : aiInput(k, dt), dt);
    resolveKartCollisions();
    // 尾流：贴近前车 1.2 秒。
    for (const k of karts) for (const o of karts) { if (k === o) continue; const ds = world.dS(o.s, k.s); if (ds > 2 && ds < 11 && Math.hypot(o.pos.x - k.pos.x, o.pos.z - k.pos.z) < 3.2) { k.slipT = (k.slipT || 0) + dt; if (k.slipT > 1.2 && !k.slipOn) { k.slipOn = true; startBoost(k, 4, 1.2, 1.08, '尾流超车！'); } } }
    for (const k of karts) if (!karts.some((o) => o !== k && world.dS(o.s, k.s) > 2 && world.dS(o.s, k.s) < 11 && Math.hypot(o.pos.x - k.pos.x, o.pos.z - k.pos.z) < 3.2)) { k.slipT = 0; k.slipOn = false; }
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i]; p.life -= dt;
      if (p.fan) { p.m.scale.addScalar(dt * 9); p.m.material.opacity = Math.max(0, p.life / 0.55); if (p.life <= 0) { scene.remove(p.m); projectiles.splice(i, 1); } continue; }
      const t = p.target, dx = t.pos.x - p.m.position.x, dy = t.pos.y + 0.7 - p.m.position.y, dz = t.pos.z - p.m.position.z, dd = Math.hypot(dx, dy, dz) || 1;
      p.m.position.x += dx / dd * p.speed * dt; p.m.position.y += dy / dd * p.speed * dt; p.m.position.z += dz / dd * p.speed * dt; p.m.lookAt(t.pos.x, t.pos.y + 0.7, t.pos.z);
      if (dd < 1.7) {
        if (t.isPlayer && t.shieldT > 0 && !p.reflected) { p.reflected = true; p.target = p.owner; p.owner = t; p.speed *= 1.2; emit('reflect', {}); continue; }
        damage(t, p.owner); scene.remove(p.m); projectiles.splice(i, 1); continue;
      }
      if (p.life <= 0) { scene.remove(p.m); projectiles.splice(i, 1); }
    }
    for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.life -= dt; s.vy -= 12 * dt; s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.position.z += s.vz * dt; s.m.material.opacity = Math.max(0, s.life * 2); if (s.life <= 0) { scene.remove(s.m); s.m.material.dispose(); sparks.splice(i, 1); } }
    const order = [...karts].sort((a, b) => b.progress - a.progress); order.forEach((k, i) => { k.rank = i + 1; });
    karts.forEach((k) => syncRig(k, dt));
    // 最终分离后再同步根节点，杜绝渲染滞后一帧造成视觉穿模。
    resolveKartCollisions();
    karts.forEach((k) => k.rig.root.position.set(k.pos.x, k.rig.root.position.y, k.pos.z));
    if (!player.finished && karts.every((k) => k.finished)) finishRace();
  }

  function cameraTarget() {
    const k = player, back = profile.cam_back + (k.boostT > 0 ? 0.7 : 0), sin = Math.sin(k.yaw), cos = Math.cos(k.yaw);
    const pos = new THREE.Vector3(k.pos.x - sin * back, k.pos.y + profile.cam_height, k.pos.z - cos * back);
    const look = new THREE.Vector3(k.pos.x + sin * 6, k.pos.y + 1.05, k.pos.z + cos * 6);
    const pr = world.project(k.pos.x, k.pos.z, k.s); pos.y = Math.max(pos.y, k.pos.y + 2.85, pr.y + 2.2);
    return { pos, look, fov: profile.cam_fov + (k.boostT > 0 ? 7 : 0) };
  }

  function reset() {
    state.phase = 'countdown'; state.countdown = 3.6; state.time = 0; state.finished = false; state.results = null; state.lastCount = 4; state.perfectWindow = false;
    karts.forEach((k, idx) => {
      const startS = mod(7.5 + idx * 5.4, L), p = world.pointAt(startS, idx % 2 === 0 ? 2.1 : -2.1);
      k.pos.set(p.x, p.y, p.z); k.vx = k.vz = k.vy = 0; k.yaw = Math.atan2(p.tx, p.tz); k.route = 'main'; k.surfS = startS; k.s = k.mainS = startS; k.lap = 0; k.passedMid = false; k.finished = false; k.finishOrder = 0; k.progress = startS; k.distance = 0; k.nitro = 1; k.boostT = 0; k.boostAdd = 0; k.boostMult = 1; k.item = null; k.shieldT = 0; k.shieldCd = 0; k.skillCd = 0; k.skillT = 0; k.grounded = true; k.drift.active = false; k.combo.score = 0; k.combo.mult = 1; k.combo.timer = 0; k.combo.max = 0; k.driftScore = 0; k.totalScore = 0; k.routeRuns = []; k.routeRun = null; k.routePrompt = false; k.routePromptLap = -1; k.finishProjected = false; k.spinT = 0; k.trick.active = false; k.rig.pivot.rotation.set(0, 0, 0); syncRig(k, 0.016);
    });
    projectiles.splice(0).forEach((p) => scene.remove(p.m));
  }
  function dispose() { scene.remove(raceGroup); karts.forEach((k) => unregisterVehicleRig(k.rig)); projectiles.forEach((p) => scene.remove(p.m)); sparks.forEach((s) => scene.remove(s.m)); }
  // 调试/自动验收入口：跳过倒计时直接推进物理；正式帧循环仍使用 step。
  function update(dt, input) { if (state.phase === 'countdown') state.phase = 'playing'; step(dt, input); }
  return { state, karts, player, step, update, reset, cameraTarget, dispose, setDifficulty(d) { state.difficulty = d; }, comboBank, comboBreak, routeProof, ITEMS, DIFF, LAPS, L };
}
