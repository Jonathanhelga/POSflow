import { describe, it, expect } from 'vitest';
import { serverUrl } from './server_url.js';

const env = { DEV: true, VITE_SERVER_URL: 'http://localhost:3000' };

describe('serverUrl', () => {
    it('keeps the configured URL on this Mac and in production', () => {
        expect(serverUrl(env, { hostname: 'localhost' })).toBe('http://localhost:3000');
        expect(serverUrl(env, { hostname: '127.0.0.1' })).toBe('http://localhost:3000');
        expect(serverUrl({ DEV: false, VITE_SERVER_URL: 'https://pos-api.example' }, { hostname: '192.168.103.233' }))
            .toBe('https://pos-api.example');
    });

    it('calls this Mac when the page was opened through its network address', () => {
        expect(serverUrl(env, { hostname: '192.168.103.233' })).toBe('http://192.168.103.233:3000');
    });
});
