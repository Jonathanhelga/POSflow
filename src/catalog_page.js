// Public catalog at /m/{shopId}. No login, no cart. The server already stripped private fields.

import { applyCrop } from './item_image';
import { formatCurrency, getCurrencySymbol } from './formatCurrency';
import { serverUrl } from './server_url';
import { itemInitial } from './catalog_public';

const SEARCH_MIN_ITEMS = 8; // a catalog this small is read faster than it is searched
const SHOP_PATH_RE = /^\/m\/([A-Za-z0-9]{20,128})\/?$/;

export function catalogShopId(pathname) {
    const match = SHOP_PATH_RE.exec(String(pathname ?? ''));
    return match ? match[1] : null;
}

export function catalogPublicUrl(origin, shopId) {
    const base = String(origin ?? '').replace(/\/$/, '');
    return `${base}/m/${shopId}`;
}

function setStatus(list, text) {
    list.replaceChildren();
    const message = document.createElement('p');
    message.className = 'm-status';
    message.textContent = text;
    list.appendChild(message);
}

function textLine(tag, className, text) {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
}

// Category names used by these items, A to Z.
export function catalogCategories(items) {
    const names = new Set(items.flatMap((item) => item.categories ?? []));
    return [...names].sort((a, b) => a.localeCompare(b));
}

// An empty query or category does not filter.
export function filterCatalog(items, { query = '', category = '' } = {}) {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
        if (category && !(item.categories ?? []).includes(category)) return false;
        return !q || [item.name, item.description].some((text) => (text ?? '').toLowerCase().includes(q));
    });
}

function renderMedia(item) {
    const media = document.createElement('div');
    media.className = 'm-card__media';
    const initial = textLine('span', 'm-card__initial', itemInitial(item.name));
    initial.setAttribute('aria-hidden', 'true');
    if (!item.imageUrl) {
        media.appendChild(initial);
        return media;
    }
    const img = document.createElement('img');
    img.className = 'c-cropped-img';
    img.alt = item.name || '';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.replaceWith(initial), { once: true });
    img.src = item.imageUrl;
    applyCrop(img, item.imageCrop);
    media.appendChild(img);
    return media;
}

// The grid cuts the text to two lines, and a tap opens it. Rows have room for all of it.
function renderDescription(text, layout) {
    if (layout === 'row') return textLine('p', 'm-card__desc', text);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'm-card__desc m-card__desc--clamped';
    button.setAttribute('aria-expanded', 'false');
    button.appendChild(textLine('span', 'm-card__desc-text', text));
    button.addEventListener('click', () => button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true')));
    return button;
}

// A description that already fits has nothing to open, so its button is turned off.
function updateDescriptionButtons() {
    document.querySelectorAll('#m-list .m-card__desc--clamped[aria-expanded="false"]').forEach((button) => {
        const text = button.firstElementChild;
        button.disabled = text.scrollHeight <= text.clientHeight + 1;
    });
}

function renderItem(item, currency, layout) {
    const card = document.createElement('article');
    card.className = 'm-card';
    card.classList.toggle('m-card--row', layout === 'row');
    card.classList.toggle('m-card--soldout', item.soldOut === true);
    card.appendChild(renderMedia(item));

    const body = document.createElement('div');
    body.className = 'm-card__body';
    body.appendChild(textLine('h2', 'm-card__name', item.name || 'Item'));
    if (item.price != null) body.appendChild(textLine('p', 'm-card__price', `${getCurrencySymbol(currency)} ${formatCurrency(item.price, currency)}`));
    if (item.soldOut) body.appendChild(textLine('p', 'm-card__soldout', 'Sold out'));
    if (item.qty != null) body.appendChild(textLine('p', 'm-card__qty', item.unit ? `${item.qty} ${item.unit}` : String(item.qty)));
    if (item.description) body.appendChild(renderDescription(item.description, layout));
    card.appendChild(body);
    return card;
}

function renderChips(container, categories, onChoose) {
    const chips = ['', ...categories].map((category) => {
        const chip = textLine('button', 'm-chip', category || 'All');
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(category === ''));
        chip.addEventListener('click', () => {
            chips.forEach((other) => other.setAttribute('aria-pressed', String(other === chip)));
            onChoose(category);
        });
        return chip;
    });
    container.replaceChildren(...chips);
}

export function showCatalog(payload) {
    const shop = payload?.shop ?? {};
    const items = Array.isArray(payload?.items) ? payload.items : [];
    const name = shop.name || 'Catalog';
    document.title = name;
    document.getElementById('m-shop-name').textContent = name;
    document.getElementById('catalog-page').classList.toggle('m-page--row', shop.cardLayout === 'row');

    const list = document.getElementById('m-list');
    if (items.length === 0) {
        setStatus(list, 'Nothing is listed yet.');
        return;
    }

    // Each card is built once, so filtering does not load its photo again.
    const cards = new Map(items.map((item) => [item, renderItem(item, shop.currency || 'IDR', shop.cardLayout)]));
    const count = document.getElementById('m-count');
    const tools = document.getElementById('m-tools');
    const search = document.getElementById('m-search');
    const chips = document.getElementById('m-chips');
    const categories = catalogCategories(items);
    const filter = { query: '', category: '' };

    function draw() {
        const visible = filterCatalog(items, filter);
        count.textContent = `${visible.length} ${visible.length === 1 ? 'item' : 'items'}`;
        if (visible.length === 0) {setStatus(list, 'No items found.');}
        else {list.replaceChildren(...visible.map((item) => cards.get(item)));}
        updateDescriptionButtons();
    }

    // New results start at the top of the list, also when the customer had scrolled down.
    function applyFilter(change) {
        Object.assign(filter, change);
        draw();
        const listTop = tools.previousElementSibling.offsetTop + tools.previousElementSibling.offsetHeight;
        if (window.scrollY > listTop) window.scrollTo(0, listTop);
    }

    search.hidden = items.length <= SEARCH_MIN_ITEMS;
    chips.hidden = categories.length < 2;
    tools.hidden = search.hidden && chips.hidden;
    search.addEventListener('input', () => applyFilter({ query: search.value }));
    renderChips(chips, categories, (category) => applyFilter({ category }));
    draw();
    new ResizeObserver(updateDescriptionButtons).observe(list);
}

async function loadCatalog(shopId) {
    const list = document.getElementById('m-list');
    const base = serverUrl();
    if (!base) {
        setStatus(list, 'This catalog is not available right now.');
        return;
    }
    try {
        const response = await fetch(`${base}/api/catalog/${shopId}`);
        if (response.status === 404) {
            setStatus(list, 'This shop catalog is not available.');
            return;
        }
        if (!response.ok) {
            setStatus(list, 'Could not load this catalog.');
            return;
        }
        showCatalog(await response.json());
    } catch (error) {
        console.error('Failed to load catalog:', error);
        setStatus(list, 'Could not load this catalog. Check your connection.');
    }
}

export async function startCatalogPage(shopId) {
    document.documentElement.classList.add('is-catalog');
    document.body.classList.add('is-catalog');
    try {
        await loadCatalog(shopId);
    } finally {
        const page = document.getElementById('catalog-page');
        page.hidden = false;
        document.body.classList.remove('is-booting');
    }
}
