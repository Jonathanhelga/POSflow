// Item photos: the picker used by Add Item and Manage Item, the resize that runs before upload, and the per-item crop.
// The upload itself is uploadItemImage in firebase.js.
//
// The whole photo is uploaded (shrunk, never cut), and each item keeps its own crop:
//   item.imageCrop = { zoom: 1.4, x: 40, y: 55 }   zoom 1-4, x/y = focus point in percent (50/50 = center)
// The crop is applied when the photo is drawn (applyCrop + .c-cropped-img), so it can be changed at any time.

const MAX_SIDE = 800;                     // longest side of the uploaded photo
const MAX_INPUT_BYTES = 20 * 1024 * 1024; // refuse anything bigger before decoding it

export const DEFAULT_CROP = { zoom: 1, x: 50, y: 50 };
export const ZOOM_LIMITS = { min: 1, max: 4, step: 0.05 };

// The size to draw a w x h photo at so its longest side is at most maxSide. Never scales up.
export function fitWithin(w, h, maxSide = MAX_SIDE) {
    const scale = Math.min(1, maxSide / Math.max(w, h));
    return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

function clamp(value, min, max) {return Math.min(max, Math.max(min, value));}

// Saved crop (or none, for items without one) -> a complete crop inside the limits.
export function normalizeCrop(raw) {
    const num = (v, fallback) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : fallback);
    return {
        zoom: Math.round(clamp(num(raw?.zoom, DEFAULT_CROP.zoom), ZOOM_LIMITS.min, ZOOM_LIMITS.max) * 100) / 100,
        x: Math.round(clamp(num(raw?.x, DEFAULT_CROP.x), 0, 100) * 10) / 10,
        y: Math.round(clamp(num(raw?.y, DEFAULT_CROP.y), 0, 100) * 10) / 10,
    };
}

export function isDefaultCrop(crop) {
    const c = normalizeCrop(crop);
    return c.zoom === DEFAULT_CROP.zoom && c.x === DEFAULT_CROP.x && c.y === DEFAULT_CROP.y;
}

// Sets the three CSS variables .c-cropped-img reads. Used by the grid and the picker preview, so both draw the crop the same way.
export function applyCrop(imgEl, crop) {
    const c = normalizeCrop(crop);
    imgEl.style.setProperty('--crop-x', `${c.x}%`);
    imgEl.style.setProperty('--crop-y', `${c.y}%`);
    imgEl.style.setProperty('--crop-zoom', String(c.zoom));
}

// How far, in percent, the focus point moves when the photo is dragged by `dragPx` inside a box of `boxPx`.
// renderedPx is the photo's size along that axis after object-fit: cover. At zoom z the hidden part is z * renderedPx - boxPx,
// and x/y sweep exactly that, so the photo follows the finger. Returns 0 when nothing is hidden along that axis.
export function cropShift(dragPx, renderedPx, boxPx, zoom) {
    const hidden = zoom * renderedPx - boxPx;
    return hidden > 0.5 ? (-dragPx / hidden) * 100 : 0;
}

function toBlob(canvas, type, quality) {return new Promise(resolve => canvas.toBlob(resolve, type, quality));}

// Shrinks the photo so its longest side is at most 800px, keeping all of it, and encodes it as WebP.
// Safari cannot encode WebP and hands back a PNG instead, so there it is redrawn on white (JPEG has no transparency) and saved as JPEG.
export async function prepareItemImage(file) {
    const bitmap = await createImageBitmap(file);
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const webp = await toBlob(canvas, 'image/webp', 0.82);
    if (webp?.type === 'image/webp') {return webp;}
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    const jpeg = await toBlob(canvas, 'image/jpeg', 0.85);
    if (!jpeg) {throw new Error('This browser could not encode the image.');}
    return jpeg;
}

// Wires one .c-image-picker block, including its crop editor. Nothing is uploaded here: the form reads these on save.
//   load(url, crop)  shows the saved photo and crop (or none) and forgets any pending change
//   change           { kind: 'keep' } | { kind: 'replace', file } | { kind: 'remove' }
//   crop             the crop currently shown, normalized
//   cropChanged      true when the crop differs from the one passed to load
export function attachImagePicker(root, { onError } = {}) {
    const input      = root.querySelector('.c-image-picker__input');
    const preview    = root.querySelector('.c-image-picker__preview');
    const img        = root.querySelector('.c-image-picker__img');
    const chooseBtn  = root.querySelector('.c-image-picker__choose');
    const removeBtn  = root.querySelector('.c-image-picker__remove');
    const cropRow    = root.querySelector('.c-image-picker__crop');
    const zoomSlider = root.querySelector('.c-image-picker__zoom');
    const zoomValue  = root.querySelector('.c-image-picker__zoom-value');
    const centerBtn  = root.querySelector('.c-image-picker__center');

    let savedUrl = null;
    let savedCrop = { ...DEFAULT_CROP };
    let crop = { ...DEFAULT_CROP };
    let file = null;
    let removed = false;
    let objectUrl = null;
    let drag = null;   // { id, x, y } while a pointer is dragging the photo

    zoomSlider.min = ZOOM_LIMITS.min;
    zoomSlider.max = ZOOM_LIMITS.max;
    zoomSlider.step = ZOOM_LIMITS.step;

    function revokePreview() {if (objectUrl) {URL.revokeObjectURL(objectUrl); objectUrl = null;}}

    function renderCrop() {
        crop = normalizeCrop(crop);
        applyCrop(img, crop);
        zoomSlider.value = crop.zoom;
        zoomSlider.style.setProperty('--fill', `${((crop.zoom - ZOOM_LIMITS.min) / (ZOOM_LIMITS.max - ZOOM_LIMITS.min)) * 100}%`);
        zoomValue.textContent = `${crop.zoom.toFixed(2)}x`;
    }

    // The placeholder icon hides itself in CSS whenever the img is visible.
    function show(url) {
        if (url) {img.src = url;}
        else {img.removeAttribute('src');}
        img.hidden = !url;
        removeBtn.hidden = !url;
        cropRow.hidden = !url;
        preview.classList.toggle('is-editable', Boolean(url));
        preview.tabIndex = url ? 0 : -1;
        chooseBtn.textContent = url ? 'Change Photo' : 'Choose Photo';
        renderCrop();
    }

    // Moves the focus point by a drag of (dx, dy) screen pixels.
    function moveBy(dx, dy) {
        if (!img.naturalWidth) {return;}
        const box = preview.clientWidth;
        const cover = Math.max(box / img.naturalWidth, box / img.naturalHeight);
        crop = { ...crop, x: crop.x + cropShift(dx, img.naturalWidth * cover, box, crop.zoom), y: crop.y + cropShift(dy, img.naturalHeight * cover, box, crop.zoom) };
        renderCrop();
    }

    chooseBtn.addEventListener('click', () => input.click());

    input.addEventListener('change', () => {
        const picked = input.files?.[0];
        input.value = '';  // so picking the same file again still fires change
        if (!picked) {return;}
        if (!picked.type.startsWith('image/')) {onError?.('That file is not an image.'); return;}
        if (picked.size > MAX_INPUT_BYTES) {onError?.('That image is larger than 20 MB.'); return;}
        revokePreview();
        file = picked;
        removed = false;
        crop = { ...DEFAULT_CROP };   // a new photo starts centered
        objectUrl = URL.createObjectURL(picked);
        show(objectUrl);
    });

    removeBtn.addEventListener('click', () => {
        revokePreview();
        file = null;
        removed = Boolean(savedUrl);
        crop = { ...DEFAULT_CROP };
        show(null);
    });

    // Drag the photo (mouse, pen or finger). Pointer capture keeps the drag going when the pointer leaves the box.
    preview.addEventListener('pointerdown', (e) => {
        if (img.hidden) {return;}
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        preview.setPointerCapture(e.pointerId);
        preview.classList.add('is-dragging');
        e.preventDefault();
    });
    preview.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) {return;}
        moveBy(e.clientX - drag.x, e.clientY - drag.y);
        drag = { ...drag, x: e.clientX, y: e.clientY };
    });
    const endDrag = (e) => {if (drag && e.pointerId === drag.id) {drag = null; preview.classList.remove('is-dragging');}};
    preview.addEventListener('pointerup', endDrag);
    preview.addEventListener('pointercancel', endDrag);

    // Arrow keys move the photo for keyboard users, 4px per press, the same way a drag in that direction would.
    preview.addEventListener('keydown', (e) => {
        const step = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
        if (!step || img.hidden) {return;}
        e.preventDefault();
        moveBy(step[0], step[1]);
    });

    zoomSlider.addEventListener('input', () => {crop = { ...crop, zoom: Number(zoomSlider.value) }; renderCrop();});
    centerBtn.addEventListener('click', () => {crop = { ...DEFAULT_CROP }; renderCrop();});

    return {
        load(url, savedCropValue) {
            revokePreview();
            savedUrl = url || null;
            savedCrop = normalizeCrop(savedCropValue);
            crop = { ...savedCrop };
            file = null;
            removed = false;
            show(savedUrl);
        },
        get change() {
            if (file) {return { kind: 'replace', file };}
            return removed ? { kind: 'remove' } : { kind: 'keep' };
        },
        get crop() {return normalizeCrop(crop);},
        get cropChanged() {
            const c = normalizeCrop(crop);
            return c.zoom !== savedCrop.zoom || c.x !== savedCrop.x || c.y !== savedCrop.y;
        },
    };
}
