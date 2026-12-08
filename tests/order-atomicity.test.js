const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Database=require('better-sqlite3');

function fixture(t) {
  const db=new Database(':memory:');t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT,name TEXT,plan TEXT,plan_expires_at INTEGER);
    CREATE TABLE orders(id INTEGER PRIMARY KEY,user_id INTEGER,plan TEXT,status TEXT,hardware_id TEXT,confirmed_at INTEGER,confirmed_by INTEGER);
    CREATE TABLE licenses(id INTEGER PRIMARY KEY,user_id INTEGER,license_key TEXT,plan TEXT,hardware_id TEXT,valid_from INTEGER,valid_until INTEGER,revoked INTEGER,license_dat_json TEXT,created_at INTEGER);
    INSERT INTO users VALUES(1,'fake@example.test','Test','free',NULL);
    INSERT INTO orders VALUES(1,1,'yearly','pending','fake-hardware',NULL,NULL);`);
  const signer={generateLicenseKey:()=> 'TEST-ONLY', buildAndSign:()=>({fake:true})};
  const module={exports:{}};
  const ctx=vm.createContext({module,require:name=>name==='./feedbackDb'?{getDb:()=>db}:name==='./licenseSigner'?signer:require(name)});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../lib/orderManager.js'),'utf8'),ctx);
  return {db,signer,confirm:module.exports.confirmOrder};
}
test('signer failure rolls back user plan and pending order',(t)=>{
  const {db,signer,confirm}=fixture(t);signer.buildAndSign=()=>{throw new Error('TEST_SIGNER_FAILED');};
  assert.throws(()=>confirm({orderId:1}),/TEST_SIGNER_FAILED/);
  assert.equal(db.prepare('SELECT plan FROM users').get().plan,'free');
  assert.equal(db.prepare('SELECT status FROM orders').get().status,'pending');
  assert.equal(db.prepare('SELECT count(*) n FROM licenses').get().n,0);
});
test('late order update failure rolls back issued license and plan',(t)=>{
  const {db,confirm}=fixture(t);
  db.exec("CREATE TRIGGER reject_confirm BEFORE UPDATE ON orders BEGIN SELECT RAISE(ABORT,'TEST_UPDATE_FAILED'); END;");
  assert.throws(()=>confirm({orderId:1}),/TEST_UPDATE_FAILED/);
  assert.equal(db.prepare('SELECT plan FROM users').get().plan,'free');
  assert.equal(db.prepare('SELECT count(*) n FROM licenses').get().n,0);
});
test('confirmed order is idempotent without duplicate license',(t)=>{
  const {db,confirm}=fixture(t);
  assert.equal(confirm({orderId:1}).ok,true);
  assert.equal(confirm({orderId:1}).alreadyConfirmed,true);
  assert.equal(db.prepare('SELECT count(*) n FROM licenses').get().n,1);
});
