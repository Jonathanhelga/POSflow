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

// The zoom plugin is registered once here, so every chart can pan and zoom when its options turn that on.
export const loadChart = lazyLib(async () => {
    const [{ default: Chart }, { default: zoomPlugin }] = await Promise.all([import('chart.js/auto'), import('chartjs-plugin-zoom')]);
    Chart.register(zoomPlugin);
    return Chart;
});
export const loadJsBarcode = lazyLib(async () => (await import('jsbarcode')).default);
export const loadQrCode = lazyLib(async () => (await import('qrcode')).default);
