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
  Monitor,
  ListChecks,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type {
  AgentActivityEntry,
  AgentMediaItem,
  ApiHealthResult,
  CharacterEmotion,
  SophiaMode,
  SystemStatus,
} from '../types';
import {
  createProceduralHouse,
  createProceduralTree,
  drawStudioStandbyCanvas,
  type HouseLayoutData,
  type StudioPanelSlot,
} from './proceduralHouse';
import {
  instantiateGlbCharacter,
  loadCharacterGltf,
  pickCharacterModelUrl,
  poseGlbCharacter,
  type GlbCharacterInstance,
} from './characterGlb';

const ROUTINE_KEY = 'sophia_routine_enabled_v1';

type CameraPresetId = 'overview' | 'cabin' | 'studio' | 'cemetery' | 'top';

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
  studio: {
    id: 'studio',
    label: 'Studio',
    pos: [HOUSE_POS.x - 5.82, 2.63, HOUSE_POS.z - 1.0],
    target: [HOUSE_POS.x - 12.65, 2.6, HOUSE_POS.z - 1.0],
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

function isSafeImageSrc(src: string): boolean {
  const clean = (src || '').trim();
  if (!clean) return false;
  if (clean.startsWith('/api/agent/media?')) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(clean)) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function setStudioLedState(slot: StudioPanelSlot, active: boolean): void {
  const mat = slot.accentLedMesh.material as THREE.MeshStandardMaterial | undefined;
  if (!mat) return;
  if (active) {
    mat.color.set('#7dd3fc');
    mat.emissive.set('#38bdf8');
    mat.emissiveIntensity = 1.0;
  } else {
    mat.color.set('#475569');
    mat.emissive.set('#1e293b');
    mat.emissiveIntensity = 0.45;
  }
}

function drawStudioLoadingCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panelNumber: number,
  title: string
): void {
  ctx.fillStyle = '#0a0f18';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '700 22px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(`PAINEL ${String(panelNumber).padStart(2, '0')}`, w / 2, h / 2 - 22);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 18px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(truncateLabel(title || 'Carregando imagem…', 38), w / 2, h / 2 + 16);
}

function drawStudioImageCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  img: HTMLImageElement,
  panelNumber: number,
  title: string
): void {
  ctx.fillStyle = '#090d14';
  ctx.fillRect(0, 0, w, h);

  const captionH = 44;
  const availH = h - captionH;
  const imgW = img.naturalWidth || w;
  const imgH = img.naturalHeight || availH;
  const scale = Math.min(w / imgW, availH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const drawX = (w - drawW) / 2;
  const drawY = (availH - drawH) / 2;

  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  // Subtle dark footer caption bar + panel index badge
  ctx.fillStyle = 'rgba(8, 12, 20, 0.92)';
  ctx.fillRect(0, h - captionH, w, captionH);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.fillRect(0, h - captionH, w, 2);

  ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.beginPath();
  ctx.roundRect(14, h - captionH + 9, 44, 26, 5);
  ctx.fill();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '700 15px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(String(panelNumber).padStart(2, '0'), 36, h - captionH / 2 + 1);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 18px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(truncateLabel(title || 'Visualização', 46), 72, h - captionH / 2 + 1);
}

function drawStudioFallbackCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panelNumber: number,
  item: AgentMediaItem
): void {
  ctx.fillStyle = '#0b1019';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  let hostLabel = 'Imagem indisponível';
  try {
    if (/^https?:\/\//i.test(item.src)) {
      hostLabel = `Bloqueada por CORS · ${new URL(item.src).hostname}`;
    }
  } catch {
    hostLabel = 'Falha ao carregar imagem';
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 20px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(`PAINEL ${String(panelNumber).padStart(2, '0')}`, w / 2, h / 2 - 42);

  ctx.fillStyle = '#f1f5f9';
  ctx.font = '600 22px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(truncateLabel(item.title || 'Visualização', 34), w / 2, h / 2 + 2);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 16px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(hostLabel, w / 2, h / 2 + 40);
}

function normalizeMatchText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_.\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface AgentEmotionCommand {
  apiId?: string | null;
  emotion: CharacterEmotion;
  durationMs?: number;
  token: number;
}

export interface CalledAgentCommand {
  query: string;
  token: number;
}

interface InteractiveHouse3DProps {
  onOpenChat: () => void;
  sophiaMode?: SophiaMode;
  sophiaStatusText?: string;
  compact?: boolean;
  onExpand?: () => void;
  topBarLeft?: ReactNode;
  apiHealthResults?: ApiHealthResult[];
  apiHealthTesting?: boolean;
  onRetestApis?: () => void;
  primaryKey?: SystemStatus['primaryKey'];
  visualMode?: boolean;
  agentEmotion?: AgentEmotionCommand | null;
  calledAgent?: CalledAgentCommand | null;
  agentMedia?: AgentMediaItem[];
  onClearMedia?: () => void;
  activityLog?: AgentActivityEntry[];
  onClearActivityLog?: () => void;
  onCallAgent?: (name: string) => void;
}

interface CharacterRig {
  group: THREE.Group;
  glbInstance: GlbCharacterInstance | null;
  modelUrl: string;
  seed: number;
  shouldShow: boolean;
  disposed: boolean;
  ring: THREE.Mesh;
  badgeSprite: THREE.Sprite;
  badgeCanvas: HTMLCanvasElement;
  badgeTexture: THREE.CanvasTexture;
  lastBadgeText: string;
  hitbox: THREE.Mesh;
  accentHex: string;
}

const API_ACCENT_COLORS = [
  '#34d399',
  '#a78bfa',
  '#fbbf24',
  '#fb7185',
  '#22d3ee',
  '#fb923c',
  '#818cf8',
  '#2dd4bf',
] as const;

function getApiAccent(id: string, fallbackIndex: number): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return API_ACCENT_COLORS[(Math.abs(h) + fallbackIndex) % API_ACCENT_COLORS.length];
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
  accentHex: string;
  scale: number;
  title: string;
  subtitle: string;
  castShadow: boolean;
}): CharacterRig {
  const group = new THREE.Group();
  // Stay hidden until the realistic GLB model is mounted (no polygonal flash or floating badge)
  group.visible = false;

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

  // Floating nameplate badge
  const { sprite: badgeSprite, canvas: badgeCanvas, texture: badgeTexture } = createTextSprite(
    opts.title,
    opts.subtitle,
    opts.accentHex,
    false,
    2.9,
    0.72
  );
  badgeSprite.position.y = 2.58;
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
    glbInstance: null,
    modelUrl: opts.modelUrl,
    seed: opts.seed,
    shouldShow: true,
    disposed: false,
    ring,
    badgeSprite,
    badgeCanvas,
    badgeTexture,
    lastBadgeText: `${opts.title}|${opts.subtitle}`,
    hitbox,
    accentHex: opts.accentHex,
  };

  // Load realistic Ready Player Me GLB model (persistent Cache API + memory cache)
  loadCharacterGltf(opts.modelUrl)
    .then((gltf) => {
      if (rig.disposed) return;
      const inst = instantiateGlbCharacter(gltf, 2.02, opts.castShadow);
      inst.wrapper.userData.isCachedGlb = true;
      poseGlbCharacter(inst, false, 0, performance.now(), false, opts.seed);
      rig.glbInstance = inst;
      rig.group.add(inst.wrapper);
      rig.badgeSprite.position.y = inst.topY + 0.56;
      rig.group.visible = rig.shouldShow;
    })
    .catch((err) => {
      console.warn('Falha ao carregar personagem GLB:', opts.modelUrl, err);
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
  visualMode = false,
  agentEmotion = null,
  calledAgent = null,
  agentMedia = [],
  activityLog = [],
  onClearActivityLog,
  onCallAgent,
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
  const [lightboxItem, setLightboxItem] = useState<AgentMediaItem | null>(null);
  const [logPanelOpen, setLogPanelOpen] = useState<boolean>(false);
  const [summonToast, setSummonToast] = useState<string | null>(null);
  const lastMediaCountRef = useRef<number>(agentMedia.length);

  const safeMedia = useMemo(
    () => agentMedia.filter((m) => isSafeImageSrc(m.src)),
    [agentMedia]
  );
  const safeMediaRef = useRef<AgentMediaItem[]>(safeMedia);
  safeMediaRef.current = safeMedia;
  const syncStudioPanelsRef = useRef<((items: AgentMediaItem[]) => void) | null>(null);
  const studioPanelMediaRef = useRef<Array<AgentMediaItem | null>>([
    null,
    null,
    null,
    null,
    null,
    null,
  ]);

  // Project prints/images onto the 6 in-game Studio wall panels & notify subtly
  useEffect(() => {
    syncStudioPanelsRef.current?.(safeMedia);
    if (visualMode && safeMedia.length > lastMediaCountRef.current) {
      const added = safeMedia.length - lastMediaCountRef.current;
      setSummonToast(
        added > 1
          ? `${added} imagens exibidas nos painéis do Studio`
          : 'Imagem exibida no Painel 01 do Studio'
      );
    }
    lastMediaCountRef.current = safeMedia.length;
  }, [visualMode, safeMedia]);

  useEffect(() => {
    if (!summonToast) return;
    const t = setTimeout(() => setSummonToast(null), 3200);
    return () => clearTimeout(t);
  }, [summonToast]);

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

  const primaryKeyName = primaryKey?.keyName?.trim() || '';

  // Refs synced cleanly into the WebGL animation loop without recreating the renderer
  const stateRef = useRef({
    sophiaMode,
    routineEnabled,
    primaryDisplayName,
    primaryKeyName,
    primaryDisplayLabel,
    primaryIsOffline,
    primaryHealth,
    secondaryOnlineApis,
    failedApis,
    apiHealthTesting,
    selectedApiId: selectedApi?.id || null,
    compact,
    firstPerson,
    visualMode,
    activePreset,
  });
  stateRef.current = {
    sophiaMode,
    routineEnabled,
    primaryDisplayName,
    primaryKeyName,
    primaryDisplayLabel,
    primaryIsOffline,
    primaryHealth,
    secondaryOnlineApis,
    failedApis,
    apiHealthTesting,
    selectedApiId: selectedApi?.id || null,
    compact,
    firstPerson,
    visualMode,
    activePreset,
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
  const summonAgentRef = useRef<((query: string) => string | null) | null>(null);
  const emotionOverrideRef = useRef<{
    targetId: string; // '__primary__' or apiId or '*'
    emotion: CharacterEmotion;
    untilMs: number;
  } | null>(null);
  const lastEmotionTokenRef = useRef<number>(0);
  const lastCalledTokenRef = useRef<number>(0);
  const fpControlRef = useRef<{
    enter: () => void;
    exit: (presetId?: CameraPresetId) => void;
  } | null>(null);

  useEffect(() => {
    if (!agentEmotion || agentEmotion.token === lastEmotionTokenRef.current) return;
    lastEmotionTokenRef.current = agentEmotion.token;
    const duration = agentEmotion.durationMs ?? 5200;
    emotionOverrideRef.current = {
      targetId: agentEmotion.apiId || '__primary__',
      emotion: agentEmotion.emotion,
      untilMs: performance.now() + duration,
    };
  }, [agentEmotion]);

  useEffect(() => {
    if (!calledAgent || calledAgent.token === lastCalledTokenRef.current) return;
    lastCalledTokenRef.current = calledAgent.token;
    const matched = summonAgentRef.current?.(calledAgent.query);
    if (matched) {
      setSummonToast(`${matched} está vindo até você`);
    }
  }, [calledAgent]);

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
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.minDistance = 2.0;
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

    // Sync the 6 wall-mounted Studio display panels with agent prints/images
    const updateStudioPanels = (items: AgentMediaItem[]) => {
      const slots = houseLayout.studioPanels;
      const mapped: Array<AgentMediaItem | null> = [null, null, null, null, null, null];

      slots.forEach((slot, idx) => {
        const item = items[idx] || null;
        mapped[idx] = item;

        if (!item) {
          if (slot.lastRenderedSrc !== '') {
            slot.loadToken += 1;
            slot.lastRenderedSrc = '';
            if (slot.ctx) {
              drawStudioStandbyCanvas(slot.ctx, slot.canvas.width, slot.canvas.height, idx + 1);
            }
            slot.texture.needsUpdate = true;
            setStudioLedState(slot, false);
          }
          return;
        }

        if (item.src === slot.lastRenderedSrc) return;
        slot.loadToken += 1;
        const myToken = slot.loadToken;
        slot.lastRenderedSrc = item.src;
        setStudioLedState(slot, true);

        if (slot.ctx) {
          drawStudioLoadingCanvas(
            slot.ctx,
            slot.canvas.width,
            slot.canvas.height,
            idx + 1,
            item.title
          );
          slot.texture.needsUpdate = true;
        }

        const img = new Image();
        if (/^https?:\/\//i.test(item.src)) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = () => {
          if (disposed || slot.loadToken !== myToken || !slot.ctx) return;
          drawStudioImageCanvas(
            slot.ctx,
            slot.canvas.width,
            slot.canvas.height,
            img,
            idx + 1,
            item.title
          );
          slot.texture.needsUpdate = true;
        };
        img.onerror = () => {
          if (disposed || slot.loadToken !== myToken || !slot.ctx) return;
          drawStudioFallbackCanvas(
            slot.ctx,
            slot.canvas.width,
            slot.canvas.height,
            idx + 1,
            item
          );
          slot.texture.needsUpdate = true;
        };
        img.src = item.src;
      });

      studioPanelMediaRef.current = mapped;
    };

    syncStudioPanelsRef.current = updateStudioPanels;
    updateStudioPanels(safeMediaRef.current);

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
      mainRig.shouldShow = !s.primaryIsOffline;
      mainRig.group.visible = mainRig.shouldShow && Boolean(mainRig.glbInstance);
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
          rig = createCharacterRig({
            id: api.id,
            modelUrl: pickCharacterModelUrl(api.id, idx, false),
            seed: (idx + 1) * 1.37,
            accentHex: getApiAccent(api.id, idx),
            scale: 0.96,
            title: api.keyName,
            subtitle: 'online',
            castShadow: !isSoftwareGl,
          });
          secondaryRigs.set(api.id, rig);
          charactersGroup.add(rig.group);
        }
        rig.shouldShow = true;
        rig.group.visible = Boolean(rig.glbInstance);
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

    const studioPanelMeshes = houseLayout.studioPanels.map((p) => p.screenMesh);
    const pickStudioPanel = (clientX: number, clientY: number): number | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(studioPanelMeshes, false);
      if (hits.length === 0) return null;
      const idx = hits[0].object.userData?.panelIndex;
      if (typeof idx !== 'number') return null;
      return studioPanelMediaRef.current[idx] ? idx : null;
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
      const panelIdx = api ? null : pickStudioPanel(e.clientX, e.clientY);
      renderer.domElement.style.cursor = api || panelIdx !== null ? 'pointer' : 'grab';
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
        return;
      }
      const panelIdx = pickStudioPanel(e.clientX, e.clientY);
      if (panelIdx !== null) {
        const mediaItem = studioPanelMediaRef.current[panelIdx];
        if (mediaItem) {
          setSelectedApi(null);
          setLightboxItem(mediaItem);
          return;
        }
      }
      setSelectedApi(null);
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

    // Analytical indoor/outdoor nav grid + A* pathfinder (navigates walls, doors, stairs, fences & trees)
    const houseSafeBox = {
      minX: houseLayout.footprint.minX - 0.6,
      maxX: houseLayout.footprint.maxX + 0.6,
      minZ: houseLayout.footprint.minZ - 0.6,
      maxZ: houseLayout.footprint.maxZ + 0.6,
    };

    const isAgentInsideHouseZone = (x: number, z: number) =>
      x > houseSafeBox.minX &&
      x < houseSafeBox.maxX &&
      z > houseSafeBox.minZ &&
      z < houseSafeBox.maxZ;

    // Guard raised porch & terrace side edges so pathfinding ALWAYS climbs up/down the stairs
    const isOffDeckDropEdge = (wx: number, wz: number): boolean => {
      const lx = wx - HOUSE_POS.x;
      const lz = wz - HOUSE_POS.z;
      // Front porch side edges (X = ±13.0, Z in [7.0, 11.45])
      if (lz >= 6.8 && lz <= 11.65) {
        if (Math.abs(lx - -13.0) < 0.45 || Math.abs(lx - 13.0) < 0.45) return true;
      }
      // Front porch south edge outside stairs (lx outside [-3.0, +3.0])
      if (Math.abs(lz - 11.45) < 0.45 && lx >= -13.3 && lx <= 13.3 && (lx < -2.95 || lx > 2.95)) {
        return true;
      }
      // Rear terrace side edges (X = ±6.5, Z in [-12.4, -9.0])
      if (lz >= -12.6 && lz <= -8.8) {
        if (Math.abs(lx - -6.5) < 0.45 || Math.abs(lx - 6.5) < 0.45) return true;
      }
      // Rear terrace north edge outside stairs (lx outside [-2.6, +2.6])
      if (Math.abs(lz - -12.4) < 0.45 && lx >= -6.8 && lx <= 6.8 && (lx < -2.55 || lx > 2.55)) {
        return true;
      }
      return false;
    };

    const isNavWalkable = (wx: number, wz: number): boolean => {
      if (Math.abs(wx) > 28 || Math.abs(wz) > 22) return false;
      if (isOffDeckDropEdge(wx, wz)) return false;
      if (isPositionBlocked(wx, wz, 0)) return false;
      const pad = 0.12;
      if (
        isPositionBlocked(wx + pad, wz, 0) ||
        isPositionBlocked(wx - pad, wz, 0) ||
        isPositionBlocked(wx, wz + pad, 0) ||
        isPositionBlocked(wx, wz - pad, 0)
      ) {
        return false;
      }
      return true;
    };

    const NAV_MIN_X = -28;
    const NAV_MAX_X = 28;
    const NAV_MIN_Z = -22;
    const NAV_MAX_Z = 22;
    const NAV_CELL = 0.65;
    const NAV_COLS = Math.ceil((NAV_MAX_X - NAV_MIN_X) / NAV_CELL) + 1;
    const NAV_ROWS = Math.ceil((NAV_MAX_Z - NAV_MIN_Z) / NAV_CELL) + 1;
    const navGrid = new Uint8Array(NAV_COLS * NAV_ROWS);

    for (let r = 0; r < NAV_ROWS; r += 1) {
      const wz = NAV_MIN_Z + r * NAV_CELL;
      for (let c = 0; c < NAV_COLS; c += 1) {
        const wx = NAV_MIN_X + c * NAV_CELL;
        navGrid[r * NAV_COLS + c] = isNavWalkable(wx, wz) ? 1 : 0;
      }
    }

    const worldToNav = (wx: number, wz: number): [number, number] => [
      THREE.MathUtils.clamp(Math.round((wx - NAV_MIN_X) / NAV_CELL), 0, NAV_COLS - 1),
      THREE.MathUtils.clamp(Math.round((wz - NAV_MIN_Z) / NAV_CELL), 0, NAV_ROWS - 1),
    ];

    const navToWorld = (c: number, r: number): { x: number; z: number } => ({
      x: NAV_MIN_X + c * NAV_CELL,
      z: NAV_MIN_Z + r * NAV_CELL,
    });

    const findNearestWalkableCell = (c0: number, r0: number): [number, number] | null => {
      if (navGrid[r0 * NAV_COLS + c0] === 1) return [c0, r0];
      for (let rad = 1; rad <= 10; rad += 1) {
        let best: [number, number] | null = null;
        let bestDist = Infinity;
        for (let dr = -rad; dr <= rad; dr += 1) {
          for (let dc = -rad; dc <= rad; dc += 1) {
            if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
            const c = c0 + dc;
            const r = r0 + dr;
            if (c < 0 || c >= NAV_COLS || r < 0 || r >= NAV_ROWS) continue;
            if (navGrid[r * NAV_COLS + c] !== 1) continue;
            const d = dc * dc + dr * dr;
            if (d < bestDist) {
              bestDist = d;
              best = [c, r];
            }
          }
        }
        if (best) return best;
      }
      return null;
    };

    const hasNavLineOfSight = (ax: number, az: number, bx: number, bz: number): boolean => {
      const dist = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(dist / 0.25));
      for (let i = 1; i < steps; i += 1) {
        const t = i / steps;
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        if (isOffDeckDropEdge(px, pz) || isPositionBlocked(px, pz, 0)) return false;
      }
      return true;
    };

    const findNavPath = (
      startX: number,
      startZ: number,
      goalX: number,
      goalZ: number
    ): Array<{ x: number; z: number }> => {
      if (hasNavLineOfSight(startX, startZ, goalX, goalZ)) {
        return [{ x: goalX, z: goalZ }];
      }

      const [scRaw, srRaw] = worldToNav(startX, startZ);
      const [gcRaw, grRaw] = worldToNav(goalX, goalZ);
      const startCell = findNearestWalkableCell(scRaw, srRaw);
      const goalCell = findNearestWalkableCell(gcRaw, grRaw);
      if (!startCell || !goalCell) return [{ x: goalX, z: goalZ }];

      const [sc, sr] = startCell;
      const [gc, gr] = goalCell;
      const total = NAV_COLS * NAV_ROWS;
      const gScore = new Float32Array(total);
      gScore.fill(Infinity);
      const fScore = new Float32Array(total);
      fScore.fill(Infinity);
      const cameFrom = new Int32Array(total);
      cameFrom.fill(-1);
      const closed = new Uint8Array(total);
      const inOpen = new Uint8Array(total);

      const startIdx = sr * NAV_COLS + sc;
      const goalIdx = gr * NAV_COLS + gc;
      const openList: number[] = [startIdx];
      inOpen[startIdx] = 1;
      gScore[startIdx] = 0;

      const heuristic = (c: number, r: number) => {
        const dx = Math.abs(gc - c);
        const dy = Math.abs(gr - r);
        return dx + dy + (1.4142135 - 2) * Math.min(dx, dy);
      };
      fScore[startIdx] = heuristic(sc, sr);

      const dirs: Array<[number, number, number]> = [
        [1, 0, 1],
        [-1, 0, 1],
        [0, 1, 1],
        [0, -1, 1],
        [1, 1, 1.4142135],
        [-1, 1, 1.4142135],
        [1, -1, 1.4142135],
        [-1, -1, 1.4142135],
      ];

      let found = false;
      let iter = 0;
      while (openList.length > 0 && iter < 4500) {
        iter += 1;
        let bestPos = 0;
        let current = openList[0];
        let bestF = fScore[current];
        for (let i = 1; i < openList.length; i += 1) {
          const cand = openList[i];
          if (fScore[cand] < bestF) {
            bestF = fScore[cand];
            current = cand;
            bestPos = i;
          }
        }
        if (current === goalIdx) {
          found = true;
          break;
        }
        openList[bestPos] = openList[openList.length - 1];
        openList.pop();
        inOpen[current] = 0;
        closed[current] = 1;

        const cc = current % NAV_COLS;
        const cr = (current - cc) / NAV_COLS;

        for (const [dc, dr, cost] of dirs) {
          const nc = cc + dc;
          const nr = cr + dr;
          if (nc < 0 || nc >= NAV_COLS || nr < 0 || nr >= NAV_ROWS) continue;
          const nIdx = nr * NAV_COLS + nc;
          if (closed[nIdx] || navGrid[nIdx] !== 1) continue;
          // Prevent diagonal corner cutting through wall edges
          if (dc !== 0 && dr !== 0) {
            if (navGrid[cr * NAV_COLS + nc] !== 1 || navGrid[nr * NAV_COLS + cc] !== 1) {
              continue;
            }
          }
          const tentativeG = gScore[current] + cost;
          if (tentativeG < gScore[nIdx]) {
            cameFrom[nIdx] = current;
            gScore[nIdx] = tentativeG;
            fScore[nIdx] = tentativeG + heuristic(nc, nr);
            if (!inOpen[nIdx]) {
              openList.push(nIdx);
              inOpen[nIdx] = 1;
            }
          }
        }
      }

      if (!found) return [{ x: goalX, z: goalZ }];

      const rawPath: Array<{ x: number; z: number }> = [];
      let cur = goalIdx;
      while (cur !== -1 && cur !== startIdx) {
        const c = cur % NAV_COLS;
        const r = (cur - c) / NAV_COLS;
        rawPath.push(navToWorld(c, r));
        cur = cameFrom[cur];
      }
      rawPath.reverse();
      if (rawPath.length > 0 && !isPositionBlocked(goalX, goalZ, 0) && !isOffDeckDropEdge(goalX, goalZ)) {
        rawPath[rawPath.length - 1] = { x: goalX, z: goalZ };
      }

      // Greedy line-of-sight string-pulling so agents take clean diagonal shortcuts through doorways
      const smoothed: Array<{ x: number; z: number }> = [];
      let anchorX = startX;
      let anchorZ = startZ;
      let idx = 0;
      while (idx < rawPath.length) {
        let furthest = idx;
        for (let j = rawPath.length - 1; j > idx; j -= 1) {
          if (hasNavLineOfSight(anchorX, anchorZ, rawPath[j].x, rawPath[j].z)) {
            furthest = j;
            break;
          }
        }
        smoothed.push(rawPath[furthest]);
        anchorX = rawPath[furthest].x;
        anchorZ = rawPath[furthest].z;
        idx = furthest + 1;
      }
      return smoothed;
    };

    const ensureAgentOnValidGround = (agent: PersistedAgent3D) => {
      if (isPositionBlocked(agent.x, agent.z, 0)) {
        const [c, r] = worldToNav(agent.x, agent.z);
        const nearest = findNearestWalkableCell(c, r);
        if (nearest) {
          const p = navToWorld(nearest[0], nearest[1]);
          agent.x = p.x;
          agent.z = p.z;
          return;
        }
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

    // Keep fresh loads clear of wall colliders
    ensureAgentOnValidGround(persistedPrimaryAgent);
    persisted3dAgents.forEach((a) => ensureAgentOnValidGround(a));

    const agentPaths = new Map<string, Array<{ x: number; z: number }>>();

    // Smooth steering helper that slides cleanly off walls/obstacles; allowIndoor lets summoned agents enter house & Studio
    const moveAgentToward = (
      agent: PersistedAgent3D,
      tx: number,
      tz: number,
      dt: number,
      selfId: string,
      maxSpeed: number,
      allowIndoor = false
    ): number => {
      const dx = tx - agent.x;
      const dz = tz - agent.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.04) {
        agent.speed = THREE.MathUtils.damp(agent.speed, 0, 8.0, dt);
        agent.turnRate = THREE.MathUtils.damp(agent.turnRate, 0, 6.0, dt);
        return dist;
      }

      // Gently slow down as the character arrives at the stop point
      const arriveFactor = Math.min(1, dist / 1.1);
      const targetSpeed = maxSpeed * Math.max(0.32, arriveFactor);
      agent.speed = THREE.MathUtils.damp(agent.speed, targetSpeed, 6.0, dt);

      // Desired direction + subtle soft avoidance from neighboring agents
      let dirX = dx / dist;
      let dirZ = dz / dist;

      const pushApart = (other: PersistedAgent3D, otherId: string) => {
        if (otherId === selfId) return;
        const ox = agent.x - other.x;
        const oz = agent.z - other.z;
        const od = Math.hypot(ox, oz);
        if (od > 0.01 && od < 1.15) {
          const strength = ((1.15 - od) / 1.15) * 0.45;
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
      agent.yaw = lerpAngle(agent.yaw, agent.targetYaw, 1 - Math.exp(-7.5 * dt));
      let dYaw = agent.yaw - prevYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      agent.turnRate = THREE.MathUtils.damp(agent.turnRate, dYaw / Math.max(0.008, dt), 6.5, dt);

      const moveStep = Math.min(dist, agent.speed * dt);
      const nx = agent.x + dirX * moveStep;
      const nz = agent.z + dirZ * moveStep;

      const blocked = (px: number, pz: number) =>
        (!allowIndoor && isAgentInsideHouseZone(px, pz)) ||
        isPositionBlocked(px, pz, 0) ||
        (allowIndoor && isOffDeckDropEdge(px, pz));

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
        // Gentle stall recovery: clear cached path so A* re-plans on the next frame
        agent.speed = 0;
        if (allowIndoor) {
          agentPaths.delete(selfId);
        } else {
          agent.wpIndex = findNearestWaypointIndex(agent.x, agent.z);
        }
      }

      agent.walkPhase = (agent.walkPhase + movedDist / AGENT_STRIDE_LEN) % 1;
      return dist;
    };

    const followNavPath = (
      agent: PersistedAgent3D,
      selfId: string,
      goalX: number,
      goalZ: number,
      dt: number,
      speed: number,
      arriveDist = 0.28
    ): { arrived: boolean; speedNorm: number } => {
      const distToGoal = Math.hypot(goalX - agent.x, goalZ - agent.z);
      if (distToGoal <= arriveDist) {
        agentPaths.delete(selfId);
        agent.speed = THREE.MathUtils.damp(agent.speed, 0, 9.0, dt);
        agent.turnRate = THREE.MathUtils.damp(agent.turnRate, 0, 7.0, dt);
        return { arrived: true, speedNorm: 0 };
      }

      let path = agentPaths.get(selfId);
      const lastPt = path && path.length > 0 ? path[path.length - 1] : null;
      if (!path || path.length === 0 || !lastPt || Math.hypot(lastPt.x - goalX, lastPt.z - goalZ) > 0.65) {
        path = findNavPath(agent.x, agent.z, goalX, goalZ);
        agentPaths.set(selfId, path);
      }

      while (path.length > 1 && Math.hypot(path[0].x - agent.x, path[0].z - agent.z) < 0.48) {
        path.shift();
      }

      const nextPt = path[0] || { x: goalX, z: goalZ };
      const d = moveAgentToward(agent, nextPt.x, nextPt.z, dt, selfId, speed, true);
      if (d < 0.32 && path.length > 1) {
        path.shift();
      }
      return {
        arrived: Math.hypot(goalX - agent.x, goalZ - agent.z) <= arriveDist,
        speedNorm: Math.min(1, agent.speed / AGENT_WALK_SPEED),
      };
    };

    // Advance agent movement (summoned/indoor uses A*; idle strolls around outdoor perimeter ring)
    const advanceAgent = (
      agent: PersistedAgent3D,
      selfId: string,
      now: number,
      dt: number,
      allowWalk: boolean,
      forcedSpot: Waypoint3D | null,
      isSummoned = false
    ): { moving: boolean; speedNorm: number } => {
      ensureAgentOnValidGround(agent);

      if (forcedSpot) {
        const res = followNavPath(
          agent,
          selfId,
          forcedSpot.x,
          forcedSpot.z,
          dt,
          isSummoned ? AGENT_WALK_SPEED * 1.48 : AGENT_WALK_SPEED * 1.15,
          isSummoned ? 0.26 : 0.35
        );
        if (!res.arrived) {
          return { moving: true, speedNorm: res.speedNorm };
        }

        if (forcedSpot.faceX !== undefined && forcedSpot.faceZ !== undefined) {
          agent.targetYaw = Math.atan2(forcedSpot.faceX - agent.x, forcedSpot.faceZ - agent.z);
          agent.yaw = lerpAngle(agent.yaw, agent.targetYaw, 1 - Math.exp(-8.5 * dt));
        }
        return { moving: false, speedNorm: 0 };
      }

      // If agent is currently inside the house after a summon ended, smoothly walk back out via A*
      if (isAgentInsideHouseZone(agent.x, agent.z)) {
        const exitIdx = findNearestWaypointIndex(agent.x, agent.z);
        const exitWp = SCENE_WAYPOINTS[exitIdx];
        const res = followNavPath(agent, selfId, exitWp.x, exitWp.z, dt, AGENT_WALK_SPEED * 1.1, 0.5);
        if (res.arrived) {
          agent.wpIndex = exitIdx;
          agent.goalWpIndex = exitIdx;
          agent.phase = 'waiting';
          agent.waitUntilMs = now + 2600;
        }
        return { moving: !res.arrived, speedNorm: res.speedNorm };
      }

      agentPaths.delete(selfId);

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

      // Walk step-by-step along adjacent perimeter nodes
      const targetIdx =
        agent.wpIndex === agent.goalWpIndex
          ? agent.goalWpIndex
          : nextRingStep(agent.wpIndex, agent.goalWpIndex);
      const wp = SCENE_WAYPOINTS[targetIdx] || SCENE_WAYPOINTS[0];
      const dist = moveAgentToward(agent, wp.x, wp.z, dt, selfId, AGENT_WALK_SPEED, false);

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

    // Active summon-to-user tracker & neighbor wave cooldowns
    const summonedTargetMap = new Map<
      string,
      { spot: Waypoint3D; untilMs: number; greeted: boolean; waveUntilMs: number }
    >();
    const socialWaveCooldown = new Map<string, number>();

    // Picks a walkable point close & directly in front of the user (works inside the Studio, rooms, and outdoors!)
    const computeSpotNearCamera = (): Waypoint3D => {
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      camDir.y = 0;
      if (camDir.lengthSq() < 0.001) camDir.set(0, 0, -1);
      camDir.normalize();

      const camRight = new THREE.Vector3(-camDir.z, 0, camDir.x);
      const isCloseView = fpState.active || camera.position.y < 5.2;

      const candidatePoints: Array<{ x: number; z: number }> = [];
      if (isCloseView) {
        // Stand close face-to-face ~2.0m in front of the user
        const dists = [2.05, 1.75, 2.5, 3.0];
        const offsets = [0, 0.75, -0.75, 1.35, -1.35];
        for (const d of dists) {
          for (const lat of offsets) {
            candidatePoints.push({
              x: camera.position.x + camDir.x * d + camRight.x * lat,
              z: camera.position.z + camDir.z * d + camRight.z * lat,
            });
          }
        }
      } else {
        // High orbit camera: stand near the viewer's focus point, shifted toward the camera
        const toCamX = camera.position.x - controls.target.x;
        const toCamZ = camera.position.z - controls.target.z;
        const toCamLen = Math.hypot(toCamX, toCamZ) || 1;
        const ux = toCamX / toCamLen;
        const uz = toCamZ / toCamLen;
        const sideX = -uz;
        const sideZ = ux;
        for (const pull of [1.8, 3.2, 0.6, 5.0]) {
          for (const lat of [0, 1.0, -1.0]) {
            candidatePoints.push({
              x: controls.target.x + ux * pull + sideX * lat,
              z: controls.target.z + uz * pull + sideZ * lat,
            });
          }
        }
      }

      for (const c of candidatePoints) {
        const clampedX = THREE.MathUtils.clamp(c.x, -26.5, 26.5);
        const clampedZ = THREE.MathUtils.clamp(c.z, -20.5, 20.5);
        if (isNavWalkable(clampedX, clampedZ)) {
          return {
            x: clampedX,
            z: clampedZ,
            waitMs: 12000,
            faceX: camera.position.x,
            faceZ: camera.position.z,
          };
        }
      }

      // Snap directly to nearest walkable cell to camera/target
      const anchor = isCloseView ? camera.position : controls.target;
      const [c0, r0] = worldToNav(anchor.x, anchor.z);
      const cell = findNearestWalkableCell(c0, r0);
      if (cell) {
        const p = navToWorld(cell[0], cell[1]);
        return {
          x: p.x,
          z: p.z,
          waitMs: 12000,
          faceX: camera.position.x,
          faceZ: camera.position.z,
        };
      }

      const nearest = SCENE_WAYPOINTS[findNearestWaypointIndex(anchor.x, anchor.z)];
      return {
        x: nearest.x,
        z: nearest.z,
        waitMs: 12000,
        faceX: camera.position.x,
        faceZ: camera.position.z,
      };
    };

    summonAgentRef.current = (rawQuery: string): string | null => {
      const q = normalizeMatchText(rawQuery);
      if (!q) return null;
      const sNow = stateRef.current;

      let matchedId: string | null = null;
      let matchedLabel: string | null = null;

      // Match strictly by exact configured "Nome / Rótulo" (keyName)
      for (const api of sNow.secondaryOnlineApis) {
        const kName = normalizeMatchText(api.keyName);
        if (kName && q === kName) {
          matchedId = api.id;
          matchedLabel = api.keyName.trim();
          break;
        }
      }

      if (!matchedId && !sNow.primaryIsOffline && sNow.primaryKeyName) {
        const pName = normalizeMatchText(sNow.primaryKeyName);
        if (pName && q === pName) {
          matchedId = '__primary__';
          matchedLabel = sNow.primaryKeyName;
        }
      }

      if (!matchedId || !matchedLabel) return null;
      const nowMs = performance.now();
      const spot = computeSpotNearCamera();
      const agent = matchedId === '__primary__' ? persistedPrimaryAgent : persisted3dAgents.get(matchedId);
      if (agent) {
        agentPaths.set(matchedId, findNavPath(agent.x, agent.z, spot.x, spot.z));
      }
      summonedTargetMap.set(matchedId, {
        spot,
        untilMs: nowMs + 24000,
        greeted: false,
        waveUntilMs: 0,
      });
      return matchedLabel;
    };

    const resolveAmbientEmotionAndGaze = (
      selfId: string,
      agent: PersistedAgent3D,
      moving: boolean,
      now: number,
      sNow: typeof stateRef.current
    ): { emotion: CharacterEmotion; gazeYaw: number; gazePitch: number } => {
      // 1. Explicit emotion command (prompt sentiment / approval / error / success)
      const emoCmd = emotionOverrideRef.current;
      if (emoCmd && now < emoCmd.untilMs && (emoCmd.targetId === selfId || emoCmd.targetId === '*')) {
        const gYaw =
          sNow.visualMode && !moving
            ? angleDiff(agent.yaw, Math.atan2(camera.position.x - agent.x, camera.position.z - agent.z))
            : 0;
        return { emotion: emoCmd.emotion, gazeYaw: gYaw, gazePitch: 0 };
      }

      // 2. If summoned to the user, wave upon arrival then hold warm attentive eye contact
      const summoned = summonedTargetMap.get(selfId);
      if (summoned && now < summoned.untilMs) {
        const floorY = sampleFloorY(agent.x, agent.z);
        const dx = camera.position.x - agent.x;
        const dz = camera.position.z - agent.z;
        const horiz = Math.max(0.5, Math.hypot(dx, dz));
        const eyeY = floorY + 1.65;
        const toCamYaw = Math.atan2(dx, dz);
        const relYaw = angleDiff(agent.yaw, toCamYaw);
        const relPitch = THREE.MathUtils.clamp(-Math.atan2(camera.position.y - eyeY, horiz), -0.35, 0.25);
        if (!moving && now < summoned.waveUntilMs) {
          return { emotion: 'wave', gazeYaw: relYaw, gazePitch: relPitch };
        }
        return {
          emotion: sNow.sophiaMode === 'working' && selfId === '__primary__' ? 'thinking' : 'happy',
          gazeYaw: relYaw,
          gazePitch: relPitch,
        };
      }

      // 3. Environmental & social idle reactions while paused at a waypoint
      if (!moving && agent.phase === 'waiting') {
        const waveUntil = socialWaveCooldown.get(selfId) || 0;
        if (now < waveUntil) {
          return { emotion: 'wave', gazeYaw: 0, gazePitch: 0 };
        }

        // Friendly wave to a nearby living character
        const canWave = now > waveUntil + 14000;
        if (canWave) {
          let neighborPos: { x: number; z: number } | null = null;
          if (selfId !== '__primary__' && !sNow.primaryIsOffline) {
            const d = Math.hypot(persistedPrimaryAgent.x - agent.x, persistedPrimaryAgent.z - agent.z);
            if (d > 1.2 && d < 5.5) neighborPos = persistedPrimaryAgent;
          }
          if (!neighborPos) {
            persisted3dAgents.forEach((other, oid) => {
              if (neighborPos || oid === selfId) return;
              const d = Math.hypot(other.x - agent.x, other.z - agent.z);
              if (d > 1.2 && d < 5.5) neighborPos = other;
            });
          }
          if (neighborPos) {
            agent.targetYaw = Math.atan2(neighborPos.x - agent.x, neighborPos.z - agent.z);
            socialWaveCooldown.set(selfId, now + 2600);
            return { emotion: 'wave', gazeYaw: 0, gazePitch: 0 };
          }
        }

        // Glancing thoughtfully toward cemetery crosses when APIs are offline
        if ((agent.wpIndex === 2 || agent.wpIndex === 3) && sNow.failedApis.length > 0) {
          const cemeteryYaw = Math.atan2(CEMETERY_POS.x - agent.x, CEMETERY_POS.z - agent.z);
          return {
            emotion: Math.floor((now / 4500) + agent.wpIndex) % 2 === 0 ? 'sad' : 'thinking',
            gazeYaw: angleDiff(agent.yaw, cemeteryYaw),
            gazePitch: 0.14,
          };
        }

        // Looking up at the house / skylight while standing near front lawn
        if (agent.wpIndex === 0 || agent.wpIndex === 11) {
          const cycle = (now * 0.00028 + (selfId === '__primary__' ? 0 : 1.7)) % 1;
          if (cycle > 0.62) {
            return { emotion: 'look_up', gazeYaw: 0, gazePitch: -0.18 };
          }
        }

        // Periodic thoughtful pose while idling
        const thinkCycle = (now * 0.00022 + (selfId === '__primary__' ? 0.3 : 2.1)) % 1;
        if (thinkCycle > 0.78) {
          return { emotion: 'thinking', gazeYaw: 0, gazePitch: 0 };
        }
      }

      return { emotion: 'neutral', gazeYaw: 0, gazePitch: 0 };
    };

    const angleDiff = (from: number, to: number): number => {
      let d = to - from;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    };

    const poseCharacter = (
      rig: CharacterRig,
      agent: PersistedAgent3D,
      moving: boolean,
      now: number,
      isWorking = false,
      speedNorm = 1,
      emotion: CharacterEmotion = 'neutral',
      gazeYaw = 0,
      gazePitch = 0
    ) => {
      const y = sampleFloorY(agent.x, agent.z);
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
          agent.turnRate,
          emotion,
          gazeYaw,
          gazePitch
        );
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

      // Smoothly transition FOV between orbit (42°), cinema Studio (54°), and first-person (70°)
      const targetFov = fpState.active ? 70 : s.activePreset === 'studio' ? 54 : 42;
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
        const pSummon = summonedTargetMap.get('__primary__');
        const pSummonActive = pSummon && now < pSummon.untilMs ? pSummon : null;
        if (pSummon && !pSummonActive) summonedTargetMap.delete('__primary__');

        if (pSummonActive) {
          if (fpState.active && Math.hypot(camera.position.x - pSummonActive.spot.x, camera.position.z - pSummonActive.spot.z) > 3.6) {
            pSummonActive.spot = computeSpotNearCamera();
          }
          pSummonActive.spot.faceX = camera.position.x;
          pSummonActive.spot.faceZ = camera.position.z;
        }

        const forced = pSummonActive
          ? pSummonActive.spot
          : s.sophiaMode === 'chatting'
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
          forced,
          Boolean(pSummonActive)
        );
        if (pSummonActive && !moving && !pSummonActive.greeted) {
          pSummonActive.greeted = true;
          pSummonActive.waveUntilMs = now + 2600;
        }
        const reaction = resolveAmbientEmotionAndGaze(
          '__primary__',
          persistedPrimaryAgent,
          moving,
          now,
          s
        );
        poseCharacter(
          mainRig,
          persistedPrimaryAgent,
          moving,
          now,
          !moving && s.sophiaMode === 'working',
          speedNorm,
          reaction.emotion,
          reaction.gazeYaw,
          reaction.gazePitch
        );
      }

      // Secondary API characters movement
      secondaryRigs.forEach((rig, id) => {
        const agent = persisted3dAgents.get(id);
        if (!agent) return;
        const secSummon = summonedTargetMap.get(id);
        const secSummonActive = secSummon && now < secSummon.untilMs ? secSummon : null;
        if (secSummon && !secSummonActive) summonedTargetMap.delete(id);
        if (secSummonActive) {
          if (fpState.active && Math.hypot(camera.position.x - secSummonActive.spot.x, camera.position.z - secSummonActive.spot.z) > 3.6) {
            secSummonActive.spot = computeSpotNearCamera();
          }
          secSummonActive.spot.faceX = camera.position.x;
          secSummonActive.spot.faceZ = camera.position.z;
        }
        const { moving, speedNorm } = advanceAgent(
          agent,
          id,
          now,
          dt,
          s.routineEnabled,
          secSummonActive ? secSummonActive.spot : null,
          Boolean(secSummonActive)
        );
        if (secSummonActive && !moving && !secSummonActive.greeted) {
          secSummonActive.greeted = true;
          secSummonActive.waveUntilMs = now + 2600;
        }
        const reaction = resolveAmbientEmotionAndGaze(id, agent, moving, now, s);
        poseCharacter(
          rig,
          agent,
          moving,
          now,
          false,
          speedNorm,
          reaction.emotion,
          reaction.gazeYaw,
          reaction.gazePitch
        );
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
      syncStudioPanelsRef.current = null;
      summonAgentRef.current = null;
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

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {selectedApi && onRetestApis && (
                <button
                  type="button"
                  onClick={onRetestApis}
                  disabled={apiHealthTesting}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-100 transition-colors hover:bg-white/15 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3 w-3 ${apiHealthTesting ? 'animate-spin' : ''}`} />
                  <span>{apiHealthTesting ? 'Testando…' : 'Testar novamente'}</span>
                </button>
              )}
              {activeApiCard.status === 'online' && (
                <button
                  type="button"
                  onClick={() => {
                    const matched = summonAgentRef.current?.(activeApiCard.keyName);
                    if (matched) setSummonToast(`${matched} está vindo até você`);
                    onCallAgent?.(activeApiCard.keyName);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/40 bg-sky-500/20 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition-colors hover:bg-sky-500/35"
                >
                  <UserCheck className="h-3 w-3" />
                  <span>Chamar</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Brief toast when an agent is called by name or displays media in Studio */}
        {!compact && summonToast && (
          <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-md border border-sky-400/35 bg-[#0c121c]/95 px-3 py-1 text-[11px] font-medium text-sky-200 shadow-lg">
            {summonToast}
          </div>
        )}

        {/* Visual Mode: discreet collapsible mini activity log (bottom-left, zero backdrop-blur) */}
        {!compact && visualMode && (
          <div className="absolute bottom-3 left-3 z-10 flex flex-col items-start gap-1.5">
            {logPanelOpen && (
              <div className="w-[268px] sm:w-[300px] overflow-hidden rounded-xl border border-white/15 bg-[#0c121c]/95 shadow-2xl">
                <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
                  <span className="text-[11px] font-semibold text-slate-200">Registro</span>
                  <div className="flex items-center gap-1">
                    {activityLog.length > 0 && onClearActivityLog && (
                      <button
                        type="button"
                        onClick={onClearActivityLog}
                        title="Limpar registro"
                        aria-label="Limpar registro"
                        className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLogPanelOpen(false)}
                      title="Recolher registro"
                      aria-label="Recolher registro"
                      className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto p-2">
                  {activityLog.length === 0 ? (
                    <div className="px-1.5 py-2 text-[11px] text-slate-400">
                      Sem atividades recentes.
                    </div>
                  ) : (
                    activityLog.slice(-12).map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-start gap-2 rounded bg-[#141b29] px-2 py-1 text-[10px] text-slate-200"
                      >
                        <span
                          className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                            entry.status === 'running'
                              ? 'bg-sky-400'
                              : entry.status === 'done'
                                ? 'bg-emerald-400'
                                : entry.status === 'denied'
                                  ? 'bg-amber-400'
                                  : 'bg-red-400'
                          }`}
                        />
                        <span className="min-w-0 flex-1 break-words leading-snug">
                          {entry.label}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setLogPanelOpen((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c121c]/95 px-2.5 text-[11px] font-medium text-slate-200 shadow-lg transition-colors hover:bg-[#162032]"
            >
              <ListChecks className="h-3.5 w-3.5 text-emerald-300" />
              <span>Registro</span>
              {activityLog.length > 0 && (
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] tabular-nums text-slate-200">
                  {activityLog.length}
                </span>
              )}
              {logPanelOpen ? (
                <ChevronDown className="h-3 w-3 opacity-70" />
              ) : (
                <ChevronUp className="h-3 w-3 opacity-70" />
              )}
            </button>
          </div>
        )}

        {/* Lightbox preview for clicked print/image */}
        {lightboxItem && isSafeImageSrc(lightboxItem.src) && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
            onClick={() => setLightboxItem(null)}
          >
            <div
              className="max-h-[90vh] max-w-[92vw] overflow-hidden rounded-xl border border-white/15 bg-[#0c121c] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5">
                <span className="truncate text-xs font-medium text-slate-100">
                  {lightboxItem.title}
                </span>
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  aria-label="Fechar imagem"
                  className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex max-h-[80vh] items-center justify-center bg-[#06090f] p-3">
                <img
                  src={lightboxItem.src}
                  alt={lightboxItem.title}
                  className="max-h-[75vh] max-w-[85vw] rounded object-contain"
                />
              </div>
            </div>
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
                    {preset.id === 'studio' && <Monitor className="h-3 w-3" />}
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
