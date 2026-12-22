export type ThemeId = 'champagne-gold' | 'aurora-silver' | 'rose-gold';

export interface ThemePalette {
  id: ThemeId;
  name: string;
  enName: string;
  bgTop: string;
  bgBottom: string;
  accentHex: string;
  accentSoftHex: string;
  /** Three.js RGB triplets (0..1) */
  treeCoreRgb: [number, number, number];
  treeGoldRgb: [number, number, number];
  treeWarmRgb: [number, number, number];
  ribbonRgb: [number, number, number];
  starRgb: [number, number, number];
  snowRgb: [number, number, number];
  unreadOrnamentHex: number;
  readOrnamentHex: number;
  wishOrnamentHex: number;
}

export const THEMES: Record<ThemeId, ThemePalette> = {
  'champagne-gold': {
    id: 'champagne-gold',
    name: '暖金星夜',
    enName: 'Champagne',
    bgTop: '#070911',
    bgBottom: '#131829',
    accentHex: '#e8cfa0',
    accentSoftHex: 'rgba(232, 207, 160, 0.32)',
    // Velvet pine undertones + warm champagne gold + soft candlelight amber
    treeCoreRgb: [0.22, 0.39, 0.31],
    treeGoldRgb: [0.95, 0.83, 0.62],
    treeWarmRgb: [0.98, 0.72, 0.42],
    ribbonRgb: [0.98, 0.89, 0.71],
    starRgb: [1.0, 0.94, 0.80],
    snowRgb: [0.94, 0.92, 0.88],
    unreadOrnamentHex: 0xf7dfaa,
    readOrnamentHex: 0xd99b52,
    wishOrnamentHex: 0xf6c5b5,
  },
  'aurora-silver': {
    id: 'aurora-silver',
    name: '極光銀雪',
    enName: 'Aurora',
    bgTop: '#060c14',
    bgBottom: '#102230',
    accentHex: '#cfe6f2',
    accentSoftHex: 'rgba(207, 230, 242, 0.32)',
    treeCoreRgb: [0.24, 0.46, 0.50],
    treeGoldRgb: [0.83, 0.93, 0.98],
    treeWarmRgb: [0.64, 0.92, 0.85],
    ribbonRgb: [0.90, 0.97, 1.0],
    starRgb: [0.96, 0.99, 1.0],
    snowRgb: [0.90, 0.96, 1.0],
    unreadOrnamentHex: 0xdbf2ff,
    readOrnamentHex: 0x7cb8cc,
    wishOrnamentHex: 0xb9f0df,
  },
  'rose-gold': {
    id: 'rose-gold',
    name: '浪漫粉金',
    enName: 'Rose Gold',
    bgTop: '#0d0810',
    bgBottom: '#211524',
    accentHex: '#f0c8c0',
    accentSoftHex: 'rgba(240, 200, 192, 0.34)',
    treeCoreRgb: [0.42, 0.27, 0.34],
    treeGoldRgb: [0.97, 0.80, 0.76],
    treeWarmRgb: [0.98, 0.85, 0.68],
    ribbonRgb: [1.0, 0.88, 0.85],
    starRgb: [1.0, 0.93, 0.90],
    snowRgb: [0.98, 0.93, 0.94],
    unreadOrnamentHex: 0xffd7ce,
    readOrnamentHex: 0xd99289,
    wishOrnamentHex: 0xfae1b8,
  },
};

export const THEME_ORDER: ThemeId[] = ['champagne-gold', 'aurora-silver', 'rose-gold'];
