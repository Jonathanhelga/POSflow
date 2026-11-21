import { describe, it, expect } from 'vitest';
import { fitWithin, normalizeCrop, isDefaultCrop, cropShift, DEFAULT_CROP } from './item_image';

describe('fitWithin', () => {
    it('shrinks the longest side to 800 and keeps the whole photo', () => {
        expect(fitWithin(4032, 3024)).toEqual({ width: 800, height: 600 });
        expect(fitWithin(3024, 4032)).toEqual({ width: 600, height: 800 });
    });

    it('never scales a small photo up', () => {
        expect(fitWithin(300, 200)).toEqual({ width: 300, height: 200 });
    });
});

describe('normalizeCrop', () => {
    it('gives the centered default to an item without a crop', () => {
        expect(normalizeCrop(undefined)).toEqual(DEFAULT_CROP);
        expect(normalizeCrop(null)).toEqual(DEFAULT_CROP);
        expect(isDefaultCrop(undefined)).toBe(true);
    });

    it('clamps and rounds what was saved', () => {
        expect(normalizeCrop({ zoom: 9, x: -3, y: 140 })).toEqual({ zoom: 4, x: 0, y: 100 });
        expect(normalizeCrop({ zoom: '1.456', x: 33.333, y: 'abc' })).toEqual({ zoom: 1.46, x: 33.3, y: 50 });
        expect(isDefaultCrop({ zoom: 1.4, x: 50, y: 50 })).toBe(false);
    });
});

describe('cropShift', () => {
    it('moves the focus point so the photo follows the finger', () => {
        // 160px box, landscape photo drawn 240px wide: 80px hidden. Dragging 40px right shows the left half of it.
        expect(cropShift(40, 240, 160, 1)).toBe(-50);
        // Zoom 2 hides 320px, so the same drag moves the focus point less.
        expect(cropShift(40, 240, 160, 2)).toBe(-12.5);
    });

    it('does not move along an axis with nothing hidden', () => {
        expect(cropShift(40, 160, 160, 1)).toBe(0);
    });
});
