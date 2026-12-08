'use strict';
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.CncImageHover = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    const instances = new WeakMap();
    const selector = 'img[data-cnc-hover-image]';

    // Never turn a local preview into an arbitrary remote request or an SVG.
    function safeImageUrl(value, baseUrl) {
        const raw = String(value || '').trim();
        if (!raw || /[\u0000-\u001f\u007f]/.test(raw)) return '';
        if (/^data:image\/(?:png|jpe?g|webp|gif|bmp|avif);base64,[a-z0-9+/=\s]+$/i.test(raw)) return raw;
        try {
            const base = new URL(baseUrl);
            const parsed = new URL(raw, base);
            if (parsed.username || parsed.password) return '';
            if (parsed.protocol === 'blob:') return parsed.origin === base.origin ? parsed.href : '';
            return /^(?:https?:)$/.test(parsed.protocol) && parsed.origin === base.origin ? parsed.href : '';
        } catch (_) { return ''; }
    }

    function paintedBox(image, style) {
        const rect = image.getBoundingClientRect();
        const px = key => Math.max(0, Number.parseFloat(style?.[key]) || 0);
        const horizontal = px('paddingLeft') + px('paddingRight') + px('borderLeftWidth') + px('borderRightWidth');
        const vertical = px('paddingTop') + px('paddingBottom') + px('borderTopWidth') + px('borderBottomWidth');
        const layoutWidth = px('width') > 0 ? px('width') + (style?.boxSizing === 'border-box' ? 0 : horizontal) : image.offsetWidth;
        const layoutHeight = px('height') > 0 ? px('height') + (style?.boxSizing === 'border-box' ? 0 : vertical) : image.offsetHeight;
        const scaleX = rect.width / (layoutWidth || rect.width), scaleY = rect.height / (layoutHeight || rect.height);
        const width = Math.max(0, rect.width - horizontal * scaleX);
        const height = Math.max(0, rect.height - vertical * scaleY);
        const naturalWidth = Number(image.naturalWidth), naturalHeight = Number(image.naturalHeight);
        if (!(width > 0 && height > 0 && naturalWidth > 0 && naturalHeight > 0)) return null;
        const fit = style?.objectFit || 'fill';
        if (fit !== 'contain' && fit !== 'scale-down') return { width, height, rect };
        const ratio = Math.min(width / naturalWidth, height / naturalHeight, fit === 'scale-down' ? 1 : Infinity);
        return { width: naturalWidth * ratio, height: naturalHeight * ratio, rect };
    }

    function previewLayout(box, viewport, requestedScale) {
        const margin = 8, gap = 12;
        const availableWidth = Math.max(1, viewport.width - margin * 2);
        const availableHeight = Math.max(1, viewport.height - margin * 2);
        const scale = Math.min(Math.max(1, Number(requestedScale) || 5), availableWidth / box.width, availableHeight / box.height);
        const width = box.width * scale, height = box.height * scale;
        const right = box.rect.right + gap;
        const left = box.rect.left - gap - width;
        let x = right + width <= viewport.width - margin ? right
            : left >= margin ? left : (viewport.width - width) / 2;
        let y = box.rect.top + box.rect.height / 2 - height / 2;
        x = Math.max(margin, Math.min(x, viewport.width - margin - width));
        y = Math.max(margin, Math.min(y, viewport.height - margin - height));
        return { width, height, left: x, top: y, scale };
    }

    function install(options) {
        const doc = options?.document || (typeof document !== 'undefined' ? document : null);
        const win = options?.window || doc?.defaultView;
        if (!doc || !win || !doc.body) return null;
        if (instances.has(doc)) return instances.get(doc);
        const scale = Math.max(1, Math.min(10, Number(options?.scale) || 5));
        const listeners = [];
        let active = null, overlay = null, preview = null, source = '', mode = '', disposed = false;

        function listen(target, name, handler, options) {
            target.addEventListener(name, handler, options);
            listeners.push(() => target.removeEventListener(name, handler, options));
        }
        function hide() {
            active = null; source = ''; mode = '';
            if (preview) preview.removeAttribute('src');
            if (overlay) overlay.remove();
            overlay = null; preview = null;
        }
        function eligible(target) {
            const image = target?.closest?.(selector);
            return image?.isConnected && image.ownerDocument === doc ? image : null;
        }
        function show(image, nextMode) {
            if (disposed || !eligible(image) || doc.hidden) { hide(); return false; }
            const nextSource = safeImageUrl(image.getAttribute('data-cnc-hover-src') || image.getAttribute('src') || image.currentSrc, doc.baseURI);
            if (!nextSource) { hide(); return false; }
            const box = paintedBox(image, win.getComputedStyle(image));
            if (!box) {
                // A PDF preview may finish loading while the pointer is still
                // over it. Retain only that live target until load/error/leave.
                hide(); active = image; mode = nextMode || 'pointer'; return false;
            }
            active = image; mode = nextMode || mode || 'pointer';
            const layout = previewLayout(box, {
                width: win.innerWidth || doc.documentElement.clientWidth,
                height: win.innerHeight || doc.documentElement.clientHeight,
            }, scale);
            if (!overlay) {
                overlay = doc.createElement('div');
                overlay.setAttribute('data-cnc-hover-overlay', '');
                overlay.setAttribute('aria-hidden', 'true');
                overlay.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483000;background:#fff;border:1px solid #94a3b8;border-radius:8px;box-shadow:0 12px 36px #0f172a40;overflow:hidden;box-sizing:content-box;';
                preview = doc.createElement('img');
                preview.alt = '';
                preview.style.cssText = 'display:block;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;box-sizing:border-box;object-fit:contain;pointer-events:none;';
                preview.addEventListener('error', hide);
                overlay.appendChild(preview);
                doc.body.appendChild(overlay);
            }
            Object.assign(overlay.style, {
                width: `${layout.width}px`, height: `${layout.height}px`,
                left: `${layout.left}px`, top: `${layout.top}px`,
            });
            // The app supports CSS body zoom. Coordinates above are already in
            // viewport pixels; cancel inherited zoom on the overlay, not the row.
            const inheritedZoom = [doc.body, doc.documentElement].reduce((value, element) => {
                const zoom = Number.parseFloat(win.getComputedStyle(element)?.zoom);
                return value * (zoom > 0 ? zoom : 1);
            }, 1);
            overlay.style.zoom = String(1 / inheritedZoom);
            if (nextSource !== source) { source = nextSource; preview.src = source; }
            return true;
        }
        listen(doc, 'mouseover', event => {
            const image = eligible(event.target);
            if (image && !image.contains(event.relatedTarget)) show(image, 'pointer');
        });
        listen(doc, 'mouseout', event => {
            if (mode === 'pointer' && active && event.target === active && !active.contains(event.relatedTarget)) hide();
        });
        listen(doc, 'focusin', event => { const image = eligible(event.target); if (image) show(image, 'focus'); });
        listen(doc, 'focusout', event => { if (active && event.target === active && !active.contains(event.relatedTarget)) hide(); });
        listen(doc, 'keydown', event => { if (event.key === 'Escape') hide(); });
        listen(doc, 'scroll', hide, { capture: true, passive: true });
        listen(doc, 'visibilitychange', hide);
        listen(doc, 'load', event => { if (event.target === active) show(active, mode); }, true);
        listen(doc, 'error', event => { if (event.target === active) hide(); }, true);
        listen(win, 'blur', hide);
        listen(win, 'resize', hide, { passive: true });
        listen(win, 'pagehide', hide);
        listen(win, 'storage', event => { if (event.key === 'uiZoomScale') hide(); });
        const observer = typeof win.MutationObserver === 'function' ? new win.MutationObserver(() => {
            if (!active) return;
            if (!eligible(active)) { hide(); return; }
            const next = safeImageUrl(active.getAttribute('data-cnc-hover-src') || active.getAttribute('src') || active.currentSrc, doc.baseURI);
            if (next !== source) show(active, mode);
        }) : null;
        observer?.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'data-cnc-hover-src', 'data-cnc-hover-image'] });
        const api = Object.freeze({
            hide,
            show: image => show(image, 'focus'),
            dispose() {
                if (disposed) return;
                disposed = true; hide(); observer?.disconnect();
                listeners.splice(0).forEach(remove => remove());
                instances.delete(doc);
            },
        });
        instances.set(doc, api);
        return api;
    }
    return Object.freeze({ install, safeImageUrl, paintedBox, previewLayout });
}));
