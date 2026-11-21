import { updateItemData, deleteInventoryItem, getCachedUserProfile, addMetaUpdateHistory, fetchMetaHistory, getCurrentCurrency as currentCurrency, uploadItemImage, deleteItemImage } from './firebase';
import { attachImagePicker, prepareItemImage, normalizeCrop, isDefaultCrop } from './item_image';
import { getCurrencySymbol, formatCurrency } from './formatCurrency';
import { attachMoneyInput, attachPriceWarning, parseMoneyInput, formatMoneyInput } from './moneyInput';
import { toggleModal } from './modal-handler';
import { allItems, getItemsStatus, onItemsChanged, filterItems } from './search_item';
import { createSelection } from './selection';
import { showConfirm } from './confirm_modal';
import { requireAdminPin } from './admin_pin';
import { showToast } from "./toast";
import { skeletonBar } from './skeleton';
import { attachListKeyNav, rerenderKeepingPlace } from './listKeyNav';
import { getCategories } from './categories';
import { getItemCategories } from './item_categories';
import { endOfDayMs, toDateInputValue, promoRemaining } from './promo';
import { swatchFor, themeName, buildThemeSwatches, setActiveTheme, getActiveTheme } from './themes';
import { isStockTracked, hasVolatilePrice, UNTRACKED_STOCK_FIELDS, quantityRules, parseQuantityRules, quantityRulesHint } from './item_type';
import { unitGroups } from './unit_suggestions';
import { attachCombobox } from './combobox';
let filteredItems  = [];
const selection    = createSelection();
let selectedCategories = new Set();

// Change-history paging state (mirrors the stock-update history in the
// inventory-update modal).
const HISTORY_PAGE = 5;
let historyLastDoc = null;
let historyItemId  = null;
// Set by initManageItem, run again whenever code fills the price boxes.
let checkPriceWarning;
let imagePicker;

function buildCategoryChips() {
    const container = document.getElementById('mi-edit-categories');
    const library = getCategories();
    const names = [...new Set([...library, ...selectedCategories])];

    const frag = document.createDocumentFragment();
    names.forEach(name => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mi-chip';
        btn.dataset.category = name;
        btn.textContent = name;
        btn.classList.toggle('mi-chip--active', selectedCategories.has(name));
        if (!library.includes(name)) btn.classList.add('mi-chip--orphan');
        btn.addEventListener('click', () => toggleCategory(name));
        frag.appendChild(btn);
    });
    container.replaceChildren(frag);

    if (names.length === 0) {
        const hint = document.createElement('span');
        hint.className = 'mi-chip-empty';
        hint.textContent = 'No categories yet — add some in Manage Categories.';
        container.appendChild(hint);
    }
}

function toggleCategory(name) {
    if (selectedCategories.has(name)) selectedCategories.delete(name);
    else selectedCategories.add(name);
    document.querySelector(`#mi-edit-categories .mi-chip[data-category="${name}"]`)?.classList.toggle('mi-chip--active');
}

function formatTimestamp(ts) {
    if (!ts) return '—';
    // Firestore Timestamp has toDate(); fall back to raw Date/string.
    const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric', }).format(date);
}


function buildItemSkeleton(count = 6) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
        const card = document.createElement('div');
        card.className = 'mi-card is-skeleton';

        const top = document.createElement('div');
        top.className = 'mi-card__top';
        const dot = skeletonBar('9px', '9px');
        dot.classList.add('skeleton-bar--dot');
        top.append(dot, skeletonBar('60%', '1rem'));

        card.append(top, skeletonBar('40%', '1rem'));
        frag.appendChild(card);
    }
    return frag;
}

function renderItemList_Manage(items) {
    const container = document.getElementById('mi-item-list');
    container.replaceChildren();

    if (items.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'mi-empty';
        empty.textContent = 'No items found.';
        container.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    items.forEach(item => {
        const card = document.createElement('div');
        card.className = 'mi-card';
        if (selection.is(item)) card.classList.add('mi-card--active');
        card.dataset.itemId = item.id;

        const topRow = document.createElement('div');
        topRow.className = 'mi-card__top';

        const dot = document.createElement('span');
        dot.className = 'mi-card__dot';
        dot.style.backgroundColor = swatchFor(item.tagColor);

        const nameSpan = document.createElement('span');
        nameSpan.className = 'mi-card__name';
        nameSpan.textContent = item.itemName ?? '—';

        topRow.append(dot, nameSpan);

        const skuSpan = document.createElement('span');
        skuSpan.className = 'mi-card__sku';
        skuSpan.textContent = item.sku ?? '—';

        card.append(topRow, skuSpan);
        card.addEventListener('click', () => selectItem(item, card));
        frag.appendChild(card);
    });
    container.appendChild(frag);
}

//  Select + populate 

function selectItem(item, cardEl) {
    document.querySelectorAll('.mi-card').forEach(c => c.classList.remove('mi-card--active'));
    cardEl.classList.add('mi-card--active');
    selection.set(item);
    populateDetail(item);
}

function populateDetail(item) {
    document.getElementById('mi-placeholder').classList.add('is-hidden');
    document.getElementById('mi-detail-view').classList.remove('is-hidden');
    document.getElementById('mi-save-btn').disabled = false;
    document.getElementById('mi-delete-btn').disabled = false;

    document.getElementById('mi-detail-dot').style.backgroundColor = swatchFor(item.tagColor);
    document.getElementById('mi-detail-name').textContent = item.itemName ?? '—';
    document.getElementById('mi-detail-sku').textContent  = `SKU: ${item.sku ?? '—'}`;

    // Read-only overview
    renderStockOverview(item);
    document.getElementById('mi-ro-created').textContent = formatTimestamp(item.createdAt);
    document.getElementById('mi-ro-updated').textContent = formatTimestamp(item.lastUpdated);
    document.getElementById('mi-ro-desc').textContent    = item.description || '—';

    // Editable fields. The money inputs are masked, so load them grouped (1.500.000)
    // to match what typing into them produces.
    document.getElementById('mi-edit-cost').value     = item.costPrice == null ? '' : formatMoneyInput(String(item.costPrice), currentCurrency());
    document.getElementById('mi-edit-sell').value     = item.sellPrice == null ? '' : formatMoneyInput(String(item.sellPrice), currentCurrency());
    checkPriceWarning();
    document.getElementById('mi-edit-min').value      = item.minStockLevel ?? '';
    document.getElementById('mi-edit-supplier').value = item.supplier ?? '';
    document.getElementById('mi-edit-track-stock').checked = isStockTracked(item);
    document.getElementById('mi-edit-volatile-price').checked = hasVolatilePrice(item);
    document.getElementById('mi-edit-unit').value = item.unit || 'piece';
    const {minQty, qtyStep} = quantityRules(item);
    document.getElementById('mi-edit-min-qty').value = minQty;
    document.getElementById('mi-edit-qty-step').value = qtyStep;
    updateQtyRulesHint();
    applyTrackStockSwitch();
    fillPromoFields(item.promo);
    selectedCategories = new Set(getItemCategories(item));
    buildCategoryChips();
    setActiveTheme(document.getElementById('mi-edit-theme'), item.tagColor || 'primary');
    imagePicker.load(item.imageUrl, item.imageCrop);

    clearFeedback();

    historyLastDoc = null;
    historyItemId  = item.id;
    loadMetaHistory(item.id, false);
}

//  Stock tracking

// The overview shows what is saved, so it follows the item and not the switch.
function renderStockOverview(item) {
    const tracked = isStockTracked(item);
    document.querySelectorAll('.mi-overview-grid [data-tracked-only]').forEach(el => {el.hidden = !tracked;});
    document.getElementById('mi-ro-stock').textContent = `${item.stockLevel ?? 0} ${item.unit ?? ''}`.trim();
    document.getElementById('mi-ro-unit').textContent  = item.unit || '—';
}

// The edit fields follow the switch. Turning tracking on for an untracked item also
// explains where its stock starts.
function applyTrackStockSwitch() {
    const on = document.getElementById('mi-edit-track-stock').checked;
    document.querySelectorAll('.mi-edit [data-tracked-only]').forEach(el => {el.hidden = !on;});
    const item = selection.get();
    document.getElementById('mi-track-start-hint').hidden = !(on && item && !isStockTracked(item));
}

function updateQtyRulesHint() {document.getElementById('mi-qty-rules-hint').textContent = quantityRulesHint(document.getElementById('mi-edit-min-qty').value, document.getElementById('mi-edit-qty-step').value, document.getElementById('mi-edit-unit').value);}

// Unit, Minimum Order and Step, which every item has. Returns { fields } or { error }.
function readQuantityFields() {
    const unit = document.getElementById('mi-edit-unit').value.trim();
    if (!unit) {return { error: 'Unit is required.' };}
    const rules = parseQuantityRules(document.getElementById('mi-edit-min-qty').value, document.getElementById('mi-edit-qty-step').value);
    if (rules.error) {return { error: rules.error };}
    return { fields: { unit, minQty: rules.minQty, qtyStep: rules.qtyStep } };
}

// The stock fields to save, or { error }.
function readStockFields() {
    if (!document.getElementById('mi-edit-track-stock').checked) {return { fields: { trackStock: false, ...UNTRACKED_STOCK_FIELDS } };}
    const minStockLevel = parseFloat(document.getElementById('mi-edit-min').value);
    if (!Number.isFinite(minStockLevel) || minStockLevel < 0) {return { error: 'Minimum Stock must be a number of 0 or more.' };}
    return { fields: { trackStock: true, minStockLevel, supplier: document.getElementById('mi-edit-supplier').value.trim() } };
}

//  Promotion fields

function promoInputs() {
    return {
        pct:   document.getElementById('mi-edit-promo-pct'),
        ends:  document.getElementById('mi-edit-promo-ends'),
        total: document.getElementById('mi-edit-promo-total'),
        max:   document.getElementById('mi-edit-promo-max'),
    };
}

function fillPromoFields(promo) {
    const { pct, ends, total, max } = promoInputs();
    pct.value   = promo?.discountPct ?? '';
    ends.value  = toDateInputValue(promo?.endsAt);
    total.value = promo?.totalLimit ?? '';
    max.value   = promo?.maxDiscountedQty ?? '';

    renderPromoUsage(promo);
    document.getElementById('mi-promo-remove').disabled = !promo;
    setPctLocked(Boolean(promo));
}

// The discount rate is what usedQty counts against, so it is fixed for the life of
// a promotion. The other three rules stay editable: changing the cap, the per-order
// limit or the date never makes the existing count mean something different.
// Removing the promotion writes `promo: null`, which drops usedQty too, so the next
// promotion starts from a clean counter with the rate editable again.
function setPctLocked(locked) {
    promoInputs().pct.disabled = locked;
    document.getElementById('mi-promo-pct-lock').classList.toggle('is-hidden', !locked);
}

function clearPromoFields() {
    const { pct, ends, total, max } = promoInputs();
    pct.value = '';
    ends.value = '';
    total.value = '';
    max.value = '';
    renderPromoUsage(null);
    setPctLocked(false);
}

// The order transaction is always exact. This readout only updates when the item
// is reselected, so it can trail behind sales made while the panel is open.
function renderPromoUsage(promo) {
    const el = document.getElementById('mi-promo-usage');
    if (!promo) { el.textContent = '—'; return; }

    const used  = Number(promo.usedQty) || 0;
    const limit = promo.totalLimit == null ? '∞' : promo.totalLimit;

    let state = '';
    if (promo.endsAt != null && Date.now() > Number(promo.endsAt)) state = ' (expired)';
    else if (promoRemaining(promo) === 0) state = ' (sold out)';

    el.textContent = `${used} / ${limit}${state}`;
}

// Read the four inputs back into a promo object.
//
// Returns { promo } on success or { error } with a message to show. A promo of
// null means "this item has no promotion", which is also how one gets removed:
// clear every field and save.
function readPromoFromForm() {
    const { pct, ends, total, max } = promoInputs();
    const rawPct   = pct.value.trim();
    const rawEnds  = ends.value.trim();
    const rawTotal = total.value.trim();
    const rawMax   = max.value.trim();

    if (!rawPct && !rawEnds && !rawTotal && !rawMax) return { promo: null };

    const discountPct = Number(rawPct);
    if (!Number.isInteger(discountPct) || discountPct < 1 || discountPct > 100) {
        return { error: 'Promotion discount must be a whole number between 1 and 100.' };
    }

    const maxDiscountedQty = Number(rawMax);
    if (!Number.isInteger(maxDiscountedQty) || maxDiscountedQty < 1) {
        return { error: 'Promotion "Max Per Order" must be a whole number of 1 or more.' };
    }

    const endsAt = endOfDayMs(rawEnds);
    if (endsAt == null)     return { error: 'Promotion needs a "Valid Until" date.' };
    if (endsAt < Date.now()) return { error: 'Promotion "Valid Until" date has already passed.' };

    // Blank means unlimited, so only validate the total when one was typed.
    let totalLimit = null;
    if (rawTotal) {
        totalLimit = Number(rawTotal);
        if (!Number.isInteger(totalLimit) || totalLimit < 1) {
            return { error: 'Promotion "Max Discounted Units" must be a whole number of 1 or more.' };
        }
    }

    return {
        promo: {
            discountPct,
            maxDiscountedQty,
            totalLimit,
            endsAt,
        },
    };
}

function promoWriteFields(promo) {
    if (promo == null) return { promo: null };
    return {
        'promo.discountPct':      promo.discountPct,
        'promo.maxDiscountedQty': promo.maxDiscountedQty,
        'promo.totalLimit':       promo.totalLimit,
        'promo.endsAt':           promo.endsAt,
    };
}

//  Change diffing

// usedQty is deliberately left out: it moves on every sale, and the history is for changes the owner made, not for a running sales log.
function fmtPromo(promo) {
    if (!promo) return '(none)';
    const total = promo.totalLimit == null ? 'unlimited' : `${promo.totalLimit} total`;
    return `${promo.discountPct}% off, max ${promo.maxDiscountedQty}/order, ${total}, until ${formatTimestamp(promo.endsAt)}`;
}

function fmtCrop(crop) {
    if (isDefaultCrop(crop)) {return 'Default';}
    const { zoom, x, y } = normalizeCrop(crop);
    return `${zoom.toFixed(2)}x, ${x}% / ${y}%`;
}

function fmtCategories(list) {
    const arr = Array.isArray(list) ? [...list] : [];
    return arr.length ? arr.sort().join(', ') : '(none)';
}

// Each field knows its human label and how to render a value as display text.
// Equality is decided by comparing the two display strings, so cosmetic
// differences (category order, missing value) never log a spurious change.
function historyFieldSpecs(currencyCode) {
    const symbol = getCurrencySymbol(currencyCode);
    const money  = v => `${symbol}${formatCurrency(Number(v ?? 0), currencyCode)}`;
    return [
        { key: 'costPrice',     label: 'Cost price',    format: money },
        { key: 'sellPrice',     label: 'Sell price',    format: money },
        { key: 'trackStock',    label: 'Track stock',   format: v => (v !== false ? 'On' : 'Off') },
        { key: 'volatilePrice', label: 'Enter price & cost at sale', format: v => (v === true ? 'On' : 'Off') },
        { key: 'stockLevel',    label: 'Stock',         format: v => `${v ?? 0}` },
        { key: 'unit',          label: 'Unit',          format: v => v || '(none)' },
        { key: 'minQty',        label: 'Minimum order', format: v => `${v ?? 1}` },
        { key: 'qtyStep',       label: 'Step',          format: v => `${v ?? 1}` },
        { key: 'minStockLevel', label: 'Minimum stock', format: v => `${v ?? 0}` },
        { key: 'supplier',      label: 'Supplier',      format: v => (v && String(v).trim()) ? String(v).trim() : '(none)' },
        { key: 'categories',    label: 'Categories',    format: fmtCategories },
        { key: 'tagColor',      label: 'Theme',         format: v => themeName(v) },
        { key: 'imagePath',     label: 'Image',         format: v => (v ? 'Photo' : '(none)') },
        { key: 'imageCrop',     label: 'Photo crop',    format: fmtCrop },
        { key: 'promo',         label: 'Promotion',     format: fmtPromo },
    ];
}

// Compare the item's previous values against the newly-saved fields and return
// an array of { field, label, from, to } for only the fields that changed.
// A field this save does not write is skipped, since it cannot have changed.
function computeChanges(oldItem, newFields, currencyCode) {
    return historyFieldSpecs(currencyCode).reduce((changes, spec) => {
        if (!(spec.key in newFields)) {return changes;}
        const from = spec.format(oldItem[spec.key]);
        const to   = spec.format(newFields[spec.key]);
        if (from !== to) changes.push({ field: spec.key, label: spec.label, from, to });
        return changes;
    }, []);
}

//  Save edits

async function handleSave(event) {
    event.preventDefault();
    const item = selection.get();
    if (!item) return;

    // parseMoneyInput reports a blank or unreadable field as invalid instead of 0.

    // used to save a silent 0 and report the whole sale as profit in the export.
    const cost          = parseMoneyInput(document.getElementById('mi-edit-cost').value, currentCurrency());
    const sell          = parseMoneyInput(document.getElementById('mi-edit-sell').value, currentCurrency());
    const costPrice     = cost.value;
    const sellPrice     = sell.value;
    const categories    = [...selectedCategories];
    const tagColor      = getActiveTheme(document.getElementById('mi-edit-theme'));

    if (!cost.valid || costPrice < 0) {
        showFeedback('Cost Price must be a number of 0 or more.', 'error');
        return;
    }
    if (!sell.valid || sellPrice < 0) {
        showFeedback('Sell Price must be a number of 0 or more.', 'error');
        return;
    }
    const { fields: stockFields, error: stockError } = readStockFields();
    if (stockError) {showFeedback(stockError, 'error'); return;}
    const { fields: quantityFields, error: quantityError } = readQuantityFields();
    if (quantityError) {showFeedback(quantityError, 'error'); return;}

    const { promo, error: promoError } = readPromoFromForm();
    if (promoError) {
        showFeedback(promoError, 'error');
        return;
    }

    if (isStockTracked(item) && !stockFields.trackStock && (item.stockLevel ?? 0) > 0) {
        const ok = await showConfirm({
            title: 'Stop tracking stock?',
            message: `${item.itemName ?? 'This item'} has ${item.stockLevel} ${item.unit || 'units'} in stock. Turning tracking off clears that count, its minimum stock and supplier.`,
            confirmText: 'Stop Tracking',
            danger: true,
        });
        if (!ok) {return;}
    }

    const volatilePrice = document.getElementById('mi-edit-volatile-price').checked;
    const fields = { costPrice, sellPrice, volatilePrice, ...stockFields, ...quantityFields, categories, tagColor, promo };

    const btn = document.getElementById('mi-save-btn');
    btn.disabled    = true;
    btn.textContent = 'Saving...';

    // Read before the write: the items listener updates `item` in place as soon as the write lands.
    const oldImagePath = item.imagePath ?? null;
    const oldImageUrl = item.imageUrl ?? null;
    const imageChange = imagePicker.change;
    let uploaded = null;
    let saved = false;

    try {
        if (imageChange.kind === 'replace') {uploaded = await uploadItemImage(await prepareItemImage(imageChange.file));}
        if (imageChange.kind === 'remove') {Object.assign(fields, { imageUrl: null, imagePath: null, imageCrop: null });}
        if (uploaded) {Object.assign(fields, uploaded, { imageCrop: imagePicker.crop });}
        // Same photo, new crop: only the crop is written.
        if (imageChange.kind === 'keep' && oldImageUrl && imagePicker.cropChanged) {fields.imageCrop = imagePicker.crop;}

        // Diff against the item's current (pre-save) values before the write, so the history captures exactly what this save changed.
        const currencyCode = getCachedUserProfile()?.currency || 'IDR';
        const changes = computeChanges(item, fields, currencyCode);
        // Photo → Photo looks unchanged to computeChanges, so a replaced photo is logged here.
        if (uploaded && oldImagePath) {changes.push({ field: 'imagePath', label: 'Image', from: 'Photo', to: 'New photo' });}

        const { promo: promoRules, ...rest } = fields;
        await updateItemData(item.id, { ...rest, ...promoWriteFields(promoRules) });
        saved = true;

        // The old file is removed only once the item no longer points at it.
        if (imageChange.kind !== 'keep') {deleteItemImage(oldImagePath);}
        // Reload the picker with what was saved, so the next save starts from "nothing changed".
        if ('imageCrop' in fields) {imagePicker.load('imageUrl' in fields ? fields.imageUrl : oldImageUrl, fields.imageCrop);}

        // Re-sync the promo block so the usage readout and the Remove button
        // reflect what was just saved (a removal disables the button).
        fillPromoFields(item.promo);
        renderStockOverview(item);
        applyTrackStockSwitch();

        // Log a history entry only when something actually changed.
        if (changes.length > 0) {
            try {
                await addMetaUpdateHistory(item.id, changes);
                loadMetaHistory(item.id, false);
            } catch (e) {
                console.error('History write failed:', e);
            }
        }

        document.getElementById('mi-detail-dot').style.backgroundColor = swatchFor(tagColor);
        showFeedback('Item updated successfully.', 'success');
    } catch (err) {
        console.error('Item update failed:', err);
        // Only an upload the item never got to point at is thrown away.
        if (uploaded && !saved) {deleteItemImage(uploaded.imagePath);}
        showFeedback('Failed to update item. Please try again.', 'error');
    } finally {
        btn.disabled    = false;
        btn.textContent = 'Save Changes';
    }
}

//  Remove promotion

// Only empties the fields. Nothing is written until Save Changes, which is how
// every other edit in this panel behaves, so there is nothing to confirm here
// and nothing to undo beyond re-selecting the item.
function handlePromoRemove() {
    if (!selection.get()) return;
    clearPromoFields();
    document.getElementById('mi-promo-remove').disabled = true;
    showFeedback('Promotion cleared. Press Save Changes to confirm.', 'success');
}

//  Delete item

async function handleDelete() {
    const item = selection.get();
    if (!item) return;

    const confirmed = await showConfirm({
        title: 'Delete item?',
        message: `This will permanently delete "${item.itemName ?? 'this item'}". This cannot be undone.`,
        confirmText: 'Delete',
        danger: true,
    });
    if (!confirmed) return;

    const deleted = await requireAdminPin(pin => deleteInventoryItem(item.id, pin));
    if (!deleted) return;

    clearDetail();
    showToast(`Successfully delete item ${item.id}`);
}

//  Feedback helpers

function showFeedback(msg, type) {
    const el = document.getElementById('mi-feedback');
    el.textContent = msg;
    el.className   = `mi-feedback mi-feedback--${type}`;
}

function clearFeedback() {
    const el = document.getElementById('mi-feedback');
    el.textContent = '';
    el.className   = 'mi-feedback';
}

//  Change history

async function loadMetaHistory(itemId, append) {
    const { docs, records } = await fetchMetaHistory(itemId, HISTORY_PAGE, append ? historyLastDoc : null);
    if (!append) historyLastDoc = null;
    if (docs.length > 0) historyLastDoc = docs[docs.length - 1];

    const moreBtn = document.getElementById('mi-history-more');
    moreBtn.classList.toggle('is-hidden', docs.length < HISTORY_PAGE);

    renderMetaHistory(records, append);
}

function renderMetaHistory(records, append) {
    const list = document.getElementById('mi-history-list');
    if (!append) list.replaceChildren();

    if (records.length === 0 && !append) {
        const empty = document.createElement('p');
        empty.className = 'mi-history__empty';
        empty.textContent = 'No changes yet.';
        list.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    records.forEach(r => {
        const row = document.createElement('div');
        row.className = 'mi-history__row';

        const ts = document.createElement('span');
        ts.className = 'mi-history__ts';
        ts.textContent = r.timestamp
            ? r.timestamp.toDate().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
            : '—';
        row.appendChild(ts);

        const changes = document.createElement('div');
        changes.className = 'mi-history__changes';
        (r.changes ?? []).forEach(c => {
            const line = document.createElement('div');
            line.className = 'mi-history__change';

            const label = document.createElement('span');
            label.className = 'mi-history__field';
            label.textContent = c.label;

            const delta = document.createElement('span');
            delta.className = 'mi-history__delta';
            delta.textContent = `${c.from} → ${c.to}`;

            line.append(label, delta);
            changes.appendChild(line);
        });
        row.appendChild(changes);

        frag.appendChild(row);
    });
    list.appendChild(frag);
}

//  Open / load

function openManageItem(user) {
    if (!user) return;

    clearDetail();
    document.getElementById('mi-delete-btn').disabled = true;
    document.getElementById('mi-search').value = '';

    // Set currency symbol from user profile
    const currency = getCachedUserProfile()?.currency || 'IDR';
    const symbol = getCurrencySymbol(currency);
    document.getElementById('mi-cost-currency').textContent = symbol;
    document.getElementById('mi-sell-currency').textContent = symbol;

    refreshItemList();
}

function clearDetail() {
    selection.clear();
    document.getElementById('mi-detail-view').classList.add('is-hidden');
    document.getElementById('mi-placeholder').classList.remove('is-hidden');
    document.getElementById('mi-save-btn').disabled = true;
}

// Rebuilds the list from allItems, which the listener keeps current, so this never
// touches the network. The skeleton only shows before the very first result.
function refreshItemList() {
    const list = document.getElementById('mi-item-list');
    const status = getItemsStatus();
    if (status === 'loading') {list.replaceChildren(buildItemSkeleton()); return;}
    if (status === 'error' && allItems.length === 0) {
        const errMsg = document.createElement('p');
        errMsg.className = 'mi-empty mi-empty--error';
        errMsg.textContent = 'Failed to load inventory.';
        list.replaceChildren(errMsg);
        return;
    }
    filteredItems = filterItems(document.getElementById('mi-search').value);
    rerenderKeepingPlace(list, () => renderItemList_Manage(filteredItems));
}

// The form is left alone so a change from elsewhere cannot wipe what is being typed.
function handleItemsChanged() {
    if (document.getElementById('manage-item-modal').classList.contains('is-hidden')) return;
    const item = selection.get();
    if (item && !allItems.includes(item)) {clearDetail();}
    else if (item) {renderStockOverview(item);}
    refreshItemList();
}

export function initManageItem(user) {
    const openBtn = document.getElementById('manage-item-open');
    if (!openBtn) return;

    buildThemeSwatches(document.getElementById('mi-edit-theme'));
    imagePicker = attachImagePicker(document.getElementById('mi-edit-image'), { onError: msg => showFeedback(msg, 'error') });

    attachCombobox(document.getElementById('mi-edit-unit'), () => unitGroups(allItems), {toggleLabel: 'Show units'});
    ['mi-edit-unit', 'mi-edit-min-qty', 'mi-edit-qty-step'].forEach(id => document.getElementById(id).addEventListener('input', updateQtyRulesHint));
    document.getElementById('mi-edit-track-stock').addEventListener('change', applyTrackStockSwitch);

    // Attached once at boot, not on each open, so the listener does not stack.
    attachMoneyInput(document.getElementById('mi-edit-cost'), currentCurrency);
    attachMoneyInput(document.getElementById('mi-edit-sell'), currentCurrency);
    checkPriceWarning = attachPriceWarning(document.getElementById('mi-edit-sell'), document.getElementById('mi-edit-cost'), document.getElementById('mi-price-warning'), currentCurrency);

    openBtn.addEventListener('click', () => {
        toggleModal('features-modal');
        toggleModal('manage-item-modal');
        if (!user) return;
        openManageItem(user);
    });

    document.getElementById('mi-detail-view').addEventListener('submit', handleSave);
    document.getElementById('mi-delete-btn').addEventListener('click', handleDelete);
    document.getElementById('mi-promo-remove').addEventListener('click', handlePromoRemove);

    document.getElementById('mi-history-more').addEventListener('click', () => {
        if (historyItemId) loadMetaHistory(historyItemId, true);
    });

    attachListKeyNav({
        scope:       document.getElementById('manage-item-modal'),
        container:   document.getElementById('mi-item-list'),
        cardSelector: '.mi-card',
        searchInput: document.getElementById('mi-search'),
        getItems:    () => filteredItems,
        onOpen:      (item, card) => selectItem(item, card),
    });

    document.getElementById('mi-search').addEventListener('input', refreshItemList);
    onItemsChanged(handleItemsChanged);
}
