import { describe, it, expect } from 'vitest';
import { wrapText } from './barcode_label';

const measure = (text) => text.length; // every character is 1 wide

describe('wrapText', () => {
    it('keeps a short name on one line with its spaces', () => {
        expect(wrapText('NTD to Rupiah', 20, measure)).toEqual(['NTD to Rupiah']);
    });

    it('breaks between words when the name is too wide', () => {
        expect(wrapText('NTD to Rupiah', 8, measure)).toEqual(['NTD to', 'Rupiah']);
    });

    it('cuts a single word that is wider than the label', () => {
        expect(wrapText('a Supercalifragilistic b', 8, measure)).toEqual(['a', 'Supercal', 'ifragili', 'stic b']);
    });

    it('returns no lines for empty text', () => {
        expect(wrapText('  ', 8, measure)).toEqual([]);
    });
});
