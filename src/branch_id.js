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
