export const TILE_W = 44;
export const TILE_H = 22;
export const Z_SCALE = 36;
export const ORIGIN_X = 540;
export const ORIGIN_Y = 128;

export interface Pt {
  x: number;
  y: number;
}

export function iso(x: number, y: number, z = 0): Pt {
  return {
    x: ORIGIN_X + (x - y) * TILE_W,
    y: ORIGIN_Y + (x + y) * TILE_H - z * Z_SCALE,
  };
}

export function pts(points: Array<[number, number, number?]>): string {
  return points
    .map(([x, y, z = 0]) => {
      const p = iso(x, y, z);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');
}

interface IsoQuadProps {
  points: Array<[number, number, number?]>;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
}

export function IsoQuad({
  points,
  fill,
  stroke = 'none',
  strokeWidth = 0.6,
  opacity = 1,
}: IsoQuadProps) {
  return (
    <polygon
      points={pts(points)}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
      opacity={opacity}
    />
  );
}

interface IsoBoxProps {
  x: number;
  y: number;
  z?: number;
  w: number;
  d: number;
  h: number;
  top: string;
  left: string; // facing +y (bottom-left screen side)
  right: string; // facing +x (bottom-right screen side)
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
}

/**
 * Draws an axis-aligned 3D isometric box from corner (x, y, z) spanning (w, d, h).
 * Face facing +y is the screen bottom-left face; face facing +x is screen bottom-right.
 */
export function IsoBox({
  x,
  y,
  z = 0,
  w,
  d,
  h,
  top,
  left,
  right,
  stroke = 'rgba(15,20,30,0.22)',
  strokeWidth = 0.55,
  opacity = 1,
}: IsoBoxProps) {
  const x2 = x + w;
  const y2 = y + d;
  const z2 = z + h;

  return (
    <g opacity={opacity}>
      {/* Left-facing (+y) side */}
      <polygon
        points={pts([
          [x, y2, z],
          [x2, y2, z],
          [x2, y2, z2],
          [x, y2, z2],
        ])}
        fill={left}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      {/* Right-facing (+x) side */}
      <polygon
        points={pts([
          [x2, y, z],
          [x2, y2, z],
          [x2, y2, z2],
          [x2, y, z2],
        ])}
        fill={right}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      {/* Top (+z) face */}
      <polygon
        points={pts([
          [x, y, z2],
          [x2, y, z2],
          [x2, y2, z2],
          [x, y2, z2],
        ])}
        fill={top}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
    </g>
  );
}

interface IsoPlantProps {
  x: number;
  y: number;
  z?: number;
  size?: number;
  bloomed?: boolean;
}

export function IsoPlant({ x, y, z = 0, size = 1, bloomed = false }: IsoPlantProps) {
  const c = iso(x, y, z + 0.58 * size);
  const potW = 0.36 * size;
  const potH = 0.38 * size;
  return (
    <g>
      <IsoBox
        x={x - potW / 2}
        y={y - potW / 2}
        z={z}
        w={potW}
        d={potW}
        h={potH}
        top="#d5dce8"
        left="#eef2f7"
        right="#b9c4d4"
      />
      <IsoQuad
        points={[
          [x - potW * 0.36, y - potW * 0.36, z + potH + 0.005],
          [x + potW * 0.36, y - potW * 0.36, z + potH + 0.005],
          [x + potW * 0.36, y + potW * 0.36, z + potH + 0.005],
          [x - potW * 0.36, y + potW * 0.36, z + potH + 0.005],
        ]}
        fill="#5b4331"
      />
      <line
        x1={c.x}
        y1={c.y + 10 * size}
        x2={c.x}
        y2={c.y - 2 * size}
        stroke="#4f7c33"
        strokeWidth={2.5 * size}
        strokeLinecap="round"
      />
      <circle cx={c.x - 6 * size} cy={c.y - 4 * size} r={8.5 * size} fill="#5ca43f" />
      <circle cx={c.x + 6 * size} cy={c.y - 5 * size} r={8 * size} fill="#4d8f34" />
      <circle cx={c.x} cy={c.y - 10 * size} r={9 * size} fill="#76c453" />
      {bloomed && (
        <>
          <circle cx={c.x - 5 * size} cy={c.y - 11 * size} r={2.8 * size} fill="#ffd166" />
          <circle cx={c.x + 6 * size} cy={c.y - 9 * size} r={2.6 * size} fill="#ff8fab" />
          <circle cx={c.x + 1 * size} cy={c.y - 15 * size} r={2.4 * size} fill="#ffffff" />
        </>
      )}
    </g>
  );
}
