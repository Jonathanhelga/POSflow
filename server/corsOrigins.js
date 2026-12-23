// Which browser pages may call this API.
// A missing origin is a non-browser client (curl, the server itself).
// Private-network pages are allowed only when the caller passes allowPrivateDev,
// which server.js turns off on Cloud Run, so the deployed API keeps its explicit list.

function isPrivateDevHost(hostname) {
    if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
    if (!match) return false;
    const parts = match.slice(1).map(Number);
    if (parts.some((part) => part > 255)) return false;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
}

function isAllowedOrigin(origin, allowedOrigins, allowPrivateDev) {
    if (!origin) return true;
    if (allowedOrigins.includes(origin)) return true;
    if (!allowPrivateDev) return false;
    try {
        const url = new URL(origin);
        return url.protocol === 'http:' && isPrivateDevHost(url.hostname);
    } catch {
        return false;
    }
}

module.exports = { isAllowedOrigin };
