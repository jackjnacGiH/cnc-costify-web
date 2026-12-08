'use strict';

// On-demand public catalogue lookup. No credentials, catalogue database or orders.
const normalize = value => String(value || '').trim().toUpperCase();
const allowed = value => {
  try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'th.misumi-ec.com' && /^\/(en|th)\/vona2\/(result|detail)\//.test(u.pathname); } catch { return false; }
};
function validateSnapshot(data, partNo, qty) {
  if (!data || normalize(data.partNo) !== normalize(partNo)) return null;
  const price = Number(data.price), total = Number(data.total);
  if (data.currency !== 'THB' || data.unit !== 'Piece' || Number(data.qty) !== qty || !(price > 0) || !Number.isFinite(price) || !Number.isFinite(total)) return null;
  if (Math.abs(total - price * qty) > 0.02 || !allowed(data.url)) return null;
  return {status:'matched', partNo:normalize(partNo), qty, price, currency:'THB', sourceUrl:data.url, checkedAt:new Date().toISOString(), priceKind:'standard'};
}
// Functions serialized into an isolated, unprivileged catalogue renderer.
function searchSnapshot(code) {
  const links = [...document.querySelectorAll('a[href]')].filter(a => a.textContent.trim().toUpperCase() === code).map(a => a.href).filter(h => {
    try { const u = new URL(h); return u.hostname === 'th.misumi-ec.com' && /\/vona2\/detail\//.test(u.pathname) && (u.searchParams.get('HissuCode') || '').toUpperCase() === code; } catch { return false; }
  });
  return {links:[...new Set(links)], text:document.body.innerText.slice(0,12000)};
}
function detailSnapshot() {
  const panel = [...document.querySelectorAll('ul[class*="ActionsPanel_cartBox"]')].find(e => e.querySelector('[itemprop="price"]'));
  const offer = panel?.querySelector('[itemprop="offers"]');
  const money = s => { const m = String(s || '').match(/฿\s*([\d,]+(?:\.\d+)?)/); return m ? Number(m[1].replace(/,/g,'')) : null; };
  return {
    partNo:document.querySelector('[class*="SpecPanel_progressInfoText"]')?.textContent.trim(),
    price:money(offer?.textContent), currency:offer?.querySelector('[itemprop="priceCurrency"]')?.getAttribute('content'),
    unit:/\/\s*(?:Piece|ชิ้น)\s*$/.test(offer?.textContent || '') ? 'Piece' : '',
    priceKind:/This is standard price|ราคามาตรฐาน/i.test(panel?.textContent||'')?'standard':'website',
    qty:panel?.querySelector('input[class*="ActionsPanel_quantityField"]')?.value,
    total:money(panel?.querySelector('li[class*="TotalPrice_totalPrice"] dd')?.textContent), url:location.href
  };
}
function setQuantity(qty) {
  const inputs = [...document.querySelectorAll('input[class*="ActionsPanel_quantityField"]')];
  const input = inputs.find(e => e.getBoundingClientRect().width > 0) || inputs[0];
  if (!input) return false;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  setter.call(input, String(qty));
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
  input.dispatchEvent(new FocusEvent('blur',{bubbles:true}));
  input.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));
  return true;
}
async function lookup({BrowserWindow}, payload = {}) {
  const partNo = normalize(payload.partNo), qty = Number(payload.qty);
  if (!partNo || partNo.length > 100 || !/^[A-Z0-9][A-Z0-9 ._+\-/()]*$/.test(partNo) || !Number.isInteger(qty) || qty < 1 || qty > 99999) return {status:'invalid'};
  const win = new BrowserWindow({show:false, webPreferences:{partition:`misumi-lookup-${Date.now()}-${Math.random()}`, nodeIntegration:false, contextIsolation:true, sandbox:true, backgroundThrottling:false}});
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({action:'deny'}));
  wc.session.setPermissionRequestHandler((_w,_p,cb) => cb(false));
  wc.session.on('will-download', event => event.preventDefault());
  wc.on('will-navigate',(event,url) => {if (!allowed(url)) event.preventDefault();});
  const evalFn = (fn,arg) => wc.executeJavaScript(`(${fn.toString()})(${JSON.stringify(arg)})`);
  const deadline = Date.now() + 60000;
  const timer = setTimeout(() => {if (!win.isDestroyed()) win.destroy();},60000);
  const pause = () => new Promise(resolve => setTimeout(resolve,500));
  let found = false;
  try {
    await win.loadURL(`https://th.misumi-ec.com/en/vona2/result/?Keyword=${encodeURIComponent(partNo)}&isReSearch=0`);
    let target;
    while (Date.now() < deadline - 25000) {
      const snapshot = await evalFn(searchSnapshot,partNo);
      if (/Access Denied|don't have permission to access/i.test(snapshot.text)) return {status:'blocked'};
      if (snapshot.links.length > 1) return {status:'ambiguous'};
      if (snapshot.links.length === 1) { target = snapshot.links[0]; break; }
      if (/no results|no matching|did not match any products|0 Items|0 items|not found|ไม่พบสินค้า/i.test(snapshot.text)) return {status:'not_found'};
      await pause();
    }
    if (!target) return {status:'unavailable'};
    if (!allowed(target)) return {status:'unavailable'};
    found = true;
    await win.loadURL(target);
    let quantitySet = false, previous = '', stable = 0;
    while (Date.now() < deadline) {
      if (!quantitySet) { quantitySet = await evalFn(setQuantity,qty); await pause(); continue; }
      const data = await evalFn(detailSnapshot);
      const result = validateSnapshot(data,partNo,qty);
      if (result) {
        const signature = JSON.stringify(data);
        stable = signature === previous ? stable + 1 : 0; previous = signature;
        if (stable >= 2) return result;
      } else { stable = 0; previous = ''; }
      await pause();
    }
    return {status:'no_price'};
  } catch { return {status:found?'no_price':'unavailable'}; }
  finally { clearTimeout(timer); if (!win.isDestroyed()) win.destroy(); }
}
module.exports = {lookup, validateSnapshot, allowed, normalize, searchSnapshot, detailSnapshot, setQuantity};
