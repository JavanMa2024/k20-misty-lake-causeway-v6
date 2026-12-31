import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const MOODS = {
  day: { zenith: '#7fb5b1', mid: '#c7dccb', horizon: '#f3e2b8', fogD: 0.0030, sun: '#ffd9a0', sunI: 2.35, sunY: 24, hemiSky: '#b5d6cc', hemiGround: '#4f7f72', hemiI: 1.02, env: 1.0, exposure: 0.90, bloom: [1.85, 0.14, 0.32], glow: 0.12, rain: 0, wet: 0, stars: 0, ray: 0.10, water: ['#4db6ac', '#1a535c', '#fff1cf'], wave: 1 },
  sunset: { zenith: '#5f7f92', mid: '#e8b184', horizon: '#ffd39a', fogD: 0.0024, sun: '#ffb46a', sunI: 2.3, sunY: 11, hemiSky: '#f0b08a', hemiGround: '#5d6670', hemiI: 0.9, env: 0.92, exposure: 0.92, bloom: [1.55, 0.20, 0.36], glow: 0.95, rain: 0, wet: 0, stars: 0, ray: 0.16, water: ['#d59a78', '#27505a', '#ffd08a'], wave: 1.15 },
  rain: { zenith: '#4f6468', mid: '#7f9394', horizon: '#aebbb8', fogD: 0.0084, sun: '#b9c9c8', sunI: 0.42, sunY: 38, hemiSky: '#9fb4b5', hemiGround: '#42595a', hemiI: 0.72, env: 1.08, exposure: 0.90, bloom: [1.65, 0.18, 0.35], glow: 1.9, rain: 1, wet: 1, stars: 0, ray: 0, water: ['#6f9f9b', '#1d444b', '#dfe9e4'], wave: 1.7 },
  night: { zenith: '#0b1730', mid: '#1b3550', horizon: '#31505a', fogD: 0.0018, sun: '#9fc4e8', sunI: 0.58, sunY: 34, hemiSky: '#4f6f94', hemiGround: '#17302f', hemiI: 0.48, env: 1.12, exposure: 0.90, bloom: [1.25, 0.28, 0.42], glow: 2.4, rain: 0, wet: 0.25, stars: 1, ray: 0.04, water: ['#24545c', '#0b2530', '#b9d7ef'], wave: 0.8 }
};
const COLOR_KEYS = ['zenith', 'mid', 'horizon', 'sun', 'hemiSky', 'hemiGround'];
const NUM_KEYS = ['fogD', 'sunI', 'sunY', 'hemiI', 'env', 'exposure', 'glow', 'rain', 'wet', 'stars', 'ray', 'wave'];

const SKY_VERT = 'varying vec3 vDir; void main(){ vDir=normalize(position); vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position=p.xyww; }';
const SKY_FRAG = `
precision highp float; varying vec3 vDir; uniform vec3 uZenith,uMid,uHorizon,uSunDir,uSunColor; uniform float uTime,uStars,uRain;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.55+noise(p*2.1)*.27+noise(p*4.3)*.18;}
void main(){vec3 d=normalize(vDir);float h=clamp(d.y,0.0,1.0);
 vec3 col=mix(uHorizon,uMid,smoothstep(.015,.2,h));col=mix(col,uZenith,smoothstep(.2,.78,h));
 float sun=max(dot(d,normalize(uSunDir)),0.0);col+=uSunColor*(pow(max(sun,.0001),12.0)*.20+pow(max(sun,.0001),190.0)*.72)*(1.0-uRain);
 // 国风横向云带与卷云：低仰角留白，不使用场景椭圆球云。
 vec2 uv=d.xz/(abs(d.y)+.24);float band=smoothstep(.035,.16,d.y)*(1.0-smoothstep(.40,.68,d.y));
 float cloud=fbm(vec2(uv.x*.72+uTime*.004,uv.y*1.55));float wisps=smoothstep(.50,.70,cloud)*band;
 float curl=.5+.5*sin(uv.x*2.6+sin(uv.y*3.2)*1.7+uTime*.012);wisps*=.62+.38*curl;
 vec3 cloudCol=mix(vec3(.96,.92,.82),uHorizon,.30)+uSunColor*pow(max(sun,.0001),5.0)*.22;col=mix(col,cloudCol,wisps*(.80-.42*uRain));
 float grain=hash(gl_FragCoord.xy*.37)*.028;col+=vec3(grain,grain*.9,grain*.6)*(1.0-uRain);
 vec2 sp=vec2(atan(d.z,d.x)*90.0,d.y*150.0);float star=step(.9965,hash(floor(sp)))*smoothstep(.08,.35,d.y);col+=vec3(.8,.9,1.0)*star*uStars*(.6+.4*sin(uTime*2.0+hash(floor(sp))*30.0));
 if(d.y<0.0)col=uHorizon;gl_FragColor=vec4(col,1.0);}`;
const RAIN_VERT = 'attribute float aSeed;attribute float aEnd;uniform float uTime;varying float vA;void main(){vec3 p=position;p.y=mod(p.y-uTime*(26.0+aSeed*8.0),26.0)-4.0;p.xz=mod(p.xz+vec2(1.8,.9)*uTime+32.0,64.0)-32.0;p+=normalize(vec3(.08,-1.0,.04))*aEnd*(1.45+aSeed*.65);vA=.35+aSeed*.45;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}';
const RAIN_FRAG = 'precision highp float;varying float vA;void main(){gl_FragColor=vec4(.84,.92,1.0,vA);}';
const QUAD_VERT = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';
const NAN_FRAG = 'uniform sampler2D tDiffuse;uniform vec2 uTexel;varying vec2 vUv;bool bad(vec4 v){return any(isnan(v))||any(isinf(v));}void main(){vec4 c=texture2D(tDiffuse,vUv);if(bad(c)){vec3 a=vec3(0.0);float w=0.0;for(int i=0;i<4;i++){vec2 o=i==0?vec2(uTexel.x*2.0,0.0):i==1?vec2(-uTexel.x*2.0,0.0):i==2?vec2(0.0,uTexel.y*2.0):vec2(0.0,-uTexel.y*2.0);vec4 n=texture2D(tDiffuse,vUv+o);if(!bad(n)){a+=n.rgb;w+=1.0;}}c=vec4(w>.5?a/w:vec3(.55,.65,.7),1.0);}c.rgb=clamp(c.rgb,vec3(0.0),vec3(10.0));c.a=1.0;gl_FragColor=c;}';
const GOD_FRAG = `precision highp float;uniform sampler2D tDiffuse;uniform vec2 uSunUv;uniform vec3 uRayCol;uniform float uRayStrength;varying vec2 vUv;
void main(){vec4 base=texture2D(tDiffuse,vUv);float inFrame=smoothstep(-.12,.15,uSunUv.x)*smoothstep(1.12,.85,uSunUv.x)*smoothstep(-.12,.15,uSunUv.y)*smoothstep(1.12,.85,uSunUv.y);float str=uRayStrength*inFrame;if(str<.004){gl_FragColor=base;return;}
 vec2 delta=(vUv-uSunUv)*(.36/12.0),tc=vUv;float decay=1.0;vec3 acc=vec3(0.0);for(int i=0;i<12;i++){tc-=delta;if(tc.x<.002||tc.x>.998||tc.y<.002||tc.y>.998)break;vec3 s=texture2D(tDiffuse,tc).rgb;float lum=dot(s,vec3(.299,.587,.114));acc+=s*smoothstep(1.05,1.85,lum)*decay;decay*=.88;}acc/=12.0;
 vec3 o=base.rgb+acc*uRayCol*str*smoothstep(.85,0.0,length(vUv-uSunUv));if(any(isnan(o))||any(isinf(o)))o=base.rgb;gl_FragColor=vec4(min(o,vec3(10.0)),1.0);}`;

function neonEnvironment(renderer) {
  const s = new THREE.Scene(); s.background = new THREE.Color(0x05080d);
  const strip = (color, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshBasicMaterial({ color })); m.position.set(x, y, z); s.add(m); };
  strip(0xcfe8ff, 0, 9, 0, 18, 0.5, 1.2); strip(0x35d6c8, -10, 4, 0, 0.6, 7, 1.2); strip(0xe85a9a, 10, 4, 0, 0.6, 7, 1.2); strip(0xffc56a, 0, 3, -11, 12, 0.5, 0.6); strip(0x8fb8ff, 0, 5, 11, 12, 0.5, 0.6);
  const pm = new THREE.PMREMGenerator(renderer), tex = pm.fromScene(s, 0.04).texture; pm.dispose(); return tex;
}

function patchRoadMaterial(material, shared) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoadWorld;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRoadWorld=(modelMatrix*vec4(transformed,1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vRoadWorld;uniform sampler2D uReflTex;uniform vec2 uReflRes;uniform float uWetness,uRain,uTime;
float rh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float rn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(rh(i),rh(i+vec2(1,0)),f.x),mix(rh(i+vec2(0,1)),rh(i+vec2(1,1)),f.x),f.y);}
float rfbm(vec2 p){return rn(p)*.5+rn(p*2.07+3.1)*.3+rn(p*4.3+7.7)*.2;}
vec3 rippleLayer(vec2 wp,float cell,float t,float off){vec2 g=wp/cell,id=floor(g),gv=fract(g)-.5;vec3 acc=vec3(0.0);for(int iy=-1;iy<=1;iy++)for(int ix=-1;ix<=1;ix++){vec2 nb=vec2(float(ix),float(iy));vec4 h=vec4(rh(id+nb+off),rh(id+nb+off+1.7),rh(id+nb+off+4.2),rh(id+nb+off+9.1));float age=fract(t*(.85+.55*h.z)+h.w);vec2 rel=gv-nb-(h.xy-.5)*.68;float r=length(rel)*2.15,front=.04+.86*pow(max(age,.0001),.74),d=r-front,width=.055+.068*age;float env=(1.0-smoothstep(.04,.94,age))*smoothstep(0.0,.045,r);float p1=d/width,p2=(d+.11+.06*age)/(width*.83);float pulse=p1*exp(-p1*p1)+.46*p2*exp(-p2*p2);acc.xy+=rel/max(length(rel),.005)*pulse*env;acc.z+=max(0.0,-pulse)*env;}return acc;}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\nfloat wetPud=smoothstep(.24,.78,rfbm(vRoadWorld.xz*.071+vec2(rfbm(vRoadWorld.xz*.19)*1.7)));diffuseColor.rgb*=mix(1.0,mix(.72,.58,wetPud),uWetness);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,mix(.42,.24,wetPud),uWetness);')
      .replace('#include <opaque_fragment>', `vec3 rip=rippleLayer(vRoadWorld.xz,1.55,uTime,1.3)+.72*rippleLayer(vRoadWorld.xz,.88,uTime*1.18,7.9);vec2 screenUv=gl_FragCoord.xy/max(uReflRes,vec2(1.0));vec2 ruv=clamp(vec2(screenUv.x,1.0-screenUv.y)+rip.xy*(.026*mix(.45,1.0,wetPud)*uRain),.002,.998);vec3 sceneRefl=texture2D(uReflTex,ruv).rgb;sceneRefl=clamp(sceneRefl,vec3(0.0),vec3(1.6));float wetF=uWetness*smoothstep(.02,.35,uWetness);outgoingLight=mix(outgoingLight,sceneRefl,mix(.26,.72,wetPud)*wetF);float nearFade=1.0-smoothstep(14.0,58.0,length(vViewPosition));outgoingLight+=vec3(.68,.90,1.0)*rip.z*mix(.35,1.0,wetPud)*uRain*nearFade*.42;\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'k20-wet-road-v2'; material.needsUpdate = true;
}

export function createAtmosphere(sceneOrOpts, rendererArg, cameraArg) {
  const opts = sceneOrOpts?.isScene ? { scene: sceneOrOpts, renderer: rendererArg, camera: cameraArg } : sceneOrOpts;
  const { scene, renderer, camera } = opts;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x445555, 1), sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -65, right: 65, top: 65, bottom: -65, near: 1, far: 260 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.06; scene.add(hemi, sun, sun.target);
  const skyU = { uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uSunColor: { value: new THREE.Color() }, uTime: { value: 0 }, uStars: { value: 0 }, uRain: { value: 0 } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG })); sky.name = 'atmo_sky_dome'; sky.frustumCulled = false; sky.renderOrder = -100; scene.add(sky);
  const rainN = 1200, rp = new Float32Array(rainN * 6), rs = new Float32Array(rainN * 2), re = new Float32Array(rainN * 2);
  for (let i = 0; i < rainN; i++) { const x = Math.random() * 64, y = Math.random() * 26, z = Math.random() * 64, s = Math.random(); rp.set([x, y, z, x, y, z], i * 6); rs.set([s, s], i * 2); re.set([0, 1], i * 2); }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); rg.setAttribute('aSeed', new THREE.BufferAttribute(rs, 1)); rg.setAttribute('aEnd', new THREE.BufferAttribute(re, 1));
  const rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 } }, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG })); rain.name = 'atmo_rain'; rain.frustumCulled = false; rain.visible = false; scene.add(rain);

  const reflRT = new THREE.WebGLRenderTarget(640, 360, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: true }); reflRT.texture.generateMipmaps = false;
  const reflCam = new THREE.PerspectiveCamera(); const shared = { uReflTex: { value: reflRT.texture }, uReflRes: { value: new THREE.Vector2(1280, 720) }, uWetness: { value: 0 }, uRain: { value: 0 }, uTime: { value: 0 } };
  const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
  const nanGuard = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) } }, vertexShader: QUAD_VERT, fragmentShader: NAN_FRAG }); composer.addPass(nanGuard);
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.14, 0.32, 1.85); composer.addPass(bloom);
  const godRays = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uSunUv: { value: new THREE.Vector2(.5, .5) }, uRayCol: { value: new THREE.Color('#ffe2a8') }, uRayStrength: { value: 0 } }, vertexShader: QUAD_VERT, fragmentShader: GOD_FRAG }); composer.addPass(godRays);
  const speedFilterPass = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uLevel: { value: 0 }, uBurst: { value: 0 }, uJade: { value: new THREE.Color('#2ec4b6') }, uGold: { value: new THREE.Color('#e2b04a') } }, vertexShader: QUAD_VERT, fragmentShader: `precision highp float;uniform sampler2D tDiffuse;uniform float uLevel,uBurst;uniform vec3 uJade,uGold;varying vec2 vUv;void main(){vec4 base=texture2D(tDiffuse,vUv);float fx=clamp(uLevel+uBurst*.35,0.0,1.0);vec2 d=vUv-vec2(.5,.52);float dist=length(d),mask=smoothstep(.24,.82,dist)*fx;if(mask<.002){gl_FragColor=base;return;}vec2 span=d*.095*mask;vec3 col=base.rgb;float w=1.0;for(int i=1;i<=10;i++){float k=float(i)/10.0,wi=1.0-k*.55;col+=texture2D(tDiffuse,clamp(vUv-span*k,.002,.998)).rgb*wi;w+=wi;}col/=w;col=mix(col,col*vec3(.92,1.04,1.02),mask*.3);col+=mix(uJade,uGold,.5+.5*sin(atan(d.y,d.x)*2.0+.6))*smoothstep(.52,.92,dist)*fx*.045;col=clamp(col,vec3(0.0),vec3(10.0));if(any(isnan(col))||any(isinf(col)))col=base.rgb;gl_FragColor=vec4(col,1.0);}` }); composer.addPass(speedFilterPass); composer.addPass(new OutputPass());

  let world = null, mood = 'day', target = MOODS.day, glowMats = [], focus = new THREE.Vector3(), time = 0, dayEnv = null; const sunOffset = new THREE.Vector3(), state = { colors: {}, nums: {} };
  COLOR_KEYS.forEach((k) => { state.colors[k] = new THREE.Color(target[k]); }); NUM_KEYS.forEach((k) => { state.nums[k] = target[k]; });
  const nightEnv = neonEnvironment(renderer);
  new THREE.TextureLoader().load('./textures/sky_dome.jpg', (t) => { t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; const pm = new THREE.PMREMGenerator(renderer); dayEnv = pm.fromEquirectangular(t).texture; pm.dispose(); t.dispose(); if (mood === 'day' || mood === 'sunset') scene.environment = dayEnv; });
  function collectGlow() { glowMats = []; scene.traverse((o) => { if (!o.isMesh) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { const n = `${m.name} ${o.name}`.toLowerCase(); if (/_emissive|emissive_|lantern|window|bulb/.test(n) && !/stylizedbaked|itembox|gift|road|rail/.test(n) && m.emissive) glowMats.push(m); }); }); }
  function applyWater() { if (!world?.water?.material?.uniforms) return; const u = world.water.material.uniforms, c = state.colors; u.uShallow.value.copy(c.water0); u.uDeep.value.copy(c.water1); if (u.uSpecular) u.uSpecular.value.copy(c.water2); if (u.uWave) u.uWave.value = state.nums.wave; u.uFogColor.value.copy(c.horizon); u.uFogDensity.value = state.nums.fogD; if (u.uSunDir) u.uSunDir.value.copy(skyU.uSunDir.value); }
  function applyState() { const c = state.colors, n = state.nums; skyU.uZenith.value.copy(c.zenith); skyU.uMid.value.copy(c.mid); skyU.uHorizon.value.copy(c.horizon); skyU.uSunColor.value.copy(c.sun); skyU.uStars.value = n.stars; skyU.uRain.value = n.rain; hemi.color.copy(c.hemiSky); hemi.groundColor.copy(c.hemiGround); hemi.intensity = n.hemiI; sun.color.copy(c.sun); sun.intensity = n.sunI; if (!scene.fog) scene.fog = new THREE.FogExp2(0xffffff, 0.003); scene.fog.color.copy(c.horizon); scene.fog.density = n.fogD; scene.environmentIntensity = n.env; renderer.toneMappingExposure = n.exposure; bloom.threshold = target.bloom[0]; bloom.strength = target.bloom[1]; bloom.radius = target.bloom[2]; rain.visible = n.rain > 0.02; shared.uWetness.value = n.wet; shared.uRain.value = n.rain; godRays.uniforms.uRayStrength.value = n.ray; glowMats.forEach((m) => { m.emissiveIntensity = n.glow; }); applyWater(); }
  function setMood(name) { mood = MOODS[name] ? name : 'day'; target = MOODS[mood]; if (mood === 'night' || mood === 'rain') scene.environment = nightEnv; else if (dayEnv) scene.environment = dayEnv; }
  function resize(w, h, pr) { composer.setPixelRatio(pr); composer.setSize(w, h); bloom.setSize(w, h); nanGuard.uniforms.uTexel.value.set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr)); reflRT.setSize(Math.max(2, Math.floor(w * pr * .5)), Math.max(2, Math.floor(h * pr * .5))); shared.uReflRes.value.set(w * pr, h * pr); }
  function renderReflection() { if (state.nums.wet < 0.03) return; const hidden = []; scene.traverse((o) => { if (o.visible && /^(road_main|road_deck_under|road_shoulder|soffit_deck|bridge_skirt|bridge_piers|water_pilings|fork_water_pilings|lake_water|atmo_rain|panorama_horizon_base)/.test(o.name)) { o.visible = false; hidden.push(o); } }); const mirrorY = Math.min(focus.y, camera.position.y - .15), dir = new THREE.Vector3(); camera.getWorldDirection(dir); reflCam.fov = camera.fov; reflCam.aspect = camera.aspect; reflCam.near = camera.near; reflCam.far = camera.far; reflCam.updateProjectionMatrix(); reflCam.position.set(camera.position.x, 2 * mirrorY - camera.position.y, camera.position.z); reflCam.up.set(0, 1, 0); reflCam.lookAt(camera.position.x + dir.x * 20, 2 * mirrorY - (camera.position.y + dir.y * 20), camera.position.z + dir.z * 20); const shadows = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false; try { renderer.setRenderTarget(reflRT); renderer.render(scene, reflCam); } finally { renderer.setRenderTarget(null); renderer.shadowMap.enabled = shadows; hidden.forEach((o) => { o.visible = true; }); } }
  function update(dt, focusPoint) { time += dt; focus.copy(focusPoint); const k = Math.min(1, dt * 3.2); COLOR_KEYS.forEach((key) => state.colors[key].lerp(new THREE.Color(target[key]), k)); ['water0', 'water1', 'water2'].forEach((key, i) => { if (!state.colors[key]) state.colors[key] = new THREE.Color(target.water[i]); state.colors[key].lerp(new THREE.Color(target.water[i]), k); }); NUM_KEYS.forEach((key) => { state.nums[key] += (target[key] - state.nums[key]) * k; }); const az = THREE.MathUtils.degToRad(38), el = THREE.MathUtils.degToRad(state.nums.sunY); sunOffset.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(120); skyU.uSunDir.value.copy(sunOffset).normalize(); sky.position.copy(camera.position); skyU.uTime.value = time; rain.position.copy(camera.position); rain.material.uniforms.uTime.value = time; shared.uTime.value = time; sun.position.copy(focus).add(sunOffset); sun.target.position.copy(focus); applyState(); const p = sunOffset.clone().multiplyScalar(1000).add(camera.position).project(camera); godRays.uniforms.uSunUv.value.set(p.x * .5 + .5, p.y * .5 + .5); godRays.enabled = state.nums.ray > 0.004 && p.z < 1; }
  function setSpeedFx(level = 0, isNitro = false, burst = 0) { speedFilterPass.uniforms.uLevel.value = Math.max(0, Math.min(1, level)); speedFilterPass.uniforms.uBurst.value = Math.max(0, Math.min(1, burst)); speedFilterPass.enabled = level > 0.001 || burst > 0.001 || isNitro; }
  function render() { renderReflection(); composer.render(); }
  function setWorld(w) { world = w; if (world.roadMat) { patchRoadMaterial(world.roadMat, shared); world.roadMat.envMapIntensity = 0.16; } collectGlow(); applyState(); }
  setMood('day'); applyState();
  return { setMood, setWorld, update, render, resize, collectGlow, setSpeedFx, get mood() { return mood; }, get lookdev() { return true; } };
}
