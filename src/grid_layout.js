// How the item buttons in #item-grid look, saved per account at /users/{uid}.gridLayout.
// Image mode and text mode keep their own sizes, so text buttons can stay small while image buttons are big.
// The defaults are the look the grid had before this setting existed.

export const DEFAULT_GRID_LAYOUT = {
    showImages: false,
    text:  { minWidth: 140, height: 90,  gap: 40, radius: 10, fontSize: 20 },
    image: { minWidth: 180, height: 170, gap: 40, radius: 10, fontSize: 20, imageSize: 84 },
};

// Slider ranges. minWidth is a minimum: buttons stretch so each row fills the grid.
export const LIMITS = {
    minWidth:  { min: 80, max: 400, step: 2 },
    height:    { min: 48, max: 400, step: 2 },
    gap:       { min: 0,  max: 80,  step: 1 },
    radius:    { min: 0,  max: 60,  step: 1 },
    fontSize:  { min: 10, max: 36,  step: 1 },
    imageSize: { min: 24, max: 300, step: 2 },
};

// The photo has to leave room for the card padding sideways, and below it for the 8px gap, the 24px of padding and one line of the name.
// With the default 20px text that is 170 - 56 = 114px of room in the default image button.
export function maxImageSize(set) {
    const nameLine = Math.round((set.fontSize ?? DEFAULT_GRID_LAYOUT.image.fontSize) * 1.2);
    return Math.max(LIMITS.imageSize.min, Math.min(LIMITS.imageSize.max, set.minWidth - 16, set.height - 32 - nameLine));
}

function clamp(value, { min, max }) {return Math.min(max, Math.max(min, value));}

function normalizeSet(raw, defaults) {
    const out = {};
    for (const key of Object.keys(defaults)) {
        const n = raw?.[key] === null || raw?.[key] === '' ? NaN : Number(raw?.[key]);
        out[key] = Math.round(clamp(Number.isFinite(n) ? n : defaults[key], LIMITS[key]));
    }
    return out;
}

// Whatever was saved (or nothing, for accounts that never opened Button Layout) -> a complete layout inside LIMITS.
export function normalizeGridLayout(raw) {
    const text = normalizeSet(raw?.text, DEFAULT_GRID_LAYOUT.text);
    const image = normalizeSet(raw?.image, DEFAULT_GRID_LAYOUT.image);
    image.imageSize = Math.min(image.imageSize, maxImageSize(image));
    return { showImages: raw?.showImages === true, text, image };
}

export function activeSetKey(layout) {return layout.showImages ? 'image' : 'text';}

// Lines of the item name that fit below the stock badge row in styles/item_button.css, so a cut name ends with an ellipsis.
export function nameLines(set, showImages) {
    const badgeRow = Math.min(10, Math.max(4, set.radius * 0.3)) + 20;
    const room = set.height - badgeRow - (showImages ? 12 : 0);
    return room >= 2 * set.fontSize * 1.2 ? 2 : 1;
}

// Sets the CSS variables that styles/item_button.css reads, from the set that is in use.
export function applyGridLayout(gridEl, layout) {
    const set = layout[activeSetKey(layout)];
    gridEl.classList.toggle('is-image-mode', layout.showImages);
    gridEl.style.setProperty('--btn-min-w', `${set.minWidth}px`);
    gridEl.style.setProperty('--btn-h', `${set.height}px`);
    gridEl.style.setProperty('--btn-gap', `${set.gap}px`);
    gridEl.style.setProperty('--btn-radius', `${set.radius}px`);
    gridEl.style.setProperty('--btn-font', `${set.fontSize}px`);
    gridEl.style.setProperty('--name-lines', String(nameLines(set, layout.showImages)));
    if (layout.showImages) {gridEl.style.setProperty('--img-size', `${set.imageSize}px`);}
    else {gridEl.style.removeProperty('--img-size');}
}
