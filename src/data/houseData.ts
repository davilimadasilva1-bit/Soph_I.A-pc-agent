export type RoomId =
  | 'overview'
  | 'games'
  | 'living'
  | 'kitchen'
  | 'bedroom'
  | 'bathroom'
  | 'balcony'
  | 'office';

export interface RoomDefinition {
  id: Exclude<RoomId, 'overview'>;
  label: string;
  wallColor: string;
  viewBox: string;
}

export const OVERVIEW_VIEWBOX = '30 10 1630 925';

export const ROOM_DEFINITIONS: RoomDefinition[] = [
  { id: 'games', label: 'Sala de jogos', wallColor: '#ff8b6b', viewBox: '270 30 540 345' },
  { id: 'living', label: 'Sala', wallColor: '#f27873', viewBox: '490 135 540 345' },
  { id: 'kitchen', label: 'Cozinha', wallColor: '#5c97d8', viewBox: '700 245 550 355' },
  { id: 'bedroom', label: 'Quarto', wallColor: '#e46f76', viewBox: '55 145 540 350' },
  { id: 'bathroom', label: 'Banheiro', wallColor: '#8ecae6', viewBox: '270 255 540 350' },
  { id: 'balcony', label: 'Varanda', wallColor: '#82c8b8', viewBox: '490 365 540 350' },
  { id: 'office', label: 'Escritório', wallColor: '#4c86c6', viewBox: '715 335 935 585' },
];

export type HouseObjectId =
  // Sala de jogos
  | 'game_tv'
  | 'arcade'
  | 'gaming_pc'
  | 'beanbags'
  | 'bookshelf'
  // Sala
  | 'sofa'
  | 'living_tv'
  | 'coffee_table'
  | 'floor_lamp'
  | 'wall_clock'
  // Cozinha
  | 'fridge'
  | 'stove'
  | 'coffee_maker'
  | 'microwave'
  | 'kitchen_sink'
  // Quarto
  | 'bed'
  | 'night_lamp'
  | 'wardrobe'
  | 'bedroom_laptop'
  // Banheiro
  | 'shower'
  | 'bath_sink'
  | 'toilet'
  | 'towel_rack'
  // Varanda
  | 'sliding_door'
  | 'lounge_chair'
  | 'balcony_plants'
  | 'string_lights'
  | 'grill'
  // Escritório
  | 'office_glass_door'
  | 'office_desks_north'
  | 'office_desks_south'
  | 'office_chairs'
  | 'office_exec_desk'
  | 'office_tv'
  | 'office_coffee'
  | 'office_water_cooler'
  | 'office_meeting_table'
  | 'office_whiteboard';

export interface HouseState {
  // Sala de jogos
  gameTvChannel: number; // 0 = off, 1..3 = games
  arcadeOn: boolean;
  gamingPcOn: boolean;
  beanbagsRelax: boolean;
  bookshelfOpen: boolean;
  // Sala
  sofaCozy: boolean;
  livingTvChannel: number; // 0 = off, 1..3 = channels
  coffeeTableServed: boolean;
  floorLampOn: boolean;
  clockNightMode: boolean;
  // Cozinha
  fridgeOpen: boolean;
  stoveOn: boolean;
  coffeeBrewing: boolean;
  microwaveOn: boolean;
  kitchenSinkOn: boolean;
  // Quarto
  bedMade: boolean;
  nightLampOn: boolean;
  wardrobeOpen: boolean;
  laptopOn: boolean;
  // Banheiro
  showerOn: boolean;
  bathSinkOn: boolean;
  toiletOpen: boolean;
  towelFresh: boolean;
  // Varanda
  slidingDoorOpen: boolean;
  loungeChairActive: boolean;
  plantsWatered: boolean;
  stringLightsOn: boolean;
  grillOn: boolean;
  // Escritório
  officeDoorOpen: boolean;
  officeDesksNorthOn: boolean;
  officeDesksSouthOn: boolean;
  officeChairsAligned: boolean;
  officeExecOn: boolean;
  officeTvChannel: number; // 0 = off, 1..3 = slides/modes
  officeCoffeeBrewing: boolean;
  officeWaterActive: boolean;
  officeMeetingReady: boolean;
  officeWhiteboardMode: number; // 0 = clean, 1 = diagram, 2 = tasks
}

export const INITIAL_HOUSE_STATE: HouseState = {
  gameTvChannel: 1,
  arcadeOn: false,
  gamingPcOn: true,
  beanbagsRelax: false,
  bookshelfOpen: false,

  sofaCozy: false,
  livingTvChannel: 0,
  coffeeTableServed: false,
  floorLampOn: true,
  clockNightMode: false,

  fridgeOpen: false,
  stoveOn: false,
  coffeeBrewing: false,
  microwaveOn: false,
  kitchenSinkOn: false,

  bedMade: true,
  nightLampOn: false,
  wardrobeOpen: false,
  laptopOn: false,

  showerOn: false,
  bathSinkOn: false,
  toiletOpen: false,
  towelFresh: true,

  slidingDoorOpen: false,
  loungeChairActive: false,
  plantsWatered: false,
  stringLightsOn: true,
  grillOn: false,

  officeDoorOpen: true,
  officeDesksNorthOn: true,
  officeDesksSouthOn: true,
  officeChairsAligned: true,
  officeExecOn: true,
  officeTvChannel: 1,
  officeCoffeeBrewing: true,
  officeWaterActive: false,
  officeMeetingReady: false,
  officeWhiteboardMode: 1,
};

export interface HouseObjectMeta {
  id: HouseObjectId;
  room: Exclude<RoomId, 'overview'>;
  name: string;
  getStatusLabel: (state: HouseState) => string;
  getActionLabel: (state: HouseState) => string;
  toggle: (state: HouseState) => HouseState;
  soundType: 'click' | 'water' | 'light' | 'game' | 'door' | 'warm';
}

const GAME_TITLES = ['Desligado', 'Corrida espacial', 'Bloco retro', 'Arena arcade'];
const TV_CHANNELS = ['Desligada', 'Filme noturno', 'Música lo-fi', 'Clima & notícias'];
const OFFICE_TV_MODES = ['Desligada', 'Painel de metas', 'Código ao vivo', 'Videoconferência'];
const WHITEBOARD_MODES = ['Limpo', 'Diagrama de projeto', 'Lista de tarefas'];

export const HOUSE_OBJECTS: HouseObjectMeta[] = [
  // Sala de jogos
  {
    id: 'game_tv',
    room: 'games',
    name: 'TV Gamer & Console',
    getStatusLabel: (s) => GAME_TITLES[s.gameTvChannel] || 'Desligado',
    getActionLabel: (s) =>
      s.gameTvChannel === 0 ? 'Ligar jogo' : s.gameTvChannel === 3 ? 'Desligar TV' : 'Trocar jogo',
    toggle: (s) => ({ ...s, gameTvChannel: (s.gameTvChannel + 1) % 4 }),
    soundType: 'game',
  },
  {
    id: 'arcade',
    room: 'games',
    name: 'Fliperama',
    getStatusLabel: (s) => (s.arcadeOn ? 'Ligado · jogando' : 'Em espera'),
    getActionLabel: (s) => (s.arcadeOn ? 'Pausar fliperama' : 'Ligar fliperama'),
    toggle: (s) => ({ ...s, arcadeOn: !s.arcadeOn }),
    soundType: 'game',
  },
  {
    id: 'gaming_pc',
    room: 'games',
    name: 'Setup PC Gamer',
    getStatusLabel: (s) => (s.gamingPcOn ? 'Ligado · RGB ativo' : 'Desligado'),
    getActionLabel: (s) => (s.gamingPcOn ? 'Desligar PC' : 'Ligar PC'),
    toggle: (s) => ({ ...s, gamingPcOn: !s.gamingPcOn }),
    soundType: 'click',
  },
  {
    id: 'beanbags',
    room: 'games',
    name: 'Puffs do tapete',
    getStatusLabel: (s) => (s.beanbagsRelax ? 'Controles prontos' : 'Arrumados'),
    getActionLabel: (s) => (s.beanbagsRelax ? 'Guardar controles' : 'Preparar partida'),
    toggle: (s) => ({ ...s, beanbagsRelax: !s.beanbagsRelax }),
    soundType: 'game',
  },
  {
    id: 'bookshelf',
    room: 'games',
    name: 'Estante de jogos',
    getStatusLabel: (s) => (s.bookshelfOpen ? 'Gaveta aberta · jogo fora' : 'Organizada'),
    getActionLabel: (s) => (s.bookshelfOpen ? 'Guardar jogo' : 'Pegar jogo'),
    toggle: (s) => ({ ...s, bookshelfOpen: !s.bookshelfOpen }),
    soundType: 'door',
  },

  // Sala
  {
    id: 'sofa',
    room: 'living',
    name: 'Sofá da sala',
    getStatusLabel: (s) => (s.sofaCozy ? 'Manta e almofadas' : 'Arrumado'),
    getActionLabel: (s) => (s.sofaCozy ? 'Arrumar sofá' : 'Modo conforto'),
    toggle: (s) => ({ ...s, sofaCozy: !s.sofaCozy }),
    soundType: 'click',
  },
  {
    id: 'living_tv',
    room: 'living',
    name: 'Smart TV',
    getStatusLabel: (s) => TV_CHANNELS[s.livingTvChannel] || 'Desligada',
    getActionLabel: (s) =>
      s.livingTvChannel === 0 ? 'Ligar TV' : s.livingTvChannel === 3 ? 'Desligar TV' : 'Próximo canal',
    toggle: (s) => ({ ...s, livingTvChannel: (s.livingTvChannel + 1) % 4 }),
    soundType: 'click',
  },
  {
    id: 'coffee_table',
    room: 'living',
    name: 'Mesa de centro',
    getStatusLabel: (s) => (s.coffeeTableServed ? 'Café servido' : 'Vazia'),
    getActionLabel: (s) => (s.coffeeTableServed ? 'Recolher xícara' : 'Servir café'),
    toggle: (s) => ({ ...s, coffeeTableServed: !s.coffeeTableServed }),
    soundType: 'warm',
  },
  {
    id: 'floor_lamp',
    room: 'living',
    name: 'Luminária de piso',
    getStatusLabel: (s) => (s.floorLampOn ? 'Acesa' : 'Apagada'),
    getActionLabel: (s) => (s.floorLampOn ? 'Apagar luz' : 'Acender luz'),
    toggle: (s) => ({ ...s, floorLampOn: !s.floorLampOn }),
    soundType: 'light',
  },
  {
    id: 'wall_clock',
    room: 'living',
    name: 'Relógio de parede',
    getStatusLabel: (s) => (s.clockNightMode ? 'Alarme noturno 22:30' : 'Horário diurno 14:15'),
    getActionLabel: (s) => (s.clockNightMode ? 'Mudar para dia' : 'Mudar para noite'),
    toggle: (s) => ({ ...s, clockNightMode: !s.clockNightMode }),
    soundType: 'click',
  },

  // Cozinha
  {
    id: 'fridge',
    room: 'kitchen',
    name: 'Geladeira',
    getStatusLabel: (s) => (s.fridgeOpen ? 'Porta aberta · luz acesa' : 'Fechada'),
    getActionLabel: (s) => (s.fridgeOpen ? 'Fechar geladeira' : 'Abrir geladeira'),
    toggle: (s) => ({ ...s, fridgeOpen: !s.fridgeOpen }),
    soundType: 'door',
  },
  {
    id: 'stove',
    room: 'kitchen',
    name: 'Fogão',
    getStatusLabel: (s) => (s.stoveOn ? 'Fogo aceso · panela fervendo' : 'Desligado'),
    getActionLabel: (s) => (s.stoveOn ? 'Desligar fogo' : 'Acender fogão'),
    toggle: (s) => ({ ...s, stoveOn: !s.stoveOn }),
    soundType: 'warm',
  },
  {
    id: 'coffee_maker',
    room: 'kitchen',
    name: 'Cafeteira',
    getStatusLabel: (s) => (s.coffeeBrewing ? 'Passando café' : 'Em espera'),
    getActionLabel: (s) => (s.coffeeBrewing ? 'Desligar cafeteira' : 'Fazer café'),
    toggle: (s) => ({ ...s, coffeeBrewing: !s.coffeeBrewing }),
    soundType: 'warm',
  },
  {
    id: 'microwave',
    room: 'kitchen',
    name: 'Micro-ondas',
    getStatusLabel: (s) => (s.microwaveOn ? 'Aquecendo · 01:30' : 'Desligado'),
    getActionLabel: (s) => (s.microwaveOn ? 'Parar aquecimento' : 'Aquecer'),
    toggle: (s) => ({ ...s, microwaveOn: !s.microwaveOn }),
    soundType: 'click',
  },
  {
    id: 'kitchen_sink',
    room: 'kitchen',
    name: 'Pia da cozinha',
    getStatusLabel: (s) => (s.kitchenSinkOn ? 'Torneira aberta' : 'Fechada'),
    getActionLabel: (s) => (s.kitchenSinkOn ? 'Fechar torneira' : 'Abrir torneira'),
    toggle: (s) => ({ ...s, kitchenSinkOn: !s.kitchenSinkOn }),
    soundType: 'water',
  },

  // Quarto
  {
    id: 'bed',
    room: 'bedroom',
    name: 'Cama de casal',
    getStatusLabel: (s) => (s.bedMade ? 'Arrumada' : 'Pronta para dormir'),
    getActionLabel: (s) => (s.bedMade ? 'Desfazer para dormir' : 'Arrumar cama'),
    toggle: (s) => ({ ...s, bedMade: !s.bedMade }),
    soundType: 'click',
  },
  {
    id: 'night_lamp',
    room: 'bedroom',
    name: 'Abajur',
    getStatusLabel: (s) => (s.nightLampOn ? 'Aceso' : 'Apagado'),
    getActionLabel: (s) => (s.nightLampOn ? 'Apagar abajur' : 'Acender abajur'),
    toggle: (s) => ({ ...s, nightLampOn: !s.nightLampOn }),
    soundType: 'light',
  },
  {
    id: 'wardrobe',
    room: 'bedroom',
    name: 'Guarda-roupa',
    getStatusLabel: (s) => (s.wardrobeOpen ? 'Portas abertas' : 'Fechado'),
    getActionLabel: (s) => (s.wardrobeOpen ? 'Fechar portas' : 'Abrir portas'),
    toggle: (s) => ({ ...s, wardrobeOpen: !s.wardrobeOpen }),
    soundType: 'door',
  },
  {
    id: 'bedroom_laptop',
    room: 'bedroom',
    name: 'Escrivaninha & Notebook',
    getStatusLabel: (s) => (s.laptopOn ? 'Tela ligada' : 'Em repouso'),
    getActionLabel: (s) => (s.laptopOn ? 'Fechar notebook' : 'Abrir e ligar'),
    toggle: (s) => ({ ...s, laptopOn: !s.laptopOn }),
    soundType: 'click',
  },

  // Banheiro
  {
    id: 'shower',
    room: 'bathroom',
    name: 'Chuveiro (box de vidro)',
    getStatusLabel: (s) => (s.showerOn ? 'Ligado · vapor quente' : 'Desligado'),
    getActionLabel: (s) => (s.showerOn ? 'Desligar chuveiro' : 'Ligar chuveiro'),
    toggle: (s) => ({ ...s, showerOn: !s.showerOn }),
    soundType: 'water',
  },
  {
    id: 'bath_sink',
    room: 'bathroom',
    name: 'Pia e espelho',
    getStatusLabel: (s) => (s.bathSinkOn ? 'Água corrente · espelho aceso' : 'Desligada'),
    getActionLabel: (s) => (s.bathSinkOn ? 'Fechar pia' : 'Abrir pia e luz'),
    toggle: (s) => ({ ...s, bathSinkOn: !s.bathSinkOn }),
    soundType: 'water',
  },
  {
    id: 'toilet',
    room: 'bathroom',
    name: 'Vaso sanitário',
    getStatusLabel: (s) => (s.toiletOpen ? 'Tampa aberta · descarga' : 'Tampa fechada'),
    getActionLabel: (s) => (s.toiletOpen ? 'Fechar tampa' : 'Abrir / dar descarga'),
    toggle: (s) => ({ ...s, toiletOpen: !s.toiletOpen }),
    soundType: 'water',
  },
  {
    id: 'towel_rack',
    room: 'bathroom',
    name: 'Toalheiro',
    getStatusLabel: (s) => (s.towelFresh ? 'Toalha dobrada' : 'Toalha em uso'),
    getActionLabel: (s) => (s.towelFresh ? 'Usar toalha' : 'Trocar por nova'),
    toggle: (s) => ({ ...s, towelFresh: !s.towelFresh }),
    soundType: 'click',
  },

  // Varanda
  {
    id: 'sliding_door',
    room: 'balcony',
    name: 'Porta de vidro',
    getStatusLabel: (s) => (s.slidingDoorOpen ? 'Aberta · brisa livre' : 'Fechada'),
    getActionLabel: (s) => (s.slidingDoorOpen ? 'Fechar porta' : 'Abrir porta'),
    toggle: (s) => ({ ...s, slidingDoorOpen: !s.slidingDoorOpen }),
    soundType: 'door',
  },
  {
    id: 'lounge_chair',
    room: 'balcony',
    name: 'Espreguiçadeira',
    getStatusLabel: (s) => (s.loungeChairActive ? 'Reclinada · modo descanso' : 'Posição padrão'),
    getActionLabel: (s) => (s.loungeChairActive ? 'Endireitar' : 'Reclinar cadeira'),
    toggle: (s) => ({ ...s, loungeChairActive: !s.loungeChairActive }),
    soundType: 'click',
  },
  {
    id: 'balcony_plants',
    room: 'balcony',
    name: 'Jardim da varanda',
    getStatusLabel: (s) => (s.plantsWatered ? 'Regado · flores abertas' : 'Aguardando rega'),
    getActionLabel: (s) => (s.plantsWatered ? 'Secar ciclo' : 'Regar plantas'),
    toggle: (s) => ({ ...s, plantsWatered: !s.plantsWatered }),
    soundType: 'water',
  },
  {
    id: 'string_lights',
    room: 'balcony',
    name: 'Varal de luzes',
    getStatusLabel: (s) => (s.stringLightsOn ? 'Luzes acesas' : 'Apagadas'),
    getActionLabel: (s) => (s.stringLightsOn ? 'Apagar luzes' : 'Acender luzes'),
    toggle: (s) => ({ ...s, stringLightsOn: !s.stringLightsOn }),
    soundType: 'light',
  },
  {
    id: 'grill',
    room: 'balcony',
    name: 'Churrasqueira',
    getStatusLabel: (s) => (s.grillOn ? 'Brasa acesa' : 'Apagada'),
    getActionLabel: (s) => (s.grillOn ? 'Apagar brasa' : 'Acender churrasqueira'),
    toggle: (s) => ({ ...s, grillOn: !s.grillOn }),
    soundType: 'warm',
  },

  // Escritório
  {
    id: 'office_glass_door',
    room: 'office',
    name: 'Porta da casa ao escritório',
    getStatusLabel: (s) => (s.officeDoorOpen ? 'Aberta' : 'Fechada'),
    getActionLabel: (s) => (s.officeDoorOpen ? 'Fechar porta' : 'Abrir porta'),
    toggle: (s) => ({ ...s, officeDoorOpen: !s.officeDoorOpen }),
    soundType: 'door',
  },
  {
    id: 'office_desks_north',
    room: 'office',
    name: 'Estações de trabalho (Norte)',
    getStatusLabel: (s) => (s.officeDesksNorthOn ? '2 mesas · monitores ligados' : 'Desligadas'),
    getActionLabel: (s) => (s.officeDesksNorthOn ? 'Desligar monitores' : 'Ligar monitores'),
    toggle: (s) => ({ ...s, officeDesksNorthOn: !s.officeDesksNorthOn }),
    soundType: 'click',
  },
  {
    id: 'office_desks_south',
    room: 'office',
    name: 'Estações de trabalho (Sul)',
    getStatusLabel: (s) => (s.officeDesksSouthOn ? '2 mesas · monitores ligados' : 'Desligadas'),
    getActionLabel: (s) => (s.officeDesksSouthOn ? 'Desligar monitores' : 'Ligar monitores'),
    toggle: (s) => ({ ...s, officeDesksSouthOn: !s.officeDesksSouthOn }),
    soundType: 'click',
  },
  {
    id: 'office_chairs',
    room: 'office',
    name: 'Cadeiras do escritório',
    getStatusLabel: (s) => (s.officeChairsAligned ? 'Alinhadas nas mesas' : 'Afastadas em pausa'),
    getActionLabel: (s) => (s.officeChairsAligned ? 'Afastar cadeiras' : 'Alinhar cadeiras'),
    toggle: (s) => ({ ...s, officeChairsAligned: !s.officeChairsAligned }),
    soundType: 'click',
  },
  {
    id: 'office_exec_desk',
    room: 'office',
    name: 'Sala da diretoria (Mesa & luminária)',
    getStatusLabel: (s) => (s.officeExecOn ? 'Notebook e luz acesos' : 'Em repouso'),
    getActionLabel: (s) => (s.officeExecOn ? 'Desligar sala' : 'Ativar sala'),
    toggle: (s) => ({ ...s, officeExecOn: !s.officeExecOn }),
    soundType: 'light',
  },
  {
    id: 'office_tv',
    room: 'office',
    name: 'TV do escritório',
    getStatusLabel: (s) => OFFICE_TV_MODES[s.officeTvChannel] || 'Desligada',
    getActionLabel: (s) =>
      s.officeTvChannel === 0 ? 'Ligar TV' : s.officeTvChannel === 3 ? 'Desligar TV' : 'Trocar tela',
    toggle: (s) => ({ ...s, officeTvChannel: (s.officeTvChannel + 1) % 4 }),
    soundType: 'click',
  },
  {
    id: 'office_coffee',
    room: 'office',
    name: 'Cafeteira do escritório',
    getStatusLabel: (s) => (s.officeCoffeeBrewing ? 'Expresso saindo · vapor quente' : 'Em espera'),
    getActionLabel: (s) => (s.officeCoffeeBrewing ? 'Desligar cafeteira' : 'Preparar café'),
    toggle: (s) => ({ ...s, officeCoffeeBrewing: !s.officeCoffeeBrewing }),
    soundType: 'warm',
  },
  {
    id: 'office_water_cooler',
    room: 'office',
    name: 'Bebedouro',
    getStatusLabel: (s) => (s.officeWaterActive ? 'Servindo água gelada' : 'Pronto'),
    getActionLabel: (s) => (s.officeWaterActive ? 'Fechar torneira' : 'Servir água'),
    toggle: (s) => ({ ...s, officeWaterActive: !s.officeWaterActive }),
    soundType: 'water',
  },
  {
    id: 'office_meeting_table',
    room: 'office',
    name: 'Mesa de reunião (4 cadeiras)',
    getStatusLabel: (s) => (s.officeMeetingReady ? 'Materiais e cafés na mesa' : 'Livre'),
    getActionLabel: (s) => (s.officeMeetingReady ? 'Recolher mesa' : 'Preparar reunião'),
    toggle: (s) => ({ ...s, officeMeetingReady: !s.officeMeetingReady }),
    soundType: 'click',
  },
  {
    id: 'office_whiteboard',
    room: 'office',
    name: 'Quadro branco',
    getStatusLabel: (s) => WHITEBOARD_MODES[s.officeWhiteboardMode] || 'Limpo',
    getActionLabel: (s) => (s.officeWhiteboardMode === 2 ? 'Limpar quadro' : 'Trocar anotação'),
    toggle: (s) => ({ ...s, officeWhiteboardMode: (s.officeWhiteboardMode + 1) % 3 }),
    soundType: 'click',
  },
];

export const HOUSE_OBJECT_MAP: Record<HouseObjectId, HouseObjectMeta> = HOUSE_OBJECTS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<HouseObjectId, HouseObjectMeta>
);

export function playObjectSound(
  type: HouseObjectMeta['soundType'],
  enabled: boolean
): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    const freqMap: Record<HouseObjectMeta['soundType'], [number, number]> = {
      click: [520, 620],
      light: [660, 880],
      game: [440, 660],
      water: [340, 480],
      door: [240, 190],
      warm: [380, 510],
    };
    const [f1, f2] = freqMap[type];
    osc.type = type === 'game' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(f2, now + 0.08);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.start(now);
    osc.stop(now + 0.15);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // ignore audio restrictions
  }
}
