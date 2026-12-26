import { describe, it, expect, vi } from 'vitest';
const { readGoogleIdentity, findOrCreateGoogleUser, completeGoogleSignIn } = require('./googleSignIn.js');

function ticket(payload) { return { getPayload: () => payload }; }

describe('readGoogleIdentity', () => {
    it('rejects a missing token', async () => {
        await expect(readGoogleIdentity('')).rejects.toMatchObject({ status: 400 });
    });

    it('rejects a token that Google does not accept', async () => {
        const verifyIdToken = vi.fn(async () => { throw new Error('bad token'); });
        await expect(readGoogleIdentity('bad', { verifyIdToken })).rejects.toMatchObject({ status: 401 });
    });

    it('rejects an email that Google did not verify', async () => {
        const verifyIdToken = vi.fn(async () => ticket({ email: 'shop@gmail.com', email_verified: false }));
        await expect(readGoogleIdentity('token', { verifyIdToken })).rejects.toMatchObject({ status: 401 });
    });

    it('returns the verified email and the Google name', async () => {
        const verifyIdToken = vi.fn(async () => ticket({ email: 'Shop@Gmail.com', email_verified: true, name: 'Toko Jaya' }));
        await expect(readGoogleIdentity('token', { verifyIdToken })).resolves.toEqual({ email: 'shop@gmail.com', displayName: 'Toko Jaya' });
    });
});

describe('findOrCreateGoogleUser', () => {
    it('returns the existing account for that email', async () => {
        const auth = { getUserByEmail: vi.fn(async () => ({ uid: 'u1' })), createUser: vi.fn() };
        await expect(findOrCreateGoogleUser(auth, { email: 'shop@gmail.com', displayName: 'Toko' })).resolves.toEqual({ uid: 'u1' });
        expect(auth.createUser).not.toHaveBeenCalled();
    });

    it('creates an account when the email is new', async () => {
        const auth = {
            getUserByEmail: vi.fn(async () => { const error = new Error('missing'); error.code = 'auth/user-not-found'; throw error; }),
            createUser: vi.fn(async (fields) => ({ uid: 'u2', ...fields })),
        };
        await expect(findOrCreateGoogleUser(auth, { email: 'new@gmail.com', displayName: 'New Shop' })).resolves.toMatchObject({ uid: 'u2', emailVerified: true });
    });
});

describe('completeGoogleSignIn', () => {
    it('returns a custom token for a verified Google account', async () => {
        const verifyIdToken = vi.fn(async () => ticket({ email: 'shop@gmail.com', email_verified: true, name: 'Toko Jaya' }));
        const auth = { getUserByEmail: vi.fn(async () => ({ uid: 'u1', displayName: 'Toko Jaya' })), createCustomToken: vi.fn(async () => 'custom-token') };
        await expect(completeGoogleSignIn({ idToken: 'token', auth, verifyIdToken })).resolves.toEqual({ token: 'custom-token', displayName: 'Toko Jaya' });
        expect(auth.createCustomToken).toHaveBeenCalledWith('u1');
    });
});
