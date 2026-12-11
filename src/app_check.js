import { initializeAppCheck, ReCaptchaEnterpriseProvider, getToken } from 'firebase/app-check';

// Null until initAppCheck runs with a site key. Firestore and Auth attach a token
// on their own once this is set. fetch() to the Express API does not, so callers
// add appCheckHeaders() themselves.
let appCheck = null;

// Stays off when VITE_APPCHECK_SITE_KEY is missing, so local and production
// builds keep working before the Firebase console step is done.
export function initAppCheck(app, env = import.meta.env) {
    const siteKey = env.VITE_APPCHECK_SITE_KEY;
    if (!siteKey) {
        appCheck = null;
        return null;
    }
    // Localhost is not a real reCAPTCHA visitor. A debug token lets the console
    // show these requests as valid once that token is registered there.
    if (env.DEV) {
        globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN || true;
    }
    appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(siteKey),
        isTokenAutoRefreshEnabled: true,
    });
    return appCheck;
}

export async function appCheckHeaders() {
    if (!appCheck) return {};
    try {
        const { token } = await getToken(appCheck, false);
        return token ? { 'X-Firebase-AppCheck': token } : {};
    } catch (error) {
        console.warn('App Check token unavailable:', error);
        return {};
    }
}
