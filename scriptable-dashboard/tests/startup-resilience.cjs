'use strict';
process.env.TZ='Asia/Tokyo';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const root=path.dirname(__dirname),main=fs.readFileSync(path.join(root,'main.js'),'utf8'),loader=fs.readFileSync(path.join(root,'loader.js'),'utf8');
const hp=path.join(__dirname,'regression.cjs'),h=fs.readFileSync(hp,'utf8'),mod={exports:{}};
new Function('require','module','exports','__dirname','__filename',h.slice(0,h.indexOf('async function main(){'))+'\nmodule.exports={env,texts,weatherJSON};')(require,mod,mod.exports,__dirname,hp);
const {env,texts,weatherJSON}=mod.exports,CACHE='/documents/ore-dashboard-loader/main.lastgood.js',PREV='/documents/ore-dashboard-loader/main.previous.js';
const results=[],sleep=ms=>new Promise(r=>setTimeout(r,ms)),plain=x=>JSON.parse(JSON.stringify(x));
async function run(code,opts={},edit=()=>{}){
 const e=env({timerScale:0.003,...opts});edit(e);
 let timer;try{await Promise.race([new vm.Script('(async function(){\n'+code+'\n})()').runInContext(e.context,{timeout:2000}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Harness timeout')),1000)})]);}finally{clearTimeout(timer);}
 e.widget=e.record.published.at(-1)||e.record.presented.at(-1)?.widget;assert.ok(e.widget,'no widget');assert.equal(e.record.calendarWrites,0);return e;
}
async function test(name,fn){try{await fn();results.push({name,ok:true});}catch(e){results.push({name,ok:false,error:e.stack});}}
function full(e){assert.equal(e.record.complete,1);assert.equal(e.record.published.length,2);assert.equal(texts(e.record.published[0])[0],'ダッシュボード更新');}
function has(e,t){assert.ok(texts(e.widget).some(x=>x.includes(t)),t);}
async function mainTest(){
 for(const family of ['large','medium'])for(const dark of [true,false]){
  await test('Normal loader stages same widget as direct main '+family+dark,async()=>{
   const direct=await run(main,{family,dark}),wrapped=await run(loader,{family,dark});
   full(wrapped);assert.deepEqual(plain(wrapped.widget),plain(direct.widget));
   const pre=await run(loader,{family,dark,preview:true});assert.equal(pre.record.published.length,0);assert.equal(pre.record.presented.length,1);assert.equal(pre.record.presented[0].family,family);assert.equal(pre.record.complete,1);
  });
  await test('Calendar never settles; weather survives '+family+dark,async()=>{
   const e=await run(main,{family,dark},x=>{x.context.CalendarEvent.between=()=>new Promise(()=>{});});
   has(e,'予定');has(e,'天気');assert.ok(e.record.logs.some(t=>t.includes('[component] calendar-today=timeout')));assert.equal(e.record.published.length,1);
  });
  await test('Weather native and internal timeout stalled; outer guard publishes '+family+dark,async()=>{
   const e=await run(main,{family,dark},x=>{const orig=x.context.Timer.schedule;x.context.Timer.schedule=(ms,r,cb)=>ms===4500?{invalidate(){}}:orig(ms,r,cb);x.context.Request.prototype.loadJSON=()=>new Promise(resolve=>x.release=resolve);});
   has(e,'天気を取得できません');has(e,'Schedule today');assert.ok(e.record.logs.includes('[component] weather=timeout'));
   const before=JSON.stringify(e.widget),files=JSON.stringify([...e.files]);e.release(weatherJSON());await sleep(20);assert.equal(JSON.stringify(e.widget),before);assert.equal(JSON.stringify([...e.files]),files);assert.equal(e.record.published.length,1);
  });
  await test('Retry delay never fires; outer guard completes '+family+dark,async()=>{
   const e=await run(main,{family,dark,weatherError:true},x=>{const orig=x.context.Timer.schedule;x.context.Timer.schedule=(ms,r,cb)=>ms===250?{invalidate(){}}:orig(ms,r,cb);});
   has(e,'天気を取得できません');has(e,'Schedule today');assert.ok(e.record.logs.includes('[component] weather=timeout'));assert.equal(e.record.requests.filter(x=>x.includes('open-meteo')).length,1);
  });
 }
 for(const flag of ['noTimer','timerError']){
  await test('Missing timer: main fails closed '+flag,async()=>{
   const e=await run(main,{[flag]:true},x=>{x.context.CalendarEvent.between=()=>{throw Error('Should not start')};x.context.Request.prototype.loadJSON=()=>new Promise(()=>{});});
   assert.equal(e.record.requests.length,0);has(e,'天気を取得できません');assert.equal(e.record.published.length,1);
  });
  await test('Missing timer: loader publishes notice '+flag,async()=>{
   const e=await run(loader,{[flag]:true,cache:main});full(e);has(e,'ダッシュボード起動失敗');assert.equal(e.record.requests.length,0);assert.equal(e.files.get(CACHE),main);
  });
 }
 await test('Stalled download recovers cache; late download ignored',async()=>{
  const e=await run(loader,{cache:main},x=>{x.context.Request.prototype.loadString=()=>new Promise(resolve=>x.release=resolve);});
  full(e);has(e,'前回コード');assert.ok(e.record.logs.includes('[loader] download=timeout'));const before=JSON.stringify(e.widget);e.release(main);await sleep(20);assert.equal(JSON.stringify(e.widget),before);assert.equal(e.record.published.length,2);assert.equal(e.files.get(CACHE),main);
 });
 await test('Storage initialization failure does not block network',async()=>{
  const e=await run(loader,{},x=>{x.context.FileManager.local=()=>{throw Error('Synthetic storage unavailable')};});full(e);has(e,'Schedule today');
 });
 await test('Storage initialization plus offline shows honest error',async()=>{
  const e=await run(loader,{remoteError:true},x=>{x.context.FileManager.local=()=>{throw Error('Synthetic storage unavailable')};});full(e);has(e,'ダッシュボード起動失敗');
 });
 for(const [label,body] of [
  ['receipt only','return {dashboard:"ore-dashboard",version:VERSION,rendered:true};'],
  ['duplicate stage','const w=new ListWidget();w.addText("Synthetic");Script.setWidget(w);Script.setWidget(w);return {dashboard:"ore-dashboard",version:VERSION,rendered:true};'],
  ['stage then throw','const w=new ListWidget();w.addText("Synthetic");Script.setWidget(w);throw Error("synthetic");'],
  ['stage then hang','const w=new ListWidget();w.addText("Synthetic");Script.setWidget(w);await new Promise(()=>{});']
 ]){
  await test('Reject '+label,async()=>{const code='const VERSION="1.84-github";'+body;const e=await run(loader,{cache:main,remoteCode:code});full(e);has(e,'前回コード');assert.equal(e.files.get(CACHE),main);assert.ok(!texts(e.widget).includes('Synthetic'));});
 }
 await test('Corrupt primary recovers previous without rewriting primary',async()=>{
  const bad='const VERSION="1.84-github"; {',files=new Map([[CACHE,bad],[PREV,main]]);
  const e=await run(loader,{remoteError:true,files});full(e);has(e,'前回コード');assert.equal(files.get(CACHE),bad);assert.equal(files.get(PREV),main);
 });
 await test('Move failure leaves previous code unchanged',async()=>{
  const old='const VERSION="1.74-github"; const w=new ListWidget();w.addText("前回コード");Script.setWidget(w);';
  const e=await run(loader,{cache:old},x=>{const fm=x.context.FileManager.local(),move=fm.move;fm.move=(a,b)=>{if(b===CACHE)throw Error('mock move failure');return move(a,b);};});
  full(e);has(e,'Schedule today');assert.equal(e.files.get(CACHE),old);assert.ok(![...e.files.keys()].some(x=>x.includes('/pending-')));
 });
 await test('Time budget exhausted refuses late candidate',async()=>{
  const e=await run(loader,{cache:main},x=>{const n=x.context.Date.now();x.context.Request.prototype.loadString=async()=>{x.context.Date.now=()=>n+16000;return main;};});
  full(e);has(e,'ダッシュボード起動失敗');assert.ok(e.record.logs.includes('[loader] download=timeout')&&e.record.logs.includes('[loader] lastGood-render=budget-exhausted'));assert.equal(e.files.get(CACHE),main);
 });
 await test('Legacy cached code is staged, not published directly',async()=>{
  const old='const VERSION="1.74-github"; const w=new ListWidget();w.addText("前回コード");Script.setWidget(w);';
  const e=await run(loader,{remoteError:true,cache:old});full(e);has(e,'前回コード');assert.equal(e.files.get(CACHE),old);
 });
 const fail=results.filter(x=>!x.ok);
 for(const r of results)console.log((r.ok?'PASS ':'FAIL ')+r.name+(r.error?'\n'+r.error:''));
 console.log(JSON.stringify({suite:'startup-resilience',passed:results.length-fail.length,failed:fail.length,total:results.length,limits:'VM timers and UI-tree only; native OS termination and timeline commit are not reproduced.'}));if(fail.length)process.exitCode=1;
}
mainTest().catch(e=>{console.error(e);process.exitCode=1;});
