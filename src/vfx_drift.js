import * as THREE from 'three';

const FLOOR_PUFF_VERT = /* glsl */`
  attribute float aGroundY;
  attribute float aKind;
  varying vec2 vUv;
  varying float vGroundY;
  varying float vKind;
  varying float vWorldY;
  varying float vViewZ;
  void main() {
    vUv = uv; vGroundY = aGroundY; vKind = aKind;
    vec4 center = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float size = length((modelMatrix * instanceMatrix)[0].xyz);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 wp = center.xyz + right * position.x * size + up * position.y * size;
    vWorldY = wp.y;
    vec4 mv = viewMatrix * vec4(wp, 1.0);
    vViewZ = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const FLOOR_PUFF_FRAG = /* glsl */`
  precision highp float;
  uniform float uTime;
  uniform vec3 uJade;
  uniform vec3 uPaper;
  varying vec2 vUv;
  varying float vGroundY;
  varying float vKind;
  varying float vWorldY;
  varying float vViewZ;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
  float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 3.7) * 0.27 + noise(p * 4.3 + 8.1) * 0.18; }
  void main() {
    vec2 q = vUv * 2.0 - 1.0; float r2 = dot(q, q);
    float cloud = fbm(vUv * 3.4 + vec2(vKind * 5.0, uTime * 0.35));
    float soft = exp(-r2 * mix(3.2, 5.2, vKind)) * (1.0 - smoothstep(0.50, 1.0, r2)) * smoothstep(0.16, 0.72, cloud);
    float groundFade = smoothstep(vGroundY + 0.02, vGroundY + 0.30, vWorldY);
    float nearFade = smoothstep(1.6, 3.6, vViewZ);
    float a = soft * groundFade * nearFade * mix(0.50, 0.72, vKind);
    if (a < 0.004) discard;
    vec3 col = mix(mix(uJade, uPaper, 0.72), vec3(0.90, 0.98, 0.97), vKind);
    gl_FragColor = vec4(col, a);
  }
`;

const HALO_FRAG = /* glsl */`
  uniform vec3 uColor; uniform float uPower; varying vec2 vUv;
  void main() { vec2 q = vUv * 2.0 - 1.0; float r2 = dot(q, q); float a = exp(-r2 * 3.8) * (1.0 - smoothstep(0.55, 1.0, r2)) * uPower; if (a < 0.003) discard; gl_FragColor = vec4(uColor, a); }
`;
const BASIC_VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0); }';

const TIER_PRIMARY = [0x2ec4b6, 0xe2b04a, 0xf4f1de];
const TIER_ACCENT = [0x9ff3e6, 0xffe6a3, 0xffffff];
const TRAIL_LIFE = 2.6, MAX_SEG = 220;

function flatPlane() { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; }

export function createDriftSystem(scene, world) {
  const root = new THREE.Group(); root.name = 'vfx-drift-system'; scene.add(root);
  const makeTrail = (name, color, additive, lift, width, opacity = 1) => {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2 - lift * 40, polygonOffsetUnits: -2 });
    const mesh = new THREE.InstancedMesh(flatPlane(), mat, MAX_SEG * 2); mesh.name = name; mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 3; root.add(mesh);
    return { mesh, lift, width };
  };
  // 1 胎印 2 三档主题主轨 3 炽白核心 4 外侧悬浮流丝
  const trails = [makeTrail('drift_skid_marks', 0x101817, false, 0.006, 0.20, 0.62), makeTrail('drift_neon_marks', TIER_PRIMARY[0], true, 0.014, 0.16, 0.86), makeTrail('drift_core_lines', 0xf4f1de, true, 0.024, 0.045, 0.95), makeTrail('drift_outer_filaments', TIER_ACCENT[0], true, 0.085, 0.026, 0.9)];
  const haloMat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(0x2ec4b6) }, uPower: { value: 0 } }, vertexShader: BASIC_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 });
  const halos = new THREE.InstancedMesh(flatPlane(), haloMat, 2); halos.name = 'drift_ground_halos'; halos.frustumCulled = false; halos.count = 0; root.add(halos);
  const sparkGeo = new THREE.OctahedronGeometry(0.5, 0); sparkGeo.scale(0.045, 0.045, 0.5);
  const sparks = new THREE.InstancedMesh(sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }), 90); sparks.name = 'drift_spark_needles'; sparks.count = 0; sparks.frustumCulled = false; root.add(sparks);
  const smokeGeo = new THREE.PlaneGeometry(1, 1), smokeN = 72;
  const smoke = new THREE.InstancedMesh(smokeGeo, new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uJade: { value: new THREE.Color(0x7fd9cc) }, uPaper: { value: new THREE.Color(0xf4f1de) } }, vertexShader: FLOOR_PUFF_VERT, fragmentShader: FLOOR_PUFF_FRAG, transparent: true, depthWrite: false }), smokeN);
  smoke.name = 'drift_fbm_smoke'; smoke.frustumCulled = false; smoke.count = 0; smoke.renderOrder = 4; root.add(smoke);
  const groundAttr = new THREE.InstancedBufferAttribute(new Float32Array(smokeN), 1).setUsage(THREE.DynamicDrawUsage), kindAttr = new THREE.InstancedBufferAttribute(new Float32Array(smokeN), 1).setUsage(THREE.DynamicDrawUsage);
  smokeGeo.setAttribute('aGroundY', groundAttr); smokeGeo.setAttribute('aKind', kindAttr);
  const smokePool = Array.from({ length: smokeN }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), size: 1, grow: 1, ground: 0, kind: 0 }));
  const sparkPool = Array.from({ length: 90 }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), ground: 0, color: new THREE.Color() }));
  let smokeCursor = 0, sparkCursor = 0;
  const states = new Map(), dummy = new THREE.Object3D(), m4 = new THREE.Matrix4(), side = new THREE.Vector3(), dir = new THREE.Vector3(), normal = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3();
  const groundAt = (x, z, k) => world.surfaceY(x, z, k.s, k.pos.y, k.route);

  function emitSmoke(k, x, y, z, vx, vy, vz, size, kind) {
    const p = smokePool[smokeCursor]; smokeCursor = (smokeCursor + 1) % smokeN;
    p.life = p.max = kind ? 0.75 + Math.random() * 0.4 : 1.25 + Math.random() * 0.6; p.p.set(x, y, z); p.v.set(vx, vy, vz); p.size = size; p.grow = kind ? 1.9 : 1.25; p.ground = y; p.kind = kind;
  }
  function emitSpark(k, x, y, z, vx, vy, vz, tier) {
    const p = sparkPool[sparkCursor]; sparkCursor = (sparkCursor + 1) % 90;
    p.life = p.max = 0.42 + Math.random() * 0.4; p.p.set(x, y, z); p.v.set(vx, vy, vz); p.ground = groundAt(x, z, k); p.color.set(tier >= 2 ? 0xf4f1de : tier === 1 ? 0xe2b04a : 0x7fe9dc);
  }
  function addPoint(k, st, wheel, point) {
    const h = st.wheels[wheel], last = h[h.length - 1];
    if (last && last.p.distanceTo(point) < 0.2) return;
    h.push({ p: point.clone(), t: st.time, epoch: st.epoch }); if (h.length > 70) h.shift();
  }
  function setSegment(mesh, index, a, b, width, lift) {
    dir.subVectors(b, a); const len = dir.length(); if (len < 0.001) return false; dir.multiplyScalar(1 / len);
    side.crossVectors(dir, up).normalize(); normal.crossVectors(side, dir).normalize();
    m4.makeBasis(side.clone().multiplyScalar(width), normal, dir.clone().multiplyScalar(len * 1.04)); pos.copy(a).add(b).multiplyScalar(0.5); pos.addScaledVector(normal, lift);
    m4.setPosition(pos); mesh.setMatrixAt(index, m4); return true;
  }

  return {
    root, smokePool,
    update(dt, time, karts, { rain = false } = {}) {
      let ti = [0, 0, 0, 0], hi = 0, si = 0, mi = 0;
      for (const k of karts) {
        let st = states.get(k); if (!st) { st = { time: 0, epoch: 0, emit: 0, smoke: 0, wheels: [[], []], was: false, grounded: true }; states.set(k, st); }
        st.time += dt; const d = k.rig.dim, sin = Math.sin(k.yaw), cos = Math.cos(k.yaw);
        const drifting = k.drift.active && k.grounded !== false && k.speed > 6;
        const wet = rain && k.grounded && k.speed > 10;
        if (drifting !== st.was) { st.epoch++; st.was = drifting; }
        const wheelX = [-(d.rearHalfTrack || d.halfTrack), d.rearHalfTrack || d.halfTrack], wheelZ = d.rearZ;
        for (let w = 0; w < 2; w++) {
          const x = k.pos.x + cos * wheelX[w] + sin * wheelZ, z = k.pos.z - sin * wheelX[w] + cos * wheelZ, y = groundAt(x, z, k);
          if (drifting || wet) addPoint(k, st, w, new THREE.Vector3(x, y, z));
          const hist = st.wheels[w];
          while (hist.length && st.time - hist[0].t > TRAIL_LIFE) hist.shift();
          for (let n = 0; n < hist.length - 1; n++) {
            const a = hist[n], b = hist[n + 1]; if (a.epoch !== b.epoch) continue;
            const age = (st.time - a.t) / TRAIL_LIFE, fade = Math.pow(Math.max(1 - age, 0.0001), 1.4), pulse = 1 + 0.34 * Math.cos(age * 14 - st.time * 22);
            const tier = Math.max(0, k.drift.tier);
            const outer = new THREE.Vector3().copy(a.p).addScaledVector(side.set(cos, 0, -sin), (w ? 1 : -1) * 0.17);
            const outerB = new THREE.Vector3().copy(b.p).addScaledVector(side, (w ? 1 : -1) * 0.17);
            if (ti[0] < MAX_SEG * 2 && setSegment(trails[0].mesh, ti[0], a.p, b.p, trails[0].width * (0.35 + 0.65 * fade), trails[0].lift)) ti[0]++;
            if (drifting && ti[1] < MAX_SEG * 2 && setSegment(trails[1].mesh, ti[1], a.p, b.p, trails[1].width * fade * pulse, trails[1].lift)) ti[1]++;
            if (drifting && ti[2] < MAX_SEG * 2 && setSegment(trails[2].mesh, ti[2], a.p, b.p, trails[2].width * fade, trails[2].lift)) ti[2]++;
            if (drifting && ti[3] < MAX_SEG * 2 && setSegment(trails[3].mesh, ti[3], outer, outerB, trails[3].width * fade, trails[3].lift + 0.07 * Math.sin(n * 0.7))) ti[3]++;
          }
          if ((drifting || wet) && hi < 2) { dummy.position.set(x, y + 0.014, z); dummy.rotation.set(0, k.yaw, 0); dummy.scale.set(0.9, 1, 1.25); dummy.updateMatrix(); halos.setMatrixAt(hi++, dummy.matrix); }
        }
        const tier = Math.max(0, k.drift.tier);
        trails[1].mesh.material.color.set(TIER_PRIMARY[tier]); trails[3].mesh.material.color.set(TIER_ACCENT[tier]); haloMat.uniforms.uColor.value.set(TIER_PRIMARY[tier]); haloMat.uniforms.uPower.value = drifting ? 0.34 + tier * 0.1 : wet ? 0.16 : 0;
        // 漂移扇形水花与胎烟：方向随横滑侧改变，水雾更轻更白。
        if (drifting || wet) {
          st.emit += dt * (drifting ? [22, 34, 48][tier] : 16); st.smoke += dt * (drifting ? 15 : 10);
          const out = k.drift.dir || (k.vL > 0 ? -1 : 1);
          while (st.emit >= 1) { st.emit -= 1; const w = Math.random() < 0.5 ? 0 : 1, x = k.pos.x + cos * wheelX[w] + sin * wheelZ, z = k.pos.z - sin * wheelX[w] + cos * wheelZ, y = groundAt(x, z, k); emitSpark(k, x, y + 0.06, z, k.vx * 0.25 + cos * out * (2 + Math.random() * 4), 1.4 + Math.random() * 2.8, k.vz * 0.25 - sin * out * (2 + Math.random() * 4), tier); }
          while (st.smoke >= 1) { st.smoke -= 1; const w = Math.random() < 0.5 ? 0 : 1, x = k.pos.x + cos * wheelX[w] + sin * wheelZ, z = k.pos.z - sin * wheelX[w] + cos * wheelZ, y = groundAt(x, z, k); emitSmoke(k, x, y + 0.18, z, k.vx * 0.12 + cos * out * (0.8 + Math.random()), 0.5 + Math.random() * 0.7, k.vz * 0.12 - sin * out * (0.8 + Math.random()), 0.55 + Math.random() * 0.35, wet && !drifting ? 1 : 0); }
        }
        // 落地青白水雾激波由总控触发，这里只负责近地飞溅。
        if (k.grounded && !st.grounded && k.speed > 8) for (let n = 0; n < 9; n++) { const a = n / 9 * Math.PI * 2; emitSmoke(k, k.pos.x + Math.cos(a) * 0.7, k.pos.y + 0.16, k.pos.z + Math.sin(a) * 0.7, Math.cos(a) * 3.4, 0.8, Math.sin(a) * 3.4, 0.5, 1); }
        st.grounded = k.grounded;
      }
      trails.forEach((t, i) => { t.mesh.count = ti[i]; t.mesh.instanceMatrix.needsUpdate = true; }); halos.count = hi; halos.instanceMatrix.needsUpdate = true;
      for (const p of sparkPool) {
        if (p.life <= 0) continue; p.life -= dt; p.v.y -= 17 * dt; p.p.addScaledVector(p.v, dt);
        if (p.p.y < p.ground + 0.03 && p.v.y < 0) { p.p.y = p.ground + 0.03; p.v.y *= -0.45; p.v.x *= 0.72; p.v.z *= 0.72; }
        if (p.life <= 0 || si >= 90) continue;
        dummy.position.copy(p.p); dummy.lookAt(pos.copy(p.p).add(p.v)); const s = Math.max(0.15, p.life / p.max); dummy.scale.set(s, s, 0.5 + p.v.length() * 0.07); dummy.updateMatrix(); sparks.setMatrixAt(si, dummy.matrix); sparks.setColorAt(si, p.color); si++;
      }
      sparks.count = si; sparks.instanceMatrix.needsUpdate = true; if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
      for (const p of smokePool) {
        if (p.life <= 0) continue; p.life -= dt; p.p.addScaledVector(p.v, dt); p.v.multiplyScalar(Math.exp(-dt * 1.7)); p.v.y += dt * 0.35; p.size += p.grow * dt;
        if (p.life <= 0 || mi >= smokeN) continue;
        dummy.position.copy(p.p); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(p.size * (0.65 + 0.6 * (1 - p.life / p.max))); dummy.updateMatrix(); smoke.setMatrixAt(mi, dummy.matrix); groundAttr.array[mi] = p.ground; kindAttr.array[mi] = p.kind; mi++;
      }
      smoke.count = mi; smoke.instanceMatrix.needsUpdate = true; groundAttr.needsUpdate = true; kindAttr.needsUpdate = true; smoke.material.uniforms.uTime.value = time;
    },
    reset() { states.clear(); smokePool.forEach((p) => { p.life = 0; }); sparkPool.forEach((p) => { p.life = 0; }); trails.forEach((t) => { t.mesh.count = 0; }); halos.count = 0; sparks.count = 0; smoke.count = 0; },
  };
}
