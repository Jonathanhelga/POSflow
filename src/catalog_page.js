// Public catalog at /m/{shopId}. No login, no cart. The server already stripped private fields.

import { applyCrop } from './item_image';
import { formatCurrency, getCurrencySymbol } from './formatCurrency';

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

function soldOutBadge() {
    const badge = document.createElement('span');
    badge.className = 'm-card__soldout';
    badge.textContent = 'Sold out';
    return badge;
}

function renderItem(item, currency, layout) {
    const card = document.createElement('article');
    card.className = layout === 'row' ? 'm-card m-card--row' : 'm-card';

    if (item.imageUrl) {
        const media = document.createElement('div');
        media.className = 'm-card__media';
        const img = document.createElement('img');
        img.className = 'c-cropped-img';
        img.alt = item.name || '';
        img.src = item.imageUrl;
        applyCrop(img, item.imageCrop);
        media.appendChild(img);
        if (item.soldOut) {media.appendChild(soldOutBadge());}
        card.appendChild(media);
    }

    const body = document.createElement('div');
    body.className = 'm-card__body';

    if (!item.imageUrl && item.soldOut) {body.appendChild(soldOutBadge());}

    const name = document.createElement('h2');
    name.className = 'm-card__name';
    name.textContent = item.name || 'Item';
    body.appendChild(name);

    if (item.price != null) {
        const price = document.createElement('p');
        price.className = 'm-card__price';
        price.textContent = `${getCurrencySymbol(currency)} ${formatCurrency(item.price, currency)}`;
        body.appendChild(price);
    }

    if (item.qty != null) {
        const qty = document.createElement('p');
        qty.className = 'm-card__qty';
        qty.textContent = item.unit ? `${item.qty} ${item.unit}` : String(item.qty);
        body.appendChild(qty);
    }

    if (item.description) {
        const desc = document.createElement('p');
        desc.className = 'm-card__desc';
        desc.textContent = item.description;
        body.appendChild(desc);
    }

    card.appendChild(body);
    return card;
}

export function showCatalog(payload) {
    const shop = payload?.shop ?? {};
    const items = Array.isArray(payload?.items) ? payload.items : [];
    const name = shop.name || 'Catalog';
    document.title = name;
    const heading = document.getElementById('m-shop-name');
    heading.textContent = name;

    const list = document.getElementById('m-list');
    list.classList.toggle('m-list--row', shop.cardLayout === 'row');
    if (items.length === 0) {
        setStatus(list, 'Nothing is listed yet.');
        return;
    }
    const frag = document.createDocumentFragment();
    items.forEach((item) => frag.appendChild(renderItem(item, shop.currency || 'IDR', shop.cardLayout)));
    list.replaceChildren(frag);
}

async function loadCatalog(shopId) {
    const list = document.getElementById('m-list');
    const base = String(import.meta.env.VITE_SERVER_URL || '').replace(/\/$/, '');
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

export function startCatalogPage(shopId) {
    document.documentElement.classList.add('is-catalog');
    document.body.classList.add('is-catalog');
    document.body.classList.remove('is-booting');
    const page = document.getElementById('catalog-page');
    page.hidden = false;
    setStatus(document.getElementById('m-list'), 'Loading catalog…');
    loadCatalog(shopId);
}
