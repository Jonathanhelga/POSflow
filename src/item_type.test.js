import { describe, it, expect } from 'vitest';
import { isStockTracked, hasVolatilePrice, cartQuantityError, reconcileDraftLine, checkoutInventoryUpdate } from './item_type';

const water = { id: 'w', itemName: 'Water', sellPrice: 5000, costPrice: 3000, stockLevel: 24, unit: 'pcs' };
const haircut = { id: 'h', itemName: 'Haircut', sellPrice: 50000, costPrice: 0, stockLevel: 0, unit: '', trackStock: false };
const tuna = { id: 't', itemName: 'Tuna', sellPrice: 85000, costPrice: 60000, stockLevel: 10, unit: 'kg', volatilePrice: true };

describe('flags', () => {
    it('treats a missing trackStock as tracked, so old items keep their stock rules', () => {
        expect(isStockTracked(water)).toBe(true);
        expect(isStockTracked(haircut)).toBe(false);
    });

    it('treats a missing volatilePrice as a fixed price', () => {
        expect(hasVolatilePrice(water)).toBe(false);
        expect(hasVolatilePrice(tuna)).toBe(true);
    });
});

describe('cartQuantityError', () => {
    it('refuses more than the stock of a tracked item', () => {
        expect(cartQuantityError(water, 24)).toBeNull();
        expect(cartQuantityError(water, 25)).toBe('Only 24 pcs available');
        expect(cartQuantityError({ ...water, stockLevel: 0 }, 1)).toBe('Water is out of stock');
    });

    it('never refuses an untracked item, even with stock 0', () => {
        expect(cartQuantityError(haircut, 3)).toBeNull();
    });
});

describe('reconcileDraftLine', () => {
    it('drops a deleted item and a sold-out tracked item', () => {
        expect(reconcileDraftLine({ id: 'x', quantity: 1 }, undefined)).toBeNull();
        expect(reconcileDraftLine({ id: 'w', quantity: 1 }, { ...water, stockLevel: 0 })).toBeNull();
    });

    it('clamps a tracked item to its stock and takes the live price', () => {
        const result = reconcileDraftLine({ id: 'w', price: 4000, quantity: 30 }, water);
        expect(result.line.quantity).toBe(24);
        expect(result.line.price).toBe(5000);
        expect(result.adjusted).toBe(true);
    });

    it('keeps an untracked item and its quantity although its stock is 0', () => {
        const result = reconcileDraftLine({ id: 'h', price: 50000, quantity: 3 }, haircut);
        expect(result.line.quantity).toBe(3);
        expect(result.adjusted).toBe(false);
    });

    it('keeps the price the cashier typed on a volatile item', () => {
        const result = reconcileDraftLine({ id: 't', price: 92000, quantity: 2.5 }, tuna);
        expect(result.line.price).toBe(92000);
    });

    it('falls back to sellPrice when a volatile line has no usable saved price', () => {
        expect(reconcileDraftLine({ id: 't', quantity: 1 }, tuna).line.price).toBe(85000);
    });
});

describe('checkoutInventoryUpdate', () => {
    const inc = n => ({ inc: n });
    const stamp = 'now';

    it('takes the quantity off a tracked item', () => {
        expect(checkoutInventoryUpdate({ quantity: 3 }, true, stamp, inc)).toEqual({ stockLevel: { inc: -3 }, lastUpdated: 'now' });
    });

    it('writes nothing for an untracked item without a promo', () => {
        expect(checkoutInventoryUpdate({ quantity: 3 }, false, stamp, inc)).toBeNull();
    });

    it('still counts promo units on an untracked item', () => {
        expect(checkoutInventoryUpdate({ quantity: 3, promoDiscountedQty: 2 }, false, stamp, inc)).toEqual({ 'promo.usedQty': { inc: 2 }, lastUpdated: 'now' });
    });
});
