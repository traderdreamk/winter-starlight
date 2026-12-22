export type ThemeId = 'champagne-gold' | 'aurora-silver' | 'rose-gold';

export interface ThemePalette {
  id: ThemeId;
  name: string;
  enName: string;
  bgTop: string;
  bgBottom: string;
  accentHex: string;
  accentSoftHex: string;
  /** Sculptural 3D tree materials */
  boughHex: number;
  boughEmissiveHex: number;
  ribbonHex: number;
  baublePrimaryHex: number;
  baubleSecondaryHex: number;
  baubleAccentHex: number;
  keyLightHex: number;
  rimLightHex: number;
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
    boughHex: 0x16382b,
    boughEmissiveHex: 0x091b14,
    ribbonHex: 0xf4d597,
    baublePrimaryHex: 0xe6c17a, // Champagne gold
    baubleSecondaryHex: 0xf5ead6, // Warm pearl
    baubleAccentHex: 0xa63c3c, // Muted velvet burgundy
    keyLightHex: 0xffe4b8,
    rimLightHex: 0x9ec4ff,
    treeCoreRgb: [0.18, 0.38, 0.29],
    treeGoldRgb: [0.98, 0.86, 0.62],
    treeWarmRgb: [1.0, 0.74, 0.42],
    ribbonRgb: [1.0, 0.90, 0.68],
    starRgb: [1.0, 0.95, 0.82],
    snowRgb: [0.95, 0.93, 0.89],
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
    boughHex: 0x173742,
    boughEmissiveHex: 0x0a1c24,
    ribbonHex: 0xd4eefc,
    baublePrimaryHex: 0xd9edf8, // Frosted silver
    baubleSecondaryHex: 0x96d9d0, // Pale aurora mint
    baubleAccentHex: 0x5c8ab5, // Glacier blue
    keyLightHex: 0xdcf4ff,
    rimLightHex: 0x80f0d8,
    treeCoreRgb: [0.22, 0.45, 0.50],
    treeGoldRgb: [0.85, 0.95, 1.0],
    treeWarmRgb: [0.64, 0.94, 0.87],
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
    boughHex: 0x302130,
    boughEmissiveHex: 0x180f19,
    ribbonHex: 0xf7cfc6,
    baublePrimaryHex: 0xebb5ab, // Rose gold
    baubleSecondaryHex: 0xfaf0e8, // Warm ivory pearl
    baubleAccentHex: 0xe3c388, // Soft champagne
    keyLightHex: 0xffe2da,
    rimLightHex: 0xd6b0ff,
    treeCoreRgb: [0.38, 0.25, 0.34],
    treeGoldRgb: [0.98, 0.80, 0.76],
    treeWarmRgb: [0.99, 0.86, 0.68],
    ribbonRgb: [1.0, 0.88, 0.85],
    starRgb: [1.0, 0.93, 0.90],
    snowRgb: [0.98, 0.93, 0.94],
    unreadOrnamentHex: 0xffd7ce,
    readOrnamentHex: 0xd99289,
    wishOrnamentHex: 0xfae1b8,
  },
};

export const THEME_ORDER: ThemeId[] = ['champagne-gold', 'aurora-silver', 'rose-gold'];
