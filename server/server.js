const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { sendOTP } = require('./emailServices');
const { hasAdminPin, setAdminPin, verifyAdminPin } = require('./adminPinService');
const { linesToRestock } = require('./orderRestock');
const { MAX_IMAGE_BYTES, imageTypeFromBytes, newImagePath, publicImageUrl, isOwnedImagePath } = require('./itemImage');

// Same bucket as storageBucket in src/firebase.js.
const STORAGE_BUCKET = 'minipos-d9d92.firebasestorage.app';

const keyPath = path.join(__dirname, 'serviceAccountKey.json');
if (fs.existsSync(keyPath)) {
    admin.initializeApp({ credential: admin.credential.cert(require(keyPath)) });
} else {
    admin.initializeApp();
}
const db = admin.firestore();
const otpsCol = db.collection('otps');
const imageBucket = admin.storage().bucket(STORAGE_BUCKET);

const app = express();
const port = process.env.PORT || 3000;

const rateLimit = require('express-rate-limit')
const sendOtpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5,                    // 5 OTP requests per IP per window
    message: { error: "Too many OTP requests from this IP. Please try again in 15 minutes." },
    standardHeaders: true,     // adds RateLimit-* headers so clients can see their quota
    legacyHeaders: false,      // disables the old X-RateLimit-* headers
});

const verifyOtpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10,                   // 10 verification attempts per IP per window
    message: { error: "Too many verification attempts. Please try again in 15 minutes." },
    standardHeaders: true,
    legacyHeaders: false,
});

const adminPinLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10,                   // only failed set/verify attempts count toward this
    skipSuccessfulRequests: true,
    message: { error: "Too many PIN attempts. Please try again in 15 minutes." },
    standardHeaders: true,
    legacyHeaders: false,
});

const adminDeleteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,                       // only wrong-PIN attempts count toward this
    skipSuccessfulRequests: true,
    message: { error: "Too many wrong PIN attempts. Please try again in 15 minutes." },
    standardHeaders: true,
    legacyHeaders: false,
});

const adminPinStatusLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 60,                   // 60 status checks per IP per window
    standardHeaders: true,
    legacyHeaders: false,
});

// Generous: called once per checkout so the transaction can validate promo
// expiry against server time instead of a possibly-wrong device clock.
const serverTimeLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,  // 5 minutes
    max: 120,                  // 120 requests per IP per window
    standardHeaders: true,
    legacyHeaders: false,
});

// Only the app's own frontends may call these endpoints from a browser.
const allowedOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map(origin => origin.trim())
    : [
        'https://minipos-d9d92.web.app',
        'https://minipos-d9d92.firebaseapp.com',
        'http://localhost:5173',
    ];

app.use(cors({ origin: allowedOrigins, methods: ['POST', 'GET'] }));
app.use(express.json());
// below, it adds the real caller's IP not the google frontend server IP 
app.set('trust proxy', 1);


const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_RE = /^\d{6}$/; // matches the otp-generator config in emailServices.js (6 digits only)
const PIN_RE = /^\d{4}$/;
const MIN_PASSWORD_LENGTH = 8; // same rule as the sign-up form in src/auth-handler.js

// Verifies the caller's Firebase ID token and attaches the resulting uid to req.
// Used for endpoints that act on a specific account (admin PIN) so a client can
// never act on behalf of a uid it doesn't hold a valid session for.
async function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!idToken) { return res.status(401).json({ error: "Missing authorization token" }); }
    try {
        const decoded = await admin.auth().verifyIdToken(idToken);
        req.uid = decoded.uid;
        next();
    } catch (error) {
        console.error("Failed to verify ID token:", error);
        res.status(401).json({ error: "Invalid or expired session" });
    }
}

app.post('/api/send-otp', sendOtpLimiter, async (req, res) => {
    const { email } = req.body;
    if (!email || !EMAIL_RE.test(String(email).trim())) {
        return res.status(400).json({ error: "A valid email address is required" });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    try {
        const otp = await sendOTP(normalizedEmail);
        await otpsCol.doc(normalizedEmail).set({
            email: normalizedEmail,
            otp,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + OTP_TTL_MS)
        });
        res.status(200).json({ message: "OTP sent successfully" });
    } catch (error) {
        console.error("Failed to send OTP:", error);
        res.status(500).json({ error: "Failed to send verification email" });
    }
});

app.post('/api/verify-otp', verifyOtpLimiter, async (req, res) => {
    const { email, otp, password } = req.body;
    if (!email || !EMAIL_RE.test(String(email).trim())) {
        return res.status(400).json({ error: "A valid email address is required" });
    }
    if (!otp || !OTP_RE.test(String(otp).trim())) {
        return res.status(400).json({ error: "A valid 6-digit code is required" });
    }
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
    }

    const normalizedEmail = String(email).trim().toLowerCase();

    const docRef = otpsCol.doc(normalizedEmail);

    try {
        const snap = await docRef.get();

        if (!snap.exists) { return res.status(400).json({ error: "No code was requested for this email" }); }

        const record = snap.data();
// like accounts:signUp, which step 4 turns off
        if (record.expiresAt.toMillis() < Date.now()) {
            await docRef.delete();
            return res.status(400).json({ error: "Code has expired. Please request a new one." });
        }
        if (String(otp) !== String(record.otp)) {
            return res.status(400).json({ error: "Incorrect code" });
        }

        // The account is created here and nowhere else, so a correct OTP is the
        // only way to get one. Client-side sign-up is disabled in the Firebase console.
        const user = await admin.auth().createUser({ email: normalizedEmail, password, emailVerified: true });
        let token;
        try {
            token = await admin.auth().createCustomToken(user.uid);
        } catch (error) {
            await admin.auth().deleteUser(user.uid); // the browser could never sign in to it
            throw error;
        }

        await docRef.delete(); // one-time use, consumed only once the account exists
        res.status(200).json({ token });
    } catch (error) {
        if (error.code === 'auth/email-already-exists') {
            return res.status(409).json({ error: "An account with this email already exists." });
        }
        console.error("Failed to verify OTP:", error);
        res.status(500).json({ error: "Failed to verify code" });
    }
});

// Admin PIN is verified/stored entirely server-side (in the adminPins collection,
// which firestore.rules denies to all client access, same as /otps) so the client
// never holds a hash it could brute-force offline in a devtools console.
app.post('/api/admin-pin/status', adminPinStatusLimiter, requireAuth, async (req, res) => {
    try {
        res.status(200).json({ hasPin: await hasAdminPin(req.uid) });
    } catch (error) {
        console.error("Failed to check admin PIN status:", error);
        res.status(500).json({ error: "Failed to check PIN status" });
    }
});

app.post('/api/admin-pin/set', adminPinLimiter, requireAuth, async (req, res) => {
    const { pin, currentPin } = req.body;
    if (!pin || !PIN_RE.test(String(pin))) {
        return res.status(400).json({ error: "PIN must be exactly 4 digits" });
    }
    try {
        if (await hasAdminPin(req.uid)) {
            if (!currentPin || !PIN_RE.test(String(currentPin))) {
                return res.status(401).json({ error: "Incorrect Admin PIN" });
            }
            if (!await verifyAdminPin(req.uid, String(currentPin))) {
                return res.status(401).json({ error: "Incorrect Admin PIN" });
            }
        }
        await setAdminPin(req.uid, String(pin));
        res.status(200).json({ message: "PIN saved" });
    } catch (error) {
        console.error("Failed to save admin PIN:", error);
        res.status(500).json({ error: "Failed to save PIN" });
    }
});

app.post('/api/admin-pin/verify', adminPinLimiter, requireAuth, async (req, res) => {
    const { pin } = req.body;
    if (!pin || !PIN_RE.test(String(pin))) {
        return res.status(400).json({ error: "PIN must be exactly 4 digits" });
    }
    try {
        const ok = await verifyAdminPin(req.uid, String(pin));
        if (!ok) { return res.status(401).json({ error: "Incorrect Admin PIN" }); }
        res.status(200).json({ message: "PIN verified" });
    } catch (error) {
        console.error("Failed to verify admin PIN:", error);
        res.status(500).json({ error: "Failed to verify PIN" });
    }
});

// Lets the client validate promo expiry against a clock it can't tamper with,
// instead of trusting its own (possibly wrong) device time.
app.get('/api/server-time', serverTimeLimiter, (_req, res) => {
    res.status(200).json({ now: Date.now() });
});

// Item photos (see server/itemImage.js for why they go through the server).
// Counted per account, not per IP, so one busy shop cannot use up the limit for a shared network.
const itemImageLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 120,
    keyGenerator: (req) => req.uid,
    message: { error: "Too many image changes. Please try again in 15 minutes." },
    standardHeaders: true,
    legacyHeaders: false,
});

// Body: the raw image bytes the browser produced in prepareItemImage (src/item_image.js).
// Only this file is made public, by its random name; the bucket stays private and cannot be listed.
app.post('/api/item-image', requireAuth, itemImageLimiter, express.raw({ type: ['image/webp', 'image/jpeg'], limit: MAX_IMAGE_BYTES }), async (req, res) => {
    const type = imageTypeFromBytes(req.body);
    if (!type) { return res.status(400).json({ error: "Upload a WebP or JPEG image" }); }
    const imagePath = newImagePath(req.uid, type);
    try {
        // Every upload gets a new name, so browsers can cache it for good.
        await imageBucket.file(imagePath).save(req.body, { resumable: false, public: true, contentType: type, metadata: { cacheControl: 'public, max-age=31536000, immutable' } });
        res.status(201).json({ imagePath, imageUrl: publicImageUrl(STORAGE_BUCKET, imagePath) });
    } catch (error) {
        console.error("Failed to save item image:", error);
        res.status(500).json({ error: "Failed to save image" });
    }
});

app.post('/api/item-image/delete', requireAuth, itemImageLimiter, async (req, res) => {
    const { imagePath } = req.body ?? {};
    if (!isOwnedImagePath(imagePath, req.uid)) { return res.status(400).json({ error: "Not one of your images" }); }
    try {
        await imageBucket.file(imagePath).delete({ ignoreNotFound: true });
        res.status(200).json({ message: "Image deleted" });
    } catch (error) {
        console.error("Failed to delete item image:", error);
        res.status(500).json({ error: "Failed to delete image" });
    }
});

app.post('/api/inventory/delete', adminDeleteLimiter, requireAuth, async (req, res) => {
    const { itemId, pin} = req.body;
    if(!itemId || typeof itemId !== 'string'){ return res.status(400).json({ error: "An item id is required" }); }
    if (!pin || !PIN_RE.test(String(pin))) { return res.status(400).json({ error: "PIN must be exactly 4 digits" }); }
    try {
        if(!await verifyAdminPin(req.uid, String(pin))){ return res.status(401).json({ error: "Incorrect Admin PIN" }); }
        const ref = db.collection('inventory').doc(itemId);
        const snap = await ref.get();
        if(!snap.exists || snap.data().ownerId !== req.uid){ return res.status(404).json({ error: "Item not found" }); }
        
        const { imagePath } = snap.data();
        await db.recursiveDelete(ref);

        // Best effort: the item is already gone, and a leftover photo only costs storage.
        if (isOwnedImagePath(imagePath, req.uid)) {
            try {await imageBucket.file(imagePath).delete({ ignoreNotFound: true });}
            catch (err) {console.error("Failed to delete item image:", err);}
        }
        res.status(200).json({ message: "Item deleted" });
    } catch (error) {
        console.error("Failed to delete inventory item:", error);
        res.status(500).json({ error: "Failed to delete item" });
    }
});

app.post('/api/orders/delete', adminDeleteLimiter, requireAuth, async (req, res) => {
    const { orderId, pin } = req.body;
    if (!orderId || typeof orderId !== 'string') {
        return res.status(400).json({ error: "An order id is required" });
    }
    if (!pin || !PIN_RE.test(String(pin))) {
        return res.status(400).json({ error: "PIN must be exactly 4 digits" });
    }
    try {
        if (!await verifyAdminPin(req.uid, String(pin))) {
            return res.status(401).json({ error: "Incorrect Admin PIN" });
        }

        const orderRef = db.collection('orders').doc(orderId);

        const deleted = await db.runTransaction(async (transaction) => {
            const orderSnap = await transaction.get(orderRef);
            if (!orderSnap.exists || orderSnap.data().ownerId !== req.uid) return false;

            const items = orderSnap.data().items ?? [];
            const inventoryRefs = items.map(item => db.collection('inventory').doc(item.id));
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
            linesToRestock(items).forEach(i => {
                if (!inventorySnaps[i].exists) return;
                const currentStock = Number(inventorySnaps[i].data().stockLevel) || 0;
                transaction.update(inventoryRefs[i], {
                    stockLevel: Number((currentStock + items[i].quantity).toFixed(3)),
                    lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
                });
            });
            return true;
        });

        if (!deleted) return res.status(404).json({ error: "Order not found" });
        res.status(200).json({ message: "Order deleted" });
    } catch (error) {
        console.error("Failed to delete order:", error);
        res.status(500).json({ error: "Failed to delete order" });
    }
});

app.listen(port, () => console.log(`Backend Server running on port ${port}`));
