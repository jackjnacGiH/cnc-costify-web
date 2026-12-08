const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname,'../electron/main.js'),'utf8');

function harness(me) {
  const counts = {hide:0,show:0,close:0,activation:0,clear:0,warning:0,checks:0};
  const mainWin = {isDestroyed:()=>false,hide:()=>counts.hide++,show:()=>counts.show++,close:()=>counts.close++};
  let session={token:'original',hardware_id:'test'};
  const context = vm.createContext({mainWin, activationWin:null,
    licenseManager:{validateLicense:()=>({ok:false})},
    webAuth:{me:async()=>{counts.checks++;return me();}}, webSession:{loadSession:()=>session,clearSession:()=>{session=null;counts.clear++;}},
    createActivationWindow:()=>counts.activation++, dialog:{showMessageBox:()=>{counts.warning++;return Promise.resolve();}} });
  const start=source.indexOf('let sessionCheckInFlight');
  const end=source.indexOf('function startWebSessionMonitor',start);
  vm.runInContext(source.slice(start,end),context);
  return {counts,context,setSession:value=>{session=value;}};
}
test('transient session failure retries without destroying unsaved work and recovers same renderer',async()=>{
  let online=false;
  const {counts,context}=harness(()=>online?{ok:true}:{ok:false,transient:true});
  assert.equal(await context.enforceWebsiteBackedSession(),false);
  assert.equal(counts.checks,2); assert.equal(counts.close,0); assert.equal(counts.hide,1);
  online=true;
  assert.equal(await context.enforceWebsiteBackedSession(),true);
  assert.equal(counts.show,1); assert.equal(counts.close,0);
});
test('revoked session is not retried or accepted offline, but renderer data is preserved',async()=>{
  const {counts,context}=harness(()=>({ok:false,revoked:true}));
  assert.equal(await context.enforceWebsiteBackedSession(),false);
  assert.equal(counts.checks,1);assert.equal(counts.clear,1);assert.equal(counts.hide,1);assert.equal(counts.close,0);
});
test('focus and interval share one in-flight session validation',async()=>{
  let resolve;
  const {counts,context}=harness(()=>new Promise(r=>{resolve=r;}));
  const a=context.enforceWebsiteBackedSession(),b=context.enforceWebsiteBackedSession();
  assert.equal(counts.checks,1); resolve({ok:true});
  assert.deepEqual(await Promise.all([a,b]),[true,true]);
});
test('web auth requests have bounded timeouts and explicit revoked/transient distinction',()=>{
  const auth=fs.readFileSync(require('node:path').join(__dirname,'../electron/webAuth.js'),'utf8');
  assert.match(auth,/new AbortController\(\)/);assert.match(auth,/finally \{ clearTimeout\(timer\); \}/);
  assert.match(auth,/status === 401 \|\| status === 403/);
});
test('stale success after sign-out cannot resume the preserved renderer',async()=>{
  let resolve;
  const {counts,context,setSession}=harness(()=>new Promise(r=>{resolve=r;}));
  vm.runInContext('sessionSuspended=true;',context);
  const pending=context.enforceWebsiteBackedSession();setSession(null);resolve({ok:true});
  assert.equal(await pending,false);assert.equal(counts.show,0);assert.equal(counts.close,0);
});
test('stale revoked response cannot clear a newly signed-in session',async()=>{
  let resolve;
  const {counts,context,setSession}=harness(()=>new Promise(r=>{resolve=r;}));
  const pending=context.enforceWebsiteBackedSession();setSession({token:'replacement'});resolve({ok:false,revoked:true});
  assert.equal(await pending,false);assert.equal(counts.clear,0);assert.equal(counts.hide,0);
});
test('dismissed suspension does not reopen Activation on each monitor tick and tray targets activation',async()=>{
  const {counts,context}=harness(()=>({ok:false,revoked:true}));
  vm.runInContext('sessionSuspended=true; activationDismissedWhileSuspended=true;',context);
  await context.enforceWebsiteBackedSession();assert.equal(counts.activation,0);
  assert.match(source,/const target = sessionSuspended \? createActivationWindow\(\)/);
  assert.match(source,/app\.on\('second-instance', focusAuthorizedWindow\)/);
});
