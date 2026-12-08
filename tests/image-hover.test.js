'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Hover = require('../vendor/cnc-image-hover');
const PNG = 'data:image/png;base64,AAAA';
const JPG = 'data:image/jpeg;base64,BBBB';

class Events {
    constructor() { this.listeners = new Map(); }
    addEventListener(name, handler) {
        if (!this.listeners.has(name)) this.listeners.set(name, new Set());
        this.listeners.get(name).add(handler);
    }
    removeEventListener(name, handler) { this.listeners.get(name)?.delete(handler); }
    dispatch(name, properties = {}) {
        for (const handler of Array.from(this.listeners.get(name) || [])) handler({ target: this, relatedTarget: null, ...properties });
    }
    listenerCount() { return Array.from(this.listeners.values()).reduce((sum, handlers) => sum + handlers.size, 0); }
}
class Element extends Events {
    constructor(tagName, doc) {
        super(); this.tagName = tagName.toUpperCase(); this.ownerDocument = doc;
        this.style = {}; this.attributes = new Map(); this.children = []; this.parentNode = null;
        this.naturalWidth = 400; this.naturalHeight = 200;
        this.rect = { width: 120, height: 100, top: 200, left: 100, right: 220, bottom: 300 };
    }
    get isConnected() { return this === this.ownerDocument.body || Boolean(this.parentNode?.isConnected); }
    get src() { return this.getAttribute('src') || ''; }
    set src(value) { this.setAttribute('src', value); }
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    removeAttribute(name) { this.attributes.delete(name); }
    getBoundingClientRect() { return this.rect; }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    remove() {
        if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this);
        this.parentNode = null;
    }
    contains(target) { return this === target || this.children.some(child => child.contains(target)); }
    closest() { return this.tagName === 'IMG' && this.attributes.has('data-cnc-hover-image') ? this : this.parentNode?.closest() || null; }
}
function harness() {
    const doc = new Events(), win = new Events();
    doc.baseURI = 'http://127.0.0.1:5000/aey'; doc.hidden = false; doc.defaultView = win;
    doc.documentElement = { clientWidth: 1200, clientHeight: 800 };
    doc.createElement = tag => new Element(tag, doc); doc.body = new Element('body', doc);
    win.innerWidth = 1200; win.innerHeight = 800;
    win.getComputedStyle = image => ({ objectFit: 'contain', ...image.computedStyle });
    const observers = [];
    win.MutationObserver = class {
        constructor(callback) { this.callback = callback; this.disconnected = false; observers.push(this); }
        observe() {}
        disconnect() { this.disconnected = true; }
        notify() { if (!this.disconnected) this.callback([]); }
    };
    const image = doc.createElement('img');
    image.setAttribute('data-cnc-hover-image', ''); image.src = PNG; doc.body.appendChild(image);
    const api = Hover.install({ document: doc, window: win, scale: 5 });
    const overlay = () => doc.body.children.find(item => item.attributes.has('data-cnc-hover-overlay'));
    return { doc, win, image, api, overlay, observers };
}

test('preview URL policy accepts cached local images and rejects remote, SVG, script and credentials', () => {
    const base = 'http://127.0.0.1:5000/aey';
    assert.equal(Hover.safeImageUrl(PNG, base), PNG);
    assert.equal(Hover.safeImageUrl('/preview/p.png', base), 'http://127.0.0.1:5000/preview/p.png');
    assert.equal(Hover.safeImageUrl('blob:http://127.0.0.1:5000/abc', base), 'blob:http://127.0.0.1:5000/abc');
    for (const value of ['https://evil.example/x.jpg', '//evil.example/x.jpg', 'blob:https://evil.example/id', 'javascript:alert(1)', 'file:///C:/private.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'http://u:p@127.0.0.1:5000/p.png', 'http://127.0.0.1:5000/\nsecret.png']) {
        assert.equal(Hover.safeImageUrl(value, base), '', value);
    }
});

test('contain geometry uses painted image rather than padded thumbnail frame', () => {
    const image = { naturalWidth: 400, naturalHeight: 200, getBoundingClientRect: () => ({ width: 150, height: 96 }) };
    const box = Hover.paintedBox(image, { objectFit: 'contain', paddingLeft: '4px', paddingRight: '4px', paddingTop: '4px', paddingBottom: '4px', borderLeftWidth: '1px', borderRightWidth: '1px', borderTopWidth: '1px', borderBottomWidth: '1px' });
    assert.equal(box.width, 140); assert.equal(box.height, 70);
    assert.equal(Hover.paintedBox({ ...image, naturalWidth: 0 }, {}), null);
});

test('overlay is exactly five times painted width and height when viewport allows it', () => {
    const box = { width: 120, height: 60, rect: { top: 200, left: 100, right: 220, height: 100 } };
    const layout = Hover.previewLayout(box, { width: 1200, height: 800 }, 5);
    assert.equal(layout.width, 600); assert.equal(layout.height, 300); assert.equal(layout.scale, 5);
    assert.equal(layout.left, 232);
});

test('edge placement and small viewports stay visible without stretching image aspect', () => {
    const box = { width: 140, height: 90, rect: { top: 450, left: 320, right: 460, height: 90 } };
    const layout = Hover.previewLayout(box, { width: 480, height: 550 }, 5);
    assert.ok(layout.width <= 464 + 1e-9 && layout.height <= 534 + 1e-9);
    assert.ok(layout.left >= 8 && layout.top >= 8);
    assert.ok(layout.left + layout.width <= 472 + 1e-9);
    assert.ok(layout.top + layout.height <= 542 + 1e-9);
    assert.ok(Math.abs(layout.width / layout.height - 140 / 90) < 1e-12);
});

test('one delegated installation creates no per-row listeners and dispose removes all listeners', () => {
    const h = harness();
    assert.equal(Hover.install({ document: h.doc, window: h.win }), h.api);
    assert.equal(h.image.listenerCount(), 0);
    assert.equal(h.doc.listenerCount(), 9); assert.equal(h.win.listenerCount(), 4);
    h.api.dispose(); h.api.dispose();
    assert.equal(h.doc.listenerCount(), 0); assert.equal(h.win.listenerCount(), 0);
    assert.equal(h.observers[0].disconnected, true);
    assert.notEqual(Hover.install({ document: h.doc, window: h.win }), h.api);
});

test('hover creates a fixed, noninteractive body overlay and mouseout restores the unchanged thumbnail', () => {
    const h = harness(), oldRect = { ...h.image.rect };
    h.doc.dispatch('mouseover', { target: h.image });
    const overlay = h.overlay(), preview = overlay.children[0];
    assert.equal(overlay.parentNode, h.doc.body);
    assert.match(overlay.style.cssText, /position:fixed;pointer-events:none/);
    assert.equal(overlay.style.width, '600px'); assert.equal(overlay.style.height, '300px');
    assert.equal(preview.src, PNG); assert.equal(overlay.getAttribute('aria-hidden'), 'true');
    h.doc.dispatch('mouseout', { target: h.image });
    assert.equal(h.overlay(), undefined); assert.equal(preview.src, '');
    assert.deepEqual(h.image.rect, oldRect); assert.equal(h.image.src, PNG);
});

test('keyboard focus provides the same preview and Escape or focusout closes it', () => {
    const h = harness();
    h.doc.dispatch('focusin', { target: h.image }); assert.ok(h.overlay());
    h.doc.dispatch('keydown', { key: 'Escape' }); assert.equal(h.overlay(), undefined);
    h.doc.dispatch('focusin', { target: h.image });
    h.doc.dispatch('focusout', { target: h.image }); assert.equal(h.overlay(), undefined);
});

test('scroll, window blur, resize, pagehide and visibility changes close floating previews', () => {
    const h = harness();
    for (const [owner, event] of [[h.doc, 'scroll'], [h.win, 'blur'], [h.win, 'resize'], [h.win, 'pagehide'], [h.doc, 'visibilitychange']]) {
        h.api.show(h.image); assert.ok(h.overlay()); owner.dispatch(event); assert.equal(h.overlay(), undefined, event);
    }
    h.doc.hidden = true; assert.equal(h.api.show(h.image), false);
});

test('removing a row dismisses preview and releases the old image source', () => {
    const h = harness(); h.api.show(h.image);
    const preview = h.overlay().children[0]; h.image.remove(); h.observers[0].notify();
    assert.equal(h.overlay(), undefined); assert.equal(preview.src, '');
});

test('a retained image source change updates the existing overlay without stale copies', () => {
    const h = harness(); h.api.show(h.image); const oldOverlay = h.overlay();
    h.image.src = JPG; h.observers[0].notify();
    assert.equal(h.overlay(), oldOverlay); assert.equal(h.overlay().children[0].src, JPG);
    h.image.src = 'https://evil.example/new.png'; h.observers[0].notify();
    assert.equal(h.overlay(), undefined);
});

test('cached higher-resolution image is reused and image failures release the overlay', () => {
    const h = harness(); h.image.setAttribute('data-cnc-hover-src', JPG); h.api.show(h.image);
    assert.equal(h.overlay().children[0].src, JPG);
    h.overlay().children[0].dispatch('error'); assert.equal(h.overlay(), undefined);
    h.api.show(h.image); h.doc.dispatch('error', { target: h.image }); assert.equal(h.overlay(), undefined);
});

test('dispose during a preview cannot leave image bytes or revive after an old load event', () => {
    const h = harness(); h.api.show(h.image); const preview = h.overlay().children[0];
    h.api.dispose(); h.doc.dispatch('load', { target: h.image });
    assert.equal(h.overlay(), undefined); assert.equal(preview.src, ''); assert.equal(h.api.show(h.image), false);
});

test('an image finishing its first load while hovered appears, but a departed image does not', () => {
    const h = harness(); h.image.naturalWidth = 0;
    h.doc.dispatch('mouseover', { target: h.image }); assert.equal(h.overlay(), undefined);
    h.image.naturalWidth = 400; h.doc.dispatch('load', { target: h.image }); assert.ok(h.overlay());
    h.doc.dispatch('mouseout', { target: h.image });
    h.doc.dispatch('load', { target: h.image }); assert.equal(h.overlay(), undefined);
});

test('CSS app zoom preserves five-times viewport size and does not scale the floating overlay twice', () => {
    const h = harness();
    h.win.getComputedStyle = element => element === h.doc.body ? { zoom: '.9' }
        : element === h.doc.documentElement ? { zoom: '1' }
        : { objectFit: 'contain', width: '150px', height: '96px', boxSizing: 'border-box', paddingLeft: '4px', paddingRight: '4px', paddingTop: '4px', paddingBottom: '4px', borderLeftWidth: '1px', borderRightWidth: '1px', borderTopWidth: '1px', borderBottomWidth: '1px' };
    h.image.rect = { width: 135, height: 86.4, top: 180, left: 90, right: 225, bottom: 266.4 };
    h.api.show(h.image);
    assert.equal(h.overlay().style.width, '630px'); assert.equal(h.overlay().style.height, '315px');
    assert.equal(h.overlay().style.zoom, String(1 / .9));
    h.win.dispatch('storage', { key: 'uiZoomScale' }); assert.equal(h.overlay(), undefined);
});

test('PDF/JPG opts result thumbnails into shared hover without altering normal or Excel dimensions', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'PDF_JPG_Costify.html'), 'utf8');
    assert.match(source, /<script src="\/vendor\/cnc-image-hover\.js"><\/script>/);
    assert.match(source, /const imageHover = window\.CncImageHover\?\.install\(\{ scale: 5 \}\);\s*return \(\) => imageHover\?\.dispose\(\);/);
    const thumbnail = source.match(/<img src=\{previewSrc\}[^>]+\/>/)?.[0] || '';
    assert.match(thumbnail, /data-cnc-hover-image="" tabIndex=\{0\}/);
    assert.match(thumbnail, /mt-2 h-24 w-full/);
    assert.doesNotMatch(thumbnail, /onMouse(?:Enter|Leave)|transform|scale-\[/);
    assert.equal((source.match(/data-cnc-hover-image=/g) || []).length, 1);
});
