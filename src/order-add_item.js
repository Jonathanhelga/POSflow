import { toggleModal } from './modal-handler';
import { formatCurrency, getCurrencySymbol, roundToCurrency } from "./formatCurrency";
import { allItems } from "./search_item";
import { auth, submitOrder, upsertCustomerByPhone, saveOrderFieldDefinitions, getCachedUserProfile, getCurrentCurrency as currentCurrency } from "./firebase";
import {
    openCustomerCheckout,
    closeCustomerCheckout,
    getCheckoutFormData,
    setCheckoutSubmitting,
} from './customer_checkout';
import { showToast } from './toast';
import { showConfirm } from './confirm_modal';
import { discountedQty, promoSplit, promoLineTotal } from './promo';
import { isStockTracked, hasVolatilePrice, cartQuantityError, reconcileDraftLine, quantityRules, allowedQuantities, roundQty } from './item_type';
import { attachMoneyInput, attachPriceWarning, parseMoneyInput, formatMoneyInput } from './moneyInput';

let orderedItems = [];
let selectedRowIndex = -1;
let taxRate = 0;
// Set by initializeOrderForm, run again whenever code fills the price boxes.
let checkPriceWarning;

export function getOrderedItems(){ return orderedItems; }

export function setTaxRate(rate) {
    taxRate = parseFloat(rate) || 0;
    updateTotals();
}

export function getTaxRate() { return taxRate; }

export function openOrderItemModal(itemID) {
    const item = allItems.find(item => item.id === itemID); 
    if (!item) { return; }

    const tracked = isStockTracked(item);
    const volatile = hasVolatilePrice(item);
    const currency = currentCurrency();
    const matchedItem = orderedItems.find(o => o.id === itemID);
    // min and step make the arrow keys move between allowed quantities. The first add
    // starts at the item's Minimum Order.
    const rules = quantityRules(item);
    const qtyInput = document.getElementById('js-order-qty');
    qtyInput.min = rules.minQty;
    qtyInput.step = rules.qtyStep;
    qtyInput.value = matchedItem ? matchedItem.quantity : rules.minQty;
    if (tracked) {qtyInput.max = item.stockLevel;}
    else {qtyInput.removeAttribute('max');}
    document.getElementById('js-order-qty-hint').textContent = `Allowed: ${allowedQuantities(rules)} ${item.unit || ''}`.trim();

    document.getElementById('js-current-item-id').value = item.id;
    document.getElementById('order-item-sku').textContent = item.sku || '';
    document.getElementById('order-item-name').textContent = item.itemName;
    document.getElementById('order-item-stock').textContent = item.stockLevel;
    document.getElementById('order-item-price').textContent = `${getCurrencySymbol(currency)} ${formatCurrency(item.sellPrice, currency)}`;
    document.getElementById('order-item-unit').textContent = item.unit ? ' ' + item.unit : '';

    // A volatile item shows its price and cost in inputs instead of the Price line, and an
    // untracked item has no stock to show. The box goes away when both lines do.
    const priceRow = document.getElementById('order-item-price-row');
    const stockRow = document.getElementById('order-item-stock-row');
    priceRow.hidden = volatile;
    stockRow.hidden = !tracked;
    document.getElementById('order-item-detail').hidden = priceRow.hidden && stockRow.hidden;

    const priceInput = document.getElementById('js-order-price');
    document.getElementById('js-order-prices').hidden = !volatile;
    if (volatile) {
        const startPrice = matchedItem ? matchedItem.price : item.sellPrice;
        priceInput.value = formatMoneyInput(String(startPrice ?? ''), currency);
        document.getElementById('js-order-price-currency').textContent = getCurrencySymbol(currency);
        document.getElementById('js-order-price-label').textContent = `Price per ${item.unit || 'unit'}`;
    }

    const costInput = document.getElementById('js-order-cost');
    if (volatile) {
        const startCost = matchedItem ? matchedItem.costPrice : item.costPrice;
        costInput.value = formatMoneyInput(String(startCost ?? ''), currency);
        document.getElementById('js-order-cost-currency').textContent = getCurrencySymbol(currency);
        document.getElementById('js-order-cost-label').textContent = `Cost per ${item.unit || 'unit'}`;
    }
    checkPriceWarning();

    toggleModal('order-item-modal');

    // Focus the field the cashier came to change, so they can type and press Enter
    // to submit immediately (HTML implicit form submission).
    const firstInput = volatile ? priceInput : qtyInput;
    requestAnimationFrame(() => { firstInput.focus(); firstInput.select(); });
}

export function initializeOrderForm(){
    const form = document.getElementById('js-order-item-form');
    if(form){
        attachMoneyInput(document.getElementById('js-order-price'), currentCurrency);
        attachMoneyInput(document.getElementById('js-order-cost'), currentCurrency);
        checkPriceWarning = attachPriceWarning(document.getElementById('js-order-price'), document.getElementById('js-order-cost'), document.getElementById('js-order-price-warning'), currentCurrency);
        fullRender();
        orderModifier();
        updateTotals();
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            
            const itemId = document.getElementById('js-current-item-id').value; //is the itemID
            // NaN when empty, which cartQuantityError reports.
            const quantity = roundQty(parseFloat(document.getElementById('js-order-qty').value));
            const item = allItems.find(item => item.id === itemId);
            if (!item) return;

            let price = item.sellPrice;
            let cost = item.costPrice;
            if (hasVolatilePrice(item)) {
                const priceInput = document.getElementById('js-order-price');
                const typed = parseMoneyInput(priceInput.value, currentCurrency());
                if (!typed.valid || typed.value <= 0) {showToast('Enter a price above 0.', 'error'); priceInput.focus(); return;}
                price = typed.value;
                // A typed 0 is allowed (a giveaway can cost nothing), a blank is not:
                // a silent 0 would report the whole sale as profit.
                const costInput = document.getElementById('js-order-cost');
                const typedCost = parseMoneyInput(costInput.value, currentCurrency());
                if (!typedCost.valid) {showToast('Enter a cost of 0 or more.', 'error'); costInput.focus(); return;}
                cost = typedCost.value;
            }

            if (!addItemToOrder(item.id, item.itemName, price, cost, quantity)) {return;}
            toggleModal('order-item-modal');
        });
    }
}

// Returns false when the quantity is refused, so the caller can keep its modal open.
export function addItemToOrder(itemID, itemName, itemPrice, costPrice, itemQuantity){
    const itemInfo = allItems.find(i => i.id === itemID);
    const itemPromo = itemInfo?.promo ?? null;
    const error = itemInfo ? cartQuantityError(itemInfo, itemQuantity) : null;
    if (error) {showToast(error, 'error'); return false;}
    const existingIndex = orderedItems.findIndex(item => item.id === itemID);
    if(existingIndex !== -1){
        // Price and cost are set again too, because a volatile item can be re-priced here.
        orderedItems[existingIndex].quantity = itemQuantity;
        orderedItems[existingIndex].price = itemPrice;
        orderedItems[existingIndex].costPrice = costPrice;
    }
    else{
        orderedItems.push({id: itemID, name: itemName, price: itemPrice, costPrice: costPrice, quantity: itemQuantity, promo: itemPromo});
    }
    fullRender();
    updateTotals();
    persistOrder();
    return true;
}

export function scanAddItem(itemID){
    const item = allItems.find(item => item.id === itemID);
    if (!item) return;
    // A scan cannot know today's price, so a volatile item asks for it.
    if (hasVolatilePrice(item)) {openOrderItemModal(item.id); return;}

    // The first scan adds the Minimum Order, each later scan adds one Step.
    const {minQty, qtyStep} = quantityRules(item);
    const existingIndex = orderedItems.findIndex(item => item.id === itemID);
    const newQuantity = existingIndex === -1 ? minQty : roundQty(orderedItems[existingIndex].quantity + qtyStep);
    const error = cartQuantityError(item, newQuantity);
    if (error) {showToast(error, 'error'); return;}

    if(existingIndex === -1){
        orderedItems.push({id: item.id, name: item.itemName, price: item.sellPrice, costPrice: item.costPrice, quantity: newQuantity, promo: item.promo ?? null});
    }
    else{
        orderedItems[existingIndex].quantity = newQuantity;
    }
    fullRender();
    updateTotals();
    persistOrder();
    showToast(`${item.itemName} added`);
}

function fullRender(){
    const tableBody = document.getElementById('order-items');
    if(!tableBody) return;
    tableBody.replaceChildren();

    if(orderedItems.length === 0){
        const row = document.createElement('tr');
        row.className = 'c-table__empty';
        const tableData = document.createElement('td');
        tableData.textContent = 'No Items Ordered Yet.';
        tableData.colSpan = 4;
        row.appendChild(tableData);
        tableBody.appendChild(row);
    } else {
        const fragment = document.createDocumentFragment();
        displayRows().forEach(line => fragment.appendChild(buildRow(line)));
        tableBody.appendChild(fragment);
    }
    applySelectionStyles();
}

// The cart holds one entry per item, but a partly-discounted item needs two
// table rows: the units the promo covers, then the remainder at full price.
// Both rows point back at the same cart entry through `index`, so clicking,
// removing or editing either one acts on the whole item.
function displayRows(){
    const rows = [];
    orderedItems.forEach((item, index) => {
        const split = promoSplit(item.price, item.quantity, item.promo, currentCurrency());
        if(split.discountedQty > 0){
            rows.push({ index, item, quantity: split.discountedQty, discountPct: split.discountPct, total: split.discountedTotal });
        }
        if(split.fullQty > 0 || split.discountedQty === 0){
            rows.push({ index, item, quantity: split.fullQty, discountPct: 0, total: split.fullTotal });
        }
        rows[rows.length - 1].isLastOfItem = true;
    });
    return rows;
}

function buildRow(line){
    const row = document.createElement('tr');
    row.dataset.itemIndex = String(line.index);
    if(line.discountPct > 0) row.classList.add('c-table__row--promo');
    if(line.isLastOfItem) row.classList.add('c-table__row--group-end');

    row.addEventListener('click', () => { handleRowClick(line.index); })

    row.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        openOrderItemModal(line.item.id)
    })

    const tdName = document.createElement('td');
    tdName.textContent = line.item.name;
    const tdQty = document.createElement('td');
    tdQty.textContent = line.quantity;
    const tdDiscount = document.createElement('td');
    tdDiscount.className = 'c-table__discount';
    tdDiscount.textContent = `${line.discountPct}%`;
    const tdTotal = document.createElement('td');
    tdTotal.textContent = formatCurrency(line.total, currentCurrency());
    row.append(tdName, tdQty, tdDiscount, tdTotal);
    return row;
}

function lineTotal(item){
    return promoLineTotal(item.price, item.quantity, item.promo, currentCurrency());
}

export function getOrderSubtotal(){
    return orderedItems.reduce((sum, item) => sum + lineTotal(item), 0);
}

function orderModifier(){
    const resetButton = document.getElementById('js-order-reset');
    const removeButton = document.getElementById('js-order-remove');
    resetButton.addEventListener('click', () => { resetOrderTable(); })
    removeButton.addEventListener('click', () => { removeSelectedItem(); })
    document.addEventListener('keydown', handleDeleteKey);
}

function handleDeleteKey(e){
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    if (selectedRowIndex === -1) return;
    if (isTypingTarget(document.activeElement)) return;
    e.preventDefault();
    removeSelectedItem();
}

function isTypingTarget(el){
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName) || el?.isContentEditable;
}

function removeSelectedItem(){
    if(selectedRowIndex === -1) { return; }

    orderedItems.splice(selectedRowIndex, 1);
    selectedRowIndex = -1;

    fullRender();
    updateTotals();
    persistOrder();
}
async function resetOrderTable() {                                                                                                            
    const ok = await showConfirm({                 
        title: 'Reset order?',                                                                                                                                   
        message: 'This will clear all items in the current order.',                                                                                              
        confirmText: 'Reset',                                      
        danger: true,                                                                                                                                            
    });                                                                                                                                                        
    if (!ok) return;
    orderedItems = [];
    selectedRowIndex = -1;
    fullRender();
    updateTotals();
    persistOrder();
}

export function clearOrderTable(){
    orderedItems = [];
    selectedRowIndex = -1;
    fullRender();
    updateTotals();
    persistOrder();
}

// The cart is autosaved to localStorage so an accidental reload or tab close does not wipe an in-progress order. We store the orderedItems array (the data),
function storageKey(){
    const uid = auth.currentUser?.uid;
    return uid ? `pos-order-draft-${uid}` : null;
}

function persistOrder(){
    const key = storageKey();
    if(!key) return;
    try{
        if(orderedItems.length === 0){ localStorage.removeItem(key); } 
        else { localStorage.setItem(key, JSON.stringify(orderedItems)); }
    } catch(err){
        console.error('Failed to persist order draft:', err);
    }
}

export function restoreOrderFromStorage(){
    const key = storageKey();
    if(!key) return;

    let saved;
    try{
        const raw = localStorage.getItem(key);
        if(!raw) return;
        saved = JSON.parse(raw);
    } catch(err){
        console.error('Failed to read order draft:', err);
        return;
    }

    if(!Array.isArray(saved)){
        try{ localStorage.removeItem(key); } catch(_){}
        return;
    }

    let adjusted = false;
    const reconciled = [];
    saved.forEach(savedLine => {
        // Drops deleted and sold-out items, clamps to stock, and refreshes name/price/cost
        // from the live item (a volatile item keeps the price the cashier typed).
        const result = reconcileDraftLine(savedLine, allItems.find(i => i.id === savedLine.id));
        if (!result) {adjusted = true; return;}
        if (result.adjusted) {adjusted = true;}
        reconciled.push(result.line);
    });

    orderedItems = reconciled;
    selectedRowIndex = -1;
    fullRender();
    updateTotals();
    persistOrder();

    if(reconciled.length === 0){ if(adjusted) showToast('Your saved order items are no longer available.', 'info'); return; }
    if(adjusted){ showToast('Restored your order. Some quantities were adjusted to current stock or quantity rules.', 'info');} 
    else { showToast('Restored your previous order.'); }
}

function updateTotals(){
    let subtotal = 0;
    let totalQty = 0;
    orderedItems.forEach(item => {
        subtotal += lineTotal(item);
        totalQty += item.quantity;
    });
    const taxAmount = subtotal * (taxRate / 100);
    const totalWithTax = subtotal + taxAmount;

    const currency = currentCurrency();
    const symbol = getCurrencySymbol(currency);
    document.getElementById('order-total-items').textContent = roundQty(totalQty);
    document.getElementById('order-total-price').textContent = `${symbol} ${formatCurrency(subtotal, currency)}`;
    document.getElementById('order-tax-label').textContent = taxRate;
    document.getElementById('order-tax-amount').textContent = `${symbol} ${formatCurrency(taxAmount, currency)}`;
    document.getElementById('order-with-tax').textContent = `${symbol} ${formatCurrency(totalWithTax, currency)}`;
    document.getElementById('js-phone-total').textContent = orderedItems.length === 0 ? '' : `${symbol} ${formatCurrency(totalWithTax, currency)}`;
}
// Selection tracks the cart entry, not the row element, so a split item
// highlights both of its rows and either one can be clicked to deselect.
function handleRowClick(index){
    selectedRowIndex = selectedRowIndex === index ? -1 : index;
    applySelectionStyles();
}

function applySelectionStyles(){
    const tableBody = document.getElementById('order-items');
    if(!tableBody) return;
    Array.from(tableBody.rows).forEach(row => {
        row.classList.toggle('selected', Number(row.dataset.itemIndex) === selectedRowIndex);
    });
    const removeBtn = document.getElementById('js-order-remove');
    if (removeBtn) removeBtn.disabled = selectedRowIndex === -1;
    updateHint();
}

function updateHint(){
    const hint = document.getElementById('order-edit-hint');
    if(!hint) return;

    hint.hidden = orderedItems.length === 0;
    hint.textContent = selectedRowIndex === -1
        ? 'Click a row to select it'
        : 'Double-click to edit quantity, Delete to remove';
}

export async function initSubmitOrder(){
    const printBillBtn = document.getElementById('js-order-submit');
    const checkoutForm = document.getElementById('js-customer-checkout-form');
    if (!printBillBtn || !checkoutForm) return;

    printBillBtn.addEventListener('click', handlePrintBillClick);
    checkoutForm.addEventListener('submit', handleCheckoutFormSubmit);
}

function handlePrintBillClick() {
    if (orderedItems.length === 0) {
        showToast('No items in the order yet.', 'error');
        return;
    }
    if (!auth.currentUser) {
        showToast('Session expired. Please log in again.', 'error');
        return;
    }
    openCustomerCheckout();
}

async function handleCheckoutFormSubmit(e) {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) { showToast('Session expired. Please log in again.', 'error'); return; }
    if (orderedItems.length === 0) { showToast('No items in the order yet.', 'error'); return; }

    const { selectedCustomerId, customer, orderNote, customFields, fieldDefinitions, discountPct, discountAmount, paymentMethod } = getCheckoutFormData();

    let customerId = selectedCustomerId;
    let customerSnapshot = customer;
    const hasCustomerInfo = customer.name || customer.phone;
    if (!customerId && hasCustomerInfo) {
        try {
            const saved = await upsertCustomerByPhone(customer, user.uid);
            customerId = saved.id;
            customerSnapshot = { name: saved.name, phone: saved.phone };
        } catch (err) {
            console.error("Failed to save customer:", err);
            showToast("Couldn't save customer info, continuing with order.", 'error');
        }
    }

    // `subtotal` is what the line actually costs, promo included, so order
    // history, insights and profit all read the discounted figure.
    const mappedItems = orderedItems.map(item => ({
        id: item.id,
        name: item.name,
        price: item.price,
        cost: item.costPrice ?? 0,
        quantity: item.quantity,
        subtotal: lineTotal(item),
        promoDiscountPct: discountedQty(item.promo, item.quantity) > 0 ? Number(item.promo.discountPct) : 0,
        promoDiscountedQty: discountedQty(item.promo, item.quantity),
    }));

    const currency = getCachedUserProfile()?.currency || 'IDR';
    const subtotal = mappedItems.reduce((sum, item) => sum + item.subtotal, 0);
    const subtotalAfterDiscount = roundToCurrency(Math.max(0, subtotal - discountAmount), currency);
    const taxAmount = roundToCurrency(subtotalAfterDiscount * (taxRate / 100), currency);
    const totalWithTax = roundToCurrency(subtotalAfterDiscount + taxAmount, currency);

    const orderPayload = {
        items: mappedItems,
        totalQuantity: roundQty(orderedItems.reduce((sum, item) => sum + item.quantity, 0)),
        subtotal,
        discountPct,
        discountAmount,
        subtotalAfterDiscount,
        taxRate,
        taxAmount,
        totalPrice: totalWithTax,
        currency,
        customerId: customerId || null,
        customer: customerSnapshot,
        orderNote,
        customFields,
        paymentMethod,
    };

    setCheckoutSubmitting(true, "Submitting...");

    try {
        await submitOrder(orderPayload, user.uid);
    } catch (err) {
        console.error("Order submission failed:", err);
        const userMessage = err.code === 'permission-denied'
            ? "You don't have permission to submit orders."
            : err.code === 'not-found'
            ? "One or more items no longer exist in inventory."
            : err.message;
        showToast(`Failed to submit order: ${userMessage}`, 'error');
        setCheckoutSubmitting(false, "Submit Order");
        return;
    }

    saveOrderFieldDefinitions(fieldDefinitions, user.uid).catch(err =>
        console.error("Failed to save custom field definitions to library:", err)
    );

    try {
        clearOrderTable();
        closeCustomerCheckout();
        showToast('Order submitted successfully!');
    } catch (err) {
        console.error("Post-submit local update failed:", err);
        showToast('Order was submitted, but display failed to update. Please refresh.', 'error');
    } finally {
        setCheckoutSubmitting(false, "Submit Order");
    }
}
