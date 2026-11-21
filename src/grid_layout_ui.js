// Button Layout window: sliders that change how the item buttons look, live, and save to the account.
// The pure rules (defaults, limits, CSS variables) are in grid_layout.js.
import { DEFAULT_GRID_LAYOUT, LIMITS, maxImageSize, normalizeGridLayout, activeSetKey, applyGridLayout } from './grid_layout';
import { saveGridLayout } from './firebase';
import { toggleModal } from './modal-handler';

const SAVE_DELAY_MS = 600;  // a drag fires hundreds of input events; save once it settles

let layout = normalizeGridLayout(undefined);
let ownerUid = null;
let saveTimer = null;

function gridEl() {return document.getElementById('item-grid');}
function sliders() {return document.querySelectorAll('#grid-layout-modal [data-layout-key]');}

function setStatus(text, isError = false) {
    const el = document.getElementById('js-layout-status');
    el.textContent = text;
    el.classList.toggle('is-error', isError);
}

// Fill left of the knob, as a percentage the slider CSS reads from --fill.
function paintFill(slider) {slider.style.setProperty('--fill', `${((slider.value - slider.min) / (slider.max - slider.min || 1)) * 100}%`);}

// Puts the active set's values into the sliders. Image size's max follows the current button size.
function syncControls() {
    const key = activeSetKey(layout);
    const set = layout[key];
    document.getElementById('js-layout-show-images').checked = layout.showImages;
    document.getElementById('js-layout-set-name').textContent = layout.showImages ? 'Image buttons' : 'Text buttons';
    document.querySelector('#grid-layout-modal [data-layout-row="imageSize"]').hidden = !layout.showImages;
    document.getElementById('js-layout-image-hint').hidden = layout.showImages;

    sliders().forEach(slider => {
        const field = slider.dataset.layoutKey;
        if (!(field in set)) {return;}
        const limits = LIMITS[field];
        slider.min = limits.min;
        slider.max = field === 'imageSize' ? maxImageSize(set) : limits.max;
        slider.step = limits.step;
        slider.value = set[field];
        paintFill(slider);
        slider.closest('[data-layout-row]').querySelector('output').textContent = `${set[field]} px`;
    });
}

function scheduleSave() {
    if (!ownerUid) {return;}
    setStatus('Saving...');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveGridLayout(ownerUid, layout).then(() => setStatus('Saved')).catch(err => {console.error('Failed to save button layout:', err); setStatus('Could not save. Check your connection.', true);});
    }, SAVE_DELAY_MS);
}

// Every change goes through here: clamp, redraw the grid, refresh the sliders, save.
function commit(next) {
    layout = normalizeGridLayout(next);
    applyGridLayout(gridEl(), layout);
    syncControls();
    scheduleSave();
}

function handleSliderInput(event) {
    const key = activeSetKey(layout);
    commit({ ...layout, [key]: { ...layout[key], [event.target.dataset.layoutKey]: Number(event.target.value) } });
}

function handleShowImagesChange(event) {commit({ ...layout, showImages: event.target.checked });}

function handleReset() {
    const key = activeSetKey(layout);
    commit({ ...layout, [key]: { ...DEFAULT_GRID_LAYOUT[key] } });
}

// Called once at login with the saved profile, so the grid has the right look before the window is ever opened.
export function initGridLayout(savedLayout) {
    layout = normalizeGridLayout(savedLayout);
    applyGridLayout(gridEl(), layout);
}

export function initGridLayoutPanel(user) {
    ownerUid = user?.uid ?? null;
    document.getElementById('js-grid-layout-open').addEventListener('click', () => {
        setStatus('');
        syncControls();
        toggleModal('grid-layout-modal');
    });
    sliders().forEach(slider => slider.addEventListener('input', handleSliderInput));
    document.getElementById('js-layout-show-images').addEventListener('change', handleShowImagesChange);
    document.getElementById('js-layout-reset').addEventListener('click', handleReset);
}
