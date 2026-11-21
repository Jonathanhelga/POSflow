const crypto = require('crypto');

// Item photos are uploaded and deleted through this server, never by the browser talking to Storage.
// Some networks block firebasestorage.googleapis.com, the domain the Firebase Storage web SDK and its download URLs use.
// firebase-admin talks to storage.googleapis.com instead, and photos are shown from that domain too.

const MAX_IMAGE_BYTES = 1024 * 1024; // the browser sends at most 512 x 512, far below this
const EXTENSIONS = { 'image/webp': 'webp', 'image/jpeg': 'jpg' };
const FILE_NAME_RE = /^[A-Za-z0-9-]+\.(webp|jpg)$/;

// The image type read from the file's first bytes, or null. The Content-Type header is whatever the client sent, so the bytes decide.
function imageTypeFromBytes(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 12) {return null;}
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {return 'image/jpeg';}
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {return 'image/webp';}
    return null;
}

function newImagePath(uid, type) {return `itemImages/${uid}/${crypto.randomUUID()}.${EXTENSIONS[type]}`;}

// The path only holds [A-Za-z0-9-./], so it needs no URL encoding.
function publicImageUrl(bucketName, imagePath) {return `https://storage.googleapis.com/${bucketName}/${imagePath}`;}

// imagePath on an item is written by the browser, and firebase-admin ignores storage.rules.
// So before the server deletes a file for a user, the path must sit directly inside that user's own folder,
// or one shop could point imagePath at another shop's photo and have the server delete it.
function isOwnedImagePath(imagePath, uid) {
    if (typeof imagePath !== 'string' || typeof uid !== 'string' || !uid) {return false;}
    const prefix = `itemImages/${uid}/`;
    return imagePath.startsWith(prefix) && FILE_NAME_RE.test(imagePath.slice(prefix.length));
}

module.exports = { MAX_IMAGE_BYTES, imageTypeFromBytes, newImagePath, publicImageUrl, isOwnedImagePath };
