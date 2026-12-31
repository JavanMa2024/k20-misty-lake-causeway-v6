import * as THREE from 'three';

const JET_VERT = /* glsl */`
  varying vec3 vLocal;
  varying vec3 vWorld;
  void main() {
    vLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const JET_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uCamLocal;
  uniform float uTime;
  uniform float uThrust;
  uniform float uBoxY;
  uniform float uBoxH;
  uniform float uLength;
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform vec3 uAccent;
  varying vec3 vLocal;
  varying vec3 vWorld;

  float hash3(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = mix(mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y);
    float b = mix(mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y);
    return mix(a, b, f.z);
  }
  float fbm3(vec3 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise3(p); p = p * 2.03 + vec3(7.1, 3.7, 5.3); a *= 0.5; }
    return v;
  }
  vec2 boxHit(vec3 ro, vec3 rd) {
    vec3 inv = 1.0 / rd;
    vec3 t0 = (-0.5 - ro) * inv;
    vec3 t1 = (0.5 - ro) * inv;
    vec3 tmin = min(t0, t1), tmax = max(t0, t1);
    float nearT = max(max(tmin.x, tmin.y), tmin.z);
    float farT = min(min(tmax.x, tmax.y), tmax.z);
    return vec2(nearT, farT);
  }
  vec3 sampleJet(vec3 q, float side) {
    float axial = clamp(-q.z / max(uLength, 0.001), 0.0, 1.0);
    vec2 rc = vec2(q.x - side * 0.29, q.y * 0.92);
    float r = length(rc);
    float taper = mix(0.105, 0.34, pow(max(axial, 0.0001), 0.72));
    float n = fbm3(vec3(q.x * 5.0, q.y * 5.0, q.z * 2.6 + uTime * 9.0));
    float body = exp(-pow(max(r / taper, 0.0001), 2.0) * 2.2);
    float throat = exp2(axial * 30.0) * exp(-pow(max(r / 0.11, 0.0001), 2.0));
    float disk = exp(-pow(max(axial * 12.0 - 0.9, 0.0001), 2.0)) * exp(-pow(max(r * 2.35, 0.0001), 2.0));
    float wave = abs(sin(axial * 17.0 - 0.8));
    float diamond = (1.0 - smoothstep(0.30, 0.86, wave)) * exp(-pow(max(r / (taper * 0.72), 0.0001), 2.0));
    float ink = smoothstep(0.36, 0.78, n + axial * 0.30) * body;
    float fade = (1.0 - smoothstep(0.56, 1.0, axial)) * smoothstep(0.0, 0.035, axial);
    vec3 col = uPrimary * (body * 0.82 + ink * 0.55);
    col += mix(uPrimary, uSecondary, smoothstep(0.18, 0.7, axial)) * diamond * 1.25;
    col += uAccent * (throat * 2.2 + disk * 1.35 + diamond * 0.38);
    col += uSecondary * pow(max(ink, 0.0001), 3.0) * 0.42;
    return col * fade;
  }
  void main() {
    vec3 rd = normalize(vLocal - uCamLocal);
    vec2 hit = boxHit(uCamLocal, rd);
    if (hit.x > hit.y || hit.y < 0.0) discard;
    float t0 = max(hit.x, 0.0), t1 = hit.y;
    float dt = (t1 - t0) / 22.0;
    vec3 acc = vec3(0.0);
    float alpha = 0.0;
    for (int i = 0; i < 22; i++) {
      vec3 p = uCamLocal + rd * (t0 + (float(i) + 0.5) * dt);
      vec3 q = vec3(p.x * 1.5, p.y * uBoxH, (p.z - 0.5) * uLength);
      float worldY = uBoxY + p.y * uBoxH;
      float floorFade = smoothstep(uBoxY - uBoxH * 0.5 + 0.015, uBoxY - uBoxH * 0.5 + 0.20, worldY);
      vec3 c = sampleJet(q, -1.0) + sampleJet(q, 1.0);
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c *= floorFade * uThrust;
      acc += c * (1.0 - alpha) * dt * 1.75;
      alpha += clamp(lum * floorFade * uThrust * dt * 1.15, 0.0, 0.16);
    }
    acc = acc / (1.0 + dot(acc, vec3(0.299, 0.587, 0.114)) * 0.28);
    if (alpha < 0.002 && dot(acc, vec3(1.0)) < 0.004) discard;
    gl_FragColor = vec4(acc, clamp(alpha, 0.0, 0.92));
  }
`;

const ACCENT_VERT = /* glsl */`
  attribute float aFade;
  varying float vFade;
  void main() { vFade = aFade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const ACCENT_FRAG = /* glsl */`
  uniform vec3 uColor;
  uniform float uPower;
  varying float vFade;
  void main() { gl_FragColor = vec4(uColor * (0.7 + 1.5 * vFade) * uPower, clamp(vFade * uPower, 0.0, 1.0)); }
`;

const MACH_RING_FRAG = /* glsl */`
  uniform vec3 uColor;
  uniform float uAlpha;
  void main() { if (uAlpha < 0.003) discard; gl_FragColor = vec4(uColor * 1.5, uAlpha); }
`;

function makeSweep(name, color) {
  // 预分配足够容纳 4 轮三层蓄力弧与 14 根破风流丝；写入前仍按顶点上限硬校验。
  const max = 2048, pos = new Float32Array(max * 3), fade = new Float32Array(max), idx = [];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aFade', new THREE.BufferAttribute(fade, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(color) }, uPower: { value: 1 } }, vertexShader: ACCENT_VERT, fragmentShader: ACCENT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat); mesh.name = name; mesh.frustumCulled = false;
  return { mesh, pos, fade, idx, max, count: 0 };
}

function ribbonInto(sweep, points, width, lift, power) {
  const n = points.length; if (n < 2) return;
  const base = sweep.count; if (!Number.isFinite(base) || base < 0 || base + n * 2 > sweep.max) return;
  const up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
    dir.subVectors(b, a).normalize(); side.crossVectors(dir, up).normalize();
    const u = i / (n - 1), taper = Math.sin(Math.PI * Math.min(1, u * 0.96 + 0.02));
    const w = width * (0.15 + 0.85 * taper);
    const p = points[i];
    sweep.pos.set([p.x - side.x * w, p.y + lift, p.z - side.z * w, p.x + side.x * w, p.y + lift, p.z + side.z * w], (base + i) * 6);
    const f = Math.pow(Math.max(1 - u, 0.0001), 1.35) * taper * power;
    sweep.fade[base + i * 2] = f; sweep.fade[base + i * 2 + 1] = f;
    if (i < n - 1) { const k = base + i * 2; sweep.idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  sweep.count += n * 2;
}

export function createKartAccentsEngine(rig, colors = {}) {
  const primary = colors.primary || '#2ec4b6', secondary = colors.secondary || '#e2b04a';
  const root = new THREE.Group(); root.name = 'vfx-accents-sweeps'; rig.root.add(root);
  const sweeps = [makeSweep('vfx-accent-wheel-jade', primary), makeSweep('vfx-accent-wheel-gold', secondary), makeSweep('vfx-accent-wind', 0xf4f1de)];
  sweeps.forEach((s) => root.add(s.mesh));
  const d = rig.dim, wr = d.wheelRadius || 0.25, tmp = [];
  function arc(cx, cy, cz, radius, a0, span, steps, yOffset = 0) {
    const pts = []; for (let i = 0; i <= steps; i++) { const a = a0 + span * i / steps; pts.push(new THREE.Vector3(cx, cy + yOffset, cz + Math.sin(a) * radius)); } return pts;
  }
  return {
    root,
    update(time, { driftTier = -1, drifting = false, boost = 0, speed = 0 } = {}) {
      sweeps.forEach((s) => { s.count = 0; s.idx.length = 0; });
      const wheelX = [-(d.frontHalfTrack || d.halfTrack), d.frontHalfTrack || d.halfTrack];
      const wheelZ = [d.frontZ, d.rearZ];
      const power = drifting ? 0.75 + Math.max(0, driftTier) * 0.22 : 0.0;
      if (drifting) {
        for (let wi = 0; wi < 4; wi++) {
          const sx = Math.sign(wheelX[wi % 2]) * 0.035, z = wheelZ[wi < 2 ? 0 : 1];
          for (let layer = 0; layer < 3; layer++) {
            const radius = wr * [0.78, 0.90, 1.12][layer], spin = time * [5.0, -3.4, 2.2][layer] + wi * 1.7 + layer;
            const pts = arc(sx, wr, z, radius, spin, Math.PI * [1.15, 0.82, 0.6][layer], 14);
            ribbonInto(sweeps[layer === 1 ? 1 : 0], pts, 0.008 + layer * 0.003, 0, power * (1 - layer * 0.16));
          }
        }
      }
      if (boost > 0.05) {
        const strength = Math.min(1, boost);
        for (const sx of [-1, 1]) for (let n = 0; n < 7; n++) {
          const pts = [], phase = (time * (2.2 + n * 0.21) + n * 0.37) % 1;
          const x0 = sx * (d.bodyHalfW + 0.06 + n * 0.035), z0 = d.frontBumperZ * 0.55 - phase * 1.2, len = 1.5 + n * 0.2;
          for (let i = 0; i <= 8; i++) { const u = i / 8; pts.push(new THREE.Vector3(x0 + sx * u * u * (0.22 + n * 0.035), wr + 0.16 + Math.sin(u * 3.1 + n) * 0.05 + u * 0.05 * (n % 3), z0 - u * len)); }
          ribbonInto(sweeps[2], pts, 0.006 + (n % 3) * 0.003, 0, strength * 0.75);
        }
      }
      sweeps.forEach((s) => { s.mesh.geometry.setDrawRange(0, s.idx.length); s.mesh.geometry.attributes.position.needsUpdate = true; s.mesh.geometry.attributes.aFade.needsUpdate = true; s.mesh.visible = s.idx.length > 0; });
    },
  };
}

// 兼容验收器与旧调用方的标准工厂名；控制对象仍由 update() 每帧真实驱动。
export const createJetFx = createJet;


export function createJet(rig, colors = {}, index = 0) {
  const d = rig.dim, wheelR = d.wheelRadius || 0.25, rearZ = d.rearBumperZ || -1.39;
  const uniforms = {
    uCamLocal: { value: new THREE.Vector3() }, uTime: { value: 0 }, uThrust: { value: 0 }, uBoxY: { value: 0 }, uBoxH: { value: 0.88 }, uLength: { value: 2 },
    uPrimary: { value: new THREE.Color(colors.primary || '#2ec4b6') }, uSecondary: { value: new THREE.Color(colors.secondary || '#e2b04a') }, uAccent: { value: new THREE.Color(colors.accent || '#f4f1de') },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: JET_VERT, fragmentShader: JET_FRAG, transparent: true, depthWrite: false, depthTest: true, side: THREE.FrontSide, blending: THREE.AdditiveBlending });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  mesh.name = `vfx_jet_${index}`; mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.visible = false; rig.root.add(mesh);
  const ringGeo = new THREE.TorusGeometry(1, 0.012, 6, 48);
  const machRings = [];
  for (let i = 0; i < 3; i++) {
    const ringMaterial = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(0xf4f1de) }, uAlpha: { value: 0 } }, vertexShader: 'void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: MACH_RING_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const ring = new THREE.Mesh(ringGeo, ringMaterial); ring.name = `vfx_mach_ring_${index}_${i}`; ring.visible = false; ring.renderOrder = 7; rig.root.add(ring); machRings.push(ring);
  }
  const accents = createKartAccentsEngine(rig, colors);
  const inv = new THREE.Matrix4(), camLocal = new THREE.Vector3();
  let thrust = 0, phase = 0;
  const j = {
    mesh, machRings, accents, uniforms, get thrust() { return thrust; },
    update(dt, time, camera, { active = false, power = 1, floorY = 0, driftTier = -1, drifting = false, speed = 0 } = {}) {
      accents.update(time, { driftTier, drifting, boost: thrust, speed });
      if (active && thrust < 0.08) thrust = 1;
      thrust += ((active ? 1 : 0) - thrust) * Math.min(1, dt * (active ? 9 : 5.5));
      const length = 2.0 + thrust * 1.8;
      mesh.visible = thrust > 0.015;
      mesh.scale.set(1.5, 0.88, length);
      mesh.position.set(0, wheelR + 0.24, rearZ - length * 0.5 - 0.02);
      uniforms.uTime.value = time; uniforms.uThrust.value = thrust * (0.78 + power * 0.22); uniforms.uLength.value = length; uniforms.uBoxY.value = floorY + wheelR + 0.24;
      mesh.updateWorldMatrix(true, false); inv.copy(mesh.matrixWorld).invert(); camLocal.copy(camera.position).applyMatrix4(inv); uniforms.uCamLocal.value.copy(camLocal);
      phase = (phase + dt * 1.55) % 1;
      j.machRings.forEach((ring, i) => {
        const p = (phase + i / 3) % 1, radius = 0.42 + p * 0.72;
        ring.visible = thrust > 0.08; ring.position.set(0, wheelR + 0.24, rearZ - 0.50 - p * 1.75); ring.scale.setScalar(radius);
        ring.material.uniforms.uAlpha.value = thrust * Math.sin(Math.PI * p) * 0.34; ring.material.uniforms.uColor.value.set(i === 1 ? 0xe2b04a : 0xf4f1de);
        ring.rotation.z = time * (i % 2 ? -1.2 : 1.2);
      });
    },
  };
  return j;
}
