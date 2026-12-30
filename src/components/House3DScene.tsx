import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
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

const ROUTINE_KEY = 'sophia_routine_enabled_v1';
const CABIN_URL = '/models/stone_cabin.glb';

type CameraPresetId = 'overview' | 'cabin' | 'cemetery' | 'top';

interface CameraPreset {
  id: CameraPresetId;
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
}

const CABIN_POS = { x: -8.0, z: -2.0 };
const CEMETERY_POS = { x: 19.5, z: 2.5 };
const CEMETERY_SIZE = { w: 12.0, d: 8.6 };

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  overview: {
    id: 'overview',
    label: 'Geral',
    pos: [24, 24, 46],
    target: [2.0, 2.8, 0.5],
  },
  cabin: {
    id: 'cabin',
    label: 'Cabana',
    pos: [8.0, 12.0, 26.5],
    target: [CABIN_POS.x, 3.2, CABIN_POS.z],
  },
  cemetery: {
    id: 'cemetery',
    label: 'Cemitério',
    pos: [24.0, 9.5, 17.5],
    target: [CEMETERY_POS.x, 1.0, CEMETERY_POS.z],
  },
  top: {
    id: 'top',
    label: 'Topo',
    pos: [1.5, 62, 14],
    target: [1.5, 0, 0.5],
  },
};

const COMPACT_CAMERA: CameraPreset = {
  id: 'cabin',
  label: 'Cabana',
  pos: [12, 15, 34],
  target: [-2.0, 2.8, 1.5],
};

const FP_EYE_HEIGHT = 1.72;
const FP_PLAYER_RADIUS = 0.32;
const FP_MAX_STEP_UP = 1.5;
const FP_WALK_SPEED = 5.2;
const FP_SPRINT_SPEED = 9.0;
const FP_ACCEL = 26;
const FP_FRICTION = 15;
const FP_GRAVITY = 20.0;
const FP_JUMP_VEL = 6.2;
const FP_TURN_SPEED = 1.75;
const FP_BOUNDS = 92;
const FP_START = { x: -3.0, z: 16.5 };

interface Waypoint3D {
  x: number;
  z: number;
  waitMs: number;
  faceX?: number;
  faceZ?: number;
}

// Clear outdoor loop around the spacious 35m stone cabin, porch, and cemetery
const SCENE_WAYPOINTS: Waypoint3D[] = [
  { x: -2.0, z: 13.8, waitMs: 4200, faceX: -8.0, faceZ: 0 },
  { x: 6.5, z: 12.2, waitMs: 3800, faceX: 0, faceZ: 2.0 },
  { x: 11.8, z: 4.0, waitMs: 4400, faceX: 19.5, faceZ: 2.5 },
  { x: 11.4, z: -6.5, waitMs: 3900, faceX: -6.0, faceZ: -2.0 },
  { x: 3.5, z: -15.8, waitMs: 4600, faceX: -8.0, faceZ: -2.0 },
  { x: -13.5, z: -15.5, waitMs: 4200, faceX: -8.0, faceZ: -2.0 },
  { x: -27.5, z: -3.0, waitMs: 4800, faceX: -8.0, faceZ: -2.0 },
  { x: -22.5, z: 13.5, waitMs: 4100, faceX: -8.0, faceZ: 2.0 },
  { x: -11.0, z: 15.8, waitMs: 5000, faceX: -8.0, faceZ: 1.0 },
  { x: 4.2, z: 16.5, waitMs: 4200, faceX: 10.0, faceZ: 9.0 },
  { x: 14.0, z: 12.5, waitMs: 4500, faceX: 19.5, faceZ: 2.5 },
  { x: -5.2, z: 12.4, waitMs: 4600, faceX: -8.0, faceZ: -2.0 },
];

const CHAT_SPOT: Waypoint3D = { x: -3.8, z: 13.6, waitMs: 5000, faceX: -3.8, faceZ: 20 };
const WORK_SPOT: Waypoint3D = { x: -0.5, z: 12.5, waitMs: 5000, faceX: -6.0, faceZ: 0 };

interface PersistedAgent3D {
  x: number;
  z: number;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  walkStartMs: number;
  walkDurationMs: number;
  waitUntilMs: number;
  phase: 'walking' | 'waiting';
  yaw: number;
  targetYaw: number;
  wpIndex: number;
  walkPhase: number;
}

// Persisted across Casa <-> Chat view mode switches so characters never disappear or reset
const persisted3dAgents = new Map<string, PersistedAgent3D>();
let persistedPrimaryAgent: PersistedAgent3D = {
  x: SCENE_WAYPOINTS[0].x,
  z: SCENE_WAYPOINTS[0].z,
  startX: SCENE_WAYPOINTS[0].x,
  startZ: SCENE_WAYPOINTS[0].z,
  targetX: SCENE_WAYPOINTS[0].x,
  targetZ: SCENE_WAYPOINTS[0].z,
  walkStartMs: 0,
  walkDurationMs: 2200,
  waitUntilMs: 0,
  phase: 'waiting',
  yaw: 0.4,
  targetYaw: 0.4,
  wpIndex: 0,
  walkPhase: 0,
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

  return {
    group,
    bodyPivot,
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
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = (mesh as THREE.Mesh | THREE.Sprite).material;
    if (!mat) return;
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
  });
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

function createFlatGreenGroundTexture(): THREE.CanvasTexture {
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
  texture.repeat.set(18, 18);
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
  const [cabinProgress, setCabinProgress] = useState<number>(0);
  const [cabinLoadedMb, setCabinLoadedMb] = useState<number>(0);
  const [cabinReady, setCabinReady] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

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

    setLoadError(null);
    setWebglError(null);
    setCabinReady(false);
    setCabinProgress(0);
    setCabinLoadedMb(0);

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
    const grassTexture = createFlatGreenGroundTexture();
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
    const cabinGroup = new THREE.Group();
    const cemeteryGroup = new THREE.Group();
    const crossesGroup = new THREE.Group();
    const charactersGroup = new THREE.Group();
    scene.add(cabinGroup, cemeteryGroup, crossesGroup, charactersGroup);

    let cabinRoot: THREE.Object3D | null = null;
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

    const seatCabinOnTerrain = () => {
      if (!cabinRoot) return;
      cabinRoot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(cabinRoot);
      const bottomOffset = cabinRoot.position.y - box.min.y;
      cabinRoot.position.y = bottomOffset - 0.02;
    };

    // Dynamic entity rigs
    let mainRig: CharacterRig | null = null;
    const secondaryRigs = new Map<string, CharacterRig>();
    let crossRigs: CrossRig[] = [];

    const updateMainRig = () => {
      const s = stateRef.current;
      if (!mainRig) {
        mainRig = createCharacterRig({
          id: s.primaryHealth?.id || '__primary__',
          shirtHex: '#2563eb',
          pantsHex: '#1f2937',
          hairHex: '#271e1a',
          skinHex: '#f1c6a5',
          accentHex: '#38bdf8',
          scale: 1.12,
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
            startX: wp.x + jx,
            startZ: wp.z + jz,
            targetX: wp.x + jx,
            targetZ: wp.z + jz,
            walkStartMs: now,
            walkDurationMs: 2400,
            waitUntilMs: now + 800 + idx * 600,
            phase: 'waiting',
            yaw: 0,
            targetYaw: 0,
            wpIndex,
            walkPhase: (idx * 0.31) % 1,
          });
        }

        let rig = secondaryRigs.get(api.id);
        if (!rig) {
          const pal = getApiPalette(api.id, idx);
          rig = createCharacterRig({
            id: api.id,
            shirtHex: pal.shirt,
            pantsHex: '#1f2937',
            hairHex: pal.hair,
            skinHex: '#e9bda0',
            accentHex: pal.accent,
            scale: 0.94,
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

    // Load optimized stone cabin GLB via GLTFLoader + MeshoptDecoder
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    const startCabinLoad = () => {
      if (disposed) return;
      loader.load(
        CABIN_URL,
        (gltf) => {
          if (disposed) {
            disposeObjectTree(gltf.scene);
            return;
          }
          const root = gltf.scene;
          root.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            if (!isSoftwareGl) {
              mesh.castShadow = true;
              mesh.receiveShadow = true;
            }
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            mats.forEach((m) => {
              const std = m as THREE.MeshStandardMaterial;
              if (!std) return;
              if (std.transparent && std.opacity < 0.92) {
                std.depthWrite = false;
              }
            });
          });

          root.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxHoriz = Math.max(size.x, size.z, 1);
          // Real-world spacious scale (35m wide ≈ ~3.8m+ ceilings per floor inside!)
          const targetSpan = 35;
          const scale = targetSpan / maxHoriz;
          root.scale.setScalar(scale);
          root.position.set(
            CABIN_POS.x - center.x * scale,
            -box.min.y * scale,
            CABIN_POS.z - center.z * scale
          );
          root.updateMatrixWorld(true);

          cabinRoot = root;
          cabinGroup.add(root);
          seatCabinOnTerrain();
          bakeCabinCollision(root);
          setCabinProgress(100);
          setCabinReady(true);
        },
        (event) => {
          if (disposed) return;
          setCabinLoadedMb(Math.round((event.loaded / (1024 * 1024)) * 10) / 10);
          if (event.total > 0) {
            setCabinProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
          }
        },
        (err) => {
          if (disposed) return;
          console.error('Erro ao carregar cabana 3D:', err);
          const detail = err instanceof Error ? err.message : '';
          setLoadError(
            detail
              ? `Não foi possível carregar a cabana 3D (${detail}).`
              : 'Não foi possível carregar o modelo da cabana 3D.'
          );
        }
      );
    };

    if (MeshoptDecoder.ready) {
      MeshoptDecoder.ready.then(startCabinLoad).catch(startCabinLoad);
    } else {
      startCabinLoad();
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

    // Lightweight baked 2D collision + floor-height grid for solid walls & walkable floors
    interface CabinCollisionGrid {
      minX: number;
      minZ: number;
      cell: number;
      cols: number;
      rows: number;
      solid: Uint8Array;
      floorY: Float32Array;
    }
    let collisionGrid: CabinCollisionGrid | null = null;

    const bakeCabinCollision = (root: THREE.Object3D) => {
      root.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(root);
      const pad = 1.4;
      const cell = 0.28;
      const minX = bounds.min.x - pad;
      const maxX = bounds.max.x + pad;
      const minZ = bounds.min.z - pad;
      const maxZ = bounds.max.z + pad;
      const cols = Math.max(1, Math.ceil((maxX - minX) / cell));
      const rows = Math.max(1, Math.ceil((maxZ - minZ) / cell));
      const solid = new Uint8Array(cols * rows);
      const floorY = new Float32Array(cols * rows);

      const markSolid = (wx: number, wz: number) => {
        const ix = Math.floor((wx - minX) / cell);
        const iz = Math.floor((wz - minZ) / cell);
        if (ix >= 0 && ix < cols && iz >= 0 && iz < rows) {
          solid[iz * cols + ix] = 1;
        }
      };

      // Slice above the ~1.3m raised porch/interior floor at waist, chest & head height
      const sliceHeights = [2.15, 2.75, 3.35];
      const vA = new THREE.Vector3();
      const vB = new THREE.Vector3();
      const vC = new THREE.Vector3();
      const e1 = new THREE.Vector3();
      const e2 = new THREE.Vector3();
      const normal = new THREE.Vector3();
      const hitPts: Array<[number, number]> = [];

      const intersectEdgeAtY = (p: THREE.Vector3, q: THREE.Vector3, yPlane: number) => {
        const dy = q.y - p.y;
        const dP = p.y - yPlane;
        const dQ = q.y - yPlane;
        if ((dP < 0 && dQ < 0) || (dP > 0 && dQ > 0)) return;
        if (Math.abs(dy) < 1e-6) return;
        const t = (yPlane - p.y) / dy;
        if (t >= 0 && t <= 1) {
          hitPts.push([p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t]);
        }
      };

      const rasterizeSegment = (x0: number, z0: number, x1: number, z1: number) => {
        const dist = Math.hypot(x1 - x0, z1 - z0);
        const steps = Math.max(1, Math.ceil(dist / (cell * 0.45)));
        for (let s = 0; s <= steps; s += 1) {
          const t = s / steps;
          markSolid(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
        }
      };

      const pointInTriXZ = (
        px: number,
        pz: number,
        ax: number,
        az: number,
        bx: number,
        bz: number,
        cx: number,
        cz: number
      ) => {
        const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
        const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz);
        const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az);
        const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
        const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
        return !(hasNeg && hasPos);
      };

      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const posAttr = mesh.geometry.getAttribute('position');
        if (!posAttr) return;
        const matRaw = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const matStd = matRaw as THREE.MeshStandardMaterial | undefined;
        const matName = matStd?.name || '';
        // Treat translucent glass/patio doors as pass-through openings so the cabin stays enterable
        const isGlassOrDoorOpening = Boolean(
          matStd &&
            (matStd.transparent ||
              matStd.opacity < 0.88 ||
              /glass|resin|translucent|vitre|window/i.test(matName))
        );
        const idxAttr = mesh.geometry.getIndex();
        const wm = mesh.matrixWorld;
        const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);

        for (let t = 0; t < triCount; t += 1) {
          const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
          const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

          vA.fromBufferAttribute(posAttr, i0).applyMatrix4(wm);
          vB.fromBufferAttribute(posAttr, i1).applyMatrix4(wm);
          vC.fromBufferAttribute(posAttr, i2).applyMatrix4(wm);

          const minY = Math.min(vA.y, vB.y, vC.y);
          const maxY = Math.max(vA.y, vB.y, vC.y);
          if (maxY < 0.02 || minY > 3.6) continue;

          e1.subVectors(vB, vA);
          e2.subVectors(vC, vA);
          normal.crossVectors(e1, e2);
          const len = normal.length();
          if (len < 1e-6) continue;
          const absNy = Math.abs(normal.y) / len;

          // Horizontal walkable floor/porch/step surface (scaled cabin timber floor sits at ~1.33m)
          if (absNy >= 0.7 && maxY <= 1.75) {
            const avgY = (vA.y + vB.y + vC.y) / 3;
            if (avgY >= 0.02 && avgY <= 1.65) {
              const tMinX = Math.max(0, Math.floor((Math.min(vA.x, vB.x, vC.x) - minX) / cell));
              const tMaxX = Math.min(cols - 1, Math.floor((Math.max(vA.x, vB.x, vC.x) - minX) / cell));
              const tMinZ = Math.max(0, Math.floor((Math.min(vA.z, vB.z, vC.z) - minZ) / cell));
              const tMaxZ = Math.min(rows - 1, Math.floor((Math.max(vA.z, vB.z, vC.z) - minZ) / cell));
              if ((tMaxX - tMinX + 1) * (tMaxZ - tMinZ + 1) <= 12000) {
                for (let iz = tMinZ; iz <= tMaxZ; iz += 1) {
                  const cz = minZ + (iz + 0.5) * cell;
                  for (let ix = tMinX; ix <= tMaxX; ix += 1) {
                    const cx = minX + (ix + 0.5) * cell;
                    if (pointInTriXZ(cx, cz, vA.x, vA.z, vB.x, vB.z, vC.x, vC.z)) {
                      const gi = iz * cols + ix;
                      if (avgY > floorY[gi]) floorY[gi] = avgY;
                    }
                  }
                }
              }
            }
          }

          // Vertical/angled solid wall & obstacle slices above porch deck height
          if (!isGlassOrDoorOpening && absNy < 0.65 && maxY >= 2.0 && minY <= 3.5) {
            for (const sy of sliceHeights) {
              if (minY > sy || maxY < sy) continue;
              hitPts.length = 0;
              intersectEdgeAtY(vA, vB, sy);
              intersectEdgeAtY(vB, vC, sy);
              intersectEdgeAtY(vC, vA, sy);
              if (hitPts.length >= 2) {
                rasterizeSegment(hitPts[0][0], hitPts[0][1], hitPts[1][0], hitPts[1][1]);
              }
            }
          }
        }
      });

      collisionGrid = { minX, minZ, cell, cols, rows, solid, floorY };
    };

    const sampleFloorY = (x: number, z: number): number => {
      if (!collisionGrid) return 0;
      const { minX, minZ, cell, cols, rows, floorY } = collisionGrid;
      const ix = Math.floor((x - minX) / cell);
      const iz = Math.floor((z - minZ) / cell);
      if (ix < 0 || ix >= cols || iz < 0 || iz >= rows) return 0;
      return floorY[iz * cols + ix] || 0;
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

    const isPositionBlocked = (x: number, z: number, currentFootY: number): boolean => {
      if (Math.abs(x) > FP_BOUNDS || Math.abs(z) > FP_BOUNDS) return true;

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

      // Baked cabin wall & step-height grid
      if (collisionGrid) {
        const { minX, minZ, cell, cols, rows, solid, floorY } = collisionGrid;
        // Sample center + 8 points around human body radius
        for (let i = 0; i < 9; i += 1) {
          const sx = i === 0 ? x : x + Math.cos(((i - 1) * Math.PI) / 4) * FP_PLAYER_RADIUS;
          const sz = i === 0 ? z : z + Math.sin(((i - 1) * Math.PI) / 4) * FP_PLAYER_RADIUS;
          const ix = Math.floor((sx - minX) / cell);
          const iz = Math.floor((sz - minZ) / cell);
          if (ix < 0 || ix >= cols || iz < 0 || iz >= rows) continue;
          const gi = iz * cols + ix;
          if (solid[gi] === 1) return true;
          if (i === 0 && floorY[gi] - currentFootY > FP_MAX_STEP_UP) return true;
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
      const dx = CABIN_POS.x - fpState.posX;
      const dz = CABIN_POS.z - fpState.posZ;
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

    // Advance agent movement smoothly
    const advanceAgent = (
      agent: PersistedAgent3D,
      now: number,
      allowWalk: boolean,
      forcedSpot: Waypoint3D | null
    ): { moving: boolean; speedFactor: number } => {
      if (forcedSpot) {
        const dx = forcedSpot.x - agent.x;
        const dz = forcedSpot.z - agent.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.25) {
          const step = Math.min(dist, 0.085);
          agent.x += (dx / dist) * step;
          agent.z += (dz / dist) * step;
          agent.targetYaw = Math.atan2(dx, dz);
          agent.yaw = lerpAngle(agent.yaw, agent.targetYaw, 0.14);
          agent.walkPhase = (agent.walkPhase + 0.085) % 1;
          return { moving: true, speedFactor: 1 };
        }
        if (forcedSpot.faceX !== undefined && forcedSpot.faceZ !== undefined) {
          agent.targetYaw = Math.atan2(forcedSpot.faceX - agent.x, forcedSpot.faceZ - agent.z);
          agent.yaw = lerpAngle(agent.yaw, agent.targetYaw, 0.12);
        }
        return { moving: false, speedFactor: 0 };
      }

      if (!allowWalk) {
        return { moving: false, speedFactor: 0 };
      }

      if (agent.phase === 'waiting') {
        if (now >= agent.waitUntilMs) {
          let nextIdx = Math.floor(Math.random() * SCENE_WAYPOINTS.length);
          if (nextIdx === agent.wpIndex) {
            nextIdx = (nextIdx + 1) % SCENE_WAYPOINTS.length;
          }
          const wp = SCENE_WAYPOINTS[nextIdx];
          const dist = Math.hypot(wp.x - agent.x, wp.z - agent.z);
          agent.startX = agent.x;
          agent.startZ = agent.z;
          agent.targetX = wp.x;
          agent.targetZ = wp.z;
          agent.walkStartMs = now;
          agent.walkDurationMs = Math.min(6200, Math.max(2400, dist * 380));
          agent.targetYaw = Math.atan2(wp.x - agent.x, wp.z - agent.z);
          agent.phase = 'walking';
          agent.wpIndex = nextIdx;
        }
        return { moving: false, speedFactor: 0 };
      }

      const rawT = Math.min(1, (now - agent.walkStartMs) / agent.walkDurationMs);
      const eased = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
      agent.x = agent.startX + (agent.targetX - agent.startX) * eased;
      agent.z = agent.startZ + (agent.targetZ - agent.startZ) * eased;
      agent.yaw = lerpAngle(agent.yaw, agent.targetYaw, 0.12);
      agent.walkPhase = ((now - agent.walkStartMs) / 620) % 1;

      if (rawT >= 1) {
        const wp = SCENE_WAYPOINTS[agent.wpIndex] || SCENE_WAYPOINTS[0];
        agent.phase = 'waiting';
        agent.waitUntilMs = now + wp.waitMs;
        if (wp.faceX !== undefined && wp.faceZ !== undefined) {
          agent.targetYaw = Math.atan2(wp.faceX - agent.x, wp.faceZ - agent.z);
        }
      }
      return { moving: true, speedFactor: 1 };
    };

    const poseCharacter = (
      rig: CharacterRig,
      agent: PersistedAgent3D,
      moving: boolean,
      now: number,
      isWorking = false
    ) => {
      const y = groundHeightAt(agent.x, agent.z);
      rig.group.position.set(agent.x, y, agent.z);
      rig.group.rotation.y = agent.yaw;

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
        const { moving } = advanceAgent(
          persistedPrimaryAgent,
          now,
          s.routineEnabled,
          forced
        );
        poseCharacter(
          mainRig,
          persistedPrimaryAgent,
          moving,
          now,
          !moving && s.sophiaMode === 'working'
        );
      }

      // Secondary API characters movement
      secondaryRigs.forEach((rig, id) => {
        const agent = persisted3dAgents.get(id);
        if (!agent) return;
        const { moving } = advanceAgent(agent, now, s.routineEnabled, null);
        poseCharacter(rig, agent, moving, now, false);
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
      disposeObjectTree(scene);
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [reloadNonce]);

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

        {/* Stream progress indicator while optimized 16.4 MB cabin loads */}
        {!webglError && !cabinReady && !loadError && (
          <div className="pointer-events-none absolute right-3 top-3 w-56 rounded-lg border border-slate-700/80 bg-[#0d131e]/92 px-3 py-2 text-[11px] text-slate-100 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">Carregando cabana 3D…</span>
              <span className="tabular-nums font-semibold text-sky-300">
                {cabinProgress > 0 ? `${cabinProgress}%` : `${cabinLoadedMb} MB`}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-150"
                style={{ width: `${Math.max(8, cabinProgress)}%` }}
              />
            </div>
          </div>
        )}

        {/* Load error banner with retry */}
        {loadError && (
          <div className="absolute right-3 top-3 flex items-center gap-2 rounded-lg border border-red-500/50 bg-[#1f1215]/95 px-3 py-2 text-[11px] text-red-200 shadow-lg">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="rounded border border-red-400/40 bg-red-500/20 px-2 py-0.5 font-medium text-red-100 hover:bg-red-500/30"
            >
              Tentar
            </button>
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

        {/* Quiet attribution credit for downloaded CC-BY Sketchfab cabin model */}
        {!compact && (
          <div className="pointer-events-none absolute bottom-2 right-3 text-[10px] text-slate-900/75 font-medium">
            Cabana 3D: MarMel-Bali (CC BY)
          </div>
        )}
      </div>
    </div>
  );
}
