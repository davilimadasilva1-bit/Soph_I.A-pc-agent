import { iso } from './IsometricPrimitives';
import type { SophiaPose } from '../data/sophiaCharacter';

interface SophiaSpriteProps {
  x: number;
  y: number;
  pose: SophiaPose;
  facing: 'left' | 'right';
  label: string;
  walkingPhase: number; // 0..1 continuous animation phase
  teleportFlash: number; // 0..1 ring burst intensity
  isWorking?: boolean;
  isChatting?: boolean;
}

export function SophiaSprite({
  x,
  y,
  pose,
  facing,
  label,
  walkingPhase,
  teleportFlash,
  isWorking = false,
  isChatting = false,
}: SophiaSpriteProps) {
  const base = iso(x, y, pose === 'sleeping' ? 0.62 : 0.02);
  const flip = facing === 'left' ? -1 : 1;

  const isWalking = pose === 'walking';
  const isSitting = pose === 'sitting';
  const isSleeping = pose === 'sleeping';
  const isInteracting = pose === 'interacting';

  const bounce = isWalking
    ? Math.abs(Math.sin(walkingPhase * Math.PI * 2)) * -5
    : isWorking
      ? Math.sin(walkingPhase * Math.PI * 2) * -1.4
      : isInteracting
        ? Math.sin(walkingPhase * Math.PI * 2) * -1.2
        : 0;

  const legSwing = isWalking ? Math.sin(walkingPhase * Math.PI * 2) * 4.5 : 0;
  const armWave = isWorking
    ? Math.sin(walkingPhase * Math.PI * 4) * 2.5
    : isInteracting
      ? Math.sin(walkingPhase * Math.PI * 2) * 3.5
      : 0;

  const sitOffsetY = isSitting ? 8 : 0;
  const headY = (isSitting ? -35 : -43) + bounce + sitOffsetY;

  const badgeText = `soph_I.A · ${label}`;
  const badgeWidth = Math.max(88, Math.min(230, badgeText.length * 6.0 + 18));
  const badgeY = isSleeping ? base.y - 36 : base.y + headY - 24;

  const accentColor = isWorking
    ? '#38bdf8'
    : isChatting
      ? '#60a5fa'
      : '#a78bfa';

  return (
    <g style={{ pointerEvents: 'none' }}>
      {/* Teleport shimmer burst */}
      {teleportFlash > 0.02 && (
        <g>
          <ellipse
            cx={base.x}
            cy={base.y - 8}
            rx={16 + (1 - teleportFlash) * 34}
            ry={8 + (1 - teleportFlash) * 16}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={2.5}
            opacity={teleportFlash * 0.9}
          />
          <rect
            x={base.x - 14}
            y={base.y - 68}
            width={28}
            height={68}
            rx={14}
            fill="url(#rgbGlow)"
            opacity={teleportFlash * 0.85}
          />
        </g>
      )}

      {/* Ground shadow */}
      {!isSleeping && (
        <ellipse
          cx={base.x}
          cy={base.y + 1}
          rx={isSitting ? 13 : 11}
          ry={5.5}
          fill="#090c12"
          opacity={0.48}
        />
      )}

      {isSleeping ? (
        /* Sleeping peacefully on the bed */
        <g transform={`translate(${base.x}, ${base.y})`}>
          {/* Pillow-rested head */}
          <circle cx={-12} cy={-6} r={7.5} fill="#f2c4a2" />
          <path d="M -19 -8 Q -12 -18 -5 -8 Q -7 -2 -17 -3 Z" fill="#1e293b" />
          {/* Blanketed torso */}
          <ellipse cx={6} cy={-2} rx={17} ry={8.5} fill="#60a5fa" />
          <text
            x={-2}
            y={-18}
            fill="#dbeafe"
            fontSize={9}
            fontWeight={700}
            className="animate-pulse"
          >
            z
          </text>
          <text
            x={6}
            y={-25}
            fill="#93c5fd"
            fontSize={11}
            fontWeight={700}
            className="animate-pulse"
          >
            Z
          </text>
        </g>
      ) : (
        /* Standing / Walking / Sitting / Working crisp flat-vector character */
        <g transform={`translate(${base.x}, ${base.y}) scale(${flip}, 1)`}>
          {/* Legs */}
          {isSitting ? (
            <g>
              <line x1={-3} y1={-15 + sitOffsetY} x2={-3} y2={-6 + sitOffsetY} stroke="#1e293b" strokeWidth={5.2} strokeLinecap="round" />
              <line x1={4} y1={-15 + sitOffsetY} x2={7} y2={-6 + sitOffsetY} stroke="#0f172a" strokeWidth={5.2} strokeLinecap="round" />
              <ellipse cx={-3} cy={-4 + sitOffsetY} rx={4} ry={2.2} fill="#e2e8f0" />
              <ellipse cx={8} cy={-4 + sitOffsetY} rx={4} ry={2.2} fill="#e2e8f0" />
            </g>
          ) : (
            <g>
              <line
                x1={-3}
                y1={-18 + bounce}
                x2={-3 - legSwing}
                y2={-2}
                stroke="#1e293b"
                strokeWidth={5}
                strokeLinecap="round"
              />
              <line
                x1={3}
                y1={-18 + bounce}
                x2={3 + legSwing}
                y2={-2}
                stroke="#0f172a"
                strokeWidth={5}
                strokeLinecap="round"
              />
              <ellipse cx={-3 - legSwing} cy={-1} rx={3.8} ry={2} fill="#e2e8f0" />
              <ellipse cx={3 + legSwing} cy={-1} rx={3.8} ry={2} fill="#e2e8f0" />
            </g>
          )}

          {/* Back arm */}
          <line
            x1={-5}
            y1={headY + 13}
            x2={isWorking ? -11 : -8}
            y2={headY + 23 - armWave}
            stroke="#3b82f6"
            strokeWidth={4.2}
            strokeLinecap="round"
          />

          {/* Torso (crisp blue jacket + white collar matching reference style) */}
          <path
            d={`M -7 ${headY + 10} Q 0 ${headY + 7} 7 ${headY + 10} L 6 ${headY + 28} L -6 ${headY + 28} Z`}
            fill="#2563eb"
            stroke="#1d4ed8"
            strokeWidth={0.6}
          />
          <polygon
            points={`-3,${headY + 10} 0,${headY + 15} 3,${headY + 10}`}
            fill="#f8fafc"
          />

          {/* Front arm */}
          <line
            x1={5}
            y1={headY + 13}
            x2={isWorking ? 11 : isInteracting ? 12 : 8}
            y2={isWorking ? headY + 20 + armWave : headY + 22 - armWave}
            stroke="#60a5fa"
            strokeWidth={4.2}
            strokeLinecap="round"
          />

          {/* Head */}
          <circle cx={0} cy={headY} r={8.2} fill="#f2c4a2" />
          {/* Stylish dark hair + ponytail */}
          <path
            d={`M -8.5 ${headY - 1} Q -8 ${headY - 11} 1 ${headY - 10.5} Q 9 ${headY - 10} 8.2 ${headY - 1} Q 4 ${headY - 5} -3 ${headY - 4} Z`}
            fill="#1e293b"
          />
          <circle cx={-8.5} cy={headY - 1} r={3.6} fill="#0f172a" />
          {/* Subtle eye */}
          <circle cx={3.6} cy={headY + 0.5} r={1.1} fill="#0f172a" />
        </g>
      )}

      {/* Clean floating activity nameplate above soph_I.A */}
      <g transform={`translate(${base.x}, ${badgeY})`}>
        <rect
          x={-badgeWidth / 2}
          y={-11}
          width={badgeWidth}
          height={18}
          rx={9}
          fill="#0b1120"
          fillOpacity={0.86}
          stroke={accentColor}
          strokeOpacity={0.55}
          strokeWidth={1}
        />
        <text
          x={0}
          y={1.5}
          textAnchor="middle"
          fill="#f1f5f9"
          fontSize={9.2}
          fontWeight={600}
        >
          {badgeText.length > 34 ? `${badgeText.slice(0, 33)}…` : badgeText}
        </text>
      </g>
    </g>
  );
}
