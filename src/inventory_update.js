import { db, getCurrentCurrency as currentCurrency, addStockUpdateHistory, fetchStockHistory } from './firebase';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { toggleModal } from './modal-handler';
import { allItems, getItemsStatus, onItemsChanged, filterItems } from './search_item';
import { createSelection } from './selection';
import { formatCurrency, getCurrencySymbol } from './formatCurrency';
import { skeletonBar } from './skeleton';
import { attachListKeyNav, rerenderKeepingPlace } from './listKeyNav';
import { isStockTracked, roundQty } from './item_type';

let filteredItems = [];
const selection   = createSelection();

const HISTORY_PAGE = 5;
let historyLastDoc = null;
let historyItemId  = null;

// 'untracked' items have stock 0 and min 0, which would otherwise read as 'good'.
function getStockStatus(item) {
    if (!isStockTracked(item)) {return 'untracked';}
    return Number(item.stockLevel ?? 0) >= Number(item.minStockLevel ?? 0) ? 'good' : 'alert';
}

const STATUS_LABEL = {good: 'GOOD', alert: 'ALERT', untracked: 'NOT TRACKED'};

// ─── Render item list

function renderItemList_Inventory(items) {
    const container = document.getElementById('iu-item-list');
    container.replaceChildren();

    if (items.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'iu-empty';
        empty.textContent = 'No items found.';
        container.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    items.forEach(item => {
        const status = getStockStatus(item);
        const card = document.createElement('div');
        card.className = 'iu-card';
        if (selection.is(item)) card.classList.add('iu-card--active');
        card.dataset.itemId = item.id;

        const topRow = document.createElement('div');
        topRow.className = 'iu-card__top';
        const nameSpan = document.createElement('span');
        nameSpan.className = 'iu-card__name';
        nameSpan.textContent = item.itemName ?? '—';
        const badge = document.createElement('span');
        badge.className = `iu-badge iu-badge--${status}`;
        badge.textContent = STATUS_LABEL[status];
        topRow.append(nameSpan, badge);

        const bottomRow = document.createElement('div');
        bottomRow.className = 'iu-card__bottom';
        const skuSpan = document.createElement('span');
        skuSpan.className = 'iu-card__sku';
        skuSpan.textContent = item.sku ?? '—';
        const stockInfo = document.createElement('span');
        stockInfo.className = 'iu-card__stock-info';
        const unitSpan = document.createElement('span');
        unitSpan.className = 'iu-card__unit';
        unitSpan.textContent = item.unit ?? '';
        if (status === 'untracked') {stockInfo.textContent = 'Not tracked';}
        else {stockInfo.append(document.createTextNode(`${item.stockLevel ?? 0} `), unitSpan, document.createTextNode(` \u00a0/\u00a0 min ${item.minStockLevel ?? 0}`));}
        bottomRow.append(skuSpan, stockInfo);

        card.append(topRow, bottomRow);

        card.addEventListener('click', () => selectItem(item, card));
        frag.appendChild(card);
    });
    container.appendChild(frag);
}

// Placeholder cards mirroring .iu-card, shown while inventory loads.
function buildItemSkeleton_Inventory(count = 5) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
        const card = document.createElement('div');
        card.className = 'iu-card is-skeleton';

        const topRow = document.createElement('div');
        topRow.className = 'iu-card__top';
        topRow.append(skeletonBar('40%', '1rem'), skeletonBar('10%', '1rem'));

        const bottomRow = document.createElement('div');
        bottomRow.className = 'iu-card__bottom';
        bottomRow.append(skeletonBar('30%', '0.8rem'), skeletonBar('10%', '0.5rem'));

        card.append(topRow, bottomRow);
        frag.appendChild(card);
    }
    return frag;
}


// ─── Select item 

function selectItem(item, cardEl) {
    document.querySelectorAll('.iu-card').forEach(c => c.classList.remove('iu-card--active'));
    cardEl.classList.add('iu-card--active');
    selection.set(item);
    populateDetail(item);
    
}

// ─── Populate right panel 

function populateDetail(item) {
    document.getElementById('iu-placeholder').classList.add('is-hidden');
    document.getElementById('iu-detail-view').classList.remove('is-hidden');

    renderDetailStock(item);
    document.getElementById('iu-detail-name').textContent = item.itemName ?? '—';
    document.getElementById('iu-detail-sku').textContent  = `SKU: ${item.sku ?? '—'}`;

    const tracked = isStockTracked(item);
    document.getElementById('iu-min-stock').textContent     = tracked ? `${item.minStockLevel ?? 0} ${item.unit ?? ''}` : '—';
    document.getElementById('iu-unit').textContent          = item.unit || '—';
    document.getElementById('iu-supplier').textContent      = item.supplier || '—';

    const currency = currentCurrency();
    const symbol = getCurrencySymbol(currency);
    document.getElementById('iu-cost-price').textContent = `${symbol} ${formatCurrency(item.costPrice, currency)}`;
    document.getElementById('iu-sell-price').textContent = `${symbol} ${formatCurrency(item.sellPrice, currency)}`;

    document.getElementById('iu-incoming-qty').value = '';
    clearFeedback();

    historyLastDoc = null;
    historyItemId  = item.id;
    loadStockHistory(item.id, false);
}

function renderDetailStock(item) {
    const status = getStockStatus(item);
    const badgeEl = document.getElementById('iu-status-badge');
    badgeEl.textContent = STATUS_LABEL[status];
    badgeEl.className = `iu-detail-badge iu-badge--${status}`;

    const tagDot = document.getElementById('iu-detail-tag');
    tagDot.className = `iu-detail-tag iu-tag--${status}`;

    document.getElementById('iu-current-stock').textContent = status === 'untracked' ? 'Not tracked' : `${item.stockLevel ?? 0} ${item.unit ?? ''}`;
    // An untracked item has no count to add to.
    document.getElementById('iu-update-form').hidden = status === 'untracked';
    document.getElementById('iu-untracked-note').hidden = status !== 'untracked';
}

// ─── Save stock update

async function handleSave(event) {
    event.preventDefault();
    const item = selection.get();
    if (!item || !isStockTracked(item)) return;

    const input = document.getElementById('iu-incoming-qty');
    const qty   = Number(input.value);

    // Decimals are allowed, because an item sold in steps of 0.5 m is restocked the same way.
    if (input.value.trim() === '' || !Number.isFinite(qty) || qty <= 0 || roundQty(qty) !== qty) {
        showFeedback('Enter a number above 0, with at most 3 decimals.', 'error');
        return;
    }

    const btn = document.getElementById('iu-save-btn');
    btn.disabled    = true;
    btn.textContent = 'Saving...';

    try {
        // A transaction instead of increment(), so the stock is saved as an exact rounded
        // value. increment(0.1) adds on the server and can leave 99.69999999999999.
        const ref = doc(db, 'inventory', item.id);
        const {previousStock, newStock} = await runTransaction(db, async (transaction) => {
            const snap = await transaction.get(ref);
            const previousStock = Number(snap.data()?.stockLevel) || 0;
            const newStock = roundQty(previousStock + qty);
            transaction.update(ref, {stockLevel: newStock, lastUpdated: serverTimestamp()});
            return {previousStock, newStock};
        });

        try {
            await addStockUpdateHistory(item.id, qty, previousStock);
        } catch (e) {
            console.error('History write failed:', e);
        }

        populateDetail(item);
        input.value = '';
        showFeedback(`Added ${qty} ${item.unit || 'units'}. New stock: ${newStock}.`, 'success');

    } catch (err) {
        console.error('Stock update failed:', err);
        showFeedback('Failed to update stock. Please try again.', 'error');
    } finally {
        btn.disabled    = false;
        btn.textContent = 'Save';
    }
}

// ─── Feedback helpers 

function showFeedback(msg, type) {
    const el = document.getElementById('iu-feedback');
    el.textContent = msg;
    el.className   = `iu-feedback iu-feedback--${type}`;
}

function clearFeedback() {
    const el = document.getElementById('iu-feedback');
    el.textContent = '';
    el.className   = 'iu-feedback';
}

// ─── Stock update history

async function loadStockHistory(itemId, append) {
    const { docs, records } = await fetchStockHistory(itemId, HISTORY_PAGE, append ? historyLastDoc : null);
    if (!append) historyLastDoc = null;
    if (docs.length > 0) historyLastDoc = docs[docs.length - 1];

    const moreBtn = document.getElementById('iu-history-more');
    moreBtn.classList.toggle('is-hidden', docs.length < HISTORY_PAGE);

    renderStockHistory(records, append);
}

function renderStockHistory(records, append) {
    const list = document.getElementById('iu-history-list');
    if (!append) list.replaceChildren();

    if (records.length === 0 && !append) {
        const empty = document.createElement('p');
        empty.className = 'iu-history__empty';
        empty.textContent = 'No stock updates yet.';
        list.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    records.forEach(r => {
        const row = document.createElement('div');
        row.className = 'iu-history__row';

        const ts = document.createElement('span');
        ts.className = 'iu-history__ts';
        ts.textContent = r.timestamp
            ? r.timestamp.toDate().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
            : '—';

        const delta = document.createElement('span');
        delta.className = 'iu-history__delta';
        delta.textContent = `+${r.qtyAdded}`;

        const trail = document.createElement('span');
        trail.className = 'iu-history__trail';
        trail.textContent = `${r.previousStock} → ${r.previousStock + r.qtyAdded}`;

        row.append(ts, delta, trail);
        frag.appendChild(row);
    });
    list.appendChild(frag);
}

// ─── Load inventory on open

function openInventoryUpdate(user) {
    if (!user) return;

    // Reset panel state
    clearDetail();
    document.getElementById('iu-search').value = '';
    refreshItemList();
}

function clearDetail() {
    selection.clear();
    document.getElementById('iu-detail-view').classList.add('is-hidden');
    document.getElementById('iu-placeholder').classList.remove('is-hidden');
}

// Rebuilds the list from allItems, which the listener keeps current, so this never
// touches the network. The skeleton only shows before the very first result.
function refreshItemList() {
    const list = document.getElementById('iu-item-list');
    const status = getItemsStatus();
    if (status === 'loading') {list.replaceChildren(buildItemSkeleton_Inventory()); return;}
    if (status === 'error' && allItems.length === 0) {
        const errMsg = document.createElement('p');
        errMsg.className = 'iu-empty iu-empty--error';
        errMsg.textContent = 'Failed to load inventory.';
        list.replaceChildren(errMsg);
        return;
    }
    filteredItems = filterItems(document.getElementById('iu-search').value);
    rerenderKeepingPlace(list, () => renderItemList_Inventory(filteredItems));
}

// Only the stock readout updates, so a typed quantity is not wiped by a change from elsewhere.
function handleItemsChanged() {
    if (document.getElementById('inventory-update-modal').classList.contains('is-hidden')) return;
    const item = selection.get();
    if (item && !allItems.includes(item)) {clearDetail();}
    else if (item) {renderDetailStock(item);}
    refreshItemList();
}

export function initInventoryUpdate(user) {
    const openBtn = document.getElementById('inventory-update-open');
    if (!openBtn) return;

    openBtn.addEventListener('click', () => {
        toggleModal('features-modal');
        toggleModal('inventory-update-modal');
        if (!user) return;

        openInventoryUpdate(user);
    });

    document.getElementById('iu-update-form').addEventListener('submit', handleSave);

    attachListKeyNav({
        scope:       document.getElementById('inventory-update-modal'),
        container:   document.getElementById('iu-item-list'),
        cardSelector: '.iu-card',
        searchInput: document.getElementById('iu-search'),
        getItems:    () => filteredItems,
        onOpen:      (item, card) => selectItem(item, card),
    });

    document.getElementById('iu-history-more').addEventListener('click', () => {
        if (historyItemId) loadStockHistory(historyItemId, true);
    });

    document.getElementById('iu-search').addEventListener('input', refreshItemList);
    onItemsChanged(handleItemsChanged);
}
