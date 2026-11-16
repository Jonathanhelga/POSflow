import { submitItemData, reserveNextSku, auth, getCachedUserProfile } from "./firebase";
import { getCurrencySymbol } from './formatCurrency';
import { attachMoneyInput, parseMoneyInput } from './moneyInput';
import { allItems } from "./search_item";
import { toggleModal } from './modal-handler';
import { showToast } from "./toast";
import { showConfirm } from './confirm_modal';
import { buildThemeSwatches, setActiveTheme, getActiveTheme } from './themes';
import { TYPE_PRESETS, UNTRACKED_STOCK_FIELDS } from './item_type';
import { initSegmented } from './segmented';

let currencySymbol = 'Rp';

let currencyCode = 'IDR';

function currentCurrency() { return currencyCode; }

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

// Clear only the per-item fields after a save. Type, Unit, Button Theme and Enter
// Price at Sale stay put so a run of similar items (e.g. 20 drinks in "pcs") keeps
// their shared choice.
function resetItemFields(skuAutoCheckbox, skuInput) {
    ['item-name', 'cost-price', 'sell-price', 'item-qty', 'min-stock-level',
     'supplier-info', 'js-description'].forEach(id => {
        document.getElementById(id).value = '';
    });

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

export function initInventoryForm() {
    const skuAutoCheckbox = document.getElementById('sku-auto-checkbox');
    const skuInput = document.getElementById('sku');
    const volatileCheckbox = document.getElementById('volatile-price-checkbox');

    function setSkuAuto(on) {
        skuAutoCheckbox.checked = on;
        skuInput.readOnly = on;
        skuInput.value = on ? generateNextSku(allItems) : '';
    }

    function applyType(type) {
        const preset = TYPE_PRESETS[type];
        showStockFields(preset.trackStock);
        if (skuAutoCheckbox.checked !== preset.autoSku) {setSkuAuto(preset.autoSku);}
    }

    const typeControl = initSegmented(document.getElementById('js-item-type'), 'itemType', applyType);

    attachMoneyInput(document.getElementById('cost-price'), currentCurrency);
    attachMoneyInput(document.getElementById('sell-price'), currentCurrency);

    const themePicker = document.getElementById('tag-color');
    const themeNameEl = document.getElementById('tag-color-name');
    buildThemeSwatches(themePicker, themeNameEl);
    setActiveTheme(themePicker, 'primary', themeNameEl);

    document.getElementById('js-item-create-open').addEventListener('click', () => {
        const currency = getCachedUserProfile()?.currency || 'IDR';
        currencyCode = currency;
        currencySymbol = getCurrencySymbol(currency);
        document.getElementById('c-cost-currency').textContent = currencySymbol;
        document.getElementById('c-sell-currency').textContent = currencySymbol;

        clearAddedList();

        // Every session starts as a Product with a fixed price, so not counting
        // stock or asking for the price is always a choice made on purpose.
        typeControl.value = 'product';
        volatileCheckbox.checked = false;
        showStockFields(true);
        if (skuAutoCheckbox.checked) {setSkuAuto(true);}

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
            ...(trackStock ? [{ id: 'item-qty', label: 'Item Quantity' }, { id: 'item-unit', label: 'Unit' }] : []),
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

        // Auto-SKU reserves the real number now so two concurrent adds never share one.
        let sku = document.getElementById('sku').value.trim().toUpperCase();
        if (skuAutoCheckbox.checked) {
            try {
                sku = await reserveNextSku(user.uid, highestSkuSeq(allItems));
            } catch (err) {
                console.error("Failed to reserve SKU:", err);
                showToast(`Failed to save: ${err.message}`, 'error');
                submitBtn.disabled = false;
                submitBtn.textContent = originalText;
                return;
            }
        }

        const formData = {
            tagColor: getActiveTheme(themePicker),
            sku,
            itemName: document.getElementById('item-name').value.trim(),
            costPrice: cost.value,
            sellPrice: sell.value,
            trackStock,
            volatilePrice: volatileCheckbox.checked,
            stockLevel: parseFloat(document.getElementById('item-qty').value) || 0,
            minStockLevel: parseFloat(document.getElementById('min-stock-level').value) || 0,
            unit: document.getElementById('item-unit').value,
            supplier: document.getElementById('supplier-info').value.trim(),
            description: document.getElementById('js-description').value.trim(),
            ...(trackStock ? {} : UNTRACKED_STOCK_FIELDS),
        };

        try {
            const itemData = await submitItemData(formData, user.uid);
            showToast('Inventory updated successfully.');

            // Rapid-add: keep the modal open, log the item, and clear only the
            // per-item fields so the next one flows straight in. The user closes
            // with "Done" (or ×) when finished.
            appendAddedRow(itemData);
            resetItemFields(skuAutoCheckbox, skuInput);
        } catch (err) {
            console.error("Submission Error:", err);
            showToast(`Failed to save: ${err.message}`, 'error');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    });
}
