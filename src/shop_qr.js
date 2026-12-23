// Shop QR modal. The code opens this shop's public catalog. The till already
// knows the signed-in user, so the owner never has to look up that id.

import { toggleModal } from './modal-handler';
import { loadQrCode } from './lazy_lib';
import { getCachedUserProfile } from './firebase';
import { showToast } from './toast';
import { catalogPublicUrl } from './catalog_page';

let ownerUid = null;
let drawId = 0;

function shopLink() {
    return catalogPublicUrl(window.location.origin, ownerUid);
}

function shopLabel() {
    const name = getCachedUserProfile()?.business_name;
    return typeof name === 'string' && name.trim() ? name.trim() : 'Shop catalog';
}

async function drawQr() {
    const id = ++drawId;
    const url = shopLink();
    const link = document.getElementById('sq-link');
    link.textContent = url;
    link.href = url;
    try {
        const QRCode = await loadQrCode();
        if (id !== drawId) return;
        await QRCode.toCanvas(document.getElementById('sq-qr'), url, {
            width: 220,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#1f2937', light: '#ffffff' },
        });
    } catch (error) {
        if (id !== drawId) return;
        console.error('Failed to draw shop QR:', error);
        showToast('Could not draw the QR code', 'error');
    }
}

function openShopQr() {
    const frame = document.getElementById('sq-preview');
    frame.src = `${shopLink()}?preview=${Date.now()}`;
    drawQr();
}

async function copyLink() {
    try {
        await navigator.clipboard.writeText(shopLink());
        showToast('Link copied');
    } catch (error) {
        console.error('Failed to copy catalog link:', error);
        showToast('Could not copy the link', 'error');
    }
}

function downloadQr() {
    const canvas = document.getElementById('sq-qr');
    if (!canvas.width) return;
    const link = document.createElement('a');
    link.download = 'shop-catalog-qr.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('QR downloaded');
}

function printQr() {
    const canvas = document.getElementById('sq-qr');
    if (!canvas.width) return;
    const win = window.open('', '_blank', 'noopener,noreferrer,width=480,height=720');
    if (!win) {
        showToast('Allow pop-ups to print the QR', 'error');
        return;
    }
    const doc = win.document;
    doc.title = shopLabel();
    const style = doc.createElement('style');
    style.textContent =
        'body{margin:0;font-family:sans-serif;text-align:center;padding:2rem}img{width:240px;height:240px}h1{font-size:1.25rem}p{word-break:break-all;font-size:0.9rem;color:#374151}';
    const heading = doc.createElement('h1');
    heading.textContent = shopLabel();
    const img = doc.createElement('img');
    img.alt = 'Catalog QR';
    img.src = canvas.toDataURL('image/png');
    const url = doc.createElement('p');
    url.textContent = shopLink();
    doc.head.appendChild(style);
    doc.body.append(heading, img, url);
    img.addEventListener('load', () => {
        win.focus();
        win.print();
    });
}

export function initShopQr(user) {
    ownerUid = user?.uid ?? null;
    const openBtn = document.getElementById('shop-qr-open');
    if (!openBtn || !ownerUid) return;

    openBtn.addEventListener('click', () => {
        toggleModal('features-modal');
        toggleModal('shop-qr-modal');
        openShopQr();
    });
    document.getElementById('sq-copy').addEventListener('click', copyLink);
    document.getElementById('sq-download').addEventListener('click', downloadQr);
    document.getElementById('sq-print').addEventListener('click', printQr);
}
