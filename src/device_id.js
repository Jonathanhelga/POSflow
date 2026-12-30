const DEVICE_ID_KEY = 'deviceId';

// A random id for this browser, made at its first sale or stock add and kept for the next ones.
// It returns null instead of throwing, so a browser that blocks storage can still sell.
export function getDeviceId() {
    try {
        let id = localStorage.getItem(DEVICE_ID_KEY);
        if (!id) {
            id = crypto.randomUUID();
            localStorage.setItem(DEVICE_ID_KEY, id);
        }
        return id;
    } catch (error) {
        console.warn('Could not read or save the device id:', error);
        return null;
    }
}
