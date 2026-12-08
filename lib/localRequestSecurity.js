'use strict';

// Local APIs can read files and spend the owner's AI credits. A loopback
// socket alone is insufficient: browsers and a reverse proxy can reach it.
function isTrustedLocalRequest(req, port = 5000) {
    const address = String(req.socket?.remoteAddress || '').replace(/^::ffff:/i, '');
    if (!['127.0.0.1', '::1'].includes(address)) return false;
    const headers = req.headers || {};
    if (Object.keys(headers).some(name => {
        const lower = name.toLowerCase();
        return lower === 'forwarded' || lower === 'x-real-ip' || lower.startsWith('x-forwarded-');
    })) return false;
    const trustedOrigin = value => {
        try {
            const url = new URL(value);
            return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
                && url.port === String(port) && !url.username && !url.password;
        } catch (_) { return false; }
    };
    if (!trustedOrigin(`http://${headers.host || ''}`)) return false;
    if (headers.origin && !trustedOrigin(headers.origin)) return false;
    if (headers.referer && !trustedOrigin(headers.referer)) return false;
    if (headers['sec-fetch-site'] === 'cross-site') return false;
    return true;
}

module.exports = { isTrustedLocalRequest };
