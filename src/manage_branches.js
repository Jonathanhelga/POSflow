import { auth, fetchBranches, addBranch, renameBranch } from './firebase';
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

// Shows the name box in place of this card. Only one card has a box at a time.
function startRename(branch, card) {
    document.querySelector('.branch-card.is-renaming')?.classList.remove('is-renaming');
    card.classList.add('is-renaming');
    const input = card.querySelector('input');
    input.value = branch.name;
    input.focus();
    input.select();
}

// Saves the new name of one branch, then draws the cards again. The same name only closes the box.
async function saveRename(event, branch, card) {
    event.preventDefault();
    const name = card.querySelector('input').value.trim();
    if (!name) {return;}
    if (name === branch.name) {card.classList.remove('is-renaming'); return;}
    const button = event.target.querySelector('button');
    button.disabled = true;
    try {
        if (!(await renameBranch(branch.id, name, auth.currentUser.uid))) {showToast(`"${name}" already exists.`, 'error'); return;}
        await renderBranches();
        showToast(`Renamed to ${name}.`);
    } catch (error) {
        console.error('Failed to rename the branch:', error);
        showToast('Could not rename the branch.', 'error');
    } finally {
        button.disabled = false;
    }
}

function branchCard(branch, hereId) {
    const card = document.getElementById('tpl-branch-card').content.firstElementChild.cloneNode(true);
    card.querySelector('.branch-card__name').textContent = branch.name;
    card.classList.toggle('is-here', branch.id === hereId);
    card.querySelector('.branch-card__main').addEventListener('click', () => moveHere(branch, card));
    card.querySelector('.branch-card__edit').addEventListener('click', () => startRename(branch, card));
    card.querySelector('form').addEventListener('submit', (event) => saveRename(event, branch, card));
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

// Swaps the "+ Add branch" button and the name box.
function showNameBox(show) {
    const form = document.getElementById('js-branch-add-form');
    document.getElementById('js-branch-add-open').classList.toggle('is-hidden', show);
    form.classList.toggle('is-hidden', !show);
    form.reset();
    if (show) {document.getElementById('js-branch-name').focus();}
}

// Saves the typed name, then draws the cards again.
async function saveNewBranch(event) {
    event.preventDefault();
    const name = document.getElementById('js-branch-name').value.trim();
    if (!name) {return;}
    const button = event.target.querySelector('button');
    button.disabled = true;
    try {
        if (!(await addBranch(name, auth.currentUser.uid))) {showToast(`"${name}" already exists.`, 'error'); return;}
        showNameBox(false);
        await renderBranches();
        showToast(`Added ${name}.`);
    } catch (error) {
        console.error('Failed to add the branch:', error);
        showToast('Could not add the branch.', 'error');
    } finally {
        button.disabled = false;
    }
}

export function initManageBranches() {
    document.getElementById('js-branch-add-open').addEventListener('click', () => showNameBox(true));
    document.getElementById('js-branch-add-form').addEventListener('submit', saveNewBranch);
    document.getElementById('manage-branches-open').addEventListener('click', () => {
        toggleModal('features-modal');
        toggleModal('manage-branches-modal');
        showNameBox(false);
        renderBranches().catch((error) => {
            console.error('Failed to load branches:', error);
            showToast('Could not load the branches.', 'error');
        });
    });
}
