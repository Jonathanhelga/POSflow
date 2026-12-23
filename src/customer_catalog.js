import { updateItemData, getCurrentCurrency, getCachedUserProfile, saveCatalogCardLayout } from './firebase';
import { toggleModal } from './modal-handler';
import { allItems, getItemsStatus, onItemsChanged, filterItems } from './search_item';
import { createSelection } from './selection';
import { showToast } from './toast';
import { skeletonBar } from './skeleton';
import { attachListKeyNav, rerenderKeepingPlace } from './listKeyNav';
import { swatchFor } from './themes';
import {
    applyCrop,
    cropShift,
    normalizeCrop,
    DEFAULT_CROP,
    ZOOM_LIMITS,
} from './item_image';
import { formatCurrency, getCurrencySymbol } from './formatCurrency';
import { isStockTracked } from './item_type';
import { readPublicSettings, publicSettingsFromForm, normalizeCardLayout, savedCatalogCardLayout, itemInitial } from './catalog_public';

const CARD_LAYOUT_KEY = 'cc-preview-layout';
let ownerUid = null;
let layoutSaveToken = 0;

let filteredItems = [];
const selection = createSelection();
let saveToken = 0;
let previewCrop = { ...DEFAULT_CROP };
let cropDrag = null;
let cropSaveTimer = null;

function shareForm() {
    return {
        listed: document.getElementById('cc-listed'),
        showPrice: document.getElementById('cc-show-price'),
        showPhoto: document.getElementById('cc-show-photo'),
        showDescription: document.getElementById('cc-show-description'),
        showQty: document.getElementById('cc-show-qty'),
        soldOut: document.getElementById('cc-sold-out'),
    };
}

function setPreviewText(el, text, visible) {
    // Keep the slot in layout so every card stays the same size; hide content only.
    if (!visible || !text) {
        el.textContent = '\u00a0';
        el.classList.add('is-empty');
        return;
    }
    el.classList.remove('is-empty');
    el.textContent = text;
}

function setSaveStatus(text, isError = false) {
    const el = document.getElementById('cc-save-status');
    el.textContent = text;
    el.classList.toggle('cc-save-status--error', isError);
}

function syncCropControls() {
    previewCrop = normalizeCrop(previewCrop);
    const zoomSlider = document.getElementById('cc-zoom');
    const zoomValue = document.getElementById('cc-zoom-value');
    zoomSlider.min = ZOOM_LIMITS.min;
    zoomSlider.max = ZOOM_LIMITS.max;
    zoomSlider.step = ZOOM_LIMITS.step;
    zoomSlider.value = previewCrop.zoom;
    zoomSlider.style.setProperty(
        '--fill',
        `${((previewCrop.zoom - ZOOM_LIMITS.min) / (ZOOM_LIMITS.max - ZOOM_LIMITS.min)) * 100}%`,
    );
    zoomValue.textContent = `${previewCrop.zoom.toFixed(2)}x`;

    const img = document.getElementById('cc-preview-img');
    if (!img.hidden) applyCrop(img, previewCrop);
}

function readStoredCardLayout() {
    try {
        const stored = localStorage.getItem(CARD_LAYOUT_KEY);
        if (stored === 'row' || stored === 'column') return stored;
    } catch {
        // Private mode can block storage. The shop account is the source of truth.
    }
    return null;
}

function clearStoredCardLayout() {
    try {
        localStorage.removeItem(CARD_LAYOUT_KEY);
    } catch {
        // Nothing to clear when storage is blocked.
    }
}

function applyCardLayout(layout) {
    const row = normalizeCardLayout(layout) === 'row';
    document.querySelector('#cc-detail-view .cc-preview-col').classList.toggle('is-row', row);
    document.getElementById('cc-preview-card').classList.toggle('is-row', row);
    document.getElementById('cc-layout-column').setAttribute('aria-pressed', row ? 'false' : 'true');
    document.getElementById('cc-layout-row').setAttribute('aria-pressed', row ? 'true' : 'false');
}

function initialCardLayout() {
    return savedCatalogCardLayout(getCachedUserProfile()) ?? readStoredCardLayout() ?? 'column';
}

async function persistCardLayout(layout) {
    if (!ownerUid) return;
    const token = ++layoutSaveToken;
    try {
        await saveCatalogCardLayout(ownerUid, layout);
        if (token !== layoutSaveToken) return;
        clearStoredCardLayout();
    } catch (error) {
        console.error('Failed to save catalog layout:', error);
        if (token !== layoutSaveToken) return;
        showToast('Could not save the preview layout. Check your connection.', 'error');
    }
}

function chooseCardLayout(layout) {
    const next = normalizeCardLayout(layout);
    applyCardLayout(next);
    persistCardLayout(next);
}

function setCropEditable(enabled) {
    const media = document.getElementById('cc-preview-media');
    const cropRow = document.getElementById('cc-preview-crop');
    cropRow.classList.toggle('is-invisible', !enabled);
    media.classList.toggle('is-editable', enabled);
    media.tabIndex = enabled ? 0 : -1;
    if (!enabled) {
        media.classList.remove('is-dragging');
        cropDrag = null;
    }
}

function moveCropBy(dx, dy) {
    const img = document.getElementById('cc-preview-img');
    const media = document.getElementById('cc-preview-media');
    if (img.hidden || !img.naturalWidth) return;

    const boxW = media.clientWidth;
    const boxH = media.clientHeight;
    const cover = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
    previewCrop = {
        ...previewCrop,
        x: previewCrop.x + cropShift(dx, img.naturalWidth * cover, boxW, previewCrop.zoom),
        y: previewCrop.y + cropShift(dy, img.naturalHeight * cover, boxH, previewCrop.zoom),
    };
    syncCropControls();
}

function refreshPreview() {
    const item = selection.get();
    if (!item) return;

    const settings = publicSettingsFromForm(shareForm());
    const hiddenNote = document.getElementById('cc-preview-hidden');
    const card = document.getElementById('cc-preview-card');

    if (!settings.listed) {
        hiddenNote.classList.remove('is-hidden');
        card.classList.add('is-hidden');
        setCropEditable(false);
        return;
    }

    hiddenNote.classList.add('is-hidden');
    card.classList.remove('is-hidden');

    document.getElementById('cc-preview-name').textContent = item.itemName ?? '—';

    const currency = getCurrentCurrency();
    const symbol = getCurrencySymbol(currency);
    setPreviewText(
        document.getElementById('cc-preview-price'),
        `${symbol} ${formatCurrency(item.sellPrice, currency)}`,
        settings.showPrice,
    );

    const qtyText = isStockTracked(item)
        ? `${item.stockLevel ?? 0}${item.unit ? ` ${item.unit}` : ''}`
        : '';
    setPreviewText(document.getElementById('cc-preview-qty'), qtyText, settings.showQty && !!qtyText);

    setPreviewText(
        document.getElementById('cc-preview-desc'),
        (item.description || '').trim(),
        settings.showDescription,
    );

    const soldOut = document.getElementById('cc-preview-soldout');
    soldOut.classList.toggle('is-hidden', !settings.soldOut);
    card.classList.toggle('is-soldout', settings.soldOut);

    // Media box always stays — Photo off (or no image) keeps the empty slot so cards match.
    const img = document.getElementById('cc-preview-img');
    const empty = document.getElementById('cc-preview-media-empty');
    const media = document.getElementById('cc-preview-media');
    const canCrop = settings.showPhoto && !!item.imageUrl;
    media.hidden = false;
    card.classList.remove('cc-preview-card--no-media');
    if (canCrop) {
        img.hidden = false;
        empty.hidden = true;
        img.src = item.imageUrl;
        applyCrop(img, previewCrop);
        syncCropControls();
    } else {
        img.hidden = true;
        img.removeAttribute('src');
        empty.hidden = false;
        empty.textContent = itemInitial(item.itemName);
    }
    setCropEditable(canCrop);
}

function buildItemSkeleton(count = 6) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
        const card = document.createElement('div');
        card.className = 'cc-card is-skeleton';
        const top = document.createElement('div');
        top.className = 'cc-card__top';
        const dot = skeletonBar('9px', '9px');
        dot.classList.add('skeleton-bar--dot');
        top.append(dot, skeletonBar('60%', '1rem'));
        card.append(top, skeletonBar('35%', '0.85rem'));
        frag.appendChild(card);
    }
    return frag;
}

function clearDetail() {
    selection.clear();
    saveToken += 1;
    clearTimeout(cropSaveTimer);
    cropSaveTimer = null;
    previewCrop = { ...DEFAULT_CROP };
    document.getElementById('cc-placeholder').classList.remove('is-hidden');
    document.getElementById('cc-detail-view').classList.add('is-hidden');
    setCropEditable(false);
    setSaveStatus('');
}

function populateDetail(item) {
    document.getElementById('cc-placeholder').classList.add('is-hidden');
    document.getElementById('cc-detail-view').classList.remove('is-hidden');

    clearTimeout(cropSaveTimer);
    cropSaveTimer = null;

    const settings = readPublicSettings(item);
    const form = shareForm();
    form.listed.checked = settings.listed;
    form.showPrice.checked = settings.showPrice;
    form.showPhoto.checked = settings.showPhoto;
    form.showDescription.checked = settings.showDescription;
    form.showQty.checked = settings.showQty;
    form.soldOut.checked = settings.soldOut;
    previewCrop = normalizeCrop(item.imageCrop);
    setSaveStatus('');
    refreshPreview();
}

function selectItem(item, cardEl) {
    document.querySelectorAll('#cc-item-list .cc-card').forEach((c) => c.classList.remove('cc-card--active'));
    cardEl.classList.add('cc-card--active');
    selection.set(item);
    populateDetail(item);
}

function renderItemList(items) {
    const container = document.getElementById('cc-item-list');
    container.replaceChildren();

    if (items.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'cc-empty';
        empty.textContent = 'No items found.';
        container.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    items.forEach((item) => {
        const card = document.createElement('div');
        card.className = 'cc-card';
        if (selection.is(item)) card.classList.add('cc-card--active');
        card.dataset.itemId = item.id;

        const topRow = document.createElement('div');
        topRow.className = 'cc-card__top';

        const dot = document.createElement('span');
        dot.className = 'cc-card__dot';
        dot.style.backgroundColor = swatchFor(item.tagColor);

        const nameSpan = document.createElement('span');
        nameSpan.className = 'cc-card__name';
        nameSpan.textContent = item.itemName ?? '—';

        topRow.append(dot, nameSpan);

        const meta = document.createElement('div');
        meta.className = 'cc-card__meta';

        const skuSpan = document.createElement('span');
        skuSpan.className = 'cc-card__sku';
        skuSpan.textContent = item.sku ?? '—';

        const badge = document.createElement('span');
        badge.className = 'cc-card__badge';
        const listed = readPublicSettings(item).listed;
        badge.textContent = listed ? 'Listed' : 'Hidden';
        badge.classList.toggle('cc-card__badge--listed', listed);

        meta.append(skuSpan, badge);
        card.append(topRow, meta);
        card.addEventListener('click', () => selectItem(item, card));
        frag.appendChild(card);
    });
    container.appendChild(frag);
}

function refreshItemList() {
    const list = document.getElementById('cc-item-list');
    const status = getItemsStatus();
    if (status === 'loading') {
        list.replaceChildren(buildItemSkeleton());
        return;
    }
    if (status === 'error' && allItems.length === 0) {
        const errMsg = document.createElement('p');
        errMsg.className = 'cc-empty cc-empty--error';
        errMsg.textContent = 'Failed to load inventory.';
        list.replaceChildren(errMsg);
        return;
    }
    filteredItems = filterItems(document.getElementById('cc-search').value);
    rerenderKeepingPlace(list, () => renderItemList(filteredItems));
}

function handleItemsChanged() {
    if (document.getElementById('customer-catalog-modal').classList.contains('is-hidden')) return;
    // Don't wipe an in-progress crop drag when our own save echoes back.
    if (cropDrag) {
        refreshItemList();
        return;
    }
    const item = selection.get();
    if (item && !allItems.includes(item)) clearDetail();
    else if (item) populateDetail(item);
    refreshItemList();
}

async function autoSaveSettings() {
    const item = selection.get();
    if (!item) return;

    const publicSettings = publicSettingsFromForm(shareForm());
    const token = ++saveToken;
    const itemId = item.id;

    item.public = publicSettings;
    refreshItemList();
    setSaveStatus('Saving…');

    try {
        await updateItemData(itemId, { public: publicSettings });
        if (token !== saveToken || selection.get()?.id !== itemId) return;
        setSaveStatus('Saved');
    } catch (error) {
        console.error('Failed to save catalog settings:', error);
        if (token !== saveToken || selection.get()?.id !== itemId) return;
        setSaveStatus('Could not save', true);
        showToast(`Failed to save: ${error.message}`, 'error');
    }
}

function queueCropSave() {
    clearTimeout(cropSaveTimer);
    cropSaveTimer = setTimeout(() => {
        cropSaveTimer = null;
        autoSaveCrop();
    }, 250);
}

async function autoSaveCrop() {
    const item = selection.get();
    if (!item?.imageUrl) return;

    const crop = normalizeCrop(previewCrop);
    const token = ++saveToken;
    const itemId = item.id;

    item.imageCrop = crop;
    setSaveStatus('Saving…');

    try {
        await updateItemData(itemId, { imageCrop: crop });
        if (token !== saveToken || selection.get()?.id !== itemId) return;
        setSaveStatus('Saved');
    } catch (error) {
        console.error('Failed to save photo crop:', error);
        if (token !== saveToken || selection.get()?.id !== itemId) return;
        setSaveStatus('Could not save', true);
        showToast(`Failed to save: ${error.message}`, 'error');
    }
}

function openCatalog() {
    clearDetail();
    document.getElementById('cc-search').value = '';
    refreshItemList();
}

function initCropInteractions() {
    const media = document.getElementById('cc-preview-media');
    const zoomSlider = document.getElementById('cc-zoom');
    const centerBtn = document.getElementById('cc-crop-center');

    media.addEventListener('pointerdown', (e) => {
        const img = document.getElementById('cc-preview-img');
        if (img.hidden || !media.classList.contains('is-editable')) return;
        if (e.target.closest('#cc-preview-crop')) return;
        cropDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        media.setPointerCapture(e.pointerId);
        media.classList.add('is-dragging');
        e.preventDefault();
    });
    media.addEventListener('pointermove', (e) => {
        if (!cropDrag || e.pointerId !== cropDrag.id) return;
        moveCropBy(e.clientX - cropDrag.x, e.clientY - cropDrag.y);
        cropDrag = { ...cropDrag, x: e.clientX, y: e.clientY };
    });
    const endDrag = (e) => {
        if (!cropDrag || e.pointerId !== cropDrag.id) return;
        cropDrag = null;
        media.classList.remove('is-dragging');
        queueCropSave();
    };
    media.addEventListener('pointerup', endDrag);
    media.addEventListener('pointercancel', endDrag);

    media.addEventListener('keydown', (e) => {
        const step = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
        const img = document.getElementById('cc-preview-img');
        if (!step || img.hidden || !media.classList.contains('is-editable')) return;
        e.preventDefault();
        moveCropBy(step[0], step[1]);
        queueCropSave();
    });

    zoomSlider.addEventListener('input', () => {
        previewCrop = { ...previewCrop, zoom: Number(zoomSlider.value) };
        syncCropControls();
        queueCropSave();
    });

    centerBtn.addEventListener('click', () => {
        previewCrop = { ...DEFAULT_CROP };
        syncCropControls();
        queueCropSave();
    });
}

export function initCustomerCatalog(user) {
    ownerUid = user?.uid ?? null;
    const openBtn = document.getElementById('customer-catalog-open');
    if (!openBtn) return;

    const accountLayout = savedCatalogCardLayout(getCachedUserProfile());
    applyCardLayout(initialCardLayout());
    if (!accountLayout && ownerUid && readStoredCardLayout() === 'row') persistCardLayout('row');

    openBtn.addEventListener('click', () => {
        toggleModal('features-modal');
        toggleModal('customer-catalog-modal');
        openCatalog();
    });

    document.getElementById('cc-detail-view').addEventListener('submit', (event) => {
        event.preventDefault();
    });
    document.getElementById('cc-search').addEventListener('input', refreshItemList);

    Object.values(shareForm()).forEach((input) => {
        input.addEventListener('change', () => {
            refreshPreview();
            autoSaveSettings();
        });
    });

    document.getElementById('cc-layout-column').addEventListener('click', () => chooseCardLayout('column'));
    document.getElementById('cc-layout-row').addEventListener('click', () => chooseCardLayout('row'));

    initCropInteractions();

    attachListKeyNav({
        scope: document.getElementById('customer-catalog-modal'),
        container: document.getElementById('cc-item-list'),
        cardSelector: '.cc-card',
        searchInput: document.getElementById('cc-search'),
        getItems: () => filteredItems,
        onOpen: (item, card) => selectItem(item, card),
    });

    onItemsChanged(handleItemsChanged);
}
