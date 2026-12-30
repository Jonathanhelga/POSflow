import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// firebase.js initializes the SDK at import time, so the SDK is replaced with stubs.
const saveOrder = vi.fn();
const saveStockRow = vi.fn();
vi.mock('firebase/app', () => ({ initializeApp: vi.fn() }));
vi.mock('firebase/app-check', () => ({ initializeAppCheck: vi.fn(), ReCaptchaEnterpriseProvider: class {}, getToken: vi.fn(async () => ({ token: '' })) }));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: { uid: 'user-1' } }) }));
vi.mock('firebase/firestore', () => ({
    initializeFirestore: vi.fn(),
    persistentLocalCache: vi.fn(),
    persistentMultipleTabManager: vi.fn(),
    collection: vi.fn(),
    doc: () => ({ id: 'order-1' }),
    serverTimestamp: () => 'now',
    increment: vi.fn(),
    addDoc: saveStockRow,
    runTransaction: async (db, work) => work({ get: async () => ({ exists: () => true, data: () => ({ stockLevel: 5 }) }), set: saveOrder, update: vi.fn() }),
}));

const { getDeviceId } = await import('./device_id');
const { submitOrder, addStockUpdateHistory } = await import('./firebase');

function fakeStorage() {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

beforeEach(() => {
    vi.stubGlobal('localStorage', fakeStorage());
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ now: Date.now() }) })));
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('getDeviceId', () => {
    it('makes an id at the first call and returns the same id later', () => {
        const first = getDeviceId();

        expect(first).toEqual(expect.any(String));
        expect(getDeviceId()).toBe(first);
    });

    it('returns null when the browser blocks storage', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); } });

        expect(getDeviceId()).toBeNull();
    });
});

describe('submitOrder', () => {
    it('saves the branch id and the device id on the order', async () => {
        await submitOrder({ items: [{ id: 'item-1', name: 'Tea', quantity: 1 }], paymentMethod: 'cash' }, 'user-1');

        expect(saveOrder.mock.calls[0][1]).toMatchObject({ branchId: 'main', deviceId: getDeviceId(), ownerId: 'user-1' });
    });
});

describe('addStockUpdateHistory', () => {
    it('saves the branch id and the device id on the stock history row', async () => {
        await addStockUpdateHistory('item-1', 5, 10);

        expect(saveStockRow.mock.calls[0][1]).toMatchObject({ qtyAdded: 5, previousStock: 10, branchId: 'main', deviceId: getDeviceId() });
    });
});

describe('a device with a chosen branch', () => {
    it('saves that branch id on the order and on the stock history row', async () => {
        localStorage.setItem('branchId-user-1', 'a1b2');

        await submitOrder({ items: [{ id: 'item-1', name: 'Tea', quantity: 1 }], paymentMethod: 'cash' }, 'user-1');
        await addStockUpdateHistory('item-1', 5, 10);

        expect(saveOrder.mock.lastCall[1]).toMatchObject({ branchId: 'a1b2' });
        expect(saveStockRow.mock.lastCall[1]).toMatchObject({ branchId: 'a1b2' });
    });
});
