import type { HouseObjectId, HouseState, RoomId } from './houseData';

export type SophiaMode = 'idle' | 'chatting' | 'working';
export type SophiaPose = 'standing' | 'walking' | 'interacting' | 'sitting' | 'sleeping';

export interface SophiaWaypoint {
  id: string;
  objectId: HouseObjectId;
  room: Exclude<RoomId, 'overview'>;
  x: number;
  y: number;
  pose: SophiaPose;
  facing: 'left' | 'right';
  label: string;
  durationMs: number;
  applyState?: (prev: HouseState) => HouseState;
}

export type NotebookRoomTarget = 'bedroom' | 'office';

export const OFFICE_CHAT_SPOT = {
  x: 21.35,
  y: 3.55,
  facing: 'left' as const,
  pose: 'standing' as SophiaPose,
  label: 'conversando com você',
};

export const NOTEBOOK_CHAT_SPOTS: Record<
  NotebookRoomTarget,
  { x: number; y: number; facing: 'left' | 'right'; pose: SophiaPose; label: string }
> = {
  bedroom: {
    x: 3.62,
    y: 6.54,
    facing: 'left',
    pose: 'sitting',
    label: 'conversando com você',
  },
  office: {
    x: 17.62,
    y: 6.82,
    facing: 'left',
    pose: 'sitting',
    label: 'conversando com você',
  },
};

export const OFFICE_WORK_DESKS: Array<{
  x: number;
  y: number;
  facing: 'left' | 'right';
  island: 'north' | 'south';
}> = [
  { x: 16.64, y: 2.66, facing: 'left', island: 'north' },
  { x: 18.44, y: 2.66, facing: 'left', island: 'north' },
  { x: 16.64, y: 4.26, facing: 'left', island: 'south' },
  { x: 18.44, y: 4.26, facing: 'left', island: 'south' },
];

/**
 * Curated zero-token autonomous waypoints covering all 6 rooms of the house
 * so soph_I.A naturally visits and interacts with every object locally.
 */
export const HOUSE_WAYPOINTS: SophiaWaypoint[] = [
  // Sala de jogos
  {
    id: 'wp_game_tv',
    objectId: 'game_tv',
    room: 'games',
    x: 2.55,
    y: 1.55,
    pose: 'interacting',
    facing: 'left',
    label: 'jogando na TV',
    durationMs: 6500,
    applyState: (s) => ({ ...s, gameTvChannel: (s.gameTvChannel % 3) + 1 }),
  },
  {
    id: 'wp_arcade',
    objectId: 'arcade',
    room: 'games',
    x: 1.55,
    y: 1.12,
    pose: 'interacting',
    facing: 'left',
    label: 'no fliperama',
    durationMs: 6000,
    applyState: (s) => ({ ...s, arcadeOn: true }),
  },
  {
    id: 'wp_gaming_pc',
    objectId: 'gaming_pc',
    room: 'games',
    x: 1.48,
    y: 3.05,
    pose: 'sitting',
    facing: 'left',
    label: 'no PC gamer',
    durationMs: 6500,
    applyState: (s) => ({ ...s, gamingPcOn: true }),
  },
  {
    id: 'wp_beanbags',
    objectId: 'beanbags',
    room: 'games',
    x: 2.02,
    y: 2.45,
    pose: 'sitting',
    facing: 'right',
    label: 'relaxando no puff',
    durationMs: 5500,
    applyState: (s) => ({ ...s, beanbagsRelax: true }),
  },
  {
    id: 'wp_bookshelf',
    objectId: 'bookshelf',
    room: 'games',
    x: 3.9,
    y: 1.25,
    pose: 'interacting',
    facing: 'right',
    label: 'escolhendo um jogo',
    durationMs: 4800,
    applyState: (s) => ({ ...s, bookshelfOpen: !s.bookshelfOpen }),
  },

  // Sala
  {
    id: 'wp_sofa',
    objectId: 'sofa',
    room: 'living',
    x: 7.45,
    y: 3.12,
    pose: 'sitting',
    facing: 'left',
    label: 'descansando no sofá',
    durationMs: 6500,
    applyState: (s) => ({ ...s, sofaCozy: true, livingTvChannel: s.livingTvChannel || 1 }),
  },
  {
    id: 'wp_living_tv',
    objectId: 'living_tv',
    room: 'living',
    x: 7.85,
    y: 1.18,
    pose: 'interacting',
    facing: 'left',
    label: 'trocando o canal',
    durationMs: 5500,
    applyState: (s) => ({ ...s, livingTvChannel: (s.livingTvChannel % 3) + 1 }),
  },
  {
    id: 'wp_coffee_table',
    objectId: 'coffee_table',
    room: 'living',
    x: 7.55,
    y: 2.52,
    pose: 'interacting',
    facing: 'left',
    label: 'tomando café na sala',
    durationMs: 5200,
    applyState: (s) => ({ ...s, coffeeTableServed: true }),
  },
  {
    id: 'wp_floor_lamp',
    objectId: 'floor_lamp',
    room: 'living',
    x: 8.85,
    y: 1.25,
    pose: 'interacting',
    facing: 'right',
    label: 'ajustando a luz',
    durationMs: 4000,
    applyState: (s) => ({ ...s, floorLampOn: true }),
  },
  {
    id: 'wp_wall_clock',
    objectId: 'wall_clock',
    room: 'living',
    x: 6.25,
    y: 0.98,
    pose: 'interacting',
    facing: 'left',
    label: 'conferindo a hora',
    durationMs: 4000,
    applyState: (s) => ({ ...s, clockNightMode: !s.clockNightMode }),
  },

  // Cozinha
  {
    id: 'wp_fridge',
    objectId: 'fridge',
    room: 'kitchen',
    x: 10.68,
    y: 1.52,
    pose: 'interacting',
    facing: 'left',
    label: 'olhando a geladeira',
    durationMs: 5000,
    applyState: (s) => ({ ...s, fridgeOpen: true }),
  },
  {
    id: 'wp_coffee_maker',
    objectId: 'coffee_maker',
    room: 'kitchen',
    x: 11.58,
    y: 1.38,
    pose: 'interacting',
    facing: 'left',
    label: 'fazendo café',
    durationMs: 5800,
    applyState: (s) => ({ ...s, coffeeBrewing: true }),
  },
  {
    id: 'wp_microwave',
    objectId: 'microwave',
    room: 'kitchen',
    x: 12.32,
    y: 1.38,
    pose: 'interacting',
    facing: 'left',
    label: 'aquecendo lanche',
    durationMs: 5200,
    applyState: (s) => ({ ...s, microwaveOn: true }),
  },
  {
    id: 'wp_stove',
    objectId: 'stove',
    room: 'kitchen',
    x: 13.22,
    y: 1.38,
    pose: 'interacting',
    facing: 'left',
    label: 'cozinhando',
    durationMs: 6500,
    applyState: (s) => ({ ...s, stoveOn: true }),
  },
  {
    id: 'wp_kitchen_sink',
    objectId: 'kitchen_sink',
    room: 'kitchen',
    x: 14.15,
    y: 1.38,
    pose: 'interacting',
    facing: 'left',
    label: 'lavando a louça',
    durationMs: 5200,
    applyState: (s) => ({ ...s, kitchenSinkOn: true }),
  },

  // Quarto
  {
    id: 'wp_wardrobe',
    objectId: 'wardrobe',
    room: 'bedroom',
    x: 1.2,
    y: 6.18,
    pose: 'interacting',
    facing: 'left',
    label: 'organizando o armário',
    durationMs: 5200,
    applyState: (s) => ({ ...s, wardrobeOpen: !s.wardrobeOpen }),
  },
  {
    id: 'wp_bed',
    objectId: 'bed',
    room: 'bedroom',
    x: 1.52,
    y: 7.55,
    pose: 'sleeping',
    facing: 'right',
    label: 'cochilando na cama',
    durationMs: 7000,
    applyState: (s) => ({ ...s, bedMade: false }),
  },
  {
    id: 'wp_night_lamp',
    objectId: 'night_lamp',
    room: 'bedroom',
    x: 1.15,
    y: 9.15,
    pose: 'interacting',
    facing: 'left',
    label: 'acendendo o abajur',
    durationMs: 4000,
    applyState: (s) => ({ ...s, nightLampOn: true }),
  },
  {
    id: 'wp_bedroom_laptop',
    objectId: 'bedroom_laptop',
    room: 'bedroom',
    x: 3.62,
    y: 6.45,
    pose: 'sitting',
    facing: 'left',
    label: 'estudando no notebook',
    durationMs: 6000,
    applyState: (s) => ({ ...s, laptopOn: true }),
  },

  // Banheiro
  {
    id: 'wp_shower',
    objectId: 'shower',
    room: 'bathroom',
    x: 6.08,
    y: 6.08,
    pose: 'interacting',
    facing: 'right',
    label: 'no chuveiro',
    durationMs: 6200,
    applyState: (s) => ({ ...s, showerOn: true }),
  },
  {
    id: 'wp_bath_sink',
    objectId: 'bath_sink',
    room: 'bathroom',
    x: 7.82,
    y: 6.18,
    pose: 'interacting',
    facing: 'left',
    label: 'lavando o rosto',
    durationMs: 4800,
    applyState: (s) => ({ ...s, bathSinkOn: true }),
  },
  {
    id: 'wp_toilet',
    objectId: 'toilet',
    room: 'bathroom',
    x: 6.65,
    y: 7.95,
    pose: 'interacting',
    facing: 'left',
    label: 'usando o banheiro',
    durationMs: 4500,
    applyState: (s) => ({ ...s, toiletOpen: !s.toiletOpen }),
  },
  {
    id: 'wp_towel_rack',
    objectId: 'towel_rack',
    room: 'bathroom',
    x: 8.15,
    y: 7.52,
    pose: 'interacting',
    facing: 'right',
    label: 'pegando a toalha',
    durationMs: 4000,
    applyState: (s) => ({ ...s, towelFresh: !s.towelFresh }),
  },

  // Varanda
  {
    id: 'wp_sliding_door',
    objectId: 'sliding_door',
    room: 'balcony',
    x: 12.1,
    y: 5.75,
    pose: 'interacting',
    facing: 'left',
    label: 'abrindo a varanda',
    durationMs: 4500,
    applyState: (s) => ({ ...s, slidingDoorOpen: true }),
  },
  {
    id: 'wp_lounge_chair',
    objectId: 'lounge_chair',
    room: 'balcony',
    x: 11.65,
    y: 7.58,
    pose: 'sitting',
    facing: 'right',
    label: 'pegando ar na varanda',
    durationMs: 6500,
    applyState: (s) => ({ ...s, loungeChairActive: true }),
  },
  {
    id: 'wp_balcony_plants',
    objectId: 'balcony_plants',
    room: 'balcony',
    x: 13.65,
    y: 8.25,
    pose: 'interacting',
    facing: 'right',
    label: 'regando as plantas',
    durationMs: 5600,
    applyState: (s) => ({ ...s, plantsWatered: true }),
  },
  {
    id: 'wp_string_lights',
    objectId: 'string_lights',
    room: 'balcony',
    x: 12.6,
    y: 6.1,
    pose: 'interacting',
    facing: 'left',
    label: 'curtindo as luzinhas',
    durationMs: 4400,
    applyState: (s) => ({ ...s, stringLightsOn: true }),
  },
  {
    id: 'wp_grill',
    objectId: 'grill',
    room: 'balcony',
    x: 13.1,
    y: 6.65,
    pose: 'interacting',
    facing: 'right',
    label: 'na churrasqueira',
    durationMs: 5600,
    applyState: (s) => ({ ...s, grillOn: true }),
  },
];

/**
 * Clean up transient "running" states after soph_I.A finishes visiting an object
 * so appliances don't all stay stuck ON forever while she roams.
 */
export function cleanupWaypointState(wp: SophiaWaypoint, prev: HouseState): HouseState {
  switch (wp.objectId) {
    case 'fridge':
      return { ...prev, fridgeOpen: false };
    case 'kitchen_sink':
      return { ...prev, kitchenSinkOn: false };
    case 'bath_sink':
      return { ...prev, bathSinkOn: false };
    case 'shower':
      return { ...prev, showerOn: false };
    case 'microwave':
      return { ...prev, microwaveOn: false };
    case 'toilet':
      return { ...prev, toiletOpen: false };
    case 'arcade':
      return { ...prev, arcadeOn: false };
    default:
      return prev;
  }
}
