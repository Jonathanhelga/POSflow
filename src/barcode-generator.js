import { loadJsBarcode } from './lazy_lib';
import { DEFAULT_BACKGROUND, LABEL_SIZES, renderLabel } from './barcode_label';
import { getCurrentCurrency as currentCurrency } from './firebase';
import { allItems, getItemsStatus, onItemsChanged, filterItems } from './search_item';
import { toggleModal } from './modal-handler';
import { formatCurrency, getCurrencySymbol } from './formatCurrency';
import { showToast } from './toast';
import { createSelection } from './selection';
import { skeletonBar } from './skeleton';
import { attachListKeyNav, rerenderKeepingPlace } from './listKeyNav';
import { isStockTracked } from './item_type';
let filteredItems = [];
const selection   = createSelection();

let currentObjectUrl = null;
let uploadedPhoto = null; // a loaded <img>, or null
let previewId = 0;
let activeSize = 'large';
let backgroundColor = DEFAULT_BACKGROUND;
// helpers 

function cleanupObjectUrl() {
    if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl);
        currentObjectUrl = null;
    }
}

// item list

// Placeholder cards mirroring .bg-card, shown while inventory loads.
function buildItemSkeleton_Barcode(count = 6) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
        const card = document.createElement('div');
        card.className = 'bg-card is-skeleton';

        const topRow = document.createElement('div');
        topRow.className = 'bg-card__top-row';
        topRow.append(skeletonBar('55%', '1rem'), skeletonBar('25%', '0.8rem'));

        const secondRow = document.createElement('div');
        secondRow.className = 'bg-card__second-row';
        secondRow.append(skeletonBar('35%', '0.85rem'), skeletonBar('20%', '0.85rem'));

        card.append(topRow, secondRow);
        frag.appendChild(card);
    }
    return frag;
}

function renderItemList_Barcode(items) {
    const container = document.getElementById('bg-item-list');
    container.replaceChildren();

    if (items.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'bg-empty';
        empty.textContent = 'No items found.';
        container.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    items.forEach(item => {
        const card = document.createElement('div');
        card.className = 'bg-card';
        if (selection.is(item)) card.classList.add('bg-card--active');
        card.dataset.itemId = item.id;
        const topRow = document.createElement('div');
        topRow.className = 'bg-card__top-row';
        const nameSpan = document.createElement('span');
        nameSpan.className = 'bg-card__name';
        nameSpan.textContent = item.itemName ?? '-';
        const skuSpan = document.createElement('span');
        skuSpan.className = 'bg-card__sku';
        skuSpan.textContent = `#${item.sku ?? '-'}`;
        topRow.append(nameSpan, skuSpan);

        const secondRow = document.createElement('div');
        secondRow.className = 'bg-card__second-row';
        const priceSpan = document.createElement('span');
        priceSpan.className = 'bg-card__price';
        priceSpan.textContent = `${getCurrencySymbol(currentCurrency())} ${formatCurrency(item.sellPrice, currentCurrency())}`;
        const stockSpan = document.createElement('span');
        stockSpan.className = 'bg-card__stock';
        stockSpan.textContent = `${item.stockLevel ?? 0} `;
        const unitSpan = document.createElement('span');
        unitSpan.className = 'bg-card__unit';
        unitSpan.textContent = item.unit ?? '';
        stockSpan.appendChild(unitSpan);
        secondRow.append(priceSpan);
        if (isStockTracked(item)) {secondRow.append(stockSpan);}

        card.append(topRow, secondRow);
        card.addEventListener('click', () => selectItem(item));
        frag.appendChild(card);
    });
    container.appendChild(frag);
}

// selection & preview

function selectItem(item) {
    selection.set(item);

    document.querySelectorAll('.bg-card').forEach(c => {
        c.classList.toggle('bg-card--active', c.dataset.itemId === item.id);
    });

    updatePreview();
    document.getElementById('bg-save-btn').disabled = false;
    showLabelView(true);
}

// Phones show the list or the label, one at a time. On a big screen both are visible and this class does nothing.
function showLabelView(on) {document.getElementById('c-modal-barcode-generator').classList.toggle('is-label-view', on);}

function labelOptions(item) {
    return {
        name:  item.itemName ?? '-',
        price: `${getCurrencySymbol(currentCurrency())} ${formatCurrency(item.sellPrice, currentCurrency())}`,
        sku:   (item.sku ?? '').trim(),
        size:  activeSize,
        background: backgroundColor,
        photo: uploadedPhoto,
    };
}

async function updatePreview() {
    const item = selection.get();
    if (!item) return;

    const id = ++previewId;
    const options = labelOptions(item);
    const canvas = await renderLabel(options);
    if (id !== previewId) return; // a newer preview started, or the preview was cleared

    canvas.className = 'bg-preview';
    canvas.style.width = `${LABEL_SIZES[options.size].width}px`;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Barcode label: ${options.name}, ${options.price}, ${options.sku || 'no SKU'}`);
    document.getElementById('bg-barcode-design').replaceChildren(canvas);
}

// save

async function saveDesign() {
    const item = selection.get();
    if (!item) return;

    const btn = document.getElementById('bg-save-btn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
        // Build filename: e.g. "barcode-SKU123-sticker-s.png"
        const options = labelOptions(item);
        const canvas = await renderLabel(options);
        const link = document.createElement('a');
        link.download = `barcode-${item.sku ?? item.itemName ?? 'barcode'}-${options.size}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        showToast('design successfully downloaded');
    } catch (err) {
        console.error('Failed to save design:', err);
        showToast('Failed to save design', 'error');
    } finally {
        btn.disabled = !selection.get();
        btn.textContent = 'Save Design';
    }
}

// open / reset

function openBarcodeGenerator(user) {
    if (!user) return;

    selection.clear();
    cleanupObjectUrl();
    uploadedPhoto = null;

    document.getElementById('bg-search').value        = '';
    document.getElementById('bg-img-upload').value    = '';
    backgroundColor = DEFAULT_BACKGROUND;
    document.getElementById('bg-color-picker').value = DEFAULT_BACKGROUND;
    document.getElementById('bg-img-filename').textContent = '';
    clearPreview();
    refreshItemList();
    loadJsBarcode().catch(() => {});
}

function clearPreview() {
    previewId++;
    showLabelView(false);
    document.getElementById('bg-save-btn').disabled = true;
    const selectMsg = document.createElement('p');
    selectMsg.className = 'bg-empty';
    selectMsg.textContent = 'Select an item from the list.';
    document.getElementById('bg-barcode-design').replaceChildren(selectMsg);
}

// Rebuilds the list from allItems, which the listener keeps current, so this never
// touches the network. The skeleton only shows before the very first result.
function refreshItemList() {
    const list = document.getElementById('bg-item-list');
    const status = getItemsStatus();
    if (status === 'loading') {list.replaceChildren(buildItemSkeleton_Barcode()); return;}
    if (status === 'error' && allItems.length === 0) {
        const errMsg = document.createElement('p');
        errMsg.className = 'bg-empty bg-empty--error';
        errMsg.textContent = 'Failed to load inventory.';
        list.replaceChildren(errMsg);
        return;
    }
    filteredItems = filterItems(document.getElementById('bg-search').value);
    rerenderKeepingPlace(list, () => renderItemList_Barcode(filteredItems));
}

function handleItemsChanged() {
    if (document.getElementById('barcode-generator-modal').classList.contains('is-hidden')) return;
    const item = selection.get();
    if (item && !allItems.includes(item)) {selection.clear(); clearPreview();}
    else {updatePreview();}
    refreshItemList();
}

// init

export async function initBarcodeGenerator(user) {
    const openBtn = document.getElementById('barcode-generator-open');
    if (!openBtn) return;
    openBtn.addEventListener('click', () => {
        toggleModal('features-modal');
        toggleModal('barcode-generator-modal');
        if (!user) return;
        openBarcodeGenerator(user);
    });

    attachListKeyNav({
        scope:       document.getElementById('barcode-generator-modal'),
        container:   document.getElementById('bg-item-list'),
        cardSelector: '.bg-card',
        searchInput: document.getElementById('bg-search'),
        getItems:    () => filteredItems,
        onOpen:      (item) => selectItem(item),
    });

    document.getElementById('bg-search').addEventListener('input', refreshItemList);
    onItemsChanged(handleItemsChanged);

    document.getElementById('bg-img-upload').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        cleanupObjectUrl();
        uploadedPhoto = null;
        document.getElementById('bg-img-filename').textContent = file?.name ?? '';
        if (file) {
            const url = currentObjectUrl = URL.createObjectURL(file);
            const img = new Image();
            img.src = url;
            try {await img.decode();}
            catch {if (url === currentObjectUrl) {showToast('Could not read this photo', 'error');}}
            if (url !== currentObjectUrl) return; // another photo was picked, or the window was opened again
            if (img.naturalWidth) {uploadedPhoto = img;}
        }
        updatePreview();
    });

    document.getElementById('bg-color-picker').addEventListener('input', (e) => {
        backgroundColor = e.target.value;
        updatePreview();
    });

    document.getElementById('bg-size-options').addEventListener('click', (e) => {
        const btn = e.target.closest('.bg-size-btn');
        if (!btn) return;
        activeSize = btn.dataset.size;
        document.querySelectorAll('.bg-size-btn').forEach(b =>
            b.classList.toggle('bg-size-btn--active', b === btn)
        );
        updatePreview();
    });

    document.getElementById('bg-back-btn').addEventListener('click', () => showLabelView(false));
    document.getElementById('bg-save-btn').addEventListener('click', saveDesign);
}
