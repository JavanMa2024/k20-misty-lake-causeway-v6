import * as THREE from 'three';

const CONE_VERT = /* glsl */`
  varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorldPos;
  void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWorldPos = wp.xyz; vNormalW = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * wp; }
`;
const CONE_FRAG = /* glsl */`
  uniform vec3 uColor; uniform float uIntensity; uniform float uFogBoost; uniform float uFloorY;
  varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorldPos;
  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndv = abs(dot(normalize(vNormalW), viewDir));
    float edgeSoft = pow(max(ndv, 0.0001), 1.35);
    float along = smoothstep(0.0, 0.85, vUv.y) * (1.0 - smoothstep(0.96, 1.0, vUv.y));
    float floorFade = smoothstep(uFloorY + 0.02, uFloorY + 0.30, vWorldPos.y);
    float alpha = edgeSoft * along * floorFade * uIntensity * mix(0.32, 0.62, uFogBoost);
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uColor * (1.15 + 0.65 * vUv.y), alpha);
  }
`;
const POOL_VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }';
const POOL_FRAG = /* glsl */`
  uniform vec3 uColor; uniform float uIntensity; varying vec2 vUv;
  void main() {
    float fwd = 1.0 - vUv.y; float halfSpread = mix(0.24, 0.49, fwd);
    float lobeL = abs((vUv.x - 0.36) / max(halfSpread * 0.72, 0.0001)); float lobeR = abs((vUv.x - 0.64) / max(halfSpread * 0.72, 0.0001));
    float latMask = max(pow(max(1.0 - smoothstep(0.0, 1.0, lobeL), 0.0001), 1.5), pow(max(1.0 - smoothstep(0.0, 1.0, lobeR), 0.0001), 1.5));
    float fwdMask = smoothstep(0.0, 0.14, fwd) * pow(max(1.0 - smoothstep(0.18, 1.0, fwd), 0.0001), 1.45);
    float alpha = latMask * fwdMask * uIntensity * 0.56; if (alpha < 0.003) discard;
    gl_FragColor = vec4(uColor * (1.25 - 0.25 * fwd), alpha);
  }
`;

export function attachKartLights(rig, opts = {}) {
  const isPlayer = !!opts.isPlayer, dim = rig.dim || {};
  const halfW = Math.max(0.45, Number(dim.bodyHalfW || 0.62)), frontZ = Number(dim.frontBumperZ ?? dim.halfLen ?? 1.25), rearZ = Number(dim.rearBumperZ ?? -(dim.halfLen || 1.25)), wheelR = Number(dim.wheelRadius || 0.26);
  const headColor = new THREE.Color(opts.headlightColor || '#fff0b5'), tailColor = new THREE.Color(opts.taillightColor || '#ff2a3f');
  const group = new THREE.Group(); group.name = 'vfx-kart-lights'; (rig.bodyGroup || rig.pivot || rig.root).add(group);
  const coneLen = isPlayer ? 10.5 : 7.0, coneGeo = new THREE.CylinderGeometry(0.11, isPlayer ? 1.55 : 1.12, coneLen, 18, 1, true);
  coneGeo.rotateX(-Math.PI / 2); coneGeo.translate(0, 0, coneLen * 0.5);
  const coneMat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: headColor.clone() }, uIntensity: { value: 0 }, uFogBoost: { value: 0 }, uFloorY: { value: 0 } }, vertexShader: CONE_VERT, fragmentShader: CONE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const bulbMat = new THREE.MeshBasicMaterial({ color: headColor.clone().multiplyScalar(1.4), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const bulbGeo = new THREE.SphereGeometry(0.085, 10, 8), cones = [];
  for (const [sx, tag] of [[-1, 'l'], [1, 'r']]) {
    const x = sx * halfW * 0.56, y = wheelR + 0.28;
    const bulb = new THREE.Mesh(bulbGeo, bulbMat); bulb.name = `headlight-glow-${tag}`; bulb.position.set(x, y, frontZ + 0.03); group.add(bulb);
    const cone = new THREE.Mesh(coneGeo, coneMat); cone.name = `headlight-cone-${tag}`; cone.position.set(x, y, frontZ + 0.05); cone.rotation.x = 0.035; cone.frustumCulled = false; group.add(cone); cones.push(cone);
  }
  const poolGeo = new THREE.PlaneGeometry(isPlayer ? 5.2 : 3.4, isPlayer ? 11.5 : 7.0); poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: headColor.clone() }, uIntensity: { value: 0 } }, vertexShader: POOL_VERT, fragmentShader: POOL_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
  const pool = new THREE.Mesh(poolGeo, poolMat); pool.name = 'headlight-pool-glow'; pool.position.set(0, 0.06, frontZ + (isPlayer ? 5.8 : 3.6)); pool.frustumCulled = false; (rig.root || group).add(pool);
  let spot = null;
  if (isPlayer) {
    spot = new THREE.SpotLight(headColor, 0, 56, 0.68, 0.68, 1.25); spot.castShadow = false; spot.name = 'player-headlight-spot'; spot.visible = true; spot.position.set(0, wheelR + 0.55, frontZ + 0.15);
    const target = new THREE.Object3D(); target.position.set(0, 0, frontZ + 20); group.add(target); spot.target = target; group.add(spot);
  }
  const tailGeo = new THREE.BoxGeometry(0.24, 0.085, 0.06), tailMat = new THREE.MeshBasicMaterial({ color: tailColor.clone(), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), tails = [];
  for (const [sx, tag] of [[-1, 'l'], [1, 'r']]) { const t = new THREE.Mesh(tailGeo, tailMat); t.name = `taillight-glow-${tag}`; t.position.set(sx * halfW * 0.54, wheelR + 0.30, rearZ - 0.03); group.add(t); tails.push(t); }
  const MOOD_LEVEL = { day: 0, sunset: 0.52, rain: 1, night: 0.96 }; let cur = 0;
  return {
    group, spot,
    update(dt, { mood = 'day', inTunnel = false, braking = false, drifting = false, floorY = 0 } = {}) {
      const base = MOOD_LEVEL[mood] ?? 0.2, target = inTunnel ? Math.max(base, 1) : base; cur += (target - cur) * Math.min(1, dt * 6);
      coneMat.uniforms.uIntensity.value = cur; coneMat.uniforms.uFogBoost.value = mood === 'rain' || inTunnel ? 1 : 0.15; coneMat.uniforms.uFloorY.value = floorY; poolMat.uniforms.uIntensity.value = cur; bulbMat.opacity = 0.25 + 0.75 * cur;
      for (const c of cones) c.visible = cur > 0.06; pool.visible = cur > 0.08; if (spot) spot.intensity = cur * (mood === 'rain' ? 88 : 68);
      const hot = braking || drifting, mul = hot ? 2.15 : 0.45 + 0.55 * cur; tailMat.color.copy(tailColor).multiplyScalar(mul); tailMat.opacity = hot ? 0.98 : 0.35 + 0.55 * cur;
      for (const t of tails) t.scale.set(hot ? 1.38 : 1, hot ? 1.38 : 1, 1);
    },
  };
}
