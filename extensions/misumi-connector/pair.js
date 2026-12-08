'use strict';
// Only the dedicated loopback pairing page can initiate a connection.
if(location.hostname==='127.0.0.1' && location.pathname==='/cnc-misumi-connect' && /^#[a-f0-9]{64}$/.test(location.hash)) {
  const token=location.hash.slice(1),port=Number(location.port);
  if(port>0&&port<65536) chrome.runtime.sendMessage({type:'pair',port,token},response=>{
    const status=document.getElementById('connection-status');
    if(status) status.textContent=chrome.runtime.lastError||!response?.ok?'เชื่อมต่อไม่สำเร็จ กรุณากดค้นหาในโปรแกรมอีกครั้ง':'เชื่อมต่อแล้ว — กลับไปใช้งาน CNC Costify ได้เลย';
  });
}
