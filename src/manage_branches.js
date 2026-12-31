import { auth, fetchBranches } from './firebase';
import { getBranchId, setBranchId } from './branch_id';
import { toggleModal } from './modal-handler';
import { showToast } from './toast';

// Saves the tapped branch for this browser and moves the green booth to its card.
function moveHere(branch, card) {
    if (card.classList.contains('is-here')) {return;}
    if (!setBranchId(auth.currentUser.uid, branch.id)) {showToast('Could not save the branch.', 'error'); return;}
    document.querySelector('.branch-card.is-here')?.classList.remove('is-here');
    card.classList.add('is-here');
    showToast(`This device is now in ${branch.name}.`);
}

function branchCard(branch, hereId) {
    const card = document.getElementById('tpl-branch-card').content.firstElementChild.cloneNode(true);
    card.querySelector('.branch-card__name').textContent = branch.name;
    card.classList.toggle('is-here', branch.id === hereId);
    card.querySelector('.branch-card__main').addEventListener('click', () => moveHere(branch, card));
    return card;
}

async function renderBranches() {
    const uid = auth.currentUser.uid;
    const branches = await fetchBranches(uid);
    const hereId = getBranchId(uid);
    // The "Add branch" card is already in the list. It goes back in as the last card.
    const addCard = document.getElementById('js-branch-add-card');
    document.getElementById('js-branch-list').replaceChildren(...branches.map((branch) => branchCard(branch, hereId)), addCard);
}

export function initManageBranches() {
    document.getElementById('manage-branches-open').addEventListener('click', () => {
        toggleModal('features-modal');
        toggleModal('manage-branches-modal');
        renderBranches().catch((error) => {
            console.error('Failed to load branches:', error);
            showToast('Could not load the branches.', 'error');
        });
    });
}
