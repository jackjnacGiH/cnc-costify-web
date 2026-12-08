'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const WebSocketServer = require('ws').Server;
const { normalize, validateSnapshot } = require('./misumiLookup');

// Loopback-only connection with a fresh secret each app run. No public API.
function createMisumiChromeBridge({ extensionId, openChrome }) {
  const token = crypto.randomBytes(32).toString('hex');
  let socket, pending, connectionWaiter, port, queue = Promise.resolve();
  const server = http.createServer((req,res) => {
    if (req.headers.host !== `127.0.0.1:${port}` || req.url !== '/cnc-misumi-connect') {res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'});
    res.end('<!doctype html><html lang="th"><meta charset="utf-8"><title>CNC Costify — MISUMI Connector</title><body style="font:18px Segoe UI,sans-serif;padding:48px"><h1>CNC Costify — MISUMI Connector</h1><p id="connection-status">กำลังเชื่อมต่อส่วนขยาย Chrome… หากยังไม่ได้ติดตั้ง ให้ติดตั้ง CNC Costify MISUMI Connector แล้วเปิดหน้านี้ใหม่</p><p>เชื่อมต่อแล้วสามารถกลับไปค้นหาจากโปรแกรมได้</p></body></html>');
  });
  const wss = new WebSocketServer({noServer:true,maxPayload:8192});
  server.on('upgrade',(req,socket,head) => {
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.origin !== `chrome-extension://${extensionId}` || req.headers.host !== `127.0.0.1:${port}` || req.url !== `/bridge?token=${token}`) {socket.destroy();return;}
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
  });
  wss.on('connection',ws => {
    socket?.close();socket=ws;connectionWaiter?.();connectionWaiter=null;
    ws.on('message',raw => {
      let message;try {message=JSON.parse(raw);}catch{return;}
      if (message.type==='ping') {ws.send('{"type":"pong"}');return;}
      if (!pending || message.id!==pending.id || ws!==socket) return;
      const {partNo,qty,resolve}=pending;
      const result = message.result;
      if (result?.status==='matched') {
        const checked=validateSnapshot(result,partNo,qty);
        resolve(checked ? {...checked,priceKind:result.priceKind==='standard'?'standard':'website'} : {status:'no_price'});
      } else {
        resolve({status:['not_found','no_price','ambiguous','blocked','unavailable'].includes(result?.status)?result.status:'unavailable'});
      }
    });
    ws.on('error',()=>{if(ws===socket)pending?.resolve({status:'unavailable'});});
    ws.on('close',()=>{if(ws===socket){socket=null;pending?.resolve({status:'unavailable'});}});
  });
  const ready=new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{port=server.address().port;resolve();});});
  async function run(payload={}) {
    const partNo=normalize(payload.partNo),qty=Number(payload.qty);
    if (!/^[A-Z0-9][A-Z0-9 ._+\-/()]{0,99}$/.test(partNo)||!Number.isInteger(qty)||qty<1||qty>99999) return {status:'invalid'};
    await ready;
    if (!socket || socket.readyState!==1) {
      const connected=new Promise(resolve=>{const timer=setTimeout(()=>{connectionWaiter=null;resolve(false);},20000);connectionWaiter=()=>{clearTimeout(timer);resolve(true);};});
      try { await openChrome(`http://127.0.0.1:${port}/cnc-misumi-connect#${token}`); } catch {connectionWaiter?.();return {status:'chrome_missing'};}
      if (!await connected || !socket || socket.readyState!==1) return {status:'extension_required'};
    }
    return new Promise(resolve => {
      const id=crypto.randomUUID();
      const timer=setTimeout(()=>finish({status:'unavailable'}),65000);
      function finish(result){clearTimeout(timer);pending=null;resolve(result);}
      pending={id,partNo,qty,resolve:finish};
      socket.send(JSON.stringify({type:'lookup',id,partNo,qty}));
    });
  }
  return {
    lookup(payload){const result=queue.then(()=>run(payload));queue=result.catch(()=>{});return result;},
    async close(){pending?.resolve({status:'unavailable'});socket?.close();wss.close();await ready.catch(()=>{});server.close();},
  };
}
module.exports={createMisumiChromeBridge};
