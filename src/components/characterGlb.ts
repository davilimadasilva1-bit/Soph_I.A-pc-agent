import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CharacterEmotion } from '../types';

export const CHARACTER_MODEL_URLS = [
  '/models/ai_mulher_de_oculos.glb',
  '/models/ai_homem_branco_oculos.glb',
  '/models/ai_mulher_cabelo_preto.glb',
  '/models/ai_homem_negro.glb',
  '/models/ai_mulher_cabelo_branco.glb',
] as const;

export function pickCharacterModelUrl(id: string, index: number, isPrimary: boolean): string {
  if (isPrimary) return CHARACTER_MODEL_URLS[0]; // ai_mulher_de_oculos.glb for main soph_I.A
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const pool = CHARACTER_MODEL_URLS.slice(1);
  const pick = (Math.abs(hash) + index) % pool.length;
  return pool[pick];
}

// Module-level GLTF cache + persistent Cache API storage so models never re-download across reloads
const MODEL_CACHE_NAME = 'sophia-models-v1';
const gltfCache = new Map<string, GLTF>();
const gltfPromises = new Map<string, Promise<GLTF>>();
const sharedLoader = new GLTFLoader();

async function readModelArrayBuffer(url: string): Promise<ArrayBuffer> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MODEL_CACHE_NAME);
      const cachedRes = await cache.match(url);
      if (cachedRes && cachedRes.ok) {
        return await cachedRes.arrayBuffer();
      }
      const netRes = await fetch(url);
      if (netRes.ok) {
        // Store a clone persistently in browser/Electron disk cache
        await cache.put(url, netRes.clone());
        return await netRes.arrayBuffer();
      }
    } catch {
      // Fallback to direct fetch if Cache API is unavailable in the context
    }
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao carregar modelo ${url}`);
  }
  return await res.arrayBuffer();
}

export function loadCharacterGltf(url: string): Promise<GLTF> {
  const cached = gltfCache.get(url);
  if (cached) return Promise.resolve(cached);

  const pending = gltfPromises.get(url);
  if (pending) return pending;

  const promise = readModelArrayBuffer(url)
    .then(
      (buffer) =>
        new Promise<GLTF>((resolve, reject) => {
          sharedLoader.parse(
            buffer,
            '',
            (gltf) => {
              gltfCache.set(url, gltf);
              gltfPromises.delete(url);
              resolve(gltf);
            },
            (err) => {
              gltfPromises.delete(url);
              reject(err);
            }
          );
        })
    )
    .catch((err) => {
      gltfPromises.delete(url);
      throw err;
    });

  gltfPromises.set(url, promise);
  return promise;
}

let preloadStarted = false;

/**
 * Warms all 5 local character GLB models into persistent Cache API and memory once per session.
 */
export function preloadCharacterModels(): void {
  if (preloadStarted) return;
  preloadStarted = true;
  // Load main character first for fastest initial appearance, then the remaining 4 quietly
  const [primary, ...rest] = CHARACTER_MODEL_URLS;
  void loadCharacterGltf(primary)
    .catch(() => undefined)
    .finally(() => {
      for (const url of rest) {
        void loadCharacterGltf(url).catch(() => undefined);
      }
    });
}

type BoneKey =
  | 'hips'
  | 'spine'
  | 'spine1'
  | 'spine2'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'leftArm'
  | 'leftForeArm'
  | 'rightShoulder'
  | 'rightArm'
  | 'rightForeArm'
  | 'leftUpLeg'
  | 'leftLeg'
  | 'leftFoot'
  | 'rightUpLeg'
  | 'rightLeg'
  | 'rightFoot';

const BONE_PATTERNS: Record<BoneKey, RegExp> = {
  hips: /^Hips(_\d+)?$/i,
  spine: /^Spine(_\d+)?$/i,
  spine1: /^Spine1(_\d+)?$/i,
  spine2: /^Spine2(_\d+)?$/i,
  neck: /^Neck(_\d+)?$/i,
  head: /^Head(_\d+)?$/i,
  leftShoulder: /^LeftShoulder(_\d+)?$/i,
  leftArm: /^LeftArm(_\d+)?$/i,
  leftForeArm: /^LeftForeArm(_\d+)?$/i,
  rightShoulder: /^RightShoulder(_\d+)?$/i,
  rightArm: /^RightArm(_\d+)?$/i,
  rightForeArm: /^RightForeArm(_\d+)?$/i,
  leftUpLeg: /^LeftUpLeg(_\d+)?$/i,
  leftLeg: /^LeftLeg(_\d+)?$/i,
  leftFoot: /^LeftFoot(_\d+)?$/i,
  rightUpLeg: /^RightUpLeg(_\d+)?$/i,
  rightLeg: /^RightLeg(_\d+)?$/i,
  rightFoot: /^RightFoot(_\d+)?$/i,
};

interface BoneBindData {
  bone: THREE.Object3D;
  restLocalQuat: THREE.Quaternion;
  restWorldQuat: THREE.Quaternion;
  parentRestWorldQuatInv: THREE.Quaternion;
}

export interface GlbCharacterInstance {
  wrapper: THREE.Group;
  bones: Partial<Record<BoneKey, BoneBindData>>;
  leftArmLowerQ: THREE.Quaternion;
  rightArmLowerQ: THREE.Quaternion;
  topY: number;
  // Smoothed continuous blend states for zero-snap organic transitions
  walkBlend: number;
  workBlend: number;
  smoothTurnRate: number;
  emotionWeights: Record<Exclude<CharacterEmotion, 'neutral'>, number>;
  smoothGazeYaw: number;
  smoothGazePitch: number;
  lastPoseMs: number;
}

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _tmpQ1 = new THREE.Quaternion();
const _tmpQ2 = new THREE.Quaternion();
const _tmpQ3 = new THREE.Quaternion();
const _qIdent = new THREE.Quaternion();

const _qHips = new THREE.Quaternion();
const _qSpine = new THREE.Quaternion();
const _qSpine1 = new THREE.Quaternion();
const _qSpine2 = new THREE.Quaternion();
const _qNeck = new THREE.Quaternion();
const _qHead = new THREE.Quaternion();
const _qShL = new THREE.Quaternion();
const _qShR = new THREE.Quaternion();
const _qArmL = new THREE.Quaternion();
const _qArmR = new THREE.Quaternion();
const _qForeL = new THREE.Quaternion();
const _qForeR = new THREE.Quaternion();
const _qLegL = new THREE.Quaternion();
const _qLegR = new THREE.Quaternion();
const _qKneeL = new THREE.Quaternion();
const _qKneeR = new THREE.Quaternion();
const _qFootL = new THREE.Quaternion();
const _qFootR = new THREE.Quaternion();

function setModelEulerYXZ(
  out: THREE.Quaternion,
  rx: number,
  ry: number,
  rz: number
): THREE.Quaternion {
  out.setFromAxisAngle(_axisY, ry);
  if (rx !== 0) {
    _tmpQ2.setFromAxisAngle(_axisX, rx);
    out.multiply(_tmpQ2);
  }
  if (rz !== 0) {
    _tmpQ2.setFromAxisAngle(_axisZ, rz);
    out.multiply(_tmpQ2);
  }
  return out;
}

function applyBoneModelDelta(
  data: BoneBindData | undefined,
  selfDeltaModel: THREE.Quaternion,
  parentDeltaModel: THREE.Quaternion
): void {
  if (!data) return;
  // localQ = parentRestWorldQ^-1 * (parentDelta^-1 * selfDelta) * boneRestWorldQ
  _tmpQ1.copy(parentDeltaModel).invert().multiply(selfDeltaModel);
  data.bone.quaternion
    .copy(data.parentRestWorldQuatInv)
    .multiply(_tmpQ1)
    .multiply(data.restWorldQuat);
}

/**
 * Instantiates a cloned skinned GLB character normalized to stand flush at y = 0 facing +Z,
 * with automatic T-pose / A-pose arm-lowering quaternions computed from the actual skeleton.
 */
export function instantiateGlbCharacter(
  gltf: GLTF,
  targetHeight: number,
  castShadow: boolean
): GlbCharacterInstance {
  const cloned = cloneSkinned(gltf.scene);
  const wrapper = new THREE.Group();
  wrapper.add(cloned);

  cloned.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // Prevent skinned bounds culling glitches when animated
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      const std = m as THREE.MeshStandardMaterial | undefined;
      if (!std) return;
      if (std.map) std.map.colorSpace = THREE.SRGBColorSpace;
      if ('envMapIntensity' in std) {
        std.envMapIntensity = 0.68;
      }
      if (std.transparent && std.opacity < 0.9) {
        std.depthWrite = false;
      }
    });
  });

  // Measure bounds at rest pose and normalize height + seat feet on y = 0
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cloned);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const rawH = Math.max(0.2, size.y);
  const scale = targetHeight / rawH;
  cloned.scale.setScalar(scale);
  cloned.position.set(
    -center.x * scale,
    -box.min.y * scale,
    -center.z * scale
  );
  wrapper.updateMatrixWorld(true);

  // Gather skeleton bones & bind-pose world quaternions relative to wrapper
  const bones: Partial<Record<BoneKey, BoneBindData>> = {};
  const wrapperWorldQInv = new THREE.Quaternion();
  wrapper.getWorldQuaternion(wrapperWorldQInv).invert();

  const keys = Object.keys(BONE_PATTERNS) as BoneKey[];
  cloned.traverse((obj) => {
    for (const k of keys) {
      if (!bones[k] && BONE_PATTERNS[k].test(obj.name)) {
        const restWorldQuat = new THREE.Quaternion();
        obj.getWorldQuaternion(restWorldQuat);
        restWorldQuat.premultiply(wrapperWorldQInv);

        const parentRestWorldQuatInv = new THREE.Quaternion();
        if (obj.parent) {
          obj.parent.getWorldQuaternion(parentRestWorldQuatInv);
          parentRestWorldQuatInv.premultiply(wrapperWorldQInv);
        }
        parentRestWorldQuatInv.invert();

        bones[k] = {
          bone: obj,
          restLocalQuat: obj.quaternion.clone(),
          restWorldQuat,
          parentRestWorldQuatInv,
        };
      }
    }
  });

  // Automatically compute exact arm-lowering quaternions so both T-pose and A-pose relax naturally
  const leftArmLowerQ = new THREE.Quaternion();
  const rightArmLowerQ = new THREE.Quaternion();

  const computeArmRelaxQ = (
    upper: BoneBindData | undefined,
    fore: BoneBindData | undefined,
    targetDir: THREE.Vector3,
    out: THREE.Quaternion
  ) => {
    if (!upper || !fore) return;
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    upper.bone.getWorldPosition(pA);
    fore.bone.getWorldPosition(pB);
    const dir = pB.sub(pA);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    out.setFromUnitVectors(dir, targetDir.clone().normalize());
  };

  // Relaxed natural hang slightly away from hips so forearms never clip clothing
  computeArmRelaxQ(
    bones.leftArm,
    bones.leftForeArm,
    new THREE.Vector3(0.18, -0.98, 0.03),
    leftArmLowerQ
  );
  computeArmRelaxQ(
    bones.rightArm,
    bones.rightForeArm,
    new THREE.Vector3(-0.18, -0.98, 0.03),
    rightArmLowerQ
  );

  return {
    wrapper,
    bones,
    leftArmLowerQ,
    rightArmLowerQ,
    topY: targetHeight,
    walkBlend: 0,
    workBlend: 0,
    smoothTurnRate: 0,
    emotionWeights: {
      happy: 0,
      sad: 0,
      angry: 0,
      deny: 0,
      wave: 0,
      thinking: 0,
      celebrate: 0,
      look_up: 0,
    },
    smoothGazeYaw: 0,
    smoothGazePitch: 0,
    lastPoseMs: performance.now(),
  };
}

/**
 * Smooth, biomechanically blended procedural gait & idle system for Ready Player Me rigs:
 * - Zero-snap exponential blending across idle / walk / work states
 * - Pelvic bounce, lateral sway, hip roll, and counter-rotated multi-segment spine
 * - True heel-strike -> mid-stance -> toe-off knee & ankle articulation
 * - Phase-lagged relaxed arm swing with soft elbow curl & shoulder rise
 * - Contrapposto breathing & organic look-around in idle
 */
export function poseGlbCharacter(
  inst: GlbCharacterInstance,
  moving: boolean,
  walkPhase: number,
  nowMs: number,
  isWorking: boolean,
  seed: number,
  speedNorm = 1,
  turnRate = 0,
  emotion: CharacterEmotion = 'neutral',
  gazeYaw = 0,
  gazePitch = 0
): void {
  const { bones, leftArmLowerQ, rightArmLowerQ, emotionWeights } = inst;
  const dt = Math.min(0.06, Math.max(0.001, (nowMs - inst.lastPoseMs) / 1000));
  inst.lastPoseMs = nowMs;

  // Exponentially damp state weights so start/stop feels weighted & fluid, never snapped
  const targetWalk = moving ? Math.min(1, Math.max(0.25, speedNorm)) : 0;
  const targetWork = !moving && isWorking && emotion === 'neutral' ? 1 : 0;
  inst.walkBlend = THREE.MathUtils.damp(inst.walkBlend, targetWalk, 6.5, dt);
  inst.workBlend = THREE.MathUtils.damp(inst.workBlend, targetWork, 5.2, dt);
  inst.smoothTurnRate = THREE.MathUtils.damp(
    inst.smoothTurnRate,
    Math.max(-1.6, Math.min(1.6, turnRate)),
    6.0,
    dt
  );
  inst.smoothGazeYaw = THREE.MathUtils.damp(
    inst.smoothGazeYaw,
    THREE.MathUtils.clamp(gazeYaw, -0.72, 0.72),
    4.8,
    dt
  );
  inst.smoothGazePitch = THREE.MathUtils.damp(
    inst.smoothGazePitch,
    THREE.MathUtils.clamp(gazePitch, -0.42, 0.42),
    4.8,
    dt
  );

  // Damp every emotion channel smoothly so transitions between moods feel alive
  const dampRate = moving ? 4.8 : 6.2;
  const eKeys = Object.keys(emotionWeights) as Array<Exclude<CharacterEmotion, 'neutral'>>;
  let totalEmotionRaw = 0;
  for (const k of eKeys) {
    // Allow expressive emotions cleanly while standing; soften legs when walking
    const target = emotion === k ? (moving ? 0.55 : 1) : 0;
    emotionWeights[k] = THREE.MathUtils.damp(emotionWeights[k], target, dampRate, dt);
    totalEmotionRaw += emotionWeights[k];
  }
  const eScale = totalEmotionRaw > 1 ? 1 / totalEmotionRaw : 1;
  const eHappy = emotionWeights.happy * eScale;
  const eSad = emotionWeights.sad * eScale;
  const eAngry = emotionWeights.angry * eScale;
  const eDeny = emotionWeights.deny * eScale;
  const eWave = emotionWeights.wave * eScale;
  const eThink = emotionWeights.thinking * eScale;
  const eCeleb = emotionWeights.celebrate * eScale;
  const eLookUp = emotionWeights.look_up * eScale;
  const eTotal = Math.min(1, totalEmotionRaw);
  const standEmo = Math.max(0, 1 - inst.walkBlend * 0.75);

  const w = inst.walkBlend;
  const wk = inst.workBlend;
  const idle = Math.max(0, 1 - Math.min(1, w + wk + eTotal * 0.65));

  const t = nowMs * 0.001 + seed * 3.7;
  const ph = walkPhase * Math.PI * 2;

  // --- 1. WALK CYCLE (biomechanical gait: ph=0 => left heel-strike forward, right toe-off back) ---
  const c = Math.cos(ph);
  const s = Math.sin(ph);
  const c2 = Math.cos(ph * 2);
  const sArm = Math.cos(ph - 0.32); // Slight natural lag behind leg stride

  // Hip vertical drop at double-support contact (c2=+1), lift at mid-stance (c2=-1)
  const walkY = -0.02 * c2 + 0.008;
  const walkX = s * 0.034; // Subtle lateral weight shift over stance foot (s > 0 => left stance at +X)
  const walkHipYaw = -c * 0.11; // Pelvis rotates forward with advancing leg
  const walkHipRoll = s * 0.052; // Gentle hip drop over swing leg (-X when left in stance)
  const walkHipPitch = 0.03 + c2 * 0.018;

  // Distributed spine counter-rotation (pelvis & chest twist in opposite directions!)
  const walkSpineYaw = c * 0.068;
  const walkSpinePitch = 0.032 + c2 * 0.014;
  const walkSpineRoll = -s * 0.024;

  // Legs: -angle around +X swings -Y FORWARD (+Z); +angle bends knee BACK (-Z)
  const legFlexL = -c * 0.36 - 0.03;
  const legFlexR = c * 0.36 - 0.03;

  // Asymmetric knee curve: deep clearance bend during forward SWING (peaks just after toe-off),
  // slight shock-absorbing cushion during mid-STANCE.
  const sSwing = Math.sin(ph + 0.18);
  const swingLiftL = Math.max(0, -sSwing);
  const swingLiftR = Math.max(0, sSwing);
  const stanceCushionL = Math.max(0, s) * 0.08;
  const stanceCushionR = Math.max(0, -s) * 0.08;
  const kneeL = Math.pow(swingLiftL, 1.25) * 0.8 + stanceCushionL + 0.05;
  const kneeR = Math.pow(swingLiftR, 1.25) * 0.8 + stanceCushionR + 0.05;

  // Ankle articulation: dorsiflex toes up at heel-strike (-0.14), push off at toe-off (+0.24),
  // lift toes slightly during swing-through to clear the ground cleanly.
  const ankleL = -Math.max(0, c) * 0.14 + Math.max(0, -c) * 0.24 - swingLiftL * 0.12;
  const ankleR = -Math.max(0, -c) * 0.14 + Math.max(0, c) * 0.24 - swingLiftR * 0.12;

  // Opposite arm swing with natural elbow flexion & slight clavicle shrug
  const armSwingL = sArm * 0.34;
  const armSwingR = -sArm * 0.34;
  const elbowL = -0.18 - Math.max(0, -sArm) * 0.34;
  const elbowR = -0.18 - Math.max(0, sArm) * 0.34;
  const shYawL = -c * 0.05;
  const shYawR = -c * 0.05;

  // --- 2. IDLE (contrapposto weight shift + asymmetric breathing + organic head glance) ---
  const breath = Math.sin(t * 1.45) * 0.6 + Math.sin(t * 0.72 + 0.8) * 0.4;
  const shift = Math.sin(t * 0.38) * 0.55 + Math.sin(t * 0.19 + 1.2) * 0.45;
  const glanceYaw =
    Math.sin(t * 0.31) * 0.16 + Math.sin(t * 0.73 + 2.1) * 0.08;
  const glancePitch = Math.sin(t * 0.41 + 0.6) * 0.045;

  const idleX = shift * 0.022;
  const idleY = Math.abs(shift) * -0.008;
  const idleHipRoll = shift * 0.032;
  const idleHipYaw = shift * 0.05;
  const idleSpinePitch = breath * 0.014;
  const idleSpineRoll = -shift * 0.02;
  const idleKneeL = Math.max(0, -shift) * 0.09 + 0.02;
  const idleKneeR = Math.max(0, shift) * 0.09 + 0.02;
  const idleLegL = -idleKneeL * 0.55;
  const idleLegR = -idleKneeR * 0.55;
  const idleArmOut = 0.03 + breath * 0.012;
  const idleElbow = -0.16 - Math.max(0, breath) * 0.03;

  // --- 3. WORKING (attentive forward posture + gentle alternating hand motion) ---
  const workBreath = Math.sin(t * 2.1);
  const workArmL = -0.44 + Math.sin(t * 3.1) * 0.07;
  const workArmR = -0.44 + Math.sin(t * 3.1 + 2.2) * 0.07;
  const workElbowL = -0.82 + Math.sin(t * 4.4) * 0.1;
  const workElbowR = -0.82 + Math.cos(t * 4.2) * 0.1;

  // --- 4. EXPRESSIVE EMOTION ADDITIVES ---
  const happyBounce = Math.abs(Math.sin(t * 4.8)) * 0.04 * standEmo;
  const celebHop = Math.abs(Math.sin(t * 5.6)) * 0.08 * standEmo;
  const angryTremor = Math.sin(t * 16.5) * 0.024;
  const waveOsc = Math.sin(t * 7.6);
  const denyShake = Math.sin(t * 9.8);
  const sadSway = Math.sin(t * 1.15);

  const emoY = happyBounce * eHappy + celebHop * eCeleb - 0.028 * eSad * standEmo;
  const emoSpPitch =
    -0.08 * eHappy +
    -0.1 * eCeleb +
    0.19 * eSad +
    0.16 * eAngry +
    -0.05 * eDeny +
    -0.04 * eWave +
    0.06 * eThink +
    -0.14 * eLookUp;
  const emoSpRoll =
    Math.sin(t * 2.4) * 0.045 * eHappy +
    Math.sin(t * 3.0) * 0.055 * eCeleb +
    sadSway * 0.03 * eSad +
    0.045 * eWave +
    0.04 * eThink;
  const emoSpYaw =
    Math.sin(t * 1.9) * 0.05 * eHappy +
    denyShake * 0.06 * eDeny +
    angryTremor * 0.7 * eAngry;

  const emoHdPitch =
    (Math.sin(t * 5.2) * 0.12 - 0.08) * eHappy +
    (-0.18 + Math.sin(t * 5.6) * 0.08) * eCeleb +
    (0.36 + Math.sin(t * 1.4) * 0.05) * eSad +
    (0.11 + angryTremor * 0.8) * eAngry +
    0.04 * eDeny +
    -0.05 * eWave +
    (-0.1 + Math.sin(t * 1.3) * 0.04) * eThink +
    -0.38 * eLookUp;
  const emoHdYaw =
    Math.sin(t * 2.4) * 0.09 * eHappy +
    sadSway * 0.1 * eSad +
    angryTremor * 1.3 * eAngry +
    denyShake * 0.42 * eDeny +
    0.14 * eThink;
  const emoHdRoll =
    0.06 * Math.sin(t * 2.8) * eHappy +
    0.1 * eWave +
    0.16 * eThink +
    sadSway * 0.06 * eSad;

  const emoShLift =
    0.06 * eHappy +
    0.12 * eCeleb -
    0.085 * eSad +
    0.09 * eAngry +
    0.03 * eWave;

  // Arms & elbows expressive offsets (in model-relative hang space)
  const emoArmPitchL =
    (-0.22 + Math.sin(t * 4.8) * 0.12) * eHappy +
    (-2.1 + Math.sin(t * 5.6) * 0.18) * eCeleb +
    0.06 * eSad +
    (-0.52 + angryTremor * 1.4) * eAngry +
    -0.12 * eDeny +
    -0.04 * eWave +
    -0.36 * eThink +
    -0.08 * eLookUp;
  const emoArmPitchR =
    (-0.22 + Math.cos(t * 4.8) * 0.12) * eHappy +
    (-2.1 + Math.cos(t * 5.6) * 0.18) * eCeleb +
    0.06 * eSad +
    (-0.52 - angryTremor * 1.4) * eAngry +
    (-0.62 + denyShake * 0.06) * eDeny +
    -0.38 * eWave +
    -0.8 * eThink +
    -0.08 * eLookUp;

  const emoArmOutL =
    0.26 * eHappy +
    0.46 * eCeleb -
    0.015 * eSad +
    0.34 * eAngry +
    0.06 * eDeny +
    0.03 * eWave +
    -0.02 * eThink +
    0.06 * eLookUp;
  const emoArmOutR = -(
    0.26 * eHappy +
    0.46 * eCeleb -
    0.015 * eSad +
    0.34 * eAngry +
    (0.2 + denyShake * 0.08) * eDeny +
    (2.0 + waveOsc * 0.16) * eWave +
    0.08 * eThink +
    0.06 * eLookUp
  );

  const emoElbowL =
    -0.48 * eHappy +
    -0.34 * eCeleb -
    0.06 * eSad +
    -1.22 * eAngry +
    -0.25 * eDeny +
    -0.14 * eWave +
    -1.02 * eThink;
  const emoElbowR =
    -0.48 * eHappy +
    -0.34 * eCeleb -
    0.06 * eSad +
    -1.22 * eAngry +
    (-0.98 + denyShake * 0.28) * eDeny +
    (-0.58 + waveOsc * 0.44) * eWave +
    -1.66 * eThink;

  // --- 5. BLEND ALL STATES SMOOTHLY ---
  inst.wrapper.position.y =
    idleY * idle + walkY * w + Math.sin(t * 2.0) * 0.008 * wk + emoY;
  inst.wrapper.position.x =
    idleX * idle + walkX * w + angryTremor * 0.35 * eAngry;

  const turnBank = -inst.smoothTurnRate * 0.055 * w;
  const headTurnLook = THREE.MathUtils.clamp(inst.smoothTurnRate * 0.24, -0.32, 0.32);

  // Hips
  const hipPitch = walkHipPitch * w + 0.02 * wk + 0.05 * eSad * standEmo + 0.05 * eAngry * standEmo;
  const hipYaw = idleHipYaw * idle + walkHipYaw * w + emoSpYaw * 0.25;
  const hipRoll = idleHipRoll * idle + walkHipRoll * w + turnBank * 0.5 + emoSpRoll * 0.25;
  setModelEulerYXZ(_qHips, hipPitch, hipYaw, hipRoll);

  // 3-segment Spine chain (smooth organic S-curve instead of stiff block!)
  const spPitch =
    idleSpinePitch * idle +
    walkSpinePitch * w +
    (0.045 + workBreath * 0.01) * wk +
    emoSpPitch;
  const spYaw =
    -idleHipYaw * 0.5 * idle +
    walkSpineYaw * w +
    Math.sin(t * 1.1) * 0.03 * wk +
    emoSpYaw;
  const spRoll =
    idleSpineRoll * idle + walkSpineRoll * w + turnBank * 0.5 + emoSpRoll;
  setModelEulerYXZ(_qSpine, spPitch * 0.45, spYaw * 0.45, spRoll * 0.45);
  _qSpine.premultiply(_qHips);

  setModelEulerYXZ(_qSpine1, spPitch * 0.4, spYaw * 0.45, spRoll * 0.4);
  _qSpine1.premultiply(_qSpine);

  setModelEulerYXZ(
    _qSpine2,
    spPitch * 0.35 + breath * 0.012 * idle,
    spYaw * 0.4,
    spRoll * 0.3
  );
  _qSpine2.premultiply(_qSpine1);

  // Neck + Head stabilize horizon, look into walking turns, express emotion & track gaze target
  const idleGlanceScale = Math.max(0, 1 - eTotal * 0.85);
  const hdYaw =
    glanceYaw * idle * idleGlanceScale +
    (headTurnLook - walkSpineYaw * 0.45) * w +
    Math.sin(t * 0.8) * 0.05 * wk +
    emoHdYaw +
    inst.smoothGazeYaw * (1 - eDeny * 0.85);
  const hdPitch =
    glancePitch * idle * idleGlanceScale +
    (-walkSpinePitch * 0.4 + Math.sin(ph * 2) * 0.015) * w +
    (0.14 + Math.sin(t * 1.5) * 0.03) * wk +
    emoHdPitch +
    inst.smoothGazePitch * (1 - eLookUp * 0.85);
  const hdRoll = -spRoll * 0.25 + emoHdRoll;
  setModelEulerYXZ(_qNeck, hdPitch * 0.45, hdYaw * 0.45, hdRoll * 0.45);
  _qNeck.premultiply(_qSpine2);

  setModelEulerYXZ(_qHead, hdPitch * 0.55, hdYaw * 0.55, hdRoll * 0.55);
  _qHead.premultiply(_qNeck);

  // Shoulders (subtle clavicle swing, breath lift & emotion shrug/droop)
  const breathLift = breath * 0.016 * idle + emoShLift;
  setModelEulerYXZ(_qShL, 0, shYawL * w, breathLift);
  _qShL.premultiply(_qSpine2);
  setModelEulerYXZ(_qShR, 0, shYawR * w, -breathLift);
  _qShR.premultiply(_qSpine2);

  // Arms (lowered from T/A-pose into natural relaxed swing + emotion gestures)
  const aPitchL =
    armSwingL * w + workArmL * wk + Math.sin(t * 0.9) * 0.02 * idle + emoArmPitchL;
  const aPitchR =
    armSwingR * w + workArmR * wk - Math.sin(t * 0.9 + 0.5) * 0.02 * idle + emoArmPitchR;
  const aOutL =
    idleArmOut * idle + 0.04 * w + 0.06 * wk + emoArmOutL;
  const aOutR =
    -(idleArmOut * idle + 0.04 * w + 0.06 * wk) + emoArmOutR;

  setModelEulerYXZ(_tmpQ3, aPitchL, 0, aOutL);
  _qArmL.copy(_tmpQ3).multiply(leftArmLowerQ);
  _qArmL.premultiply(_qSpine2);

  setModelEulerYXZ(_tmpQ3, aPitchR, 0, aOutR);
  _qArmR.copy(_tmpQ3).multiply(rightArmLowerQ);
  _qArmR.premultiply(_qSpine2);

  // Forearms / Elbows (soft inward carry so hands hang naturally)
  const ePitchL = idleElbow * idle + elbowL * w + workElbowL * wk + emoElbowL;
  const ePitchR = idleElbow * idle + elbowR * w + workElbowR * wk + emoElbowR;
  setModelEulerYXZ(_tmpQ3, ePitchL, 0, -0.06 * (idle + w));
  _qForeL.copy(_tmpQ3).multiply(_qArmL);

  setModelEulerYXZ(_tmpQ3, ePitchR, 0, 0.06 * (idle + w));
  _qForeR.copy(_tmpQ3).multiply(_qArmR);

  // Legs (hip -> knee -> ankle)
  const emoKneeBend = (0.08 * eSad + 0.06 * eAngry + happyBounce * 1.4 * eHappy) * standEmo;
  const hipFlexL = idleLegL * idle + legFlexL * w - emoKneeBend * 0.5;
  const hipFlexR = idleLegR * idle + legFlexR * w - emoKneeBend * 0.5;
  setModelEulerYXZ(_qLegL, hipFlexL, 0, -hipRoll * 0.45);
  _qLegL.premultiply(_qHips);
  setModelEulerYXZ(_qLegR, hipFlexR, 0, -hipRoll * 0.45);
  _qLegR.premultiply(_qHips);

  const bendL = idleKneeL * idle + kneeL * w + emoKneeBend;
  const bendR = idleKneeR * idle + kneeR * w + emoKneeBend;
  _tmpQ3.setFromAxisAngle(_axisX, bendL);
  _qKneeL.copy(_qLegL).multiply(_tmpQ3);
  _tmpQ3.setFromAxisAngle(_axisX, bendR);
  _qKneeR.copy(_qLegR).multiply(_tmpQ3);

  const footL = -hipFlexL * 0.15 * idle + ankleL * w - emoKneeBend * 0.45;
  const footR = -hipFlexR * 0.15 * idle + ankleR * w - emoKneeBend * 0.45;
  _tmpQ3.setFromAxisAngle(_axisX, footL);
  _qFootL.copy(_qKneeL).multiply(_tmpQ3);
  _tmpQ3.setFromAxisAngle(_axisX, footR);
  _qFootR.copy(_qKneeR).multiply(_tmpQ3);

  // --- 5. APPLY HIERARCHICALLY RELATIVE TO REST BIND QUATERNIONS ---
  applyBoneModelDelta(bones.hips, _qHips, _qIdent);
  applyBoneModelDelta(bones.spine, _qSpine, _qHips);
  applyBoneModelDelta(bones.spine1, _qSpine1, _qSpine);
  applyBoneModelDelta(bones.spine2, _qSpine2, _qSpine1);
  applyBoneModelDelta(bones.neck, _qNeck, _qSpine2);
  applyBoneModelDelta(bones.head, _qHead, _qNeck);

  applyBoneModelDelta(bones.leftShoulder, _qShL, _qSpine2);
  applyBoneModelDelta(bones.leftArm, _qArmL, bones.leftShoulder ? _qShL : _qSpine2);
  applyBoneModelDelta(bones.leftForeArm, _qForeL, _qArmL);

  applyBoneModelDelta(bones.rightShoulder, _qShR, _qSpine2);
  applyBoneModelDelta(bones.rightArm, _qArmR, bones.rightShoulder ? _qShR : _qSpine2);
  applyBoneModelDelta(bones.rightForeArm, _qForeR, _qArmR);

  applyBoneModelDelta(bones.leftUpLeg, _qLegL, _qHips);
  applyBoneModelDelta(bones.leftLeg, _qKneeL, _qLegL);
  applyBoneModelDelta(bones.leftFoot, _qFootL, _qKneeL);

  applyBoneModelDelta(bones.rightUpLeg, _qLegR, _qHips);
  applyBoneModelDelta(bones.rightLeg, _qKneeR, _qLegR);
  applyBoneModelDelta(bones.rightFoot, _qFootR, _qKneeR);
}
