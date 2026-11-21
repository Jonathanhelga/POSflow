import { describe, it, expect } from 'vitest';
const { isOwnedImagePath, imageTypeFromBytes, newImagePath, publicImageUrl } = require('./itemImage.js');

const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const webpBytes = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

describe('imageTypeFromBytes', () => {
    it('reads JPEG and WebP from their first bytes', () => {
        expect(imageTypeFromBytes(jpegBytes)).toBe('image/jpeg');
        expect(imageTypeFromBytes(webpBytes)).toBe('image/webp');
    });

    it('rejects anything else, whatever header the client sent', () => {
        expect(imageTypeFromBytes(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
        expect(imageTypeFromBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBeNull();
        expect(imageTypeFromBytes(Buffer.from([0xff, 0xd8]))).toBeNull();
        expect(imageTypeFromBytes({})).toBeNull();
    });
});

describe('newImagePath', () => {
    it('puts a random file name inside the owner folder, which isOwnedImagePath accepts', () => {
        const path = newImagePath('u1', 'image/webp');
        expect(path).toMatch(/^itemImages\/u1\/[0-9a-f-]{36}\.webp$/);
        expect(isOwnedImagePath(path, 'u1')).toBe(true);
        expect(newImagePath('u1', 'image/jpeg')).toMatch(/\.jpg$/);
        expect(newImagePath('u1', 'image/webp')).not.toBe(path);
    });
});

describe('publicImageUrl', () => {
    it('points at storage.googleapis.com, not firebasestorage.googleapis.com', () => {
        expect(publicImageUrl('b', 'itemImages/u1/x.webp')).toBe('https://storage.googleapis.com/b/itemImages/u1/x.webp');
    });
});

describe('isOwnedImagePath', () => {
    it('accepts a file uploaded by uploadItemImage into the owner folder', () => {
        expect(isOwnedImagePath('itemImages/u1/0b6f2c1e-4d1a-4c2b-9f00-1a2b3c4d5e6f.webp', 'u1')).toBe(true);
        expect(isOwnedImagePath('itemImages/u1/abc.jpg', 'u1')).toBe(true);
    });

    it('rejects a path in another user folder', () => {
        expect(isOwnedImagePath('itemImages/u2/abc.webp', 'u1')).toBe(false);
        expect(isOwnedImagePath('itemImages/u10/abc.webp', 'u1')).toBe(false);
    });

    it('rejects paths that leave the folder or point somewhere else', () => {
        expect(isOwnedImagePath('itemImages/u1/../u2/abc.webp', 'u1')).toBe(false);
        expect(isOwnedImagePath('itemImages/u1/sub/abc.webp', 'u1')).toBe(false);
        expect(isOwnedImagePath('otps/abc.webp', 'u1')).toBe(false);
        expect(isOwnedImagePath('itemImages/u1/', 'u1')).toBe(false);
    });

    it('rejects missing values', () => {
        expect(isOwnedImagePath(undefined, 'u1')).toBe(false);
        expect(isOwnedImagePath(null, 'u1')).toBe(false);
        expect(isOwnedImagePath('itemImages//abc.webp', '')).toBe(false);
    });
});
