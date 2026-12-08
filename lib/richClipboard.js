'use strict';

const MAX_CLIPBOARD_TEXT = 2_000_000;
const MAX_CLIPBOARD_HTML = 20_000_000;
const MAX_CLIPBOARD_PNG = 8 * 1024 * 1024;
const MAX_CLIPBOARD_PIXELS = 8_000_000;

function prepareRichClipboard(payload, nativeImage) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('INVALID_CLIPBOARD_PAYLOAD');
    const { text, html, imageDataUrl } = payload;
    if (typeof text !== 'string' || text.length > MAX_CLIPBOARD_TEXT
        || typeof html !== 'string' || html.length > MAX_CLIPBOARD_HTML) throw new Error('INVALID_CLIPBOARD_TEXT');
    const match = typeof imageDataUrl === 'string' && imageDataUrl.length <= Math.ceil(MAX_CLIPBOARD_PNG * 4 / 3) + 32
        && /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(imageDataUrl);
    if (!match) throw new Error('INVALID_CLIPBOARD_PNG');
    const buffer = Buffer.from(match[1], 'base64');
    if (buffer.length < 24 || buffer.length > MAX_CLIPBOARD_PNG
        || !buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
        || buffer.toString('ascii', 12, 16) !== 'IHDR') throw new Error('INVALID_CLIPBOARD_PNG');
    const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
    if (!width || !height || width > 12000 || height > 12000 || width * height > MAX_CLIPBOARD_PIXELS) throw new Error('CLIPBOARD_IMAGE_TOO_LARGE');
    const image = nativeImage.createFromBuffer(buffer);
    if (image.isEmpty()) throw new Error('EMPTY_CLIPBOARD_PNG');
    return { text, html, image };
}

module.exports = { prepareRichClipboard, MAX_CLIPBOARD_PNG, MAX_CLIPBOARD_PIXELS };
