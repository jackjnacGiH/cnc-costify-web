'use strict';
importScripts('reader.js');
let socket,heartbeat,busy=false;
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  let url;try{url=new URL(sender.url);}catch{return;}
  if(message.type!=='pair'||url.hostname!=='127.0.0.1'||url.protocol!=='http:'||url.pathname!=='/cnc-misumi-connect'||Number(url.port)!==message.port||!/^[a-f0-9]{64}$/.test(message.token))return;
  socket?.close();clearInterval(heartbeat);
  const ws=new WebSocket(`ws://127.0.0.1:${message.port}/bridge?token=${message.token}`);socket=ws;
  let answered=false;
  const reply=ok=>{if(!answered){answered=true;respond({ok});}};
  ws.onopen=()=>{reply(true);heartbeat=setInterval(()=>{if(ws.readyState===1)ws.send('{"type":"ping"}');},20000);};
  ws.onerror=()=>reply(false);
  ws.onclose=()=>{reply(false);if(socket===ws){clearInterval(heartbeat);socket=null;}};
  ws.onmessage=async event=>{
    let job;try{job=JSON.parse(event.data);}catch{return;}
    if(job.type!=='lookup'||busy||typeof job.id!=='string')return;
    if(!/^[A-Z0-9][A-Z0-9 ._+\-/()]{0,99}$/.test(job.partNo)||!Number.isInteger(job.qty)||job.qty<1||job.qty>99999)return;
    busy=true;
    let result;try{result=await lookup(job);}catch{result={status:'unavailable'};}finally{busy=false;}
    if(ws.readyState===1)ws.send(JSON.stringify({id:job.id,result}));
  };
  return true;
});
async function lookup(job) {
  const tab=await chrome.tabs.create({url:`https://th.misumi-ec.com/en/vona2/result/?Keyword=${encodeURIComponent(job.partNo)}&isReSearch=0`,active:false});
  const deadline=Date.now()+55000;
  const pause=()=>new Promise(resolve=>setTimeout(resolve,600));
  async function read(func,args=[]) {
    const results=await chrome.scripting.executeScript({target:{tabId:tab.id},func,args});
    return results[0]?.result;
  }
  let found=false;
  try {
    let target;
    while(Date.now()<deadline-20000) {
      let snapshot;try{snapshot=await read(searchSnapshot,[job.partNo]);}catch{await pause();continue;}
      if(/Access Denied|don't have permission to access|verify you are human/i.test(snapshot?.text||''))return {status:'blocked'};
      if(snapshot?.links.length>1)return {status:'ambiguous'};
      if(snapshot?.links.length===1){target=snapshot.links[0];break;}
      if(/no results|no matching|did not match any products|0 Items|0 items|not found|ไม่พบสินค้า/i.test(snapshot?.text||''))return {status:'not_found'};
      await pause();
    }
    if(!target)return {status:'unavailable'};
    found=true;
    await chrome.tabs.update(tab.id,{url:target});
    let quantitySet=false,previous='',stable=0;
    while(Date.now()<deadline) {
      try {
        if(!quantitySet){quantitySet=await read(setQuantity,[job.qty]);await pause();continue;}
        const data=await read(detailSnapshot);
        if(data?.partNo===job.partNo&&Number(data.qty)===job.qty&&data.currency==='THB'&&data.unit==='Piece'&&data.price>0&&Math.abs(data.price*job.qty-data.total)<0.02) {
          const key=JSON.stringify(data);stable=key===previous?stable+1:0;previous=key;
          if(stable>=2)return {...data,status:'matched'};
        }else{stable=0;previous='';}
      } catch {}
      await pause();
    }
    return {status:'no_price'};
  } catch{return {status:found?'no_price':'unavailable'};}
  finally{await chrome.tabs.remove(tab.id).catch(()=>{});}
}
