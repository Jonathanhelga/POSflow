import { submitItemData, reserveNextSku, auth, getCachedUserProfile, uploadItemImage, deleteItemImage } from "./firebase";
import { attachImagePicker, prepareItemImage } from './item_image';
import { getCurrencySymbol } from './formatCurrency';
import { attachMoneyInput, attachPriceWarning, parseMoneyInput } from './moneyInput';
import { allItems } from "./search_item";
import { toggleModal } from './modal-handler';
import { showToast } from "./toast";
import { showConfirm } from './confirm_modal';
import { buildThemeSwatches, setActiveTheme, getActiveTheme } from './themes';
import { TYPE_PRESETS, UNTRACKED_STOCK_FIELDS, parseQuantityRules, quantityRulesHint, roundQty } from './item_type';
import { unitGroups } from './unit_suggestions';
import { attachCombobox } from './combobox';
import { initSegmented } from './segmented';

let currencySymbol = 'Rp';

let currencyCode = 'IDR';

function currentCurrency() { return currencyCode; }

// Set by initInventoryForm, run again whenever code fills the price boxes.
let checkPriceWarning;
let imagePicker;

// Highest SKU-##### number in allItems, or 0; the floor for reserveNextSku's counter.
function highestSkuSeq(items) {
    const numbers = items
        .map(i => /^SKU-(\d+)$/.exec(i.sku))
        .filter(Boolean)
        .map(m => parseInt(m[1], 10));
    return numbers.length ? Math.max(...numbers) : 0;
}

// SKU-##### compared by number (SKU-0009 = SKU-00009); other formats by exact text.
function skuKey(sku) {
    const upper = (sku ?? '').toUpperCase();
    const match = /^SKU-(\d+)$/.exec(upper);
    return match ? `SKU-${parseInt(match[1], 10)}` : upper;
}

// The item whose SKU matches this one under skuKey, or undefined.
function findItemBySku(sku) {
    const key = skuKey(sku);
    return allItems.find(i => skuKey(i.sku) === key);
}

// The item with this name, ignoring case and outer spaces, or undefined.
function findItemByName(name) {
    const key = name.trim().toLowerCase();
    return allItems.find(i => (i.itemName ?? '').trim().toLowerCase() === key);
}

// Preview only; the saved SKU comes from reserveNextSku() at submit time.
function generateNextSku(items) {
    return `SKU-${String(highestSkuSeq(items) + 1).padStart(5, '0')}`;
}

function formatPrice(value) {
    return `${currencySymbol} ${new Intl.NumberFormat('id-ID').format(value)}`;
}

// Empty the running list and hide its panel — called each time the modal opens
// so every add session starts fresh.
function clearAddedList() {
    const panel = document.getElementById('js-added-panel');
    const list  = document.getElementById('js-added-list');
    list.replaceChildren();
    panel.hidden = true;
}

// Prepend a just-saved item to the running list (newest on top) and refresh the
// count. Built with createElement/textContent — never innerHTML with DB data.
function appendAddedRow(itemData) {
    const panel = document.getElementById('js-added-panel');
    const list  = document.getElementById('js-added-list');

    const row = document.createElement('li');
    row.className = 'c-added__row';

    const name = document.createElement('span');
    name.className = 'c-added__name';
    name.textContent = itemData.itemName;

    const price = document.createElement('span');
    price.className = 'c-added__price';
    price.textContent = formatPrice(itemData.sellPrice);

    const check = document.createElement('span');
    check.className = 'c-added__check';
    check.textContent = '✓';

    row.append(name, price, check);
    list.prepend(row);

    panel.hidden = false;
    const count = list.children.length;
    document.getElementById('js-added-count').textContent =
        `${count} item${count === 1 ? '' : 's'} added`;
}

// Clear only the per-item fields after a save. Type, Unit, Minimum Order, Step, Button
// Theme and Enter Price at Sale stay put so a run of similar items (e.g. 20 drinks in
// "piece") keeps their shared choice.
function resetItemFields(skuAutoCheckbox, skuInput) {
    ['item-name', 'cost-price', 'sell-price', 'item-qty', 'min-stock-level',
     'supplier-info', 'js-description'].forEach(id => {
        document.getElementById(id).value = '';
    });
    checkPriceWarning();
    imagePicker.load(null);

    if (skuAutoCheckbox.checked) {
        skuInput.value = generateNextSku(allItems);
        skuInput.readOnly = true;
    } else {
        skuInput.value = '';
    }

    // Land the cursor where the next item's typing begins: the name when SKU is
    // auto-filled, otherwise the SKU field the user still has to type.
    (skuAutoCheckbox.checked
        ? document.getElementById('item-name')
        : skuInput).focus();
}

// Shows the stock fields only for a Product. Hidden fields are skipped by validation
// and not read on save, so what they still hold does not matter.
function showStockFields(tracked) {document.querySelectorAll('#js-item-create-form [data-tracked-only]').forEach(el => {el.hidden = !tracked;});}

function updateQtyRulesHint() {document.getElementById('item-qty-rules-hint').textContent = quantityRulesHint(document.getElementById('item-min-qty').value, document.getElementById('item-qty-step').value, document.getElementById('item-unit').value);}

export function initInventoryForm() {
    const skuAutoCheckbox = document.getElementById('sku-auto-checkbox');
    const skuInput = document.getElementById('sku');
    const volatileCheckbox = document.getElementById('volatile-price-checkbox');

    function setSkuAuto(on) {
        skuAutoCheckbox.checked = on;
        skuInput.readOnly = on;
        skuInput.value = on ? generateNextSku(allItems) : '';
    }

    const typeControl = initSegmented(document.getElementById('js-item-type'), 'itemType', type => showStockFields(TYPE_PRESETS[type].trackStock));

    // The Type field is position: sticky. Once its top reaches the body's top edge it is pinned, so show the divider line under it.
    const formBody = document.querySelector('#c-modal-item-create .c-modal__body');
    const typeField = formBody.querySelector('.c-field--sticky');
    formBody.addEventListener('scroll', () => {typeField.classList.toggle('is-stuck', typeField.getBoundingClientRect().top <= formBody.getBoundingClientRect().top + formBody.clientTop);}, {passive: true});

    attachCombobox(document.getElementById('item-unit'), () => unitGroups(allItems), {toggleLabel: 'Show units'});
    ['item-unit', 'item-min-qty', 'item-qty-step'].forEach(id => document.getElementById(id).addEventListener('input', updateQtyRulesHint));

    attachMoneyInput(document.getElementById('cost-price'), currentCurrency);
    attachMoneyInput(document.getElementById('sell-price'), currentCurrency);
    checkPriceWarning = attachPriceWarning(document.getElementById('sell-price'), document.getElementById('cost-price'), document.getElementById('js-price-warning'), currentCurrency);

    const themePicker = document.getElementById('tag-color');
    const themeNameEl = document.getElementById('tag-color-name');
    buildThemeSwatches(themePicker, themeNameEl);
    setActiveTheme(themePicker, 'primary', themeNameEl);

    imagePicker = attachImagePicker(document.getElementById('js-item-image'), { onError: msg => showToast(msg, 'error') });

    document.getElementById('js-item-create-open').addEventListener('click', () => {
        const currency = getCachedUserProfile()?.currency || 'IDR';
        currencyCode = currency;
        currencySymbol = getCurrencySymbol(currency);
        document.getElementById('c-cost-currency').textContent = currencySymbol;
        document.getElementById('c-sell-currency').textContent = currencySymbol;
        checkPriceWarning();

        clearAddedList();

        // Every session starts selling one piece at a time, the same as items saved
        // before Minimum Order and Step existed.
        document.getElementById('item-unit').value = 'piece';
        document.getElementById('item-min-qty').value = '1';
        document.getElementById('item-qty-step').value = '1';
        updateQtyRulesHint();

        // Every session starts as a Product with a fixed price and an auto-generated SKU,
        // so not counting stock, asking for the price or typing a SKU is a choice made on purpose.
        typeControl.value = 'product';
        volatileCheckbox.checked = false;
        showStockFields(true);
        setSkuAuto(true);
        imagePicker.load(null);

        toggleModal('item-create-modal');
    });

    skuAutoCheckbox.addEventListener('change', () => {
        setSkuAuto(skuAutoCheckbox.checked);
        if (!skuAutoCheckbox.checked) {skuInput.focus();}
    });

    const form = document.getElementById('js-item-create-form');
    const submitBtn = document.getElementById('js-add-new-item');
    if (!form || !submitBtn) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const user = auth.currentUser;
        if (!user) {
            showToast("Session expired. Please log in again.", 'error');
            return;
        }
        const { trackStock } = TYPE_PRESETS[typeControl.value];
        const requiredFields = [
            { id: 'sku', label: 'SKU' },
            { id: 'item-name', label: 'Item Name' },
            { id: 'cost-price', label: 'Cost Price' },
            { id: 'sell-price', label: 'Selling Price' },
            { id: 'item-unit', label: 'Unit' },
            { id: 'item-min-qty', label: 'Minimum Order' },
            { id: 'item-qty-step', label: 'Step' },
            ...(trackStock ? [{ id: 'item-qty', label: 'Item Quantity' }] : []),
        ];

        const emptyFields = requiredFields.filter(f => !document.getElementById(f.id).value.trim());
        if (emptyFields.length > 0) {
            showToast(`Please fill in the following required fields:\n• ${emptyFields.map(f => f.label).join('\n• ')}`, 'error');
            document.getElementById(emptyFields[0].id).focus();
            return;
        }

        // Reject a price we could not read rather than defaulting it to 0. A silent 0
        // cost would report the whole sale as profit in the Excel export.
        const cost = parseMoneyInput(document.getElementById('cost-price').value, currentCurrency());
        const sell = parseMoneyInput(document.getElementById('sell-price').value, currentCurrency());
        const badPrice = !cost.valid ? 'cost-price' : (!sell.valid ? 'sell-price' : null);
        if (badPrice) {
            showToast('Cost Price and Selling Price must be valid numbers.', 'error');
            document.getElementById(badPrice).focus();
            return;
        }

        const qtyRules = parseQuantityRules(document.getElementById('item-min-qty').value, document.getElementById('item-qty-step').value);
        if (qtyRules.error) {showToast(qtyRules.error, 'error'); document.getElementById('item-min-qty').focus(); return;}

        if (!skuAutoCheckbox.checked) {
            const existing = findItemBySku(skuInput.value.trim().toUpperCase());
            if (existing) {
                showToast(`${existing.sku} is already used by ${existing.itemName}.`, 'error');
                skuInput.focus();
                return;
            }
        }

        const nameInput = document.getElementById('item-name');
        const sameName = findItemByName(nameInput.value);
        if (sameName) {
            const ok = await showConfirm({
                title: 'Item name already exists',
                message: `An item named ${sameName.itemName} already exists (${sameName.sku}). Save anyway?`,
                confirmText: 'Save',
            });
            if (!ok) {
                nameInput.focus();
                return;
            }
        }

        const originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = "Saving Item...";

        // The photo goes up before the SKU is reserved, so a failed upload does not use up a SKU number.
        let image = null;
        let saved = false;
        try {
            const { file } = imagePicker.change;
            if (file) {image = await uploadItemImage(await prepareItemImage(file));}

            // Auto-SKU reserves the real number now so two concurrent adds never share one.
            const sku = skuAutoCheckbox.checked ? await reserveNextSku(user.uid, highestSkuSeq(allItems)) : skuInput.value.trim().toUpperCase();

            const formData = {
                tagColor: getActiveTheme(themePicker),
                sku,
                itemName: document.getElementById('item-name').value.trim(),
                costPrice: cost.value,
                sellPrice: sell.value,
                trackStock,
                volatilePrice: volatileCheckbox.checked,
                stockLevel: roundQty(parseFloat(document.getElementById('item-qty').value) || 0),
                minStockLevel: roundQty(parseFloat(document.getElementById('min-stock-level').value) || 0),
                unit: document.getElementById('item-unit').value.trim(),
                minQty: qtyRules.minQty,
                qtyStep: qtyRules.qtyStep,
                supplier: document.getElementById('supplier-info').value.trim(),
                description: document.getElementById('js-description').value.trim(),
                ...(trackStock ? {} : UNTRACKED_STOCK_FIELDS),
                ...(image ? { ...image, imageCrop: imagePicker.crop } : {}),
            };

            const itemData = await submitItemData(formData, user.uid);
            saved = true;
            showToast('Inventory updated successfully.');

            // Rapid-add: keep the modal open, log the item, and clear only the
            // per-item fields so the next one flows straight in. The user closes
            // with "Done" (or ×) when finished.
            appendAddedRow(itemData);
            resetItemFields(skuAutoCheckbox, skuInput);
        } catch (err) {
            console.error("Submission Error:", err);
            // Only an upload no saved item points at is thrown away.
            if (image && !saved) {deleteItemImage(image.imagePath);}
            showToast(`Failed to save: ${err.message}`, 'error');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    });
}
