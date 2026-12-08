import { loadJsBarcode } from './lazy_lib';

// Draws a barcode label straight onto a canvas. The preview shows this canvas and Save downloads it.
// Nothing here is measured from the page, so browser zoom, window size and modal animations cannot change the result.

const PIXEL_RATIO = 3;  // PNG pixels per label px
const LINE_HEIGHT = 1.6;
const PHOTO_GAP   = 14;
export const DEFAULT_BACKGROUND = '#d8faff';
const DEFAULT_BORDER = '#b2ecf8';

// Sizes in label px. pad is [top, sides, bottom]. name and price are [font size, gap below].
export const LABEL_SIZES = {
    'sticker-s': { width: 200, minHeight: 0,   pad: [10, 18, 10], name: [13.6, 8],  photo: 80,  price: [12.8, 10] },
    'sticker-m': { width: 300, minHeight: 0,   pad: [10, 18, 10], name: [16, 10],   photo: 110, price: [14.4, 12] },
    'large':     { width: 420, minHeight: 0,   pad: [10, 18, 10], name: [20.8, 14], photo: 160, price: [17.6, 18] },
    'a4':        { width: 480, minHeight: 600, pad: [48, 48, 64], name: [24, 20],   photo: 200, price: [20, 24] },
};

// Splits text into lines no wider than maxWidth. A single word that is too long is cut between characters.
export function wrapText(text, maxWidth, measure) {
    const lines = [];
    let line = '';
    for (const word of text.trim().split(/\s+/)) {
        const joined = line ? `${line} ${word}` : word;
        if (measure(joined) <= maxWidth) {line = joined; continue;}
        if (line) {lines.push(line);}
        line = '';
        for (const char of word) {
            if (line && measure(line + char) > maxWidth) {lines.push(line); line = '';}
            line += char;
        }
    }
    if (line) {lines.push(line);}
    return lines;
}

// Each bar unit is a whole number of PNG pixels, so the bars stay sharp for the scanner. A long SKU gets thinner bars.
function drawBarcode(JsBarcode, sku, maxWidth) {
    const canvas = document.createElement('canvas');
    for (let unit = 2 * PIXEL_RATIO; unit >= 1; unit--) {
        const k = unit / 2;
        JsBarcode(canvas, sku, { width: unit, height: 110 * k, font: 'Menlo, Consolas, monospace', fontSize: 14 * k, textMargin: 2 * k, margin: 5 * k, displayValue: true, background: 'transparent' });
        if (canvas.width <= maxWidth) {break;}
    }
    return canvas;
}

async function buildBarcode(sku, maxWidth) {
    if (!sku) {return { message: 'No SKU, barcode unavailable' };}
    let JsBarcode;
    try {JsBarcode = await loadJsBarcode();}
    catch {return { message: 'Could not load the barcode library. Check your connection.' };}
    try {return { canvas: drawBarcode(JsBarcode, sku, maxWidth) };}
    catch {return { message: 'Invalid SKU for barcode' };}
}

// Canvas text does not wait for a web font, so ask for it first. If it cannot load, the fallback font is measured and drawn instead.
async function loadFont(font, text) {
    try {await document.fonts.load(font, text);}
    catch {/* the fallback font is used */}
}

// photo is a loaded <img>, or null.
export async function renderLabel({ name, price, sku, size, background, photo }) {
    const spec = LABEL_SIZES[size];
    const px = (n) => Math.round(n * PIXEL_RATIO);
    const [padTop, padSide, padBottom] = spec.pad.map(px);
    const width = px(spec.width);
    const maxWidth = width - 2 * padSide;
    const family = getComputedStyle(document.body).fontFamily;
    const fontOf = (weight, fontSize) => `${weight} ${fontSize * PIXEL_RATIO}px ${family}`;
    const nameFont = fontOf(700, spec.name[0]), priceFont = fontOf(600, spec.price[0]);
    const [barcode] = await Promise.all([buildBarcode(sku, maxWidth), loadFont(nameFont, name), loadFont(priceFont, price)]);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    // First list the blocks from top to bottom with their heights, then size the canvas, then draw.
    const blocks = [];
    const addText = (text, font, fontSize, color, gap) => {
        ctx.font = font;
        const lineHeight = px(fontSize * LINE_HEIGHT);
        const lines = wrapText(text, maxWidth, (t) => ctx.measureText(t).width);
        blocks.push({ height: lines.length * lineHeight, gap, draw: (y) => {
            ctx.font = font;
            ctx.fillStyle = color;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            lines.forEach((line, i) => ctx.fillText(line, width / 2, y + (i + 0.5) * lineHeight));
        } });
    };
    const addImage = (image, w, h, gap, radius) => {
        const x = Math.round((width - w) / 2);
        blocks.push({ height: h, gap, draw: (y) => {
            ctx.save();
            if (radius) {ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.clip();}
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(image, x, y, w, h);
            ctx.restore();
        } });
    };

    addText(name, nameFont, spec.name[0], '#111', px(spec.name[1]));
    if (photo) {
        const k = Math.min(1, spec.photo / Math.max(photo.naturalWidth, photo.naturalHeight));
        addImage(photo, px(photo.naturalWidth * k), px(photo.naturalHeight * k), px(PHOTO_GAP), px(6));
    }
    addText(price, priceFont, spec.price[0], '#333', px(spec.price[1]));
    if (barcode.canvas) {
        const k = Math.min(1, maxWidth / barcode.canvas.width);
        addImage(barcode.canvas, Math.round(barcode.canvas.width * k), Math.round(barcode.canvas.height * k), 0, 0);
    }
    else {addText(barcode.message, fontOf(400, 12), 12, '#b91c1c', 0);}

    const contentHeight = blocks.reduce((sum, b) => sum + b.height + b.gap, 0);
    const height = Math.max(px(spec.minHeight), padTop + contentHeight + padBottom);
    canvas.width = width;
    canvas.height = height;

    const line = px(1);
    ctx.beginPath();
    ctx.roundRect(line / 2, line / 2, width - line, height - line, px(8) - line / 2);
    ctx.fillStyle = background;
    ctx.fill();
    ctx.lineWidth = line;
    ctx.strokeStyle = background === DEFAULT_BACKGROUND ? DEFAULT_BORDER : background;
    ctx.stroke();

    let y = padTop + Math.round((height - padTop - padBottom - contentHeight) / 2);
    for (const block of blocks) {block.draw(y); y += block.height + block.gap;}
    return canvas;
}
