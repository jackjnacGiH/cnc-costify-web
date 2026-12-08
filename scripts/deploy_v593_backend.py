"""Scoped V5.93 VPS release; never uploads credentials or desktop dependencies."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import sys
import time

import paramiko

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / "output" / "v593-backend-release-state.json"
REMOTE = "/opt/cnc-costify/backend"
RUNTIME_PACKAGES = (
    "axios", "bcryptjs", "better-sqlite3", "cookie", "exceljs", "express",
    "jsonwebtoken", "multer", "nodemailer", "pdfjs-dist",
)
CODE_FILES = (
    "server.js", "lib/aiProviderRouting.js", "lib/localRequestSecurity.js",
    "lib/mainExcelExport.js", "lib/misumiQuoteConnector.js",
    "lib/orderManager.js", "lib/licenseSigner.js", "electron/licenseManager.js",
)
UNCHANGED_FILES = ("lib/authDb.js", "lib/desktopLink.js", "lib/email.js", "lib/feedbackDb.js")
PROTECTED_FILES = (".env", "api_config.json", "CNC Costify AI/config/api_config.json")


def connect():
    client = paramiko.SSHClient()
    client.load_system_host_keys()
    known_hosts = Path.home() / ".ssh" / "known_hosts"
    if known_hosts.exists():
        client.load_host_keys(str(known_hosts))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    key = paramiko.Ed25519Key.from_private_key_file(str(Path.home() / ".ssh" / "cnc_vps"))
    client.connect("72.62.254.216", username="root", pkey=key,
                   allow_agent=False, look_for_keys=False, timeout=30)
    return client


def run(client, command, timeout=180, allow_failure=False):
    _, out, err = client.exec_command(command, timeout=timeout)
    stdout = out.read().decode("utf-8", "replace")
    stderr = err.read().decode("utf-8", "replace")
    status = out.channel.recv_exit_status()
    if status and not allow_failure:
        raise RuntimeError(f"Remote command failed ({status}): {stderr[-2000:]}")
    return status, stdout, stderr


def remote_python(client, source):
    return json.loads(run(client, "python3 -c " + shlex.quote(source))[1])


def digest_bytes(data):
    return hashlib.sha256(data).hexdigest()


def read_digest(sftp, path):
    try:
        with sftp.open(path, "rb") as file:
            return digest_bytes(file.read())
    except FileNotFoundError:
        return None


def save_state(state):
    STATE.parent.mkdir(exist_ok=True)
    STATE.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")


def mkdirs(sftp, directory):
    parts = directory.strip("/").split("/")
    current = ""
    for part in parts:
        current += "/" + part
        try:
            sftp.stat(current)
        except FileNotFoundError:
            sftp.mkdir(current, mode=0o700)


def stage(client):
    if STATE.exists():
        existing = json.loads(STATE.read_text(encoding="utf-8"))
        if existing.get("staged"):
            print(json.dumps({"alreadyStaged": True, "stage": existing["stage"]}))
            return
    suffix = time.strftime("%Y%m%d-%H%M%S")
    stage_dir = f"/opt/cnc-costify/releases/v593-backend-{suffix}"
    backup_dir = f"/opt/cnc-costify/backups/v593-backend-{suffix}"
    sftp = client.open_sftp()
    protected = {file: read_digest(sftp, f"{REMOTE}/{file}") for file in PROTECTED_FILES}
    for file in UNCHANGED_FILES:
        expected = digest_bytes((ROOT / file).read_bytes())
        assert read_digest(sftp, f"{REMOTE}/{file}") == expected, f"Unexpected drift: {file}"
    old_package = json.loads(sftp.open(f"{REMOTE}/package.json").read().decode())
    local_package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))
    package = {key: value for key, value in old_package.items() if key not in ("dependencies", "devDependencies", "overrides", "engines")}
    package["version"] = "5.93.0"
    package["main"] = "server.js"
    package["engines"] = {"node": ">=22.13.0"}
    package["dependencies"] = {name: lock["packages"][f"node_modules/{name}"]["version"] for name in RUNTIME_PACKAGES}
    package["overrides"] = {"exceljs": {"uuid": local_package["overrides"]["exceljs"]["uuid"]}}
    mkdirs(sftp, stage_dir)
    files = list(CODE_FILES + UNCHANGED_FILES) + [
        str(file.relative_to(ROOT)).replace("\\", "/")
        for file in (ROOT / "vendor" / "pdfjs").rglob("*") if file.is_file()
    ]
    for file in files:
        mkdirs(sftp, f"{stage_dir}/{file.rsplit('/', 1)[0]}" if "/" in file else stage_dir)
        sftp.put(str(ROOT / file), f"{stage_dir}/{file}")
    mkdirs(sftp, f"{stage_dir}/tests")
    sftp.put(str(ROOT / "tests" / "order-atomicity.test.js"), f"{stage_dir}/tests/order-atomicity.test.js")
    with sftp.open(f"{stage_dir}/package.json", "w") as file:
        file.write(json.dumps(package, indent=2) + "\n")
    sftp.close()
    _, output, _ = run(client, f"cd {shlex.quote(stage_dir)} && npm install --omit=dev --no-audit --no-fund", timeout=240)
    print(output[-2000:])
    state = {"stage": stage_dir, "backup": backup_dir, "protected": protected,
             "dependencies": package["dependencies"], "files": files,
             "deployedFiles": list(CODE_FILES) + [file for file in files if file.startswith("vendor/pdfjs/")],
             "sourceHashes": {file: digest_bytes((ROOT / file).read_bytes()) for file in files}}
    save_state(state)
    smoke(client, state)
    status, output, _ = run(client, f"cd {shlex.quote(stage_dir)} && npm audit --omit=dev --json", allow_failure=True)
    audit = json.loads(output)
    state["audit"] = audit.get("metadata", {}).get("vulnerabilities", {})
    assert state["audit"].get("total", 0) == 0, f"Staged runtime audit: {state['audit']}"
    state["staged"] = True
    save_state(state)
    print(json.dumps({"staged": True, "stage": stage_dir, "dependencies": state["dependencies"], "audit": state["audit"]}))


def smoke(client, state):
    stage_dir = state["stage"]
    runtime = r'''
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os=require('node:os'); const path=require('node:path');
const Database = require('better-sqlite3');
const db = new Database(':memory:'); db.exec('CREATE TABLE probe(value INTEGER); INSERT INTO probe VALUES(593)');
assert.equal(db.prepare('SELECT value FROM probe').get().value,593); db.close();
const home=fs.mkdtempSync(path.join(os.tmpdir(),'cnc-v593-backend-smoke-'));
process.env.HOME=home; process.env.LOCALAPPDATA=home; delete process.env.PROGRAMDATA;
delete process.env.APPDATA; process.env.SKIP_FLASK='1'; process.env.PORT='51293';
process.env.JWT_SECRET='V593-ISOLATED-NO-LIVE-AUTH';
for(const key of Object.keys(process.env)) if(/API_KEY|SMTP_|LICENSE_PRIVATE|SHARED_/.test(key)) delete process.env[key];
const store = require('./lib/feedbackDb').getDb();
assert.equal(store.pragma('quick_check',{simple:true}),'ok');
const { PLAN_AMOUNT_THB, PLAN_VALIDITY_DAYS } = require('./lib/orderManager');
assert.deepEqual(PLAN_AMOUNT_THB,{monthly:890,yearly:8900,lifetime:53400});
assert.deepEqual(PLAN_VALIDITY_DAYS,{monthly:30,yearly:455,lifetime:36500});
const routing=require('./lib/aiProviderRouting');
const selected=routing.createProviderSnapshot({provider:'openai',openai:{api_key:'test-only-never-called',model:'saved-test-model'},gemini:{api_key:'fake'}},{});
assert.equal(selected.provider,'openai'); assert.equal(selected.model,'saved-test-model');
const {isTrustedLocalRequest}=require('./lib/localRequestSecurity');
assert.equal(isTrustedLocalRequest({socket:{remoteAddress:'127.0.0.1'},headers:{host:'api.cnccostify.cloud','x-forwarded-for':'1.2.3.4'}},51293),false);
const ExcelJS=require('exceljs'); const {parseMisumiQuoteBuffer}=require('./lib/misumiQuoteConnector');
(async()=>{
const wb=new ExcelJS.Workbook();const sheet=wb.addWorksheet('Quote');sheet.addRow(['Part No.','Quantity','Unit Price','Net Amount']);sheet.addRow(['C-BMSB10-15',2,58,116]);
const parsed=await parseMisumiQuoteBuffer(Buffer.from(await wb.xlsx.writeBuffer()),'quote.xlsx');
assert.equal(parsed.rows[0].qty,2);assert.equal(parsed.rows[0].unitPrice,58);assert.equal(parsed.rows[0].total,116);
const {pathToFileURL}=require('node:url');const pdfDir=path.join(process.cwd(),'vendor','pdfjs');
const pdf=await import(pathToFileURL(path.join(pdfDir,'pdf.mjs')).href);
assert.equal(pdf.version,'6.4.299');
const items=[['MISUMI TEST QUOTATION',40,780],['2 EA',315,690],['58.00',373,690],['116.00',435,690],['WY13-20',42,676],['3 EA',315,650],['254.14',373,650],['762.42',435,650],['MPBP8-12',42,636]];
const stream=items.map(([text,x,y])=>'BT /F1 10 Tf 1 0 0 1 '+x+' '+y+' Tm ('+text+') Tj ET').join('\n');
const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
let pdfText='%PDF-1.4\n';const offsets=[];
objects.forEach((object,index)=>{offsets.push(Buffer.byteLength(pdfText));pdfText+=(index+1)+' 0 obj\n'+object+'\nendobj\n';});
const xref=Buffer.byteLength(pdfText);
pdfText+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
const pdfQuote=await parseMisumiQuoteBuffer(Buffer.from(pdfText),'synthetic-misumi.pdf');
assert.equal(pdfQuote.rows.length,2);assert.equal(pdfQuote.rows[0].qty,2);assert.equal(pdfQuote.rows[0].unitPrice,58);assert.equal(pdfQuote.rows[0].total,116);
require('./server');
const request=(url,headers={})=>new Promise((resolve,reject)=>{
require('node:http').get({hostname:'127.0.0.1',port:51293,path:url,headers},res=>{
let text='';res.on('data',x=>text+=x).on('end',()=>resolve({status:res.statusCode,text}));}).on('error',reject);});
await new Promise(r=>setTimeout(r,120));
assert.equal((await request('/api/auth/me')).status,401);
assert.equal((await request('/api/account/quota')).status,401);
for(const url of ['/api/config/ai','/api/hardware_id','/api/license/status']){
const denied=await request(url,{host:'api.cnccostify.cloud','x-forwarded-for':'1.2.3.4'});
assert.equal(denied.status,403,url);assert.equal(JSON.parse(denied.text).error,'LOCAL_ONLY');}
for(const url of ['/server.js','/.env','/package.json']) assert.equal((await request(url)).status,404,url);
console.log(JSON.stringify({smoke:'passed',sqlite:593,pdfjs:pdf.version,pdfQuoteRows:pdfQuote.rows.length,quoteRows:parsed.rows.length,pricePolicy:'unchanged',auth:401,localOnly:403}));
store.close(); fs.rmSync(home,{recursive:true,force:true}); process.exit(0);
})().catch(e=>{console.error(e.message);process.exit(1)});
'''
    _, output, _ = run(client, f"cd {shlex.quote(stage_dir)} && env -i PATH=/usr/bin:/bin NODE_ENV=test node -e {shlex.quote(runtime)}", timeout=90)
    print(output[-1800:])
    _, output, _ = run(client, f"cd {shlex.quote(stage_dir)} && env -i PATH=/usr/bin:/bin node --test tests/order-atomicity.test.js", timeout=60)
    print(output[-1500:])
    state["smoke"] = "passed"
    save_state(state)


def verify_live(client, state):
    expected_hashes={file:state.get('deployedHashes',state['sourceHashes'])[file] for file in state['deployedFiles']}
    expected_hashes.update({file:state['sourceHashes'][file] for file in UNCHANGED_FILES})
    checks=f'''
import hashlib,os,json
base={REMOTE!r}; expected={expected_hashes!r};protected={state['protected']!r}
for name,digest in expected.items():
    assert hashlib.sha256(open(os.path.join(base,name),'rb').read()).hexdigest()==digest, 'Live hash mismatch: '+name
for name,digest in protected.items():
    target=os.path.join(base,name)
    actual=hashlib.sha256(open(target,'rb').read()).hexdigest() if os.path.isfile(target) else None
    assert actual==digest, 'Protected file changed: '+name
print(json.dumps({{'verifiedFileHashes':len(expected),'protectedFiles':'unchanged'}}))
'''
    state['hashVerification']=remote_python(client,checks)
    probe = r'''
import json, urllib.request, urllib.error
out={}
for path, expected in [('/api/auth/me',401),('/api/account/quota',401),('/api/config/ai',403),('/api/hardware_id',403),('/api/license/status',403),('/server.js',404),('/package.json',404),('/.env',404)]:
    try:
        res=urllib.request.urlopen('https://api.cnccostify.cloud'+path,timeout=15);code=res.status
    except urllib.error.HTTPError as e: code=e.code
    assert code==expected, (path,code,expected)
    out[path]=code
print(json.dumps(out))
'''
    state["liveEndpoints"] = remote_python(client, probe)
    _, output, _ = run(client, "pm2 jlist | node -e " + shlex.quote("let s='';process.stdin.on('data',x=>s+=x).on('end',()=>console.log(JSON.stringify(JSON.parse(s).filter(x=>x.name==='cnc-costify').map(x=>({name:x.name,pid:x.pid,status:x.pm2_env.status,nodeVersion:x.pm2_env.node_version,restarts:x.pm2_env.restart_time})))));"))
    state["pm2"] = json.loads(output)
    assert state["pm2"] and state["pm2"][0]["status"] == "online"
    state["liveRuntime"] = runtime_metadata(client,REMOTE)
    assert state["liveRuntime"]["version"] == "5.93.0"
    assert state["liveRuntime"]["dependencies"] == state["dependencies"]
    state["verified"] = True
    save_state(state)
    print(json.dumps({"liveEndpoints": state["liveEndpoints"], "pm2": state["pm2"], "runtime":state["liveRuntime"],"protectedFiles":"unchanged"}))


def runtime_metadata(client,directory):
    # Some packages intentionally do not export package.json. Metadata reads
    # use the installed package file, rather than bypassing module exports.
    code="const fs=require('node:fs');const path=require('node:path');const p=require('./package.json');console.log(JSON.stringify({version:p.version,dependencies:Object.fromEntries(Object.keys(p.dependencies).map(x=>[x,JSON.parse(fs.readFileSync(path.join('node_modules',x,'package.json'),'utf8')).version]))}));"
    _,output,_=run(client,f"cd {shlex.quote(directory)} && node -e "+shlex.quote(code))
    return json.loads(output)


def container_adapter(client, state):
    source=(ROOT / 'server.js').read_bytes()
    before=b"const _expressServer = app.listen(PORT, '127.0.0.1', () => {"
    after=b"const _expressServer = app.listen(PORT, '0.0.0.0', () => {"
    assert source.count(before)==1, 'Listener overlay target must be unique'
    adapted=source.replace(before,after)
    sftp=client.open_sftp()
    with sftp.open(state['stage']+'/server.js','wb') as file:file.write(adapted)
    sftp.close()
    state['listenerOverlay']={'original':'127.0.0.1','production':'0.0.0.0','reason':'Existing Traefik reverse proxy runs in a Docker bridge network','sourceSha256':digest_bytes(source),'deployedSha256':digest_bytes(adapted),'changedLines':1,'localGuards':'unchanged'}
    state['deployedHashes']=dict(state['sourceHashes'])
    state['deployedHashes']['server.js']=digest_bytes(adapted)
    if state.get('rollback'):
        state.setdefault('rollbackHistory',[]).append({'backup':state['backup'],'result':state.pop('rollback'),'reason':state.pop('rollbackReason','Docker proxy could not reach loopback-only bind')})
        state['backup']=state['backup']+'-retry'
    save_state(state)
    metadata=runtime_metadata(client,state['stage'])
    assert metadata['version']=='5.93.0' and metadata['dependencies']==state['dependencies']
    smoke(client,state)
    print(json.dumps({'listenerOverlay':state['listenerOverlay'],'backup':state['backup']}))


def apply(client, state):
    assert state.get("staged") and state.get("smoke") == "passed"
    stage_dir, backup_dir = state["stage"], state["backup"]
    preparation = f'''
import os, json, shutil, sqlite3, hashlib
base={REMOTE!r}; backup={backup_dir!r}; files={state['deployedFiles']!r}
assert not os.path.exists(backup), 'Backup already exists'
os.makedirs(backup,mode=0o700)
protected={state['protected']!r}
for name, expected in protected.items():
    target=os.path.join(base,name)
    actual=hashlib.sha256(open(target,'rb').read()).hexdigest() if os.path.isfile(target) else None
    assert actual==expected, 'Protected file drift before release'
existing=[]; new=[]
for name in files+['package.json','package-lock.json']:
    target=os.path.join(base,name)
    if os.path.isfile(target):
        dest=os.path.join(backup,name);os.makedirs(os.path.dirname(dest),exist_ok=True)
        shutil.copy2(target,dest); existing.append(name)
    else: new.append(name)
db='/root/.cnc-costify/data/cnc.db'
source=sqlite3.connect('file:'+db+'?mode=ro',uri=True); dest=sqlite3.connect(os.path.join(backup,'cnc.db.snapshot'))
source.backup(dest); source.close();dest.close()
json.dump({{'existing':existing,'new':new}},open(os.path.join(backup,'targets.json'),'w'))
print(json.dumps({{'backup':backup,'existing':len(existing),'new':len(new),'database':'consistent backup'}}))
'''
    print(json.dumps(remote_python(client, preparation)))
    # Rollback uses only code/runtime targets. The live DB is never replaced.
    switch = f'''
import os,shutil,json
base={REMOTE!r};stage={stage_dir!r};backup={backup_dir!r};files={state['deployedFiles']!r}
os.rename(os.path.join(base,'node_modules'),os.path.join(backup,'node_modules'))
os.symlink(os.path.join(stage,'node_modules'),os.path.join(base,'node_modules'))
for name in files+['package.json','package-lock.json']:
    dest=os.path.join(base,name);os.makedirs(os.path.dirname(dest),exist_ok=True)
    shutil.copy2(os.path.join(stage,name),dest+'.v593-next');os.replace(dest+'.v593-next',dest)
print(json.dumps({{'switchedFiles':len(files),'runtime':'isolated pinned node_modules'}}))
'''
    try:
        print(json.dumps(remote_python(client, switch)))
        run(client, f"cd {REMOTE} && node --check server.js && pm2 restart cnc-costify", timeout=90)
        time.sleep(3)
        # Check the real Docker reverse proxy before slow resource hash validation.
        run(client,"curl -fsS -o /dev/null https://api.cnccostify.cloud/vendor/pdfjs/pdf.mjs",timeout=20)
        verify_live(client, state)
        state["applied"] = True
        save_state(state)
    except Exception as error:
        state['rollbackReason']='Live release verification failed: '+type(error).__name__
        rollback(client, state)
        raise


def rollback(client, state):
    backup_dir = state["backup"]
    source = f'''
import os, shutil, json
base={REMOTE!r};backup={backup_dir!r}
meta=json.load(open(os.path.join(backup,'targets.json')))
for name in meta['existing']:
    shutil.copy2(os.path.join(backup,name),os.path.join(base,name))
for name in meta['new']:
    target=os.path.join(base,name)
    if os.path.isfile(target): os.unlink(target)
modules=os.path.join(base,'node_modules')
if os.path.islink(modules):os.unlink(modules)
if os.path.isdir(os.path.join(backup,'node_modules')):os.rename(os.path.join(backup,'node_modules'),modules)
print(json.dumps({{'rollback':'code and runtime restored; DB not replaced'}}))
'''
    print(json.dumps(remote_python(client, source)))
    run(client, "pm2 restart cnc-costify", timeout=90)
    state["rollback"] = "completed"
    save_state(state)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("stage", "smoke", "container-adapter", "apply", "verify", "rollback"))
    args = parser.parse_args()
    client = connect()
    try:
        if args.mode == "stage": stage(client)
        else:
            state=json.loads(STATE.read_text(encoding="utf-8"))
            if args.mode == "smoke": smoke(client,state)
            elif args.mode == "container-adapter":container_adapter(client,state)
            elif args.mode == "apply": apply(client,state)
            elif args.mode == "verify": verify_live(client,state)
            else: rollback(client,state)
    finally: client.close()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
