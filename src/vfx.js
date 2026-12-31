import * as THREE from 'three';
import { createJet } from './vfx_jet.js';
import { createDriftSystem } from './vfx_drift.js';
import { attachKartLights } from './vfx_lights.js';

const LINE_VERT = /* glsl */`
  attribute vec4 aSeed;
  uniform float uTime; uniform float uPower; uniform float uImpact; uniform float uAspect;
  varying float vAlong; varying float vKind; varying float vAlpha;
  void main() {
    float kind = aSeed.w; vKind = kind; vAlong = position.x;
    float phase = fract(uTime * (1.15 + aSeed.y * 1.9) + aSeed.z);
    float r0 = mix(0.36, 0.58, fract(aSeed.x * 7.31));
    float start = mix(r0, 1.42, phase);
    float len = mix(0.045, 0.17, aSeed.y) * (1.0 + uImpact * 1.6) * (0.35 + phase);
    float ang = aSeed.x * 6.2831853;
    vec2 dir = vec2(cos(ang), sin(ang)); vec2 nrm = vec2(-dir.y, dir.x);
    float width = (kind < 0.5 ? 0.0016 : kind < 1.5 ? 0.0052 : 0.0024) * (1.0 + uImpact * 0.7);
    vec2 p = vec2(0.5, 0.52) + dir * (start + position.x * len) * vec2(1.0, 1.0 / max(uAspect, 0.001));
    p += nrm * position.y * width * (1.0 - position.x) * vec2(1.0, uAspect);
    vAlpha = smoothstep(0.0, 0.12, phase) * (1.0 - smoothstep(0.78, 1.0, phase)) * uPower;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }
`;
const LINE_FRAG = /* glsl */`
  uniform vec3 uPrimary; uniform vec3 uSecondary; uniform vec3 uAccent; varying float vAlong; varying float vKind; varying float vAlpha;
  void main() {
    vec3 col = vKind < 0.5 ? uAccent : vKind < 1.5 ? mix(uPrimary, uAccent, pow(max(1.0 - vAlong, 0.0001), 2.0)) : mix(uSecondary, uPrimary, vAlong);
    float a = vAlpha * (1.0 - vAlong) * (vKind < 1.5 ? 0.82 : 0.58); if (a < 0.003) discard; gl_FragColor = vec4(col * 1.5, a);
  }
`;
const BURST_VERT = /* glsl */`
  attribute float aLayer; attribute float aLife; varying float vLife; varying float vLayer; varying float vViewZ;
  void main() { vLife = aLife; vLayer = aLayer; vec4 mv = modelViewMatrix * vec4(position, 1.0); vViewZ = -mv.z; gl_PointSize = min((0.09 + aLayer * 0.03) * 420.0 / max(-mv.z, 1.0), 24.0); gl_Position = projectionMatrix * mv; }
`;
const BURST_FRAG = /* glsl */`
  uniform vec3 uPrimary; uniform vec3 uSecondary; varying float vLife; varying float vLayer; varying float vViewZ;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q); float star = max(0.0, 1.0 - r) + max(0.0, 1.0 - abs(q.x) * 5.0) * max(0.0, 1.0 - abs(q.y)) + max(0.0, 1.0 - abs(q.y) * 5.0) * max(0.0, 1.0 - abs(q.x));
    float nearFade = smoothstep(2.2, 4.8, vViewZ); float a = star * vLife * nearFade; if (a < 0.01) discard;
    gl_FragColor = vec4(mix(uPrimary, uSecondary, vLayer) * 1.6, a);
  }
`;
const RING_VERT = /* glsl */`varying vec2 vUv; varying float vWorldY; void main(){ vUv=uv; vec4 wp=modelMatrix*vec4(position,1.0); vWorldY=wp.y; gl_Position=projectionMatrix*viewMatrix*wp; }`;
const RING_FRAG = /* glsl */`
  uniform vec3 uColor; uniform float uAlpha; uniform float uFloorY; varying vec2 vUv; varying float vWorldY;
  void main() { vec2 q=vUv*2.0-1.0; float r=length(q); float ring=smoothstep(0.58,0.80,r)*(1.0-smoothstep(0.86,1.0,r)); float mist=pow(max(1.0-r,0.0001),2.0)*0.22; float floorFade=smoothstep(uFloorY+0.02,uFloorY+0.28,vWorldY); float a=(ring+mist)*uAlpha*floorFade; if(a<0.003)discard; gl_FragColor=vec4(uColor*1.35,a); }
`;
const SHIELD_VERT = /* glsl */`varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); vP=position; gl_Position=projectionMatrix*mv; }`;
const SHIELD_FRAG = /* glsl */`
  uniform float uTime; uniform float uHit; uniform float uFade; uniform vec3 uColor; uniform vec3 uGold; varying vec3 vN; varying vec3 vV; varying vec3 vP;
  void main() {
    float fres=pow(max(1.0-abs(dot(normalize(vN),normalize(vV))),0.0001),2.2);
    float wave=0.5+0.5*sin(vP.y*9.0-uTime*5.0); vec2 h=vP.xz*7.0; float hex=max(abs(sin(h.x)),abs(sin(h.y*0.866+h.x*0.5))); float grid=smoothstep(0.93,1.0,hex)*fres;
    float ripple=pow(max(0.5+0.5*sin(length(vP.xz)*18.0-uTime*16.0),0.0001),8.0)*uHit;
    float a=(fres*(0.42+0.28*wave)+grid*0.5+ripple*0.7)*uFade; if(a<0.004)discard; gl_FragColor=vec4(mix(uColor,uGold,ripple)*1.35,a);
  }
`;

export function createVfx(scene, camera, world, atmosphere) {
  const root = new THREE.Group(); root.name = 'vfx_root'; scene.add(root);
  const colors = { primary: '#2ec4b6', secondary: '#e2b04a', accent: '#f4f1de' };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || false;
  // 92 条三层动态速度线：细针 / 主题刀锋 / 鎏金荷瓣流丝。
  const quad = new THREE.InstancedBufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3)); quad.setIndex([0, 1, 2, 1, 3, 2]);
  const seeds = new Float32Array(92 * 4); for (let i = 0; i < 92; i++) seeds.set([(i + Math.random() * 0.8) / 92, Math.random(), Math.random(), i % 3 === 0 ? 1 : i % 3 === 1 ? 0 : 2], i * 4);
  quad.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4)); quad.instanceCount = 92;
  const lineMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uImpact: { value: 0 }, uAspect: { value: 1 }, uPrimary: { value: new THREE.Color(colors.primary) }, uSecondary: { value: new THREE.Color(colors.secondary) }, uAccent: { value: new THREE.Color(colors.accent) } }, vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const speedLines = new THREE.Mesh(quad, lineMat); speedLines.name = 'vfx_speed_lines_92'; speedLines.frustumCulled = false; speedLines.renderOrder = 50; speedLines.visible = false; root.add(speedLines);

  const burstN = 72, bp = new Float32Array(burstN * 3), bl = new Float32Array(burstN), blife = new Float32Array(burstN), bvel = Array.from({ length: burstN }, () => new THREE.Vector3());
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(bp, 3).setUsage(THREE.DynamicDrawUsage)); bg.setAttribute('aLayer', new THREE.BufferAttribute(bl, 1)); bg.setAttribute('aLife', new THREE.BufferAttribute(blife, 1).setUsage(THREE.DynamicDrawUsage));
  const burst = new THREE.Points(bg, new THREE.ShaderMaterial({ uniforms: { uPrimary: { value: new THREE.Color(colors.primary) }, uSecondary: { value: new THREE.Color(colors.secondary) } }, vertexShader: BURST_VERT, fragmentShader: BURST_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  burst.name = 'vfx_item_burst'; burst.frustumCulled = false; root.add(burst); let burstCursor = 0;
  function itemBurst(x, y, z, n = 26, speed = 6) {
    for (let i = 0; i < n; i++) { const k = burstCursor; burstCursor = (burstCursor + 1) % burstN; const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2; bp.set([x, y, z], k * 3); bvel[k].set(Math.cos(a) * Math.cos(e) * speed * (0.35 + Math.random()), Math.sin(e) * speed * 0.8 + 1.2, Math.sin(a) * Math.cos(e) * speed * (0.35 + Math.random())); bl[k] = Math.random(); blife[k] = 1; }
    bg.attributes.aLayer.needsUpdate = true;
  }
  const ringGeo = new THREE.PlaneGeometry(2, 2); ringGeo.rotateX(-Math.PI / 2);
  const rings = Array.from({ length: 6 }, (_, i) => { const m = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(0xbff5ec) }, uAlpha: { value: 0 }, uFloorY: { value: 0 } }, vertexShader: RING_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3 })); m.name = `vfx_water_shock_ring_${i}`; m.visible = false; m.frustumCulled = false; root.add(m); return { m, life: 0, max: 1, r0: 1, r1: 5 }; });
  let ringCursor = 0;
  function shockRing(x, y, z, r0 = 1.2, r1 = 5.8, color = 0xbff5ec, life = 0.75) { const r = rings[ringCursor]; ringCursor = (ringCursor + 1) % rings.length; r.life = r.max = life; r.r0 = r0; r.r1 = r1; r.m.position.set(x, y + 0.08, z); r.m.material.uniforms.uFloorY.value = y; r.m.material.uniforms.uColor.value.set(color); r.m.visible = true; }

  const shield = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uHit: { value: 0 }, uFade: { value: 0 }, uColor: { value: new THREE.Color(0x58d6c2) }, uGold: { value: new THREE.Color(0xe2b04a) } }, vertexShader: SHIELD_VERT, fragmentShader: SHIELD_FRAG, transparent: true, depthWrite: false, side: THREE.FrontSide }));
  shield.name = 'vfx_shield'; shield.visible = false; shield.renderOrder = 8; root.add(shield);
  const drift = createDriftSystem(scene, world);
  let race = null, jets = [], lights = [], time = 0, impact = 0, level = 0, wasBoost = false, shieldHit = 0, shieldFade = 0;
  const boxState = new Map(), grounded = new Map();
  const inTunnel = (k) => !!world.tunnelRange && k.s > world.tunnelRange[0] && k.s < world.tunnelRange[1];

  return {
    root, speedLines, shield, itemBurst, shockRing, get level() { return level; }, get impact() { return impact; }, get reduced() { return reduced; },
    attachRace(r) { race = r; jets = r.karts.map((k, i) => createJet(k.rig, colors, i)); lights = r.karts.map((k) => attachKartLights(k.rig, { isPlayer: k.isPlayer })); boxState.clear(); grounded.clear(); r.karts.forEach((k) => grounded.set(k, k.grounded)); wasBoost = false; },
    reset() { drift.reset(); impact = 0; level = 0; wasBoost = false; boxState.clear(); grounded.clear(); burstN && blife.fill(0); rings.forEach((r) => { r.life = 0; r.m.visible = false; }); shield.visible = false; speedLines.visible = false; atmosphere.setSpeedFx(0, false, 0); },
    onEvent(type) { if (type === 'shieldBlock' || type === 'reflect') shieldHit = 1; if (type === 'wall' || type === 'bump' || type === 'hit') { const p = race?.player; if (p) itemBurst(p.pos.x, p.pos.y + 0.5, p.pos.z, 12, 4.5); } },
    update(dt, { mood = 'day', input = {}, active = true } = {}) {
      time += dt; const karts = race?.karts || [];
      const player = race?.player, boosting = !!player && active && player.boostT > 0 && race.state.phase === 'playing';
      if (boosting && !wasBoost) { impact = 1; if (player) shockRing(player.pos.x, player.pos.y, player.pos.z, 0.75, 2.25, 0xe2b04a, 0.5); } wasBoost = boosting;
      impact *= Math.exp(-dt * 3.6); level += ((boosting ? 1 : 0) - level) * Math.min(1, dt * (boosting ? 8 : 4.5));
      if (level < 0.004 && impact < 0.004) { level = 0; impact = 0; }
      atmosphere.setSpeedFx(level, boosting, reduced ? impact * 0.35 : impact);
      lineMat.uniforms.uTime.value = time; lineMat.uniforms.uPower.value = reduced ? level * 0.45 : level; lineMat.uniforms.uImpact.value = impact; lineMat.uniforms.uAspect.value = camera.aspect; speedLines.visible = level > 0.01;
      karts.forEach((k, i) => {
        const launch = active && race.state.phase === 'playing' && k.speed < 10 && k.speed > 1.5 && k.vF > 0 && (k.isPlayer ? input.throttle : true) && k.grounded;
        const realBoost = k.boostT > 0 || (k.boost && k.boost.t > 0);
        jets[i]?.update(dt, time, camera, { active: realBoost || launch, power: realBoost ? 1 : 0.55, floorY: k.pos.y, driftTier: k.drift.tier, drifting: k.drift.active, speed: k.speed });
        lights[i]?.update(dt, { mood, inTunnel: inTunnel(k), braking: k.isPlayer ? !!input.brake : false, drifting: k.drift.active, floorY: k.pos.y });
        if (!grounded.get(k) && k.grounded && k.speed > 7) { shockRing(k.pos.x, k.pos.y, k.pos.z); itemBurst(k.pos.x, k.pos.y + 0.15, k.pos.z, 10, 3.2); }
        grounded.set(k, k.grounded);
      });
      drift.update(dt, time, karts, { rain: mood === 'rain' });
      for (const b of world.itemBoxes) { const was = boxState.get(b); if (was === true && !b.alive) itemBurst(b.x, b.y, b.z, 26, 6); boxState.set(b, b.alive); }
      for (let i = 0; i < burstN; i++) { if (blife[i] <= 0) continue; blife[i] = Math.max(0, blife[i] - dt * 1.9); bvel[i].y -= 7 * dt; bp[i * 3] += bvel[i].x * dt; bp[i * 3 + 1] += bvel[i].y * dt; bp[i * 3 + 2] += bvel[i].z * dt; }
      bg.attributes.position.needsUpdate = true; bg.attributes.aLife.needsUpdate = true;
      rings.forEach((r) => { if (r.life <= 0) return; r.life -= dt; const u = 1 - Math.max(0, r.life / r.max), radius = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(Math.max(1 - u, 0.0001), 2.2)); r.m.scale.setScalar(radius); r.m.material.uniforms.uAlpha.value = Math.pow(Math.max(1 - u, 0.0001), 1.6) * 0.9; if (r.life <= 0) r.m.visible = false; });
      const holder = karts.find((k) => k.shieldT > 0) || null; shieldHit *= Math.exp(-dt * 4); shieldFade += ((holder ? 1 : 0) - shieldFade) * Math.min(1, dt * 7);
      shield.visible = !!holder || shieldFade > 0.02;
      if (shield.visible && holder) { const d = holder.rig.dim, pulse = holder.shieldT < 1 ? 0.94 + Math.sin(time * 22) * 0.03 : 1; shield.position.set(holder.pos.x, holder.pos.y + 0.62, holder.pos.z); shield.scale.set((d.halfTrack + 0.62) * pulse, 1.08 * pulse, (d.halfLen + 0.62) * pulse); }
      shield.material.uniforms.uTime.value = time; shield.material.uniforms.uHit.value = shieldHit; shield.material.uniforms.uFade.value = shieldFade;
    },
  };
}
