import { describe, it, expect } from 'vitest';
const { isAllowedOrigin } = require('./corsOrigins.js');

const listed = ['https://minipos-d9d92.web.app', 'http://localhost:5173'];

describe('isAllowedOrigin', () => {
    it('allows a non-browser client and the listed frontends', () => {
        expect(isAllowedOrigin(undefined, listed, false)).toBe(true);
        expect(isAllowedOrigin('https://minipos-d9d92.web.app', listed, false)).toBe(true);
        expect(isAllowedOrigin('http://localhost:5173', listed, false)).toBe(true);
    });

    it('allows this Mac on the LAN only when private dev origins are on', () => {
        const lan = 'http://192.168.103.233:5174';
        expect(isAllowedOrigin(lan, listed, true)).toBe(true);
        expect(isAllowedOrigin('http://127.0.0.1:5174', listed, true)).toBe(true);
        expect(isAllowedOrigin('http://10.0.0.4:5173', listed, true)).toBe(true);
        expect(isAllowedOrigin(lan, listed, false)).toBe(false);
    });

    it('rejects a public site and a lookalike host', () => {
        expect(isAllowedOrigin('https://evil.example', listed, true)).toBe(false);
        expect(isAllowedOrigin('http://8.8.8.8:5174', listed, true)).toBe(false);
        expect(isAllowedOrigin('http://192.168.103.233.evil.com', listed, true)).toBe(false);
    });
});
