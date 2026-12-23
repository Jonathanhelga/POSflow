import { describe, it, expect, vi } from 'vitest';
const { hashPin, createAdminPinService } = require('./adminPinService.js');

describe('hashPin', () => {
    it('is deterministic for the same pin and salt', () => {
        expect(hashPin('1234', 'abcd')).toBe(hashPin('1234', 'abcd'));
    });

    it('produces different hashes for different salts', () => {
        expect(hashPin('1234', 'abcd')).not.toBe(hashPin('1234', 'efgh'));
    });

    it('produces different hashes for different pins', () => {
        expect(hashPin('1234', 'abcd')).not.toBe(hashPin('5678', 'abcd'));
    });

    it('returns a 128-char hex string (64-byte scrypt key)', () => {
        expect(hashPin('1234', 'abcd')).toMatch(/^[0-9a-f]{128}$/);
    });
});

describe('verifyAdminPin', () => {
    it('returns false when the user has no PIN set', async () => {
        const get = vi.fn(async () => ({ exists: false }));
        const { verifyAdminPin } = createAdminPinService(() => ({
            doc: () => ({ get }),
        }));

        await expect(verifyAdminPin('uid-1', '1234')).resolves.toBe(false);
    });

    it('returns false for a wrong PIN', async () => {
        const salt = 'salty-salt-001';
        const get = vi.fn(async () => ({
            exists: true,
            data: () => ({ hash: hashPin('1234', salt), salt }),
        }));
        const { verifyAdminPin } = createAdminPinService(() => ({
            doc: () => ({ get }),
        }));

        await expect(verifyAdminPin('uid-1', '9999')).resolves.toBe(false);
    });

    it('returns true for the correct PIN', async () => {
        const salt = 'salty-salt-002';
        const get = vi.fn(async () => ({
            exists: true,
            data: () => ({ hash: hashPin('1234', salt), salt }),
        }));
        const { verifyAdminPin } = createAdminPinService(() => ({
            doc: () => ({ get }),
        }));

        await expect(verifyAdminPin('uid-1', '1234')).resolves.toBe(true);
    });
});
