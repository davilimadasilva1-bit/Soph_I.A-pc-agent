import * as THREE from 'three';

export interface HouseColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface StudioPanelSlot {
  index: number;
  screenMesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
  accentLedMesh: THREE.Mesh;
  lastRenderedSrc: string;
  loadToken: number;
}

export interface HouseLayoutData {
  group: THREE.Group;
  colliders: HouseColliderBox[];
  sampleFloorY: (worldX: number, worldZ: number) => number;
  studioPanels: StudioPanelSlot[];
  footprint: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
}

function createOakFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#a87d52';
    ctx.fillRect(0, 0, size, size);

    const rows = 8;
    const cols = 4;
    const plankH = size / rows;
    const plankW = size / cols;

    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const tones = ['#b58a5e', '#a67b50', '#9b7047', '#bf9467', '#ad8156'];
    for (let r = 0; r < rows; r += 1) {
      const stagger = (r % 2) * (plankW * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const px = c * plankW + stagger;
        const py = r * plankH;
        ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
        ctx.fillRect(px, py, plankW, plankH);

        // Fine wood grain streaks
        ctx.globalAlpha = 0.14;
        for (let g = 0; g < 9; g += 1) {
          ctx.fillStyle = g % 2 === 0 ? '#6e4a28' : '#d2a97d';
          const gy = py + 4 + rand() * (plankH - 8);
          ctx.fillRect(px + 2, gy, plankW - 4, 1 + rand() * 1.5);
        }
        ctx.globalAlpha = 1;

        // Subtle plank seam
        ctx.strokeStyle = 'rgba(58, 36, 18, 0.42)';
        ctx.lineWidth = 2;
        ctx.strokeRect(px, py, plankW, plankH);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 6);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createCedarDeckTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7e593d';
    ctx.fillRect(0, 0, size, size);

    const planks = 12;
    const plankH = size / planks;
    let seed = 8801;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < planks; i += 1) {
      const y = i * plankH;
      const shade = ['#7a5539', '#855f42', '#6e4c32', '#8c6648'][i % 4];
      ctx.fillStyle = shade;
      ctx.fillRect(0, y, size, plankH);

      ctx.globalAlpha = 0.16;
      for (let g = 0; g < 6; g += 1) {
        ctx.fillStyle = '#4c321f';
        ctx.fillRect(0, y + 3 + rand() * (plankH - 6), size, 1.4);
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = 'rgba(26, 17, 10, 0.55)';
      ctx.fillRect(0, y + plankH - 3, size, 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createStoneTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8b8d89';
    ctx.fillRect(0, 0, size, size);

    const rows = 8;
    const rowH = size / rows;
    let seed = 3191;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const shades = ['#969892', '#82857f', '#777974', '#a0a29b', '#8c8d86'];
    for (let r = 0; r < rows; r += 1) {
      let x = -(r % 2) * 38;
      while (x < size) {
        const w = 72 + rand() * 68;
        ctx.fillStyle = shades[Math.floor(rand() * shades.length)];
        ctx.fillRect(x + 2, r * rowH + 2, w - 4, rowH - 4);
        ctx.strokeStyle = 'rgba(46, 48, 46, 0.45)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1, r * rowH + 1, w - 2, rowH - 2);
        x += w;
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSlateRoofTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#333b46';
    ctx.fillRect(0, 0, size, size);

    const rows = 12;
    const cols = 8;
    const rh = size / rows;
    const cw = size / cols;
    let seed = 9007;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let r = 0; r < rows; r += 1) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const v = 46 + Math.floor(rand() * 18);
        ctx.fillStyle = `rgb(${v}, ${v + 7}, ${v + 16})`;
        ctx.fillRect(c * cw + off + 1, r * rh + 1, cw - 2, rh - 2);
        ctx.fillStyle = 'rgba(15, 20, 28, 0.55)';
        ctx.fillRect(c * cw + off, (r + 1) * rh - 3, cw, 3);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Builds a spacious, completely unfurnished architectural house directly in Three.js
 * with deterministic AABB wall/column colliders and smooth walkable floor/stair height zones.
 */
export function createProceduralHouse(opts: {
  position: { x: number; z: number };
  castShadow: boolean;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
}): HouseLayoutData {
  const { position, castShadow, isSoftwareGl, maxAnisotropy } = opts;
  const group = new THREE.Group();
  group.position.set(position.x, 0, position.z);

  const colliders: HouseColliderBox[] = [];
  const registerWorldBox = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    colliders.push({
      minX: position.x + minX,
      maxX: position.x + maxX,
      minZ: position.z + minZ,
      maxZ: position.z + maxZ,
    });
  };

  // Calibrated PBR Materials (distinct roughness/metalness contrast across stone, timber, plaster, metal & glass)
  const oakTex = createOakFloorTexture(maxAnisotropy);
  const deckTex = createCedarDeckTexture(maxAnisotropy);
  const stoneTex = createStoneTexture(maxAnisotropy);
  const slateTex = createSlateRoofTexture(maxAnisotropy);

  const floorMat = new THREE.MeshStandardMaterial({
    map: oakTex,
    roughness: 0.44,
    metalness: 0.04,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.9,
    metalness: 0.02,
  });
  const slateMat = new THREE.MeshStandardMaterial({
    map: slateTex,
    roughness: 0.72,
    metalness: 0.14,
  });
  const plasterWallMat = new THREE.MeshStandardMaterial({
    color: '#ece6dc',
    roughness: 0.88,
    metalness: 0.0,
  });
  const interiorTrimMat = new THREE.MeshStandardMaterial({
    color: '#2c323b',
    roughness: 0.52,
    metalness: 0.32,
  });
  const timberBeamMat = new THREE.MeshStandardMaterial({
    color: '#6b472b',
    roughness: 0.7,
    metalness: 0.02,
  });
  const bronzeFrameMat = new THREE.MeshStandardMaterial({
    color: '#262b33',
    roughness: 0.34,
    metalness: 0.76,
  });
  const ceilingSoffitMat = new THREE.MeshStandardMaterial({
    color: '#d9ceb9',
    roughness: 0.82,
    metalness: 0.02,
  });
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: '#fff3d6',
    emissive: '#ffd58a',
    emissiveIntensity: 1.35,
    roughness: 0.2,
    metalness: 0.0,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#d7ecff',
    roughness: 0.06,
    metalness: 0.05,
    transparent: true,
    opacity: isSoftwareGl ? 0.28 : 0.24,
    reflectivity: 0.9,
    clearcoat: 1.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    options?: { shadowCast?: boolean; shadowReceive?: boolean; collide?: boolean; renderOrder?: number }
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = options?.shadowCast ?? castShadow;
    mesh.receiveShadow = options?.shadowReceive ?? true;
    if (options?.renderOrder !== undefined) mesh.renderOrder = options.renderOrder;
    group.add(mesh);
    if (options?.collide) {
      registerWorldBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2);
    }
    return mesh;
  };

  // Floor constants
  const FLOOR_Y = 0.45;
  const WALL_TOP = 4.95;
  const WALL_T = 0.34;

  // 1. Stone foundation plinth + Interior Oak Floor (26m x 16m: X in [-13, +13], Z in [-9, +7])
  addBox(26.4, FLOOR_Y, 16.4, 0, FLOOR_Y / 2, -1.0, stoneMat, { shadowCast: castShadow });
  addBox(25.7, 0.04, 15.7, 0, FLOOR_Y + 0.01, -1.0, floorMat, { shadowCast: false });

  // Interior dark slate baseboards around outer interior perimeter (subtle architectural ground trim)
  const trimH = 0.14;
  addBox(25.6, trimH, 0.05, 0, FLOOR_Y + trimH / 2 + 0.02, -8.81, interiorTrimMat, { shadowCast: false });
  addBox(0.05, trimH, 15.6, -12.81, FLOOR_Y + trimH / 2 + 0.02, -1.0, interiorTrimMat, { shadowCast: false });
  addBox(0.05, trimH, 15.6, 12.81, FLOOR_Y + trimH / 2 + 0.02, -1.0, interiorTrimMat, { shadowCast: false });

  // 2. Front Covered Timber Porch Deck (26.0m x 4.4m: X in [-13, +13], Z in [+7.0, +11.4])
  addBox(26.2, FLOOR_Y - 0.02, 4.4, 0, (FLOOR_Y - 0.02) / 2, 9.2, stoneMat);
  addBox(26.0, 0.05, 4.4, 0, FLOOR_Y - 0.005, 9.2, deckMat, { shadowCast: false });

  // Front Broad Stone Stairs (6.4m wide centered: X in [-3.2, +3.2], Z from +11.4 out to +13.2)
  addBox(6.4, 0.15, 0.62, 0, 0.075, 12.9, stoneMat);
  addBox(6.4, 0.3, 0.62, 0, 0.15, 12.3, stoneMat);
  addBox(6.4, 0.44, 0.62, 0, 0.22, 11.7, stoneMat);
  // Subtle stone cheek walls flanking stairs
  addBox(0.45, 0.56, 1.9, -3.42, 0.28, 12.3, stoneMat, { collide: true });
  addBox(0.45, 0.56, 1.9, 3.42, 0.28, 12.3, stoneMat, { collide: true });

  // Front Porch Stone-Base + Timber Columns (X = -12.4, -7.2, -3.6, +3.6, +7.2, +12.4 at Z = +10.95)
  const porchColXs = [-12.4, -7.2, -3.6, 3.6, 7.2, 12.4];
  for (const cx of porchColXs) {
    addBox(0.62, 1.1, 0.62, cx, FLOOR_Y + 0.55, 10.95, stoneMat, { collide: true });
    addBox(0.36, 3.5, 0.36, cx, FLOOR_Y + 1.1 + 1.75, 10.95, timberBeamMat);
  }
  // Porch top timber header beam
  addBox(26.0, 0.36, 0.42, 0, FLOOR_Y + 4.48, 10.95, timberBeamMat);

  // Subtle front porch outer side railings (leaving central 7.2m wide open!)
  const addBalustrade = (x0: number, x1: number, z: number) => {
    const len = Math.abs(x1 - x0);
    const midX = (x0 + x1) / 2;
    addBox(len, 0.1, 0.12, midX, FLOOR_Y + 0.92, z, timberBeamMat, { collide: true });
    addBox(len, 0.08, 0.1, midX, FLOOR_Y + 0.22, z, timberBeamMat);
    const posts = Math.max(2, Math.round(len / 1.2));
    for (let i = 1; i < posts; i += 1) {
      const px = x0 + (i / posts) * (x1 - x0);
      addBox(0.08, 0.72, 0.08, px, FLOOR_Y + 0.56, z, bronzeFrameMat, { shadowCast: false });
    }
  };
  addBalustrade(-12.4, -3.6, 10.95);
  addBalustrade(3.6, 12.4, 10.95);

  // 3. Rear Garden Terrace (13.0m x 3.4m: X in [-6.5, +6.5], Z in [-12.4, -9.0])
  addBox(13.0, FLOOR_Y - 0.02, 3.4, 0, (FLOOR_Y - 0.02) / 2, -10.7, stoneMat);
  addBox(12.8, 0.04, 3.2, 0, FLOOR_Y - 0.005, -10.7, deckMat, { shadowCast: false });
  // Rear Wide Stairs (5.6m wide centered: X in [-2.8, +2.8], Z in [-13.9, -12.4])
  addBox(5.6, 0.43, 0.52, 0, 0.215, -12.66, stoneMat);
  addBox(5.6, 0.29, 0.52, 0, 0.145, -13.18, stoneMat);
  addBox(5.6, 0.15, 0.52, 0, 0.075, -13.7, stoneMat);

  // Helper: Wall segments along X (aligned to Z = zCenter) with windows or open doorways
  interface WallHole {
    start: number;
    end: number;
    kind: 'door' | 'window';
    sillY?: number;
    headY?: number;
  }

  const buildXWall = (z: number, xStart: number, xEnd: number, holes: WallHole[], exteriorStoneTrim = false) => {
    const sorted = [...holes].sort((a, b) => a.start - b.start);
    let cursor = xStart;

    const addSolidSegment = (a: number, b: number) => {
      const len = b - a;
      if (len <= 0.02) return;
      const cx = (a + b) / 2;
      addBox(len, WALL_TOP - FLOOR_Y, WALL_T, cx, (WALL_TOP + FLOOR_Y) / 2, z, plasterWallMat, {
        collide: true,
      });
      if (exteriorStoneTrim) {
        addBox(len + 0.02, 0.72, WALL_T + 0.05, cx, FLOOR_Y + 0.36, z, stoneMat);
      }
    };

    for (const h of sorted) {
      addSolidSegment(cursor, h.start);
      const holeW = h.end - h.start;
      const holeCX = (h.start + h.end) / 2;
      const headY = h.headY ?? (h.kind === 'door' ? 3.85 : 3.95);
      const sillY = h.sillY ?? (h.kind === 'door' ? FLOOR_Y : FLOOR_Y + 0.75);

      // Header wall above opening
      const headH = WALL_TOP - headY;
      if (headH > 0.04) {
        addBox(holeW, headH, WALL_T, holeCX, headY + headH / 2, z, plasterWallMat);
      }

      if (h.kind === 'window') {
        // Solid sill wall below window (collides!)
        const sillH = sillY - FLOOR_Y;
        if (sillH > 0.04) {
          addBox(holeW, sillH, WALL_T, holeCX, FLOOR_Y + sillH / 2, z, plasterWallMat, {
            collide: true,
          });
          if (exteriorStoneTrim) {
            addBox(holeW + 0.02, Math.min(0.72, sillH), WALL_T + 0.05, holeCX, FLOOR_Y + Math.min(0.72, sillH) / 2, z, stoneMat);
          }
        }
        // Dark aluminum mullions & sill + clear glass
        const winH = headY - sillY;
        addBox(holeW, 0.07, WALL_T + 0.08, holeCX, sillY + 0.035, z, bronzeFrameMat);
        addBox(holeW, 0.07, WALL_T + 0.08, holeCX, headY - 0.035, z, bronzeFrameMat);
        addBox(0.08, winH, WALL_T + 0.06, h.start + 0.04, sillY + winH / 2, z, bronzeFrameMat);
        addBox(0.08, winH, WALL_T + 0.06, h.end - 0.04, sillY + winH / 2, z, bronzeFrameMat);
        if (holeW > 2.4) {
          addBox(0.06, winH, WALL_T * 0.6, holeCX, sillY + winH / 2, z, bronzeFrameMat, { shadowCast: false });
        }
        addBox(holeW - 0.08, winH - 0.08, 0.04, holeCX, sillY + winH / 2, z, glassMat, {
          shadowCast: false,
          shadowReceive: false,
          renderOrder: 5,
        });
      } else {
        // Open Doorway / Portal Frame (walkable gap!)
        const doorH = headY - FLOOR_Y;
        addBox(holeW + 0.14, 0.1, WALL_T + 0.08, holeCX, headY - 0.04, z, timberBeamMat);
        addBox(0.1, doorH, WALL_T + 0.08, h.start + 0.05, FLOOR_Y + doorH / 2, z, timberBeamMat);
        addBox(0.1, doorH, WALL_T + 0.08, h.end - 0.05, FLOOR_Y + doorH / 2, z, timberBeamMat);
      }

      cursor = h.end;
    }
    addSolidSegment(cursor, xEnd);
  };

  // Helper: Wall segments along Z (aligned to X = xCenter) with windows or open doorways
  const buildZWall = (x: number, zStart: number, zEnd: number, holes: WallHole[], exteriorStoneTrim = false) => {
    const sorted = [...holes].sort((a, b) => a.start - b.start);
    let cursor = zStart;

    const addSolidSegment = (a: number, b: number) => {
      const len = b - a;
      if (len <= 0.02) return;
      const cz = (a + b) / 2;
      addBox(WALL_T, WALL_TOP - FLOOR_Y, len, x, (WALL_TOP + FLOOR_Y) / 2, cz, plasterWallMat, {
        collide: true,
      });
      if (exteriorStoneTrim) {
        addBox(WALL_T + 0.05, 0.72, len + 0.02, x, FLOOR_Y + 0.36, cz, stoneMat);
      }
    };

    for (const h of sorted) {
      addSolidSegment(cursor, h.start);
      const holeLen = h.end - h.start;
      const holeCZ = (h.start + h.end) / 2;
      const headY = h.headY ?? (h.kind === 'door' ? 3.85 : 3.95);
      const sillY = h.sillY ?? (h.kind === 'door' ? FLOOR_Y : FLOOR_Y + 0.75);

      const headH = WALL_TOP - headY;
      if (headH > 0.04) {
        addBox(WALL_T, headH, holeLen, x, headY + headH / 2, holeCZ, plasterWallMat);
      }

      if (h.kind === 'window') {
        const sillH = sillY - FLOOR_Y;
        if (sillH > 0.04) {
          addBox(WALL_T, sillH, holeLen, x, FLOOR_Y + sillH / 2, holeCZ, plasterWallMat, {
            collide: true,
          });
          if (exteriorStoneTrim) {
            addBox(WALL_T + 0.05, Math.min(0.72, sillH), holeLen + 0.02, x, FLOOR_Y + Math.min(0.72, sillH) / 2, holeCZ, stoneMat);
          }
        }
        const winH = headY - sillY;
        addBox(WALL_T + 0.08, 0.07, holeLen, x, sillY + 0.035, holeCZ, bronzeFrameMat);
        addBox(WALL_T + 0.08, 0.07, holeLen, x, headY - 0.035, holeCZ, bronzeFrameMat);
        addBox(WALL_T + 0.06, winH, 0.08, x, sillY + winH / 2, h.start + 0.04, bronzeFrameMat);
        addBox(WALL_T + 0.06, winH, 0.08, x, sillY + winH / 2, h.end - 0.04, bronzeFrameMat);
        if (holeLen > 2.4) {
          addBox(WALL_T * 0.6, winH, 0.06, x, sillY + winH / 2, holeCZ, bronzeFrameMat, { shadowCast: false });
        }
        addBox(0.04, winH - 0.08, holeLen - 0.08, x, sillY + winH / 2, holeCZ, glassMat, {
          shadowCast: false,
          shadowReceive: false,
          renderOrder: 5,
        });
      } else {
        const doorH = headY - FLOOR_Y;
        addBox(WALL_T + 0.08, 0.1, holeLen + 0.14, x, headY - 0.04, holeCZ, timberBeamMat);
        addBox(WALL_T + 0.08, doorH, 0.1, x, FLOOR_Y + doorH / 2, h.start + 0.05, timberBeamMat);
        addBox(WALL_T + 0.08, doorH, 0.1, x, FLOOR_Y + doorH / 2, h.end - 0.05, timberBeamMat);
      }

      cursor = h.end;
    }
    addSolidSegment(cursor, zEnd);
  };

  // 4. Exterior Perimeter Walls (spacious windows + 3.8m front & 3.6m rear open double entrances)
  buildXWall(
    7.0,
    -13.0,
    13.0,
    [
      { start: -11.4, end: -7.0, kind: 'window' },
      { start: -4.8, end: -2.5, kind: 'window' },
      { start: -1.9, end: 1.9, kind: 'door', headY: 3.95 }, // Grand wide front entrance
      { start: 2.5, end: 4.8, kind: 'window' },
      { start: 7.0, end: 11.4, kind: 'window' },
    ],
    true
  );

  buildXWall(
    -9.0,
    -13.0,
    13.0,
    [
      { start: -11.4, end: -7.0, kind: 'window' },
      { start: -4.8, end: -2.5, kind: 'window' },
      { start: -1.8, end: 1.8, kind: 'door', headY: 3.95 }, // Wide rear garden terrace entrance
      { start: 2.5, end: 4.8, kind: 'window' },
      { start: 7.0, end: 11.4, kind: 'window' },
    ],
    true
  );

  // West Studio wall: fully solid backing for the enlarged floor-to-ceiling 6-panel cinema video wall
  buildZWall(-13.0, -9.0, 7.0, [], true);

  buildZWall(
    13.0,
    -9.0,
    7.0,
    [
      { start: -7.0, end: -2.2, kind: 'window' },
      { start: 0.4, end: 5.2, kind: 'window' },
    ],
    true
  );

  // Corner exterior stone architectural pilasters
  const corners: Array<[number, number]> = [
    [-13.0, 7.0],
    [13.0, 7.0],
    [-13.0, -9.0],
    [13.0, -9.0],
  ];
  for (const [cx, cz] of corners) {
    addBox(0.68, WALL_TOP - FLOOR_Y + 0.12, 0.68, cx, (WALL_TOP + FLOOR_Y) / 2, cz, stoneMat, {
      collide: true,
    });
  }

  // 5. Interior Partition Walls dividing West Gallery, Central Great Hall, and East Front/Back Rooms
  // All interior portals are 3.0m–3.4m wide for unobstructed flow & zero furniture
  buildZWall(-5.5, -8.83, 6.83, [{ start: -2.7, end: 0.7, kind: 'door', headY: 3.75 }]);
  buildZWall(5.5, -8.83, 6.83, [
    { start: -6.2, end: -3.2, kind: 'door', headY: 3.75 },
    { start: 1.6, end: 4.6, kind: 'door', headY: 3.75 },
  ]);
  buildXWall(-1.0, 5.67, 12.83, [{ start: 7.7, end: 10.7, kind: 'door', headY: 3.75 }]);

  // 6. Exposed Ceiling Rafters, Skylight Opening & Warm Recessed Lighting
  // Outer ceiling soffits over West Wing, East Wing, and Front/Rear edges of Great Hall (leaving central skylight open to sky dome!)
  addBox(7.8, 0.14, 16.4, -9.3, WALL_TOP + 0.05, -1.0, ceilingSoffitMat);
  addBox(7.8, 0.14, 16.4, 9.3, WALL_TOP + 0.05, -1.0, ceilingSoffitMat);
  addBox(11.4, 0.14, 5.2, 0, WALL_TOP + 0.05, -6.6, ceilingSoffitMat);
  addBox(11.4, 0.14, 5.2, 0, WALL_TOP + 0.05, 4.6, ceilingSoffitMat);

  // Structural exposed timber ceiling beams spanning X across the Great Hall & wings
  for (let bz = -7.6; bz <= 5.8; bz += 2.68) {
    addBox(25.8, 0.24, 0.22, 0, WALL_TOP - 0.1, bz, timberBeamMat);
  }

  // Skylight frame & glass panel at center (X in [-4.5, +4.5], Z in [-4.0, +2.0])
  addBox(9.4, 0.22, 0.22, 0, WALL_TOP + 0.1, -4.0, bronzeFrameMat);
  addBox(9.4, 0.22, 0.22, 0, WALL_TOP + 0.1, 2.0, bronzeFrameMat);
  addBox(0.22, 0.22, 6.2, -4.6, WALL_TOP + 0.1, -1.0, bronzeFrameMat);
  addBox(0.22, 0.22, 6.2, 4.6, WALL_TOP + 0.1, -1.0, bronzeFrameMat);
  addBox(9.0, 0.04, 5.8, 0, WALL_TOP + 0.16, -1.0, glassMat, {
    shadowCast: false,
    shadowReceive: false,
    renderOrder: 6,
  });

  // 7. Gabled Architectural Roof with Deep Protective Overhangs + Porch Canopy Roof
  // Roof covers Z from -10.3 to +12.2 (including front covered porch!) with ridge along X at Z = +0.95
  const ridgeZ = 0.95;
  const eaveY = WALL_TOP + 0.12;
  const ridgeY = WALL_TOP + 2.85;
  const halfSpanBack = ridgeZ - -10.3; // 11.25m
  const halfSpanFront = 12.2 - ridgeZ; // 11.25m (symmetric!)
  const slopeRise = ridgeY - eaveY; // 2.73m
  const slopeAngle = Math.atan2(slopeRise, halfSpanFront);
  const slopeLen = Math.hypot(halfSpanFront, slopeRise);
  const roofWidth = 28.4; // overhangs X = ±14.2

  const skyZ0 = -4.0;
  const skyZ1 = 2.0;

  // Back roof slope (Z from -10.3 to +0.95) in 3 pieces so central skylight stays open
  const backLeftSlope = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.22, slopeLen), slateMat);
  backLeftSlope.position.set(-9.4, (eaveY + ridgeY) / 2, ridgeZ - halfSpanBack / 2);
  backLeftSlope.rotation.x = -slopeAngle;
  backLeftSlope.castShadow = castShadow;
  backLeftSlope.receiveShadow = true;
  group.add(backLeftSlope);

  const backRightSlope = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.22, slopeLen), slateMat);
  backRightSlope.position.set(9.4, (eaveY + ridgeY) / 2, ridgeZ - halfSpanBack / 2);
  backRightSlope.rotation.x = -slopeAngle;
  backRightSlope.castShadow = castShadow;
  backRightSlope.receiveShadow = true;
  group.add(backRightSlope);

  const backLowerSpanZ = skyZ0 - -10.3; // 6.3m
  const backLowerSlopeLen = backLowerSpanZ / Math.cos(slopeAngle);
  const backLowerMidZ = (-10.3 + skyZ0) / 2;
  const backLowerMidY = ridgeY - ((ridgeZ - backLowerMidZ) / halfSpanBack) * slopeRise;
  const backCenterLowerSlope = new THREE.Mesh(
    new THREE.BoxGeometry(9.2, 0.22, backLowerSlopeLen),
    slateMat
  );
  backCenterLowerSlope.position.set(0, backLowerMidY, backLowerMidZ);
  backCenterLowerSlope.rotation.x = -slopeAngle;
  backCenterLowerSlope.castShadow = castShadow;
  backCenterLowerSlope.receiveShadow = true;
  group.add(backCenterLowerSlope);

  // Front roof slope (Z from +0.95 to +12.2) with cutout skylight framing around center
  const frontLeftSlope = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.22, slopeLen), slateMat);
  frontLeftSlope.position.set(-9.4, (eaveY + ridgeY) / 2, ridgeZ + halfSpanFront / 2);
  frontLeftSlope.rotation.x = slopeAngle;
  frontLeftSlope.castShadow = castShadow;
  frontLeftSlope.receiveShadow = true;
  group.add(frontLeftSlope);

  const frontRightSlope = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.22, slopeLen), slateMat);
  frontRightSlope.position.set(9.4, (eaveY + ridgeY) / 2, ridgeZ + halfSpanFront / 2);
  frontRightSlope.rotation.x = slopeAngle;
  frontRightSlope.castShadow = castShadow;
  frontRightSlope.receiveShadow = true;
  group.add(frontRightSlope);

  // Center front overhang strip over porch (Z from skyZ1 = +2.0 to +12.2)
  const porchSpanZ = 12.2 - skyZ1;
  const porchSlopeLen = porchSpanZ / Math.cos(slopeAngle);
  const porchMidZ = (skyZ1 + 12.2) / 2;
  const porchMidY = ridgeY - ((porchMidZ - ridgeZ) / halfSpanFront) * slopeRise;
  const frontCenterLowerSlope = new THREE.Mesh(
    new THREE.BoxGeometry(9.2, 0.22, porchSlopeLen),
    slateMat
  );
  frontCenterLowerSlope.position.set(0, porchMidY, porchMidZ);
  frontCenterLowerSlope.rotation.x = slopeAngle;
  frontCenterLowerSlope.castShadow = castShadow;
  frontCenterLowerSlope.receiveShadow = true;
  group.add(frontCenterLowerSlope);

  // Translucent skylight glass across central ridge gap (Z from -4.0 to +2.0, X from -4.6 to +4.6)
  const skyBackZ = 0.95 - skyZ0; // 4.95
  const skyFrontZ = skyZ1 - 0.95; // 1.05
  const skyBackSlope = new THREE.Mesh(
    new THREE.BoxGeometry(9.2, 0.06, skyBackZ / Math.cos(slopeAngle)),
    glassMat
  );
  skyBackSlope.position.set(0, ridgeY - (skyBackZ / 2 / halfSpanBack) * slopeRise, 0.95 - skyBackZ / 2);
  skyBackSlope.rotation.x = -slopeAngle;
  skyBackSlope.renderOrder = 6;
  group.add(skyBackSlope);

  const skyFrontSlope = new THREE.Mesh(
    new THREE.BoxGeometry(9.2, 0.06, skyFrontZ / Math.cos(slopeAngle)),
    glassMat
  );
  skyFrontSlope.position.set(0, ridgeY - (skyFrontZ / 2 / halfSpanFront) * slopeRise, 0.95 + skyFrontZ / 2);
  skyFrontSlope.rotation.x = slopeAngle;
  skyFrontSlope.renderOrder = 6;
  group.add(skyFrontSlope);

  // Timber ridge cap & gable end triangles (West X = -13.0 and East X = +13.0)
  addBox(roofWidth + 0.1, 0.2, 0.34, 0, ridgeY + 0.08, ridgeZ, bronzeFrameMat);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-halfSpanBack, 0);
  gableShape.lineTo(halfSpanFront, 0);
  gableShape.lineTo(0, slopeRise);
  gableShape.closePath();

  const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
    depth: 0.32,
    bevelEnabled: false,
  });
  gableGeo.rotateY(Math.PI / 2);

  const gableWest = new THREE.Mesh(gableGeo, plasterWallMat);
  gableWest.position.set(-13.16, eaveY - 0.06, ridgeZ);
  gableWest.castShadow = castShadow;
  gableWest.receiveShadow = true;
  group.add(gableWest);

  const gableEast = new THREE.Mesh(gableGeo, plasterWallMat);
  gableEast.position.set(12.84, eaveY - 0.06, ridgeZ);
  gableEast.castShadow = castShadow;
  gableEast.receiveShadow = true;
  group.add(gableEast);

  // 8. Architectural Ceiling Recessed Fixture Trims & Warm Interior Lights (zero furniture!)
  const interiorLights: Array<[number, number]> = [
    [0, -1.0], // Great Hall
    [-9.2, -1.0], // West Gallery
    [9.2, 2.8], // East Front Studio
    [9.2, -5.0], // East Back Room
  ];
  for (const [lx, lz] of interiorLights) {
    addBox(1.1, 0.05, 0.32, lx, WALL_TOP - 0.02, lz, lampGlowMat, {
      shadowCast: false,
      shadowReceive: false,
    });
    const pt = new THREE.PointLight('#ffebc8', 5.5, 22, 1.5);
    pt.position.set(lx, WALL_TOP - 0.45, lz);
    pt.castShadow = false; // Stay well within <= 3 shadow casters rule
    group.add(pt);
  }

  // Porch warm downlight strips under porch soffit
  for (const px of [-6.0, 0, 6.0]) {
    addBox(0.9, 0.05, 0.22, px, FLOOR_Y + 4.35, 9.2, lampGlowMat, {
      shadowCast: false,
      shadowReceive: false,
    });
  }

  // 9. Exterior Architectural Stepping Stones from Front Yard up to Front Stairs
  for (let i = 0; i < 4; i += 1) {
    addBox(2.4, 0.05, 0.95, 0, 0.025, 14.1 + i * 1.35, stoneMat, { shadowCast: false });
  }

  // 9.5 Dedicated In-Game Studio Room (West Wing) with 6 Interactive Wall-Mounted Display Panels
  const studioPanels: StudioPanelSlot[] = [];
  const studioBackMat = new THREE.MeshStandardMaterial({
    color: '#1b2029',
    roughness: 0.86,
    metalness: 0.08,
  });
  const studioSlatMat = new THREE.MeshStandardMaterial({
    color: '#5a3d26',
    roughness: 0.68,
    metalness: 0.04,
  });
  const studioMatFloorMat = new THREE.MeshStandardMaterial({
    color: '#282f3a',
    roughness: 0.82,
    metalness: 0.06,
  });
  const studioBezelMat = new THREE.MeshStandardMaterial({
    color: '#11151d',
    roughness: 0.32,
    metalness: 0.72,
  });
  const studioLedCoveMat = new THREE.MeshStandardMaterial({
    color: '#7dd3fc',
    emissive: '#38bdf8',
    emissiveIntensity: 0.85,
    roughness: 0.25,
    metalness: 0.0,
  });

  // Flush matte studio floor zone directly in front of the 6-screen cinema wall
  addBox(6.6, 0.015, 13.0, -9.45, FLOOR_Y + 0.038, -1.0, studioMatFloorMat, {
    shadowCast: false,
  });

  // Solid acoustic feature wall backing the 6 giant panels (flush against West wall X = -12.83)
  addBox(0.12, 4.18, 11.9, -12.77, FLOOR_Y + 2.13, -1.0, studioBackMat, {
    shadowCast: false,
  });
  // Horizontal dark bronze cove trim + soft backlit LED accents top and bottom
  addBox(0.16, 0.08, 12.0, -12.75, FLOOR_Y + 4.24, -1.0, studioBezelMat, { shadowCast: false });
  addBox(0.16, 0.08, 12.0, -12.75, FLOOR_Y + 0.08, -1.0, studioBezelMat, { shadowCast: false });
  addBox(0.05, 0.035, 11.6, -12.69, FLOOR_Y + 4.17, -1.0, studioLedCoveMat, { shadowCast: false });
  addBox(0.05, 0.035, 11.6, -12.69, FLOOR_Y + 0.14, -1.0, studioLedCoveMat, { shadowCast: false });

  // Vertical warm walnut acoustic slats flanking both sides of the video wall
  for (let i = 0; i < 4; i += 1) {
    addBox(0.08, 4.06, 0.09, -12.72, FLOOR_Y + 2.13, 4.8 - i * 0.16, studioSlatMat, {
      shadowCast: false,
    });
    addBox(0.08, 4.06, 0.09, -12.72, FLOOR_Y + 2.13, -6.8 + i * 0.16, studioSlatMat, {
      shadowCast: false,
    });
  }

  // Overhead studio track-light bar + 3 angled cylindrical spotlight cans pointing at the wall
  addBox(0.1, 0.08, 10.6, -10.55, WALL_TOP - 0.24, -1.0, studioBezelMat, { shadowCast: false });
  for (const sz of [2.54, -1.0, -4.54]) {
    const can = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.13, 0.28, 12),
      studioBezelMat
    );
    can.position.set(-10.55, WALL_TOP - 0.4, sz);
    can.rotation.z = -Math.PI * 0.28; // tilted toward West studio wall (-X)
    can.castShadow = false;
    group.add(can);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.085, 12), lampGlowMat);
    lens.position.set(-10.65, WALL_TOP - 0.48, sz);
    lens.rotation.y = -Math.PI / 2;
    lens.rotation.z = -Math.PI * 0.28;
    group.add(lens);
  }

  // 6 large cinema-scale 16:9 wall-mounted studio display panels (2 rows × 3 columns, facing +X)
  // Ordered left-to-right from viewer's perspective inside the room (+Z -> -Z), top row then bottom row
  const panelPositions: Array<{ y: number; z: number }> = [
    { y: FLOOR_Y + 3.23, z: 2.54 },  // 01 top-left
    { y: FLOOR_Y + 3.23, z: -1.0 },  // 02 top-center
    { y: FLOOR_Y + 3.23, z: -4.54 }, // 03 top-right
    { y: FLOOR_Y + 1.13, z: 2.54 },  // 04 bottom-left
    { y: FLOOR_Y + 1.13, z: -1.0 },  // 05 bottom-center
    { y: FLOOR_Y + 1.13, z: -4.54 }, // 06 bottom-right
  ];

  const SCREEN_W = 3.20;
  const SCREEN_H = 1.80;

  panelPositions.forEach((pos, idx) => {
    // Outer metallic frame bezel
    addBox(0.07, SCREEN_H + 0.14, SCREEN_W + 0.14, -12.69, pos.y, pos.z, studioBezelMat, {
      shadowCast: false,
    });

    // Subtle status LED strip along bottom edge of each screen frame
    const ledMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      emissive: '#1e293b',
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.1,
    });
    const accentLedMesh = addBox(0.04, 0.028, 0.72, -12.645, pos.y - SCREEN_H / 2 - 0.048, pos.z, ledMat, {
      shadowCast: false,
      shadowReceive: false,
    });

    // High-resolution 1024x576 CanvasTexture for razor-sharp in-game screenshots/images
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 576;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawStudioStandbyCanvas(ctx, 1024, 576, idx + 1);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.anisotropy = maxAnisotropy;

    const screenMat = new THREE.MeshStandardMaterial({
      map: texture,
      emissive: '#ffffff',
      emissiveMap: texture,
      emissiveIntensity: 0.48,
      roughness: 0.22,
      metalness: 0.05,
    });

    const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), screenMat);
    screenMesh.position.set(-12.648, pos.y, pos.z);
    screenMesh.rotation.y = Math.PI / 2; // Front normal faces +X; left-to-right reads correctly from inside the room!
    screenMesh.userData = { kind: 'studioPanel', panelIndex: idx };
    group.add(screenMesh);

    studioPanels.push({
      index: idx,
      screenMesh,
      canvas,
      ctx,
      texture,
      accentLedMesh,
      lastRenderedSrc: '',
      loadToken: 0,
    });
  });

  // 10. Exact Analytical Floor & Stair Height Sampler
  const sampleFloorY = (worldX: number, worldZ: number): number => {
    const lx = worldX - position.x;
    const lz = worldZ - position.z;

    // Inside main interior floor or front porch deck
    if (lx >= -13.0 && lx <= 13.0 && lz >= -9.0 && lz <= 11.45) {
      return FLOOR_Y + 0.03;
    }
    // Front stairs ramp (X in [-3.2, +3.2], Z in [11.45, 13.25])
    if (lx >= -3.25 && lx <= 3.25 && lz > 11.45 && lz <= 13.25) {
      const t = 1 - (lz - 11.45) / (13.25 - 11.45);
      return Math.max(0, Math.min(1, t)) * (FLOOR_Y + 0.02);
    }
    // Rear terrace deck (X in [-6.5, +6.5], Z in [-12.4, -9.0])
    if (lx >= -6.5 && lx <= 6.5 && lz >= -12.4 && lz < -9.0) {
      return FLOOR_Y + 0.02;
    }
    // Rear stairs ramp (X in [-2.85, +2.85], Z in [-14.0, -12.4])
    if (lx >= -2.85 && lx <= 2.85 && lz >= -14.0 && lz < -12.4) {
      const t = (lz - -14.0) / (-12.4 - -14.0);
      return Math.max(0, Math.min(1, t)) * (FLOOR_Y + 0.02);
    }
    return 0;
  };

  return {
    group,
    colliders,
    sampleFloorY,
    studioPanels,
    footprint: {
      minX: position.x - 13.4,
      maxX: position.x + 13.4,
      minZ: position.z - 14.0,
      maxZ: position.z + 13.6,
    },
  };
}

export function drawStudioStandbyCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  panelNumber: number
): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#0c1320');
  grad.addColorStop(1, '#121b2d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = 48; gx < w; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 48; gy < h; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Corner viewfinder brackets
  const m = 28;
  const bl = 26;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(m, m + bl); ctx.lineTo(m, m); ctx.lineTo(m + bl, m);
  ctx.moveTo(w - m - bl, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + bl);
  ctx.moveTo(m, h - m - bl); ctx.lineTo(m, h - m); ctx.lineTo(m + bl, h - m);
  ctx.moveTo(w - m - bl, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - bl);
  ctx.stroke();

  // Centered panel index & discreet label
  const numStr = String(panelNumber).padStart(2, '0');
  ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.font = '700 62px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numStr, w / 2, h / 2 - 14);

  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.font = '600 18px Inter, system-ui, sans-serif';
  ctx.fillText(`PAINEL ${numStr}`, w / 2, h / 2 + 38);
}

/**
 * Adds a simple composite 4-part procedural tree anchored bottom-center at (x, 0, z)
 * so the green meadow feels grounded without cluttering camera sightlines.
 */
export function createProceduralTree(
  x: number,
  z: number,
  scale: number,
  castShadow: boolean
): THREE.Group {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);

  const barkMat = new THREE.MeshStandardMaterial({
    color: '#5c412d',
    roughness: 0.92,
    metalness: 0.0,
  });
  const leafDarkMat = new THREE.MeshStandardMaterial({
    color: '#345e2e',
    roughness: 0.85,
    metalness: 0.0,
  });
  const leafLightMat = new THREE.MeshStandardMaterial({
    color: '#46763c',
    roughness: 0.82,
    metalness: 0.0,
  });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 2.8, 8), barkMat);
  trunk.position.y = 1.4;
  trunk.castShadow = castShadow;
  trunk.receiveShadow = true;
  tree.add(trunk);

  const crown1 = new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.6, 8), leafDarkMat);
  crown1.position.y = 3.2;
  crown1.castShadow = castShadow;
  crown1.receiveShadow = true;
  tree.add(crown1);

  const crown2 = new THREE.Mesh(new THREE.ConeGeometry(1.38, 2.3, 8), leafLightMat);
  crown2.position.y = 4.6;
  crown2.castShadow = castShadow;
  crown2.receiveShadow = true;
  tree.add(crown2);

  const crown3 = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.85, 8), leafDarkMat);
  crown3.position.y = 5.85;
  crown3.castShadow = castShadow;
  crown3.receiveShadow = true;
  tree.add(crown3);

  tree.scale.setScalar(scale);
  return tree;
}
