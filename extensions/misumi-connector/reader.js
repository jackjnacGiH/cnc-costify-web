'use strict';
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