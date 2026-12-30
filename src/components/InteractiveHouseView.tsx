import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  RotateCcw,
  Volume2,
  VolumeX,
  MessageSquare,
  Play,
  Pause,
  Maximize2,
  RefreshCw,
  X,
} from 'lucide-react';
import type { ApiHealthResult, SystemStatus } from '../types';
import {
  HOUSE_OBJECT_MAP,
  INITIAL_HOUSE_STATE,
  OVERVIEW_VIEWBOX,
  ROOM_DEFINITIONS,
  playObjectSound,
  type HouseObjectId,
  type HouseState,
  type RoomId,
} from '../data/houseData';
import { IsoBox, IsoPlant, IsoQuad, iso, pts } from './IsometricPrimitives';
import { SophiaSprite } from './SophiaSprite';
import {
  ApiCrossSprite,
  ApiLiveCharacters,
  EmptyPlotGround,
  computePlotCrossCoords,
} from './ApiHouseOverlay';
import {
  HOUSE_WAYPOINTS,
  NOTEBOOK_CHAT_SPOTS,
  OFFICE_CHAT_SPOT,
  OFFICE_WORK_DESKS,
  cleanupWaypointState,
  type NotebookRoomTarget,
  type SophiaMode,
  type SophiaPose,
  type SophiaWaypoint,
} from '../data/sophiaCharacter';

const STORAGE_KEY = 'sophia_house_state_v1';
const SOUND_KEY = 'sophia_house_sound_v1';
const ROUTINE_KEY = 'sophia_routine_enabled_v1';

interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const OVERVIEW_RECT = parseViewBox(OVERVIEW_VIEWBOX);
const MIN_VIEW_W = 280;
const MAX_VIEW_W = 2200;

function parseViewBox(vb: string): ViewBoxRect {
  const parts = vb.trim().split(/\s+/).map(Number);
  return {
    x: Number.isFinite(parts[0]) ? parts[0] : 0,
    y: Number.isFinite(parts[1]) ? parts[1] : 0,
    w: Number.isFinite(parts[2]) && parts[2] > 0 ? parts[2] : 1630,
    h: Number.isFinite(parts[3]) && parts[3] > 0 ? parts[3] : 925,
  };
}

function clampCamera(vb: ViewBoxRect): ViewBoxRect {
  const aspect = vb.w > 0 ? vb.h / vb.w : OVERVIEW_RECT.h / OVERVIEW_RECT.w;
  const w = Math.max(MIN_VIEW_W, Math.min(MAX_VIEW_W, vb.w));
  const h = w * aspect;
  const cx = vb.x + vb.w / 2;
  const cy = vb.y + vb.h / 2;
  const minCx = OVERVIEW_RECT.x - 100;
  const maxCx = OVERVIEW_RECT.x + OVERVIEW_RECT.w + 100;
  const minCy = OVERVIEW_RECT.y - 100;
  const maxCy = OVERVIEW_RECT.y + OVERVIEW_RECT.h + 100;
  const clampedCx = Math.max(minCx, Math.min(maxCx, cx));
  const clampedCy = Math.max(minCy, Math.min(maxCy, cy));
  return {
    x: clampedCx - w / 2,
    y: clampedCy - h / 2,
    w,
    h,
  };
}

function getRoomViewBoxString(room: RoomId): string {
  return room === 'overview'
    ? OVERVIEW_VIEWBOX
    : ROOM_DEFINITIONS.find((r) => r.id === room)?.viewBox || OVERVIEW_VIEWBOX;
}

interface InteractiveHouseViewProps {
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

function loadHouseState(): HouseState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_HOUSE_STATE;
    const parsed = JSON.parse(raw) as Partial<HouseState>;
    return { ...INITIAL_HOUSE_STATE, ...parsed };
  } catch {
    return INITIAL_HOUSE_STATE;
  }
}

export function InteractiveHouseView({
  onOpenChat,
  onNotebookClick,
  chatRoomTarget = null,
  sophiaMode = 'idle',
  sophiaStatusText,
  compact = false,
  onExpand,
  topBarLeft,
  apiHealthResults = [],
  apiHealthTesting = false,
  onRetestApis,
  primaryKey = null,
}: InteractiveHouseViewProps) {
  const [house, setHouse] = useState<HouseState>(() => loadHouseState());
  const [activeRoom, setActiveRoom] = useState<RoomId>(() =>
    compact ? 'office' : 'overview'
  );
  const [selectedId, setSelectedId] = useState<HouseObjectId | null>('game_tv');
  const [hoveredId, setHoveredId] = useState<HouseObjectId | null>(null);
  const [hoveredApi, setHoveredApi] = useState<ApiHealthResult | null>(null);
  const [selectedApi, setSelectedApi] = useState<ApiHealthResult | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(SOUND_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [routineEnabled, setRoutineEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(ROUTINE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  // Live soph_I.A character state (100% local JS, 0 tokens)
  const initialPos =
    sophiaMode === 'chatting'
      ? { x: OFFICE_CHAT_SPOT.x, y: OFFICE_CHAT_SPOT.y }
      : sophiaMode === 'working'
        ? { x: OFFICE_WORK_DESKS[0].x, y: OFFICE_WORK_DESKS[0].y }
        : { x: HOUSE_WAYPOINTS[0].x, y: HOUSE_WAYPOINTS[0].y };

  const [sophiaPos, setSophiaPos] = useState<{ x: number; y: number }>(initialPos);
  const [sophiaPose, setSophiaPose] = useState<SophiaPose>(
    sophiaMode === 'working' ? 'sitting' : 'standing'
  );
  const [sophiaFacing, setSophiaFacing] = useState<'left' | 'right'>(
    sophiaMode === 'idle' ? HOUSE_WAYPOINTS[0].facing : 'left'
  );
  const [sophiaLabel, setSophiaLabel] = useState<string>(
    sophiaMode === 'chatting'
      ? OFFICE_CHAT_SPOT.label
      : sophiaMode === 'working'
        ? sophiaStatusText?.trim() || 'trabalhando...'
        : HOUSE_WAYPOINTS[0].label
  );
  const [walkingPhase, setWalkingPhase] = useState<number>(0);
  const [teleportFlash, setTeleportFlash] = useState<number>(0);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const initialRoom: RoomId = compact ? 'office' : 'overview';
  const [cameraVb, setCameraVb] = useState<ViewBoxRect>(() =>
    parseViewBox(getRoomViewBoxString(initialRoom))
  );
  const [isPanning, setIsPanning] = useState(false);
  const cameraVbRef = useRef<ViewBoxRect>(cameraVb);
  cameraVbRef.current = cameraVb;
  const panStateRef = useRef<{
    startX: number;
    startY: number;
    startVb: ViewBoxRect;
    unitsPerPx: number;
  } | null>(null);

  const sophiaPosRef = useRef(initialPos);
  const prevModeRef = useRef<SophiaMode>(sophiaMode);
  const prevChatTargetRef = useRef<NotebookRoomTarget | null>(chatRoomTarget);
  const deskIndexRef = useRef<number>(0);
  const currentWpRef = useRef<SophiaWaypoint | null>(null);
  const rafRef = useRef<number | null>(null);
  const flashRafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(house));
    } catch {
      // ignore storage errors
    }
  }, [house]);

  useEffect(() => {
    try {
      localStorage.setItem(SOUND_KEY, String(soundEnabled));
    } catch {
      // ignore storage errors
    }
  }, [soundEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(ROUTINE_KEY, String(routineEnabled));
    } catch {
      // ignore storage errors
    }
  }, [routineEnabled]);

  // Keep working label synced with live NDJSON stream without re-teleporting
  useEffect(() => {
    if (sophiaMode === 'working') {
      setSophiaLabel(sophiaStatusText?.trim() || 'trabalhando...');
    }
  }, [sophiaMode, sophiaStatusText]);

  // Autonomous zero-token routine, office chat teleport, and working desk controller
  useEffect(() => {
    let cancelled = false;

    const clearMotion = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const triggerFlash = () => {
      if (flashRafRef.current !== null) {
        cancelAnimationFrame(flashRafRef.current);
      }
      const start = performance.now();
      const duration = 680;
      setTeleportFlash(1);
      const tickFlash = (now: number) => {
        if (cancelled) return;
        const t = (now - start) / duration;
        if (t >= 1) {
          setTeleportFlash(0);
          flashRafRef.current = null;
          return;
        }
        setTeleportFlash(1 - t);
        flashRafRef.current = requestAnimationFrame(tickFlash);
      };
      flashRafRef.current = requestAnimationFrame(tickFlash);
    };

    const finishActiveWaypoint = () => {
      const wp = currentWpRef.current;
      if (wp) {
        currentWpRef.current = null;
        setHouse((prev) => cleanupWaypointState(wp, prev));
      }
    };

    clearMotion();

    if (sophiaMode === 'chatting') {
      finishActiveWaypoint();
      const targetChanged =
        prevModeRef.current !== 'chatting' ||
        prevChatTargetRef.current !== chatRoomTarget;
      if (targetChanged) {
        triggerFlash();
      }
      prevModeRef.current = 'chatting';
      prevChatTargetRef.current = chatRoomTarget;
      const targetSpot = chatRoomTarget
        ? NOTEBOOK_CHAT_SPOTS[chatRoomTarget]
        : OFFICE_CHAT_SPOT;
      const spot = { x: targetSpot.x, y: targetSpot.y };
      sophiaPosRef.current = spot;
      setSophiaPos(spot);
      setSophiaPose(targetSpot.pose);
      setSophiaFacing(targetSpot.facing);
      setSophiaLabel(targetSpot.label);
      setWalkingPhase(0);
      return () => {
        cancelled = true;
        clearMotion();
      };
    }

    if (sophiaMode === 'working') {
      finishActiveWaypoint();
      if (prevModeRef.current !== 'working') {
        deskIndexRef.current = (deskIndexRef.current + 1) % OFFICE_WORK_DESKS.length;
        triggerFlash();
      }
      prevModeRef.current = 'working';
      const desk = OFFICE_WORK_DESKS[deskIndexRef.current];
      const spot = { x: desk.x, y: desk.y };
      sophiaPosRef.current = spot;
      setSophiaPos(spot);
      setSophiaPose('sitting');
      setSophiaFacing(desk.facing);
      setSophiaLabel(sophiaStatusText?.trim() || 'trabalhando...');
      setHouse((prev) => ({
        ...prev,
        officeDesksNorthOn: desk.island === 'north' ? true : prev.officeDesksNorthOn,
        officeDesksSouthOn: desk.island === 'south' ? true : prev.officeDesksSouthOn,
      }));

      const animateTyping = (now: number) => {
        if (cancelled) return;
        setWalkingPhase((now / 720) % 1);
        rafRef.current = requestAnimationFrame(animateTyping);
      };
      rafRef.current = requestAnimationFrame(animateTyping);

      return () => {
        cancelled = true;
        clearMotion();
      };
    }

    // Idle mode: autonomous house routine (0 tokens)
    const returningFromOffice = prevModeRef.current !== 'idle';
    prevModeRef.current = 'idle';

    if (returningFromOffice) {
      const entryWp =
        HOUSE_WAYPOINTS[Math.floor(Math.random() * HOUSE_WAYPOINTS.length)];
      const spot = { x: entryWp.x, y: entryWp.y };
      sophiaPosRef.current = spot;
      setSophiaPos(spot);
      setSophiaPose(entryWp.pose);
      setSophiaFacing(entryWp.facing);
      setSophiaLabel(entryWp.label);
      triggerFlash();
    }

    if (!routineEnabled) {
      setSophiaPose('standing');
      setSophiaLabel('rotina pausada');
      setWalkingPhase(0);
      return () => {
        cancelled = true;
        clearMotion();
      };
    }

    const startNextWaypoint = () => {
      if (cancelled) return;
      const lastId = currentWpRef.current?.id;
      const candidates = HOUSE_WAYPOINTS.filter((w) => w.id !== lastId);
      const wp = candidates[Math.floor(Math.random() * candidates.length)];

      const startPos = { ...sophiaPosRef.current };
      const dx = wp.x - startPos.x;
      const dy = wp.y - startPos.y;
      const dist = Math.hypot(dx, dy);
      const walkDuration = Math.min(2600, Math.max(1250, dist * 190));
      const roomLabel =
        ROOM_DEFINITIONS.find((r) => r.id === wp.room)?.label || 'casa';

      setSophiaPose('walking');
      setSophiaFacing(dx >= 0 ? 'right' : 'left');
      setSophiaLabel(`indo · ${roomLabel}`);

      const walkStart = performance.now();
      const tickWalk = (now: number) => {
        if (cancelled) return;
        const rawT = Math.min(1, (now - walkStart) / walkDuration);
        const eased =
          rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
        const nextPos = {
          x: startPos.x + dx * eased,
          y: startPos.y + dy * eased,
        };
        sophiaPosRef.current = nextPos;
        setSophiaPos(nextPos);
        setWalkingPhase(((now - walkStart) / 480) % 1);

        if (rawT < 1) {
          rafRef.current = requestAnimationFrame(tickWalk);
          return;
        }

        // Arrived at waypoint: interact locally with object
        currentWpRef.current = wp;
        setSophiaPose(wp.pose);
        setSophiaFacing(wp.facing);
        setSophiaLabel(wp.label);
        if (wp.applyState) {
          setHouse((prev) => wp.applyState!(prev));
        }

        if (wp.pose === 'interacting') {
          const interactStart = performance.now();
          const tickInteract = (tNow: number) => {
            if (cancelled) return;
            setWalkingPhase(((tNow - interactStart) / 900) % 1);
            rafRef.current = requestAnimationFrame(tickInteract);
          };
          rafRef.current = requestAnimationFrame(tickInteract);
        } else {
          setWalkingPhase(0);
        }

        timerRef.current = setTimeout(() => {
          if (cancelled) return;
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          finishActiveWaypoint();
          startNextWaypoint();
        }, wp.durationMs);
      };

      rafRef.current = requestAnimationFrame(tickWalk);
    };

    // Short calm pause before picking first destination
    timerRef.current = setTimeout(() => {
      if (!cancelled) startNextWaypoint();
    }, returningFromOffice ? 1200 : 450);

    return () => {
      cancelled = true;
      clearMotion();
      if (flashRafRef.current !== null) {
        cancelAnimationFrame(flashRafRef.current);
        flashRafRef.current = null;
      }
    };
  }, [sophiaMode, routineEnabled, chatRoomTarget]);

  const useObject = (id: HouseObjectId) => {
    const meta = HOUSE_OBJECT_MAP[id];
    setSelectedId(id);

    if ((id === 'bedroom_laptop' || id === 'office_exec_desk') && onNotebookClick) {
      const targetRoom: NotebookRoomTarget =
        id === 'bedroom_laptop' ? 'bedroom' : 'office';
      setHouse((prev) => ({
        ...prev,
        laptopOn: id === 'bedroom_laptop' ? true : prev.laptopOn,
        officeExecOn: id === 'office_exec_desk' ? true : prev.officeExecOn,
      }));
      playObjectSound('click', soundEnabled);
      onNotebookClick(targetRoom);
      return;
    }

    setHouse((prev) => meta.toggle(prev));
    playObjectSound(meta.soundType, soundEnabled);
  };

  const resetHouse = () => {
    setHouse(INITIAL_HOUSE_STATE);
    setActiveRoom('overview');
    setSelectedId('game_tv');
    setCameraVb(parseViewBox(OVERVIEW_VIEWBOX));
    playObjectSound('click', soundEnabled);
  };

  const effectiveRoom: RoomId = compact ? 'office' : activeRoom;
  const defaultRoomVbString = getRoomViewBoxString(effectiveRoom);
  const defaultRoomRect = parseViewBox(defaultRoomVbString);

  // Sync camera viewBox whenever the user switches room tabs or enters compact mode
  useEffect(() => {
    setCameraVb(parseViewBox(getRoomViewBoxString(effectiveRoom)));
  }, [effectiveRoom]);

  // Smooth cursor-anchored zoom with mouse wheel (non-passive so page never scrolls)
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const cur = cameraVbRef.current;
      const clampedDelta = Math.max(-180, Math.min(180, e.deltaY));
      const factor = Math.exp(clampedDelta * 0.00145);

      const nextW = Math.max(MIN_VIEW_W, Math.min(MAX_VIEW_W, cur.w * factor));
      const ratio = nextW / cur.w;
      const nextH = cur.h * ratio;

      let px = cur.x + cur.w / 2;
      let py = cur.y + cur.h / 2;
      const ctm = svgEl.getScreenCTM();
      if (ctm) {
        const pt = svgEl.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const svgPt = pt.matrixTransform(ctm.inverse());
        px = svgPt.x;
        py = svgPt.y;
      }

      const nextVb = clampCamera({
        x: px - (px - cur.x) * ratio,
        y: py - (py - cur.y) * ratio,
        w: nextW,
        h: nextH,
      });
      setCameraVb(nextVb);
    };

    svgEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => svgEl.removeEventListener('wheel', handleWheel);
  }, []);

  // Right-click drag panning listeners on window so dragging stays locked past SVG edges
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const pan = panStateRef.current;
      if (!pan) return;
      const dxSvg = (e.clientX - pan.startX) * pan.unitsPerPx;
      const dySvg = (e.clientY - pan.startY) * pan.unitsPerPx;
      setCameraVb(
        clampCamera({
          x: pan.startVb.x - dxSvg,
          y: pan.startVb.y - dySvg,
          w: pan.startVb.w,
          h: pan.startVb.h,
        })
      );
    };

    const stopPan = () => {
      if (!panStateRef.current) return;
      panStateRef.current = null;
      setIsPanning(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', stopPan);
    window.addEventListener('blur', stopPan);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', stopPan);
      window.removeEventListener('blur', stopPan);
    };
  }, []);

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 2) return;
    e.preventDefault();
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const cur = cameraVbRef.current;
    const scale = Math.min(rect.width / cur.w, rect.height / cur.h) || 1;
    panStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startVb: cur,
      unitsPerPx: 1 / scale,
    };
    setIsPanning(true);
  };

  const activeViewBox = `${cameraVb.x.toFixed(1)} ${cameraVb.y.toFixed(1)} ${cameraVb.w.toFixed(1)} ${cameraVb.h.toFixed(1)}`;
  const isCameraMoved =
    Math.abs(cameraVb.w - defaultRoomRect.w) > 8 ||
    Math.abs(cameraVb.x - defaultRoomRect.x) > 8 ||
    Math.abs(cameraVb.y - defaultRoomRect.y) > 8;
  const zoomPercent = Math.round((OVERVIEW_RECT.w / cameraVb.w) * 100);

  const hoveredMeta = hoveredId ? HOUSE_OBJECT_MAP[hoveredId] : null;

  const wrapObj = (id: HouseObjectId, children: ReactNode) => {
    const isSel = selectedId === id;
    const isHov = hoveredId === id;
    const meta = HOUSE_OBJECT_MAP[id];
    return (
      <g
        role="button"
        tabIndex={0}
        aria-label={`${meta.name} — ${meta.getStatusLabel(house)}. Clique para ${meta.getActionLabel(house).toLowerCase()}.`}
        onClick={(e) => {
          e.stopPropagation();
          useObject(id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            useObject(id);
          }
        }}
        onMouseEnter={() => setHoveredId(id)}
        onMouseLeave={() => setHoveredId((prev) => (prev === id ? null : prev))}
        className="cursor-pointer outline-none"
        style={{
          filter: isHov
            ? 'brightness(1.16) drop-shadow(0 0 6px rgba(255,214,130,0.45))'
            : isSel
              ? 'brightness(1.07) drop-shadow(0 0 4px rgba(96,165,250,0.45))'
              : undefined,
          transition: 'filter 140ms ease',
        }}
      >
        <title>
          {id === 'bedroom_laptop'
            ? `${meta.name} — Clique para chamar a soph_I.A no quarto e abrir o chat`
            : id === 'office_exec_desk'
              ? `${meta.name} — Clique para chamar a soph_I.A na sala da diretoria e abrir o chat`
              : `${meta.name} (${meta.getStatusLabel(house)}) — Clique para ${meta.getActionLabel(house).toLowerCase()}`}
        </title>
        {children}
      </g>
    );
  };

  // Screen helpers for isometric panels
  const wallH = 2.6;
  const gameTvScreenColors = ['#181c26', '#2563eb', '#10b981', '#ec4899'];
  const livingTvScreenColors = ['#181c26', '#1e3a8a', '#7c3aed', '#0284c7'];

  const primaryHealth = primaryKey
    ? apiHealthResults.find((r) => r.id === primaryKey.id)
    : undefined;
  const primaryIsOffline = Boolean(primaryKey && primaryHealth?.status === 'error');
  const primaryNameRaw = primaryKey?.keyName?.trim() || '';
  const primaryDisplayName = primaryNameRaw
    ? primaryNameRaw.length > 20
      ? `${primaryNameRaw.slice(0, 19)}…`
      : primaryNameRaw
    : 'soph_I.A';
  const primaryDisplayLabel =
    primaryKey && !primaryHealth && apiHealthTesting
      ? 'testando…'
      : sophiaLabel;

  // All working APIs except the primary one (which IS the main character)
  const secondaryOnlineApis = apiHealthResults.filter(
    (r) => r.status === 'online' && r.id !== primaryKey?.id
  );
  // Every failed API — INCLUDING primary if offline — goes to the cemetery (empty plot) as a cross
  const failedApis = apiHealthResults.filter((r) => r.status === 'error');
  const onlineCount = apiHealthResults.filter((r) => r.status === 'online').length;
  const crossCoords = computePlotCrossCoords(failedApis.length);
  const crossItems = failedApis
    .map((api, idx) => ({ api, pos: crossCoords[idx] }))
    .filter((item) => Boolean(item.pos))
    .sort((a, b) => a.pos.x + a.pos.y - (b.pos.x + b.pos.y));
  const activeApiCard = selectedApi || hoveredApi;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#11151d] text-slate-100">
      {/* Compact Live Office Header OR Full Room Focus & Actions Toolbar */}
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
              title="Expandir casa e escritório"
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10 whitespace-nowrap"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Expandir</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#141923] px-5">
          <div className="flex items-center gap-2 min-w-0">
            {topBarLeft}
          </div>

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
              onClick={() => setSoundEnabled((v) => !v)}
              title={soundEnabled ? 'Desativar som' : 'Ativar som'}
              aria-label={soundEnabled ? 'Desativar som' : 'Ativar som'}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white shrink-0"
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={resetHouse}
              title="Reiniciar todos os objetos da casa"
              aria-label="Reiniciar casa"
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

      {/* Main Isometric Cutaway Canvas */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={activeViewBox}
          className={`h-full w-full select-none ${isPanning ? 'cursor-grabbing' : ''}`}
          preserveAspectRatio="xMidYMid meet"
          onClick={() => {
            setSelectedId(null);
            setSelectedApi(null);
          }}
          onMouseDown={handleSvgMouseDown}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            background:
              'radial-gradient(ellipse at 52% 48%, #1a2130 0%, #11151d 68%, #0d1017 100%)',
          }}
        >
          <defs>
            <radialGradient id="lampGlowWarm" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffd166" stopOpacity="0.6" />
              <stop offset="55%" stopColor="#ffb703" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#ffb703" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="rgbGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
              <stop offset="55%" stopColor="#a855f7" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#a855f7" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="fireGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ff9f1c" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#ff5400" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="glassGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#a5d8ee" stopOpacity="0.34" />
              <stop offset="50%" stopColor="#6ab4d6" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#c4ecfb" stopOpacity="0.3" />
            </linearGradient>
          </defs>

          {/* Subtle ambient floor shadow beneath diorama */}
          <polygon
            points={pts([
              [0, 10, -0.45],
              [24, 10, -0.45],
              [24, 0, -0.45],
              [0, 0, -0.45],
            ])}
            fill="#090c12"
            opacity="0.7"
            transform="translate(0, 10)"
          />

          {/* Base Slab thickness */}
          <IsoBox
            x={0}
            y={0}
            z={-0.36}
            w={24}
            d={10}
            h={0.36}
            top="#343846"
            left="#232734"
            right="#181b25"
            stroke="rgba(10,12,18,0.5)"
            strokeWidth={0.8}
          />

          {/* Room Floors */}
          {/* Sala de jogos (0..5, 0..5) */}
          <IsoQuad points={[[0, 0], [5, 0], [5, 5], [0, 5]]} fill="#353948" stroke="#282c38" strokeWidth={0.8} />
          {/* Sala (5..10, 0..5) */}
          <IsoQuad points={[[5, 0], [10, 0], [10, 5], [5, 5]]} fill="#3a3e4f" stroke="#282c38" strokeWidth={0.8} />
          {/* Cozinha (10..15, 0..5) */}
          <IsoQuad points={[[10, 0], [15, 0], [15, 5], [10, 5]]} fill="#313949" stroke="#262d3b" strokeWidth={0.8} />
          {/* Subtle kitchen tile seams */}
          {[11, 12, 13, 14].map((kx) => (
            <line
              key={`kline-x-${kx}`}
              x1={iso(kx, 0).x}
              y1={iso(kx, 0).y}
              x2={iso(kx, 5).x}
              y2={iso(kx, 5).y}
              stroke="rgba(255,255,255,0.06)"
              strokeWidth={0.7}
            />
          ))}
          {[1, 2, 3, 4].map((ky) => (
            <line
              key={`kline-y-${ky}`}
              x1={iso(10, ky).x}
              y1={iso(10, ky).y}
              x2={iso(15, ky).x}
              y2={iso(15, ky).y}
              stroke="rgba(255,255,255,0.06)"
              strokeWidth={0.7}
            />
          ))}
          {/* Quarto (0..5, 5..10) */}
          <IsoQuad points={[[0, 5], [5, 5], [5, 10], [0, 10]]} fill="#3c3747" stroke="#282433" strokeWidth={0.8} />
          {/* Banheiro (5..10, 5..10) */}
          <IsoQuad points={[[5, 5], [10, 5], [10, 10], [5, 10]]} fill="#374559" stroke="#273242" strokeWidth={0.8} />
          {[6, 7, 8, 9].map((bx) => (
            <line
              key={`bline-x-${bx}`}
              x1={iso(bx, 5).x}
              y1={iso(bx, 5).y}
              x2={iso(bx, 10).x}
              y2={iso(bx, 10).y}
              stroke="rgba(186,230,253,0.12)"
              strokeWidth={0.7}
            />
          ))}
          {[6, 7, 8, 9].map((by) => (
            <line
              key={`bline-y-${by}`}
              x1={iso(5, by).x}
              y1={iso(5, by).y}
              x2={iso(10, by).x}
              y2={iso(10, by).y}
              stroke="rgba(186,230,253,0.12)"
              strokeWidth={0.7}
            />
          ))}
          {/* Varanda wooden deck (10..15, 5..10) */}
          <IsoQuad points={[[10, 5], [15, 5], [15, 10], [10, 10]]} fill="#6e4e35" stroke="#4a3322" strokeWidth={0.9} />
          {[5.625, 6.25, 6.875, 7.5, 8.125, 8.75, 9.375].map((vy, idx) => (
            <line
              key={`plank-${idx}`}
              x1={iso(10, vy).x}
              y1={iso(10, vy).y}
              x2={iso(15, vy).x}
              y2={iso(15, vy).y}
              stroke={idx % 2 === 0 ? 'rgba(40,22,12,0.38)' : 'rgba(255,215,175,0.08)'}
              strokeWidth={1}
            />
          ))}

          {/* Escritório large open-plan floor (15..24, 0..10) */}
          <IsoQuad points={[[15, 0], [24, 0], [24, 10], [15, 10]]} fill="#313645" stroke="#232836" strokeWidth={0.9} />
          {[17, 19, 21, 23].map((ox) => (
            <line
              key={`oline-x-${ox}`}
              x1={iso(ox, 0).x}
              y1={iso(ox, 0).y}
              x2={iso(ox, 10).x}
              y2={iso(ox, 10).y}
              stroke="rgba(255,255,255,0.045)"
              strokeWidth={0.75}
            />
          ))}
          {[2, 4, 6, 8].map((oy) => (
            <line
              key={`oline-y-${oy}`}
              x1={iso(15, oy).x}
              y1={iso(15, oy).y}
              x2={iso(24, oy).x}
              y2={iso(24, oy).y}
              stroke="rgba(255,255,255,0.045)"
              strokeWidth={0.75}
            />
          ))}
          {/* Subtle executive corner carpet inside glass office */}
          <IsoQuad points={[[15.7, 6.0, 0.014], [19.5, 6.0, 0.014], [19.5, 9.2, 0.014], [15.7, 9.2, 0.014]]} fill="#3d4356" stroke="#4f5870" strokeWidth={0.8} />
          {/* Coffee lounge rug */}
          <IsoQuad points={[[20.2, 1.45, 0.014], [23.8, 1.45, 0.014], [23.8, 3.3, 0.014], [20.2, 3.3, 0.014]]} fill="#364152" stroke="#4a5870" strokeWidth={0.7} />

          {/* Grounded isometric room labels along front edges */}
          {[
            { label: 'SALA DE JOGOS', x: 0.4, y: 4.65, color: '#ffb4a0' },
            { label: 'SALA', x: 5.5, y: 4.65, color: '#f9a8a4' },
            { label: 'COZINHA', x: 10.5, y: 4.65, color: '#9cd0ff' },
            { label: 'QUARTO', x: 0.6, y: 9.65, color: '#f4a8b0' },
            { label: 'BANHEIRO', x: 5.5, y: 9.65, color: '#a8dcf5' },
            { label: 'VARANDA', x: 10.6, y: 9.65, color: '#b4e8dc' },
            { label: 'ESCRITÓRIO', x: 16.4, y: 9.65, color: '#9fd0ff' },
          ].map((lbl) => {
            const p = iso(lbl.x, lbl.y, 0.02);
            return (
              <text
                key={lbl.label}
                x={p.x}
                y={p.y}
                fill={lbl.color}
                fontSize={10}
                fontWeight={700}
                letterSpacing={1.4}
                opacity={0.78}
                transform={`skewY(26.5) translate(0, ${-Math.tan((26.5 * Math.PI) / 180) * p.x})`}
                style={{ pointerEvents: 'none' }}
              >
                {lbl.label}
              </text>
            );
          })}

          {/* === BACK WALLS === */}
          {/* x = 0 wall (facing +x, left back side): coral/peach + dusty rose */}
          {/* Sala de jogos section (y: 0..5) */}
          <IsoQuad points={[[0, 0, 0], [0, 5, 0], [0, 5, wallH], [0, 0, wallH]]} fill="#ff8b6b" />
          {/* Quarto section (y: 5..10) */}
          <IsoQuad points={[[0, 5, 0], [0, 10, 0], [0, 10, wallH], [0, 5, wallH]]} fill="#e46f76" />
          {/* Wall thickness cap along x=0 */}
          <IsoQuad points={[[-0.2, 0, wallH], [0, 0, wallH], [0, 10, wallH], [-0.2, 10, wallH]]} fill="#ffc2b0" />
          <IsoQuad points={[[-0.2, 10, 0], [0, 10, 0], [0, 10, wallH], [-0.2, 10, wallH]]} fill="#b54b54" />

          {/* y = 0 wall (facing +y, right back side): coral-rose -> sky blue */}
          {/* Sala de jogos back-right (x: 0..5) */}
          <IsoQuad points={[[0, 0, 0], [5, 0, 0], [5, 0, wallH], [0, 0, wallH]]} fill="#f2746d" />
          {/* Sala back wall (x: 5..10) */}
          <IsoQuad points={[[5, 0, 0], [10, 0, 0], [10, 0, wallH], [5, 0, wallH]]} fill="#e96f75" />
          {/* Cozinha back wall (x: 10..15) */}
          <IsoQuad points={[[10, 0, 0], [15, 0, 0], [15, 0, wallH], [10, 0, wallH]]} fill="#5c97d8" />
          {/* Escritório back wall (x: 15..20 blue, x: 20..24 coral-rose matching reference image) */}
          <IsoQuad points={[[15, 0, 0], [20, 0, 0], [20, 0, wallH], [15, 0, wallH]]} fill="#4d85c6" />
          <IsoQuad points={[[20, 0, 0], [24, 0, 0], [24, 0, wallH], [20, 0, wallH]]} fill="#e56c75" />
          {/* Wall thickness cap along y=0 */}
          <IsoQuad points={[[-0.2, -0.2, wallH], [24, -0.2, wallH], [24, 0, wallH], [-0.2, 0, wallH]]} fill="#dce8f8" />
          <IsoQuad points={[[24, -0.2, 0], [24, 0, 0], [24, 0, wallH], [24, -0.2, wallH]]} fill="#b54b54" />

          {/* Office panoramic windows on y=0 (x: 15.6..19.4) */}
          <IsoQuad points={[[15.6, 0.03, 0.95], [19.4, 0.03, 0.95], [19.4, 0.03, 2.22], [15.6, 0.03, 2.22]]} fill="#90d5f5" opacity={0.42} stroke="#f8fafc" strokeWidth={1.6} />
          <line x1={iso(16.86, 0.04, 0.95).x} y1={iso(16.86, 0.04, 0.95).y} x2={iso(16.86, 0.04, 2.22).x} y2={iso(16.86, 0.04, 2.22).y} stroke="#f8fafc" strokeWidth={1.3} />
          <line x1={iso(18.13, 0.04, 0.95).x} y1={iso(18.13, 0.04, 0.95).y} x2={iso(18.13, 0.04, 2.22).x} y2={iso(18.13, 0.04, 2.22).y} stroke="#f8fafc" strokeWidth={1.3} />
          <line x1={iso(15.6, 0.04, 1.58).x} y1={iso(15.6, 0.04, 1.58).y} x2={iso(19.4, 0.04, 1.58).x} y2={iso(19.4, 0.04, 1.58).y} stroke="#f8fafc" strokeWidth={1.1} />

          {/* Decorative framed posters on back walls (like reference image) */}
          {/* Gaming poster */}
          <IsoQuad points={[[0.03, 1.0, 1.15], [0.03, 1.85, 1.15], [0.03, 1.85, 2.05], [0.03, 1.0, 2.05]]} fill="#f1f5f9" stroke="#cbd5e1" strokeWidth={0.8} />
          <IsoQuad points={[[0.04, 1.12, 1.27], [0.04, 1.73, 1.27], [0.04, 1.73, 1.93], [0.04, 1.12, 1.93]]} fill="#93c5fd" />
          {/* Bedroom window on x=0 wall */}
          <IsoQuad points={[[0.03, 6.2, 1.05], [0.03, 8.2, 1.05], [0.03, 8.2, 2.15], [0.03, 6.2, 2.15]]} fill="#8ecae6" opacity={0.45} stroke="#f8fafc" strokeWidth={1.6} />
          <line x1={iso(0.04, 7.2, 1.05).x} y1={iso(0.04, 7.2, 1.05).y} x2={iso(0.04, 7.2, 2.15).x} y2={iso(0.04, 7.2, 2.15).y} stroke="#f8fafc" strokeWidth={1.2} />
          <line x1={iso(0.04, 6.2, 1.6).x} y1={iso(0.04, 6.2, 1.6).y} x2={iso(0.04, 8.2, 1.6).x} y2={iso(0.04, 8.2, 1.6).y} stroke="#f8fafc" strokeWidth={1.2} />

          {/* Kitchen decorative frame */}
          <IsoQuad points={[[13.4, 0.03, 1.25], [14.3, 0.03, 1.25], [14.3, 0.03, 2.05], [13.4, 0.03, 2.05]]} fill="#eef2f7" stroke="#94a3b8" strokeWidth={0.8} />
          <IsoQuad points={[[13.52, 0.04, 1.37], [14.18, 0.04, 1.37], [14.18, 0.04, 1.93], [13.52, 0.04, 1.93]]} fill="#e59138" opacity={0.85} />

          {/* Subtle baseboard lines */}
          <line x1={iso(0, 0).x} y1={iso(0, 0).y} x2={iso(0, 10).x} y2={iso(0, 10).y} stroke="rgba(255,255,255,0.22)" strokeWidth={1.4} />
          <line x1={iso(0, 0).x} y1={iso(0, 0).y} x2={iso(24, 0).x} y2={iso(24, 0).y} stroke="rgba(255,255,255,0.22)" strokeWidth={1.4} />

          {/* Low architectural divider walls between back rooms */}
          <IsoBox x={4.92} y={0} z={0} w={0.14} d={3.2} h={0.55} top="#cbd5e1" left="#64748b" right="#475569" />
          <IsoBox x={9.92} y={0} z={0} w={0.14} d={3.0} h={1.85} top="#d9e3f0" left="#8fa4be" right="#5c97d8" />

          {/* ==================== 1. SALA DE JOGOS (0..5, 0..5) ==================== */}
          {/* Blue gaming rug */}
          <IsoQuad points={[[1.0, 1.1, 0.015], [4.4, 1.1, 0.015], [4.4, 4.1, 0.015], [1.0, 4.1, 0.015]]} fill="#2e5db3" stroke="#1e40af" strokeWidth={0.8} />

          {/* Wall-mounted / Stand Gaming TV + Console */}
          {wrapObj(
            'game_tv',
            <g>
              <IsoBox x={1.6} y={0.15} z={0} w={2.1} d={0.62} h={0.58} top="#e89a45" left="#c77624" right="#a55f19" />
              {/* Console tower */}
              <IsoBox x={3.85} y={0.22} z={0} w={0.32} d={0.5} h={0.72} top="#475569" left="#2d3340" right="#1e222b" />
              {/* TV frame */}
              <IsoBox x={1.55} y={0.18} z={0.72} w={2.2} d={0.14} h={1.25} top="#334155" left="#1b202b" right="#11151d" />
              {/* TV screen */}
              <IsoQuad
                points={[[1.65, 0.33, 0.8], [3.65, 0.33, 0.8], [3.65, 0.33, 1.88], [1.65, 0.33, 1.88]]}
                fill={gameTvScreenColors[house.gameTvChannel]}
              />
              {house.gameTvChannel > 0 && (
                <>
                  {/* Game graphics on screen */}
                  <IsoQuad
                    points={[[1.85, 0.34, 1.0], [2.45, 0.34, 1.0], [2.45, 0.34, 1.24], [1.85, 0.34, 1.24]]}
                    fill="#f8fafc"
                    opacity={0.88}
                  />
                  <IsoQuad
                    points={[[2.7, 0.34, 1.32], [3.35, 0.34, 1.32], [3.35, 0.34, 1.56], [2.7, 0.34, 1.56]]}
                    fill="#fbbf24"
                    opacity={0.92}
                  />
                  <circle cx={iso(2.9, 0.35, 1.05).x} cy={iso(2.9, 0.35, 1.05).y} r={3.5} fill="#34d399" />
                  <ellipse
                    cx={iso(2.65, 0.45, 1.25).x}
                    cy={iso(2.65, 0.45, 1.25).y}
                    rx={52}
                    ry={32}
                    fill={gameTvScreenColors[house.gameTvChannel]}
                    opacity={0.14}
                  />
                </>
              )}
              {/* Stand status LED */}
              <circle
                cx={iso(4.02, 0.72, 0.56).x}
                cy={iso(4.02, 0.72, 0.56).y}
                r={2.2}
                fill={house.gameTvChannel > 0 ? '#38bdf8' : '#475569'}
              />
            </g>
          )}

          {/* Beanbags on gaming rug */}
          {wrapObj(
            'beanbags',
            <g>
              {[
                { bx: 2.0, by: 2.3 },
                { bx: 3.15, by: 2.35 },
              ].map((b, i) => {
                const c = iso(b.bx, b.by, 0.25);
                return (
                  <g key={`bag-${i}`}>
                    <ellipse cx={c.x} cy={c.y + 8} rx={25} ry={13} fill="#d88418" />
                    <ellipse cx={c.x} cy={c.y} rx={24} ry={13} fill="#f4a226" />
                    <ellipse cx={c.x - 4} cy={c.y - 3} rx={12} ry={6} fill="#ffc15e" opacity={0.65} />
                    {house.beanbagsRelax && (
                      <rect
                        x={c.x - 6}
                        y={c.y - 3}
                        width={12}
                        height={6}
                        rx={3}
                        fill="#1e293b"
                        stroke="#94a3b8"
                        strokeWidth={0.7}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* Arcade Cabinet */}
          {wrapObj(
            'arcade',
            <g>
              <IsoBox x={0.22} y={0.55} z={0} w={0.72} d={0.8} h={1.85} top="#3b4254" left="#1d222e" right="#2c3242" />
              {/* Marquee header */}
              <IsoQuad
                points={[[0.95, 0.62, 1.56], [0.95, 1.28, 1.56], [0.95, 1.28, 1.8], [0.95, 0.62, 1.8]]}
                fill={house.arcadeOn ? '#f59e0b' : '#475569'}
              />
              {/* Arcade Screen */}
              <IsoQuad
                points={[[0.95, 0.66, 0.96], [0.95, 1.24, 0.96], [0.95, 1.24, 1.46], [0.95, 0.66, 1.46]]}
                fill={house.arcadeOn ? '#06b6d4' : '#111827'}
              />
              {house.arcadeOn && (
                <>
                  <circle cx={iso(0.96, 0.95, 1.22).x} cy={iso(0.96, 0.95, 1.22).y} r={3.5} fill="#fde047" />
                  <circle cx={iso(0.96, 1.1, 1.1).x} cy={iso(0.96, 1.1, 1.1).y} r={2.5} fill="#f43f5e" />
                </>
              )}
              {/* Control deck */}
              <IsoBox x={0.94} y={0.58} z={0.74} w={0.28} d={0.74} h={0.14} top="#e11d48" left="#9f1239" right="#be123c" />
            </g>
          )}

          {/* Gaming PC Desk with Dual Monitors & RGB */}
          {wrapObj(
            'gaming_pc',
            <g>
              {house.gamingPcOn && (
                <ellipse
                  cx={iso(0.75, 3.0, 0.85).x}
                  cy={iso(0.75, 3.0, 0.85).y}
                  rx={56}
                  ry={34}
                  fill="url(#rgbGlow)"
                />
              )}
              {/* Desk legs & top */}
              <IsoBox x={0.2} y={2.15} z={0} w={0.85} d={1.65} h={0.08} top="#3b4254" left="#232834" right="#191d27" />
              <IsoBox x={0.2} y={2.15} z={0.68} w={0.88} d={1.7} h={0.1} top="#e59138" left="#c77624" right="#a55f19" />
              <IsoBox x={0.22} y={2.2} z={0.08} w={0.12} d={0.12} h={0.6} top="#334155" left="#1e293b" right="#0f172a" />
              <IsoBox x={0.22} y={3.65} z={0.08} w={0.12} d={0.12} h={0.6} top="#334155" left="#1e293b" right="#0f172a" />
              {/* RGB Strip under desk */}
              <line
                x1={iso(1.08, 2.22, 0.67).x}
                y1={iso(1.08, 2.22, 0.67).y}
                x2={iso(1.08, 3.82, 0.67).x}
                y2={iso(1.08, 3.82, 0.67).y}
                stroke={house.gamingPcOn ? '#38bdf8' : '#334155'}
                strokeWidth={house.gamingPcOn ? 2.5 : 1}
              />
              {/* Dual monitors */}
              <IsoBox x={0.35} y={2.28} z={0.9} w={0.08} d={0.66} h={0.5} top="#475569" left="#1e293b" right="#0f172a" />
              <IsoQuad points={[[0.44, 2.33, 0.95], [0.44, 2.89, 0.95], [0.44, 2.89, 1.35], [0.44, 2.33, 1.35]]} fill={house.gamingPcOn ? '#38bdf8' : '#0f172a'} />
              <IsoBox x={0.35} y={3.02} z={0.9} w={0.08} d={0.66} h={0.5} top="#475569" left="#1e293b" right="#0f172a" />
              <IsoQuad points={[[0.44, 3.07, 0.95], [0.44, 3.63, 0.95], [0.44, 3.63, 1.35], [0.44, 3.07, 1.35]]} fill={house.gamingPcOn ? '#a855f7' : '#0f172a'} />
              {/* Keyboard */}
              <IsoBox x={0.68} y={2.65} z={0.78} w={0.22} d={0.62} h={0.03} top={house.gamingPcOn ? '#94a3b8' : '#334155'} left="#1e293b" right="#0f172a" />
              {/* Gaming chair */}
              <IsoBox x={1.22} y={2.75} z={0.36} w={0.52} d={0.52} h={0.09} top="#1f2937" left="#111827" right="#0f172a" />
              <IsoBox x={1.62} y={2.75} z={0.45} w={0.12} d={0.52} h={0.68} top="#ef4444" left="#b91c1c" right="#991b1b" />
            </g>
          )}

          {/* Tall Bookshelf on divider edge */}
          {wrapObj(
            'bookshelf',
            <g>
              <IsoBox x={4.35} y={0.15} z={0} w={0.48} d={1.65} h={1.8} top="#e0903a" left="#c47422" right="#9e5a16" />
              {/* Shelves + colorful books/boxes */}
              {[0.38, 0.82, 1.26].map((sz, i) => (
                <g key={`shelf-${i}`}>
                  <IsoQuad
                    points={[[4.34, 0.28, sz], [4.34, 1.65, sz], [4.34, 1.65, sz + 0.3], [4.34, 0.28, sz + 0.3]]}
                    fill="#3a2818"
                  />
                  <IsoQuad
                    points={[[4.33, 0.35, sz + 0.02], [4.33, 0.65, sz + 0.02], [4.33, 0.65, sz + 0.28], [4.33, 0.35, sz + 0.28]]}
                    fill={i === 1 ? '#60a5fa' : '#f87171'}
                  />
                  <IsoQuad
                    points={[[4.33, 0.7, sz + 0.02], [4.33, 1.05, sz + 0.02], [4.33, 1.05, sz + 0.26], [4.33, 0.7, sz + 0.26]]}
                    fill={i === 2 ? '#34d399' : '#fbbf24'}
                  />
                  <IsoQuad
                    points={[[4.33, 1.12, sz + 0.02], [4.33, 1.48, sz + 0.02], [4.33, 1.48, sz + 0.27], [4.33, 1.12, sz + 0.27]]}
                    fill={i === 0 ? '#a78bfa' : '#f472b6'}
                  />
                </g>
              ))}
              {house.bookshelfOpen && (
                <IsoBox x={3.85} y={0.55} z={0.02} w={0.44} d={0.58} h={0.22} top="#fbbf24" left="#d97706" right="#b45309" />
              )}
            </g>
          )}

          {/* Small decorative plant between games & living */}
          <IsoPlant x={4.55} y={2.5} size={0.82} bloomed={house.plantsWatered} />

          {/* ==================== 2. SALA (5..10, 0..5) ==================== */}
          {/* Cozy Living Rug */}
          <IsoQuad points={[[5.8, 1.35, 0.015], [9.15, 1.35, 0.015], [9.15, 3.85, 0.015], [5.8, 3.85, 0.015]]} fill="#4b5369" stroke="#636d87" strokeWidth={0.8} />

          {/* Wall Clock */}
          {wrapObj(
            'wall_clock',
            <g>
              {(() => {
                const cc = iso(6.2, 0.05, 1.9);
                return (
                  <g>
                    <circle
                      cx={cc.x}
                      cy={cc.y}
                      r={13}
                      fill={house.clockNightMode ? '#1e293b' : '#f8fafc'}
                      stroke="#334155"
                      strokeWidth={2}
                    />
                    <line
                      x1={cc.x}
                      y1={cc.y}
                      x2={house.clockNightMode ? cc.x - 4 : cc.x + 5}
                      y2={house.clockNightMode ? cc.y - 6 : cc.y - 5}
                      stroke={house.clockNightMode ? '#93c5fd' : '#0f172a'}
                      strokeWidth={1.8}
                      strokeLinecap="round"
                    />
                    <line
                      x1={cc.x}
                      y1={cc.y}
                      x2={cc.x + 7}
                      y2={cc.y + 2}
                      stroke="#ef4444"
                      strokeWidth={1.4}
                      strokeLinecap="round"
                    />
                  </g>
                );
              })()}
            </g>
          )}

          {/* Smart TV on Living Room Back Wall */}
          {wrapObj(
            'living_tv',
            <g>
              <IsoBox x={6.85} y={0.18} z={0} w={2.1} d={0.55} h={0.5} top="#e59138" left="#c77624" right="#a55f19" />
              <IsoBox x={6.9} y={0.2} z={0.82} w={2.0} d={0.12} h={1.12} top="#334155" left="#1a1f2a" right="#0f131b" />
              <IsoQuad
                points={[[7.0, 0.33, 0.9], [8.8, 0.33, 0.9], [8.8, 0.33, 1.86], [7.0, 0.33, 1.86]]}
                fill={livingTvScreenColors[house.livingTvChannel]}
              />
              {house.livingTvChannel > 0 && (
                <>
                  <IsoQuad
                    points={[[7.18, 0.34, 1.08], [8.05, 0.34, 1.08], [8.05, 0.34, 1.62], [7.18, 0.34, 1.62]]}
                    fill={house.livingTvChannel === 1 ? '#f97316' : house.livingTvChannel === 2 ? '#e879f9' : '#38bdf8'}
                    opacity={0.78}
                  />
                  <IsoQuad
                    points={[[8.18, 0.34, 1.18], [8.64, 0.34, 1.18], [8.64, 0.34, 1.5], [8.18, 0.34, 1.5]]}
                    fill="#f8fafc"
                    opacity={0.7}
                  />
                </>
              )}
            </g>
          )}

          {/* Floor Lamp */}
          {wrapObj(
            'floor_lamp',
            <g>
              {house.floorLampOn && (
                <ellipse
                  cx={iso(9.35, 0.75, 1.65).x}
                  cy={iso(9.35, 0.75, 1.65).y}
                  rx={56}
                  ry={46}
                  fill="url(#lampGlowWarm)"
                />
              )}
              <IsoBox x={9.2} y={0.6} z={0} w={0.32} d={0.32} h={0.07} top="#475569" left="#334155" right="#1e293b" />
              <line
                x1={iso(9.36, 0.76, 0.07).x}
                y1={iso(9.36, 0.76, 0.07).y}
                x2={iso(9.36, 0.76, 1.52).x}
                y2={iso(9.36, 0.76, 1.52).y}
                stroke="#cbd5e1"
                strokeWidth={3}
              />
              <IsoBox
                x={9.12}
                y={0.52}
                z={1.48}
                w={0.48}
                d={0.48}
                h={0.42}
                top={house.floorLampOn ? '#fff3c4' : '#94a3b8'}
                left={house.floorLampOn ? '#ffd166' : '#64748b'}
                right={house.floorLampOn ? '#f4b441' : '#475569'}
              />
            </g>
          )}

          {/* Coffee Table */}
          {wrapObj(
            'coffee_table',
            <g>
              <IsoBox x={6.85} y={1.55} z={0} w={1.55} d={0.85} h={0.34} top="#f0a24b" left="#c77624" right="#9e5a16" />
              <IsoBox x={7.0} y={1.68} z={0.34} w={0.36} d={0.28} h={0.05} top="#e2e8f0" left="#94a3b8" right="#64748b" />
              {house.coffeeTableServed && (
                <g>
                  <IsoBox x={7.78} y={1.85} z={0.34} w={0.2} d={0.2} h={0.22} top="#7c4a2d" left="#f8fafc" right="#cbd5e1" />
                  <path
                    d={`M ${iso(7.88, 1.95, 0.62).x} ${iso(7.88, 1.95, 0.62).y} q -4 -8 2 -14`}
                    fill="none"
                    stroke="#f1f5f9"
                    strokeWidth={1.6}
                    opacity={0.75}
                    className="animate-pulse"
                  />
                </g>
              )}
            </g>
          )}

          {/* Charcoal Obsidian Sofa (inspired by reference image!) */}
          {wrapObj(
            'sofa',
            <g>
              <IsoBox x={6.15} y={2.75} z={0} w={2.75} d={0.95} h={0.42} top="#2d323e" left="#1e222b" right="#151820" />
              <IsoBox x={6.15} y={3.45} z={0.42} w={2.75} d={0.25} h={0.55} top="#3b4252" left="#232732" right="#181c24" />
              {/* Wooden armrests */}
              <IsoBox x={6.0} y={2.72} z={0} w={0.22} d={1.02} h={0.62} top="#e59138" left="#c47422" right="#9e5a16" />
              <IsoBox x={8.82} y={2.72} z={0} w={0.22} d={1.02} h={0.62} top="#e59138" left="#c47422" right="#9e5a16" />
              {/* Pillows & optional cozy blanket */}
              <IsoBox x={6.32} y={3.02} z={0.42} w={0.48} d={0.35} h={0.28} top={house.sofaCozy ? '#fbbf24' : '#64748b'} left="#d97706" right="#475569" />
              <IsoBox x={8.2} y={3.02} z={0.42} w={0.48} d={0.35} h={0.28} top={house.sofaCozy ? '#fb7185' : '#64748b'} left="#e11d48" right="#475569" />
              {house.sofaCozy && (
                <IsoBox x={7.05} y={2.78} z={0.42} w={0.85} d={0.58} h={0.09} top="#93c5fd" left="#60a5fa" right="#3b82f6" />
              )}
            </g>
          )}

          {/* ==================== 3. COZINHA (10..15, 0..5) ==================== */}
          {/* Mint-teal upper cabinets (matching reference image!) */}
          <IsoBox x={11.2} y={0.1} z={1.45} w={2.0} d={0.48} h={0.78} top="#9ad9ce" left="#7ac5b8" right="#5ca79b" />
          <line x1={iso(12.2, 0.59, 1.45).x} y1={iso(12.2, 0.59, 1.45).y} x2={iso(12.2, 0.59, 2.23).x} y2={iso(12.2, 0.59, 2.23).y} stroke="#437e75" strokeWidth={1.1} />

          {/* Fridge */}
          {wrapObj(
            'fridge',
            <g>
              <IsoBox x={10.22} y={0.18} z={0} w={0.92} d={0.85} h={2.05} top="#f8fafc" left="#e5ebf3" right="#c8d3e2" />
              <line x1={iso(10.22, 1.04, 1.25).x} y1={iso(10.22, 1.04, 1.25).y} x2={iso(11.14, 1.04, 1.25).x} y2={iso(11.14, 1.04, 1.25).y} stroke="#94a3b8" strokeWidth={1.2} />
              {house.fridgeOpen ? (
                <>
                  {/* Glowing open interior */}
                  <IsoQuad points={[[10.3, 1.04, 0.14], [11.06, 1.04, 0.14], [11.06, 1.04, 1.92], [10.3, 1.04, 1.92]]} fill="#fef3c7" stroke="#94a3b8" strokeWidth={0.8} />
                  <IsoQuad points={[[10.32, 1.05, 0.72], [11.04, 1.05, 0.72], [11.04, 1.05, 0.8], [10.32, 1.05, 0.8]]} fill="#93c5fd" />
                  <IsoQuad points={[[10.32, 1.05, 1.32], [11.04, 1.05, 1.32], [11.04, 1.05, 1.4], [10.32, 1.05, 1.4]]} fill="#93c5fd" />
                  {/* Swung-open door */}
                  <IsoBox x={10.12} y={1.04} z={0.12} w={0.14} d={0.78} h={1.85} top="#f8fafc" left="#e2e8f0" right="#cbd5e1" />
                </>
              ) : (
                <>
                  <line x1={iso(10.98, 1.05, 1.35).x} y1={iso(10.98, 1.05, 1.35).y} x2={iso(10.98, 1.05, 1.72).x} y2={iso(10.98, 1.05, 1.72).y} stroke="#64748b" strokeWidth={2} strokeLinecap="round" />
                  <line x1={iso(10.98, 1.05, 0.65).x} y1={iso(10.98, 1.05, 0.65).y} x2={iso(10.98, 1.05, 1.08).x} y2={iso(10.98, 1.05, 1.08).y} stroke="#64748b" strokeWidth={2} strokeLinecap="round" />
                </>
              )}
            </g>
          )}

          {/* Mint base counter */}
          <IsoBox x={11.2} y={0.14} z={0} w={3.45} d={0.82} h={0.78} top="#9ad9ce" left="#7ac5b8" right="#5ca79b" />
          <IsoBox x={11.2} y={0.14} z={0.78} w={3.45} d={0.84} h={0.08} top="#f1f5f9" left="#d9e1eb" right="#bec9d9" />

          {/* Coffee maker */}
          {wrapObj(
            'coffee_maker',
            <g>
              <IsoBox x={11.35} y={0.3} z={0.86} w={0.44} d={0.44} h={0.5} top="#475569" left="#1e293b" right="#0f172a" />
              <IsoBox x={11.46} y={0.54} z={0.88} w={0.22} d={0.22} h={0.24} top="#7c4a2d" left="#e2e8f0" right="#94a3b8" />
              <circle
                cx={iso(11.72, 0.74, 1.24).x}
                cy={iso(11.72, 0.74, 1.24).y}
                r={2.2}
                fill={house.coffeeBrewing ? '#f59e0b' : '#475569'}
              />
              {house.coffeeBrewing && (
                <path
                  d={`M ${iso(11.57, 0.65, 1.42).x} ${iso(11.57, 0.65, 1.42).y} q -4 -10 3 -18`}
                  fill="none"
                  stroke="#f8fafc"
                  strokeWidth={2}
                  opacity={0.82}
                  className="animate-pulse"
                />
              )}
            </g>
          )}

          {/* Microwave */}
          {wrapObj(
            'microwave',
            <g>
              <IsoBox x={11.98} y={0.28} z={0.86} w={0.68} d={0.48} h={0.42} top="#f8fafc" left="#e2e8f0" right="#cbd5e1" />
              <IsoQuad
                points={[[12.06, 0.77, 0.94], [12.48, 0.77, 0.94], [12.48, 0.77, 1.2], [12.06, 0.77, 1.2]]}
                fill={house.microwaveOn ? '#fbbf24' : '#1e293b'}
              />
              {house.microwaveOn && (
                <circle
                  cx={iso(12.28, 0.78, 1.07).x}
                  cy={iso(12.28, 0.78, 1.07).y}
                  r={4.5}
                  fill="#fef08a"
                  opacity={0.75}
                  className="animate-pulse"
                />
              )}
            </g>
          )}

          {/* Stove with burners & pot */}
          {wrapObj(
            'stove',
            <g>
              <IsoBox x={12.82} y={0.22} z={0.86} w={0.86} d={0.62} h={0.05} top="#1f2937" left="#111827" right="#0f172a" />
              {/* Burners */}
              {[
                [13.06, 0.42],
                [13.44, 0.42],
                [13.06, 0.66],
                [13.44, 0.66],
              ].map(([bx, by], i) => {
                const bp = iso(bx, by, 0.92);
                return (
                  <ellipse
                    key={`burner-${i}`}
                    cx={bp.x}
                    cy={bp.y}
                    rx={6}
                    ry={3.2}
                    fill={house.stoveOn ? '#ff6b35' : '#374151'}
                  />
                );
              })}
              {/* Pot on stove */}
              <IsoBox x={12.96} y={0.34} z={0.93} w={0.34} d={0.34} h={0.28} top="#cbd5e1" left="#94a3b8" right="#64748b" />
              {house.stoveOn && (
                <>
                  <ellipse
                    cx={iso(13.2, 0.52, 0.95).x}
                    cy={iso(13.2, 0.52, 0.95).y}
                    rx={26}
                    ry={14}
                    fill="url(#fireGlow)"
                  />
                  <path
                    d={`M ${iso(13.13, 0.51, 1.28).x} ${iso(13.13, 0.51, 1.28).y} q -5 -12 2 -22`}
                    fill="none"
                    stroke="#f8fafc"
                    strokeWidth={2.2}
                    opacity={0.78}
                    className="animate-pulse"
                  />
                </>
              )}
            </g>
          )}

          {/* Kitchen Sink & Faucet */}
          {wrapObj(
            'kitchen_sink',
            <g>
              <IsoQuad points={[[13.86, 0.3, 0.865], [14.48, 0.3, 0.865], [14.48, 0.78, 0.865], [13.86, 0.78, 0.865]]} fill={house.kitchenSinkOn ? '#38bdf8' : '#334155'} stroke="#cbd5e1" strokeWidth={0.9} />
              <line x1={iso(14.17, 0.28, 0.87).x} y1={iso(14.17, 0.28, 0.87).y} x2={iso(14.17, 0.28, 1.24).x} y2={iso(14.17, 0.28, 1.24).y} stroke="#cbd5e1" strokeWidth={2.8} strokeLinecap="round" />
              <line x1={iso(14.17, 0.28, 1.24).x} y1={iso(14.17, 0.28, 1.24).y} x2={iso(14.17, 0.46, 1.18).x} y2={iso(14.17, 0.46, 1.18).y} stroke="#cbd5e1" strokeWidth={2.4} strokeLinecap="round" />
              {house.kitchenSinkOn && (
                <line
                  x1={iso(14.17, 0.46, 1.16).x}
                  y1={iso(14.17, 0.46, 1.16).y}
                  x2={iso(14.17, 0.48, 0.88).x}
                  y2={iso(14.17, 0.48, 0.88).y}
                  stroke="#7dd3fc"
                  strokeWidth={2.6}
                  className="animate-pulse"
                />
              )}
            </g>
          )}

          {/* Kitchen Island */}
          <IsoBox x={11.55} y={2.15} z={0} w={2.15} d={0.92} h={0.82} top="#e59138" left="#c47422" right="#9e5a16" />
          <IsoBox x={11.5} y={2.1} z={0.82} w={2.25} d={1.02} h={0.08} top="#f1f5f9" left="#d5dce6" right="#b9c4d4" />

          {/* ==================== GLASS PARTITION BETWEEN KITCHEN & BALCONY ==================== */}
          {wrapObj(
            'sliding_door',
            <g>
              {/* Fixed glass panel */}
              <IsoQuad points={[[10, 4.98, 0], [12.15, 4.98, 0], [12.15, 4.98, 2.0], [10, 4.98, 2.0]]} fill="url(#glassGrad)" stroke="#b8dbe8" strokeWidth={1.3} />
              {/* Sliding glass door leaf */}
              <IsoQuad
                points={[
                  [house.slidingDoorOpen ? 10.65 : 12.15, 4.92, 0],
                  [house.slidingDoorOpen ? 12.6 : 14.1, 4.92, 0],
                  [house.slidingDoorOpen ? 12.6 : 14.1, 4.92, 2.0],
                  [house.slidingDoorOpen ? 10.65 : 12.15, 4.92, 2.0],
                ]}
                fill="url(#glassGrad)"
                stroke="#e0f2fe"
                strokeWidth={1.6}
              />
              {/* Right fixed frame */}
              <IsoQuad points={[[14.1, 4.98, 0], [15, 4.98, 0], [15, 4.98, 2.0], [14.1, 4.98, 2.0]]} fill="url(#glassGrad)" stroke="#b8dbe8" strokeWidth={1.3} />
              {/* Door handle */}
              <line
                x1={iso(house.slidingDoorOpen ? 12.42 : 12.32, 4.91, 0.82).x}
                y1={iso(house.slidingDoorOpen ? 12.42 : 12.32, 4.91, 0.82).y}
                x2={iso(house.slidingDoorOpen ? 12.42 : 12.32, 4.91, 1.18).x}
                y2={iso(house.slidingDoorOpen ? 12.42 : 12.32, 4.91, 1.18).y}
                stroke="#f8fafc"
                strokeWidth={2.4}
                strokeLinecap="round"
              />
            </g>
          )}

          {/* ==================== 4. QUARTO (0..5, 5..10) ==================== */}
          {/* Warm bedroom rug */}
          <IsoQuad points={[[0.9, 6.2, 0.015], [4.2, 6.2, 0.015], [4.2, 9.1, 0.015], [0.9, 9.1, 0.015]]} fill="#5c495d" stroke="#7d647e" strokeWidth={0.7} />

          {/* Wardrobe against bedroom-back divider */}
          {wrapObj(
            'wardrobe',
            <g>
              <IsoBox x={0.25} y={5.18} z={0} w={1.85} d={0.62} h={1.95} top="#e89a45" left="#c47422" right="#9e5a16" />
              {house.wardrobeOpen ? (
                <>
                  <IsoQuad points={[[0.36, 5.81, 0.14], [1.98, 5.81, 0.14], [1.98, 5.81, 1.82], [0.36, 5.81, 1.82]]} fill="#2b211a" />
                  {/* Hanging clothes */}
                  <IsoQuad points={[[0.48, 5.82, 0.82], [0.78, 5.82, 0.82], [0.78, 5.82, 1.62], [0.48, 5.82, 1.62]]} fill="#60a5fa" />
                  <IsoQuad points={[[0.86, 5.82, 0.86], [1.14, 5.82, 0.86], [1.14, 5.82, 1.62], [0.86, 5.82, 1.62]]} fill="#f87171" />
                  <IsoQuad points={[[1.22, 5.82, 0.78], [1.5, 5.82, 0.78], [1.5, 5.82, 1.62], [1.22, 5.82, 1.62]]} fill="#f8fafc" />
                  {/* Slid door offset */}
                  <IsoBox x={1.58} y={5.82} z={0.12} w={0.46} d={0.08} h={1.72} top="#f0a24b" left="#d4812a" right="#a55f19" />
                </>
              ) : (
                <>
                  <line x1={iso(1.18, 5.81, 0.08).x} y1={iso(1.18, 5.81, 0.08).y} x2={iso(1.18, 5.81, 1.9).x} y2={iso(1.18, 5.81, 1.9).y} stroke="#7c4714" strokeWidth={1.5} />
                  <circle cx={iso(1.06, 5.82, 0.96).x} cy={iso(1.06, 5.82, 0.96).y} r={2} fill="#fde68a" />
                  <circle cx={iso(1.3, 5.82, 0.96).x} cy={iso(1.3, 5.82, 0.96).y} r={2} fill="#fde68a" />
                </>
              )}
            </g>
          )}

          {/* Double Bed */}
          {wrapObj(
            'bed',
            <g>
              {/* Headboard */}
              <IsoBox x={0.22} y={6.55} z={0} w={0.2} d={2.15} h={1.08} top="#e59138" left="#c47422" right="#9e5a16" />
              {/* Bed frame & mattress */}
              <IsoBox x={0.42} y={6.55} z={0} w={2.35} d={2.15} h={0.34} top="#d4812a" left="#a55f19" right="#82470f" />
              <IsoBox x={0.46} y={6.6} z={0.34} w={2.25} d={2.05} h={0.24} top="#f8fafc" left="#e2e8f0" right="#cbd5e1" />
              {/* Pillows */}
              <IsoBox x={0.55} y={6.74} z={0.58} w={0.5} d={0.78} h={0.16} top="#e2e8f0" left="#cbd5e1" right="#94a3b8" />
              <IsoBox x={0.55} y={7.72} z={0.58} w={0.5} d={0.78} h={0.16} top="#e2e8f0" left="#cbd5e1" right="#94a3b8" />
              {/* Blanket (made vs folded back for sleep) */}
              <IsoBox
                x={house.bedMade ? 1.15 : 1.72}
                y={6.58}
                z={0.57}
                w={house.bedMade ? 1.58 : 1.0}
                d={2.09}
                h={house.bedMade ? 0.08 : 0.16}
                top="#5c97d8"
                left="#3f73b0"
                right="#2f5a8f"
              />
            </g>
          )}

          {/* Nightstand & Lamp */}
          {wrapObj(
            'night_lamp',
            <g>
              {house.nightLampOn && (
                <ellipse
                  cx={iso(0.58, 9.15, 0.85).x}
                  cy={iso(0.58, 9.15, 0.85).y}
                  rx={48}
                  ry={38}
                  fill="url(#lampGlowWarm)"
                />
              )}
              <IsoBox x={0.3} y={8.9} z={0} w={0.55} d={0.58} h={0.52} top="#e59138" left="#c47422" right="#9e5a16" />
              <IsoBox
                x={0.44}
                y={9.05}
                z={0.62}
                w={0.28}
                d={0.28}
                h={0.34}
                top={house.nightLampOn ? '#fff3c4' : '#94a3b8'}
                left={house.nightLampOn ? '#ffd166' : '#64748b'}
                right={house.nightLampOn ? '#f4b441' : '#475569'}
              />
            </g>
          )}

          {/* Bedroom Desk + Laptop */}
          {wrapObj(
            'bedroom_laptop',
            <g>
              <IsoBox x={2.85} y={5.3} z={0} w={1.55} d={0.78} h={0.08} top="#334155" left="#1e293b" right="#0f172a" />
              <IsoBox x={2.85} y={5.3} z={0.66} w={1.58} d={0.82} h={0.09} top="#e59138" left="#c47422" right="#9e5a16" />
              <IsoBox x={2.9} y={5.36} z={0.08} w={0.12} d={0.12} h={0.58} top="#334155" left="#1e293b" right="#0f172a" />
              <IsoBox x={4.24} y={5.36} z={0.08} w={0.12} d={0.12} h={0.58} top="#334155" left="#1e293b" right="#0f172a" />
              {/* Laptop base */}
              <IsoBox x={3.3} y={5.52} z={0.75} w={0.58} d={0.42} h={0.04} top="#cbd5e1" left="#94a3b8" right="#64748b" />
              {house.laptopOn && (
                <>
                  <IsoQuad points={[[3.3, 5.52, 0.79], [3.88, 5.52, 0.79], [3.88, 5.52, 1.18], [3.3, 5.52, 1.18]]} fill="#1e293b" stroke="#cbd5e1" strokeWidth={0.8} />
                  <IsoQuad points={[[3.34, 5.53, 0.83], [3.84, 5.53, 0.83], [3.84, 5.53, 1.14], [3.34, 5.53, 1.14]]} fill="#38bdf8" />
                </>
              )}
              {/* Small stool */}
              <IsoBox x={3.4} y={6.32} z={0} w={0.45} d={0.45} h={0.42} top="#475569" left="#2d3444" right="#1d222e" />
            </g>
          )}

          {/* ==================== 5. BANHEIRO (5..10, 5..10) ==================== */}
          {/* Translucent glass partition walls (matching reference image office!) */}
          <IsoQuad points={[[5.0, 5.0, 0], [5.0, 8.2, 0], [5.0, 8.2, 1.85], [5.0, 5.0, 1.85]]} fill="url(#glassGrad)" stroke="#a8dcf5" strokeWidth={1.2} />
          <IsoQuad points={[[5.0, 5.0, 0], [8.3, 5.0, 0], [8.3, 5.0, 1.85], [5.0, 5.0, 1.85]]} fill="url(#glassGrad)" stroke="#a8dcf5" strokeWidth={1.2} />

          {/* Shower glass box */}
          {wrapObj(
            'shower',
            <g>
              <IsoQuad points={[[5.25, 5.25, 0.02], [6.85, 5.25, 0.02], [6.85, 6.85, 0.02], [5.25, 6.85, 0.02]]} fill={house.showerOn ? '#38bdf8' : '#2c3d52'} opacity={house.showerOn ? 0.45 : 0.9} stroke="#93c5fd" strokeWidth={0.8} />
              {/* Shower head */}
              <line x1={iso(5.32, 6.0, 0.02).x} y1={iso(5.32, 6.0, 0.02).y} x2={iso(5.32, 6.0, 1.95).x} y2={iso(5.32, 6.0, 1.95).y} stroke="#cbd5e1" strokeWidth={2.5} />
              <line x1={iso(5.32, 6.0, 1.95).x} y1={iso(5.32, 6.0, 1.95).y} x2={iso(5.78, 6.0, 1.88).x} y2={iso(5.78, 6.0, 1.88).y} stroke="#cbd5e1" strokeWidth={2.5} />
              <IsoBox x={5.64} y={5.86} z={1.82} w={0.28} d={0.28} h={0.06} top="#e2e8f0" left="#94a3b8" right="#64748b" />
              {/* Water spray lines */}
              {house.showerOn && (
                <g opacity={0.78} className="animate-pulse">
                  {[-0.14, 0, 0.14].map((dy, i) => (
                    <line
                      key={`spray-${i}`}
                      x1={iso(5.78, 6.0 + dy, 1.8).x}
                      y1={iso(5.78, 6.0 + dy, 1.8).y}
                      x2={iso(5.96, 6.0 + dy * 1.4, 0.08).x}
                      y2={iso(5.96, 6.0 + dy * 1.4, 0.08).y}
                      stroke="#7dd3fc"
                      strokeWidth={1.6}
                      strokeDasharray="6 5"
                    />
                  ))}
                </g>
              )}
              {/* Glass enclosure front */}
              <IsoQuad points={[[6.85, 5.25, 0], [6.85, 6.85, 0], [6.85, 6.85, 1.85], [6.85, 5.25, 1.85]]} fill="url(#glassGrad)" stroke="#bae6fd" strokeWidth={1.2} />
            </g>
          )}

          {/* Bathroom Sink + Lit Mirror */}
          {wrapObj(
            'bath_sink',
            <g>
              <IsoBox x={7.2} y={5.22} z={0} w={1.25} d={0.62} h={0.78} top="#f8fafc" left="#d9e3f0" right="#b9c8dc" />
              <IsoQuad points={[[7.36, 5.32, 0.79], [8.28, 5.32, 0.79], [8.28, 5.72, 0.79], [7.36, 5.72, 0.79]]} fill={house.bathSinkOn ? '#38bdf8' : '#334155'} />
              {/* Mirror panel */}
              <IsoQuad
                points={[[7.28, 5.18, 1.02], [8.36, 5.18, 1.02], [8.36, 5.18, 1.92], [7.28, 5.18, 1.92]]}
                fill={house.bathSinkOn ? '#e0f2fe' : '#64748b'}
                stroke={house.bathSinkOn ? '#fef08a' : '#cbd5e1'}
                strokeWidth={house.bathSinkOn ? 2.4 : 1.2}
              />
              {house.bathSinkOn && (
                <line
                  x1={iso(7.82, 5.38, 1.04).x}
                  y1={iso(7.82, 5.38, 1.04).y}
                  x2={iso(7.82, 5.42, 0.8).x}
                  y2={iso(7.82, 5.42, 0.8).y}
                  stroke="#7dd3fc"
                  strokeWidth={2.2}
                  className="animate-pulse"
                />
              )}
            </g>
          )}

          {/* Toilet */}
          {wrapObj(
            'toilet',
            <g>
              <IsoBox x={5.42} y={7.65} z={0} w={0.34} d={0.62} h={0.82} top="#f8fafc" left="#dbe4ef" right="#bfccde" />
              <IsoBox x={5.76} y={7.68} z={0} w={0.56} d={0.56} h={0.44} top={house.toiletOpen ? '#7dd3fc' : '#f1f5f9'} left="#d5e0ec" right="#b6c4d6" />
              {house.toiletOpen && (
                <IsoQuad points={[[5.76, 7.68, 0.44], [5.76, 8.24, 0.44], [5.76, 8.24, 0.94], [5.76, 7.68, 0.94]]} fill="#f8fafc" stroke="#94a3b8" strokeWidth={0.8} />
              )}
            </g>
          )}

          {/* Towel Rack */}
          {wrapObj(
            'towel_rack',
            <g>
              <IsoBox x={8.65} y={7.1} z={0.85} w={0.14} d={0.82} h={0.08} top="#cbd5e1" left="#94a3b8" right="#64748b" />
              <IsoBox
                x={8.62}
                y={7.22}
                z={house.towelFresh ? 0.35 : 0.48}
                w={0.16}
                d={0.58}
                h={house.towelFresh ? 0.56 : 0.42}
                top={house.towelFresh ? '#7ac5b8' : '#38bdf8'}
                left={house.towelFresh ? '#5ca79b' : '#0284c7'}
                right={house.towelFresh ? '#468a7f' : '#0369a1'}
              />
            </g>
          )}

          {/* ==================== 6. VARANDA (10..15, 5..10) ==================== */}
          {/* Balcony Glass Balustrade Railing on outer front edges */}
          <IsoQuad points={[[15, 5, 0], [15, 10, 0], [15, 10, 0.85], [15, 5, 0.85]]} fill="url(#glassGrad)" stroke="#bae6fd" strokeWidth={1.1} />
          <IsoQuad points={[[10, 10, 0], [15, 10, 0], [15, 10, 0.85], [10, 10, 0.85]]} fill="url(#glassGrad)" stroke="#bae6fd" strokeWidth={1.1} />
          <line x1={iso(15, 5, 0.85).x} y1={iso(15, 5, 0.85).y} x2={iso(15, 10, 0.85).x} y2={iso(15, 10, 0.85).y} stroke="#e2e8f0" strokeWidth={2.2} />
          <line x1={iso(10, 10, 0.85).x} y1={iso(10, 10, 0.85).y} x2={iso(15, 10, 0.85).x} y2={iso(15, 10, 0.85).y} stroke="#e2e8f0" strokeWidth={2.2} />

          {/* Balcony Lounge Chair */}
          {wrapObj(
            'lounge_chair',
            <g>
              <IsoBox x={10.8} y={7.15} z={0} w={1.65} d={0.85} h={0.28} top="#e59138" left="#c47422" right="#9e5a16" />
              {/* Cushion */}
              <IsoBox x={10.88} y={7.22} z={0.28} w={1.5} d={0.72} h={0.1} top="#f1f5f9" left="#cbd5e1" right="#94a3b8" />
              {/* Reclining backrest */}
              <IsoBox
                x={house.loungeChairActive ? 10.65 : 10.82}
                y={7.22}
                z={0.38}
                w={0.26}
                d={0.72}
                h={house.loungeChairActive ? 0.36 : 0.62}
                top="#f8fafc"
                left="#cbd5e1"
                right="#94a3b8"
              />
            </g>
          )}

          {/* Balcony Mini Grill / Churrasqueira */}
          {wrapObj(
            'grill',
            <g>
              <IsoBox x={13.15} y={5.65} z={0} w={0.85} d={0.72} h={0.78} top="#334155" left="#1f2937" right="#111827" />
              <IsoBox x={13.2} y={5.7} z={0.78} w={0.75} d={0.62} h={0.08} top={house.grillOn ? '#f97316' : '#475569'} left="#1e293b" right="#0f172a" />
              {house.grillOn && (
                <>
                  <ellipse
                    cx={iso(13.57, 6.01, 0.92).x}
                    cy={iso(13.57, 6.01, 0.92).y}
                    rx={34}
                    ry={20}
                    fill="url(#fireGlow)"
                  />
                  <path
                    d={`M ${iso(13.55, 6.0, 1.0).x} ${iso(13.55, 6.0, 1.0).y} q -6 -16 4 -28`}
                    fill="none"
                    stroke="#e2e8f0"
                    strokeWidth={2.5}
                    opacity={0.68}
                    className="animate-pulse"
                  />
                </>
              )}
            </g>
          )}

          {/* Balcony Potted Plants */}
          {wrapObj(
            'balcony_plants',
            <g>
              <IsoPlant x={14.2} y={7.7} size={1.08} bloomed={house.plantsWatered} />
              <IsoPlant x={13.6} y={9.0} size={0.88} bloomed={house.plantsWatered} />
              <IsoPlant x={11.0} y={9.15} size={0.8} bloomed={house.plantsWatered} />
            </g>
          )}

          {/* Warm String Lights overhanging Balcony */}
          {wrapObj(
            'string_lights',
            <g>
              <line
                x1={iso(10.1, 5.1, 2.02).x}
                y1={iso(10.1, 5.1, 2.02).y}
                x2={iso(14.9, 5.1, 2.02).x}
                y2={iso(14.9, 5.1, 2.02).y}
                stroke="#cbd5e1"
                strokeWidth={1.2}
                opacity={0.7}
              />
              {[10.7, 11.5, 12.3, 13.1, 13.9, 14.6].map((lx, idx) => {
                const lp = iso(lx, 5.1, 1.92 - (idx === 2 || idx === 3 ? 0.08 : 0.02));
                return (
                  <g key={`bulb-${idx}`}>
                    {house.stringLightsOn && (
                      <circle cx={lp.x} cy={lp.y} r={14} fill="url(#lampGlowWarm)" />
                    )}
                    <circle
                      cx={lp.x}
                      cy={lp.y}
                      r={3.5}
                      fill={house.stringLightsOn ? '#ffe066' : '#475569'}
                    />
                  </g>
                );
              })}
            </g>
          )}

          {/* ==================== 7. ESCRITÓRIO GRANDE (15..24, 0..10) ==================== */}
          {/* Glass wall & interactive double door connecting House <-> Escritório along x=15 */}
          {wrapObj(
            'office_glass_door',
            <g>
              <IsoQuad points={[[15, 0, 0], [15, 2.75, 0], [15, 2.75, 2.05], [15, 0, 2.05]]} fill="url(#glassGrad)" stroke="#bae6fd" strokeWidth={1.2} />
              <IsoQuad points={[[15, 5.15, 0], [15, 5.85, 0], [15, 5.85, 2.05], [15, 5.15, 2.05]]} fill="url(#glassGrad)" stroke="#bae6fd" strokeWidth={1.2} />
              {/* Sliding glass door leaf */}
              <IsoQuad
                points={[
                  [14.94, house.officeDoorOpen ? 1.55 : 2.75, 0],
                  [14.94, house.officeDoorOpen ? 3.55 : 5.15, 0],
                  [14.94, house.officeDoorOpen ? 3.55 : 5.15, 2.05],
                  [14.94, house.officeDoorOpen ? 1.55 : 2.75, 2.05],
                ]}
                fill="url(#glassGrad)"
                stroke="#e0f2fe"
                strokeWidth={1.7}
              />
              {/* Handles */}
              <line
                x1={iso(14.93, house.officeDoorOpen ? 3.35 : 3.9, 0.85).x}
                y1={iso(14.93, house.officeDoorOpen ? 3.35 : 3.9, 0.85).y}
                x2={iso(14.93, house.officeDoorOpen ? 3.35 : 3.9, 1.22).x}
                y2={iso(14.93, house.officeDoorOpen ? 3.35 : 3.9, 1.22).y}
                stroke="#f8fafc"
                strokeWidth={2.3}
                strokeLinecap="round"
              />
            </g>
          )}

          {/* Large Office Smart TV mounted on back wall (x: 20.5..23.3) */}
          {wrapObj(
            'office_tv',
            <g>
              {/* Credenza below TV */}
              <IsoBox x={20.5} y={0.18} z={0} w={2.8} d={0.55} h={0.48} top="#e59138" left="#c77624" right="#a55f19" />
              {/* Giant TV frame */}
              <IsoBox x={20.52} y={0.16} z={0.78} w={2.76} d={0.13} h={1.36} top="#334155" left="#1a1f2a" right="#0f131b" />
              {/* TV screen */}
              <IsoQuad
                points={[[20.64, 0.3, 0.88], [23.16, 0.3, 0.88], [23.16, 0.3, 2.04], [20.64, 0.3, 2.04]]}
                fill={
                  house.officeTvChannel === 0
                    ? '#141822'
                    : house.officeTvChannel === 1
                      ? '#0f172a'
                      : house.officeTvChannel === 2
                        ? '#10212b'
                        : '#1e1b4b'
                }
              />
              {house.officeTvChannel === 1 && (
                <>
                  {/* Dashboard bar chart */}
                  <IsoQuad points={[[20.88, 0.31, 1.0], [21.18, 0.31, 1.0], [21.18, 0.31, 1.48], [20.88, 0.31, 1.48]]} fill="#38bdf8" />
                  <IsoQuad points={[[21.32, 0.31, 1.0], [21.62, 0.31, 1.0], [21.62, 0.31, 1.82], [21.32, 0.31, 1.82]]} fill="#34d399" />
                  <IsoQuad points={[[21.76, 0.31, 1.0], [22.06, 0.31, 1.0], [22.06, 0.31, 1.62], [21.76, 0.31, 1.62]]} fill="#fbbf24" />
                  <IsoQuad points={[[22.2, 0.31, 1.0], [22.92, 0.31, 1.0], [22.92, 0.31, 1.9], [22.2, 0.31, 1.9]]} fill="#60a5fa" opacity={0.45} />
                </>
              )}
              {house.officeTvChannel === 2 && (
                <>
                  {[1.84, 1.64, 1.44, 1.24, 1.04].map((lz, i) => (
                    <line
                      key={`code-${i}`}
                      x1={iso(20.82 + (i % 2) * 0.22, 0.31, lz).x}
                      y1={iso(20.82 + (i % 2) * 0.22, 0.31, lz).y}
                      x2={iso(22.95 - (i % 3) * 0.28, 0.31, lz).x}
                      y2={iso(22.95 - (i % 3) * 0.28, 0.31, lz).y}
                      stroke={i % 2 === 0 ? '#34d399' : '#38bdf8'}
                      strokeWidth={3.2}
                      strokeLinecap="round"
                    />
                  ))}
                </>
              )}
              {house.officeTvChannel === 3 && (
                <>
                  <IsoQuad points={[[20.8, 0.31, 1.48], [21.84, 0.31, 1.48], [21.84, 0.31, 1.92], [20.8, 0.31, 1.92]]} fill="#6366f1" />
                  <IsoQuad points={[[21.96, 0.31, 1.48], [23.0, 0.31, 1.48], [23.0, 0.31, 1.92], [21.96, 0.31, 1.92]]} fill="#0ea5e9" />
                  <IsoQuad points={[[20.8, 0.31, 0.98], [21.84, 0.31, 0.98], [21.84, 0.31, 1.4], [20.8, 0.31, 1.4]]} fill="#14b8a6" />
                  <IsoQuad points={[[21.96, 0.31, 0.98], [23.0, 0.31, 0.98], [23.0, 0.31, 1.4], [21.96, 0.31, 1.4]]} fill="#f472b6" />
                </>
              )}
            </g>
          )}

          {/* Mint-teal Office Coffee Bar & Espresso Machine */}
          {wrapObj(
            'office_coffee',
            <g>
              <IsoBox x={20.4} y={1.75} z={0} w={2.45} d={0.78} h={0.78} top="#9ad9ce" left="#7ac5b8" right="#5ca79b" />
              <IsoBox x={20.36} y={1.72} z={0.78} w={2.53} d={0.84} h={0.08} top="#f8fafc" left="#d9e1eb" right="#bec9d9" />
              {/* Espresso machine body */}
              <IsoBox x={20.68} y={1.88} z={0.86} w={0.72} d={0.5} h={0.58} top="#475569" left="#1e293b" right="#0f172a" />
              <IsoBox x={20.86} y={2.15} z={0.88} w={0.32} d={0.22} h={0.24} top="#7c4a2d" left="#f8fafc" right="#cbd5e1" />
              <circle
                cx={iso(21.3, 2.38, 1.32).x}
                cy={iso(21.3, 2.38, 1.32).y}
                r={2.5}
                fill={house.officeCoffeeBrewing ? '#f59e0b' : '#475569'}
              />
              {/* Stacked white mugs */}
              <IsoBox x={21.75} y={1.98} z={0.86} w={0.18} d={0.18} h={0.18} top="#f8fafc" left="#e2e8f0" right="#cbd5e1" />
              <IsoBox x={22.02} y={1.98} z={0.86} w={0.18} d={0.18} h={0.18} top="#f8fafc" left="#e2e8f0" right="#cbd5e1" />
              <IsoBox x={22.3} y={2.02} z={0.86} w={0.26} d={0.26} h={0.12} top="#e59138" left="#c47422" right="#9e5a16" />
              {house.officeCoffeeBrewing && (
                <path
                  d={`M ${iso(21.02, 2.26, 1.48).x} ${iso(21.02, 2.26, 1.48).y} q -4 -12 3 -22`}
                  fill="none"
                  stroke="#f8fafc"
                  strokeWidth={2.2}
                  opacity={0.85}
                  className="animate-pulse"
                />
              )}
            </g>
          )}

          {/* Water Cooler (matching reference image!) */}
          {wrapObj(
            'office_water_cooler',
            <g>
              <IsoBox x={23.12} y={1.85} z={0} w={0.5} d={0.5} h={1.08} top="#f8fafc" left="#e2e8f0" right="#cbd5e1" />
              <IsoBox x={23.18} y={1.91} z={1.08} w={0.38} d={0.38} h={0.52} top="#93c5fd" left="#60a5fa" right="#3b82f6" opacity={0.88} />
              <circle
                cx={iso(23.38, 2.35, 0.85).x}
                cy={iso(23.38, 2.35, 0.85).y}
                r={2.4}
                fill={house.officeWaterActive ? '#38bdf8' : '#94a3b8'}
              />
              {house.officeWaterActive && (
                <line
                  x1={iso(23.38, 2.38, 0.78).x}
                  y1={iso(23.38, 2.38, 0.78).y}
                  x2={iso(23.38, 2.4, 0.56).x}
                  y2={iso(23.38, 2.4, 0.56).y}
                  stroke="#7dd3fc"
                  strokeWidth={2.6}
                  className="animate-pulse"
                />
              )}
            </g>
          )}

          {/* North Desk Island (2 amber desks + dual monitors) */}
          {wrapObj(
            'office_desks_north',
            <g>
              {[15.85, 17.65].map((dx, i) => (
                <g key={`desk-n-${i}`}>
                  <IsoBox x={dx} y={1.55} z={0.68} w={1.56} d={0.88} h={0.09} top="#ee9d44" left="#c77624" right="#a55f19" />
                  <IsoBox x={dx + 0.08} y={1.62} z={0} w={0.11} d={0.11} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
                  <IsoBox x={dx + 1.37} y={1.62} z={0} w={0.11} d={0.11} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
                  <IsoBox x={dx + 0.08} y={2.25} z={0} w={0.11} d={0.11} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
                  <IsoBox x={dx + 1.37} y={2.25} z={0} w={0.11} d={0.11} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
                  {/* Dual monitors */}
                  <IsoBox x={dx + 0.14} y={1.65} z={0.9} w={0.6} d={0.08} h={0.46} top="#475569" left="#1e293b" right="#0f172a" />
                  <IsoQuad points={[[dx + 0.19, 1.74, 0.94], [dx + 0.69, 1.74, 0.94], [dx + 0.69, 1.74, 1.31], [dx + 0.19, 1.74, 1.31]]} fill={house.officeDesksNorthOn ? '#38bdf8' : '#111827'} />
                  <IsoBox x={dx + 0.82} y={1.65} z={0.9} w={0.6} d={0.08} h={0.46} top="#475569" left="#1e293b" right="#0f172a" />
                  <IsoQuad points={[[dx + 0.87, 1.74, 0.94], [dx + 1.37, 1.74, 0.94], [dx + 1.37, 1.74, 1.31], [dx + 0.87, 1.74, 1.31]]} fill={house.officeDesksNorthOn ? '#60a5fa' : '#111827'} />
                  {/* Keyboard */}
                  <IsoBox x={dx + 0.45} y={2.05} z={0.77} w={0.64} d={0.2} h={0.03} top="#cbd5e1" left="#64748b" right="#334155" />
                </g>
              ))}
            </g>
          )}

          {/* South Desk Island (2 amber desks + dual monitors) */}
          {wrapObj(
            'office_desks_south',
            <g>
              {[15.85, 17.65].map((dx, i) => (
                <g key={`desk-s-${i}`}>
                  <IsoBox x={dx} y={3.15} z={0.68} w={1.56} d={0.88} h={0.09} top="#ee9d44" left="#c77624" right="#a55f19" />
                  <IsoBox x={dx + 0.08} y={3.22} z={0} w={0.11} d={0.11} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
                  <IsoBox x={dx + 1.37} y={3.22} z={0} w={0.11} d={0.11} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
                  <IsoBox x={dx + 0.08} y={3.85} z={0} w={0.11} d={0.11} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
                  <IsoBox x={dx + 1.37} y={3.85} z={0} w={0.11} d={0.11} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
                  {/* Dual monitors */}
                  <IsoBox x={dx + 0.14} y={3.25} z={0.9} w={0.6} d={0.08} h={0.46} top="#475569" left="#1e293b" right="#0f172a" />
                  <IsoQuad points={[[dx + 0.19, 3.34, 0.94], [dx + 0.69, 3.34, 0.94], [dx + 0.69, 3.34, 1.31], [dx + 0.19, 3.34, 1.31]]} fill={house.officeDesksSouthOn ? '#a78bfa' : '#111827'} />
                  <IsoBox x={dx + 0.82} y={3.25} z={0.9} w={0.6} d={0.08} h={0.46} top="#475569" left="#1e293b" right="#0f172a" />
                  <IsoQuad points={[[dx + 0.87, 3.34, 0.94], [dx + 1.37, 3.34, 0.94], [dx + 1.37, 3.34, 1.31], [dx + 0.87, 3.34, 1.31]]} fill={house.officeDesksSouthOn ? '#34d399' : '#111827'} />
                  {/* Keyboard */}
                  <IsoBox x={dx + 0.45} y={3.65} z={0.77} w={0.64} d={0.2} h={0.03} top="#cbd5e1" left="#64748b" right="#334155" />
                </g>
              ))}
            </g>
          )}

          {/* 4 Ergonomic Black Office Chairs */}
          {wrapObj(
            'office_chairs',
            <g>
              {[
                { cx: 16.4, cy: house.officeChairsAligned ? 2.48 : 2.74 },
                { cx: 18.2, cy: house.officeChairsAligned ? 2.48 : 2.74 },
                { cx: 16.4, cy: house.officeChairsAligned ? 4.08 : 4.38 },
                { cx: 18.2, cy: house.officeChairsAligned ? 4.08 : 4.38 },
              ].map((ch, idx) => (
                <g key={`ochair-${idx}`}>
                  <line
                    x1={iso(ch.cx + 0.24, ch.cy + 0.24, 0.02).x}
                    y1={iso(ch.cx + 0.24, ch.cy + 0.24, 0.02).y}
                    x2={iso(ch.cx + 0.24, ch.cy + 0.24, 0.36).x}
                    y2={iso(ch.cx + 0.24, ch.cy + 0.24, 0.36).y}
                    stroke="#94a3b8"
                    strokeWidth={3}
                  />
                  <IsoBox x={ch.cx} y={ch.cy} z={0.36} w={0.48} d={0.46} h={0.09} top="#2d3340" left="#1b1f28" right="#11141a" />
                  <IsoBox x={ch.cx} y={ch.cy + 0.36} z={0.45} w={0.48} d={0.1} h={0.56} top="#3b4252" left="#232834" right="#151821" />
                </g>
              ))}
            </g>
          )}

          {/* Conference / Meeting Table + 4 Chairs */}
          {wrapObj(
            'office_meeting_table',
            <g>
              {/* Back chairs */}
              {[21.0, 22.25].map((cx, i) => (
                <g key={`mc-top-${i}`}>
                  <IsoBox x={cx} y={4.05} z={0.34} w={0.46} d={0.44} h={0.08} top="#2d3340" left="#1b1f28" right="#11141a" />
                  <IsoBox x={cx} y={4.05} z={0.42} w={0.46} d={0.09} h={0.46} top="#3b4252" left="#232834" right="#151821" />
                </g>
              ))}
              {/* Large amber wood meeting table */}
              <IsoBox x={20.6} y={4.55} z={0.68} w={2.6} d={1.65} h={0.1} top="#ee9d44" left="#c77624" right="#a55f19" />
              <IsoBox x={20.75} y={4.7} z={0} w={0.16} d={0.16} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
              <IsoBox x={22.9} y={4.7} z={0} w={0.16} d={0.16} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
              <IsoBox x={20.75} y={5.92} z={0} w={0.16} d={0.16} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
              <IsoBox x={22.9} y={5.92} z={0} w={0.16} d={0.16} h={0.68} top="#334155" left="#1e293b" right="#0f172a" />
              {house.officeMeetingReady && (
                <>
                  {/* Laptops & coffee mugs on conference table */}
                  <IsoBox x={20.98} y={4.85} z={0.78} w={0.5} d={0.36} h={0.04} top="#e2e8f0" left="#94a3b8" right="#64748b" />
                  <IsoBox x={22.15} y={5.45} z={0.78} w={0.5} d={0.36} h={0.04} top="#e2e8f0" left="#94a3b8" right="#64748b" />
                  <IsoBox x={21.75} y={5.05} z={0.78} w={0.18} d={0.18} h={0.18} top="#7c4a2d" left="#f8fafc" right="#cbd5e1" />
                  <IsoBox x={21.1} y={5.6} z={0.78} w={0.18} d={0.18} h={0.18} top="#7c4a2d" left="#f8fafc" right="#cbd5e1" />
                </>
              )}
              {/* Front chairs */}
              {[21.0, 22.25].map((cx, i) => (
                <g key={`mc-bot-${i}`}>
                  <IsoBox x={cx} y={6.26} z={0.34} w={0.46} d={0.44} h={0.08} top="#2d3340" left="#1b1f28" right="#11141a" />
                  <IsoBox x={cx} y={6.6} z={0.42} w={0.46} d={0.09} h={0.46} top="#3b4252" left="#232834" right="#151821" />
                </g>
              ))}
            </g>
          )}

          {/* Office Whiteboard / Flipchart */}
          {wrapObj(
            'office_whiteboard',
            <g>
              <line x1={iso(20.32, 7.35, 0).x} y1={iso(20.32, 7.35, 0).y} x2={iso(20.32, 7.42, 0.8).x} y2={iso(20.32, 7.42, 0.8).y} stroke="#94a3b8" strokeWidth={2.2} />
              <line x1={iso(20.32, 8.2, 0).x} y1={iso(20.32, 8.2, 0).y} x2={iso(20.32, 8.12, 0.8).x} y2={iso(20.32, 8.12, 0.8).y} stroke="#94a3b8" strokeWidth={2.2} />
              <IsoBox x={20.22} y={7.28} z={0.78} w={0.14} d={1.0} h={1.08} top="#cbd5e1" left="#f8fafc" right="#e2e8f0" />
              {house.officeWhiteboardMode === 1 && (
                <>
                  <IsoQuad points={[[20.37, 7.42, 1.48], [20.37, 7.72, 1.48], [20.37, 7.72, 1.72], [20.37, 7.42, 1.72]]} fill="#60a5fa" />
                  <IsoQuad points={[[20.37, 7.82, 1.2], [20.37, 8.12, 1.2], [20.37, 8.12, 1.44], [20.37, 7.82, 1.44]]} fill="#34d399" />
                  <line x1={iso(20.37, 7.72, 1.56).x} y1={iso(20.37, 7.72, 1.56).y} x2={iso(20.37, 7.82, 1.38).x} y2={iso(20.37, 7.82, 1.38).y} stroke="#475569" strokeWidth={1.6} />
                </>
              )}
              {house.officeWhiteboardMode === 2 && (
                <>
                  {[1.68, 1.48, 1.28, 1.08].map((wz, i) => (
                    <line
                      key={`wb-${i}`}
                      x1={iso(20.37, 7.42, wz).x}
                      y1={iso(20.37, 7.42, wz).y}
                      x2={iso(20.37, 8.1 - (i % 2) * 0.16, wz).x}
                      y2={iso(20.37, 8.1 - (i % 2) * 0.16, wz).y}
                      stroke={i === 0 ? '#ef4444' : '#334155'}
                      strokeWidth={2}
                      strokeLinecap="round"
                    />
                  ))}
                </>
              )}
            </g>
          )}

          {/* Glass-Walled Executive Corner Office (like reference image!) */}
          <IsoQuad points={[[15.65, 5.95, 0], [19.55, 5.95, 0], [19.55, 5.95, 1.85], [15.65, 5.95, 1.85]]} fill="url(#glassGrad)" stroke="#bae6fd" strokeWidth={1.2} />
          <IsoQuad points={[[15.65, 5.95, 0], [15.65, 9.25, 0], [15.65, 9.25, 1.85], [15.65, 5.95, 1.85]]} fill="url(#glassGrad)" stroke="#bae6fd" strokeWidth={1.2} />

          {wrapObj(
            'office_exec_desk',
            <g>
              {house.officeExecOn && (
                <ellipse
                  cx={iso(17.15, 7.4, 1.05).x}
                  cy={iso(17.15, 7.4, 1.05).y}
                  rx={54}
                  ry={40}
                  fill="url(#lampGlowWarm)"
                />
              )}
              {/* Executive desk */}
              <IsoBox x={16.5} y={7.15} z={0} w={2.15} d={0.98} h={0.74} top="#f0a24b" left="#c77624" right="#9e5a16" />
              {/* Laptop */}
              <IsoBox x={17.3} y={7.42} z={0.74} w={0.62} d={0.44} h={0.04} top="#cbd5e1" left="#94a3b8" right="#64748b" />
              {house.officeExecOn && (
                <>
                  <IsoQuad points={[[17.3, 7.42, 0.78], [17.92, 7.42, 0.78], [17.92, 7.42, 1.18], [17.3, 7.42, 1.18]]} fill="#1e293b" stroke="#cbd5e1" strokeWidth={0.8} />
                  <IsoQuad points={[[17.35, 7.43, 0.82], [17.87, 7.43, 0.82], [17.87, 7.43, 1.13], [17.35, 7.43, 1.13]]} fill="#38bdf8" />
                </>
              )}
              {/* Desk lamp */}
              <IsoBox x={16.75} y={7.35} z={0.74} w={0.22} d={0.22} h={0.44} top={house.officeExecOn ? '#fff3c4' : '#64748b'} left={house.officeExecOn ? '#ffd166' : '#475569'} right="#334155" />
              {/* Executive chair behind desk */}
              <IsoBox x={17.35} y={6.58} z={0.38} w={0.54} d={0.5} h={0.1} top="#1f2937" left="#111827" right="#0f172a" />
              <IsoBox x={17.35} y={6.52} z={0.48} w={0.54} d={0.12} h={0.66} top="#334155" left="#1e293b" right="#0f172a" />
              {/* 2 Guest chairs in front */}
              <IsoBox x={16.75} y={8.3} z={0.34} w={0.48} d={0.46} h={0.08} top="#2d3340" left="#1b1f28" right="#11141a" />
              <IsoBox x={17.85} y={8.3} z={0.34} w={0.48} d={0.46} h={0.08} top="#2d3340" left="#1b1f28" right="#11141a" />
            </g>
          )}

          {/* Front translucent glass enclosure edge of Executive Office */}
          <IsoQuad points={[[15.65, 9.25, 0], [19.55, 9.25, 0], [19.55, 9.25, 1.55], [15.65, 9.25, 1.55]]} fill="url(#glassGrad)" stroke="#bae6fd" strokeWidth={1.1} />

          {/* Office Plants */}
          <IsoPlant x={23.2} y={8.85} size={1.06} bloomed={house.plantsWatered} />
          <IsoPlant x={15.35} y={9.3} size={0.85} bloomed={house.plantsWatered} />
          <IsoPlant x={23.45} y={0.82} size={0.88} bloomed={house.plantsWatered} />

          {/* Empty plot next to the house & crosses for failed APIs */}
          {!compact && (
            <g>
              <EmptyPlotGround
                failedCount={failedApis.length}
                testing={apiHealthTesting}
              />
              {crossItems.map(({ api, pos }) => (
                <ApiCrossSprite
                  key={api.id}
                  api={api}
                  x={pos.x}
                  y={pos.y}
                  selected={selectedApi?.id === api.id}
                  onHover={setHoveredApi}
                  onSelect={(clicked) =>
                    setSelectedApi((prev) => (prev?.id === clicked.id ? null : clicked))
                  }
                />
              ))}
            </g>
          )}

          {/* Living characters for all other active/online API keys (stay visible in Casa AND Chat office view) */}
          {secondaryOnlineApis.length > 0 && (
            <ApiLiveCharacters
              mode={compact ? 'office' : 'house'}
              onlineApis={secondaryOnlineApis}
              enabled={routineEnabled}
              selectedId={selectedApi?.id || null}
              onHover={setHoveredApi}
              onSelect={(clicked) =>
                setSelectedApi((prev) => (prev?.id === clicked.id ? null : clicked))
              }
            />
          )}

          {/* Main Character Sprite — bound to the selected "API ativa"; sent to cemetery when offline */}
          {!primaryIsOffline && (
            <SophiaSprite
              x={sophiaPos.x}
              y={sophiaPos.y}
              pose={sophiaPose}
              facing={sophiaFacing}
              namePrefix={primaryDisplayName}
              label={primaryDisplayLabel}
              walkingPhase={walkingPhase}
              teleportFlash={teleportFlash}
              isWorking={sophiaMode === 'working'}
              isChatting={sophiaMode === 'chatting'}
              interactive={Boolean(primaryHealth)}
              selected={Boolean(primaryHealth && selectedApi?.id === primaryHealth.id)}
              onMouseEnter={
                primaryHealth ? () => setHoveredApi(primaryHealth) : undefined
              }
              onMouseLeave={primaryHealth ? () => setHoveredApi(null) : undefined}
              onClick={
                primaryHealth
                  ? (e) => {
                      e.stopPropagation();
                      setSelectedApi((prev) =>
                        prev?.id === primaryHealth.id ? null : primaryHealth
                      );
                    }
                  : undefined
              }
            />
          )}
        </svg>

        {/* Quiet floating hover label at top-left (only when hovering an object) */}
        {hoveredMeta && !activeApiCard && (
          <div className="pointer-events-none absolute left-4 top-3 rounded-lg bg-slate-950/85 px-3 py-1.5 text-xs text-slate-100 backdrop-blur-sm border border-white/10">
            <span className="font-semibold">{hoveredMeta.name}</span>
            <span className="mx-1.5 text-slate-400">·</span>
            <span className="text-slate-300">{hoveredMeta.getStatusLabel(house)}</span>
          </div>
        )}

        {/* API status hover/selected detail card */}
        {activeApiCard && (
          <div className="absolute left-3 top-3 max-w-[300px] sm:max-w-sm rounded-lg border border-white/15 bg-slate-950/92 p-3 text-xs text-slate-100 shadow-xl backdrop-blur-sm">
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
                Ativa na casa
                {typeof activeApiCard.latencyMs === 'number'
                  ? ` · ${activeApiCard.latencyMs} ms`
                  : ''}
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                <div className="text-[11px] font-medium text-red-300">
                  Offline / Erro no terreno vazio
                </div>
                {activeApiCard.error && (
                  <p className="max-h-24 overflow-auto rounded bg-red-950/50 px-2 py-1.5 text-[11px] leading-relaxed text-red-200">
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

        {/* Minimal reset button only when zoomed or panned away from active room */}
        {isCameraMoved && (
          <button
            type="button"
            onClick={() => setCameraVb(parseViewBox(defaultRoomVbString))}
            title="Voltar ao enquadramento padrão"
            className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-slate-950/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur-sm transition-colors hover:bg-slate-900"
          >
            <span className="tabular-nums">{zoomPercent}%</span>
            <span className="text-slate-500">·</span>
            <span>Centralizar</span>
          </button>
        )}
      </div>
    </div>
  );
}
