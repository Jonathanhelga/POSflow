import { loadJsBarcode, loadHtml2canvas } from './lazy_lib';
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
let uploadedImageUrl = null;
let activeSize = 'large';
let backgroundColor = null;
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
}

async function updatePreview() {
    const item = selection.get();
    if (!item) return;

    const design = document.getElementById('bg-barcode-design');

    const preview = document.createElement('div');
    preview.className = `bg-preview bg-preview--${activeSize}`;
    if (backgroundColor) preview.style.backgroundColor = backgroundColor;

    const nameDiv = document.createElement('div');
    nameDiv.className = 'bg-preview__name';
    nameDiv.textContent = item.itemName ?? '-';

    const imgWrap = document.createElement('div');
    imgWrap.className = 'bg-preview__img-wrap';
    imgWrap.id = 'bg-preview-img-wrap';
    const img = document.createElement('img');
    img.id = 'bg-preview-img';
    img.src = uploadedImageUrl ?? '';
    img.alt = 'Product photo';
    imgWrap.appendChild(img);

    const priceDiv = document.createElement('div');
    priceDiv.className = 'bg-preview__price';
    priceDiv.textContent = `${getCurrencySymbol(currentCurrency())} ${formatCurrency(item.sellPrice, currentCurrency())}`;

    const barcodeCanvas = document.createElement('canvas');
    barcodeCanvas.id = 'bg-barcode-canvas';
    preview.append(nameDiv, imgWrap, priceDiv, barcodeCanvas);
    design.replaceChildren(preview);

    // show/hide image block
    document.getElementById('bg-preview-img-wrap').style.display = uploadedImageUrl ? 'block' : 'none';

    // generate barcode
    const canvasEl = document.getElementById('bg-barcode-canvas');
    const sku   = (item.sku ?? '').trim();
    if (sku) {
        // The canvas may be replaced by a newer preview while the library loads. Drawing on a detached canvas is harmless.
        const showError = (text, extraClass) => {
            const errMsg = document.createElement('p');
            errMsg.className = `bg-empty ${extraClass}`;
            errMsg.textContent = text;
            canvasEl.replaceWith(errMsg);
        };
        let JsBarcode;
        try {JsBarcode = await loadJsBarcode();}
        catch {showError('Could not load the barcode library. Check your connection.', 'bg-empty--error'); return;}
        try {
            JsBarcode(canvasEl, sku, {
                height: 110,
                fontSize: 14,
                displayValue: true,
                margin: 5,
                background: 'transparent',
            });
        } catch {
            showError('Invalid SKU for barcode', 'bg-empty--error');
        }
    } else {
        const noSkuMsg = document.createElement('p');
        noSkuMsg.className = 'bg-empty';
        noSkuMsg.textContent = 'No SKU — barcode unavailable';
        canvasEl.replaceWith(noSkuMsg);
    }
}

// save

async function saveDesign() {
    const item = selection.get();
    if (!item) return;

    const previewEl = document.querySelector('.bg-preview');
    if (!previewEl) return;

    const btn = document.getElementById('bg-save-btn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
        // Capture the preview card as a high-res PNG (scale 3 = 3× pixel density)
        const html2canvas = await loadHtml2canvas();
        const canvas = await html2canvas(previewEl, {
            scale: 3,
            useCORS: true,
            backgroundColor: null,
        });

        // Build filename: e.g. "barcode-SKU123-sticker-s.png"
        const name = item.sku ?? item.itemName ?? 'barcode';
        const link = document.createElement('a');
        link.download = `barcode-${name}-${activeSize}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        showToast('design successfully downloaded');
    } catch (err) {
        console.error('Failed to save design:', err);
        showToast('Failed to save design', 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Save Design';
    }
}

// open / reset

function openBarcodeGenerator(user) {
    if (!user) return;

    selection.clear();
    cleanupObjectUrl();
    uploadedImageUrl = null;

    document.getElementById('bg-search').value        = '';
    document.getElementById('bg-img-upload').value    = '';
    document.getElementById('bg-color-picker').value = "#ffffff";
    document.getElementById('bg-img-filename').textContent = '';
    clearPreview();
    refreshItemList();
    loadJsBarcode().catch(() => {});
}

function clearPreview() {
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
    refreshItemList();
}

// init

export async function initBarcodeGenerator(user) {
    const openBtn = document.getElementById('barcode-generator-open');
    if (!openBtn) return;
    backgroundColor = document.getElementById('bg-color-picker').value;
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

    document.getElementById('bg-img-upload').addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        cleanupObjectUrl();
        if (file) {
            currentObjectUrl = URL.createObjectURL(file);
            uploadedImageUrl = currentObjectUrl;
            document.getElementById('bg-img-filename').textContent = file.name;
        } else {
            uploadedImageUrl = null;
            document.getElementById('bg-img-filename').textContent = '';
        }
        if (selection.get()) updatePreview();
    });

    document.getElementById('bg-color-picker').addEventListener('input', (e) => {
        const background_preview = document.querySelector('.bg-preview');
        backgroundColor = e.target.value;  
        if(!background_preview) { return; }
        background_preview.style.backgroundColor = e.target.value;
        background_preview.style.borderColor = e.target.value;
    }); 

    document.getElementById('bg-size-options').addEventListener('click', (e) => {
        const btn = e.target.closest('.bg-size-btn');
        if (!btn) return;
        activeSize = btn.dataset.size;
        document.querySelectorAll('.bg-size-btn').forEach(b =>
            b.classList.toggle('bg-size-btn--active', b === btn)
        );
        if (selection.get()) updatePreview();
    });

    document.getElementById('bg-save-btn').addEventListener('click', saveDesign);
}
