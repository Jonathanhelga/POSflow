import { describe, it, expect } from 'vitest';
const { linesToRestock } = require('./orderRestock.js');

describe('linesToRestock', () => {
    it('restocks lines saved before trackStock existed', () => {
        expect(linesToRestock([{ id: 'a', quantity: 2 }, { id: 'b', quantity: 1 }])).toEqual([0, 1]);
    });

    it('skips lines that were untracked when sold', () => {
        expect(linesToRestock([{ id: 'a', quantity: 2, trackStock: true }, { id: 'cut', quantity: 1, trackStock: false }])).toEqual([0]);
    });

    it('handles an order with no items', () => {
        expect(linesToRestock([])).toEqual([]);
    });
});
