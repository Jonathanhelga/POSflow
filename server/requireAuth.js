const admin = require('firebase-admin');

// Verifies the caller's Firebase ID token and attaches the resulting uid to req.
// Used for endpoints that act on a specific account so a client can never act
// on behalf of a uid it doesn't hold a valid session for.
// `verifyIdToken` is injectable so tests can cover the boundary without Firebase.
function createRequireAuth(verifyIdToken = (token) => admin.auth().verifyIdToken(token)) {
    return async function requireAuth(req, res, next) {
        const authHeader = req.headers.authorization || '';
        const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (!idToken) {
            return res.status(401).json({ error: 'Missing authorization token' });
        }
        try {
            const decoded = await verifyIdToken(idToken);
            req.uid = decoded.uid;
            next();
        } catch (error) {
            console.error('Failed to verify ID token:', error);
            res.status(401).json({ error: 'Invalid or expired session' });
        }
    };
}

const requireAuth = createRequireAuth();

module.exports = { requireAuth, createRequireAuth };
