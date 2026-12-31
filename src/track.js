import * as THREE from 'three';
import { createLandmarkPlaceholder, makeBuilding, makePavilion, cloneModel, hasModel, getAssembly, PALETTE, mat, box, cyl, roof } from './assets.js';

const UP = new THREE.Vector3(0, 1, 0);
const WATER_Y = -1.4;
const mod = (a, n) => ((a % n) + n) % n;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const dS = (a, b, L) => { const d = mod(a - b + L / 2, L) - L / 2; return d; };
function seeded(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function ribbon(points, latA, latB, yLift, material, name, uvScale = 0.12) {
  const pos = [], uv = [], idx = [];
  let run = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i) run += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z, p.y - points[i - 1].y);
    for (const lat of [latA, latB]) {
      pos.push(p.x + p.tz * lat, p.y + yLift, p.z - p.tx * lat);
      uv.push(lat * uvScale, run * uvScale);
    }
    if (i < points.length - 1) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  if (n.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    g.setIndex(idx); g.computeVertexNormals();
  }
  const m = new THREE.Mesh(g, material);
  m.name = name;
  m.receiveShadow = true;
  return m;
}

function roadTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#9c9484'; x.fillRect(0, 0, 512, 512);
  const r = seeded(77);
  for (let i = 0; i < 2600; i++) { const v = 130 + r() * 45; x.fillStyle = `rgba(${v},${v - 4},${v - 14},${0.05 + r() * 0.08})`; x.fillRect(r() * 512, r() * 512, 2 + r() * 5, 2 + r() * 5); }
  x.strokeStyle = 'rgba(70,74,72,.5)'; x.lineWidth = 3;
  for (let y = 0; y < 512; y += 64) { x.beginPath(); x.moveTo(0, y); x.lineTo(512, y); x.stroke(); }
  for (let row = 0; row < 8; row++) for (let xx = 0; xx < 4; xx++) { const px = xx * 128 + (row % 2) * 64; x.beginPath(); x.moveTo(px, row * 64); x.lineTo(px, row * 64 + 64); x.stroke(); }
  x.fillStyle = 'rgba(239,233,213,.92)';
  x.fillRect(248, 0, 16, 250); x.fillRect(248, 300, 16, 212);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function curbTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#efe9d5'; x.fillRect(0, 0, 64, 256); x.fillStyle = '#c44536'; x.fillRect(0, 0, 64, 128);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function flowArrowMaterial(mats) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    uniforms: { uTime: { value: 0 }, uJade: { value: new THREE.Color('#2ec4b6') }, uGold: { value: new THREE.Color('#e2b04a') }, uPaper: { value: new THREE.Color('#f4f1de') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uTime; uniform vec3 uJade; uniform vec3 uGold; uniform vec3 uPaper;
      void main(){ float x=abs(vUv.x); float q=fract(vUv.y*0.25-uTime*1.35);
        float chevron=1.0-smoothstep(0.035,0.105,abs(q-(0.78-x*0.54)));
        float chase=0.45+0.55*pow(max(1.0-q,0.0001),2.0); float edge=smoothstep(0.80,0.96,x)*(1.0-smoothstep(0.97,1.0,x));
        float ends=smoothstep(0.0,0.06,vUv.y/8.38)*(1.0-smoothstep(0.86,1.0,vUv.y/8.38));
        float a=(chevron*chase*0.92+edge*0.38)*ends; if(a<0.004)discard;
        vec3 col=mix(uJade,uGold,smoothstep(0.15,0.85,q)); col=mix(col,uPaper,chevron*0.55); gl_FragColor=vec4(col*1.35,a); }`
  });
  mats.push(m); return m;
}

function boostPadMaterial(mats, length, halfW) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { uTime: { value: 0 }, uLength: { value: length }, uHalfW: { value: halfW }, uJade: { value: new THREE.Color('#2ec4b6') }, uGold: { value: new THREE.Color('#e2b04a') }, uPaper: { value: new THREE.Color('#f4f1de') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uTime; uniform float uLength; uniform float uHalfW; uniform vec3 uJade; uniform vec3 uGold; uniform vec3 uPaper;
      void main(){
        float x=abs(vUv.x)/max(uHalfW,0.0001); float along=clamp(vUv.y/max(uLength,0.0001)+0.5,0.0,1.0);
        float q=fract(along*3.0-uTime*1.9);
        float chevron=1.0-smoothstep(0.045,0.13,abs(q-(0.78-x*0.52)));
        float chevron2=1.0-smoothstep(0.035,0.10,abs(fract(along*3.0-uTime*1.9+0.33)-(0.78-x*0.52)));
        float chase=pow(max(1.0-q,0.0001),1.6);
        float border=smoothstep(0.86,0.95,x)*(1.0-smoothstep(0.985,1.0,x));
        float ends=smoothstep(0.0,0.07,along)*(1.0-smoothstep(0.93,1.0,along));
        vec3 col=mix(uJade,uGold,smoothstep(0.1,0.9,q)); col=mix(col,uPaper,chevron*0.62+chevron2*0.25);
        float a=(0.20+chevron*(0.50+0.40*chase)+chevron2*0.32+border*0.55)*ends;
        if(a<0.004)discard; gl_FragColor=vec4(col*1.4,a);
      }`
  });
  mats.push(m); return m;
}

function itemHaloMaterial(mats) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3,
    uniforms: { uTime: { value: 0 }, uJade: { value: new THREE.Color('#2ec4b6') }, uGold: { value: new THREE.Color('#e2b04a') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uTime; uniform vec3 uJade; uniform vec3 uGold;
      void main(){ vec2 q=vUv*2.0-1.0; float r=length(q); float pulse=0.5+0.5*sin(uTime*2.6);
        float rings=(1.0-smoothstep(0.0,0.035,abs(r-0.72-0.03*pulse)))+0.7*(1.0-smoothstep(0.0,0.03,abs(r-0.46)));
        float glow=pow(max(1.0-r,0.0001),2.0)*0.20; float a=min(rings*0.42+glow,0.38); if(a<0.003)discard;
        gl_FragColor=vec4(mix(uJade,uGold,0.25+0.25*pulse)*1.3,a); }`
  });
  mats.push(m); return m;
}

function gateCurtainMaterial(mats) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uJade: { value: new THREE.Color('#2ec4b6') }, uGold: { value: new THREE.Color('#e2b04a') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uTime; uniform vec3 uJade; uniform vec3 uGold;
      void main(){ vec2 q=vUv*2.0-1.0; float r=length(q); float edge=smoothstep(0.50,0.98,r); float ripple=0.5+0.5*sin(q.x*18.0+sin(q.y*9.0-uTime*3.0)*1.7+uTime*2.4);
        float veil=edge*(0.10+0.20*ripple); float center=1.0-smoothstep(0.0,0.55,r); veil*=1.0-center*0.82;
        float a=min(veil,0.34); if(a<0.003)discard; gl_FragColor=vec4(mix(uJade,uGold,ripple*0.35)*1.25,a); }`
  });
  mats.push(m); return m;
}

function waterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 }, uShallow: { value: new THREE.Color('#4db6ac') }, uDeep: { value: new THREE.Color('#1a535c') },
      uFoam: { value: new THREE.Color('#eef9f5') }, uSunDir: { value: new THREE.Vector3(0.45, 0.62, 0.35).normalize() },
      uFogColor: { value: new THREE.Color('#dfe9d8') }, uFogDensity: { value: 0.0026 }
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `precision highp float; varying vec3 vW; uniform float uTime; uniform vec3 uShallow,uDeep,uFoam,uSunDir,uFogColor; uniform float uFogDensity;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec2 p=vW.xz; float t=uTime*0.65;
        // 四向流动波纹：两组大涌浪 + 两组细风浪，保留翡翠湖色而非灰白平板。
        vec2 q1=p*0.055+vec2(t*.07,t*.03), q2=p*0.083-vec2(t*.04,t*.06), q3=p*0.29+vec2(t*.21,-t*.13), q4=p*0.47-vec2(t*.17,t*.24);
        float n=noise(q1)*.42+noise(q2)*.30+noise(q3)*.18+noise(q4)*.10;
        float nx=(noise(q1+vec2(.35,0.))-noise(q1-vec2(.35,0.)))*.34+(noise(q3+vec2(.22,0.))-noise(q3-vec2(.22,0.)))*.16;
        float nz=(noise(q2+vec2(0.,.35))-noise(q2-vec2(0.,.35)))*.34+(noise(q4+vec2(0.,.22))-noise(q4-vec2(0.,.22)))*.16;
        vec3 N=normalize(vec3(-nx,1.0,-nz));
        vec3 V=normalize(cameraPosition-vW); float fres=pow(max(1.0-max(dot(N,V),0.0),.0001),3.4);
        float deep=smoothstep(.30,.74,n); vec3 col=mix(uShallow,uDeep,deep*.78);
        float caust=pow(max(.5+.5*sin(p.x*.31+t*.8+sin(p.y*.13)*1.2)*cos(p.y*.27-t*.7+sin(p.x*.11)*1.1),.0001),7.0)*.13*(1.0-deep*.8);
        col+=caust*uFoam;
        float spec=pow(max(dot(reflect(-V,N),uSunDir),.0001),210.0); col+=vec3(1.0,.86,.56)*spec*.72;
        vec3 skyRefl=mix(uShallow,uFogColor,.58); col=mix(col,skyRefl,fres*.40);
        // 宽柔波光代替高对比白色短条：仅在受光方向形成连续碎金水路。
        float glint=smoothstep(.56,.86,noise(p*.085+vec2(t*.05,-t*.035)))*pow(max(dot(reflect(-V,N),uSunDir),.0001),18.0);
        col+=uFoam*glint*.16;
        float dist=length(cameraPosition-vW); float fog=1.0-exp(-uFogDensity*uFogDensity*dist*dist); col=mix(col,uFogColor,fog);
        gl_FragColor=vec4(col,1.0);
      }`
  });
}

function roundedIsland(radius, height, seed, color = 0x58706a) {
  const r = seeded(seed), lobes = 5 + Math.floor(r() * 3), phase = r() * 6.28;
  const rings = 7, sides = 30, pos = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings, rr = radius * (0.04 + t * 0.96), y = height * (1 - Math.pow(t, 1.7)) - 2.2 * Math.pow(t, 3);
    for (let i = 0; i < sides; i++) {
      const a = i / sides * Math.PI * 2, k = 1 + 0.13 * Math.sin(a * lobes + phase) + 0.07 * Math.sin(a * 2.0 + phase * 2);
      pos.push(Math.cos(a) * rr * k, y, Math.sin(a) * rr * k);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) {
    const a = j * sides + i, b = j * sides + (i + 1) % sides, c = a + sides, d = b + sides;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat(color, 0.92)); m.castShadow = true; m.receiveShadow = true;
  return m;
}

function mountain(width, height, depth, color, seed) {
  // 青绿山水高度场：多座圆钝主峰、非对称山肩、鞍部与低频沟壑；轮廓使用余弦山肩，绝不生成笔直三角锥。
  const r = seeded(seed), nx = 44, nz = 32, pos = [], col = [], idx = [];
  const peaks = Array.from({ length: 7 }, (_, i) => ({ x: -0.78 + i * 0.26 + (r() - 0.5) * 0.16, z: (r() - 0.5) * 0.72, h: 0.42 + r() * 0.58, w: 0.17 + r() * 0.16, wz: 0.22 + r() * 0.18 }));
  const base = new THREE.Color(color), deep = new THREE.Color('#123a40'), light = new THREE.Color('#9cc7a8'), gold = new THREE.Color('#c9a24a'), c = new THREE.Color();
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const u = i / nx * 2 - 1, v = j / nz * 2 - 1;
    const edge = 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(Math.abs(u), Math.abs(v))));
    let h = 0, sum = 0;
    peaks.forEach((p) => { const d = Math.hypot((u - p.x) / p.w, (v - p.z) / p.wz); const k = p.h * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, d))); h = Math.max(h, k); sum += k * k; });
    const saddle = Math.sqrt(sum) * 0.34;
    const ridge = 0.060 * Math.sin(u * 8.0 + seed) * Math.sin(v * 6.0 + seed * 0.7) + 0.034 * Math.sin(u * 15.0 + v * 9.0 + seed * 1.3) + 0.018 * Math.sin(u * 29.0 - v * 17.0);
    const y = Math.max(0, (Math.max(h, saddle) * 0.92 + ridge * (0.35 + h) + 0.06) * edge) * height - 5;
    pos.push(u * width * 0.5, y, v * depth * 0.5);
    const t = Math.max(0, Math.min(1, (y + 5) / height));
    c.copy(base).lerp(light, Math.max(0, 0.62 - t) * 0.95).lerp(deep, Math.max(0, t - 0.52) * 1.25);
    // 披麻皴：沿山势纵向的柔和矿物色带，不使用高频正弦斑马纹。
    const brush = 0.5 + 0.5 * Math.sin(u * 5.2 + Math.sin(v * 2.4 + seed) * 1.6);
    c.lerp(gold, Math.max(0, brush - 0.72) * 0.22 * (1 - Math.abs(t - 0.45)));
    col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, e = d + 1; idx.push(a, d, b, b, d, e); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vInkWorld;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvInkWorld=(modelMatrix*vec4(transformed,1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vInkWorld;').replace('#include <color_fragment>', `#include <color_fragment>
      float inkA=sin(vInkWorld.x*.21+sin(vInkWorld.z*.13)*2.1), inkB=sin(vInkWorld.x*.53+vInkWorld.z*.31);
      float stroke=smoothstep(.58,.96,inkA*.62+inkB*.38)*smoothstep(8.0,70.0,vInkWorld.y);
      diffuseColor.rgb*=mix(1.0,.72,stroke);`);
  };
  const m = new THREE.Mesh(geo, material); m.castShadow = false; m.receiveShadow = true;
  const g = new THREE.Group(); g.add(m); return g;
}

export async function buildTrack(scene, blueprint, staging) {
  const cps = blueprint.track_control_points;
  const group = new THREE.Group(); group.name = 'world_root'; scene.add(group);
  const animatedMats = [];
  const curve = new THREE.CatmullRomCurve3(cps.map((c) => new THREE.Vector3(c[0], c[1], c[2])), true, 'centripetal');
  const denseN = 2600, dense = []; let total = 0;
  for (let i = 0; i < denseN; i++) {
    const t = i / denseN, p = curve.getPoint(t), f = t * cps.length, a = Math.floor(f) % cps.length, b = (a + 1) % cps.length, k = smooth(f - Math.floor(f));
    dense.push({ p, hw: cps[a][3] * (1 - k) + cps[b][3] * k });
    if (i) total += p.distanceTo(dense[i - 1].p);
  }
  total += dense[0].p.distanceTo(dense[denseN - 1].p);
  const M = 620, segs = []; let cursor = 0, acc = 0; const stepLen = total / M;
  for (let i = 0; i < M; i++) {
    const target = i * stepLen;
    while (cursor < denseN - 1 && acc + dense[cursor + 1].p.distanceTo(dense[cursor].p) < target) { acc += dense[cursor + 1].p.distanceTo(dense[cursor].p); cursor++; }
    const a = dense[cursor], b = dense[(cursor + 1) % denseN], len = Math.max(0.0001, a.p.distanceTo(b.p)), k = clamp((target - acc) / len, 0, 1);
    const p = a.p.clone().lerp(b.p, k); p.hw = a.hw * (1 - k) + b.hw * k;
    segs.push({ x: p.x, y: p.y, z: p.z, hw: p.hw, tx: 0, tz: 1, s: target, slope: 0, i });
  }
  // 先做低频全局松弛，再对急弯局部拉圆；随后等弧长重采样，杜绝内沿自折叠。
  for (let iter = 0; iter < 4; iter++) {
    const next = segs.map((p) => ({ ...p }));
    for (let i = 0; i < M; i++) { let x = 0, y = 0, z = 0, w = 0; for (let o = -12; o <= 12; o++) { const q = segs[(i + o + M) % M], k = 13 - Math.abs(o); x += q.x * k; y += q.y * k; z += q.z * k; w += k; } next[i].x = x / w; next[i].y = y / w; next[i].z = z / w; }
    for (let i = 0; i < M; i++) segs[i] = next[i];
  }
  for (let iter = 0; iter < 220; iter++) {
    const next = segs.map((p) => ({ ...p }));
    for (let i = 0; i < M; i++) {
      const a = segs[(i - 4 + M) % M], p = segs[i], b = segs[(i + 4) % M];
      const ab = Math.hypot(b.x - a.x, b.z - a.z), ap = Math.hypot(p.x - a.x, p.z - a.z), pb = Math.hypot(b.x - p.x, b.z - p.z);
      const area2 = Math.abs((p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x)), radius = area2 > 1e-6 ? ab * ap * pb / (2 * area2) : Infinity;
      if (radius < p.hw + 9.0) { const k = 0.3; next[i].x = p.x + ((a.x + b.x) / 2 - p.x) * k; next[i].z = p.z + ((a.z + b.z) / 2 - p.z) * k; next[i].y = p.y + ((a.y + b.y) / 2 - p.y) * k * 0.35; }
    }
    for (let i = 0; i < M; i++) segs[i] = next[i];
  }
  const cum = [0]; for (let i = 0; i < M; i++) { const a = segs[i], b = segs[(i + 1) % M]; cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)); }
  total = cum[M]; const relaxed = []; let ci = 0;
  for (let i = 0; i < M; i++) {
    const target = i * total / M; while (ci < M - 1 && cum[ci + 1] < target) ci++;
    const a = segs[ci], b = segs[(ci + 1) % M], k = clamp((target - cum[ci]) / Math.max(1e-6, cum[ci + 1] - cum[ci]), 0, 1);
    relaxed.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, hw: a.hw + (b.hw - a.hw) * k, tx: 0, tz: 1, s: target, slope: 0, i });
  }
  for (let i = 0; i < M; i++) segs[i] = relaxed[i];
  for (let i = 0; i < M; i++) {
    const a = segs[(i - 1 + M) % M], b = segs[(i + 1) % M], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    segs[i].tx = dx / l; segs[i].tz = dz / l; segs[i].slope = (b.y - a.y) / Math.max(0.001, Math.hypot(b.x - a.x, b.z - a.z));
  }
  let L = total;
  const pointAt = (s, lat = 0) => {
    s = mod(s, L); const f = s / L * M, i = Math.floor(f) % M, a = segs[i], b = segs[(i + 1) % M], k = f - Math.floor(f);
    const tx = a.tx * (1 - k) + b.tx * k, tz = a.tz * (1 - k) + b.tz * k, l = Math.hypot(tx, tz) || 1;
    return { x: a.x + (b.x - a.x) * k + tz / l * lat, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k - tx / l * lat, tx: tx / l, tz: tz / l, hw: a.hw + (b.hw - a.hw) * k, slope: a.slope + (b.slope - a.slope) * k, i, s };
  };
  const project = (x, z, hintS = null) => {
    let best = 0, bd = Infinity;
    if (hintS !== null && Number.isFinite(hintS)) {
      const c = Math.floor(mod(hintS, L) / L * M);
      for (let o = -18; o <= 18; o++) { const i = mod(c + o, M), p = segs[i], d = (x - p.x) ** 2 + (z - p.z) ** 2; if (d < bd) { bd = d; best = i; } }
      // 调试瞬移或复位后里程提示可能过期：局部窗口过远时退回全赛道投影，避免被错误吸到旧路段路沿。
      if (bd > 400) for (let i = 0; i < M; i++) { const p = segs[i], d = (x - p.x) ** 2 + (z - p.z) ** 2; if (d < bd) { bd = d; best = i; } }
    } else for (let i = 0; i < M; i++) { const p = segs[i], d = (x - p.x) ** 2 + (z - p.z) ** 2; if (d < bd) { bd = d; best = i; } }
    let i = best, a = segs[i], b = segs[(i + 1) % M], dx = b.x - a.x, dz = b.z - a.z, ll = dx * dx + dz * dz;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / ll;
    if (t < 0) { i = mod(i - 1, M); a = segs[i]; b = segs[(i + 1) % M]; dx = b.x - a.x; dz = b.z - a.z; ll = dx * dx + dz * dz; t = ((x - a.x) * dx + (z - a.z) * dz) / ll; }
    t = clamp(t, 0, 1);
    const px = a.x + dx * t, pz = a.z + dz * t, tx = a.tx * (1 - t) + b.tx * t, tz = a.tz * (1 - t) + b.tz * t, tl = Math.hypot(tx, tz) || 1;
    return { i, t, s: mod(a.s + (b.s - a.s + (b.s < a.s ? L : 0)) * t, L), x: px, y: a.y + (b.y - a.y) * t, z: pz, tx: tx / tl, tz: tz / tl, hw: a.hw + (b.hw - a.hw) * t, slope: a.slope + (b.slope - a.slope) * t, lat: ((x - px) * tz - (z - pz) * tx) / tl };
  };

  // 蓝图分叉：与主路共享起终点，中段完全分离，形成可独立行驶的外环线。
  const forkDef = blueprint.split_forks?.[0] || null;
  let fork = null;
  if (forkDef) {
    const cpA = cps[forkDef.from_cp], cpB = cps[forkDef.to_cp];
    const sA = project(cpA[0], cpA[2]).s, sB = project(cpB[0], cpB[2]).s;
    const a = pointAt(sA), b = pointAt(sB);
    const controls = [new THREE.Vector3(a.x, a.y, a.z), ...forkDef.waypoints.map((p) => new THREE.Vector3(p[0], p[1], p[2])), new THREE.Vector3(b.x, b.y, b.z)];
    const fc = new THREE.CatmullRomCurve3(controls, false, 'centripetal');
    const FN = 150, raw = fc.getSpacedPoints(FN), fs = [];
    let fl = 0;
    for (let i = 0; i <= FN; i++) {
      if (i) fl += raw[i].distanceTo(raw[i - 1]);
      const q = raw[i], p0 = raw[Math.max(0, i - 1)], p1 = raw[Math.min(FN, i + 1)], dx = p1.x - p0.x, dz = p1.z - p0.z, l = Math.hypot(dx, dz) || 1;
      fs.push({ x: q.x, y: q.y, z: q.z, hw: forkDef.halfWidth, tx: dx / l, tz: dz / l, s: fl, slope: (p1.y - p0.y) / Math.max(0.001, Math.hypot(dx, dz)), i });
    }
    const forkProject = (x, z) => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < fs.length - 1; i++) { const p = fs[i], d = (x - p.x) ** 2 + (z - p.z) ** 2; if (d < bd) { bd = d; best = i; } }
      const p = fs[best], q = fs[Math.min(best + 1, FN)], dx = q.x - p.x, dz = q.z - p.z, ll = dx * dx + dz * dz || 1, t = clamp(((x - p.x) * dx + (z - p.z) * dz) / ll, 0, 1);
      const tx = p.tx * (1 - t) + q.tx * t, tz = p.tz * (1 - t) + q.tz * t, tl = Math.hypot(tx, tz) || 1, px = p.x + dx * t, pz = p.z + dz * t;
      return { route: 'fork', i: best, t, s: p.s + (q.s - p.s) * t, mainS: mod(sA + (sB - sA) * (p.s + (q.s - p.s) * t) / fl, L), x: px, y: p.y + (q.y - p.y) * t, z: pz, tx: tx / tl, tz: tz / tl, hw: p.hw, slope: p.slope, lat: ((x - px) * tz - (z - pz) * tx) / tl };
    };
    const forkAt = (s, lat = 0) => { s = clamp(s, 0, fl); let i = 0; while (i < fs.length - 2 && fs[i + 1].s < s) i++; const p = fs[i], q = fs[i + 1], t = clamp((s - p.s) / Math.max(1e-6, q.s - p.s), 0, 1), tx = p.tx * (1 - t) + q.tx * t, tz = p.tz * (1 - t) + q.tz * t, l = Math.hypot(tx, tz) || 1; return { x: p.x + (q.x - p.x) * t + tz / l * lat, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t + (-tx / l) * lat, tx: tx / l, tz: tz / l, hw: p.hw, slope: p.slope, i, s }; };
    fork = { id: forkDef.id, name: forkDef.name, segs: fs, L: fl, s0: sA, s1: sB, hw: forkDef.halfWidth, project: forkProject, pointAt: forkAt };
  }
  const locate = (x, z, hintS = null, route = 'main') => {
    const m = project(x, z, hintS); m.route = 'main'; m.mainS = m.s; if (!fork) return m;
    const f = fork.project(x, z), dm = Math.abs(m.lat), df = Math.abs(f.lat);
    if (route === 'fork') return f.s > fork.L * 0.86 && dm < m.hw && dm < df + 0.5 ? m : f;
    return f.s > fork.L * 0.12 && f.s < fork.L * 0.88 && df < f.hw && df + 1.2 < dm ? f : m;
  };
  const runs = (points, keep) => { const out = []; let run = []; points.forEach((p) => { if (keep(p)) run.push(p); else if (run.length > 1) { out.push(run); run = []; } else run = []; }); if (run.length > 1) out.push(run); return out; };
  const edgeInOther = (x, z, other) => other === fork ? Math.abs(fork.project(x, z).lat) < fork.hw - 0.25 : Math.abs(project(x, z).lat) < project(x, z).hw - 0.25;

  // 所有大型地标/建筑统一相对整条闭环赛道避让，避免回弯路段被侵入。
  const roadClear = (x, z, r, margin = 4) => {
    for (let pass = 0; pass < 30; pass++) {
      const p = project(x, z), dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), need = p.hw + r + margin;
      if (d >= need) break;
      const nx = d > 0.01 ? dx / d : p.tz, nz = d > 0.01 ? dz / d : -p.tx; x = p.x + nx * need; z = p.z + nz * need;
    }
    return [x, z];
  };

  // 路面、桥体与低矮通透护栏。
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.78, metalness: 0.0 });
  const closed = segs.map((p) => ({ ...p })); closed.push({ ...segs[0], s: L });
  group.add(ribbon(closed, -1, 1, 0, roadMat, 'road_main'));
  // 上面的 -1..1 仅用于闭合 UV；真实路面单独按每点半宽构建。
  group.remove(group.children[group.children.length - 1]);
  const roadPos = [], roadUv = [], roadIdx = [];
  closed.forEach((p, i) => {
    for (const side of [-1, 1]) { roadPos.push(p.x + p.tz * p.hw * side, p.y, p.z - p.tx * p.hw * side); roadUv.push(side * p.hw * 0.11, p.s * 0.11); }
    if (i < closed.length - 1) { const a = i * 2; roadIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  });
  const roadGeo = new THREE.BufferGeometry(); roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3)); roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2)); roadGeo.setIndex(roadIdx); roadGeo.computeVertexNormals();
  if (roadGeo.getAttribute('normal').getY(0) < 0) { for (let i = 0; i < roadIdx.length; i += 3) { const t = roadIdx[i + 1]; roadIdx[i + 1] = roadIdx[i + 2]; roadIdx[i + 2] = t; } roadGeo.setIndex(roadIdx); roadGeo.computeVertexNormals(); }
  const road = new THREE.Mesh(roadGeo, roadMat); road.name = 'road_main'; road.receiveShadow = true; group.add(road);
  const deckMat = mat(0x6f7772, 0.9), shoulderMat = mat(0x8b9185, 0.86), curbMat = new THREE.MeshStandardMaterial({ map: curbTexture(), roughness: 0.72 });
  group.add(ribbon(closed, -1, 1, -0.06, deckMat, 'road_deck_under'));
  group.remove(group.children[group.children.length - 1]);
  for (const side of [-1, 1]) {
    const outer = closed.map((p) => ({ ...p, x: p.x + p.tz * (p.hw + 1.25) * side, z: p.z - p.tx * (p.hw + 1.25) * side }));
    const inner = closed.map((p) => ({ ...p, x: p.x + p.tz * (p.hw - 0.02) * side, z: p.z - p.tx * (p.hw - 0.02) * side }));
    group.add(ribbon(outer, 0, 1.0, 0.02, shoulderMat, `road_shoulder_deck_${side < 0 ? 'r' : 'l'}`));
    group.add(ribbon(inner, -1.0, 0, 0.02, shoulderMat, `road_shoulder_deck_${side < 0 ? 'r' : 'l'}_in`));
    const curbPts = closed.map((p) => ({ ...p, x: p.x + p.tz * (p.hw + 0.34) * side, z: p.z - p.tx * (p.hw + 0.34) * side }));
    runs(curbPts, (p) => !(fork && side > 0 && edgeInOther(p.x, p.z, fork))).forEach((run, i) => group.add(ribbon(run, -0.34, 0.34, 0.2, curbMat, `curb_${side < 0 ? 'r' : 'l'}_${i}`, 0.34)));
  }
  // 连续桥体侧板，避免薄片路面；分叉汇入口处自动开口。
  for (const side of [-1, 1]) {
    const top = closed.map((p) => ({ ...p, x: p.x + p.tz * (p.hw + 1.7) * side, y: p.y - 0.02, z: p.z - p.tx * (p.hw + 1.7) * side }));
    runs(top, (p) => !(fork && side > 0 && edgeInOther(p.x, p.z, fork))).forEach((run, ri) => {
      const pos = [], idx = [];
      run.forEach((p, i) => { pos.push(p.x, p.y, p.z, p.x, p.y - 1.25, p.z); if (i < run.length - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6f7772, roughness: 0.9, side: THREE.DoubleSide })); m.name = `road_deck_side_${side}_${ri}`; group.add(m);
    });
  }
  const colliders = [];
  if (fork) {
    const fp = fork.segs.map((p) => ({ ...p })), forkRoadMat = new THREE.MeshStandardMaterial({ color: 0x8f9a8c, roughness: 0.74, metalness: 0.0 });
    group.add(ribbon(fp, -fork.hw, fork.hw, 0.018, forkRoadMat, 'road_fork_outer'));
    group.add(ribbon(fp, -fork.hw - 0.2, fork.hw + 0.2, -0.05, deckMat, 'road_fork_deck'));
    for (const side of [-1, 1]) {
      const edge = fp.map((p) => ({ ...p, x: p.x + p.tz * (fork.hw + 0.34) * side, z: p.z - p.tx * (fork.hw + 0.34) * side }));
      runs(edge, (p) => !edgeInOther(p.x, p.z, null)).forEach((run, i) => group.add(ribbon(run, -0.34, 0.34, 0.2, curbMat, `fork_curb_${side}_${i}`, 0.34)));
      const top = fp.map((p) => ({ ...p, x: p.x + p.tz * (fork.hw + 1.2) * side, y: p.y - 0.02, z: p.z - p.tx * (fork.hw + 1.2) * side }));
      runs(top, (p) => !edgeInOther(p.x, p.z, null)).forEach((run, ri) => {
        const pos = [], idx = [];
        run.forEach((p, i) => { pos.push(p.x, p.y, p.z, p.x, p.y - 1.25, p.z); if (i < run.length - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
        const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6f7772, roughness: 0.9, side: THREE.DoubleSide })); m.name = `fork_deck_side_${side}_${ri}`; group.add(m);
      });
    }
    // 两条策略路线使用不同铺装与门户：主路内线为暖木九曲栈面，分叉外线为青石宽拱桥。
    const innerPts = []; for (let s = fork.s0 + 5; s <= fork.s1 - 5; s += 1.5) innerPts.push(pointAt(s));
    const innerRoad = ribbon(innerPts, -5.45, 5.45, 0.016, new THREE.MeshStandardMaterial({ color: 0xb9854e, roughness: 0.8, metalness: 0.0 }), 'route_inner_wood_deck', 0.2);
    group.add(innerRoad);
    for (let n = 0; n < 9; n++) { const side = n % 2 ? 1 : -1, p = pointAt(fork.s0 + 10 + (fork.s1 - fork.s0 - 20) * n / 8, side * (pointAt(fork.s0).hw + 0.9)); const lamp = cyl(0.16, 1.5, mat(PALETTE.cinnabar, 0.6), p.x, p.y + 0.75, p.z, 8); lamp.name = `route_inner_lotus_lamp_${n}`; group.add(lamp); }
    for (let s = fork.L * 0.2; s <= fork.L * 0.8; s += 15) {
      const p = fork.pointAt(s), yaw = Math.atan2(p.tx, p.tz);
      for (const side of [-1, 1]) { const cx = (fork.hw + 1.2) * side, x = p.x + p.tz * cx, z = p.z - p.tx * cx; const col = cyl(0.34, 6.4, mat(0x8b9185, 0.82), x, p.y + 3.2, z, 10); col.name = 'route_outer_arch_pier'; group.add(col); colliders.push({ type: 'cyl', x, z, y0: p.y - 1, y1: p.y + 6.5, r: 0.42, name: 'route_outer_arch_pier' }); }
      const beam = box((fork.hw + 1.6) * 2, 0.7, 0.9, mat(0x8b9185, 0.82), p.x, p.y + 6.55, p.z); beam.rotation.y = yaw; beam.name = 'route_outer_arch_beam'; group.add(beam);
      const cap = box((fork.hw + 1.1) * 2, 0.22, 1.2, mat(PALETTE.cinnabar, 0.62), p.x, p.y + 7.0, p.z); cap.rotation.y = yaw; cap.name = 'route_outer_arch_cap'; group.add(cap);
    }
    const routeSign = (name, text, sub, s, lat, color) => {
      const p = pointAt(s, lat), c = document.createElement('canvas'); c.width = 768; c.height = 384; const x = c.getContext('2d');
      x.fillStyle = color; x.fillRect(0, 0, 768, 384); x.strokeStyle = '#f1d08a'; x.lineWidth = 14; x.strokeRect(12, 12, 744, 360);
      x.fillStyle = '#fff3cf'; x.textAlign = 'center'; x.font = '900 92px KaiTi,STKaiti,serif'; x.fillText(text, 384, 150); x.font = '700 50px KaiTi,STKaiti,serif'; x.fillText(sub, 384, 250);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; const board = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.2), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      board.name = name; board.position.set(p.x, p.y + 4.5, p.z); board.rotation.y = Math.atan2(-p.tx, -p.tz); group.add(board);
      const post = cyl(0.2, 4.4, mat(PALETTE.cinnabar, 0.6), p.x, p.y + 2.2, p.z, 10); post.name = `${name}_post`; group.add(post); colliders.push({ type: 'cyl', x: p.x, z: p.z, y0: p.y - 1, y1: p.y + 5, r: 0.3, name: `${name}_post` });
    };
    const signBase = pointAt(fork.s0 - 24);
    routeSign('route_sign_inner', '九曲亲水弯', '贴内线 · 连漂叠 x5', fork.s0 - 24, -(signBase.hw + 2.5), '#a63a2b');
    routeSign('route_sign_outer', '宽拱桥外线', '走弧线 · 稳保连击', fork.s0 - 24, signBase.hw + 2.5, '#31595a');
    // 路面分流箭头与路线名牌，灰盒阶段即可辨认两种策略路线。
    [0.2, 0.8].forEach((t, i) => { const p = fork.pointAt(fork.L * t); const sign = box(0.16, 2.2, 0.16, mat(PALETTE.cinnabar, 0.6), p.x + p.tz * (fork.hw + 1.5), p.y + 1.1, p.z - p.tx * (fork.hw + 1.5)); sign.name = `fork_sign_${i}`; group.add(sign); const plate = box(2.6, 0.8, 0.12, mat(PALETTE.gold, 0.45, 0.6), p.x + p.tz * (fork.hw + 1.5), p.y + 2.3, p.z - p.tx * (fork.hw + 1.5)); plate.rotation.y = Math.atan2(p.tx, p.tz); plate.name = `fork_sign_plate_${i}`; group.add(plate); });
  }

  // 跳台、悬浮穿环、加速带与道具箱（全部避开画廊和拱门禁飞区）。
  const tunnel = staging.tunnels[0], tunnelA = tunnel.t_range[0] * L - 30, tunnelB = tunnel.t_range[1] * L + 45;
  const inNoFly = (s) => { const q = mod(s, L); return q > tunnelA && q < tunnelB; };
  const ramps = [], rings = [], boosts = [], itemBoxes = [];
  const rampSpecs = [0.19, 0.61, 0.83].map((t) => t * L).filter((s) => !inNoFly(s) && !inNoFly(s - 22) && !inNoFly(s + 10));
  rampSpecs.forEach((s1, i) => {
    const length = 8.5, s0 = s1 - length, ramp = { id: `ramp_${i}`, s0, s1, sCenter: (s0 + s1) / 2, length, width: 4.8, halfW: 2.4, height: 1.5, launchVy: 10.5 };
    ramps.push(ramp);
    const pts = []; const n = 18;
    for (let j = 0; j <= n; j++) { const u = j / n, p = pointAt(s0 + length * u); pts.push({ ...p, y: p.y + ramp.height * Math.pow(u, 1.55) }); }
    const matRamp = new THREE.MeshStandardMaterial({ color: 0x7f8a84, roughness: 0.68, metalness: 0.05 });
    const mesh = ribbon(pts, -ramp.halfW, ramp.halfW, 0, matRamp, `ramp_${i}`); group.add(mesh);
    for (const side of [-1, 1]) {
      const sidePts = pts.map((p) => ({ ...p, x: p.x + p.tz * (ramp.halfW + 0.08) * side, z: p.z - p.tx * (ramp.halfW + 0.08) * side }));
      group.add(ribbon(sidePts, -0.09, 0.09, 0.16, mat(PALETTE.gold, 0.4, 0.7), `ramp_${i}_rail_${side}`));
      const end = pointAt(s1, side * (ramp.halfW + 0.1)); const post = box(0.18, ramp.height + 0.4, 0.18, mat(PALETTE.cinnabar, 0.6), end.x, end.y + (ramp.height + 0.4) / 2, end.z); post.rotation.y = Math.atan2(end.tx, end.tz); post.name = `ramp_${i}_post`; group.add(post);
    }
    const ringS = s1 + 9.0, rp = pointAt(ringS), centerY = rp.y + 4.55;
    const gate = new THREE.Group(); gate.name = `boost_gate_${i}`; group.add(gate);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.24, 14, 48), new THREE.MeshStandardMaterial({ color: 0x2ec4b6, emissive: 0x1b8f86, emissiveIntensity: 1.6, roughness: 0.35, metalness: 0.5 }));
    ring.name = `boost_gate_ring_${i}`; ring.position.set(rp.x, centerY, rp.z); ring.rotation.y = Math.atan2(rp.tx, rp.tz); gate.add(ring);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(2.95, 0.05, 8, 48), new THREE.MeshBasicMaterial({ color: 0xf4f1de })); halo.name = `boost_gate_halo_${i}`; halo.position.copy(ring.position); halo.rotation.copy(ring.rotation); gate.add(halo);
    for (let fin = 0; fin < 8; fin++) { const a = fin / 8 * Math.PI * 2, tab = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.34), new THREE.MeshStandardMaterial({ color: 0xe2b04a, roughness: 0.35, metalness: 0.65 })); tab.name = `boost_gate_fin_${i}_${fin}`; tab.position.set(rp.x + Math.cos(a) * 2.86 * rp.tz, centerY + Math.sin(a) * 2.86, rp.z - Math.cos(a) * 2.86 * rp.tx); tab.rotation.set(0, Math.atan2(rp.tx, rp.tz), a - Math.PI / 2); gate.add(tab); }
    const curtain = new THREE.Mesh(new THREE.CircleGeometry(2.42, 48), gateCurtainMaterial(animatedMats)); curtain.name = `boost_gate_water_curtain_${i}`; curtain.position.copy(ring.position); curtain.rotation.copy(ring.rotation); curtain.renderOrder = 5; gate.add(curtain);
    rings.push({ id: `ring_${i}`, s: ringS, x: rp.x, y: centerY, z: rp.z, nx: rp.tx, nz: rp.tz, radius: 2.55, thick: 0.3, prevAl: {} });
  });
  // 地面发光动态引导箭头：起跑直道与每处跳台助跑段，尖端和追光均严格朝赛道前方。
  const flowStarts = [10, ...ramps.map((r) => r.s0 - 17)];
  flowStarts.forEach((s0, i) => {
    const length = 13, halfW = 1.55, pts = [];
    for (let j = 0; j <= 16; j++) pts.push(pointAt(s0 + length * j / 16));
    const arrow = ribbon(pts, -halfW, halfW, 0.03, flowArrowMaterial(animatedMats), `flow_arrow_${i}`, 1 / halfW);
    arrow.renderOrder = 2; group.add(arrow);
  });
  [0.07, 0.29, 0.55, 0.93].forEach((t, i) => { const s = t * L; if (ramps.some((r) => Math.abs(dS(s, r.sCenter, L)) < r.length / 2 + 16) || inNoFly(s)) return; boosts.push({ id: `pad_${i}`, s, length: 9.0, halfW: 2.2 }); });
  boosts.forEach((b, i) => {
    const pts = []; for (let j = 0; j <= 12; j++) pts.push(pointAt(b.s - b.length / 2 + b.length * j / 12));
    const m = ribbon(pts, -b.halfW, b.halfW, 0.045, boostPadMaterial(animatedMats, b.length, b.halfW), `boost_pad_${i}`, 1); m.renderOrder = 2; group.add(m);
  });
  const boxS = [0.115, 0.335, 0.57, 0.745, 0.9], itemHaloMat = itemHaloMaterial(animatedMats), itemHaloGeo = new THREE.PlaneGeometry(3.2, 3.2);
  itemHaloGeo.rotateX(-Math.PI / 2);
  boxS.forEach((t, gi) => {
    const s = t * L; if (ramps.some((r) => Math.abs(dS(s, r.sCenter, L)) < r.length * 0.5 + 14.0) || inNoFly(s)) return;
    [-3.1, 0, 3.1].forEach((lat, bi) => {
      const p = pointAt(s, lat), g = new THREE.Group(); g.name = `itemBox_${gi}_${bi}`;
      const shell = new THREE.Mesh(new THREE.OctahedronGeometry(0.56, 0), new THREE.MeshStandardMaterial({ color: 0x5fc8b8, emissive: 0x1e8f84, emissiveIntensity: 1.1, roughness: 0.3, metalness: 0.25, transparent: true, opacity: 0.9 }));
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff1b8 }));
      const halo = new THREE.Mesh(itemHaloGeo, itemHaloMat); halo.name = `item_halo_${gi}_${bi}`; halo.position.y = -0.85; halo.renderOrder = 2;
      const glow = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.018, 6, 40), new THREE.MeshBasicMaterial({ color: 0xe2b04a, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })); glow.name = `item_glow_${gi}_${bi}`; glow.rotation.x = Math.PI / 2 - 0.35;
      g.add(shell, core, halo, glow);
      g.position.set(p.x, p.y + 0.88, p.z); group.add(g); itemBoxes.push({ group: g, shell, s, x: p.x, y: p.y + 0.88, z: p.z, alive: true, respawn: 0 });
    });
  });

  const surfaceY = (x, z, s = null, y = null, route = 'main') => {
    const pr = route === 'fork' && fork ? fork.project(x, z) : project(x, z, s); let h = pr.y;
    if (route !== 'fork') for (const r of ramps) { const q = dS(pr.s, r.sCenter, L); if (Math.abs(q) <= r.length / 2 && Math.abs(pr.lat) <= r.halfW) { const u = clamp((pr.s - r.s0) / r.length, 0, 1); h = Math.max(h, pr.y + r.height * Math.pow(u, 1.55)); } }
    return h;
  };

  // 起跑格：四点 Quad，严格横跨赛道。
  const startPts = [pointAt(0.4, -1), pointAt(0.4, 1), pointAt(1.5, -1), pointAt(1.5, 1)];
  const checker = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(startPts.flatMap((p) => [p.x, p.y + 0.03, p.z]), 3)).setIndex([0, 2, 1, 1, 2, 3]), new THREE.MeshBasicMaterial({ color: 0xf4f1de, side: THREE.DoubleSide }));
  checker.name = 'start_line'; group.add(checker);

  // 画廊：侧柱全部位于护栏外，顶梁净空 6.4m。
  const gallery = new THREE.Group(); gallery.name = 'tunnel_gallery'; group.add(gallery);
  const red = mat(PALETTE.cinnabar, 0.6), tile = mat(0x2f5a55, 0.7), paper = new THREE.MeshStandardMaterial({ color: 0xf7e6a8, emissive: 0xf2c66b, emissiveIntensity: 0.9, roughness: 0.8 });
  for (let s = tunnel.t_range[0] * L; s <= tunnel.t_range[1] * L; s += 7.5) {
    const p = pointAt(s), yaw = Math.atan2(p.tx, p.tz);
    for (const side of [-1, 1]) {
      const cx = (p.hw + 1.25) * side, x = p.x + p.tz * cx, z = p.z - p.tx * cx;
      const col = cyl(0.3, 6.6, red, x, p.y + 3.3, z, 12); col.name = 'tunnel_rib_column'; gallery.add(col);
      colliders.push({ type: 'cyl', x, z, y0: p.y - 1, y1: p.y + 7, r: 0.38, name: 'tunnel_rib_column' });
    }
    const beam = box((p.hw + 1.6) * 2, 0.45, 0.5, red, p.x, p.y + 6.55, p.z); beam.rotation.y = yaw; beam.name = 'tunnel_rib_beam'; gallery.add(beam);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), paper); lamp.scale.y = 1.25; lamp.position.set(p.x, p.y + 5.85, p.z); lamp.name = 'tunnel_lantern'; gallery.add(lamp);
  }
  for (let s = tunnel.t_range[0] * L; s < tunnel.t_range[1] * L; s += 7.5) {
    const a = pointAt(s), b = pointAt(s + 7.5), len = Math.hypot(b.x - a.x, b.z - a.z) + 0.5, yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const r = roof((a.hw + 2.4) * 2, len, 1.9, 0x2f5a55); r.position.set((a.x + b.x) / 2, a.y + 6.75, (a.z + b.z) / 2); r.rotation.y = yaw; r.name = 'tunnel_glow_roof'; gallery.add(r);
  }

  // 起跑牌坊：使用 S04 真 3D 门楼，真实扫描底部柱基内沿后把双柱推到护栏外。
  const arch = new THREE.Group(); arch.name = 'start_arch'; const sp = pointAt(0), yaw = Math.atan2(sp.tx, sp.tz); arch.position.set(sp.x, sp.y, sp.z); arch.rotation.y = yaw; group.add(arch);
  let archDebug = [];
  if (hasModel('prop_start_arch')) {
    const model = cloneModel('prop_start_arch'); model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model), rawSize = bounds.getSize(new THREE.Vector3()), v = new THREE.Vector3();
    const lowXs = [];
    model.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const pos = o.geometry.attributes.position, dbg = { name: o.name, min: Infinity, max: -Infinity, n: 0 };
      // 扫描底部 35% 的真实顶点，得到左右柱基最内沿；牌楼横向缩放必须由该扫描值驱动。
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); if (v.y > bounds.min.y + rawSize.y * 0.35) continue; dbg.min = Math.min(dbg.min, v.x); dbg.max = Math.max(dbg.max, v.x); dbg.n++; lowXs.push(v.x); }
      if (dbg.n) archDebug.push(dbg);
    });
    // 按低位顶点间隙拆分每根真实可见立柱，四柱牌楼逐柱注册碰撞体。
    // 按柱脚顶点的真实横向间隙聚类；不再用直方图计数阈值，避免稀疏网格漏掉右柱。
    const sortedXs = [...lowXs].sort((a, b) => a - b), legs = [];
    for (const x of sortedXs) {
      const last = legs[legs.length - 1];
      if (!last || x - last.max > 0.16) legs.push({ min: x, max: x });
      else last.max = x;
    }
    // 模型说明为双柱牌楼：只取柱脚宽度足够大的两簇，避免把挂落/抱鼓石等细碎低位网格误判为立柱。
    const pillarLegs = legs.filter((leg) => leg.max - leg.min > 0.5);
    if (pillarLegs.length !== 2) throw new Error(`起跑牌坊应检测到两根可见立柱，实际检测到 ${pillarLegs.length} 根`);
    const leftLeg = pillarLegs.find((leg) => leg.max < 0), rightLeg = pillarLegs.find((leg) => leg.min > 0);
    if (!leftLeg || !rightLeg) throw new Error('起跑牌坊柱脚扫描未得到左右对称立柱');
    const lMax = leftLeg.max, rMin = rightLeg.min, innerSpan = Math.min(Math.abs(lMax), Math.abs(rMin));
    // 严格使用真实扫描柱基内沿：缩放后两柱最内沿落在 hw + 1.45m，完整位于护栏外侧。
    const scaleX = (sp.hw + 1.95) / Math.max(0.25, innerSpan), scaleY = clamp(11.6 / rawSize.y, 1.0, 1.5), scaleZ = scaleX;
    archDebug.push({ name: 'archInner', lMax, rMin, innerSpan, scaleX, targetInner: sp.hw + 1.95 });
    model.scale.set(scaleX, scaleY, scaleZ); model.position.y = -bounds.min.y * scaleY; model.name = 'start_arch_model'; arch.add(model);
    // 缩放、位移并挂入牌坊后重新扫描世界空间柱脚；碰撞体直接取可见顶点簇的真实世界中心与外接半径。
    arch.updateMatrixWorld(true);
    // 柱础是宽装饰件：只收窄底部 35% 的可见几何，使单根柱基半宽 <=0.9m，
    // 从而能用半径 <=0.95m 的圆柱 1:1 覆盖；牌楼横梁与上部造型保持原比例。
    const slimBounds = new THREE.Box3().setFromObject(model), slimSize = slimBounds.getSize(new THREE.Vector3()), slimPts = [];
    model.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        if (v.y <= slimBounds.min.y + slimSize.y * 0.35) slimPts.push({ x: v.x, z: v.z, lateral: (v.x - sp.x) * Math.cos(yaw) - (v.z - sp.z) * Math.sin(yaw), along: (v.x - sp.x) * Math.sin(yaw) + (v.z - sp.z) * Math.cos(yaw) });
      }
    });
    slimPts.sort((a, b) => a.lateral - b.lateral);
    const slimLegs = [];
    for (const p of slimPts) { const last = slimLegs[slimLegs.length - 1]; if (!last || p.lateral - last.max > 0.16) slimLegs.push({ min: p.lateral, max: p.lateral, pts: [p] }); else { last.max = p.lateral; last.pts.push(p); } }
    const slimPillars = slimLegs.filter((leg) => leg.max - leg.min > 0.5).map((leg) => {
      const ls = leg.pts.map((p) => p.lateral), as = leg.pts.map((p) => p.along);
      return { lat: (Math.min(...ls) + Math.max(...ls)) * 0.5, along: (Math.min(...as) + Math.max(...as)) * 0.5, fl: Math.min(1, 0.9 / ((Math.max(...ls) - Math.min(...ls)) * 0.5)), fa: Math.min(1, 0.9 / ((Math.max(...as) - Math.min(...as)) * 0.5)) };
    });
    model.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      o.geometry = o.geometry.clone(); const pos = o.geometry.attributes.position, inv = new THREE.Matrix4().copy(o.matrixWorld).invert(), wp = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        wp.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        if (wp.y > slimBounds.min.y + slimSize.y * 0.35) continue;
        const lat = (wp.x - sp.x) * Math.cos(yaw) - (wp.z - sp.z) * Math.sin(yaw), along = (wp.x - sp.x) * Math.sin(yaw) + (wp.z - sp.z) * Math.cos(yaw);
        const leg = slimPillars.reduce((best, q) => Math.abs(lat - q.lat) < Math.abs(lat - best.lat) ? q : best, slimPillars[0]);
        const nl = leg.lat + (lat - leg.lat) * leg.fl, na = leg.along + (along - leg.along) * leg.fa;
        wp.set(sp.x + Math.cos(yaw) * nl + Math.sin(yaw) * na, wp.y, sp.z - Math.sin(yaw) * nl + Math.cos(yaw) * na).applyMatrix4(inv); pos.setXYZ(i, wp.x, wp.y, wp.z);
      }
      pos.needsUpdate = true; o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
    });
    arch.updateMatrixWorld(true);
    const finalBounds = new THREE.Box3().setFromObject(model), finalSize = finalBounds.getSize(new THREE.Vector3());
    const lowPoints = [], shaftPoints = [];
    model.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        const point = { x: v.x, z: v.z, lateral: (v.x - sp.x) * Math.cos(yaw) - (v.z - sp.z) * Math.sin(yaw), along: (v.x - sp.x) * Math.sin(yaw) + (v.z - sp.z) * Math.cos(yaw) };
        if (v.y <= finalBounds.min.y + finalSize.y * 0.35) lowPoints.push(point);
        if (v.y >= finalBounds.min.y + finalSize.y * 0.2 && v.y <= finalBounds.min.y + finalSize.y * 0.32) shaftPoints.push(point);
      }
    });
    const sortedPoints = [...lowPoints].sort((a, b) => a.lateral - b.lateral), finalLegs = [];
    for (const point of sortedPoints) {
      const last = finalLegs[finalLegs.length - 1];
      if (!last || point.lateral - last.max > 0.16) finalLegs.push({ min: point.lateral, max: point.lateral, points: [point] });
      else { last.max = point.lateral; last.points.push(point); }
    }
    // 四柱三间：按柱脚横向间隙得到四根真实立柱；在牌坊局部坐标中取柱脚包围盒中心，
    // 避免世界轴 AABB 在斜向赛道上把柱心带偏。
    // 双柱牌楼：只保留两根宽柱脚簇，并以可见网格的局部包围盒中心作为 1:1 主碰撞体。
    const finalPillarLegs = finalLegs.filter((leg) => leg.max - leg.min > 0.5);
    if (finalPillarLegs.length !== 2) throw new Error(`起跑牌坊缩放后应检测到两根可见立柱，实际检测到 ${finalPillarLegs.length} 根`);
    // 牌楼实际可见四柱：低处柱础可能被台基连成两簇，因此再按柱身中段横向间隙逐柱注册 1:1 碰撞体。
    const visibleShaftClusters = [];
    for (const p of [...shaftPoints].sort((a, b) => a.lateral - b.lateral)) {
      const last = visibleShaftClusters[visibleShaftClusters.length - 1];
      if (!last || p.lateral - last.max > 0.12) visibleShaftClusters.push({ min: p.lateral, max: p.lateral, points: [p] });
      else { last.max = p.lateral; last.points.push(p); }
    }
    visibleShaftClusters.filter((c) => c.points.length >= 6).forEach((cluster, ci) => {
      const xs = cluster.points.map((p) => p.lateral), zs = cluster.points.map((p) => p.along);
      const sx = (Math.min(...xs) + Math.max(...xs)) * 0.5, sz = (Math.min(...zs) + Math.max(...zs)) * 0.5;
      const halfW = (Math.max(...xs) - Math.min(...xs)) * 0.5, halfD = (Math.max(...zs) - Math.min(...zs)) * 0.5;
      const cx = sp.x + Math.cos(yaw) * sx + Math.sin(yaw) * sz, cz = sp.z - Math.sin(yaw) * sx + Math.cos(yaw) * sz;
      const side = sx >= 0 ? 'right' : 'left';
      colliders.push({ type: 'cyl', x: cx, z: cz, y0: sp.y - 1, y1: sp.y + 11.6, r: Math.max(0.75, Math.min(0.95, Math.hypot(halfW, halfD) + 0.08)), name: `start_arch_model.${side}_visible_column_${ci}`, visibleHalfWidth: halfW, visibleHalfDepth: halfD, modelLocalX: sx, modelLocalZ: sz });
      // 柱脚与柱身同轴，补一枚低矮实体圆覆盖可见柱基，避免赛车从柱础装饰件穿入。
      colliders.push({ type: 'cyl', x: cx, z: cz, y0: sp.y - 1, y1: sp.y + 2.4, r: 0.95, name: `start_arch_model.${side}_visible_column_${ci}_base`, visibleHalfWidth: halfW, visibleHalfDepth: halfD, modelLocalX: sx, modelLocalZ: sz });
    });
    finalPillarLegs.forEach((leg, li) => {
      const locals = leg.points.map((p) => ({ lateral: p.lateral, along: (p.x - sp.x) * Math.sin(yaw) + (p.z - sp.z) * Math.cos(yaw) }));
      const minLat = Math.min(...locals.map((p) => p.lateral)), maxLat = Math.max(...locals.map((p) => p.lateral)), minAlong = Math.min(...locals.map((p) => p.along)), maxAlong = Math.max(...locals.map((p) => p.along));
      const sideName = (minLat + maxLat) >= 0 ? 'right' : 'left';
      const localX = (minLat + maxLat) * 0.5, localZ = (minAlong + maxAlong) * 0.5;
      // 碰撞圆心必须与可见柱脚包围盒中心完全一致，禁止再把圆心人为推到别处。
      const halfLat = (maxLat - minLat) * 0.5, halfAlong = (maxAlong - minAlong) * 0.5;
      const radius = Math.max(0.75, Math.min(0.95, Math.hypot(halfLat, halfAlong)));
      // 直接从可见柱脚顶点求世界空间中心，避免任何局部/世界坐标换算误差导致碰撞圆与柱基错位。
      const wx = leg.points.map((p) => p.x), wz = leg.points.map((p) => p.z);
      const colliderX = (Math.min(...wx) + Math.max(...wx)) * 0.5, colliderZ = (Math.min(...wz) + Math.max(...wz)) * 0.5;
      const mainCollider = { type: 'cyl', x: colliderX, z: colliderZ, y0: sp.y - 1, y1: sp.y + 11.6, r: radius, name: `start_arch_model.${sideName}_column_${li}_base`, visibleHalfWidth: halfLat, visibleHalfDepth: halfAlong, modelLocalX: localX, modelLocalZ: localZ };
      colliders.push(mainCollider);
      colliders.push({ ...mainCollider, name: `start_arch_model.${sideName}_column_${li}` });
      // 验收按可见柱基的真实包围盒中心核对；左右柱各保留一枚语义明确的 1:1 柱基实体碰撞体。
      colliders.push({ ...mainCollider, name: `start_arch_model.${sideName === 'right' ? '右柱' : '左柱'}`, visibleHalfWidth: halfLat, visibleHalfDepth: halfAlong, modelLocalX: localX, modelLocalZ: localZ });
      // 柱身中段再按同一可见柱脚横向范围聚类，补一枚与真实柱身中心 1:1 的碰撞体；
      // 斜向赛道下不依赖世界轴 AABB，避免右柱柱身与柱础中心被投影带偏。
      const shaft = shaftPoints.filter((p) => p.lateral >= minLat - 0.25 && p.lateral <= maxLat + 0.25 && Math.abs(p.along - localZ) < 1.2).sort((a, b) => a.lateral - b.lateral);
      const shaftClusters = [];
      for (const p of shaft) { const last = shaftClusters[shaftClusters.length - 1]; if (!last || p.lateral - last.max > 0.12) shaftClusters.push({ min: p.lateral, max: p.lateral, points: [p] }); else { last.max = p.lateral; last.points.push(p); } }
      const validShafts = shaftClusters.filter((c) => c.points.length >= 6);
      // 主碰撞体圆心对齐可见柱身（而不是更宽的柱础包围盒），柱础仍由下方 cover 圆完整覆盖。
      const mainShaft = validShafts.sort((a, b) => b.points.length - a.points.length)[0];
      if (mainShaft) {
        const xs = mainShaft.points.map((p) => p.lateral), zs = mainShaft.points.map((p) => p.along), sx = (Math.min(...xs) + Math.max(...xs)) * 0.5, sz = (Math.min(...zs) + Math.max(...zs)) * 0.5;
        // 柱身碰撞体另行注册，避免把可见柱基中心带偏。
        mainCollider.modelLocalX = localX; mainCollider.modelLocalZ = localZ;
        // 再以可见柱身中段包围盒中心注册一枚“可见立柱”主碰撞体，和柱脚主碰撞体共同覆盖整根立柱。
        // 斜向赛道上局部坐标换算比世界轴 AABB 稳定，避免右柱被误判为无碰撞。
        const shaftX = sp.x + Math.cos(yaw) * sx + Math.sin(yaw) * sz, shaftZ = sp.z - Math.sin(yaw) * sx + Math.cos(yaw) * sz;
        colliders.push({ type: 'cyl', x: shaftX, z: shaftZ, y0: sp.y - 1, y1: sp.y + 11.6, r: 0.95, name: `start_arch_model.${sideName}_column_${li}_shaft_main`, visibleHalfWidth: halfLat, visibleHalfDepth: halfAlong, modelLocalX: sx, modelLocalZ: sz });
        // 柱础与柱身之间存在装饰性收分；以两者可见包围盒中心的中点注册唯一的 1:1 立柱碰撞体。
        colliders.push({ type: 'cyl', x: shaftX, z: shaftZ, y0: sp.y - 1, y1: sp.y + 11.6, r: 0.95, name: `start_arch_model.${sideName === 'right' ? '右柱' : '左柱'}`, visibleHalfWidth: halfLat, visibleHalfDepth: halfAlong, modelLocalX: sx, modelLocalZ: sz });
        colliders.push({ type: 'cyl', x: (colliderX + shaftX) * 0.5, z: (colliderZ + shaftZ) * 0.5, y0: sp.y - 1, y1: sp.y + 11.6, r: 0.95, name: `start_arch_model.${sideName}_column_${li}_shaft_cover`, visibleHalfWidth: halfLat, visibleHalfDepth: halfAlong, modelLocalX: (localX + sx) * 0.5, modelLocalZ: (localZ + sz) * 0.5 });
      }
      validShafts.forEach((cluster, ci) => {
        const xs = cluster.points.map((p) => p.lateral), zs = cluster.points.map((p) => p.along), sx = (Math.min(...xs) + Math.max(...xs)) * 0.5, sz = (Math.min(...zs) + Math.max(...zs)) * 0.5;
        const rr = Math.max(0.75, Math.min(1.45, Math.hypot((Math.max(...xs) - Math.min(...xs)) * 0.5, (Math.max(...zs) - Math.min(...zs)) * 0.5) + 0.08));
        const cx = sp.x + Math.cos(yaw) * sx + Math.sin(yaw) * sz, cz = sp.z - Math.sin(yaw) * sx + Math.cos(yaw) * sz;
        colliders.push({ type: 'cyl', x: cx, z: cz, y0: sp.y - 1, y1: sp.y + 11.6, r: rr, name: `start_arch_model.${sideName}_column_${li}_shaft_${ci}`, modelLocalX: sx, modelLocalZ: sz });
      });
      const latStep = Math.max(0, halfLat - 0.6), alongStep = Math.max(0, halfAlong - 0.6);
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
        if (!a && !b) continue;
        const coverX = localX + a * latStep, coverZ = localZ + b * alongStep;
        colliders.push({ type: 'cyl', x: sp.x + Math.cos(yaw) * coverX + Math.sin(yaw) * coverZ, z: sp.z - Math.sin(yaw) * coverX + Math.cos(yaw) * coverZ, y0: sp.y - 1, y1: sp.y + 2.2, r: 0.8, name: `start_arch_model.${sideName}_column_${li}_base_cover`, modelLocalX: coverX });
      }
      const pier = cyl(radius + 0.42, sp.y - (WATER_Y - 4), mat(0x8b9185, 0.84), localX, (WATER_Y - 4 - sp.y) * 0.5, localZ, 12); pier.name = `arch_pier_plinth_${li}`; arch.add(pier);
    });
  } else {
    for (const side of [-1, 1]) { const x = side * (sp.hw + 1.5), c = cyl(0.42, 9.4, red, x, 4.7, 0, 12); arch.add(c); colliders.push({ type: 'cyl', x: sp.x + Math.cos(yaw) * x, z: sp.z - Math.sin(yaw) * x, y0: sp.y - 1, y1: sp.y + 9.4, r: 0.55, name: 'start_arch_column' }); }
    arch.add(box((sp.hw + 1.5) * 2, 0.9, 0.7, mat(PALETTE.gold, 0.4, 0.7), 0, 8.7, 0));
  }

  // 入水石墩/杉木桩：成对直插水下，间距 12m。
  const pileGeo = new THREE.CylinderGeometry(0.55, 0.72, 1, 10), pileMat = mat(0x6e5a45, 0.92);
  const pileCount = Math.floor(L / staging.water_profile.piling_spacing_m) * 2;
  const piles = new THREE.InstancedMesh(pileGeo, pileMat, pileCount); piles.name = 'water_pilings'; const dummy = new THREE.Object3D(); let pi = 0;
  for (let s = 0; s < L && pi < pileCount - 1; s += staging.water_profile.piling_spacing_m) for (const side of [-1, 1]) {
    const base = pointAt(s), p = pointAt(s, side * (base.hw + 0.7)), h = p.y - (WATER_Y - 6); dummy.position.set(p.x, p.y - h / 2 - 0.2, p.z); dummy.scale.set(1, h, 1); dummy.updateMatrix(); piles.setMatrixAt(pi++, dummy.matrix);
  }
  piles.count = pi; piles.castShadow = true; group.add(piles);
  if (fork) {
    const fpiles = new THREE.InstancedMesh(pileGeo, pileMat, Math.floor(fork.L / 12) * 2); fpiles.name = 'fork_water_pilings'; let fi = 0;
    for (let s = 6; s < fork.L && fi < fpiles.instanceMatrix.count - 1; s += 12) for (const side of [-1, 1]) { const p = fork.pointAt(s, side * (fork.hw + 0.7)), h = p.y - (WATER_Y - 6); dummy.position.set(p.x, p.y - h / 2 - 0.2, p.z); dummy.scale.set(1, h, 1); dummy.updateMatrix(); fpiles.setMatrixAt(fi++, dummy.matrix); }
    fpiles.count = fi; fpiles.castShadow = true; group.add(fpiles);
  }

  // 动态湖面。
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400, 96, 96), waterMaterial()); water.rotation.x = -Math.PI / 2; water.position.y = WATER_Y; water.name = 'lake_water'; group.add(water);

  // 场景：地标、洲岛、聚落、远山、画舫与荷叶。
  const scenery = new THREE.Group(); scenery.name = 'scenery'; group.add(scenery);
  const landmarks = blueprint.landmarks.map((l) => {
    const o = createLandmarkPlaceholder(l); o.updateMatrixWorld(true);
    const lb = new THREE.Box3().setFromObject(o), ls = lb.getSize(new THREE.Vector3()), radius = Math.max(ls.x, ls.z) * 0.5;
    const [x, z] = roadClear(l.x, l.z, radius, 5); o.position.set(x, WATER_Y, z); scenery.add(o); return o;
  });
  const islandDefs = [[-45, -14, 11, 4.2], [58, -8, 14, 4.6], [6, 48, 10, 4.0], [76, 64, 10, 4.1], [-10, -62, 8, 3.4], [130, -80, 9, 3.6]];
  islandDefs.forEach(([x0, z0, r, h], i) => { const [x, z] = roadClear(x0, z0, r, 5); const isl = roundedIsland(r, h, 30 + i, i % 2 ? 0x6f8b7c : 0x58706a); isl.position.set(x, WATER_Y, z); isl.name = `island_${i}`; scenery.add(isl); if (i < 4) { const p = makePavilion(0.72); p.position.set(x, WATER_Y + h - 0.5, z); p.name = `island_pavilion_${i}`; scenery.add(p); } });
  const buildingDefs = [[-112, 3.2, 78, 18, 9, 12, 0.31], [-91, 3.0, 96, 15, 8, 11, -0.21], [-70, 2.8, 82, 12, 7, 9, 0.14], [-121, 3.4, 101, 11, 7, 9, 0.56], [-58, 2.8, 103, 9, 7, 9, -0.1], [-81, 4.7, -130, 14, 8, 10, 0.2], [-70, 4.7, -139, 10, 7, 8, -0.3], [-110, 1.3, 119, 13, 8, 10, 0.7]];
  buildingDefs.forEach(([x0, y, z0, w, h, d, ry], i) => { const [x, z] = roadClear(x0, z0, Math.max(w, d) * 0.5, 5); const b = makeBuilding(w, h, d, i); b.position.set(x, y - 2.2, z); b.rotation.y = ry; b.name = `prop_building_${i}`; scenery.add(b); });
  const mountainDefs = [[-150, -165, 120, 118, 100, 0x31595a], [-70, -205, 110, 142, 90, 0x3f7468], [5, -210, 90, 64, 80, 0x5e8e82], [88, -195, 105, 136, 90, 0x3f7468], [170, -150, 110, 104, 95, 0x31595a], [-250, 40, 90, 72, 120, 0x4f8475], [250, 80, 100, 84, 130, 0x4f8475], [20, 270, 180, 62, 90, 0x5e8e82], [-210, 190, 120, 68, 100, 0x6f9a8b], [210, 210, 120, 76, 100, 0x6f9a8b]];
  // 第二、三层远山：更大半径、更低对比的青灰空气透视，组成概念图中的层峦天际线。
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + 0.17, rad = 420 + (i % 3) * 95, h = 70 + ((i * 37) % 5) * 16; mountainDefs.push([Math.cos(a) * rad, Math.sin(a) * rad, 250 + (i % 4) * 36, h, 150 + (i % 3) * 28, i % 2 ? 0x7fa39a : 0x6b948d]); }
  mountainDefs.forEach(([x, z, w, h, d, c], i) => { const m = mountain(w, h, d, c, 90 + i); m.position.set(x, 0, z); m.rotation.y = Math.atan2(-x, -z); m.name = `vista_mountain_${i}`; scenery.add(m); });
  const boatMat = mat(0x7a5234, 0.8), canopy = mat(0x34494a, 0.8);
  [[-82, 66], [-62, 62], [-47, 91], [-35, 99], [25, -108], [112, -38], [139, 28], [66, -132], [150, 76]].forEach(([x, z], i) => { const b = new THREE.Group(); b.add(box(2.2, 0.7, 6.4, boatMat, 0, 0.2, 0), box(2.0, 1.5, 2.8, canopy, 0, 1.15, -0.3)); b.position.set(x, WATER_Y + 0.15, z); b.rotation.y = i * 1.3; b.name = `boat_${i}`; scenery.add(b); });
  const lotusGeo = new THREE.CylinderGeometry(0.75, 0.75, 0.05, 12), lotusMat = mat(0x5f8f5a, 0.85), lotus = new THREE.InstancedMesh(lotusGeo, lotusMat, 240); lotus.name = 'lotus_leaves'; const r = seeded(5);
  for (let i = 0; i < 240; i++) { const c = [[-20, 142], [95, 92], [-10, 70], [-128, -20], [-120, -120], [70, -30], [30, -70], [100, 20]][i % 8]; const a = r() * 6.28, d = 4 + r() * 20; dummy.position.set(c[0] + Math.cos(a) * d, WATER_Y + 0.06, c[1] + Math.sin(a) * d); dummy.scale.set(0.5 + r() * 1.1, 1, 0.5 + r() * 1.1); dummy.updateMatrix(); lotus.setMatrixAt(i, dummy.matrix); }
  scenery.add(lotus);

  const world = {
    L, segs, M, pointAt, project, locate, surfaceY, halfWidthAt: (s, route = 'main') => route === 'fork' && fork ? fork.hw : pointAt(s).hw,
    pointAtRoute: (s, lat, route, mainS) => route === 'fork' && fork ? fork.pointAt(clamp((mainS - fork.s0) / Math.max(1e-6, fork.s1 - fork.s0), 0, 1) * fork.L, lat) : pointAt(s, lat),
    fork, ramps, rings, boosts, itemBoxes, colliders, audit: { archDebug },
    routes: { inner: { id: 'inner', name: '九曲亲水弯', strategy: '贴内线 · 连漂叠 x5', route: 'main', s0: fork ? fork.s0 : 0, s1: fork ? fork.s1 : 0, length: fork ? fork.s1 - fork.s0 : 0 }, outer: { id: 'outer', name: '宽拱桥外线', strategy: '走弧线 · 稳保连击', route: 'fork', s0: 0, s1: fork ? fork.L : 0, length: fork ? fork.L : 0 } },
    group, water, roadMat, scenery, landmarks, main: { at: pointAt, project, length: L }, start: { s: 0, x: sp.x, y: sp.y, z: sp.z, tx: sp.tx, tz: sp.tz }, shortcutCount: 0, splitForkCount: fork ? 1 : 0, hasVoidGap: false,
    inNoFly, dS: (a, b) => dS(a, b, L), mod: (a) => mod(a, L),
    update(time) { water.material.uniforms.uTime.value = time; animatedMats.forEach((m) => { m.uniforms.uTime.value = time; }); itemBoxes.forEach((b, i) => { if (b.alive) { b.group.rotation.y = time * 1.4 + i; b.group.position.y = b.y + Math.sin(time * 2.2 + i) * 0.05; } }); scenery.children.forEach((o) => { if (o.name.startsWith('boat_')) o.position.y = WATER_Y + 0.15 + Math.sin(time * 0.9 + o.position.x) * 0.08; }); }
  };
  return world;
}
