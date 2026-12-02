// Wraps a dynamic import() so the library downloads on first use only.
// The promise is cached, so concurrent and later callers share one download.
// A failed download is not cached, so the next call can try again (for example after the network comes back).
export function lazyLib(load) {
    let promise = null;
    return () => {
        if (!promise) {promise = load().catch((err) => {promise = null; throw err;});}
        return promise;
    };
}

export const loadChart = lazyLib(async () => (await import('chart.js/auto')).default);
export const loadJsBarcode = lazyLib(async () => (await import('jsbarcode')).default);
export const loadHtml2canvas = lazyLib(async () => (await import('html2canvas')).default);
