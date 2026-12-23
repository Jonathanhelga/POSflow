import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('firebase/app-check', () => ({
    initializeAppCheck: vi.fn(() => ({ name: 'app-check' })),
    getToken: vi.fn(async () => ({ token: 'check-token' })),
    ReCaptchaEnterpriseProvider: class {
        constructor(siteKey) { this.siteKey = siteKey; }
    },
}));

const { initializeAppCheck, getToken } = await import('firebase/app-check');
const { initAppCheck, appCheckHeaders } = await import('./app_check.js');

describe('initAppCheck', () => {
    beforeEach(() => {
        initializeAppCheck.mockClear();
        getToken.mockReset();
        getToken.mockResolvedValue({ token: 'check-token' });
        delete globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN;
        initAppCheck({}, { VITE_APPCHECK_SITE_KEY: '' });
    });

    it('stays off when no site key is set', async () => {
        expect(initAppCheck({}, { VITE_APPCHECK_SITE_KEY: '' })).toBeNull();
        expect(initializeAppCheck).not.toHaveBeenCalled();
        await expect(appCheckHeaders()).resolves.toEqual({});
    });

    it('starts App Check and returns the token header when a site key is set', async () => {
        const app = { name: 'pos' };
        initAppCheck(app, { VITE_APPCHECK_SITE_KEY: 'site-key', DEV: false });

        expect(initializeAppCheck).toHaveBeenCalledOnce();
        expect(initializeAppCheck.mock.calls[0][0]).toBe(app);
        expect(initializeAppCheck.mock.calls[0][1].provider.siteKey).toBe('site-key');
        await expect(appCheckHeaders()).resolves.toEqual({ 'X-Firebase-AppCheck': 'check-token' });
    });

    it('uses a stable debug token in dev when one is configured', () => {
        initAppCheck({}, { VITE_APPCHECK_SITE_KEY: 'site-key', DEV: true, VITE_APPCHECK_DEBUG_TOKEN: 'debug-1' });
        expect(globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe('debug-1');
    });

    it('returns no header when the token cannot be fetched', async () => {
        getToken.mockRejectedValue(new Error('recaptcha down'));
        initAppCheck({}, { VITE_APPCHECK_SITE_KEY: 'site-key', DEV: false });
        await expect(appCheckHeaders()).resolves.toEqual({});
    });
});
