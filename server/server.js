const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { sendOTP } = require('./emailServices');
const { hasAdminPin, setAdminPin, verifyAdminPin } = require('./adminPinService');
const { requireAuth } = require('./requireAuth');
const { requireAppCheck } = require('./requireAppCheck');
const { deleteInventoryItem, deleteOrder } = require('./adminDeletes');
const { MAX_IMAGE_BYTES, imageTypeFromBytes, newImagePath, publicImageUrl, isOwnedImagePath } = require('./itemImage');
const { isCatalogShopId, publicCatalogItem, publicCatalogShop } = require('./catalogPublic');
const { isAllowedOrigin } = require('./corsOrigins');
const { completeGoogleSignIn } = require('./googleSignIn');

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

const googleSignInLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: "Too many Google sign-in attempts. Please try again in 15 minutes." },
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

// Phones open this with no login. One shop's customers can share a network, so the cap stays loose.
const catalogLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    message: { error: "Too many catalog requests. Please try again in a minute." },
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

// Local dev only: allow the page when it is opened as localhost, 127.0.0.1, or
// this Mac's network address. Cloud Run always sets K_SERVICE, so the deployed
// API stays on the list above.
const allowPrivateDev = !process.env.K_SERVICE && !process.env.CORS_ORIGINS;

app.use(cors({
    origin(origin, callback) {
        callback(null, isAllowedOrigin(origin, allowedOrigins, allowPrivateDev));
    },
    methods: ['POST', 'GET'],
}));
app.use(express.json());
// below, it adds the real caller's IP not the google frontend server IP 
app.set('trust proxy', 1);


const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_RE = /^\d{6}$/; // matches the otp-generator config in emailServices.js (6 digits only)
const PIN_RE = /^\d{4}$/;
const MIN_PASSWORD_LENGTH = 8; // same rule as the sign-up form in src/auth-handler.js

app.post('/api/send-otp', sendOtpLimiter, requireAppCheck, async (req, res) => {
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

app.post('/api/verify-otp', verifyOtpLimiter, requireAppCheck, async (req, res) => {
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

        // Email accounts are created here after a correct OTP. Google accounts are created in /api/google-signin.
        // Client-side sign-up stays disabled in the Firebase console.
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

app.post('/api/google-signin', googleSignInLimiter, requireAppCheck, async (req, res) => {
    try {
        const result = await completeGoogleSignIn({ idToken: req.body?.idToken, auth: admin.auth() });
        res.status(200).json(result);
    } catch (error) {
        if (error.status) { return res.status(error.status).json({ error: error.message }); }
        console.error("Failed to sign in with Google:", error);
        res.status(500).json({ error: "Failed to sign in with Google" });
    }
});

// Admin PIN is verified/stored entirely server-side (in the adminPins collection,
// which firestore.rules denies to all client access, same as /otps) so the client
// never holds a hash it could brute-force offline in a devtools console.
app.post('/api/admin-pin/status', adminPinStatusLimiter, requireAppCheck, requireAuth, async (req, res) => {
    try {
        res.status(200).json({ hasPin: await hasAdminPin(req.uid) });
    } catch (error) {
        console.error("Failed to check admin PIN status:", error);
        res.status(500).json({ error: "Failed to check PIN status" });
    }
});

app.post('/api/admin-pin/set', adminPinLimiter, requireAppCheck, requireAuth, async (req, res) => {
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

app.post('/api/admin-pin/verify', adminPinLimiter, requireAppCheck, requireAuth, async (req, res) => {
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
app.get('/api/server-time', serverTimeLimiter, requireAppCheck, (_req, res) => {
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
app.post('/api/item-image', requireAppCheck, requireAuth, itemImageLimiter, express.raw({ type: ['image/webp', 'image/jpeg'], limit: MAX_IMAGE_BYTES }), async (req, res) => {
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

app.post('/api/item-image/delete', requireAppCheck, requireAuth, itemImageLimiter, async (req, res) => {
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

app.post('/api/inventory/delete', adminDeleteLimiter, requireAppCheck, requireAuth, async (req, res) => {
    try {
        const result = await deleteInventoryItem({
            uid: req.uid,
            itemId: req.body?.itemId,
            pin: req.body?.pin,
            db,
            verifyAdminPin,
            imageBucket,
        });
        res.status(result.status).json(result.body);
    } catch (error) {
        console.error("Failed to delete inventory item:", error);
        res.status(500).json({ error: "Failed to delete item" });
    }
});

app.post('/api/orders/delete', adminDeleteLimiter, requireAppCheck, requireAuth, async (req, res) => {
    try {
        const result = await deleteOrder({
            uid: req.uid,
            orderId: req.body?.orderId,
            pin: req.body?.pin,
            db,
            verifyAdminPin,
        });
        res.status(result.status).json(result.body);
    } catch (error) {
        console.error("Failed to delete order:", error);
        res.status(500).json({ error: "Failed to delete order" });
    }
});

// No auth and no App Check: the customer's phone has neither. The shop id is the one printed in the QR.
app.get('/api/catalog/:shopId', catalogLimiter, async (req, res) => {
    const shopId = req.params.shopId;
    if (!isCatalogShopId(shopId)) {
        return res.status(400).json({ error: "Invalid shop id" });
    }
    try {
        const userSnap = await db.collection('users').doc(shopId).get();
        if (!userSnap.exists) {
            return res.status(404).json({ error: "Shop not found" });
        }
        const itemsSnap = await db.collection('inventory')
            .where('ownerId', '==', shopId)
            .where('public.listed', '==', true)
            .orderBy('itemName')
            .get();
        const items = [];
        itemsSnap.forEach((docSnap) => {
            const item = publicCatalogItem(docSnap.id, docSnap.data());
            if (item) {items.push(item);}
        });
        res.status(200).json({ shop: publicCatalogShop(userSnap.data()), items });
    } catch (error) {
        console.error("Failed to load catalog:", error);
        res.status(500).json({ error: "Failed to load catalog" });
    }
});

app.listen(port, () => console.log(`Backend Server running on port ${port}`));
