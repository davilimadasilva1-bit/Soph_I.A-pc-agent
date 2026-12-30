import { useEffect, useMemo, useState } from 'react';
import type { ApiHealthResult } from '../types';
import { IsoBox, IsoQuad, iso, pts } from './IsometricPrimitives';
import { SophiaSprite } from './SophiaSprite';
import { HOUSE_WAYPOINTS, type SophiaPose } from '../data/sophiaCharacter';

export interface ApiCharPalette {
  shirt: string;
  shirtDark: string;
  sleeveBack: string;
  sleeveFront: string;
  hair: string;
  hairDark: string;
  accent: string;
}

export const API_CHAR_PALETTES: ApiCharPalette[] = [
  {
    shirt: '#059669',
    shirtDark: '#047857',
    sleeveBack: '#10b981',
    sleeveFront: '#34d399',
    hair: '#292524',
    hairDark: '#1c1917',
    accent: '#34d399',
  },
  {
    shirt: '#7c3aed',
    shirtDark: '#6d28d9',
    sleeveBack: '#8b5cf6',
    sleeveFront: '#a78bfa',
    hair: '#3f2e21',
    hairDark: '#261b13',
    accent: '#a78bfa',
  },
  {
    shirt: '#d97706',
    shirtDark: '#b45309',
    sleeveBack: '#f59e0b',
    sleeveFront: '#fbbf24',
    hair: '#1e1b2e',
    hairDark: '#110f1a',
    accent: '#fbbf24',
  },
  {
    shirt: '#e11d48',
    shirtDark: '#be123c',
    sleeveBack: '#f43f5e',
    sleeveFront: '#fb7185',
    hair: '#27272a',
    hairDark: '#18181b',
    accent: '#fb7185',
  },
  {
    shirt: '#0891b2',
    shirtDark: '#0e7490',
    sleeveBack: '#06b6d4',
    sleeveFront: '#22d3ee',
    hair: '#451a03',
    hairDark: '#2b1002',
    accent: '#22d3ee',
  },
  {
    shirt: '#ea580c',
    shirtDark: '#c2410c',
    sleeveBack: '#f97316',
    sleeveFront: '#fb923c',
    hair: '#1f2937',
    hairDark: '#111827',
    accent: '#fb923c',
  },
  {
    shirt: '#4f46e5',
    shirtDark: '#4338ca',
    sleeveBack: '#6366f1',
    sleeveFront: '#818cf8',
    hair: '#3b2f2f',
    hairDark: '#241b1b',
    accent: '#818cf8',
  },
  {
    shirt: '#0d9488',
    shirtDark: '#0f766e',
    sleeveBack: '#14b8a6',
    sleeveFront: '#2dd4bf',
    hair: '#1c1917',
    hairDark: '#0c0a09',
    accent: '#2dd4bf',
  },
];

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function getApiPalette(id: string, fallbackIndex: number): ApiCharPalette {
  const idx = (hashString(id) + fallbackIndex) % API_CHAR_PALETTES.length;
  return API_CHAR_PALETTES[idx];
}

// Empty plot coordinates placed cleanly beside the front of the house (house is x:0..24, y:0..10)
export const PLOT_BOUNDS = {
  x: 5,
  y: 11.8,
  w: 8.5,
  d: 4.4,
};

const GRASS_TUFTS: Array<[number, number]> = [
  [5.45, 12.25],
  [7.1, 12.15],
  [10.2, 12.3],
  [12.9, 12.2],
  [5.6, 15.6],
  [8.4, 15.75],
  [11.3, 15.65],
  [12.85, 15.5],
  [6.3, 14.0],
  [12.3, 13.9],
];

const PEBBLES: Array<[number, number, number]> = [
  [5.85, 12.9, 3.2],
  [12.75, 12.7, 2.8],
  [9.3, 15.9, 3.4],
  [7.6, 15.85, 2.6],
  [11.8, 12.15, 2.5],
];

interface EmptyPlotGroundProps {
  failedCount: number;
  testing: boolean;
}

export function EmptyPlotGround({ failedCount, testing }: EmptyPlotGroundProps) {
  const { x, y, w, d } = PLOT_BOUNDS;
  const x2 = x + w;
  const y2 = y + d;
  const plaquePos = iso(x + 1.3, y2 + 0.12, 0);

  const label = testing
    ? 'Testando APIs…'
    : failedCount > 0
      ? `Terreno vazio · ${failedCount} offline`
      : 'Terreno vazio';

  const badgeW = Math.max(96, label.length * 6.2 + 20);

  // Fence posts along back edge and left/right edges (front stays open for clear view)
  const backPosts = [x + 0.18, x + 2.2, x + 4.25, x + 6.3, x2 - 0.18];
  const sidePosts = [y + 1.4, y + 2.85, y2 - 0.18];

  return (
    <g>
      {/* Ambient shadow under the empty plot */}
      <polygon
        points={pts([
          [x, y2, -0.4],
          [x2, y2, -0.4],
          [x2, y, -0.4],
          [x, y, -0.4],
        ])}
        fill="#070a0f"
        opacity={0.68}
        transform="translate(0, 8)"
      />

      {/* Base earth slab */}
      <IsoBox
        x={x}
        y={y}
        z={-0.3}
        w={w}
        d={d}
        h={0.3}
        top="#2b3c2f"
        left="#3c2f24"
        right="#2a2018"
        stroke="rgba(12,16,14,0.6)"
        strokeWidth={0.8}
      />

      {/* Slightly recessed mossy inner patch */}
      <IsoQuad
        points={[
          [x + 0.32, y + 0.28, 0.005],
          [x2 - 0.32, y + 0.28, 0.005],
          [x2 - 0.32, y2 - 0.28, 0.005],
          [x + 0.32, y2 - 0.28, 0.005],
        ]}
        fill="#243328"
        stroke="#364a3a"
        strokeWidth={0.9}
      />

      {/* Subtle dirt corner patches */}
      <IsoQuad
        points={[
          [x + 0.55, y + 0.5, 0.008],
          [x + 2.2, y + 0.45, 0.008],
          [x + 1.9, y + 1.45, 0.008],
          [x + 0.45, y + 1.35, 0.008],
        ]}
        fill="#3a3228"
        opacity={0.38}
      />
      <IsoQuad
        points={[
          [x2 - 2.3, y2 - 1.5, 0.008],
          [x2 - 0.55, y2 - 1.35, 0.008],
          [x2 - 0.65, y2 - 0.45, 0.008],
          [x2 - 2.05, y2 - 0.5, 0.008],
        ]}
        fill="#3a3228"
        opacity={0.32}
      />

      {/* Subtle pebbles */}
      {PEBBLES.map(([px, py, r], i) => {
        const p = iso(px, py, 0.01);
        return (
          <ellipse
            key={`peb-${i}`}
            cx={p.x}
            cy={p.y}
            rx={r}
            ry={r * 0.5}
            fill="#57534e"
            opacity={0.55}
          />
        );
      })}

      {/* Small tufts of grass */}
      {GRASS_TUFTS.map(([gx, gy], i) => {
        const p = iso(gx, gy, 0.01);
        return (
          <path
            key={`tuft-${i}`}
            d={`M ${p.x - 4} ${p.y} L ${p.x - 2} ${p.y - 6} L ${p.x} ${p.y - 1} L ${p.x + 2.5} ${p.y - 7} L ${p.x + 4.5} ${p.y}`}
            fill="none"
            stroke="#4d7c59"
            strokeWidth={1.3}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.75}
          />
        );
      })}

      {/* Back weathered wooden fence rail */}
      <line
        x1={iso(x + 0.18, y + 0.16, 0.36).x}
        y1={iso(x + 0.18, y + 0.16, 0.36).y}
        x2={iso(x2 - 0.18, y + 0.16, 0.36).x}
        y2={iso(x2 - 0.18, y + 0.16, 0.36).y}
        stroke="#6b523e"
        strokeWidth={2.8}
        strokeLinecap="round"
      />
      <line
        x1={iso(x + 0.18, y + 0.16, 0.18).x}
        y1={iso(x + 0.18, y + 0.16, 0.18).y}
        x2={iso(x2 - 0.18, y + 0.16, 0.18).x}
        y2={iso(x2 - 0.18, y + 0.16, 0.18).y}
        stroke="#523d2d"
        strokeWidth={2.4}
        strokeLinecap="round"
      />

      {/* Right fence rail (recedes cleanly) */}
      <line
        x1={iso(x2 - 0.18, y + 0.16, 0.36).x}
        y1={iso(x2 - 0.18, y + 0.16, 0.36).y}
        x2={iso(x2 - 0.18, y2 - 0.18, 0.36).x}
        y2={iso(x2 - 0.18, y2 - 0.18, 0.36).y}
        stroke="#5c4635"
        strokeWidth={2.4}
        strokeLinecap="round"
      />

      {/* Back fence posts */}
      {backPosts.map((px, i) => (
        <IsoBox
          key={`bp-${i}`}
          x={px - 0.08}
          y={y + 0.08}
          z={0}
          w={0.16}
          d={0.16}
          h={0.52}
          top="#8c6d53"
          left="#6b523e"
          right="#4b3829"
        />
      ))}

      {/* Right side fence posts */}
      {sidePosts.map((py, i) => (
        <IsoBox
          key={`rp-${i}`}
          x={x2 - 0.24}
          y={py - 0.08}
          z={0}
          w={0.16}
          d={0.16}
          h={0.48}
          top="#8c6d53"
          left="#6b523e"
          right="#4b3829"
        />
      ))}

      {/* Quiet label plaque near front-left edge */}
      <g transform={`translate(${plaquePos.x}, ${plaquePos.y + 18})`} style={{ pointerEvents: 'none' }}>
        <rect
          x={-badgeW / 2}
          y={-10}
          width={badgeW}
          height={18}
          rx={9}
          fill="#0b1120"
          fillOpacity={0.82}
          stroke={failedCount > 0 ? '#f87171' : '#4d7c59'}
          strokeOpacity={0.5}
          strokeWidth={1}
        />
        <text
          x={0}
          y={2}
          textAnchor="middle"
          fill={failedCount > 0 ? '#fecaca' : '#cbd5e1'}
          fontSize={9.4}
          fontWeight={600}
        >
          {label}
        </text>
      </g>
    </g>
  );
}

export function computePlotCrossCoords(count: number): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  const minX = PLOT_BOUNDS.x + 1.05;
  const maxX = PLOT_BOUNDS.x + PLOT_BOUNDS.w - 1.05;
  const minY = PLOT_BOUNDS.y + 0.95;
  const maxY = PLOT_BOUNDS.y + PLOT_BOUNDS.d - 0.9;

  if (count === 1) {
    return [{ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }];
  }

  const cols = count <= 4 ? count : Math.min(5, Math.ceil(Math.sqrt(count * 2.1)));
  const rows = Math.ceil(count / cols);
  const coords: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < count; i += 1) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const itemsInRow = r === rows - 1 ? count - r * cols : cols;
    const tx = itemsInRow === 1 ? 0.5 : c / (itemsInRow - 1);
    const ty = rows === 1 ? 0.5 : r / (rows - 1);
    coords.push({
      x: minX + tx * (maxX - minX),
      y: minY + ty * (maxY - minY),
    });
  }
  return coords;
}

interface ApiCrossSpriteProps {
  api: ApiHealthResult;
  x: number;
  y: number;
  selected: boolean;
  onHover: (api: ApiHealthResult | null) => void;
  onSelect: (api: ApiHealthResult) => void;
}

export function ApiCrossSprite({
  api,
  x,
  y,
  selected,
  onHover,
  onSelect,
}: ApiCrossSpriteProps) {
  const base = iso(x, y, 0.02);
  const shortName = api.keyName.length > 16 ? `${api.keyName.slice(0, 15)}…` : api.keyName;
  const badgeW = Math.max(58, shortName.length * 5.8 + 16);

  return (
    <g
      style={{ cursor: 'pointer' }}
      onMouseEnter={() => onHover(api)}
      onMouseLeave={() => onHover(null)}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(api);
      }}
    >
      <title>{`${api.keyName} (${api.providerLabel}) — ${api.error || 'API inativa'}`}</title>

      {/* Selection halo */}
      {selected && (
        <ellipse
          cx={base.x}
          cy={base.y + 2}
          rx={20}
          ry={10}
          fill="none"
          stroke="#f87171"
          strokeWidth={2}
          opacity={0.9}
        />
      )}

      {/* Ground shadow extending softly right */}
      <ellipse
        cx={base.x + 7}
        cy={base.y + 2}
        rx={14}
        ry={5}
        fill="#090c12"
        opacity={0.48}
      />

      {/* Small dirt mound */}
      <ellipse cx={base.x} cy={base.y + 1.5} rx={12} ry={5.8} fill="#4b3a2e" />
      <ellipse cx={base.x - 1} cy={base.y + 0.5} rx={8.5} ry={3.8} fill="#5e493a" />

      {/* Weathered wooden cross */}
      <g transform={`translate(${base.x}, ${base.y})`}>
        {/* Vertical post */}
        <rect
          x={-3.5}
          y={-34}
          width={7}
          height={34}
          rx={1}
          fill="#8c7a6b"
          stroke="#3b2f26"
          strokeWidth={0.9}
        />
        {/* Side bevel */}
        <rect x={1.5} y={-34} width={2} height={34} rx={0.5} fill="#5c4f44" />
        {/* Horizontal crossbar */}
        <rect
          x={-11.5}
          y={-25}
          width={23}
          height={6.5}
          rx={1}
          fill="#9e8c7d"
          stroke="#3b2f26"
          strokeWidth={0.9}
        />
        {/* Top bevel on crossbar */}
        <line x1={-10.5} y1={-24} x2={10.5} y2={-24} stroke="#c2b2a4" strokeWidth={0.9} />
        {/* Subtle red status dot at intersection */}
        <circle cx={0} cy={-21.7} r={1.8} fill="#ef4444" />
      </g>

      {/* Compact nameplate above cross */}
      <g transform={`translate(${base.x}, ${base.y - 45})`}>
        <rect
          x={-badgeW / 2}
          y={-9}
          width={badgeW}
          height={16}
          rx={8}
          fill="#1f1215"
          fillOpacity={0.92}
          stroke="#ef4444"
          strokeOpacity={selected ? 0.95 : 0.6}
          strokeWidth={selected ? 1.4 : 1}
        />
        <text
          x={0}
          y={2}
          textAnchor="middle"
          fill="#fecaca"
          fontSize={8.6}
          fontWeight={600}
        >
          {shortName}
        </text>
      </g>
    </g>
  );
}

interface ApiAgentState {
  id: string;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  walkStartMs: number;
  walkDurationMs: number;
  waitUntilMs: number;
  phase: 'walking' | 'waiting';
  pose: SophiaPose;
  targetPose: SophiaPose;
  facing: 'left' | 'right';
  targetFacing: 'left' | 'right';
  wpIndex: number;
  walkingPhase: number;
}

interface OfficeApiWaypoint {
  x: number;
  y: number;
  pose: SophiaPose;
  facing: 'left' | 'right';
  durationMs: number;
}

const OFFICE_API_WAYPOINTS: OfficeApiWaypoint[] = [
  { x: 16.64, y: 2.66, pose: 'sitting', facing: 'left', durationMs: 5800 },
  { x: 18.44, y: 2.66, pose: 'sitting', facing: 'left', durationMs: 6200 },
  { x: 16.64, y: 4.26, pose: 'sitting', facing: 'left', durationMs: 5400 },
  { x: 18.44, y: 4.26, pose: 'sitting', facing: 'left', durationMs: 6000 },
  { x: 20.6, y: 6.4, pose: 'standing', facing: 'left', durationMs: 5000 },
  { x: 22.1, y: 6.8, pose: 'interacting', facing: 'left', durationMs: 5200 },
  { x: 21.8, y: 2.2, pose: 'interacting', facing: 'left', durationMs: 4800 },
  { x: 20.2, y: 5.1, pose: 'standing', facing: 'right', durationMs: 4600 },
];

// Persist positions across viewMode switches ('house' <-> 'chat') so characters never disappear or reset
const persistedHouseAgents = new Map<string, ApiAgentState>();
const persistedOfficeAgents = new Map<string, ApiAgentState>();

interface ApiLiveCharactersProps {
  onlineApis: ApiHealthResult[];
  enabled: boolean;
  mode?: 'house' | 'office';
  selectedId: string | null;
  onHover: (api: ApiHealthResult | null) => void;
  onSelect: (api: ApiHealthResult) => void;
}

export function ApiLiveCharacters({
  onlineApis,
  enabled,
  mode = 'house',
  selectedId,
  onHover,
  onSelect,
}: ApiLiveCharactersProps) {
  const agentsMap = mode === 'office' ? persistedOfficeAgents : persistedHouseAgents;
  const waypoints = mode === 'office' ? OFFICE_API_WAYPOINTS : HOUSE_WAYPOINTS;
  const [, setTick] = useState(0);

  const onlineIdsKey = useMemo(() => onlineApis.map((a) => a.id).join('|'), [onlineApis]);

  useEffect(() => {
    const activeIds = new Set(onlineApis.map((a) => a.id));

    for (const id of Array.from(agentsMap.keys())) {
      if (!activeIds.has(id)) {
        agentsMap.delete(id);
      }
    }

    const now = performance.now();
    onlineApis.forEach((api, idx) => {
      if (agentsMap.has(api.id)) return;
      const wpIndex =
        mode === 'office'
          ? (idx + 1) % waypoints.length
          : (idx * 5 + 3) % waypoints.length;
      const wp = waypoints[wpIndex];
      const jitterX = ((idx % 3) - 1) * (mode === 'office' ? 0.14 : 0.22);
      const jitterY = (Math.floor(idx / 3) % 2) * (mode === 'office' ? 0.14 : 0.18);
      agentsMap.set(api.id, {
        id: api.id,
        x: wp.x + jitterX,
        y: wp.y + jitterY,
        startX: wp.x + jitterX,
        startY: wp.y + jitterY,
        targetX: wp.x + jitterX,
        targetY: wp.y + jitterY,
        walkStartMs: now,
        walkDurationMs: 1800,
        waitUntilMs: now + 900 + idx * 550,
        phase: 'waiting',
        pose: wp.pose === 'sleeping' ? 'standing' : wp.pose,
        targetPose: wp.pose === 'sleeping' ? 'standing' : wp.pose,
        facing: wp.facing,
        targetFacing: wp.facing,
        wpIndex,
        walkingPhase: (idx * 0.27) % 1,
      });
    });
    setTick((t) => (t + 1) % 1_000_000);
  }, [onlineIdsKey, onlineApis, mode, agentsMap, waypoints]);

  useEffect(() => {
    if (onlineApis.length === 0 || !enabled) return;

    let rafId: number | null = null;
    let lastRenderMs = 0;

    const step = (now: number) => {
      agentsMap.forEach((agent) => {
        if (agent.phase === 'waiting') {
          if (agent.pose === 'interacting') {
            agent.walkingPhase = (now / 950) % 1;
          } else {
            agent.walkingPhase = 0;
          }
          if (now >= agent.waitUntilMs) {
            let nextIdx = Math.floor(Math.random() * waypoints.length);
            if (nextIdx === agent.wpIndex) {
              nextIdx = (nextIdx + 1) % waypoints.length;
            }
            const nextWp = waypoints[nextIdx];
            const dist = Math.hypot(nextWp.x - agent.x, nextWp.y - agent.y);
            agent.startX = agent.x;
            agent.startY = agent.y;
            agent.targetX = nextWp.x;
            agent.targetY = nextWp.y;
            agent.walkStartMs = now;
            agent.walkDurationMs = Math.min(3400, Math.max(1400, dist * 260));
            agent.phase = 'walking';
            agent.pose = 'walking';
            agent.targetPose = nextWp.pose === 'sleeping' ? 'standing' : nextWp.pose;
            agent.facing = nextWp.x >= agent.x ? 'right' : 'left';
            agent.targetFacing = nextWp.facing;
            agent.wpIndex = nextIdx;
          }
        } else {
          const rawT = Math.min(1, (now - agent.walkStartMs) / agent.walkDurationMs);
          const eased =
            rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
          agent.x = agent.startX + (agent.targetX - agent.startX) * eased;
          agent.y = agent.startY + (agent.targetY - agent.startY) * eased;
          agent.walkingPhase = ((now - agent.walkStartMs) / 520) % 1;

          if (rawT >= 1) {
            const wp = waypoints[agent.wpIndex] || waypoints[0];
            agent.phase = 'waiting';
            agent.pose = agent.targetPose;
            agent.facing = agent.targetFacing;
            agent.waitUntilMs = now + Math.max(3800, wp.durationMs);
          }
        }
      });

      // Throttle React SVG re-renders to ~30fps for smooth low-CPU movement
      if (now - lastRenderMs >= 33) {
        lastRenderMs = now;
        setTick((t) => (t + 1) % 1_000_000);
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [onlineApis.length, enabled, onlineIdsKey, mode, agentsMap, waypoints]);

  const sortedApis = onlineApis
    .map((api, idx) => ({
      api,
      idx,
      state: agentsMap.get(api.id),
    }))
    .filter((item): item is { api: ApiHealthResult; idx: number; state: ApiAgentState } =>
      Boolean(item.state)
    )
    .sort((a, b) => a.state.x + a.state.y - (b.state.x + b.state.y));

  return (
    <g>
      {sortedApis.map(({ api, idx, state }) => {
        const palette = getApiPalette(api.id, idx);
        const shortName =
          api.keyName.length > 18 ? `${api.keyName.slice(0, 17)}…` : api.keyName;
        return (
          <SophiaSprite
            key={api.id}
            x={state.x}
            y={state.y}
            pose={enabled ? state.pose : 'standing'}
            facing={state.facing}
            namePrefix={shortName}
            label="online"
            walkingPhase={enabled ? state.walkingPhase : 0}
            teleportFlash={0}
            shirtColor={palette.shirt}
            shirtDarkColor={palette.shirtDark}
            sleeveBackColor={palette.sleeveBack}
            sleeveFrontColor={palette.sleeveFront}
            hairColor={palette.hair}
            hairDarkColor={palette.hairDark}
            accentColor={palette.accent}
            scale={mode === 'office' ? 0.78 : 0.86}
            interactive
            selected={selectedId === api.id}
            onMouseEnter={() => onHover(api)}
            onMouseLeave={() => onHover(null)}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(api);
            }}
          />
        );
      })}
    </g>
  );
}
