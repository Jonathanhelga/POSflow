import { describe, it, expect } from 'vitest';
const { isCatalogShopId, publicCatalogItem, publicCatalogShop } = require('./catalogPublic.js');

const SECRET_ITEM = {
    itemName: 'Iced Latte',
    sku: 'SKU-0009',
    sellPrice: 28000,
    costPrice: 12000,
    supplier: 'Bean Co',
    ownerId: 'owner-should-never-leave',
    imagePath: 'itemImages/owner/secret.webp',
    imageUrl: 'https://storage.googleapis.com/bucket/itemImages/owner/latte.webp',
    imageCrop: { zoom: 1.5, x: 40, y: 60 },
    description: 'Cold brew with milk',
    stockLevel: 12,
    minStockLevel: 3,
    unit: 'cup',
    trackStock: true,
    tagColor: 'blue',
    promo: { price: 1000, limit: 5 },
    public: { listed: true },
};

const FORBIDDEN = ['sku', 'costPrice', 'supplier', 'ownerId', 'imagePath', 'stockLevel', 'minStockLevel', 'tagColor', 'promo', 'public'];

describe('isCatalogShopId', () => {
    it('accepts a Firebase uid and rejects anything that could be a path', () => {
        expect(isCatalogShopId('a'.repeat(28))).toBe(true);
        expect(isCatalogShopId('short')).toBe(false);
        expect(isCatalogShopId('a'.repeat(28) + '/otps')).toBe(false);
        expect(isCatalogShopId('../users')).toBe(false);
        expect(isCatalogShopId(null)).toBe(false);
    });
});

describe('publicCatalogItem', () => {
    it('hides an item that was never listed', () => {
        expect(publicCatalogItem('id-1', { itemName: 'Secret', sku: 'SKU-1', costPrice: 5 })).toBeNull();
        expect(publicCatalogItem('id-1', { ...SECRET_ITEM, public: { listed: false } })).toBeNull();
    });

    it('returns only the fields a listed item allows by default', () => {
        const item = publicCatalogItem('latte', SECRET_ITEM);
        expect(item).toEqual({
            id: 'latte',
            name: 'Iced Latte',
            soldOut: false,
            price: 28000,
            description: 'Cold brew with milk',
            imageUrl: SECRET_ITEM.imageUrl,
            imageCrop: { zoom: 1.5, x: 40, y: 60 },
        });
        FORBIDDEN.forEach(key => expect(item).not.toHaveProperty(key));
    });

    it('drops a field when its share flag is off', () => {
        const item = publicCatalogItem('latte', {
            ...SECRET_ITEM,
            public: { listed: true, showPrice: false, showPhoto: false, showDescription: false, showQty: true },
        });
        expect(item).toEqual({
            id: 'latte',
            name: 'Iced Latte',
            soldOut: false,
            qty: 12,
            unit: 'cup',
        });
        expect(item).not.toHaveProperty('price');
        expect(item).not.toHaveProperty('imageUrl');
        expect(item).not.toHaveProperty('description');
    });

    it('does not show a quantity for a service', () => {
        const item = publicCatalogItem('cut', {
            itemName: 'Haircut',
            sellPrice: 50000,
            stockLevel: 0,
            trackStock: false,
            public: { listed: true, showQty: true, showPrice: true },
        });
        expect(item.qty).toBeUndefined();
        expect(item.price).toBe(50000);
    });

    it('marks sold out and refuses a photo that is not an https URL', () => {
        const item = publicCatalogItem('latte', {
            ...SECRET_ITEM,
            imageUrl: 'javascript:alert(1)',
            imageCrop: { zoom: 99, x: -10, y: 200 },
            public: { listed: true, soldOut: true },
        });
        expect(item.soldOut).toBe(true);
        expect(item.imageUrl).toBeUndefined();
        expect(item.imageCrop).toBeUndefined();
    });
});

describe('publicCatalogItem categories', () => {
    const categoriesOf = (fields) => publicCatalogItem('x', { itemName: 'X', public: { listed: true }, ...fields })?.categories;

    it('reads the list and the older single category', () => {
        expect(categoriesOf({ categories: ['Coffee', 'Cold'] })).toEqual(['Coffee', 'Cold']);
        expect(categoriesOf({ category: 'Food' })).toEqual(['Food']);
        expect(categoriesOf({ categories: [], category: 'Food' })).toBeUndefined();
    });

    it('drops blanks, duplicates and values that are not text', () => {
        expect(categoriesOf({ categories: [' Coffee ', 'Coffee', '', '  ', null, 7, { name: 'Tea' }] })).toEqual(['Coffee']);
    });

    it('leaves the field out when there is no category', () => {
        const item = publicCatalogItem('x', { itemName: 'X', public: { listed: true } });
        expect(item).not.toHaveProperty('categories');
        expect(categoriesOf({ category: 42 })).toBeUndefined();
    });
});

describe('publicCatalogShop', () => {
    it('returns the public shop fields and defaults the rest', () => {
        expect(publicCatalogShop({
            business_name: ' Morning Cafe ',
            currency: 'IDR',
            catalogCardLayout: 'row',
            business_email: 'owner@shop.test',
            tax_rate: 11,
        })).toEqual({ name: 'Morning Cafe', currency: 'IDR', cardLayout: 'row' });

        expect(publicCatalogShop({})).toEqual({ name: '', currency: 'IDR', cardLayout: 'column' });
    });
});
