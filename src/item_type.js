// Rules for the two optional item behaviours (docs/food-items-plan.md).
//
// trackStock: false means the item has no stock count (made-to-order food, a service).
// A missing field counts as true, so items saved before this feature stay tracked.
//
// volatilePrice: true means the cashier types the unit price at sale time, starting
// from sellPrice. A missing field counts as false.

export function isStockTracked(item) {return item?.trackStock !== false;}

export function hasVolatilePrice(item) {return item?.volatilePrice === true;}

// The form-only Type control. Only trackStock is saved: Made-to-order and Service
// follow the same rules everywhere, so a stored type would be a label no code reads.
export const TYPE_PRESETS = {
    product: {trackStock: true, autoSku: false},
    made: {trackStock: false, autoSku: true},
    service: {trackStock: false, autoSku: true},
};

// Saved when stock tracking is off. The fields stay so every item has the same shape,
// and unit is '' (not missing) because the screens print it next to numbers.
export const UNTRACKED_STOCK_FIELDS = {stockLevel: 0, minStockLevel: 0, unit: '', supplier: ''};

// Why this quantity cannot go in the cart, or null when it can.
export function cartQuantityError(item, quantity) {
    if (!isStockTracked(item)) {return null;}
    if (item.stockLevel <= 0) {return `${item.itemName} is out of stock`;}
    if (quantity > item.stockLevel) {return `Only ${item.stockLevel} ${item.unit || 'units'} available`;}
    return null;
}

// Rebuilds a saved cart line from the live item after a reload.
// Returns null when the line must be dropped, otherwise { line, adjusted }.
// Name, cost and promo always come from the live item. The price does too, except on
// a volatile item, where the price the cashier typed is the price.
export function reconcileDraftLine(saved, live) {
    if (!live) {return null;}
    const tracked = isStockTracked(live);
    if (tracked && live.stockLevel <= 0) {return null;}
    const quantity = tracked ? Math.min(saved.quantity, live.stockLevel) : saved.quantity;
    const keepTypedPrice = hasVolatilePrice(live) && Number.isFinite(saved.price);
    const line = {id: live.id, name: live.itemName, price: keepTypedPrice ? saved.price : live.sellPrice, costPrice: live.costPrice, promo: live.promo ?? null, quantity};
    return {line, adjusted: quantity !== saved.quantity};
}

// The inventory write for one order line at checkout, or null when there is nothing
// to write. `stamp` and `inc` are passed in so this stays free of the Firestore SDK.
export function checkoutInventoryUpdate(line, tracked, stamp, inc) {
    const updates = {};
    if (tracked) {updates.stockLevel = inc(-line.quantity);}
    // Only the units that got the promo price count against its lifetime limit.
    if (line.promoDiscountedQty > 0) {updates['promo.usedQty'] = inc(line.promoDiscountedQty);}
    if (Object.keys(updates).length === 0) {return null;}
    updates.lastUpdated = stamp;
    return updates;
}
