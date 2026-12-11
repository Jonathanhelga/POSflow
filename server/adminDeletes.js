const admin = require('firebase-admin');
const { linesToRestock } = require('./orderRestock');
const { isOwnedImagePath } = require('./itemImage');

const PIN_RE = /^\d{4}$/;

// PIN-gated inventory delete. Returns { status, body } for the Express route to send.
// A document owned by someone else looks like "not found" so callers cannot probe ids.
async function deleteInventoryItem({ uid, itemId, pin, db, verifyAdminPin, imageBucket }) {
    if (!itemId || typeof itemId !== 'string') {
        return { status: 400, body: { error: 'An item id is required' } };
    }
    if (!pin || !PIN_RE.test(String(pin))) {
        return { status: 400, body: { error: 'PIN must be exactly 4 digits' } };
    }
    if (!await verifyAdminPin(uid, String(pin))) {
        return { status: 401, body: { error: 'Incorrect Admin PIN' } };
    }

    const ref = db.collection('inventory').doc(itemId);
    const snap = await ref.get();
    if (!snap.exists || snap.data().ownerId !== uid) {
        return { status: 404, body: { error: 'Item not found' } };
    }

    const { imagePath } = snap.data();
    await db.recursiveDelete(ref);

    // Best effort: the item is already gone, and a leftover photo only costs storage.
    if (isOwnedImagePath(imagePath, uid)) {
        try {
            await imageBucket.file(imagePath).delete({ ignoreNotFound: true });
        } catch (err) {
            console.error('Failed to delete item image:', err);
        }
    }
    return { status: 200, body: { message: 'Item deleted' } };
}

// PIN-gated order delete with restock. Same ownership rule as inventory delete.
async function deleteOrder({ uid, orderId, pin, db, verifyAdminPin }) {
    if (!orderId || typeof orderId !== 'string') {
        return { status: 400, body: { error: 'An order id is required' } };
    }
    if (!pin || !PIN_RE.test(String(pin))) {
        return { status: 400, body: { error: 'PIN must be exactly 4 digits' } };
    }
    if (!await verifyAdminPin(uid, String(pin))) {
        return { status: 401, body: { error: 'Incorrect Admin PIN' } };
    }

    const orderRef = db.collection('orders').doc(orderId);

    const deleted = await db.runTransaction(async (transaction) => {
        const orderSnap = await transaction.get(orderRef);
        if (!orderSnap.exists || orderSnap.data().ownerId !== uid) return false;

        const items = orderSnap.data().items ?? [];
        const inventoryRefs = items.map((item) => db.collection('inventory').doc(item.id));
        const inventorySnaps = inventoryRefs.length ? await transaction.getAll(...inventoryRefs) : [];

        transaction.delete(orderRef);

        // Stock is restored, promo.usedQty is deliberately NOT. A promo counter
        // must only ever move forward, because the promo now on the item may not
        // be the one that was sold: removing a promo writes `promo: null` (so an
        // increment(-n) here would resurrect it as { usedQty: -n } with no rules),
        // and editing one replaces the rules while carrying usedQty over. An order
        // line records only promoDiscountPct/promoDiscountedQty, with no promo id
        // to check against, so the safe rollback cannot be written at all.
        // stockLevel has none of these problems: it is a bare number with no rules
        // or identity attached to it. Lines sold while their item had no stock
        // tracking took nothing off, so they put nothing back.
        // The new stock is written as an exact value rounded to 3 decimals, like
        // checkout does, because increment(0.1) would leave values like 99.69999999999999.
        linesToRestock(items).forEach((i) => {
            if (!inventorySnaps[i].exists) return;
            const currentStock = Number(inventorySnaps[i].data().stockLevel) || 0;
            transaction.update(inventoryRefs[i], {
                stockLevel: Number((currentStock + items[i].quantity).toFixed(3)),
                lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
            });
        });
        return true;
    });

    if (!deleted) {
        return { status: 404, body: { error: 'Order not found' } };
    }
    return { status: 200, body: { message: 'Order deleted' } };
}

module.exports = { deleteInventoryItem, deleteOrder, PIN_RE };
