import { signInWithToken } from './firebase';
import { appCheckHeaders } from './app_check';
import { showToast } from './toast';
import { serverUrl } from './server_url';
import { getCurrentTheme } from './theme';

const SERVER_URL = serverUrl();
const GOOGLE_CLIENT_ID = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '481588556736-p6r0v972cmfu8om0q8tetg0dku92ujkn.apps.googleusercontent.com').trim();
const GOOGLE_BUTTON_MAX_WIDTH = 400;
// Google draws the iframe 20px wider than the width value.
const GOOGLE_IFRAME_PAD = 20;
const mountedButtons = new Map();
const observedHosts = new Map();
let gisLoader = null;
let themeWatchStarted = false;
let sizeObserver = null;

function loadGoogleIdentity() {
    if (globalThis.google?.accounts?.id) {return Promise.resolve();}
    if (gisLoader) {return gisLoader;}
    gisLoader = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => { gisLoader = null; reject(new Error('Could not load Google sign-in.')); };
        document.head.appendChild(script);
    });
    return gisLoader;
}

async function finishGoogleSignIn(idToken) {
    const response = await fetch(`${SERVER_URL}/api/google-signin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...await appCheckHeaders() },
        body: JSON.stringify({ idToken }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.token) {throw new Error(data.error || 'Google sign-in failed. Please try again.');}
    await signInWithToken(data.token);
}

function googleButtonTheme() {return getCurrentTheme() === 'dark' ? 'outline_dark' : 'outline';}

function googleButtonWidth(host) {
    const hostWidth = host.clientWidth;
    if (hostWidth <= GOOGLE_IFRAME_PAD) {return 0;}
    return Math.min(hostWidth - GOOGLE_IFRAME_PAD, GOOGLE_BUTTON_MAX_WIDTH);
}

function renderGoogleButton(host, text) {
    const width = googleButtonWidth(host);
    const theme = googleButtonTheme();
    const previous = mountedButtons.get(host.id);
    if (!width) {return;}
    if (previous && previous.width === width && previous.theme === theme && host.querySelector('iframe')) {return;}
    host.replaceChildren();
    globalThis.google.accounts.id.renderButton(host, { theme, size: 'large', text, width, locale: 'en' });
    mountedButtons.set(host.id, { text, width, theme });
}

function forgetGoogleButton(hostId) {
    const previous = observedHosts.get(hostId);
    if (previous && sizeObserver) {sizeObserver.unobserve(previous);}
    observedHosts.delete(hostId);
    mountedButtons.delete(hostId);
}

function renderMountedButtons() {
    for (const [hostId, state] of mountedButtons) {
        const host = document.getElementById(hostId);
        if (!host) { forgetGoogleButton(hostId); continue; }
        renderGoogleButton(host, state.text);
    }
}

function watchGoogleButtonTheme() {
    if (themeWatchStarted) {return;}
    themeWatchStarted = true;
    new MutationObserver(renderMountedButtons).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

function watchGoogleButtonSize(hostId, host) {
    if (!sizeObserver) {sizeObserver = new ResizeObserver(renderMountedButtons);}
    const previous = observedHosts.get(hostId);
    if (previous && previous !== host) {sizeObserver.unobserve(previous);}
    observedHosts.set(hostId, host);
    sizeObserver.observe(host);
}

export async function mountGoogleSignIn(hostId, text) {
    const host = document.getElementById(hostId);
    if (!host) {return;}
    try {
        await loadGoogleIdentity();
        globalThis.google.accounts.id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: async (response) => {
                try { await finishGoogleSignIn(response.credential); }
                catch (error) { showToast(error?.message || 'Google sign-in failed. Please try again.', 'error'); }
            },
        });
        mountedButtons.set(hostId, { text, width: 0, theme: '' });
        watchGoogleButtonTheme();
        watchGoogleButtonSize(hostId, host);
        renderGoogleButton(host, text);
    }
    catch (error) {
        showToast(error?.message || 'Could not load Google sign-in.', 'error');
    }
}
