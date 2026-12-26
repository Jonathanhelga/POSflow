const { OAuth2Client } = require('google-auth-library');

// Public web client id of the Firebase Google provider. Not a secret.
const DEFAULT_GOOGLE_CLIENT_ID = '481588556736-p6r0v972cmfu8om0q8tetg0dku92ujkn.apps.googleusercontent.com';
const googleClient = new OAuth2Client();

function googleClientId() {return String(process.env.GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID).trim();}

function fail(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

async function readGoogleIdentity(idToken, { verifyIdToken, clientId = googleClientId() } = {}) {
    if (typeof idToken !== 'string' || !idToken.trim()) {throw fail(400, 'A Google sign-in token is required.');}
    const verify = verifyIdToken || ((token) => googleClient.verifyIdToken({ idToken: token, audience: clientId }));
    let payload;
    try {
        const ticket = await verify(idToken.trim());
        payload = ticket.getPayload();
    }
    catch {
        throw fail(401, 'Google sign-in failed. Please try again.');
    }
    if (!payload?.email || payload.email_verified !== true) {throw fail(401, 'Google did not confirm this email address.');}
    return { email: String(payload.email).trim().toLowerCase(), displayName: String(payload.name || '').trim() };
}

async function findOrCreateGoogleUser(auth, { email, displayName }) {
    try { return await auth.getUserByEmail(email); }
    catch (error) { if (error.code !== 'auth/user-not-found') {throw error;} }
    try { return await auth.createUser({ email, emailVerified: true, displayName: displayName || undefined }); }
    catch (error) {
        if (error.code !== 'auth/email-already-exists') {throw error;}
        return await auth.getUserByEmail(email);
    }
}

async function completeGoogleSignIn({ idToken, auth, verifyIdToken, clientId }) {
    const identity = await readGoogleIdentity(idToken, { verifyIdToken, clientId });
    const user = await findOrCreateGoogleUser(auth, identity);
    return { token: await auth.createCustomToken(user.uid), displayName: user.displayName || identity.displayName || '' };
}

module.exports = { DEFAULT_GOOGLE_CLIENT_ID, googleClientId, readGoogleIdentity, findOrCreateGoogleUser, completeGoogleSignIn };
