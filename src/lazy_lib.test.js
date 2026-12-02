import { describe, it, expect, vi } from 'vitest';
import { lazyLib } from './lazy_lib';

describe('lazyLib', () => {
    it('does not load until first call', () => {
        const load = vi.fn(async () => 'lib');
        lazyLib(load);
        expect(load).not.toHaveBeenCalled();
    });

    it('loads once and shares the result between callers', async () => {
        const load = vi.fn(async () => 'lib');
        const get = lazyLib(load);
        const [a, b] = await Promise.all([get(), get()]);
        expect(a).toBe('lib');
        expect(b).toBe('lib');
        await get();
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('retries after a failed load', async () => {
        const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('lib');
        const get = lazyLib(load);
        await expect(get()).rejects.toThrow('offline');
        await expect(get()).resolves.toBe('lib');
        expect(load).toHaveBeenCalledTimes(2);
    });
});
