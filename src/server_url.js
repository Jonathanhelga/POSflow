// In dev, opening the app at the Network address still has to call the API on
// that same machine. localhost from a phone is the phone, not this Mac.

export function serverUrl(env = import.meta.env, location = globalThis.location) {
    const configured = String(env?.VITE_SERVER_URL || '').trim().replace(/\/$/, '');
    if (!env?.DEV || !location?.hostname) return configured;
    const host = location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return configured;
    let port = '3000';
    try {
        port = new URL(configured).port || '3000';
    } catch {
        // The configured value is not a URL. Keep the usual dev port.
    }
    return `http://${host}:${port}`;
}
