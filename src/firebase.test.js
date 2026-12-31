import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// firebase.js initializes the SDK at import time, so the SDK is replaced with stubs.
// Only auth.currentUser.getIdToken matters for the delete helpers.
vi.mock('firebase/app', () => ({ initializeApp: vi.fn() }));
vi.mock('firebase/app-check', () => ({
    initializeAppCheck: vi.fn(),
    ReCaptchaEnterpriseProvider: class { constructor(siteKey) { this.siteKey = siteKey; } },
    getToken: vi.fn(async () => ({ token: '' })),
}));
vi.mock('firebase/firestore', () => ({ initializeFirestore: vi.fn(), persistentLocalCache: vi.fn(), persistentMultipleTabManager: vi.fn(), doc: (db, ...path) => path.join('/'), runTransaction: vi.fn(), getDoc: vi.fn() }));
vi.mock('firebase/auth', () => ({
    getAuth: () => ({ currentUser: { getIdToken: async () => 'test-token' } }),
    sendPasswordResetEmail: vi.fn(async () => {}),
}));

const { auth, deleteOrder, deleteInventoryItem, resetPassword, fetchBranches, addBranch, renameBranch, setCachedUserProfile } = await import('./firebase');
const { sendPasswordResetEmail } = await import('firebase/auth');
const { runTransaction, getDoc } = await import('firebase/firestore');

describe('branches', () => {
    // The next read finds this profile on the server.
    function serverHas(profile) {getDoc.mockResolvedValueOnce({ data: () => profile });}

    it('gives one default branch to a shop that never saved a list', async () => {
        serverHas({ username: 'Sam' });

        expect(await fetchBranches('user-1')).toEqual([{ id: 'main', name: 'Main' }]);
    });

    // Runs the next transaction against this profile on the server, and returns the write that it makes.
    function onServer(profile) {
        const set = vi.fn();
        runTransaction.mockImplementationOnce(async (db, run) => run({ get: async () => ({ data: () => profile }), set }));
        return set;
    }
    const main = { id: 'main', name: 'Main' };
    const mall = { id: 'a1b2', name: 'Mall' };

    it('reads the list from the server, not from the older copy in the browser', async () => {
        setCachedUserProfile({ branches: [main] });
        serverHas({ branches: [main, mall] });

        expect(await fetchBranches('user-1')).toEqual([main, mall]);
    });

    it('adds a branch to the newest list on the server', async () => {
        const set = onServer({ branches: [main, mall] });
        const station = { id: expect.any(String), name: 'Station' };

        expect(await addBranch('Station', 'user-1')).toBe(true);

        expect(set).toHaveBeenCalledWith('users/user-1', { branches: [main, mall, station] }, { merge: true });
    });

    it('keeps Main when the shop adds its first branch', async () => {
        const set = onServer(undefined);

        await addBranch('Mall', 'user-1');

        expect(set).toHaveBeenCalledWith('users/user-1', { branches: [main, { id: expect.any(String), name: 'Mall' }] }, { merge: true });
    });

    it('does not add a name that is already used, also with other capital letters', async () => {
        const set = onServer({ branches: [main, mall] });

        expect(await addBranch('MALL', 'user-1')).toBe(false);

        expect(set).not.toHaveBeenCalled();
    });

    it('renames one branch and keeps its ID', async () => {
        const set = onServer({ branches: [main, mall] });

        expect(await renameBranch('main', 'Jakarta', 'user-1')).toBe(true);

        expect(set).toHaveBeenCalledWith('users/user-1', { branches: [{ id: 'main', name: 'Jakarta' }, mall] }, { merge: true });
    });

    it('does not take the name of a different branch, but can change its own capital letters', async () => {
        const refused = onServer({ branches: [main, mall] });
        expect(await renameBranch('main', 'mall', 'user-1')).toBe(false);
        expect(refused).not.toHaveBeenCalled();

        const set = onServer({ branches: [main, mall] });
        expect(await renameBranch('a1b2', 'MALL', 'user-1')).toBe(true);
        expect(set).toHaveBeenCalledWith('users/user-1', { branches: [main, { id: 'a1b2', name: 'MALL' }] }, { merge: true });
    });
});

describe('resetPassword', () => {
    it('asks Firebase to send a reset email to the given address', async () => {
        await resetPassword('shop@example.com');
        expect(sendPasswordResetEmail).toHaveBeenCalledWith(auth, 'shop@example.com');
    });
});

function mockResponse({ ok, status, json }) {
    return { ok, status, json: json ?? (async () => { throw new SyntaxError('not json'); }) };
}

describe('admin delete requests', () => {
    let fetchMock;

    beforeEach(() => {
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('posts the id and PIN with the auth token', async () => {
        fetchMock.mockResolvedValue(mockResponse({ ok: true, status: 200 }));

        await deleteOrder('order-1', '1234');

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toMatch(/\/api\/orders\/delete$/);
        expect(options.method).toBe('POST');
        expect(options.headers.Authorization).toBe('Bearer test-token');
        expect(JSON.parse(options.body)).toEqual({ orderId: 'order-1', pin: '1234' });
    });

    it('uses the inventory endpoint for items', async () => {
        fetchMock.mockResolvedValue(mockResponse({ ok: true, status: 200 }));

        await deleteInventoryItem('item-1', '1234');

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toMatch(/\/api\/inventory\/delete$/);
        expect(JSON.parse(options.body)).toEqual({ itemId: 'item-1', pin: '1234' });
    });

    it('throws the server error text on a wrong PIN', async () => {
        fetchMock.mockResolvedValue(
            mockResponse({ ok: false, status: 401, json: async () => ({ error: 'Incorrect Admin PIN' }) })
        );

        await expect(deleteOrder('order-1', '0000')).rejects.toThrow('Incorrect Admin PIN');
    });

    it('throws the server rate limit message on 429', async () => {
        fetchMock.mockResolvedValue(
            mockResponse({
                ok: false,
                status: 429,
                json: async () => ({ error: 'Too many wrong PIN attempts. Please try again in 15 minutes.' }),
            })
        );

        await expect(deleteInventoryItem('item-1', '0000')).rejects.toThrow('Too many wrong PIN attempts');
    });

    it('falls back to the status code when the error body has no message', async () => {
        fetchMock.mockResolvedValue(mockResponse({ ok: false, status: 500 }));

        await expect(deleteOrder('order-1', '1234')).rejects.toThrow('Delete failed with status 500');
    });

    it('throws a connection message when the server cannot be reached', async () => {
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

        await expect(deleteOrder('order-1', '1234')).rejects.toThrow('Could not reach the server');
    });
});
