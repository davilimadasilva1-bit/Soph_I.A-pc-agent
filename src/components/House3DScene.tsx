import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  RotateCcw,
  MessageSquare,
  Play,
  Pause,
  Maximize2,
  RefreshCw,
  X,
  Compass,
  Home,
  Crosshair,
  ChevronDown,
  ChevronUp,
  Footprints,
  LogOut,
} from 'lucide-react';
import type { ApiHealthResult, SystemStatus } from '../types';
import { getApiPalette } from './ApiHouseOverlay';
import type { NotebookRoomTarget, SophiaMode } from '../data/sophiaCharacter';
import {
  createProceduralHouse,
  createProceduralTree,
  type HouseLayoutData,
} from './proceduralHouse';
import {
  instantiateGlbCharacter,
  loadCharacterGltf,
  pickCharacterModelUrl,
  poseGlbCharacter,
  type GlbCharacterInstance,
} from './characterGlb';

const ROUTINE_KEY = 'sophia_routine_enabled_v1';

type CameraPresetId = 'overview' | 'cabin' | 'cemetery' | 'top';

interface CameraPreset {
  id: CameraPresetId;
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
}

const HOUSE_POS = { x: -7.5, z: -2.0 };
const CEMETERY_POS = { x: 18.0, z: 2.0 };
const CEMETERY_SIZE = { w: 12.0, d: 8.6 };

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  overview: {
    id: 'overview',
    label: 'Geral',
    pos: [22, 22, 42],
    target: [0, 2.8, 0.5],
  },
  cabin: {
    id: 'cabin',
    label: 'Casa',
    pos: [-2.0, 11.5, 26.5],
    target: [HOUSE_POS.x, 2.8, HOUSE_POS.z + 1.0],
  },
  cemetery: {
    id: 'cemetery',
    label: 'Cemitério',
    pos: [22.0, 9.5, 16.5],
    target: [CEMETERY_POS.x, 1.0, CEMETERY_POS.z],
  },
  top: {
    id: 'top',
    label: 'Topo',
    pos: [0.5, 58, 12],
    target: [0.5, 0, 0.5],
  },
};

const COMPACT_CAMERA: CameraPreset = {
  id: 'cabin',
  label: 'Casa',
  pos: [14, 15, 34],
  target: [-2.0, 2.5, 1.0],
};

const FP_EYE_HEIGHT = 1.72;
const FP_PLAYER_RADIUS = 0.34;
const FP_WALK_SPEED = 5.4;
const FP_SPRINT_SPEED = 9.2;
const FP_ACCEL = 26;
const FP_FRICTION = 15;
const FP_GRAVITY = 20.0;
const FP_JUMP_VEL = 6.2;
const FP_TURN_SPEED = 1.75;
const FP_BOUNDS = 92;
// Aligned straight with the front stepping stones, broad front stairs & 3.8m open doorway
const FP_START = { x: HOUSE_POS.x, z: 16.8 };

const PERIMETER_TREES: Array<{ x: number; z: number; scale: number }> = [
  { x: -31, z: -22, scale: 1.25 },
  { x: -34, z: -4, scale: 1.1 },
  { x: -30, z: 16, scale: 1.2 },
  { x: -21, z: -28, scale: 1.05 },
  { x: -2, z: -29, scale: 1.3 },
  { x: 16, z: -24, scale: 1.15 },
  { x: 31, z: -14, scale: 1.25 },
  { x: 34, z: 6, scale: 1.1 },
  { x: 29, z: 21, scale: 1.2 },
  { x: 8, z: 27, scale: 1.15 },
  { x: -19, z: 27, scale: 1.25 },
];

interface Waypoint3D {
  x: number;
  z: number;
  waitMs: number;
  faceX?: number;
  faceZ?: number;
}

// Strictly ordered counter-clockwise outdoor perimeter loop safely clear of the house & cemetery.
// House solid bounds: X in [-20.9, 5.9], Z in [-16.0, 11.6]. Cemetery fence: X in [12.0, 24.0], Z in [-2.3, 6.3].
const SCENE_WAYPOINTS: Waypoint3D[] = [
  { x: -7.5, z: 16.0, waitMs: 4200, faceX: HOUSE_POS.x, faceZ: 4.0 }, // 0: Front center facing house
  { x: 0.5, z: 15.6, waitMs: 3800, faceX: 0.5, faceZ: 22.0 }, // 1: Front right lawn
  { x: 8.8, z: 13.8, waitMs: 3400, faceX: CEMETERY_POS.x, faceZ: CEMETERY_POS.z }, // 2: Front-east corner
  { x: 8.8, z: 4.0, waitMs: 4400, faceX: CEMETERY_POS.x, faceZ: CEMETERY_POS.z }, // 3: East corridor (by cemetery)
  { x: 8.8, z: -6.5, waitMs: 3600, faceX: HOUSE_POS.x, faceZ: -4.0 }, // 4: East-north corridor
  { x: 8.8, z: -15.2, waitMs: 3500, faceX: HOUSE_POS.x, faceZ: -8.0 }, // 5: Back-east corner
  { x: 0.5, z: -18.4, waitMs: 4200, faceX: HOUSE_POS.x, faceZ: -10.0 }, // 6: Back right lawn
  { x: -12.5, z: -18.4, waitMs: 4400, faceX: HOUSE_POS.x, faceZ: -10.0 }, // 7: Back left lawn
  { x: -23.8, z: -15.2, waitMs: 3700, faceX: HOUSE_POS.x, faceZ: -6.0 }, // 8: Back-west corner
  { x: -24.0, z: -3.0, waitMs: 4600, faceX: HOUSE_POS.x, faceZ: -2.0 }, // 9: West lawn
  { x: -23.8, z: 10.6, waitMs: 3900, faceX: HOUSE_POS.x, faceZ: 4.0 }, // 10: Front-west corner
  { x: -16.2, z: 15.6, waitMs: 4200, faceX: HOUSE_POS.x, faceZ: 5.0 }, // 11: Front left lawn
];

const CHAT_SPOT: Waypoint3D = { x: -3.5, z: 15.8, waitMs: 5000, faceX: -3.5, faceZ: 22 };
const WORK_SPOT: Waypoint3D = { x: 2.2, z: 15.2, waitMs: 5000, faceX: HOUSE_POS.x, faceZ: 4.0 };

const AGENT_WALK_SPEED = 1.72; // Natural relaxed stroll (m/s)
const AGENT_STRIDE_LEN = 1.48; // Meters per full 2-step cycle (keeps feet planted!)

function findNearestWaypointIndex(x: number, z: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < SCENE_WAYPOINTS.length; i += 1) {
    const d = (SCENE_WAYPOINTS[i].x - x) ** 2 + (SCENE_WAYPOINTS[i].z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function nextRingStep(currentIdx: number, goalIdx: number): number {
  const n = SCENE_WAYPOINTS.length;
  if (currentIdx === goalIdx) return currentIdx;
  const cw = (goalIdx - currentIdx + n) % n;
  const ccw = (currentIdx - goalIdx + n) % n;
  return cw <= ccw ? (currentIdx + 1) % n : (currentIdx - 1 + n) % n;
}

interface PersistedAgent3D {
  x: number;
  z: number;
  waitUntilMs: number;
  phase: 'walking' | 'waiting';
  yaw: number;
  targetYaw: number;
  wpIndex: number;
  goalWpIndex: number;
  walkPhase: number;
  speed: number;
  turnRate: number;
}

// Persisted across Casa <-> Chat view mode switches so characters never disappear or reset
const persisted3dAgents = new Map<string, PersistedAgent3D>();
let persistedPrimaryAgent: PersistedAgent3D = {
  x: SCENE_WAYPOINTS[0].x,
  z: SCENE_WAYPOINTS[0].z,
  waitUntilMs: 0,
  phase: 'waiting',
  yaw: 0.4,
  targetYaw: 0.4,
  wpIndex: 0,
  goalWpIndex: 0,
  walkPhase: 0,
  speed: 0,
  turnRate: 0,
};

interface InteractiveHouse3DProps {
  onOpenChat: () => void;
  onNotebookClick?: (room: NotebookRoomTarget) => void;
  chatRoomTarget?: NotebookRoomTarget | null;
  sophiaMode?: SophiaMode;
  sophiaStatusText?: string;
  compact?: boolean;
  onExpand?: () => void;
  topBarLeft?: ReactNode;
  apiHealthResults?: ApiHealthResult[];
  apiHealthTesting?: boolean;
  onRetestApis?: () => void;
  primaryKey?: SystemStatus['primaryKey'];
}

interface CharacterRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  glbInstance: GlbCharacterInstance | null;
  modelUrl: string;
  seed: number;
  disposed: boolean;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  ring: THREE.Mesh;
  badgeSprite: THREE.Sprite;
  badgeCanvas: HTMLCanvasElement;
  badgeTexture: THREE.CanvasTexture;
  lastBadgeText: string;
  hitbox: THREE.Mesh;
  accentHex: string;
}

interface CrossRig {
  group: THREE.Group;
  ring: THREE.Mesh;
  hitbox: THREE.Mesh;
  api: ApiHealthResult;
}

function truncateLabel(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function drawBadgeCanvas(
  canvas: HTMLCanvasElement,
  title: string,
  subtitle: string | null,
  accentHex: string,
  isError = false
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const r = h * 0.46;
  const padX = 12;
  const padY = 6;
  const rw = w - padX * 2;
  const rh = h - padY * 2;

  ctx.beginPath();
  ctx.roundRect(padX, padY, rw, rh, r);
  ctx.fillStyle = isError ? 'rgba(34, 15, 18, 0.92)' : 'rgba(13, 19, 30, 0.90)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = isError ? 'rgba(248, 113, 113, 0.85)' : accentHex;
  ctx.stroke();

  // Status dot on the left
  ctx.beginPath();
  ctx.arc(padX + 24, h / 2, 7, 0, Math.PI * 2);
  ctx.fillStyle = isError ? '#ef4444' : accentHex;
  ctx.fill();

  const textX = padX + 42;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  if (subtitle) {
    ctx.font = '700 22px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillStyle = isError ? '#fecaca' : '#f8fafc';
    ctx.fillText(truncateLabel(title, 20), textX, h * 0.38);

    ctx.font = '500 16px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillStyle = isError ? '#fca5a5' : '#cbd5e1';
    ctx.fillText(truncateLabel(subtitle, 22), textX, h * 0.69);
  } else {
    ctx.font = '700 23px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillStyle = isError ? '#fecaca' : '#f8fafc';
    ctx.fillText(truncateLabel(title, 22), textX, h * 0.51);
  }
}

function createTextSprite(
  title: string,
  subtitle: string | null,
  accentHex: string,
  isError = false,
  scaleX = 2.6,
  scaleY = 0.68
): { sprite: THREE.Sprite; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 104;
  drawBadgeCanvas(canvas, title, subtitle, accentHex, isError);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scaleX, scaleY, 1);
  return { sprite, canvas, texture };
}

function createCharacterRig(opts: {
  id: string;
  modelUrl: string;
  seed: number;
  shirtHex: string;
  pantsHex: string;
  hairHex: string;
  skinHex: string;
  accentHex: string;
  scale: number;
  title: string;
  subtitle: string;
  castShadow: boolean;
}): CharacterRig {
  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  const shirtMat = new THREE.MeshStandardMaterial({
    color: opts.shirtHex,
    roughness: 0.62,
    metalness: 0.05,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: opts.pantsHex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: '#1e2430',
    roughness: 0.7,
    metalness: 0.08,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: opts.skinHex,
    roughness: 0.68,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: opts.hairHex,
    roughness: 0.85,
    metalness: 0.03,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#0f172a' });

  const enableShadow = (mesh: THREE.Mesh) => {
    mesh.castShadow = opts.castShadow;
    mesh.receiveShadow = false;
    return mesh;
  };

  // Contact shadow disc
  const shadowGeo = new THREE.CircleGeometry(0.58, 24);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: '#090e14',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.03;
  group.add(shadowDisc);

  // Selection ring
  const ringGeo = new THREE.RingGeometry(0.68, 0.82, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: opts.accentHex,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  ring.visible = false;
  group.add(ring);

  // Legs with hip pivots at y = 0.86
  const makeLeg = (xOff: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOff, 0.86, 0);
    const leg = enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.66, 0.24), pantsMat));
    leg.position.y = -0.34;
    pivot.add(leg);
    const boot = enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.32), bootMat));
    boot.position.set(0, -0.74, 0.04);
    pivot.add(boot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.15);
  const rightLeg = makeLeg(0.15);
  bodyPivot.add(leftLeg, rightLeg);

  // Torso jacket
  const torso = enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.36), shirtMat));
  torso.position.y = 1.24;
  bodyPivot.add(torso);

  // Subtle jacket lapel accent
  const lapel = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.56, 0.03),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.6 })
  );
  lapel.position.set(0, 1.28, 0.18);
  bodyPivot.add(lapel);

  // Arms with shoulder pivots
  const makeArm = (xOff: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOff, 1.54, 0);
    const sleeve = enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.54, 0.2), shirtMat));
    sleeve.position.y = -0.24;
    pivot.add(sleeve);
    const hand = enableShadow(new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 10), skinMat));
    hand.position.y = -0.56;
    pivot.add(hand);
    return pivot;
  };
  const leftArm = makeArm(-0.42);
  const rightArm = makeArm(0.42);
  bodyPivot.add(leftArm, rightArm);

  // Head
  const head = enableShadow(new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 14), skinMat));
  head.position.y = 1.98;
  bodyPivot.add(head);

  // Hair cap + ponytail
  const hairCap = enableShadow(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.6),
      hairMat
    )
  );
  hairCap.position.set(0, 2.02, -0.02);
  bodyPivot.add(hairCap);

  const ponytail = enableShadow(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 0.16), hairMat));
  ponytail.position.set(0, 1.88, -0.32);
  ponytail.rotation.x = 0.28;
  bodyPivot.add(ponytail);

  // Eyes facing +Z
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), eyeMat);
  leftEye.position.set(-0.105, 1.99, 0.29);
  const rightEye = leftEye.clone();
  rightEye.position.x = 0.105;
  bodyPivot.add(leftEye, rightEye);

  // Floating nameplate badge
  const { sprite: badgeSprite, canvas: badgeCanvas, texture: badgeTexture } = createTextSprite(
    opts.title,
    opts.subtitle,
    opts.accentHex,
    false,
    2.9,
    0.72
  );
  badgeSprite.position.y = 2.95;
  group.add(badgeSprite);

  // Invisible raycast hitbox
  const hitGeo = new THREE.CylinderGeometry(0.75, 0.75, 2.7, 10);
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const hitbox = new THREE.Mesh(hitGeo, hitMat);
  hitbox.position.y = 1.35;
  hitbox.userData = { kind: 'api', apiId: opts.id };
  group.add(hitbox);

  group.scale.setScalar(opts.scale);

  const rig: CharacterRig = {
    group,
    bodyPivot,
    glbInstance: null,
    modelUrl: opts.modelUrl,
    seed: opts.seed,
    disposed: false,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    ring,
    badgeSprite,
    badgeCanvas,
    badgeTexture,
    lastBadgeText: `${opts.title}|${opts.subtitle}`,
    hitbox,
    accentHex: opts.accentHex,
  };

  // Load realistic Ready Player Me GLB model (cached across Casa <-> Chat switches)
  loadCharacterGltf(opts.modelUrl)
    .then((gltf) => {
      if (rig.disposed) return;
      const inst = instantiateGlbCharacter(gltf, 2.02, opts.castShadow);
      inst.wrapper.userData.isCachedGlb = true;
      poseGlbCharacter(inst, false, 0, performance.now(), false, opts.seed);
      rig.glbInstance = inst;
      rig.bodyPivot.visible = false;
      rig.group.add(inst.wrapper);
      rig.badgeSprite.position.y = inst.topY + 0.56;
    })
    .catch((err) => {
      console.warn('Falha ao carregar personagem GLB, mantendo fallback:', opts.modelUrl, err);
    });

  return rig;
}

function createCrossRig(api: ApiHealthResult, castShadow: boolean): CrossRig {
  const group = new THREE.Group();

  const moundMat = new THREE.MeshStandardMaterial({
    color: '#4c3a2d',
    roughness: 0.96,
    metalness: 0.0,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#8f7d6e',
    roughness: 0.9,
    metalness: 0.02,
  });
  const woodTrimMat = new THREE.MeshStandardMaterial({
    color: '#635449',
    roughness: 0.92,
    metalness: 0.02,
  });
  const gemMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#ef4444',
    emissiveIntensity: 0.95,
    roughness: 0.25,
  });

  // Soft shadow disc
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.95, 20),
    new THREE.MeshBasicMaterial({
      color: '#090c12',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  // Selection ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.08, 28),
    new THREE.MeshBasicMaterial({
      color: '#f87171',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  ring.visible = false;
  group.add(ring);

  // Earth mound
  const mound = new THREE.Mesh(new THREE.SphereGeometry(0.82, 14, 10), moundMat);
  mound.scale.set(1.05, 0.28, 0.8);
  mound.position.y = 0.08;
  mound.receiveShadow = true;
  group.add(mound);

  // Vertical timber post
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.85, 0.2), woodMat);
  post.position.y = 0.98;
  post.castShadow = castShadow;
  post.receiveShadow = true;
  group.add(post);

  // Horizontal crossbar
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.26, 0.22), woodMat);
  bar.position.y = 1.38;
  bar.castShadow = castShadow;
  bar.receiveShadow = true;
  group.add(bar);

  // Subtle base collar
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.34), woodTrimMat);
  collar.position.y = 0.2;
  group.add(collar);

  // Status gem
  const gem = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), gemMat);
  gem.position.set(0, 1.38, 0.13);
  group.add(gem);

  // Floating nameplate above cross
  const { sprite } = createTextSprite(api.keyName, 'offline', '#f87171', true, 2.55, 0.65);
  sprite.position.y = 2.45;
  group.add(sprite);

  // Invisible raycast hitbox
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 2.5, 1.1),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  hitbox.position.y = 1.25;
  hitbox.userData = { kind: 'cross', apiId: api.id };
  group.add(hitbox);

  return { group, ring, hitbox, api };
}

function disposeObjectTree(obj: THREE.Object3D): void {
  if (obj.userData?.isCachedGlb) return;
  const mesh = obj as THREE.Mesh;
  if (mesh.geometry) {
    mesh.geometry.dispose();
  }
  const mat = (mesh as THREE.Mesh | THREE.Sprite).material;
  if (mat) {
    const mats = Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (std.map) std.map.dispose();
      if (std.normalMap) std.normalMap.dispose();
      if (std.roughnessMap) std.roughnessMap.dispose();
      if (std.metalnessMap) std.metalnessMap.dispose();
      if (std.emissiveMap) std.emissiveMap.dispose();
      m.dispose();
    }
  }
  for (const child of obj.children) {
    disposeObjectTree(child);
  }
}

function computeCemeteryCrossCoords(count: number): Array<{ x: number; z: number }> {
  if (count <= 0) return [];
  const halfW = CEMETERY_SIZE.w * 0.36;
  const halfD = CEMETERY_SIZE.d * 0.32;
  if (count === 1) {
    return [{ x: CEMETERY_POS.x, z: CEMETERY_POS.z }];
  }
  const cols = count <= 4 ? Math.min(count, 3) : Math.min(4, Math.ceil(Math.sqrt(count * 1.4)));
  const rows = Math.ceil(count / cols);
  const out: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < count; i += 1) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const inRow = r === rows - 1 ? count - r * cols : cols;
    const tx = inRow === 1 ? 0 : (c / (inRow - 1)) * 2 - 1;
    const tz = rows === 1 ? 0 : (r / (rows - 1)) * 2 - 1;
    out.push({
      x: CEMETERY_POS.x + tx * halfW,
      z: CEMETERY_POS.z + tz * halfD,
    });
  }
  return out;
}

function createSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(140, 28, 18);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#5a86be') },
      horizonColor: { value: new THREE.Color('#d7e4f1') },
      bottomColor: { value: new THREE.Color('#97a68e') },
      sunDir: { value: new THREE.Vector3(28, 34, 24).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = dir.y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(h, 0.55))
          : mix(horizonColor, bottomColor, clamp(-h * 3.0, 0.0, 1.0));
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += vec3(1.0, 0.93, 0.78) * pow(sunAmt, 36.0) * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function createFlatGreenGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#4f7a42';
    ctx.fillRect(0, 0, size, size);

    // Subtle organic meadow variation (soft low-contrast blotches & blades)
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const shades = ['#568348', '#48703b', '#5e8b4e', '#446a38', '#638f52'];
    for (let i = 0; i < 420; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 10 + rand() * 34;
      ctx.globalAlpha = 0.14 + rand() * 0.12;
      ctx.fillStyle = shades[Math.floor(rand() * shades.length)];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 900; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      ctx.fillStyle = i % 2 === 0 ? '#6ea05a' : '#3a5f2f';
      ctx.fillRect(x, y, 2, 4 + rand() * 5);
    }
    ctx.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(20, 20);
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

export function House3DScene({
  onOpenChat,
  sophiaMode = 'idle',
  sophiaStatusText,
  compact = false,
  onExpand,
  topBarLeft,
  apiHealthResults = [],
  apiHealthTesting = false,
  onRetestApis,
  primaryKey = null,
}: InteractiveHouse3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [routineEnabled, setRoutineEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(ROUTINE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [activePreset, setActivePreset] = useState<CameraPresetId>('overview');
  const [firstPerson, setFirstPerson] = useState<boolean>(false);
  const [dockExpanded, setDockExpanded] = useState<boolean>(true);
  const [hoveredApi, setHoveredApi] = useState<ApiHealthResult | null>(null);
  const [selectedApi, setSelectedApi] = useState<ApiHealthResult | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Derived API states — identical semantics to InteractiveHouseView
  const primaryHealth = useMemo(
    () => (primaryKey ? apiHealthResults.find((r) => r.id === primaryKey.id) : undefined),
    [primaryKey, apiHealthResults]
  );
  const primaryIsOffline = Boolean(primaryKey && primaryHealth?.status === 'error');
  const primaryDisplayName = primaryKey?.keyName?.trim()
    ? truncateLabel(primaryKey.keyName, 20)
    : 'soph_I.A';

  const primaryDisplayLabel = useMemo(() => {
    if (primaryKey && !primaryHealth && apiHealthTesting) return 'testando…';
    if (sophiaMode === 'working') return sophiaStatusText?.trim() || 'trabalhando…';
    if (sophiaMode === 'chatting') return 'conversando';
    if (!routineEnabled) return 'rotina pausada';
    return 'online · ativa';
  }, [primaryKey, primaryHealth, apiHealthTesting, sophiaMode, sophiaStatusText, routineEnabled]);

  const secondaryOnlineApis = useMemo(
    () => apiHealthResults.filter((r) => r.status === 'online' && r.id !== primaryKey?.id),
    [apiHealthResults, primaryKey?.id]
  );
  const failedApis = useMemo(
    () => apiHealthResults.filter((r) => r.status === 'error'),
    [apiHealthResults]
  );
  const onlineCount = useMemo(
    () => apiHealthResults.filter((r) => r.status === 'online').length,
    [apiHealthResults]
  );

  const activeApiCard = selectedApi || hoveredApi;

  // Refs synced cleanly into the WebGL animation loop without recreating the renderer
  const stateRef = useRef({
    sophiaMode,
    routineEnabled,
    primaryDisplayName,
    primaryDisplayLabel,
    primaryIsOffline,
    primaryHealth,
    secondaryOnlineApis,
    failedApis,
    apiHealthTesting,
    selectedApiId: selectedApi?.id || null,
    compact,
    firstPerson,
  });
  stateRef.current = {
    sophiaMode,
    routineEnabled,
    primaryDisplayName,
    primaryDisplayLabel,
    primaryIsOffline,
    primaryHealth,
    secondaryOnlineApis,
    failedApis,
    apiHealthTesting,
    selectedApiId: selectedApi?.id || null,
    compact,
    firstPerson,
  };

  const apiByIdRef = useRef<Map<string, ApiHealthResult>>(new Map());
  useEffect(() => {
    const map = new Map<string, ApiHealthResult>();
    apiHealthResults.forEach((a) => map.set(a.id, a));
    apiByIdRef.current = map;
  }, [apiHealthResults]);

  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...(compact ? COMPACT_CAMERA.pos : CAMERA_PRESETS.overview.pos)),
    target: new THREE.Vector3(
      ...(compact ? COMPACT_CAMERA.target : CAMERA_PRESETS.overview.target)
    ),
  });

  const syncEntitiesRef = useRef<(() => void) | null>(null);
  const fpControlRef = useRef<{
    enter: () => void;
    exit: (presetId?: CameraPresetId) => void;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(ROUTINE_KEY, String(routineEnabled));
    } catch {
      // ignore storage errors
    }
  }, [routineEnabled]);

  const goToPreset = (id: CameraPresetId) => {
    if (firstPerson && fpControlRef.current) {
      fpControlRef.current.exit(id);
      return;
    }
    const preset = CAMERA_PRESETS[id];
    setActivePreset(id);
    cameraGoalRef.current.pos.set(...preset.pos);
    cameraGoalRef.current.target.set(...preset.target);
    cameraGoalRef.current.active = true;
  };

  const toggleFirstPerson = () => {
    if (!fpControlRef.current) return;
    if (firstPerson) {
      fpControlRef.current.exit('overview');
    } else {
      fpControlRef.current.enter();
    }
  };

  // Re-sync 3D characters & crosses whenever API health results or selection change
  useEffect(() => {
    syncEntitiesRef.current?.();
  }, [
    secondaryOnlineApis,
    failedApis,
    primaryIsOffline,
    primaryDisplayName,
    primaryDisplayLabel,
    primaryHealth,
    apiHealthTesting,
    selectedApi?.id,
  ]);

  // Main Three.js scene lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let rafId: number | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    setWebglError(null);

    // Detect software WebGL safely before creating renderer
    let isSoftwareGl = false;
    try {
      const probe = document.createElement('canvas');
      const gl =
        probe.getContext('webgl2') ||
        probe.getContext('webgl') ||
        (probe.getContext('experimental-webgl') as WebGLRenderingContext | null);
      if (!gl) {
        setWebglError('WebGL não está disponível neste navegador.');
        return;
      }
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        isSoftwareGl = /SwiftShader|llvmpipe|Software|Basic Render|ANGLE.*WARP/i.test(rendererStr);
      }
    } catch {
      isSoftwareGl = true;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('Não foi possível inicializar o renderizador 3D (WebGL).');
      return;
    }

    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(
      Math.max(1, container.clientWidth),
      Math.max(1, container.clientHeight)
    );
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#b9cee3');
    scene.fog = new THREE.FogExp2('#c8d9ea', 0.0082);

    const skyDome = createSkyDome();
    scene.add(skyDome);

    // Studio/sky IBL via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    if ('environmentIntensity' in scene) {
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.48;
    }

    // Lighting rig: cool sky + grounded earth bounce + warm afternoon sun + subtle rim
    const hemi = new THREE.HemisphereLight('#cfe4ff', '#606651', 1.15);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff2da', 2.4);
    sun.position.set(36, 46, 32);
    if (!isSoftwareGl) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.near = 6;
      sun.shadow.camera.far = 140;
      const b = 52;
      sun.shadow.camera.left = -b;
      sun.shadow.camera.right = b;
      sun.shadow.camera.top = b;
      sun.shadow.camera.bottom = -b;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.05;
    }
    scene.add(sun);

    const rim = new THREE.DirectionalLight('#9ec5f2', 0.7);
    rim.position.set(-34, 22, -30);
    scene.add(rim);

    // Camera + OrbitControls
    const initialCam = stateRef.current.compact ? COMPACT_CAMERA : CAMERA_PRESETS.overview;
    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.12,
      280
    );
    camera.rotation.order = 'YXZ';
    camera.position.set(...initialCam.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialCam.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minDistance = 7;
    controls.maxDistance = 110;
    controls.update();

    const cancelCameraGoal = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelCameraGoal);

    // Flat green meadow ground plane at y = 0
    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
    const grassTexture = createFlatGreenGroundTexture(maxAnisotropy);
    const flatGround = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({
        map: grassTexture,
        color: '#88b373',
        roughness: 0.96,
        metalness: 0,
      })
    );
    flatGround.rotation.x = -Math.PI / 2;
    flatGround.position.y = 0;
    flatGround.receiveShadow = true;
    scene.add(flatGround);

    // Containers for dynamic content
    const houseGroup = new THREE.Group();
    const treesGroup = new THREE.Group();
    const cemeteryGroup = new THREE.Group();
    const crossesGroup = new THREE.Group();
    const charactersGroup = new THREE.Group();
    scene.add(houseGroup, treesGroup, cemeteryGroup, crossesGroup, charactersGroup);

    // Procedural spacious unfurnished Three.js house + analytical collision/floor sampler
    const houseLayout: HouseLayoutData = createProceduralHouse({
      position: HOUSE_POS,
      castShadow: !isSoftwareGl,
      isSoftwareGl,
      maxAnisotropy,
    });
    houseGroup.add(houseLayout.group);

    for (const tr of PERIMETER_TREES) {
      treesGroup.add(createProceduralTree(tr.x, tr.z, tr.scale, !isSoftwareGl));
    }

    const groundHeightAt = (_x: number, _z: number): number => 0;

    // Cemetery base patch, weathered wooden fence & plaque (rebuilt after terrain loads to hug ground!)
    let plaqueBadgeObj: {
      sprite: THREE.Sprite;
      canvas: HTMLCanvasElement;
      texture: THREE.CanvasTexture;
    } | null = null;

    const rebuildCemeteryFence = () => {
      while (cemeteryGroup.children.length > 0) {
        const child = cemeteryGroup.children[0];
        cemeteryGroup.remove(child);
        disposeObjectTree(child);
      }
      plaqueBadgeObj = null;

      const x0 = CEMETERY_POS.x - CEMETERY_SIZE.w / 2;
      const x1 = CEMETERY_POS.x + CEMETERY_SIZE.w / 2;
      const z0 = CEMETERY_POS.z - CEMETERY_SIZE.d / 2;
      const z1 = CEMETERY_POS.z + CEMETERY_SIZE.d / 2;

      // Subtle earth/moss patch conforming to terrain slope
      const segX = 8;
      const segZ = 6;
      const patchGeo = new THREE.PlaneGeometry(CEMETERY_SIZE.w, CEMETERY_SIZE.d, segX, segZ);
      patchGeo.rotateX(-Math.PI / 2);
      const posAttr = patchGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i += 1) {
        const wx = CEMETERY_POS.x + posAttr.getX(i);
        const wz = CEMETERY_POS.z + posAttr.getZ(i);
        posAttr.setY(i, groundHeightAt(wx, wz) + 0.045);
      }
      patchGeo.computeVertexNormals();
      const patchMat = new THREE.MeshStandardMaterial({
        color: '#2c3a2d',
        roughness: 0.98,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const patch = new THREE.Mesh(patchGeo, patchMat);
      patch.position.set(CEMETERY_POS.x, 0, CEMETERY_POS.z);
      patch.receiveShadow = true;
      cemeteryGroup.add(patch);

      const postMat = new THREE.MeshStandardMaterial({
        color: '#6b5340',
        roughness: 0.92,
        metalness: 0.02,
      });
      const railMat = new THREE.MeshStandardMaterial({
        color: '#5a4534',
        roughness: 0.94,
        metalness: 0.02,
      });

      const addPost = (px: number, pz: number) => {
        const py = groundHeightAt(px, pz);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.15, 0.24), postMat);
        post.position.set(px, py + 0.54, pz);
        post.castShadow = !isSoftwareGl;
        post.receiveShadow = true;
        cemeteryGroup.add(post);
      };

      const addRail = (ax: number, az: number, bx: number, bz: number, yOff: number) => {
        const ay = groundHeightAt(ax, az) + yOff;
        const by = groundHeightAt(bx, bz) + yOff;
        const pA = new THREE.Vector3(ax, ay, az);
        const pB = new THREE.Vector3(bx, by, bz);
        const dir = new THREE.Vector3().subVectors(pB, pA);
        const len = dir.length();
        const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.11, 0.1), railMat);
        rail.position.copy(mid);
        rail.lookAt(pB);
        rail.rotateY(Math.PI / 2);
        rail.castShadow = !isSoftwareGl;
        cemeteryGroup.add(rail);
      };

      const backCount = 5;
      const sideCount = 4;
      for (let i = 0; i < backCount; i += 1) {
        const px = x0 + (i / (backCount - 1)) * CEMETERY_SIZE.w;
        addPost(px, z0);
      }
      for (let i = 1; i < sideCount; i += 1) {
        const pz = z0 + (i / (sideCount - 1)) * CEMETERY_SIZE.d;
        addPost(x1, pz);
        addPost(x0, pz);
      }

      // Back rail + right rail + short left rail leaving front open for clean sightline
      addRail(x0, z0, x1, z0, 0.88);
      addRail(x0, z0, x1, z0, 0.44);
      addRail(x1, z0, x1, z1, 0.88);
      addRail(x1, z0, x1, z1, 0.44);
      addRail(x0, z0, x0, z1, 0.88);
      addRail(x0, z0, x0, z1, 0.44);

      const failedLen = stateRef.current.failedApis.length;
      const labelTitle = stateRef.current.apiHealthTesting
        ? 'Testando APIs…'
        : failedLen > 0
          ? `Cemitério · ${failedLen} offline`
          : 'Terreno vazio';
      plaqueBadgeObj = createTextSprite(
        labelTitle,
        null,
        failedLen > 0 ? '#f87171' : '#4ade80',
        failedLen > 0,
        3.5,
        0.74
      );
      const py = groundHeightAt(CEMETERY_POS.x, z1 + 0.35);
      plaqueBadgeObj.sprite.position.set(CEMETERY_POS.x, py + 1.05, z1 + 0.35);
      cemeteryGroup.add(plaqueBadgeObj.sprite);
    };

    // Dynamic entity rigs
    let mainRig: CharacterRig | null = null;
    const secondaryRigs = new Map<string, CharacterRig>();
    let crossRigs: CrossRig[] = [];

    const updateMainRig = () => {
      const s = stateRef.current;
      if (!mainRig) {
        const mainId = s.primaryHealth?.id || '__primary__';
        mainRig = createCharacterRig({
          id: mainId,
          modelUrl: pickCharacterModelUrl(mainId, 0, true),
          seed: 0.17,
          shirtHex: '#2563eb',
          pantsHex: '#1f2937',
          hairHex: '#271e1a',
          skinHex: '#f1c6a5',
          accentHex: '#38bdf8',
          scale: 1.08,
          title: s.primaryDisplayName,
          subtitle: s.primaryDisplayLabel,
          castShadow: !isSoftwareGl,
        });
        charactersGroup.add(mainRig.group);
      }

      mainRig.hitbox.userData = {
        kind: 'api',
        apiId: s.primaryHealth?.id || '__primary__',
      };
      mainRig.group.visible = !s.primaryIsOffline;
      mainRig.ring.visible = Boolean(
        s.primaryHealth && s.selectedApiId === s.primaryHealth.id
      );

      const nextBadgeKey = `${s.primaryDisplayName}|${s.primaryDisplayLabel}`;
      if (mainRig.lastBadgeText !== nextBadgeKey) {
        mainRig.lastBadgeText = nextBadgeKey;
        drawBadgeCanvas(
          mainRig.badgeCanvas,
          s.primaryDisplayName,
          s.primaryDisplayLabel,
          '#38bdf8',
          false
        );
        mainRig.badgeTexture.needsUpdate = true;
      }
    };

    const syncEntities = () => {
      const s = stateRef.current;
      updateMainRig();

      // Secondary online API characters
      const activeIds = new Set(s.secondaryOnlineApis.map((a) => a.id));
      for (const [id, rig] of Array.from(secondaryRigs.entries())) {
        if (!activeIds.has(id)) {
          rig.disposed = true;
          charactersGroup.remove(rig.group);
          disposeObjectTree(rig.group);
          secondaryRigs.delete(id);
          persisted3dAgents.delete(id);
        }
      }

      const now = performance.now();
      s.secondaryOnlineApis.forEach((api, idx) => {
        if (!persisted3dAgents.has(api.id)) {
          const wpIndex = (idx * 3 + 2) % SCENE_WAYPOINTS.length;
          const wp = SCENE_WAYPOINTS[wpIndex];
          const jx = ((idx % 3) - 1) * 0.9;
          const jz = (Math.floor(idx / 3) % 2) * 0.9;
          persisted3dAgents.set(api.id, {
            x: wp.x + jx,
            z: wp.z + jz,
            waitUntilMs: now + 800 + idx * 600,
            phase: 'waiting',
            yaw: 0,
            targetYaw: 0,
            wpIndex,
            goalWpIndex: wpIndex,
            walkPhase: (idx * 0.31) % 1,
            speed: 0,
            turnRate: 0,
          });
        }

        let rig = secondaryRigs.get(api.id);
        if (!rig) {
          const pal = getApiPalette(api.id, idx);
          rig = createCharacterRig({
            id: api.id,
            modelUrl: pickCharacterModelUrl(api.id, idx, false),
            seed: (idx + 1) * 1.37,
            shirtHex: pal.shirt,
            pantsHex: '#1f2937',
            hairHex: pal.hair,
            skinHex: '#e9bda0',
            accentHex: pal.accent,
            scale: 0.96,
            title: api.keyName,
            subtitle: 'online',
            castShadow: !isSoftwareGl,
          });
          secondaryRigs.set(api.id, rig);
          charactersGroup.add(rig.group);
        }
        rig.ring.visible = s.selectedApiId === api.id;
      });

      // Cemetery crosses for EVERY failed API (including offline primaryKey!)
      crossRigs.forEach((c) => {
        crossesGroup.remove(c.group);
        disposeObjectTree(c.group);
      });
      crossRigs = [];

      const coords = computeCemeteryCrossCoords(s.failedApis.length);
      s.failedApis.forEach((api, idx) => {
        const pos = coords[idx];
        if (!pos) return;
        const rig = createCrossRig(api, !isSoftwareGl);
        const y = groundHeightAt(pos.x, pos.z);
        rig.group.position.set(pos.x, y, pos.z);
        rig.ring.visible = s.selectedApiId === api.id;
        crossesGroup.add(rig.group);
        crossRigs.push(rig);
      });

      // Update cemetery plaque text
      if (plaqueBadgeObj) {
        const failedLen = s.failedApis.length;
        const labelTitle = s.apiHealthTesting
          ? 'Testando APIs…'
          : failedLen > 0
            ? `Cemitério · ${failedLen} offline`
            : 'Terreno vazio';
        drawBadgeCanvas(
          plaqueBadgeObj.canvas,
          labelTitle,
          null,
          failedLen > 0 ? '#f87171' : '#4ade80',
          failedLen > 0
        );
        plaqueBadgeObj.texture.needsUpdate = true;
      }
    };

    syncEntitiesRef.current = syncEntities;
    rebuildCemeteryFence();
    syncEntities();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Throttled pointer raycasting for hover & click on characters and crosses
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let lastMoveCheck = 0;

    const getHitboxes = (): THREE.Object3D[] => {
      const list: THREE.Object3D[] = [];
      if (mainRig && mainRig.group.visible && stateRef.current.primaryHealth) {
        list.push(mainRig.hitbox);
      }
      secondaryRigs.forEach((rig) => list.push(rig.hitbox));
      crossRigs.forEach((c) => list.push(c.hitbox));
      return list;
    };

    const pickApi = (clientX: number, clientY: number): ApiHealthResult | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(getHitboxes(), false);
      if (hits.length === 0) return null;
      const apiId = hits[0].object.userData?.apiId as string | undefined;
      if (!apiId) return null;
      return apiByIdRef.current.get(apiId) || null;
    };

    const sampleFloorY = (x: number, z: number): number => {
      return houseLayout.sampleFloorY(x, z);
    };

    const distToSegment2D = (
      px: number,
      pz: number,
      ax: number,
      az: number,
      bx: number,
      bz: number
    ) => {
      const abx = bx - ax;
      const abz = bz - az;
      const abLenSq = abx * abx + abz * abz;
      if (abLenSq < 1e-6) return Math.hypot(px - ax, pz - az);
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / abLenSq));
      return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
    };

    const isPositionBlocked = (x: number, z: number, _currentFootY: number): boolean => {
      if (Math.abs(x) > FP_BOUNDS || Math.abs(z) > FP_BOUNDS) return true;

      // Exact circle-vs-AABB collision against procedural house walls, sills, & porch columns
      const rSq = FP_PLAYER_RADIUS * FP_PLAYER_RADIUS;
      for (const box of houseLayout.colliders) {
        const closestX = Math.max(box.minX, Math.min(x, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
        const dx = x - closestX;
        const dz = z - closestZ;
        if (dx * dx + dz * dz < rSq) return true;
      }

      // Perimeter tree trunks
      for (const tr of PERIMETER_TREES) {
        const dx = x - tr.x;
        const dz = z - tr.z;
        const rad = FP_PLAYER_RADIUS + 0.42 * tr.scale;
        if (dx * dx + dz * dz < rad * rad) return true;
      }

      // Cemetery wooden fence rails (front stays wide open so user walks right in)
      const cx0 = CEMETERY_POS.x - CEMETERY_SIZE.w / 2;
      const cx1 = CEMETERY_POS.x + CEMETERY_SIZE.w / 2;
      const cz0 = CEMETERY_POS.z - CEMETERY_SIZE.d / 2;
      const cz1 = CEMETERY_POS.z + CEMETERY_SIZE.d / 2;
      const fencePad = FP_PLAYER_RADIUS + 0.16;
      if (distToSegment2D(x, z, cx0, cz0, cx1, cz0) < fencePad) return true;
      if (distToSegment2D(x, z, cx1, cz0, cx1, cz1) < fencePad) return true;
      if (distToSegment2D(x, z, cx0, cz0, cx0, cz1) < fencePad) return true;

      // Cemetery crosses
      for (const cr of crossRigs) {
        const dx = x - cr.group.position.x;
        const dz = z - cr.group.position.z;
        if (dx * dx + dz * dz < (FP_PLAYER_RADIUS + 0.44) * (FP_PLAYER_RADIUS + 0.44)) {
          return true;
        }
      }

      return false;
    };

    // First-person grounded character state (collision + wall slide + gravity + jump + head-bob)
    const keysDown = new Set<string>();
    const fpState = {
      active: false,
      yaw: 0,
      pitch: 0,
      isLooking: false,
      lastX: 0,
      lastY: 0,
      posX: FP_START.x,
      posZ: FP_START.z,
      footY: 0,
      smoothFloorY: 0,
      velX: 0,
      velZ: 0,
      velY: 0,
      grounded: true,
      bobPhase: 0,
      bobAmount: 0,
      landingDip: 0,
    };
    const fpForward = new THREE.Vector3();
    const fpRight = new THREE.Vector3();

    const applyFpRotation = () => {
      camera.rotation.order = 'YXZ';
      camera.rotation.y = fpState.yaw;
      camera.rotation.x = fpState.pitch;
      camera.rotation.z = 0;
    };

    const enterFp = () => {
      cameraGoalRef.current.active = false;
      controls.enabled = false;
      keysDown.clear();
      fpState.active = true;
      fpState.isLooking = false;
      fpState.posX = FP_START.x;
      fpState.posZ = FP_START.z;
      // Nudge clear if ever overlapping a collider
      if (isPositionBlocked(fpState.posX, fpState.posZ, 0)) {
        fpState.posZ += 2.0;
      }
      fpState.footY = sampleFloorY(fpState.posX, fpState.posZ);
      fpState.smoothFloorY = fpState.footY;
      fpState.velX = 0;
      fpState.velZ = 0;
      fpState.velY = 0;
      fpState.grounded = true;
      fpState.bobPhase = 0;
      fpState.bobAmount = 0;
      fpState.landingDip = 0;
      camera.position.set(fpState.posX, fpState.footY + FP_EYE_HEIGHT, fpState.posZ);
      const dx = HOUSE_POS.x - fpState.posX;
      const dz = HOUSE_POS.z - fpState.posZ;
      fpState.yaw = Math.atan2(-dx, -dz);
      fpState.pitch = 0.02;
      applyFpRotation();
      renderer.domElement.style.cursor = 'grab';
      setFirstPerson(true);
    };

    const exitFp = (presetId: CameraPresetId = 'overview') => {
      keysDown.clear();
      fpState.active = false;
      fpState.isLooking = false;
      fpState.velX = 0;
      fpState.velZ = 0;
      fpState.velY = 0;
      controls.enabled = true;
      const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      controls.target.copy(camera.position).addScaledVector(lookDir, 6);
      setFirstPerson(false);
      const preset = CAMERA_PRESETS[presetId];
      setActivePreset(presetId);
      cameraGoalRef.current.pos.set(...preset.pos);
      cameraGoalRef.current.target.set(...preset.target);
      cameraGoalRef.current.active = true;
    };

    fpControlRef.current = { enter: enterFp, exit: exitFp };

    const isEditableTarget = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!fpState.active) return;
      if (isEditableTarget(e.target)) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        exitFp('overview');
        return;
      }
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }
      keysDown.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
    };

    const onWindowBlur = () => {
      keysDown.clear();
      fpState.isLooking = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    const onPointerMove = (e: PointerEvent) => {
      if (fpState.active && fpState.isLooking) {
        const dx = e.clientX - fpState.lastX;
        const dy = e.clientY - fpState.lastY;
        fpState.lastX = e.clientX;
        fpState.lastY = e.clientY;
        fpState.yaw -= dx * 0.0044;
        fpState.pitch = Math.max(-1.25, Math.min(1.25, fpState.pitch - dy * 0.0038));
        applyFpRotation();
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }
      const now = performance.now();
      if (now - lastMoveCheck < 55) return;
      lastMoveCheck = now;
      const api = pickApi(e.clientX, e.clientY);
      renderer.domElement.style.cursor = api ? 'pointer' : 'grab';
      setHoveredApi((prev) => (prev?.id === api?.id ? prev : api));
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (fpState.active && e.button === 0) {
        fpState.isLooking = true;
        fpState.lastX = e.clientX;
        fpState.lastY = e.clientY;
        renderer.domElement.style.cursor = 'grabbing';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (fpState.active && fpState.isLooking) {
        fpState.isLooking = false;
        renderer.domElement.style.cursor = 'grab';
      }
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return; // drag orbit/look, not click
      const api = pickApi(e.clientX, e.clientY);
      if (api) {
        setSelectedApi((prev) => (prev?.id === api.id ? null : api));
      } else {
        setSelectedApi(null);
      }
    };

    const onPointerLeave = () => {
      fpState.isLooking = false;
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    // ResizeObserver keeps viewport sharp on pane toggles
    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // Rescue helper: keep every agent strictly outside the house footprint & colliders
    const houseSafeBox = {
      minX: houseLayout.footprint.minX - 1.1,
      maxX: houseLayout.footprint.maxX + 1.1,
      minZ: houseLayout.footprint.minZ - 1.1,
      maxZ: houseLayout.footprint.maxZ + 1.1,
    };

    const isAgentInsideHouseZone = (x: number, z: number) =>
      x > houseSafeBox.minX &&
      x < houseSafeBox.maxX &&
      z > houseSafeBox.minZ &&
      z < houseSafeBox.maxZ;

    const ensureAgentOutsideHouse = (agent: PersistedAgent3D) => {
      if (isAgentInsideHouseZone(agent.x, agent.z) || isPositionBlocked(agent.x, agent.z, 0)) {
        const safeIdx = findNearestWaypointIndex(agent.x, agent.z);
        const wp = SCENE_WAYPOINTS[safeIdx];
        agent.x = wp.x;
        agent.z = wp.z;
        agent.wpIndex = safeIdx;
        agent.goalWpIndex = safeIdx;
        agent.phase = 'waiting';
        agent.speed = 0;
      }
    };

    ensureAgentOutsideHouse(persistedPrimaryAgent);
    persisted3dAgents.forEach((a) => ensureAgentOutsideHouse(a));

    // Smooth steering helper that walks strictly around the outside perimeter + slides off obstacles
    const moveAgentToward = (
      agent: PersistedAgent3D,
      tx: number,
      tz: number,
      dt: number,
      selfId: string,
      maxSpeed: number
    ): number => {
      const dx = tx - agent.x;
      const dz = tz - agent.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.05) {
        agent.speed = THREE.MathUtils.damp(agent.speed, 0, 7.5, dt);
        agent.turnRate = THREE.MathUtils.damp(agent.turnRate, 0, 6.0, dt);
        return dist;
      }

      // Gently slow down as the character arrives at the stop point
      const arriveFactor = Math.min(1, dist / 1.45);
      const targetSpeed = maxSpeed * Math.max(0.32, arriveFactor);
      agent.speed = THREE.MathUtils.damp(agent.speed, targetSpeed, 5.2, dt);

      // Desired direction + subtle soft avoidance from neighboring agents
      let dirX = dx / dist;
      let dirZ = dz / dist;

      const pushApart = (other: PersistedAgent3D, otherId: string) => {
        if (otherId === selfId) return;
        const ox = agent.x - other.x;
        const oz = agent.z - other.z;
        const od = Math.hypot(ox, oz);
        if (od > 0.01 && od < 1.35) {
          const strength = ((1.35 - od) / 1.35) * 0.65;
          dirX += (ox / od) * strength;
          dirZ += (oz / od) * strength;
        }
      };

      pushApart(persistedPrimaryAgent, '__primary__');
      persisted3dAgents.forEach((other, oid) => pushApart(other, oid));

      const norm = Math.hypot(dirX, dirZ) || 1;
      dirX /= norm;
      dirZ /= norm;

      const prevYaw = agent.yaw;
      agent.targetYaw = Math.atan2(dirX, dirZ);
      agent.yaw = lerpAngle(agent.yaw, agent.targetYaw, 1 - Math.exp(-6.2 * dt));
      let dYaw = agent.yaw - prevYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      agent.turnRate = THREE.MathUtils.damp(agent.turnRate, dYaw / Math.max(0.008, dt), 6.0, dt);

      const moveStep = Math.min(dist, agent.speed * dt);
      const nx = agent.x + dirX * moveStep;
      const nz = agent.z + dirZ * moveStep;

      const blocked = (px: number, pz: number) =>
        isAgentInsideHouseZone(px, pz) || isPositionBlocked(px, pz, 0);

      let movedDist = 0;
      if (!blocked(nx, nz)) {
        movedDist = moveStep;
        agent.x = nx;
        agent.z = nz;
      } else if (!blocked(nx, agent.z)) {
        movedDist = Math.abs(nx - agent.x);
        agent.x = nx;
      } else if (!blocked(agent.x, nz)) {
        movedDist = Math.abs(nz - agent.z);
        agent.z = nz;
      } else {
        // Re-route cleanly to nearest outer ring node if ever pinched
        agent.speed = 0;
        const safeIdx = findNearestWaypointIndex(agent.x, agent.z);
        agent.wpIndex = safeIdx;
      }

      agent.walkPhase = (agent.walkPhase + movedDist / AGENT_STRIDE_LEN) % 1;
      return dist;
    };

    // Advance agent movement around the perimeter ring (never cutting through the house!)
    const advanceAgent = (
      agent: PersistedAgent3D,
      selfId: string,
      now: number,
      dt: number,
      allowWalk: boolean,
      forcedSpot: Waypoint3D | null
    ): { moving: boolean; speedNorm: number } => {
      ensureAgentOutsideHouse(agent);

      if (forcedSpot) {
        const goalIdx = findNearestWaypointIndex(forcedSpot.x, forcedSpot.z);
        const directDist = Math.hypot(forcedSpot.x - agent.x, forcedSpot.z - agent.z);

        // Walk around the perimeter ring first if far away from forced front-lawn spot
        if (directDist > 7.5 && agent.wpIndex !== goalIdx) {
          const nextIdx = nextRingStep(agent.wpIndex, goalIdx);
          const wp = SCENE_WAYPOINTS[nextIdx];
          const d = moveAgentToward(agent, wp.x, wp.z, dt, selfId, AGENT_WALK_SPEED * 1.15);
          if (d < 0.7) {
            agent.wpIndex = nextIdx;
          }
          return { moving: true, speedNorm: Math.min(1, agent.speed / AGENT_WALK_SPEED) };
        }

        const d = moveAgentToward(
          agent,
          forcedSpot.x,
          forcedSpot.z,
          dt,
          selfId,
          AGENT_WALK_SPEED * 1.1
        );
        if (d > 0.35) {
          return { moving: true, speedNorm: Math.min(1, agent.speed / AGENT_WALK_SPEED) };
        }

        agent.speed = THREE.MathUtils.damp(agent.speed, 0, 8.0, dt);
        agent.turnRate = THREE.MathUtils.damp(agent.turnRate, 0, 6.0, dt);
        if (forcedSpot.faceX !== undefined && forcedSpot.faceZ !== undefined) {
          agent.targetYaw = Math.atan2(forcedSpot.faceX - agent.x, forcedSpot.faceZ - agent.z);
          agent.yaw = lerpAngle(agent.yaw, agent.targetYaw, 1 - Math.exp(-5.0 * dt));
        }
        return { moving: false, speedNorm: 0 };
      }

      if (!allowWalk) {
        agent.speed = THREE.MathUtils.damp(agent.speed, 0, 7.5, dt);
        agent.turnRate = THREE.MathUtils.damp(agent.turnRate, 0, 6.0, dt);
        return { moving: false, speedNorm: 0 };
      }

      if (agent.phase === 'waiting') {
        agent.speed = THREE.MathUtils.damp(agent.speed, 0, 7.5, dt);
        agent.turnRate = THREE.MathUtils.damp(agent.turnRate, 0, 6.0, dt);
        const curWp = SCENE_WAYPOINTS[agent.wpIndex] || SCENE_WAYPOINTS[0];
        if (curWp.faceX !== undefined && curWp.faceZ !== undefined) {
          agent.targetYaw = Math.atan2(curWp.faceX - agent.x, curWp.faceZ - agent.z);
          agent.yaw = lerpAngle(agent.yaw, agent.targetYaw, 1 - Math.exp(-3.4 * dt));
        }
        if (now >= agent.waitUntilMs) {
          let goalIdx = Math.floor(Math.random() * SCENE_WAYPOINTS.length);
          if (goalIdx === agent.wpIndex) {
            goalIdx = (goalIdx + 2) % SCENE_WAYPOINTS.length;
          }
          agent.goalWpIndex = goalIdx;
          agent.phase = 'walking';
        }
        return { moving: false, speedNorm: 0 };
      }

      // Walk step-by-step along adjacent perimeter nodes so paths ALWAYS clear the house & cemetery
      const targetIdx =
        agent.wpIndex === agent.goalWpIndex
          ? agent.goalWpIndex
          : nextRingStep(agent.wpIndex, agent.goalWpIndex);
      const wp = SCENE_WAYPOINTS[targetIdx] || SCENE_WAYPOINTS[0];
      const dist = moveAgentToward(agent, wp.x, wp.z, dt, selfId, AGENT_WALK_SPEED);

      if (dist < 0.72) {
        agent.wpIndex = targetIdx;
        if (agent.wpIndex === agent.goalWpIndex) {
          agent.phase = 'waiting';
          agent.waitUntilMs = now + wp.waitMs + Math.random() * 1400;
          if (wp.faceX !== undefined && wp.faceZ !== undefined) {
            agent.targetYaw = Math.atan2(wp.faceX - agent.x, wp.faceZ - agent.z);
          }
          return { moving: false, speedNorm: 0 };
        }
      }
      return { moving: true, speedNorm: Math.min(1, agent.speed / AGENT_WALK_SPEED) };
    };

    const poseCharacter = (
      rig: CharacterRig,
      agent: PersistedAgent3D,
      moving: boolean,
      now: number,
      isWorking = false,
      speedNorm = 1
    ) => {
      const y = groundHeightAt(agent.x, agent.z);
      rig.group.position.set(agent.x, y, agent.z);
      rig.group.rotation.y = agent.yaw;

      if (rig.glbInstance) {
        poseGlbCharacter(
          rig.glbInstance,
          moving,
          agent.walkPhase,
          now,
          isWorking,
          rig.seed,
          speedNorm,
          agent.turnRate
        );
        return;
      }

      if (moving) {
        const swing = Math.sin(agent.walkPhase * Math.PI * 2) * 0.55;
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.leftArm.rotation.x = -swing * 0.72;
        rig.rightArm.rotation.x = swing * 0.72;
        rig.bodyPivot.position.y = Math.abs(Math.sin(agent.walkPhase * Math.PI * 2)) * 0.08;
      } else if (isWorking) {
        const bob = Math.sin(now * 0.008) * 0.04;
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.leftArm.rotation.x = -0.65 + Math.sin(now * 0.015) * 0.12;
        rig.rightArm.rotation.x = -0.65 - Math.sin(now * 0.015) * 0.12;
        rig.bodyPivot.position.y = bob;
      } else {
        const idleBreath = Math.sin(now * 0.0022 + agent.wpIndex) * 0.025;
        rig.leftLeg.rotation.x *= 0.85;
        rig.rightLeg.rotation.x *= 0.85;
        rig.leftArm.rotation.x = Math.sin(now * 0.0018) * 0.06;
        rig.rightArm.rotation.x = -Math.sin(now * 0.0018) * 0.06;
        rig.bodyPivot.position.y = idleBreath;
      }
    };

    // Main animation loop with safe software-GL pacing
    let lastTime = performance.now();

    const animate = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const s = stateRef.current;

      // Smoothly transition FOV between orbit (42°) and spacious first-person (70°)
      const targetFov = fpState.active ? 70 : 42;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7.5, dt);
        camera.updateProjectionMatrix();
      }

      if (fpState.active) {
        // Keyboard turning (ArrowLeft/Right or Q/E)
        if (keysDown.has('ArrowLeft') || keysDown.has('KeyQ')) {
          fpState.yaw += FP_TURN_SPEED * dt;
        }
        if (keysDown.has('ArrowRight') || keysDown.has('KeyE')) {
          fpState.yaw -= FP_TURN_SPEED * dt;
        }
        applyFpRotation();

        // Wish horizontal velocity from WASD / ArrowUp / ArrowDown
        let moveF = 0;
        let moveR = 0;
        if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) moveF += 1;
        if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) moveF -= 1;
        if (keysDown.has('KeyD')) moveR += 1;
        if (keysDown.has('KeyA')) moveR -= 1;

        const isSprinting =
          keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
        const maxSpeed = isSprinting ? FP_SPRINT_SPEED : FP_WALK_SPEED;

        let wishVX = 0;
        let wishVZ = 0;
        if (moveF !== 0 || moveR !== 0) {
          const norm = Math.hypot(moveF, moveR);
          fpForward.set(-Math.sin(fpState.yaw), 0, -Math.cos(fpState.yaw));
          fpRight.set(Math.cos(fpState.yaw), 0, -Math.sin(fpState.yaw));
          wishVX =
            ((fpForward.x * moveF + fpRight.x * moveR) / norm) * maxSpeed;
          wishVZ =
            ((fpForward.z * moveF + fpRight.z * moveR) / norm) * maxSpeed;
        }

        // Smooth acceleration & ground friction for weighted character feel
        const blend = moveF !== 0 || moveR !== 0 ? FP_ACCEL : FP_FRICTION;
        const factor = 1 - Math.exp(-blend * dt);
        fpState.velX += (wishVX - fpState.velX) * factor;
        fpState.velZ += (wishVZ - fpState.velZ) * factor;

        // Sub-stepped horizontal move with solid wall sliding (never tunnels!)
        const totalDx = fpState.velX * dt;
        const totalDz = fpState.velZ * dt;
        const moveDist = Math.hypot(totalDx, totalDz);
        const subSteps = Math.max(1, Math.ceil(moveDist / 0.1));
        const stepDx = totalDx / subSteps;
        const stepDz = totalDz / subSteps;

        for (let i = 0; i < subSteps; i += 1) {
          const nx = fpState.posX + stepDx;
          const nz = fpState.posZ + stepDz;
          if (!isPositionBlocked(nx, nz, fpState.footY)) {
            fpState.posX = nx;
            fpState.posZ = nz;
          } else if (!isPositionBlocked(nx, fpState.posZ, fpState.footY)) {
            fpState.posX = nx;
            fpState.velZ *= 0.2;
          } else if (!isPositionBlocked(fpState.posX, nz, fpState.footY)) {
            fpState.posZ = nz;
            fpState.velX *= 0.2;
          } else {
            fpState.velX = 0;
            fpState.velZ = 0;
            break;
          }
        }

        // Jump on Space when grounded + real gravity + floor step-up
        const groundY = sampleFloorY(fpState.posX, fpState.posZ);
        if (keysDown.has('Space') && fpState.grounded) {
          fpState.velY = FP_JUMP_VEL;
          fpState.grounded = false;
        }

        if (!fpState.grounded || fpState.footY > groundY + 0.04) {
          fpState.grounded = false;
          fpState.velY -= FP_GRAVITY * dt;
          fpState.footY += fpState.velY * dt;
          if (fpState.footY <= groundY) {
            const impact = Math.min(1, Math.abs(fpState.velY) / 10);
            fpState.footY = groundY;
            fpState.velY = 0;
            fpState.grounded = true;
            fpState.landingDip = Math.max(fpState.landingDip, impact * 0.18);
          }
        } else {
          fpState.footY = THREE.MathUtils.damp(fpState.footY, groundY, 18, dt);
        }

        fpState.smoothFloorY = THREE.MathUtils.damp(
          fpState.smoothFloorY,
          fpState.footY,
          20,
          dt
        );
        fpState.landingDip = THREE.MathUtils.damp(fpState.landingDip, 0, 12, dt);

        // Realistic footstep head-bob + tiny lateral sway while walking/sprinting on ground
        const horizSpeed = Math.hypot(fpState.velX, fpState.velZ);
        const bobTarget = fpState.grounded && horizSpeed > 0.35 ? Math.min(1, horizSpeed / FP_WALK_SPEED) : 0;
        fpState.bobAmount = THREE.MathUtils.damp(fpState.bobAmount, bobTarget, 10, dt);
        if (horizSpeed > 0.35 && fpState.grounded) {
          fpState.bobPhase += horizSpeed * dt * (isSprinting ? 2.1 : 2.35);
        }
        const bobY = Math.sin(fpState.bobPhase * 2) * 0.048 * fpState.bobAmount;
        const bobSide = Math.cos(fpState.bobPhase) * 0.022 * fpState.bobAmount;

        fpRight.set(Math.cos(fpState.yaw), 0, -Math.sin(fpState.yaw));
        camera.position.set(
          fpState.posX + fpRight.x * bobSide,
          fpState.smoothFloorY + FP_EYE_HEIGHT + bobY - fpState.landingDip,
          fpState.posZ + fpRight.z * bobSide
        );
      } else {
        // Smooth damped camera preset transitions
        if (cameraGoalRef.current.active) {
          const lambda = 5.5;
          camera.position.x = THREE.MathUtils.damp(
            camera.position.x,
            cameraGoalRef.current.pos.x,
            lambda,
            dt
          );
          camera.position.y = THREE.MathUtils.damp(
            camera.position.y,
            cameraGoalRef.current.pos.y,
            lambda,
            dt
          );
          camera.position.z = THREE.MathUtils.damp(
            camera.position.z,
            cameraGoalRef.current.pos.z,
            lambda,
            dt
          );
          controls.target.x = THREE.MathUtils.damp(
            controls.target.x,
            cameraGoalRef.current.target.x,
            lambda,
            dt
          );
          controls.target.y = THREE.MathUtils.damp(
            controls.target.y,
            cameraGoalRef.current.target.y,
            lambda,
            dt
          );
          controls.target.z = THREE.MathUtils.damp(
            controls.target.z,
            cameraGoalRef.current.target.z,
            lambda,
            dt
          );
          if (
            camera.position.distanceTo(cameraGoalRef.current.pos) < 0.08 &&
            controls.target.distanceTo(cameraGoalRef.current.target) < 0.08
          ) {
            cameraGoalRef.current.active = false;
          }
        }
        controls.update();
      }

      // Main character movement
      if (mainRig && mainRig.group.visible) {
        const forced =
          s.sophiaMode === 'chatting'
            ? CHAT_SPOT
            : s.sophiaMode === 'working'
              ? WORK_SPOT
              : null;
        const { moving, speedNorm } = advanceAgent(
          persistedPrimaryAgent,
          '__primary__',
          now,
          dt,
          s.routineEnabled,
          forced
        );
        poseCharacter(
          mainRig,
          persistedPrimaryAgent,
          moving,
          now,
          !moving && s.sophiaMode === 'working',
          speedNorm
        );
      }

      // Secondary API characters movement
      secondaryRigs.forEach((rig, id) => {
        const agent = persisted3dAgents.get(id);
        if (!agent) return;
        const { moving, speedNorm } = advanceAgent(agent, id, now, dt, s.routineEnabled, null);
        poseCharacter(rig, agent, moving, now, false, speedNorm);
      });

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        const gl = renderer.getContext();
        const done = () => {
          if (disposed) return;
          rafId = requestAnimationFrame(animate);
        };
        if (typeof gl.finish === 'function') {
          gl.finish();
        }
        fallbackTimer = setTimeout(done, 48);
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      syncEntitiesRef.current = null;
      fpControlRef.current = null;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      controls.removeEventListener('start', cancelCameraGoal);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      if (mainRig) mainRig.disposed = true;
      secondaryRigs.forEach((r) => {
        r.disposed = true;
      });
      disposeObjectTree(scene);
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#11151d] text-slate-100">
      {/* Slim Header — matches InteractiveHouseView */}
      {compact ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#141923] px-3 py-2">
          <div className="min-w-0 truncate text-xs">
            <span className="font-semibold text-white">Escritório ao vivo</span>
            <span className="mx-1.5 text-slate-500">·</span>
            <span className={primaryIsOffline ? 'text-red-300' : 'text-sky-300'}>
              {primaryIsOffline
                ? `${primaryDisplayName} (offline)`
                : `${primaryDisplayName} · ${primaryDisplayLabel}`}
            </span>
          </div>
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              title="Expandir cenário 3D"
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10 whitespace-nowrap"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Expandir</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#141923] px-5">
          <div className="flex items-center gap-2 min-w-0">{topBarLeft}</div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onRetestApis && (
              <button
                type="button"
                onClick={onRetestApis}
                disabled={apiHealthTesting}
                title="Testar novamente todas as APIs salvas (ultra leve, ~5–10 tokens)"
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3 w-3 ${apiHealthTesting ? 'animate-spin' : ''}`} />
                <span>
                  {apiHealthTesting
                    ? 'Testando…'
                    : apiHealthResults.length > 0
                      ? `${onlineCount} on · ${failedApis.length} off`
                      : 'Testar APIs'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setRoutineEnabled((v) => !v)}
              title={
                routineEnabled
                  ? 'Pausar rotina autônoma da soph_I.A (0 tokens)'
                  : 'Retomar rotina autônoma da soph_I.A (0 tokens)'
              }
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                routineEnabled
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {routineEnabled ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{routineEnabled ? 'Rotina ativa' : 'Rotina pausada'}</span>
            </button>
            <button
              type="button"
              onClick={() => goToPreset('overview')}
              title="Centralizar câmera 3D"
              aria-label="Centralizar câmera 3D"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            {!topBarLeft && (
              <button
                type="button"
                onClick={onOpenChat}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-blue-500/40 bg-blue-600/20 px-2.5 text-[11px] font-medium text-blue-200 transition-colors hover:bg-blue-600/35 whitespace-nowrap shrink-0"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Abrir chat</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* WebGL Viewport — isolated mount div from React overlays (no backdrop-blur!) */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-[#b9cee3]">
        <div ref={mountRef} className="h-full w-full" />

        {/* WebGL unavailable fallback */}
        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#11151d] p-6 text-center">
            <div className="max-w-sm rounded-lg border border-red-500/30 bg-[#1a1318] p-4 text-xs text-red-200">
              {webglError}
            </div>
          </div>
        )}

        {/* API status hover / selected detail card (solid opaque bg — zero backdrop-blur!) */}
        {activeApiCard && (
          <div className="absolute left-3 top-3 max-w-[290px] sm:max-w-sm rounded-lg border border-white/15 bg-[#0c121c]/95 p-3 text-xs text-slate-100 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      activeApiCard.status === 'online' ? 'bg-emerald-400' : 'bg-red-400'
                    }`}
                  />
                  <span className="truncate font-semibold text-white">
                    {activeApiCard.keyName}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[11px] text-slate-400">
                  {activeApiCard.providerLabel} · {activeApiCard.modelName || 'modelo padrão'}
                </div>
              </div>
              {selectedApi && (
                <button
                  type="button"
                  onClick={() => setSelectedApi(null)}
                  aria-label="Fechar detalhes da API"
                  className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {activeApiCard.status === 'online' ? (
              <div className="mt-2 text-[11px] text-emerald-300">
                Ativa no terreno 3D
                {typeof activeApiCard.latencyMs === 'number'
                  ? ` · ${activeApiCard.latencyMs} ms`
                  : ''}
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                <div className="text-[11px] font-medium text-red-300">
                  Offline / Cruz no cemitério
                </div>
                {activeApiCard.error && (
                  <p className="max-h-24 overflow-auto rounded bg-red-950/60 px-2 py-1.5 text-[11px] leading-relaxed text-red-200">
                    {activeApiCard.error}
                  </p>
                )}
              </div>
            )}

            {selectedApi && onRetestApis && (
              <button
                type="button"
                onClick={onRetestApis}
                disabled={apiHealthTesting}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-100 transition-colors hover:bg-white/15 disabled:opacity-60"
              >
                <RefreshCw className={`h-3 w-3 ${apiHealthTesting ? 'animate-spin' : ''}`} />
                <span>{apiHealthTesting ? 'Testando…' : 'Testar novamente'}</span>
              </button>
            )}
          </div>
        )}

        {/* Compact hint bar when walking in first-person mode */}
        {!compact && firstPerson && (
          <div className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 rounded-md border border-white/15 bg-[#0c121c]/90 px-3 py-1 text-[11px] text-slate-200 whitespace-nowrap shadow">
            Arraste para olhar · WASD / Setas andar · Shift correr · Espaço pular · ESC sair
          </div>
        )}

        {/* Compact collapsible camera preset dock (hidden in narrow Chat side view) */}
        {!compact && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-lg border border-white/15 bg-[#0c121c]/92 p-1 shadow-lg">
            {dockExpanded && (
              <>
                {(Object.values(CAMERA_PRESETS) as CameraPreset[]).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => goToPreset(preset.id)}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      !firstPerson && activePreset === preset.id
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                        : 'text-slate-300 border border-transparent hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {preset.id === 'overview' && <Compass className="h-3 w-3" />}
                    {preset.id === 'cabin' && <Home className="h-3 w-3" />}
                    {preset.id === 'cemetery' && <Crosshair className="h-3 w-3" />}
                    <span>{preset.label}</span>
                  </button>
                ))}
                <span className="mx-0.5 h-4 w-px bg-white/15" aria-hidden="true" />
                <button
                  type="button"
                  onClick={toggleFirstPerson}
                  title={
                    firstPerson
                      ? 'Sair da visão em primeira pessoa (ESC)'
                      : 'Entrar na visão em primeira pessoa e andar pelo local'
                  }
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    firstPerson
                      ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/45'
                      : 'bg-blue-600/25 text-blue-200 border border-blue-400/40 hover:bg-blue-600/40'
                  }`}
                >
                  {firstPerson ? (
                    <>
                      <LogOut className="h-3 w-3" />
                      <span>Sair</span>
                    </>
                  ) : (
                    <>
                      <Footprints className="h-3 w-3" />
                      <span>Entrar</span>
                    </>
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setDockExpanded((v) => !v)}
              title={dockExpanded ? 'Recolher controles de câmera' : 'Mostrar controles de câmera'}
              aria-label={dockExpanded ? 'Recolher câmera' : 'Mostrar câmera'}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white"
            >
              {dockExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        )}

      </div>
    </div>
  );
}
