import { describe, it, expect } from 'vitest';
import { DEFAULT_GRID_LAYOUT, normalizeGridLayout, maxImageSize, nameLines, applyGridLayout } from './grid_layout';

describe('normalizeGridLayout', () => {
    it('gives the defaults to an account that never saved a layout', () => {
        expect(normalizeGridLayout(undefined)).toEqual(DEFAULT_GRID_LAYOUT);
        expect(normalizeGridLayout({})).toEqual(DEFAULT_GRID_LAYOUT);
    });

    it('fills keys missing from an older saved layout', () => {
        const layout = normalizeGridLayout({ showImages: true, image: { minWidth: 220 } });
        expect(layout.showImages).toBe(true);
        expect(layout.image).toEqual({ ...DEFAULT_GRID_LAYOUT.image, minWidth: 220 });
        expect(layout.text).toEqual(DEFAULT_GRID_LAYOUT.text);
    });

    it('turns slider strings into numbers and clamps them to the limits', () => {
        const layout = normalizeGridLayout({ text: { minWidth: '150', height: 9999, gap: -5, radius: 'abc' } });
        expect(layout.text).toEqual({ minWidth: 150, height: 400, gap: 0, radius: 10, fontSize: 20 });
        expect(normalizeGridLayout({ text: { fontSize: 99 } }).text.fontSize).toBe(36);
        expect(normalizeGridLayout({ text: { fontSize: null } }).text.fontSize).toBe(20);
    });

    it('leaves less room for the image when the text is bigger', () => {
        expect(maxImageSize({ minWidth: 180, height: 170, fontSize: 20 })).toBe(114);   // 170 - 32 - 24
        expect(maxImageSize({ minWidth: 180, height: 170, fontSize: 30 })).toBe(102);   // 170 - 32 - 36
        expect(normalizeGridLayout({ image: { height: 170, fontSize: 30, imageSize: 114 } }).image.imageSize).toBe(102);
    });

    it('shrinks the image when the button gets too small for it', () => {
        const layout = normalizeGridLayout({ image: { minWidth: 180, height: 120, imageSize: 200 } });
        expect(layout.image.imageSize).toBe(64);   // 120 - 56
        expect(maxImageSize({ minWidth: 100, height: 400 })).toBe(84);   // 100 - 16
    });

    it('only treats a real true as showImages', () => {
        expect(normalizeGridLayout({ showImages: 'yes' }).showImages).toBe(false);
    });
});

describe('nameLines', () => {
    it('gives two lines on the default buttons and one on a short button', () => {
        expect(nameLines(DEFAULT_GRID_LAYOUT.text, false)).toBe(2);
        expect(nameLines(DEFAULT_GRID_LAYOUT.image, true)).toBe(2);
        expect(nameLines({ ...DEFAULT_GRID_LAYOUT.text, height: 48 }, false)).toBe(1);
        expect(nameLines({ ...DEFAULT_GRID_LAYOUT.image, height: 80 }, true)).toBe(1);
    });
});

describe('applyGridLayout', () => {
    function fakeGrid() {
        const props = {};
        let imageMode = false;
        return {
            props,
            get imageMode() {return imageMode;},
            classList: { toggle: (_name, on) => {imageMode = on;} },
            style: { setProperty: (k, v) => {props[k] = v;}, removeProperty: (k) => {delete props[k];} },
        };
    }

    it('uses the image set and the image size in image mode', () => {
        const grid = fakeGrid();
        applyGridLayout(grid, normalizeGridLayout({ showImages: true }));
        expect(grid.imageMode).toBe(true);
        expect(grid.props).toEqual({ '--btn-min-w': '180px', '--btn-h': '170px', '--btn-gap': '40px', '--btn-radius': '10px', '--btn-font': '20px', '--name-lines': '2', '--img-size': '84px' });
    });

    it('uses the text set and drops the image size in text mode', () => {
        const grid = fakeGrid();
        applyGridLayout(grid, normalizeGridLayout({ showImages: true }));
        applyGridLayout(grid, normalizeGridLayout({ showImages: false }));
        expect(grid.imageMode).toBe(false);
        expect(grid.props).toEqual({ '--btn-min-w': '140px', '--btn-h': '90px', '--btn-gap': '40px', '--btn-radius': '10px', '--btn-font': '20px', '--name-lines': '2' });
    });
});
