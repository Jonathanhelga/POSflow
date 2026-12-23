// Public catalog payloads. The phone never reads /inventory. This is the only
// shape GET /api/catalog/:shopId is allowed to return.

const SHOP_ID_RE = /^[A-Za-z0-9]{20,128}$/;

function clamp(value, min, max) {return Math.min(max, Math.max(min, value));}

function isCatalogShopId(shopId) {return typeof shopId === 'string' && SHOP_ID_RE.test(shopId);}

function readFlags(data) {
    const raw = data?.public;
    const p = raw && typeof raw === 'object' ? raw : {};
    return {
        listed: p.listed === true,
        showPrice: p.showPrice !== false,
        showPhoto: p.showPhoto !== false,
        showDescription: p.showDescription !== false,
        showQty: p.showQty === true,
        soldOut: p.soldOut === true,
    };
}

function publicCrop(raw) {
    const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
    const source = raw && typeof raw === 'object' ? raw : {};
    return {
        zoom: Math.round(clamp(num(source.zoom, 1), 1, 4) * 100) / 100,
        x: Math.round(clamp(num(source.x, 50), 0, 100) * 10) / 10,
        y: Math.round(clamp(num(source.y, 50), 0, 100) * 10) / 10,
    };
}

function httpsUrl(value) {
    return typeof value === 'string' && value.startsWith('https://') ? value : null;
}

// Same two stored shapes as src/item_categories.js: `categories[]`, or the older `category` string.
function publicCategories(data) {
    const raw = Array.isArray(data?.categories) ? data.categories : [data?.category];
    const names = raw.filter((name) => typeof name === 'string').map((name) => name.trim()).filter(Boolean);
    return [...new Set(names)];
}

// null when the item is not listed. Listed items keep only the fields their flags allow.
function publicCatalogItem(id, data) {
    const flags = readFlags(data);
    if (!flags.listed) {return null;}

    const item = {
        id,
        name: typeof data?.itemName === 'string' ? data.itemName.trim() : '',
        soldOut: flags.soldOut,
    };

    const categories = publicCategories(data);
    if (categories.length > 0) {item.categories = categories;}

    if (flags.showPrice) {
        const price = Number(data?.sellPrice);
        if (Number.isFinite(price) && price >= 0) {item.price = price;}
    }

    if (flags.showDescription && typeof data?.description === 'string') {
        const description = data.description.trim();
        if (description) {item.description = description;}
    }

    if (flags.showPhoto) {
        const imageUrl = httpsUrl(data?.imageUrl);
        if (imageUrl) {
            item.imageUrl = imageUrl;
            item.imageCrop = publicCrop(data?.imageCrop);
        }
    }

    // Quantity is a customer-facing count. Untracked items (food, services) have no count to show.
    if (flags.showQty && data?.trackStock !== false) {
        const qty = Number(data?.stockLevel);
        item.qty = Number.isFinite(qty) && qty >= 0 ? Math.round(qty * 1000) / 1000 : 0;
        if (typeof data?.unit === 'string' && data.unit.trim()) {item.unit = data.unit.trim();}
    }

    return item;
}

function publicCatalogShop(profile) {
    const name = typeof profile?.business_name === 'string' ? profile.business_name.trim() : '';
    const currency = typeof profile?.currency === 'string' && /^[A-Z]{3}$/.test(profile.currency) ? profile.currency : 'IDR';
    return {
        name,
        currency,
        cardLayout: profile?.catalogCardLayout === 'row' ? 'row' : 'column',
    };
}

module.exports = { isCatalogShopId, publicCatalogItem, publicCatalogShop };
