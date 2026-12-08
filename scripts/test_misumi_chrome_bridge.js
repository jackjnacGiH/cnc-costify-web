'use strict';
const path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process');
const {createMisumiChromeBridge}=require('../electron/misumiChromeBridge');
const {extensionId}=require('../electron/misumiExtensionId.json');
const candidates=[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).map(base=>path.join(base,'Google','Chrome','Application','chrome.exe'));
const chrome=candidates.find(file=>fs.existsSync(file));
const bridge=createMisumiChromeBridge({extensionId,openChrome:async url=>{if(!chrome)throw Error('Chrome missing');const child=spawn(chrome,[url],{detached:true,stdio:'ignore',windowsHide:true});child.unref();}});
(async()=>{try{const results=[];for(const input of [{partNo:'MC07-13',qty:1},{partNo:'MC07-13',qty:2},{partNo:'CNC-COSTIFY-NOT-A-PART-86721',qty:1}]){const result=await bridge.lookup(input);results.push({input,result});console.log(JSON.stringify({input,result}));if(result.status==='extension_required'||result.status==='chrome_missing')break;}fs.mkdirSync(path.join(__dirname,'../output'),{recursive:true});fs.writeFileSync(path.join(__dirname,'../output/misumi-chrome-live-results.json'),JSON.stringify(results,null,2));}finally{await bridge.close();}})().catch(e=>{console.error(e.message);process.exitCode=1;});
