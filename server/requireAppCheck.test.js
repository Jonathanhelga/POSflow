import { describe, it, expect, vi } from 'vitest';
const { createRequireAppCheck } = require('./requireAppCheck.js');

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

describe('requireAppCheck', () => {
    it('lets the request through while enforcement is off', async () => {
        const verifyToken = vi.fn();
        const requireAppCheck = createRequireAppCheck(verifyToken, false);
        const next = vi.fn();

        await requireAppCheck({ header: () => undefined }, mockRes(), next);

        expect(next).toHaveBeenCalledOnce();
        expect(verifyToken).not.toHaveBeenCalled();
    });

    it('rejects a missing token with 401 when enforcement is on', async () => {
        const requireAppCheck = createRequireAppCheck(vi.fn(), true);
        const res = mockRes();
        const next = vi.fn();

        await requireAppCheck({ header: () => undefined }, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: 'Missing App Check token' });
        expect(next).not.toHaveBeenCalled();
    });

    it('rejects a token Firebase will not accept', async () => {
        const verifyToken = vi.fn(async () => { throw new Error('bad'); });
        const requireAppCheck = createRequireAppCheck(verifyToken, true);
        const res = mockRes();
        const next = vi.fn();

        await requireAppCheck({ header: () => 'stale-token' }, res, next);

        expect(verifyToken).toHaveBeenCalledWith('stale-token');
        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: 'App Check token rejected' });
        expect(next).not.toHaveBeenCalled();
    });

    it('continues when the token is valid', async () => {
        const verifyToken = vi.fn(async () => ({ appId: 'web' }));
        const requireAppCheck = createRequireAppCheck(verifyToken, true);
        const res = mockRes();
        const next = vi.fn();

        await requireAppCheck({ header: () => 'good-token' }, res, next);

        expect(next).toHaveBeenCalledOnce();
        expect(res.statusCode).toBeNull();
    });
});
