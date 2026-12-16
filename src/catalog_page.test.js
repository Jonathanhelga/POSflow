import { describe, it, expect } from 'vitest';
import { catalogShopId } from './catalog_page.js';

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
