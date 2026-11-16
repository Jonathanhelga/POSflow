import { describe, it, expect } from 'vitest';
import { unitGroups } from './unit_suggestions';

describe('unitGroups', () => {
    it('lists only common units for a shop with no items', () => {
        const [yours, common] = unitGroups([]);
        expect(yours.options).toEqual([]);
        expect(common.options[0]).toBe('piece');
    });

    it('offers only full unit names, never abbreviations', () => {
        const [, common] = unitGroups([]);
        for (const abbreviation of ['pcs', 'm', 'cm', 'ft', 'kg', 'g', 'l', 'ml']) {expect(common.options).not.toContain(abbreviation);}
    });

    it('puts the most used shop units first and removes them from the common list', () => {
        const items = [{unit: 'kilogram'}, {unit: 'zak'}, {unit: 'zak'}, {unit: 'piece'}, {unit: 'zak'}, {unit: 'piece'}];
        const [yours, common] = unitGroups(items);
        expect(yours.options).toEqual(['zak', 'piece', 'kilogram']);
        expect(common.options).not.toContain('piece');
        expect(common.options).not.toContain('kilogram');
        expect(common.options).toContain('box');
    });

    it('shows units saved as abbreviations under their full name, counted together', () => {
        const [yours, common] = unitGroups([{unit: 'pcs'}, {unit: 'piece'}, {unit: 'KG'}]);
        expect(yours.options).toEqual(['piece', 'kilogram']);
        expect(common.options).not.toContain('piece');
        expect(common.options).not.toContain('kilogram');
    });

    it('treats units that differ only in case as one, keeping the first spelling', () => {
        const [yours, common] = unitGroups([{unit: 'Sheet'}, {unit: 'sheet'}, {unit: ' SHEET '}]);
        expect(yours.options).toEqual(['Sheet']);
        expect(common.options).not.toContain('sheet');
    });

    it('ignores items with no unit', () => {
        const [yours] = unitGroups([{unit: ''}, {unit: '  '}, {}, {unit: null}]);
        expect(yours.options).toEqual([]);
    });
});
