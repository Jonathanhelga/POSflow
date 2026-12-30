import { auth, fetchBranches } from './firebase';
import { getBranchId } from './branch_id';
import { toggleModal } from './modal-handler';
import { showToast } from './toast';

function branchCard(branch, hereId) {
    const card = document.getElementById('tpl-branch-card').content.firstElementChild.cloneNode(true);
    card.querySelector('.branch-card__name').textContent = branch.name;
    card.classList.toggle('is-here', branch.id === hereId);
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
