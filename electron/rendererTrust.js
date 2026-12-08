'use strict';
const { pathToFileURL } = require('url');

function isTrustedRenderer(event, { main, activation, origin, activationPath }) {
  if (!event?.sender || event.sender.isDestroyed?.()) return false;
  const raw = event.senderFrame?.url || event.sender.getURL?.();
  try {
    const url = new URL(raw);
    if (event.sender === main) return url.origin === new URL(origin).origin
      && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (event.sender === activation) return url.href.split('#')[0] === pathToFileURL(activationPath).href;
  } catch (_) {}
  return false;
}
module.exports = { isTrustedRenderer };
