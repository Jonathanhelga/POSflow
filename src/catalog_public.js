// Per-item public catalog share settings (Customer Catalog modal).
// Missing `public` on an item means not listed — safe default.

export const DEFAULT_PUBLIC = {
    listed: false,
    showPrice: true,
    showPhoto: true,
    showDescription: true,
    showQty: false,
    soldOut: false,
};

export function readPublicSettings(item) {
    const raw = item?.public;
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

// Shown in the photo box of an item that has no photo.
export function itemInitial(name) {return (Array.from(String(name ?? '').trim())[0] ?? '').toLocaleUpperCase();}

export function normalizeCardLayout(value) {
    return value === 'row' ? 'row' : 'column';
}

// null means the shop has never saved a catalog card shape.
export function savedCatalogCardLayout(profile) {
    const value = profile?.catalogCardLayout;
    if (value === 'row' || value === 'column') return value;
    return null;
}

export function publicSettingsFromForm(form) {
    return {
        listed: !!form.listed?.checked,
        showPrice: !!form.showPrice?.checked,
        showPhoto: !!form.showPhoto?.checked,
        showDescription: !!form.showDescription?.checked,
        showQty: !!form.showQty?.checked,
        soldOut: !!form.soldOut?.checked,
    };
}
