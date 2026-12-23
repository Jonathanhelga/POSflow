import { describe, it, expect, vi, beforeEach } from 'vitest';
const { deleteInventoryItem, deleteOrder } = require('./adminDeletes.js');

function makeInventoryDb(snap) {
    return {
        recursiveDelete: vi.fn(async () => {}),
        collection: vi.fn(() => ({
            doc: vi.fn(() => ({
                get: async () => snap,
            })),
        })),
    };
}

function makeOrderDb({ orderSnap }) {
    const orderRef = { id: 'order-1' };
    return {
        collection: vi.fn((name) => {
            if (name === 'orders') {
                return {
                    doc: vi.fn(() => orderRef),
                };
            }
            return {
                doc: vi.fn((id) => ({ id })),
            };
        }),
        runTransaction: vi.fn(async (fn) => {
            const transaction = {
                get: async () => orderSnap,
                getAll: async () => [],
                delete: vi.fn(),
                update: vi.fn(),
            };
            return fn(transaction);
        }),
    };
}

describe('deleteInventoryItem', () => {
    let verifyAdminPin;
    let imageBucket;

    beforeEach(() => {
        verifyAdminPin = vi.fn(async () => true);
        imageBucket = { file: vi.fn(() => ({ delete: vi.fn(async () => {}) })) };
    });

    it('refuses a wrong Admin PIN with 401', async () => {
        verifyAdminPin.mockResolvedValue(false);
        const db = makeInventoryDb({ exists: true, data: () => ({ ownerId: 'owner-a' }) });

        const result = await deleteInventoryItem({
            uid: 'owner-a',
            itemId: 'item-1',
            pin: '0000',
            db,
            verifyAdminPin,
            imageBucket,
        });

        expect(result).toEqual({ status: 401, body: { error: 'Incorrect Admin PIN' } });
        expect(db.recursiveDelete).not.toHaveBeenCalled();
    });

    it('refuses an item owned by another user with 404', async () => {
        const db = makeInventoryDb({
            exists: true,
            data: () => ({ ownerId: 'owner-b' }),
        });

        const result = await deleteInventoryItem({
            uid: 'owner-a',
            itemId: 'item-1',
            pin: '1234',
            db,
            verifyAdminPin,
            imageBucket,
        });

        expect(result).toEqual({ status: 404, body: { error: 'Item not found' } });
        expect(db.recursiveDelete).not.toHaveBeenCalled();
    });

    it('refuses a missing item with 404', async () => {
        const db = makeInventoryDb({ exists: false, data: () => ({}) });

        const result = await deleteInventoryItem({
            uid: 'owner-a',
            itemId: 'missing',
            pin: '1234',
            db,
            verifyAdminPin,
            imageBucket,
        });

        expect(result).toEqual({ status: 404, body: { error: 'Item not found' } });
        expect(db.recursiveDelete).not.toHaveBeenCalled();
    });
});

describe('deleteOrder', () => {
    let verifyAdminPin;

    beforeEach(() => {
        verifyAdminPin = vi.fn(async () => true);
    });

    it('refuses a wrong Admin PIN with 401', async () => {
        verifyAdminPin.mockResolvedValue(false);
        const db = makeOrderDb({
            orderSnap: { exists: true, data: () => ({ ownerId: 'owner-a', items: [] }) },
        });

        const result = await deleteOrder({
            uid: 'owner-a',
            orderId: 'order-1',
            pin: '0000',
            db,
            verifyAdminPin,
        });

        expect(result).toEqual({ status: 401, body: { error: 'Incorrect Admin PIN' } });
        expect(db.runTransaction).not.toHaveBeenCalled();
    });

    it('refuses an order owned by another user with 404', async () => {
        const db = makeOrderDb({
            orderSnap: { exists: true, data: () => ({ ownerId: 'owner-b', items: [] }) },
        });

        const result = await deleteOrder({
            uid: 'owner-a',
            orderId: 'order-1',
            pin: '1234',
            db,
            verifyAdminPin,
        });

        expect(result).toEqual({ status: 404, body: { error: 'Order not found' } });
    });

    it('refuses a missing order with 404', async () => {
        const db = makeOrderDb({
            orderSnap: { exists: false, data: () => ({}) },
        });

        const result = await deleteOrder({
            uid: 'owner-a',
            orderId: 'missing',
            pin: '1234',
            db,
            verifyAdminPin,
        });

        expect(result).toEqual({ status: 404, body: { error: 'Order not found' } });
    });
});
