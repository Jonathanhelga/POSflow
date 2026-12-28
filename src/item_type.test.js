import { describe, it, expect } from 'vitest';
import { isStockTracked, hasVolatilePrice, sellsBelowCost, cartQuantityError, reconcileDraftLine, checkoutInventoryUpdate, quantityRules, roundQty, snapQuantityDown, parseQuantityRules, quantityRulesHint, getStockStatus, stockBadgeLabel } from './item_type';

const water = { id: 'w', itemName: 'Water', sellPrice: 5000, costPrice: 3000, stockLevel: 24, unit: 'pcs' };
const haircut = { id: 'h', itemName: 'Haircut', sellPrice: 50000, costPrice: 0, stockLevel: 0, unit: '', trackStock: false };
const tuna = { id: 't', itemName: 'Tuna', sellPrice: 85000, costPrice: 60000, stockLevel: 10, unit: 'kg', volatilePrice: true, minQty: 0.5, qtyStep: 0.5 };
const roof = { id: 'r', itemName: 'Roof', sellPrice: 40000, costPrice: 30000, stockLevel: 500, unit: 'sheet', minQty: 100, qtyStep: 1 };
const cable = { id: 'c', itemName: 'Cable', sellPrice: 9000, costPrice: 6000, stockLevel: 50, unit: 'm', minQty: 1, qtyStep: 0.5 };
const catering = { id: 'k', itemName: 'Lunch Box', sellPrice: 35000, costPrice: 0, stockLevel: 0, unit: 'box', trackStock: false, minQty: 50, qtyStep: 10 };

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

describe('sellsBelowCost', () => {
    const money = value => ({ value, valid: true });
    const blank = { value: 0, valid: false };

    it('warns only when the sell price is strictly below the cost', () => {
        expect(sellsBelowCost(money(50000), money(60000))).toBe(true);
        expect(sellsBelowCost(money(60000), money(60000))).toBe(false);
        expect(sellsBelowCost(money(70000), money(60000))).toBe(false);
    });

    it('does not warn while either box is blank', () => {
        expect(sellsBelowCost(blank, money(60000))).toBe(false);
        expect(sellsBelowCost(money(50000), blank)).toBe(false);
    });
});

describe('quantity rules', () => {
    it('sells items saved before minQty and qtyStep from 1 in steps of 1', () => {
        expect(quantityRules(water)).toEqual({ minQty: 1, qtyStep: 1 });
        expect(cartQuantityError(water, 1.5)).toBe('Quantity must be one of 1, 2, 3 ... pcs');
    });

    it('rounds away the drift that decimal arithmetic leaves', () => {
        expect(100 - 0.1 - 0.1 - 0.1).not.toBe(99.7);
        expect(roundQty(100 - 0.1 - 0.1 - 0.1)).toBe(99.7);
    });

    it('counts valid quantities up from the minimum', () => {
        expect(cartQuantityError(roof, 100)).toBeNull();
        expect(cartQuantityError(roof, 101)).toBeNull();
        expect(cartQuantityError(roof, 99)).toBe('Minimum order is 100 sheet');
        expect(cartQuantityError(roof, 100.5)).toBe('Quantity must be one of 100, 101, 102 ... sheet');
        expect(cartQuantityError(cable, 2.5)).toBeNull();
        expect(cartQuantityError(cable, 1.2)).toBe('Quantity must be one of 1, 1.5, 2 ... m');
    });

    it('accepts a step that decimal arithmetic cannot hit exactly', () => {
        const rope = { ...cable, minQty: 0.1, qtyStep: 0.1 };
        expect(cartQuantityError(rope, 0.7)).toBeNull();
        expect(snapQuantityDown(0.7, quantityRules(rope))).toBe(0.7);
    });

    it('applies the rules to an untracked item too', () => {
        expect(cartQuantityError(catering, 50)).toBeNull();
        expect(cartQuantityError(catering, 40)).toBe('Minimum order is 50 box');
        expect(cartQuantityError(catering, 55)).toBe('Quantity must be one of 50, 60, 70 ... box');
    });

    it('refuses an empty or zero quantity', () => {
        expect(cartQuantityError(water, NaN)).toBe('Enter a quantity above 0');
        expect(cartQuantityError(water, 0)).toBe('Enter a quantity above 0');
    });

    it('snaps down to the largest valid quantity, or null below the minimum', () => {
        expect(snapQuantityDown(105.7, quantityRules(roof))).toBe(105);
        expect(snapQuantityDown(2.9, quantityRules(cable))).toBe(2.5);
        expect(snapQuantityDown(99, quantityRules(roof))).toBeNull();
    });
});

describe('parseQuantityRules', () => {
    it('reads valid inputs', () => {
        expect(parseQuantityRules('100', '1')).toEqual({ minQty: 100, qtyStep: 1 });
        expect(parseQuantityRules('0.5', '0.25')).toEqual({ minQty: 0.5, qtyStep: 0.25 });
    });

    it('refuses empty, zero, negative and over-precise values', () => {
        expect(parseQuantityRules('', '1').error).toBe('Minimum Order must be a number above 0.');
        expect(parseQuantityRules('0', '1').error).toBe('Minimum Order must be a number above 0.');
        expect(parseQuantityRules('1', '-1').error).toBe('Step must be a number above 0.');
        expect(parseQuantityRules('1', '0.0001').error).toBe('Minimum Order and Step can have at most 3 decimals.');
    });

    it('previews the allowed quantities, or nothing while the inputs are invalid', () => {
        expect(quantityRulesHint('100', '1', 'sheet')).toBe('Sold as 100, 101, 102 ... sheet');
        expect(quantityRulesHint('', '1', 'sheet')).toBe('');
    });
});

describe('cartQuantityError', () => {
    it('refuses more than the stock of a tracked item', () => {
        expect(cartQuantityError(water, 24)).toBeNull();
        expect(cartQuantityError(water, 25)).toBe('Only 24 pcs available');
        expect(cartQuantityError({ ...water, stockLevel: 0 }, 1)).toBe('Water is out of stock');
    });

    it('never refuses an untracked item for stock, even with stock 0', () => {
        expect(cartQuantityError(haircut, 3)).toBeNull();
    });

    it('refuses a minimum order larger than the stock', () => {
        expect(cartQuantityError({ ...roof, stockLevel: 50 }, 100)).toBe('Only 50 sheet available');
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

    it('lowers a saved quantity to the current step, and drops it below the minimum', () => {
        expect(reconcileDraftLine({ id: 'c', price: 9000, quantity: 2.7 }, cable).line.quantity).toBe(2.5);
        expect(reconcileDraftLine({ id: 'r', price: 40000, quantity: 120 }, { ...roof, stockLevel: 80 })).toBeNull();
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

    it('keeps the cost the cashier typed on a volatile item, including 0', () => {
        expect(reconcileDraftLine({ id: 't', price: 92000, costPrice: 70000, quantity: 1 }, tuna).line.costPrice).toBe(70000);
        expect(reconcileDraftLine({ id: 't', price: 92000, costPrice: 0, quantity: 1 }, tuna).line.costPrice).toBe(0);
        expect(reconcileDraftLine({ id: 't', price: 92000, quantity: 1 }, tuna).line.costPrice).toBe(60000);
    });

    it('takes the live cost on an item with a fixed price', () => {
        expect(reconcileDraftLine({ id: 'w', price: 5000, costPrice: 1000, quantity: 1 }, water).line.costPrice).toBe(3000);
    });
});

describe('checkoutInventoryUpdate', () => {
    const inc = n => ({ inc: n });
    const stamp = 'now';

    it('writes the new stock of a tracked item as an exact rounded value', () => {
        expect(checkoutInventoryUpdate({ quantity: 3 }, true, 24, stamp, inc)).toEqual({ stockLevel: 21, lastUpdated: 'now' });
        expect(checkoutInventoryUpdate({ quantity: 0.1 }, true, 99.8, stamp, inc).stockLevel).toBe(99.7);
    });

    it('writes nothing for an untracked item without a promo', () => {
        expect(checkoutInventoryUpdate({ quantity: 3 }, false, 0, stamp, inc)).toBeNull();
    });

    it('still counts promo units on an untracked item', () => {
        expect(checkoutInventoryUpdate({ quantity: 3, promoDiscountedQty: 2 }, false, 0, stamp, inc)).toEqual({ 'promo.usedQty': { inc: 2 }, lastUpdated: 'now' });
    });
});

describe('getStockStatus and stockBadgeLabel', () => {
    const item = (stockLevel, minStockLevel) => ({ stockLevel, minStockLevel, unit: 'pcs' });

    it('marks items below the minimum stock', () => {
        expect(getStockStatus(item(4, 5))).toBe('alert');
        expect(stockBadgeLabel(item(4, 5))).toBe('4');
        expect(stockBadgeLabel(item(0.5, 2))).toBe('0.5');
    });

    it('shows the stock of items at or above the minimum stock', () => {
        expect(getStockStatus(item(5, 5))).toBe('good');
        expect(stockBadgeLabel(item(6, 5))).toBe('6');
        expect(stockBadgeLabel(water)).toBe('24');
    });

    it('marks out of stock items even when the minimum stock is 0', () => {
        expect(getStockStatus(item(0, 0))).toBe('alert');
        expect(stockBadgeLabel(item(0, 0))).toBe('0');
        expect(stockBadgeLabel(item(-1, 5))).toBe('0');
    });

    it('never marks untracked items', () => {
        expect(getStockStatus(haircut)).toBe('untracked');
        expect(stockBadgeLabel(haircut)).toBeNull();
    });
});
