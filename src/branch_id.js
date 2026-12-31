// The branch of this browser, kept for each account. It is 'main' until one is chosen,
// and also when the browser blocks storage, so that the shop can still sell.
export function getBranchId(uid) {
    try {
        return localStorage.getItem(`branchId-${uid}`) || 'main';
    } catch (error) {
        console.warn('Could not read the branch of this device:', error);
        return 'main';
    }
}

// Saves the branch of this browser. False means that the browser blocked the save.
export function setBranchId(uid, branchId) {
    try {
        localStorage.setItem(`branchId-${uid}`, branchId);
        return true;
    } catch (error) {
        console.warn('Could not save the branch of this device:', error);
        return false;
    }
}
