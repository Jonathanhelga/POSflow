import { describe, it, expect } from 'vitest';
import { catalogCategories, catalogPublicUrl, catalogShopId, filterCatalog } from './catalog_page.js';

const uid = 'a'.repeat(28);

describe('catalogShopId', () => {
    it('reads the shop id from the public catalog path', () => {
        expect(catalogShopId(`/m/${uid}`)).toBe(uid);
        expect(catalogShopId(`/m/${uid}/`)).toBe(uid);
    });

    it('ignores the till, a short id, and extra path segments', () => {
        expect(catalogShopId('/')).toBeNull();
        expect(catalogShopId('/m/short')).toBeNull();
        expect(catalogShopId(`/m/${uid}/table-3`)).toBeNull();
        expect(catalogShopId(`/m/${uid}/../users`)).toBeNull();
        expect(catalogShopId(null)).toBeNull();
    });
});

describe('catalogPublicUrl', () => {
    it('builds the link the shop QR encodes', () => {
        expect(catalogPublicUrl('http://localhost:5173', uid)).toBe(`http://localhost:5173/m/${uid}`);
        expect(catalogPublicUrl('http://localhost:5173/', uid)).toBe(`http://localhost:5173/m/${uid}`);
    });
});

const latte = { name: 'Iced Latte', description: 'Cold brew with milk', categories: ['Coffee', 'Cold'] };
const tea = { name: 'Green Tea', categories: ['Tea', 'Cold'] };
const plain = { name: 'Gift Card' };
const menu = [latte, tea, plain];

describe('catalogCategories', () => {
    it('lists each name once, A to Z', () => {
        expect(catalogCategories(menu)).toEqual(['Coffee', 'Cold', 'Tea']);
    });

    it('is empty when the API sends no categories', () => {
        expect(catalogCategories([plain])).toEqual([]);
    });
});

describe('filterCatalog', () => {
    it('returns every item without a filter', () => {
        expect(filterCatalog(menu)).toEqual(menu);
        expect(filterCatalog(menu, { query: '   ' })).toEqual(menu);
    });

    it('matches the name or the description in any letter case', () => {
        expect(filterCatalog(menu, { query: ' LATTE ' })).toEqual([latte]);
        expect(filterCatalog(menu, { query: 'milk' })).toEqual([latte]);
    });

    it('applies the category and the query together', () => {
        expect(filterCatalog(menu, { category: 'Cold' })).toEqual([latte, tea]);
        expect(filterCatalog(menu, { category: 'Cold', query: 'tea' })).toEqual([tea]);
        expect(filterCatalog(menu, { category: 'Coffee', query: 'tea' })).toEqual([]);
    });
});
