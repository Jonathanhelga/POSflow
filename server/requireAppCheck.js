const admin = require('firebase-admin');

// Rejects requests that did not come from this app once APP_CHECK_ENFORCE=1.
// Left off until the web app is registered in the Firebase console and the
// client is sending tokens, so a deploy of this file does not lock anyone out.
function createRequireAppCheck(verifyToken = (token) => admin.appCheck().verifyToken(token), enforce = process.env.APP_CHECK_ENFORCE === '1') {
    return async function requireAppCheck(req, res, next) {
        if (!enforce) return next();
        const token = req.header('X-Firebase-AppCheck');
        if (!token) {
            return res.status(401).json({ error: 'Missing App Check token' });
        }
        try {
            await verifyToken(token);
            next();
        } catch (error) {
            console.error('Failed to verify App Check token:', error);
            res.status(401).json({ error: 'App Check token rejected' });
        }
    };
}

const requireAppCheck = createRequireAppCheck();

module.exports = { requireAppCheck, createRequireAppCheck };
