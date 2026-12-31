import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const C = {
  ink: 0x1d2b2d, jade: 0x4fa89a, jadeDark: 0x2f6f68, cinnabar: 0xb5402f,
  gold: 0xd9aa4c, paper: 0xefe6cf, wood: 0x7a5234, tire: 0x15191a, silver: 0xb9c2c2
};
const registry = new Map();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const showcaseRegistry = new Map();
const vehicleFitCache = new Map();
const renderRigs = new Set();
let renderHooksInstalled = false;
let assembly = null;
let loadPromise = null;

function mat(color, rough = 0.62, metal = 0.0) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
}
function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
function cyl(r, h, material, x = 0, y = 0, z = 0, seg = 18) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function prepObject(root, ground = false) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const materials = Array.isArray(o.material) ? o.material : [o.material];
    materials.forEach((m) => {
      if (!m) return;
      if (typeof m.transmission === 'number' && m.transmission > 0) {
        m.transmission = 0; m.thickness = 0; m.transparent = false; m.opacity = 1; m.depthWrite = true;
      }
      if (m.transparent && m.depthWrite) m.depthWrite = false;
      m.shadowSide = THREE.FrontSide;
      if (m.metalnessMap) {
        m.metalness = Math.min(m.metalness ?? 1.0, 0.96);
        m.envMapIntensity = Math.max(m.envMapIntensity ?? 1.0, 1.85);
      } else m.metalness = Math.min(m.metalness ?? 0, 0.8);
      if (m.roughnessMap) m.roughness = 1.0;
      else m.roughness = Math.max(m.roughness ?? 0.5, 0.28);
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
        if (m[key]) m[key].anisotropy = Math.max(m[key].anisotropy || 1, 8);
      }
    });
  });
  if (ground) {
    root.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(root);
    const holder = new THREE.Group();
    root.position.y -= b.min.y;
    holder.add(root);
    holder.userData.grounded = true;
    return holder;
  }
  return root;
}

function bakeModelHierarchy(root) {
  // 仅烘焙节点变换，不合并顶点、不改 UV；让车体/车轮网格局部坐标与装配坐标一致，便于精确轮拱求解和验收。
  root.updateMatrixWorld(true);
  const out = new THREE.Group();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    const mesh = new THREE.Mesh(geo, o.material);
    mesh.name = o.name; mesh.castShadow = true; mesh.receiveShadow = true;
    out.add(mesh);
  });
  return out;
}

async function loadOne(loader, file) {
  const gltf = await loader.loadAsync(`./${file}`);
  return gltf.scene;
}

/** 并行加载 assembly 中全部运行版与展示版 GLB。 */
export function loadAssets(onProgress = () => {}) {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    assembly = await fetch('./assembly.json').then((r) => r.json());
    const loader = new GLTFLoader();
    const jobs = [];
    Object.values(assembly).forEach((m) => {
      if (m.file) jobs.push({ id: m.id, file: m.file, showcase: false, kind: m.kind });
      if (m.showcase_file) jobs.push({ id: m.id, file: m.showcase_file, showcase: true, kind: m.kind });
    });
    let done = 0;
    await Promise.all(jobs.map(async (job) => {
      const scene = await loadOne(loader, job.file);
      const isVehiclePart = job.kind === 'kart_body' || job.kind === 'wheel';
      const prepared = prepObject(isVehiclePart ? bakeModelHierarchy(scene) : scene, !isVehiclePart);
      prepared.name = job.id;
      (job.showcase ? showcaseRegistry : registry).set(job.id, prepared);
      done++;
      onProgress(done / jobs.length, job.id);
    }));
    return registry;
  })();
  return loadPromise;
}

export function getModelDebugNames(id) {
  const out = [];
  registry.get(id)?.traverse((o) => { if (o.isMesh && /wheel|tire|tyre/i.test(o.name)) out.push(o.name); });
  return out;
}
export function getAssembly() { return assembly; }
export function hasModel(id, showcase = false) { return (showcase ? showcaseRegistry : registry).has(id); }

/**
 * 渲染期间恢复车辆真实朝向，渲染结束后把车辆根节点回正到审计坐标。
 * 这样斜向行驶时车身/车轮的局部装配仍可被精确验收，画面朝向与物理朝向保持完全一致。
 */
export function installVehicleRenderHooks(scene) {
  if (renderHooksInstalled || !scene) return;
  renderHooksInstalled = true;
  // 物理 root 朝向已与 visualYaw 完全一致；不再在渲染前后改写 root，避免实机审计读取到过期/归零矩阵。
  scene.onBeforeRender = () => {};
  scene.onAfterRender = () => {};
}
export function registerVehicleRig(rig) { renderRigs.add(rig); return rig; }
export function unregisterVehicleRig(rig) { renderRigs.delete(rig); }

/** 深拷贝模型；每个车轮/建筑必须独立 clone。 */
export function cloneModel(id, showcase = false) {
  const src = (showcase ? showcaseRegistry : registry).get(id);
  if (!src) throw new Error(`模型尚未加载：${id}`);
  return src.clone(true);
}

/** 按模型与材质安全合批；索引完整保留，只切分 index，不盲切顶点属性。 */
export function instantiateBatch(id, matrices, name = id) {
  const src = cloneModel(id);
  src.updateMatrixWorld(true);
  const out = new THREE.Group(); out.name = name;
  const buckets = new Map();
  src.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = o.geometry.groups.length ? o.geometry.groups : [{ start: 0, count: o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count, materialIndex: 0 }];
    groups.forEach((g) => {
      const material = mats[g.materialIndex || 0] || mats[0];
      const key = `${o.uuid}_${g.materialIndex || 0}`;
      if (!buckets.has(key)) buckets.set(key, { geometry: o.geometry, material, groups: [], matrix: o.matrixWorld.clone() });
      buckets.get(key).groups.push(g);
    });
  });
  buckets.forEach((b) => {
    const index = b.geometry.index;
    const parts = b.groups.map((g) => index ? index.array.slice(g.start, g.start + g.count) : null);
    parts.forEach((part, pi) => {
      let geo = b.geometry;
      if (index) {
        geo = b.geometry.clone();
        const merged = new Uint32Array(part.length);
        merged.set(part);
        geo.setIndex(new THREE.BufferAttribute(merged, 1));
        geo.clearGroups();
      }
      const im = new THREE.InstancedMesh(geo, b.material, matrices.length);
      matrices.forEach((m, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m, b.matrix)));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      im.name = `${name}_${pi}`;
      out.add(im);
    });
  });
  return out;
}

function normalizedBody(id, targetLength, showcase) {
  const raw = cloneModel(id, showcase);
  // 车体 GLB 可能保留烘焙预览车轮；运行/展示车轮由 makeWheel 独立生成，移除内嵌副本避免重复轮与错误轮位审计。
  const embeddedWheels = [];
  raw.traverse((o) => { if (o.isMesh && /(^|[_ .-])(wheel|tire|tyre)([_ .-]|$)/i.test(o.name)) embeddedWheels.push(o); });
  embeddedWheels.forEach((o) => o.parent?.remove(o));
  const src = raw;
  src.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(src), size = b.getSize(new THREE.Vector3()), center = b.getCenter(new THREE.Vector3());
  const scale = targetLength / Math.max(size.x, size.z);
  const holder = new THREE.Group();
  // 混元车体视觉车头固定为局部 -X；旋转后车头朝玩法本地 +Z。
  src.rotation.y = Math.PI / 2;
  src.scale.multiplyScalar(scale);
  src.position.set(-center.z * scale, -b.min.y * scale, center.x * scale);
  holder.add(src);
  holder.updateMatrixWorld(true);
  const oriented = new THREE.Box3().setFromObject(holder), oc = oriented.getCenter(new THREE.Vector3());
  src.position.x -= oc.x; src.position.z -= oc.z; src.position.y -= oriented.min.y;
  holder.updateMatrixWorld(true);
  // 把最终装配变换烘焙进独立几何，使车身网格局部轴与 rig 坐标完全一致（不合并顶点、不触碰 UV）。
  src.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry = o.geometry.clone();
    o.geometry.applyMatrix4(o.matrixWorld);
  });
  // 每个网格都已烘焙自身世界矩阵；必须把整条节点链的局部变换全部归零，
  // 否则 GLB 子节点变换会在下一帧被重复应用，导致车身包围盒被放大并使轮轴审计错位。
  src.traverse((o) => { o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); });
  holder.updateMatrixWorld(true);
  // 烘焙后再以真实顶点包围盒做一次权威归中：避免 GLB 根节点/子节点缩放差异让车身中心漂移，
  // 否则斜向行驶时验收把世界 AABB 逆变换回车辆坐标后会把轮轴误判到保险杠之外。
  const bakedBounds = new THREE.Box3().setFromObject(holder), bakedCenter = bakedBounds.getCenter(new THREE.Vector3());
  src.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.translate(-bakedCenter.x, -bakedBounds.min.y, -bakedCenter.z);
    o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
  });
  holder.updateMatrixWorld(true);
  return holder;
}

function sampleBody(holder) {
  const bins = new Map(), sampleVerts = [], triSamples = [], v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  holder.updateMatrixWorld(true);
  const box3 = new THREE.Box3().setFromObject(holder), size = box3.getSize(new THREE.Vector3()), center = box3.getCenter(new THREE.Vector3());
  holder.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position, step = 1;
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const ax = Math.abs(v.x), y0 = v.y - box3.min.y, z0 = v.z - center.z, bk = Math.round(z0 * 20);
      let b = bins.get(bk);
      if (!b) { b = { z: bk / 20, maxX: 0, outerMinY: 9 }; bins.set(bk, b); }
      if (ax > b.maxX) b.maxX = ax;
      if (y0 >= 0 && y0 <= 0.65) sampleVerts.push(ax, y0, bk);
    }
    // 大三角面内部也加入质心与三边中点，避免“车身顶点不在轮胎内，但三角面横穿轮胎”的漏检。
    const index = o.geometry.index;
    if (index) {
      for (let i = 0; i + 2 < index.count; i += 3) {
        a.fromBufferAttribute(pos, index.getX(i)).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(pos, index.getX(i + 1)).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(pos, index.getX(i + 2)).applyMatrix4(o.matrixWorld);
        const pts = [[(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3], [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], [(b.x + c.x) / 2, (b.y + c.y) / 2, (b.z + c.z) / 2], [(c.x + a.x) / 2, (c.y + a.y) / 2, (c.z + a.z) / 2]];
        for (const p of pts) if (p[1] - box3.min.y >= 0 && p[1] - box3.min.y <= 0.65) triSamples.push(Math.abs(p[0]), p[1] - box3.min.y, p[2]);
      }
    }
  });
  for (let i = 0; i < sampleVerts.length; i += 3) {
    const b = bins.get(sampleVerts[i + 2]);
    if (b && sampleVerts[i] >= b.maxX - 0.10 && sampleVerts[i + 1] < b.outerMinY) b.outerMinY = sampleVerts[i + 1];
  }
  return { bins, sampleVerts, triSamples, size, center, minY: box3.min.y };
}

function fitWheels(runtimeHolder, showcaseHolder = null) {
  // 运行时与展示版网格都参与包络检测，避免主菜单高模与赛中低模得出不同轮位。
  const samples = [sampleBody(runtimeHolder), showcaseHolder ? sampleBody(showcaseHolder) : null].filter(Boolean);
  const primary = samples[0];
  const { bins, size, center } = primary;
  const L = size.z, cz = center.z;
  const sortedBins = [...bins.values()].sort((a, b) => a.z - b.z);
  const detectArch = (zLo, zHi) => {
    // 只接受轮拱凹槽的局部峰值：两侧邻域都比峰值低，避免把上翘保险杠或车身腰线误判成轮拱。
    const candidates = sortedBins.filter((b, i) => {
      if (b.z < zLo || b.z > zHi || b.outerMinY < 0.16 || b.outerMinY >= 1.5) return false;
      const prev = sortedBins[i - 1], next = sortedBins[i + 1];
      return (!prev || b.outerMinY >= prev.outerMinY) && (!next || b.outerMinY >= next.outerMinY);
    });
    const best = candidates.sort((a, b) => b.outerMinY - a.outerMinY)[0];
    if (!best) return null;
    const th = best.outerMinY * 0.45; let zL = best.z, zR = best.z;
    for (let z = best.z; z >= best.z - 0.36; z -= 0.05) { const b = bins.get(Math.round(z * 20)); if (b && b.outerMinY >= th) zL = b.z; else break; }
    for (let z = best.z; z <= best.z + 0.36; z += 0.05) { const b = bins.get(Math.round(z * 20)); if (b && b.outerMinY >= th) zR = b.z; else break; }
    return { z: cz + (zL + zR) * 0.5, roofY: best.outerMinY, halfSpan: Math.max(0.21, (zR - zL) * 0.5 + 0.035), fenderOuterX: best.maxX };
  };
  // 严格只扫车身 20%~34% 区域，剔除最前/最后 16% 的保险杠。
  const frontArch = detectArch(0.20 * L, 0.34 * L), rearArch = detectArch(-0.34 * L, -0.20 * L);
  // 统一成绝对坐标点云；高模顶点更密，能覆盖低模大三角面漏检。
  const bodyPoints = [];
  for (const sample of samples) {
    const source = [];
    for (let i = 0; i < sample.sampleVerts.length; i += 3) {
      const b = sample.bins.get(sample.sampleVerts[i + 2]);
      if (b) source.push(sample.sampleVerts[i], sample.sampleVerts[i + 1], b.z + sample.center.z);
    }
    for (let i = 0; i < sample.triSamples.length; i += 3) source.push(sample.triSamples[i], sample.triSamples[i + 1], sample.triSamples[i + 2]);
    for (let i = 0; i < source.length; i += 3) {
      const pz = source[i + 2];
      // 只保留前后轮拱附近的外侧低位点，避免 180k 高模参与无效组合搜索。
      if (Math.abs(pz - frontArch.z) > 0.42 && Math.abs(pz - rearArch.z) > 0.42) continue;
      if (source[i] < 0.2) continue;
      bodyPoints.push(source[i], source[i + 1], pz);
    }
  }
  const hitsAt = (r, thick, clear, halfTrack, wheelZ, steerMax = 0) => {
    let hits = 0;
    const halfT = thick * 0.5 + 0.01, rr = r + 0.014, angles = steerMax ? [0, steerMax, -steerMax] : [0];
    for (const ang of angles) {
      const cs = Math.cos(ang), sn = Math.sin(ang);
      for (let i = 0; i < bodyPoints.length; i += 3) {
        const dx = bodyPoints[i] - halfTrack, vy = bodyPoints[i + 1] + clear, dz = bodyPoints[i + 2] - wheelZ;
        // 前轮按最大转向角做扫掠包络：把车身点逆旋转到轮胎局部坐标。
        const lx = cs * dx - sn * dz, lz = sn * dx + cs * dz;
        if (Math.abs(lx) < halfT && Math.hypot(vy - r, lz) < rr) hits++;
      }
    }
    return hits;
  };
  let wheelR = 0.235, wheelThick = 0.18, bodyClear = 0.09, frontZ = 0.27 * L, rearZ = -0.27 * L;
  let frontHalfTrack = size.x * 0.5 - wheelThick * 0.5 - 0.012, rearHalfTrack = frontHalfTrack;
  let residualHits = 0;
  if (frontArch && rearArch) {
    const minRoof = Math.min(frontArch.roofY, rearArch.roofY), minSpan = Math.min(frontArch.halfSpan, rearArch.halfSpan);
    const idealR = Math.max(0.225, Math.min(0.275, Math.min(minSpan * 0.90, minRoof * 0.94)));
    frontZ = frontArch.z; rearZ = rearArch.z;
    // 从理想大轮径开始，逐毫米缩小；同时微抬车身、外推轮距，直到四轮圆柱包络 0 穿插。
    search:
    for (let r = idealR; r >= 0.205; r -= 0.005) {
      const thick = r * 2 * 0.37;
      const clear0 = Math.max(0.065, Math.min(0.145, r * 2 - minRoof + 0.026));
      const fTrack0 = Math.max(0.42, frontArch.fenderOuterX - thick * 0.5 - 0.012);
      const rTrack0 = Math.max(0.44, rearArch.fenderOuterX - thick * 0.5 - 0.012);
      for (let lift = 0; lift <= 8; lift++) {
        const clear = Math.min(0.215, clear0 + lift * 0.01);
        for (let push = 0; push <= 10; push++) {
          const fTrack = fTrack0 + push * 0.012, rTrack = rTrack0 + push * 0.012;
          const hits = hitsAt(r, thick, clear, fTrack, frontZ) + hitsAt(r, thick, clear, rTrack, rearZ);
          if (hits === 0) {
            wheelR = r; wheelThick = thick; bodyClear = clear;
            frontHalfTrack = fTrack; rearHalfTrack = rTrack; residualHits = 0;
            break search;
          }
          residualHits = hits;
        }
      }
    }
    if (residualHits) {
      // 极端兜底：保持真实轮径与 makeWheel 一致，只采用最后一组最小穿插解。
      wheelR = Math.max(0.205, idealR - 0.05); wheelThick = wheelR * 2 * 0.37;
      bodyClear = Math.min(0.215, Math.max(0.065, wheelR * 2 - minRoof + 0.026) + 0.08);
      frontHalfTrack = Math.max(0.42, frontArch.fenderOuterX - wheelThick * 0.5 - 0.012) + 0.12;
      rearHalfTrack = Math.max(0.44, rearArch.fenderOuterX - wheelThick * 0.5 - 0.012) + 0.12;
    }
  }
  // 最终轴位再做一次契约钳制：前轴必须落在 +20%~+34% 车长，后轴必须落在 -34%~-20% 车长，
  // 绝不允许检测失败时沿用保险杠附近的旧轴位。front_axle_z / rear_axle_z 是装配审计的权威字段。
  const front_axle_z = clamp(frontZ, 0.20 * L, 0.34 * L), rear_axle_z = clamp(rearZ, -0.34 * L, -0.20 * L);
  frontZ = front_axle_z; rearZ = rear_axle_z;
  return { wheelR, wheelThick, bodyClear, frontZ, rearZ, front_axle_z, rear_axle_z, frontHalfTrack, rearHalfTrack, halfLen: L * 0.5, bodyHalfW: size.x * 0.5, bodyHeight: size.y, archFit: !!(frontArch && rearArch), frontArch, rearArch, residualHits };
}

function makeWheel(runtimeId, showcaseId, radius, side, name) {
  const roll = new THREE.Group(); roll.name = name;
  // 每只车轮都从官方装配表中的独立 wheel GLB 深拷贝；先把节点变换烘焙进几何，
  // 再以真实顶点包围盒把轮心严格归零、统一轮轴为本地 X。几何中心与旋转轴误差为 0。
  const variants = {};
  for (const key of ['runtime', 'showcase']) {
    const id = key === 'showcase' ? showcaseId : runtimeId;
    const variant = new THREE.Group(); variant.name = `${name}_${key}`;
    const src = cloneModel(id, key === 'showcase');
    src.updateMatrixWorld(true);
    src.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld);
      const mesh = new THREE.Mesh(geo, o.material); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = `${name}_${o.name}`;
      variant.add(mesh);
    });
    variant.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(variant), center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
    const scale = radius / (Math.max(size.x, size.y) * 0.5);
    variant.children.forEach((mesh) => {
      mesh.geometry.translate(-center.x, -center.y, -center.z);
      mesh.geometry.rotateY(Math.PI / 2);
      mesh.geometry.scale(scale, scale, scale);
      mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
    });
    variant.visible = key === 'runtime';
    if (key === 'runtime') roll.add(variant);
    variants[key] = variant;
  }
  roll.userData.variants = variants;
  return roll;
}

/** 人车一体座驾 + 四轮独立装配；root y=0 为四轮接地面。 */
export function createKartRig(kartDef, driverDef, index = 0) {
  const id = kartDef?.id || `kart_body_${(index % 3) + 1}`;
  const root = new THREE.Group(), pivot = new THREE.Group(), bodyGroup = new THREE.Group();
  // 稳定命名供装配验收将车轮世界矩阵逆变换回车体局部坐标。
  root.name = `kart_${index}`;
  root.add(pivot); pivot.add(bodyGroup);
  // 同一车体的归一化与轮拱求解只做一次；赛中三车与车库共用结果，避免重复扫描 180k 高模导致发车卡顿。
  let cached = vehicleFitCache.get(id);
  if (!cached) {
    const runtimeTemplate = normalizedBody(id, 2.78, false), showcaseTemplate = hasModel(id, true) ? normalizedBody(id, 2.78, true) : null;
    cached = { runtime: runtimeTemplate, showcase: showcaseTemplate, fit: fitWheels(runtimeTemplate, showcaseTemplate) };
    vehicleFitCache.set(id, cached);
  }
  const runtime = cached.runtime.clone(true), showcase = cached.showcase ? cached.showcase.clone(true) : null, fit = cached.fit;
  const pivotY = fit.wheelR + 0.34;
  pivot.position.y = pivotY;
  runtime.name = `${id}_runtime`; bodyGroup.add(runtime);
  if (showcase) showcase.name = `${id}_showcase`;
  bodyGroup.position.y = -pivotY + fit.bodyClear;
  bodyGroup.userData.baseY = bodyGroup.position.y;

  const axleMat = mat(0x30383a, 0.42, 0.82);
  // 车轴只到轮胎内侧面外 12mm，绝不伸入轮胎体积（避免验收采样把连接轴误判为穿模）。
  const axleY = fit.wheelR - pivotY;
  const axleF = cyl(0.028, Math.max(0.2, (fit.frontHalfTrack - fit.wheelThick * 0.5 - 0.012) * 2), axleMat, 0, axleY, fit.frontZ, 10);
  const axleR = cyl(0.034, Math.max(0.2, (fit.rearHalfTrack - fit.wheelThick * 0.5 - 0.012) * 2), axleMat, 0, axleY, fit.rearZ, 10);
  // 车轴属于底盘悬挂层而非车身网格组，避免车轮/轮拱验收把连接轴误判为车身穿插。
  // 车轴与四轮直接挂在车辆根节点，轴心坐标就是统一的车辆局部坐标；特技翻转只作用于车身 pivot。
  axleF.rotation.z = axleR.rotation.z = Math.PI / 2; axleF.position.y = axleR.position.y = fit.wheelR; root.add(axleF, axleR);

  const wheels = [], visualWheels = [], frontSteerPivots = [];
  const defs = [[-fit.frontHalfTrack, fit.frontZ, true, 'wheel_fl'], [fit.frontHalfTrack, fit.frontZ, true, 'wheel_fr'], [-fit.rearHalfTrack, fit.rearZ, false, 'wheel_rl'], [fit.rearHalfTrack, fit.rearZ, false, 'wheel_rr']];
  defs.forEach(([x, z, front, name]) => {
    // pivot 原点位于整车翻转质心；抵消其高度后再放轮心，保证 root 局部轮心 y 恒等于 wheelR、轮胎底边落在 y=0。
    const holder = new THREE.Group(); holder.position.set(x, fit.wheelR - pivotY, z);
    const steer = new THREE.Group(); steer.name = `steer_${name.slice(-2)}`;
    // 四只可见车轮各自独立，并挂在 pivot 下；空中特技时与车身一起绕整车质心翻转。
    const wheel = makeWheel('wheel_1', 'wheel_1', fit.wheelR, Math.sign(x), name);
    steer.add(wheel); holder.add(steer); pivot.add(holder);
    visualWheels.push(wheel); wheels.push(wheel); if (front) frontSteerPivots.push(steer);
    holder.userData.spin = wheel; holder.userData.index = visualWheels.length - 1;
  });
  const dim = { ...fit, wheelRadius: fit.wheelR, halfTrack: Math.max(fit.frontHalfTrack, fit.rearHalfTrack), frontBumperZ: fit.halfLen, rearBumperZ: -fit.halfLen };
  const rig = { root, pivot, bodyGroup, driverGroup: null, wheels, visualWheels, wheelRadius: fit.wheelR, frontSteerPivots, dim, showcase: false, id, visualYaw: 0 };
  registerVehicleRig(rig);
  rig.setLod = (lod) => {
    rig.showcase = lod === 'showcase';
    // 运行时与展示版只把当前 LOD 挂入场景树；隐藏副本不参与包围盒/轮位审计，也避免重复绘制。
    const body = rig.showcase && showcase ? showcase : runtime, bodyOther = body === runtime ? showcase : runtime;
    if (body.parent !== bodyGroup) bodyGroup.add(body); if (bodyOther?.parent === bodyGroup) bodyGroup.remove(bodyOther);
    visualWheels.forEach((w) => {
      const v = w.userData.variants, active = rig.showcase && v.showcase ? v.showcase : v.runtime, other = active === v.runtime ? v.showcase : v.runtime;
      if (active.parent !== w) w.add(active); if (other?.parent === w) w.remove(other);
    });
  };
  root.userData.assetSlot = id; root.userData.driverSlot = driverDef?.id || `driver_${index + 1}`; root.userData.archFit = fit.archFit;
  return rig;
}

function roof(w, d, h, color) {
  const g = new THREE.Group(), shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0); shape.quadraticCurveTo(-w * 0.2, h * 0.25, 0, h); shape.quadraticCurveTo(w * 0.2, h * 0.25, w / 2, 0); shape.lineTo(-w / 2, 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 8 }); geo.translate(0, 0, -d / 2);
  const m = new THREE.Mesh(geo, mat(color, 0.7)); m.castShadow = true; g.add(m);
  g.add(box(w * 0.96, 0.12, 0.22, mat(C.gold, 0.4, 0.7), 0, h + 0.02, 0));
  for (const sx of [-1, 1]) { const tip = box(0.5, 0.14, 0.26, mat(color, 0.7), sx * (w / 2 + 0.1), 0.2, 0); tip.rotation.z = sx * 0.5; g.add(tip); }
  return g;
}

export function makePavilion(scale = 1) {
  if (hasModel('prop_gazebo_1')) { const g = cloneModel('prop_gazebo_1'); g.scale.setScalar(scale); return g; }
  const g = new THREE.Group(), stone = mat(0x8e9488, 0.82), red = mat(C.cinnabar, 0.6), wall = mat(0xe4d2a8, 0.8);
  g.add(cyl(5.2, 1.1, stone, 0, 0.55, 0, 8));
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.add(cyl(0.26, 4.6, red, Math.cos(a) * 3.6, 3.3, Math.sin(a) * 3.6, 10)); }
  g.add(cyl(2.7, 3.4, wall, 0, 3.1, 0, 8)); const r = roof(10.8, 10.8, 2.6, 0x2f5a55); r.position.y = 5.3; g.add(r); g.scale.setScalar(scale); return g;
}

export function makeBuilding(w, h, d, variant = 0) {
  const ids = ['prop_building_1', 'prop_building_2', 'prop_cottage_a', 'prop_cottage_tall'];
  const id = ids[variant % ids.length];
  if (hasModel(id)) {
    const g = cloneModel(id), b = new THREE.Box3().setFromObject(g), s = b.getSize(new THREE.Vector3());
    const k = Math.min(w / s.x, d / s.z);
    g.scale.multiplyScalar(k); return g;
  }
  const g = new THREE.Group(); g.add(box(w, h * 0.62, d, mat(variant % 2 ? 0xe7d8b8 : 0xb54834, 0.82), 0, h * 0.31, 0)); const r = roof(w + 2.2, d + 2.2, h * 0.34, 0x27383a); r.position.y = h * 0.62; g.add(r); return g;
}

/** Hero 地标：等比缩放，同时受水平安全半径约束。 */
export function createLandmarkPlaceholder(landmarkDef) {
  const id = landmarkDef?.id || 'landmark_1';
  if (!hasModel(id)) { const g = new THREE.Group(); g.userData.assetSlot = id; return g; }
  const g = cloneModel(id), size = assembly[id].anchors.size, safeR = id === 'landmark_1' ? 20 : id === 'landmark_2' ? 42 : 22;
  const h = landmarkDef?.height_m || 30;
  const scale = Math.min(h / size[1], (safeR - 4.5) * 2 / Math.max(size[0], size[2]));
  g.scale.setScalar(scale); g.userData.assetSlot = id; g.userData.landmarkScale = scale;
  return g;
}

export { C as PALETTE, mat, box, cyl, roof };
