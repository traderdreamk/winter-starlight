import { describe, it, expect } from 'vitest';
import { GIFT_CONTENT } from '../config/giftContent';
import { THEMES, THEME_ORDER } from '../config/themes';

describe('Winter Starlight v0.1.0 integrity checks', () => {
  it('defines opening letter and non-empty hanging cards with unique ids', () => {
    expect(GIFT_CONTENT.openingLetter.paragraphs.length).toBeGreaterThanOrEqual(2);
    expect(GIFT_CONTENT.hangingCards.length).toBe(5);
    const ids = new Set(GIFT_CONTENT.hangingCards.map((c) => c.id));
    expect(ids.size).toBe(GIFT_CONTENT.hangingCards.length);
  });

  it('provides valid RGB palettes for all ordered themes', () => {
    expect(THEME_ORDER[0]).toBe('champagne-gold');
    for (const id of THEME_ORDER) {
      const palette = THEMES[id];
      expect(palette).toBeDefined();
      expect(palette.treeGoldRgb).toHaveLength(3);
      palette.treeGoldRgb.forEach((v) => {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      });
    }
  });
});
