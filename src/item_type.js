// Rules for the two optional item behaviours (docs/food-items-plan.md).
//
// trackStock: false means the item has no stock count (made-to-order food, a service).
// A missing field counts as true, so items saved before this feature stay tracked.
//
// volatilePrice: true means the cashier types the unit price at sale time, starting
// from sellPrice. A missing field counts as false.

export function isStockTracked(item) {return item?.trackStock !== false;}

export function hasVolatilePrice(item) {return item?.volatilePrice === true;}

// 'untracked' items have stock 0 and min 0, which would otherwise read as 'alert'.
// An empty item is always an alert, because the minimum stock defaults to 0.
export function getStockStatus(item) {
    if (!isStockTracked(item)) {return 'untracked';}
    const stock = Number(item.stockLevel ?? 0);
    return stock <= 0 || stock < Number(item.minStockLevel ?? 0) ? 'alert' : 'good';
}

// Number for the stock badge on the sale screen, or null for untracked items.
export function stockBadgeLabel(item) {
    if (!isStockTracked(item)) {return null;}
    const stock = roundQty(item.stockLevel ?? 0);
    return String(Math.max(stock, 0));
}

// Takes two parseMoneyInput results. A blank or unreadable box never warns, because
// there is nothing to compare yet. Equal prices do not warn either: that is no loss.
export function sellsBelowCost(sell, cost) {return sell.valid && cost.valid && sell.value < cost.value;}

// The form-only Type control. Only trackStock is saved: Made-to-order and Service
// follow the same rules everywhere, so a stored type would be a label no code reads.
export const TYPE_PRESETS = {
    product: {trackStock: true},
    made: {trackStock: false},
    service: {trackStock: false},
};

// Saved when stock tracking is off. The fields stay so every item has the same shape.
// The unit is kept, because Minimum Order and Step are counted in it on every item.
export const UNTRACKED_STOCK_FIELDS = {stockLevel: 0, minStockLevel: 0, supplier: ''};

// Quantities keep at most 3 decimals. JavaScript cannot store 0.1 exactly, so
// 100 - 0.1 - 0.1 - 0.1 is 99.69999999999999 until it is rounded back to 99.7.
export function roundQty(n) {return Number(Number(n).toFixed(3));}

// minQty: the smallest quantity in one sale. qtyStep: how much the quantity goes up by.
// Valid quantities count up from minQty: min 100 step 1 allows 100, 101, 102.
// Items saved before these fields existed sell from 1 in steps of 1.
export function quantityRules(item) {return {minQty: item?.minQty ?? 1, qtyStep: item?.qtyStep ?? 1};}

// The tolerance absorbs leftovers like 5.999999999999999 steps, which is really 6.
function stepsAboveMin(quantity, {minQty, qtyStep}) {return (quantity - minQty) / qtyStep;}

function isOnStep(quantity, rules) {
    const steps = stepsAboveMin(quantity, rules);
    return Math.abs(steps - Math.round(steps)) < 1e-6;
}

// The largest valid quantity that is not above `quantity`, or null when even minQty is.
export function snapQuantityDown(quantity, rules) {
    if (quantity < rules.minQty) {return null;}
    return roundQty(rules.minQty + Math.floor(stepsAboveMin(quantity, rules) + 1e-6) * rules.qtyStep);
}

// "100, 101, 102 ..." for hints and error messages.
export function allowedQuantities({minQty, qtyStep}) {return `${[0, 1, 2].map(i => roundQty(minQty + i * qtyStep)).join(', ')} ...`;}

// Reads the Minimum Order and Step inputs of a form. Returns { minQty, qtyStep } or { error }.
export function parseQuantityRules(minText, stepText) {
    const minQty = Number(minText);
    const qtyStep = Number(stepText);
    if (minText.trim() === '' || !Number.isFinite(minQty) || minQty <= 0) {return {error: 'Minimum Order must be a number above 0.'};}
    if (stepText.trim() === '' || !Number.isFinite(qtyStep) || qtyStep <= 0) {return {error: 'Step must be a number above 0.'};}
    if (roundQty(minQty) !== minQty || roundQty(qtyStep) !== qtyStep) {return {error: 'Minimum Order and Step can have at most 3 decimals.'};}
    return {minQty, qtyStep};
}

// The live preview under the Minimum Order and Step inputs: "Sold as 100, 101, 102 ... sheet".
// Empty while the inputs are not valid yet, since saving reports what is wrong.
export function quantityRulesHint(minText, stepText, unit) {
    const rules = parseQuantityRules(minText, stepText);
    return rules.error ? '' : `Sold as ${allowedQuantities(rules)} ${unit.trim()}`.trim();
}

// Why this quantity cannot go in the cart, or null when it can.
export function cartQuantityError(item, quantity) {
    const tracked = isStockTracked(item);
    const rules = quantityRules(item);
    const unit = item.unit || 'units';
    if (tracked && item.stockLevel <= 0) {return `${item.itemName} is out of stock`;}
    if (!Number.isFinite(quantity) || quantity <= 0) {return 'Enter a quantity above 0';}
    if (quantity < rules.minQty) {return `Minimum order is ${rules.minQty} ${unit}`;}
    if (!isOnStep(quantity, rules)) {return `Quantity must be one of ${allowedQuantities(rules)} ${unit}`;}
    if (tracked && quantity > item.stockLevel) {return `Only ${item.stockLevel} ${unit} available`;}
    return null;
}

// Rebuilds a saved cart line from the live item after a reload.
// Returns null when the line must be dropped, otherwise { line, adjusted }.
// Name and promo always come from the live item. Price and cost do too, except on a
// volatile item, where the price and cost the cashier typed are kept.
// The quantity is lowered to the stock, then to a valid step, in case the owner
// changed Minimum Order or Step while this cart was saved.
export function reconcileDraftLine(saved, live) {
    if (!live) {return null;}
    const tracked = isStockTracked(live);
    if (tracked && live.stockLevel <= 0) {return null;}
    const quantity = snapQuantityDown(tracked ? Math.min(saved.quantity, live.stockLevel) : saved.quantity, quantityRules(live));
    if (quantity === null) {return null;}
    const volatile = hasVolatilePrice(live);
    const price = volatile && Number.isFinite(saved.price) ? saved.price : live.sellPrice;
    const costPrice = volatile && Number.isFinite(saved.costPrice) ? saved.costPrice : live.costPrice;
    const line = {id: live.id, name: live.itemName, price, costPrice, promo: live.promo ?? null, quantity};
    return {line, adjusted: quantity !== saved.quantity};
}

// The inventory write for one order line at checkout, or null when there is nothing
// to write. `stamp` and `inc` are passed in so this stays free of the Firestore SDK.
// The stock is written as an exact rounded value, not with increment(), because
// increment() does the subtraction on the server where the result cannot be rounded.
// This is safe because it runs inside the checkout transaction, which re-runs with
// the new stock if another till writes the item at the same time.
export function checkoutInventoryUpdate(line, tracked, currentStock, stamp, inc) {
    const updates = {};
    if (tracked) {updates.stockLevel = roundQty(currentStock - line.quantity);}
    // Only the units that got the promo price count against its lifetime limit.
    if (line.promoDiscountedQty > 0) {updates['promo.usedQty'] = inc(line.promoDiscountedQty);}
    if (Object.keys(updates).length === 0) {return null;}
    updates.lastUpdated = stamp;
    return updates;
}
