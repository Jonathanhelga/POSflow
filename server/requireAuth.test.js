import { describe, it, expect, vi } from 'vitest';
const { createRequireAuth } = require('./requireAuth.js');

function mockRes() {
    return {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
}

describe('requireAuth', () => {
    it('rejects a missing Authorization header with 401', async () => {
        const requireAuth = createRequireAuth(vi.fn());
        const req = { headers: {} };
        const res = mockRes();
        const next = vi.fn();

        await requireAuth(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: 'Missing authorization token' });
        expect(next).not.toHaveBeenCalled();
    });

    it('rejects a header that is not Bearer with 401', async () => {
        const verifyIdToken = vi.fn();
        const requireAuth = createRequireAuth(verifyIdToken);
        const req = { headers: { authorization: 'Basic abc' } };
        const res = mockRes();
        const next = vi.fn();

        await requireAuth(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: 'Missing authorization token' });
        expect(verifyIdToken).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    it('rejects an invalid token with 401', async () => {
        const verifyIdToken = vi.fn(async () => {
            throw new Error('bad token');
        });
        const requireAuth = createRequireAuth(verifyIdToken);
        const req = { headers: { authorization: 'Bearer stale-token' } };
        const res = mockRes();
        const next = vi.fn();

        await requireAuth(req, res, next);

        expect(verifyIdToken).toHaveBeenCalledWith('stale-token');
        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: 'Invalid or expired session' });
        expect(next).not.toHaveBeenCalled();
    });

    it('attaches uid and calls next for a valid token', async () => {
        const verifyIdToken = vi.fn(async () => ({ uid: 'owner-1' }));
        const requireAuth = createRequireAuth(verifyIdToken);
        const req = { headers: { authorization: 'Bearer good-token' } };
        const res = mockRes();
        const next = vi.fn();

        await requireAuth(req, res, next);

        expect(req.uid).toBe('owner-1');
        expect(next).toHaveBeenCalledOnce();
        expect(res.statusCode).toBeNull();
    });
});
