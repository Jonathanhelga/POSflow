const crypto = require('crypto');
const admin = require('firebase-admin');

function hashPin(pin, salt) {
    return crypto.scryptSync(pin, salt, 64).toString('hex');
}

// `getPinsCollection` is injectable so verify/set/has can be tested without Firebase.
function createAdminPinService(getPinsCollection = () => admin.firestore().collection('adminPins')) {
    async function hasAdminPin(uid) {
        const snap = await getPinsCollection().doc(uid).get();
        return snap.exists;
    }

    async function setAdminPin(uid, pin) {
        const salt = crypto.randomBytes(16).toString('hex');
        const hash = hashPin(pin, salt);
        await getPinsCollection().doc(uid).set({
            hash,
            salt,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
    }

    async function verifyAdminPin(uid, pin) {
        const snap = await getPinsCollection().doc(uid).get();
        if (!snap.exists) return false;

        const { hash, salt } = snap.data();
        const candidate = Buffer.from(hashPin(pin, salt), 'hex');
        const stored = Buffer.from(hash, 'hex');
        if (candidate.length !== stored.length) return false;
        return crypto.timingSafeEqual(candidate, stored);
    }

    return { hasAdminPin, setAdminPin, verifyAdminPin, hashPin };
}

const defaultService = createAdminPinService();

module.exports = {
    hashPin,
    hasAdminPin: defaultService.hasAdminPin,
    setAdminPin: defaultService.setAdminPin,
    verifyAdminPin: defaultService.verifyAdminPin,
    createAdminPinService,
};
