import { initializeApp } from "firebase/app";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, onSnapshot, terminate, clearIndexedDbPersistence, doc, setDoc, addDoc, getDoc, updateDoc, collection, query, where, orderBy, getDocs, serverTimestamp, runTransaction, increment, startAfter, limit } from "firebase/firestore";
import { getAuth, signInWithCustomToken, signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from "firebase/auth";
import { isPromoExpired } from "./promo";
import { isValidPaymentMethod, DEFAULT_PAYMENT_METHOD } from "./payment_methods";
import { isStockTracked, checkoutInventoryUpdate } from "./item_type";
import { initAppCheck, appCheckHeaders } from "./app_check";
import { serverUrl } from "./server_url";
import { getDeviceId } from "./device_id";
import { getBranchId } from "./branch_id";

const SERVER_URL = serverUrl();

// Best-effort server-authoritative "now" for promo-expiry checks at checkout,
// so a wrong/rolled-back device clock can't be used to redeem an expired
// promo. Falls back to the device clock if the backend is unreachable —
// availability of checkout matters more than this one anti-fraud check, and
// the stock/promo-cap checks in submitOrder's transaction stay authoritative
// regardless.
async function fetchServerNow() {
    try {
        const response = await fetch(`${SERVER_URL}/api/server-time`, { headers: await appCheckHeaders() });
        if (!response.ok) throw new Error(`server-time responded ${response.status}`);
        const data = await response.json();
        return Number(data.now) || Date.now();
    } catch (error) {
        console.warn("Falling back to device clock for promo-expiry check:", error);
        return Date.now();
    }
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "minipos-d9d92.firebaseapp.com",
  projectId: "minipos-d9d92",
  storageBucket: "minipos-d9d92.firebasestorage.app",
  messagingSenderId: "481588556736",
  appId: "1:481588556736:web:ae014a234e674f16990e25",
  measurementId: "G-ZVV40CPVKP"
};

const app = initializeApp(firebaseConfig);
initAppCheck(app);
// Keeps Firestore data in IndexedDB. A listener on a query seen before fires from
// that copy straight away, then downloads only the documents that changed.
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
export const auth = getAuth(app);

// The account itself is created by POST /api/verify-otp, which returns this token.
export async function signInWithToken(token) {
    await signInWithCustomToken(auth, token);
}
export async function submitSettingsData(formData){
    const user = auth.currentUser;
    if (!user) throw new Error("No user logged in!");
    await setDoc(doc(db, "users", user.uid), {
        username: formData.username,
        currency: formData.currency || 'IDR',
        business_name: formData.businessName,
        business_address: formData.businessAddress,
        business_phone: formData.businessPhone ,
        business_instagram: formData.businessInst,
        business_email: formData.businessEmail,
        tax_rate: formData.tax_rate,
        invoice_prefix: formData.invoice_prefix,
        printer_size: formData.paper_size,
        receipt_footer: formData.receipt_footer,
        created_at: serverTimestamp(),
        ownerId: user.uid
    });

}

export async function loginUser(email, password) {
    await signInWithEmailAndPassword(auth, email, password);
}

export async function resetPassword(email) {await sendPasswordResetEmail(auth, email);}

export async function LogOutUser(){
    clearCachedUserProfile();
    activeListeners.forEach(stop => stop());
    activeListeners.clear();
    await signOut(auth);
    await clearLocalData();
}

// Business data must not stay on a shared till after logout. The browser refuses
// the clear while another tab of the app has the database open, so that case can
// only be logged. The caller reloads the page, which is what makes Firestore usable
// again after terminate().
async function clearLocalData() {
    try {
        await terminate(db);
        await clearIndexedDbPersistence(db);
    } catch (error) { console.warn("Could not clear local Firestore data:", error); }
}

let cachedUserProfile = null;

export function getCachedUserProfile() { return cachedUserProfile; }

// Convenience reader over the cached profile's currency, defaulting to IDR when
// no profile is loaded. Centralizes the getCachedUserProfile()?.currency || 'IDR'
// expression that the money-formatting modules previously each redeclared.
export function getCurrentCurrency() { return cachedUserProfile?.currency || 'IDR'; }

export function setCachedUserProfile(profile) { cachedUserProfile = profile; }

export function clearCachedUserProfile() {cachedUserProfile = null; } 

export async function submitItemData(itemData, uid){
    try {
        const inventoryRef = collection(db, "inventory");
        const docRef = await addDoc(inventoryRef, {
            ...itemData,
            createdAt: serverTimestamp(),
            lastUpdated: serverTimestamp(), // Better for sorting than local time
            updateQuantity: false,
            ownerId: uid
        });

        return {
            id: docRef.id,
            ...itemData,
            ownerId: uid 
        };
    } catch (error) {
        console.error("Error adding document: ", error);
        throw error;
    }
}

function inventoryQuery(uid) {return query(collection(db, "inventory"), where("ownerId", "==", uid), orderBy("createdAt", "desc"));}

function ordersQuery(uid) {return query(collection(db, "orders"), where("ownerId", "==", uid), orderBy("createdAt", "desc"));}

export async function fetchInventory(uid) {
    const snapshot = await getDocs(inventoryQuery(uid));
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
}

// Stop functions of every running listener, so logout can end them all.
const activeListeners = new Set();

// onDocs(docs, synced): `synced` is false while the docs come from the copy on this
// device and may be out of date. Finding that out needs includeMetadataChanges, which
// also fires when nothing changed, so those calls are skipped here.
// `estimate` fills a just-written serverTimestamp() with a local time. Without it
// the field reads as null until the server confirms the write.
function listen(q, onDocs, onError) {
    let delivered = false;
    let wasSynced = false;
    const toDocs = (snapshot) => snapshot.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
    const stop = onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
        const synced = !snapshot.metadata.fromCache;
        if (delivered && synced === wasSynced && snapshot.docChanges().length === 0) return;
        delivered = true;
        wasSynced = synced;
        onDocs(toDocs(snapshot), synced);
    }, onError);
    activeListeners.add(stop);
}

export function listenToInventory(uid, onItems, onError) {listen(inventoryQuery(uid), onItems, onError);}

export function listenToOrders(uid, onOrders, onError) {listen(ordersQuery(uid), onOrders, onError);}

export async function fetchUserProfile(uid) {
    if (cachedUserProfile) return cachedUserProfile;
    const snap = await getDoc(doc(db, "users", uid));
    cachedUserProfile = snap.exists() ? snap.data() : null;
    return cachedUserProfile;
}

// Runs the whole checkout as one transaction: stock floors and promo lifetime
// caps are read and validated in the same round-trip that writes the order, so
// two cashiers checking out the last unit (or the last promo slot) at the same
// moment can't both succeed. Firestore retries the callback itself if another
// write lands on one of these documents mid-transaction.
export async function submitOrder(orderPayload, uid){
    const orderRef = doc(collection(db, "orders"));
    const inventoryRefs = orderPayload.items.map(item => doc(db, "inventory", item.id));
    const serverNow = await fetchServerNow();

    await runTransaction(db, async (transaction) => {
        const inventorySnaps = [];
        for (const ref of inventoryRefs) {
            inventorySnaps.push(await transaction.get(ref));
        }

        // Read from the item inside the transaction, not from the cart, so a switch
        // made on another till while this cart was open is respected.
        const tracked = [];
        const stocks = [];
        orderPayload.items.forEach((item, i) => {
            const snap = inventorySnaps[i];
            const label = item.name || item.id;
            if (!snap.exists()) {
                throw new Error(`"${label}" no longer exists in inventory.`);
            }
            const data = snap.data();
            tracked[i] = isStockTracked(data);
            const currentStock = Number(data.stockLevel) || 0;
            stocks[i] = currentStock;
            if (tracked[i] && currentStock < item.quantity) {
                throw new Error(`Not enough stock for "${label}" (only ${currentStock} left).`);
            }
            if (item.promoDiscountedQty > 0) {
                if (isPromoExpired(data.promo, serverNow)) {
                    throw new Error(`Promo for "${label}" has expired.`);
                }
                const remaining = data.promo?.totalLimit == null
                    ? Infinity
                    : Math.max(0, Number(data.promo.totalLimit) - (Number(data.promo.usedQty) || 0));
                if (item.promoDiscountedQty > remaining) {
                    throw new Error(`Promo limit for "${label}" has already been reached.`);
                }
            }
        });

        // Each line keeps whether its item was tracked at sale time, so deleting the
        // order later restocks only what this sale actually took off.
        transaction.set(orderRef, {
            ...orderPayload,
            items: orderPayload.items.map((item, i) => ({...item, trackStock: tracked[i]})),
            ownerId: uid,
            branchId: getBranchId(uid),
            deviceId: getDeviceId(),
            paymentMethod: isValidPaymentMethod(orderPayload.paymentMethod)
                ? orderPayload.paymentMethod
                : DEFAULT_PAYMENT_METHOD,
            createdAt: serverTimestamp(),
        });

        orderPayload.items.forEach((item, i) => {
            const updates = checkoutInventoryUpdate(item, tracked[i], stocks[i], serverTimestamp(), increment);
            if (updates) {transaction.update(inventoryRefs[i], updates);}
        });
    });

    return orderRef.id;
}

// Merge newly-used custom-field definitions into the user's reusable library
// Definitions are created once then re-attached, so an id already
// in the library is never overwritten — only genuinely new ids are appended.
// Keeps cachedUserProfile in sync so the checkout modal can re-offer them.
export async function saveOrderFieldDefinitions(definitions, uid) {
    if (!definitions?.length) return;

    const profile = await fetchUserProfile(uid);
    const library = Array.isArray(profile?.orderFieldLibrary) ? profile.orderFieldLibrary : [];
    const existingIds = new Set(library.map(def => def.id));

    const additions = definitions.filter(def => !existingIds.has(def.id));
    if (!additions.length) return;

    const merged = [...library, ...additions];
    await updateDoc(doc(db, "users", uid), { orderFieldLibrary: merged });

    if (cachedUserProfile) cachedUserProfile.orderFieldLibrary = merged;
}

// Categories are a simple ownerId-scoped list stored on the user profile.
// fetch returns the array (empty if unset); save overwrites it and keeps the
// cached profile in sync so the dropdowns refresh without a re-fetch.
export async function fetchCategories(uid) {
    const profile = await fetchUserProfile(uid);
    return Array.isArray(profile?.categories) ? profile.categories : [];
}

export async function saveCategories(categories, uid) {
    await updateDoc(doc(db, "users", uid), { categories });
    if (cachedUserProfile) cachedUserProfile.categories = categories;
}

// Shop branches, a list of { id, name } on the user profile. A shop that never saved a list has one branch, 'main'.
const DEFAULT_BRANCHES = [{ id: 'main', name: 'Main' }];

// getDoc asks the server first, so that a branch added on another device shows. Offline, it gives the copy on this device.
export async function fetchBranches(uid) {
    const snap = await getDoc(doc(db, "users", uid));
    const branches = snap.data()?.branches;
    return branches?.length ? branches : DEFAULT_BRANCHES;
}

// Reads the newest list, and saves what `change` makes from it. `change` returns null to save nothing.
// The transaction reads the list again, so that a branch added on another device is kept.
async function changeBranches(uid, change) {
    const ref = doc(db, "users", uid);
    return runTransaction(db, async (transaction) => {
        const stored = (await transaction.get(ref)).data()?.branches;
        const next = change(stored?.length ? stored : DEFAULT_BRANCHES);
        // set with merge, so that it also works for an account that has no profile document yet.
        if (next) {transaction.set(ref, { branches: next }, { merge: true });}
        return Boolean(next);
    });
}

function isNameUsed(branches, name) {return branches.some(b => b.name.toLowerCase() === name.toLowerCase());}

// Adds one branch to the list on the server. Returns false if the name is already used.
export function addBranch(name, uid) {
    return changeBranches(uid, branches => isNameUsed(branches, name) ? null : [...branches, { id: crypto.randomUUID(), name }]);
}

// Changes the name of one branch. The ID stays the same. Returns false if a different branch uses the name.
export function renameBranch(id, name, uid) {
    function change(branches) {
        const others = branches.filter(b => b.id !== id);
        if (isNameUsed(others, name)) {return null;}
        return branches.map((b) => {
            if (b.id === id) {return { ...b, name };}
            return b;
        });
    }
    return changeBranches(uid, change);
}

// The Button Layout window's settings (src/grid_layout.js), per account so every device gets them.
export async function saveGridLayout(uid, gridLayout) {
    await updateDoc(doc(db, "users", uid), { gridLayout });
    if (cachedUserProfile) {cachedUserProfile.gridLayout = gridLayout;}
}

// Customer Catalog card shape (row or column), per account so every device and the public page agree.
export async function saveCatalogCardLayout(uid, catalogCardLayout) {
    await updateDoc(doc(db, "users", uid), { catalogCardLayout });
    if (cachedUserProfile) {cachedUserProfile.catalogCardLayout = catalogCardLayout;}
}

export async function fetchCustomers(uid) {
    const q = query(
        collection(db, "customers"),
        where("ownerId", "==", uid),
        orderBy("name", "asc")
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function upsertCustomerByPhone({ name, phone }, uid) {
    const phoneKey = (phone || '').trim();
    if (phoneKey) {
        const q = query(
            collection(db, "customers"),
            where("ownerId", "==", uid),
            where("phone", "==", phoneKey)
        );
        const snapshot = await getDocs(q);
        if (!snapshot.empty) {
            const existing = snapshot.docs[0];
            return { id: existing.id, ...existing.data() };
        }
    }
    const docRef = await addDoc(collection(db, "customers"), {
        ownerId: uid,
        name: (name || '').trim(),
        phone: phoneKey,
        createdAt: serverTimestamp(),
    });
    return { id: docRef.id, name, phone: phoneKey };
}

export async function addStockUpdateHistory(itemId, qtyAdded, previousStock) {
    const ref = collection(db, 'inventory', itemId, 'stockUpdates');
    await addDoc(ref, { qtyAdded, previousStock, branchId: getBranchId(auth.currentUser?.uid), deviceId: getDeviceId(), timestamp: serverTimestamp() });
}

export async function fetchStockHistory(itemId, pageSize, lastDoc = null) {
    let q = query(
        collection(db, 'inventory', itemId, 'stockUpdates'),
        orderBy('timestamp', 'desc'),
        limit(pageSize)
    );
    if (lastDoc) q = query(q, startAfter(lastDoc));
    const snap = await getDocs(q);
    return { docs: snap.docs, records: snap.docs.map(d => ({ id: d.id, ...d.data() })) };
}

// Log an edit to an item's metadata (prices, min stock, supplier, categories,
// theme). `changes` is an array of { field, label, from, to } describing only
// the fields that actually changed. Mirrors addStockUpdateHistory, but for the
// Manage Items modal rather than the stock-update flow.
export async function addMetaUpdateHistory(itemId, changes) {
    const ref = collection(db, 'inventory', itemId, 'metaUpdates');
    await addDoc(ref, { changes, timestamp: serverTimestamp() });
}

export async function fetchMetaHistory(itemId, pageSize, lastDoc = null) {
    let q = query(
        collection(db, 'inventory', itemId, 'metaUpdates'),
        orderBy('timestamp', 'desc'),
        limit(pageSize)
    );
    if (lastDoc) q = query(q, startAfter(lastDoc));
    const snap = await getDocs(q);
    return { docs: snap.docs, records: snap.docs.map(d => ({ id: d.id, ...d.data() })) };
}

// Update editable metadata on an inventory item (prices, supplier, min stock,
// tag color). Stock level is intentionally NOT touched here — that flows through
// the inventory-update modal.
export async function updateItemData(itemId, fields) {
    await updateDoc(doc(db, 'inventory', itemId), {
        ...fields,
        lastUpdated: serverTimestamp(),
    });
}

// Item photos live in Firebase Storage under itemImages/{uid}/, and the item keeps imageUrl (to show) and imagePath (to delete).
// They go through the backend, not the Firebase Storage web SDK: some networks block firebasestorage.googleapis.com,
// which that SDK and its download URLs use. The backend writes through storage.googleapis.com, and imageUrl points there too.
async function postItemImage(path, headers, body) {
    const idToken = await auth.currentUser.getIdToken();
    let response;
    try {response = await fetch(`${SERVER_URL}${path}`, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${idToken}`, ...await appCheckHeaders() }, body });}
    catch {throw new Error('Could not reach the server. Check your connection and try again.');}
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {throw new Error(data.error || `Image request failed with status ${response.status}`);}
    return data;
}

// Returns { imageUrl, imagePath } for the saved file.
export async function uploadItemImage(blob) {
    const { imageUrl, imagePath } = await postItemImage('/api/item-image', { 'Content-Type': blob.type }, blob);
    return { imageUrl, imagePath };
}

// Best effort: a file left behind only costs storage, so a failure is logged instead of failing the save around it.
export async function deleteItemImage(imagePath) {
    if (!imagePath) {return;}
    try {await postItemImage('/api/item-image/delete', { 'Content-Type': 'application/json' }, JSON.stringify({ imagePath }));}
    catch (err) {console.error('Failed to delete item image:', err);}
}

// Deletes run server-side (see server/server.js) because firestore.rules cannot
// see that the Admin PIN was verified. The PIN travels with the request, and the
// order restock now lives in that endpoint's transaction.
async function postAdminDelete(path, body) {
    const idToken = await auth.currentUser.getIdToken();
    let response;
    try {
        response = await fetch(`${SERVER_URL}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}`, ...await appCheckHeaders() },
            body: JSON.stringify(body),
        });
    } catch {
        throw new Error('Could not reach the server. Check your connection and try again.');
    }
    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Delete failed with status ${response.status}`);
    }
}

export async function deleteInventoryItem(itemId, pin) {
    await postAdminDelete('/api/inventory/delete', { itemId, pin });
}

export async function deleteOrder(orderId, pin) {
    await postAdminDelete('/api/orders/delete', { orderId, pin });
}

// Reserves the next auto SKU in a transaction; never below fallbackSeed, so typed SKUs aren't reused.
export async function reserveNextSku(uid, fallbackSeed = 0) {
    const counterRef = doc(db, 'skuCounters', uid);
    const nextSeq = await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(counterRef);
        const stored = snap.exists() ? (Number(snap.data().value) || 0) : 0;
        const current = Math.max(stored, fallbackSeed);
        const next = current + 1;
        transaction.set(counterRef, { value: next, ownerId: uid }, { merge: true });
        return next;
    });
    return `SKU-${String(nextSeq).padStart(5, '0')}`;
}