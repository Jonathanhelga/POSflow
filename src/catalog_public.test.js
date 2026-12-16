import { describe, it, expect } from 'vitest';
import { readPublicSettings, publicSettingsFromForm, normalizeCardLayout, savedCatalogCardLayout, DEFAULT_PUBLIC } from './catalog_public.js';

describe('readPublicSettings', () => {
    it('treats a missing public object as not listed', () => {
        expect(readPublicSettings({})).toEqual(DEFAULT_PUBLIC);
        expect(readPublicSettings({ public: null }).listed).toBe(false);
    });

    it('reads explicit flags', () => {
        expect(readPublicSettings({
            public: {
                listed: true,
                showPrice: false,
                showPhoto: true,
                showDescription: false,
                showQty: true,
                soldOut: true,
            },
        })).toEqual({
            listed: true,
            showPrice: false,
            showPhoto: true,
            showDescription: false,
            showQty: true,
            soldOut: true,
        });
    });
});

describe('normalizeCardLayout', () => {
    it('keeps row and treats anything else as column', () => {
        expect(normalizeCardLayout('row')).toBe('row');
        expect(normalizeCardLayout('column')).toBe('column');
        expect(normalizeCardLayout(null)).toBe('column');
        expect(normalizeCardLayout('grid')).toBe('column');
    });
});

describe('savedCatalogCardLayout', () => {
    it('reads a saved shop layout and treats anything else as unset', () => {
        expect(savedCatalogCardLayout({ catalogCardLayout: 'row' })).toBe('row');
        expect(savedCatalogCardLayout({ catalogCardLayout: 'column' })).toBe('column');
        expect(savedCatalogCardLayout({})).toBeNull();
        expect(savedCatalogCardLayout({ catalogCardLayout: 'grid' })).toBeNull();
        expect(savedCatalogCardLayout(null)).toBeNull();
    });
});

describe('publicSettingsFromForm', () => {
    it('reads checkbox state from a form-like object', () => {
        expect(publicSettingsFromForm({
            listed: { checked: true },
            showPrice: { checked: false },
            showPhoto: { checked: true },
            showDescription: { checked: true },
            showQty: { checked: false },
            soldOut: { checked: true },
        })).toEqual({
            listed: true,
            showPrice: false,
            showPhoto: true,
            showDescription: true,
            showQty: false,
            soldOut: true,
        });
    });
});
