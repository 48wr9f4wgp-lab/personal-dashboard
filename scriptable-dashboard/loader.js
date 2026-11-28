// 俺専用ダッシュボード Loader v1.7
// Replace ONLY loader body. Keep the existing device-local ORE_DASH_CONFIG above it.
globalThis.ORE_DASH_CONFIG=globalThis.ORE_DASH_CONFIG||{};
const REMOTE="https://raw.githubusercontent.com/48wr9f4wgp-lab/personal-dashboard/main/scriptable-dashboard/main.js";
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const widgetMode=!!config.runsInWidget;
const q=typeof args!=="undefined"?args.queryParameters||{}:{};
const family=String(widgetMode?config.widgetFamily:(q.family||(globalThis.ORE_DASH_CONFIG.cfg||{}).previewFamily)).toLowerCase()==="large"?"large":"medium";
const deadline=Date.now()+(widgetMode?15000:22000);
function version(code){return /const VERSION\s*=\s*"([^"\n]+)"/.exec(String(code||""))?.[1]||"unknown";}
function atLeast(code,n){const m=/^(\d+)\.(\d+)/.exec(version(code));return !!m&&(+m[1]>1||(+m[1]===1&&+m[2]>=n));}
function validCode(code,network){return typeof code==="string"&&code.length>0&&code.length<=262144&&atLeast(code,network?75:50);}
function notice(title,detail){
  const w=new ListWidget();w.setPadding(14,14,14,14);
  w.backgroundColor=Color.dynamic(new Color("#F2F2F7"),new Color("#0B0B0D"));
  let t=w.addText(title);t.font=Font.boldSystemFont(13);t.textColor=Color.dynamic(new Color("#C62828"),new Color("#FF453A"));
  w.addSpacer(5);t=w.addText(detail);t.font=Font.mediumSystemFont(11);t.lineLimit=4;t.textColor=Color.dynamic(new Color("#6E6E73"),new Color("#A1A1AA"));
  try{w.url=URLScheme.forRunningScript();}catch(_){}
  const now=new Date();
  w.addSpacer(4);
  const stamp=w.addText((now.getMonth()+1)+"月"+now.getDate()+"日 "+String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0")+" 時点");
  stamp.font=Font.mediumSystemFont(10);stamp.textColor=t.textColor;
  w.refreshAfterDate=new Date(Date.now()+5*60000);
  return w;
}
async function show(w){
  if(widgetMode)Script.setWidget(w);
  else if(family==="large")await w.presentLarge();
  else await w.presentMedium();
}
function bounded(start,limit,label,until=deadline){
  return new Promise(resolve=>{
    let done=false,timer=null;
    const expiresAt=Math.min(Date.now()+limit,until);
    const active=()=>!done&&Date.now()<expiresAt;
    const finish=(ok,value,reason)=>{
      if(done)return;done=true;try{if(timer)timer.invalidate();}catch(_){}
      console.log("[loader] "+label+"="+reason);resolve({ok,value,reason});
    };
    try{
      const ms=expiresAt-Date.now();
      if(ms<=0){finish(false,null,"budget-exhausted");return;}
      if(typeof Timer==="undefined"||typeof Timer.schedule!=="function"){finish(false,null,"timer-unavailable");return;}
      timer=Timer.schedule(ms,false,()=>finish(false,null,"timeout"));
      Promise.resolve(start(active)).then(value=>active()?finish(true,value,"ok"):finish(false,null,"timeout"),()=>finish(false,null,"failed"));
    }catch(_){finish(false,null,"failed");}
  });
}
function storage(){
  try{const fm=FileManager.local(),dir=fm.joinPath(fm.documentsDirectory(),"ore-dashboard-loader");return {fm,dir,path:fm.joinPath(dir,"main.lastgood.js"),previous:fm.joinPath(dir,"main.previous.js")};}
  catch(_){console.log("[loader] storage=unavailable");return null;}
}
function readSaved(st,p){
  try{if(!st||!st.fm.fileExists(p))return null;
    if(typeof st.fm.fileSize==="function"&&st.fm.fileSize(p)>262144)return null;
    const code=st.fm.readString(p);return typeof code==="string"?code:null;
  }catch(_){if(st)st.cacheReadFailed=true;console.log("[loader] cache=read-failed");return null;}
}
function verifiedMove(st,path,code){
  const fm=st.fm;let temp=null;
  if(typeof fm.move!=="function"||typeof fm.remove!=="function")throw new Error("Safe replacement unavailable");
  try{
    temp=fm.joinPath(st.dir,"pending-"+Date.now()+"-"+Math.random().toString(36).slice(2)+".js");
    fm.writeString(temp,code);
    if(fm.readString(temp)!==code)throw new Error("Unverified write");
    fm.move(temp,path);temp=null;
  }finally{if(temp){try{if(fm.fileExists(temp))fm.remove(temp);}catch(_){}}}
}
// Versioned render-confirmed copies keep overlapping widget runs from replacing
// each other's recovery generations. Retain the legacy paths for old loaders.
function releaseNumber(code){
  const match=/^(\d{1,4})\.(\d{1,5})-github$/.exec(version(code));
  return match?Number(match[1])*100000+Number(match[2]):0;
}
function generations(st){
  try{
    if(!st||!st.fm.fileExists(st.dir)||typeof st.fm.listContents!=="function")return [];
    return st.fm.listContents(st.dir).filter(n=>/^rendered-\d+\.js$/.test(n))
      .sort((a,b)=>Number(b.slice(9,-3))-Number(a.slice(9,-3)));
  }catch(_){return [];}
}
function save(st,code){
  if(!st||Date.now()>=deadline)return;
  try{
    const {fm,dir}=st;
    if(!fm.fileExists(dir))fm.createDirectory(dir,true);
    const number=releaseNumber(code);
    if(!number)return;
    const path=fm.joinPath(dir,"rendered-"+number+".js");
    if(readSaved(st,path)!==code)verifiedMove(st,path,code);
    const copies=generations(st);
    const old=readSaved(st,st.path);
    if(old!==code&&releaseNumber(old)<=number&&(!copies.length||copies[0]==="rendered-"+number+".js")){
      const oldNumber=releaseNumber(old);
      if(oldNumber>0&&oldNumber<number){
        const backup=fm.joinPath(dir,"rendered-"+oldNumber+".js");
        if(!readSaved(st,backup))verifiedMove(st,backup,old);
      }
      verifiedMove(st,st.path,code);
    }
    // Retire only named generations for which two newer renders are on disk.
    for(const name of generations(st).slice(2))fm.remove(fm.joinPath(dir,name));
    console.log("[loader] cache=saved");
  }catch(_){console.log("[loader] cache=write-failed");}
}
function recoveryCandidates(st){
  const copies=generations(st).slice(0,2).map(name=>readSaved(st,st.fm.joinPath(st.dir,name)));
  const legacy=[readSaved(st,st?.path),readSaved(st,st?.previous)];
  return [...new Set([...copies,...legacy].filter(Boolean))];
}
// An interrupted widget leaves a per-family marker. The next invocation can
// finish synchronously with a dated status even if every Timer is suspended.
function beginWidgetRun(st){
  if(!widgetMode||!st)return null;
  try{
    const {fm,dir}=st;
    if(!fm.fileExists(dir))fm.createDirectory(dir,true);
    const path=fm.joinPath(dir,"active-"+family+".txt");
    const prior=Number((readSaved(st,path)||"").split("|")[0]);
    const now=Date.now();
    if(prior>0&&now-prior>=15000){
      fm.remove(path);
      return {recover:true};
    }
    const token=now+"|"+Math.random();
    fm.writeString(path,token);
    return {st,path,token};
  }catch(_){return null;}
}
function finishWidgetRun(marker){
  try{
    if(marker?.st&&readSaved(marker.st,marker.path)===marker.token){
      // A failed cleanup must not turn a finished run into an interrupted run.
      try{marker.st.fm.writeString(marker.path,"done|"+marker.token);}catch(_){}
      marker.st.fm.remove(marker.path);
    }
  }catch(_){}
}
async function runCandidate(code,source,until){
  if(!validCode(code,source==="network"))return null;
  const result=await bounded(async active=>{
    let staged=null,count=0;
    const stage=(w,f)=>{
      if(!active())return;
      if(!w||typeof w.addText!=="function"||typeof w.presentMedium!=="function"||typeof w.presentLarge!=="function"||(f&&f!==family))throw new Error("Invalid widget");
      staged=w;count++;
    };
    // Legacy renderers use Script.setWidget. A lexical facade stages their output,
    // preventing a timed-out candidate from publishing after a recovery candidate.
    const facade={setWidget:w=>stage(w,family),complete(){}};
    const mode=atLeast(code,84)?config:{runsInWidget:true,widgetFamily:family};
    globalThis.ORE_DASH_RUNTIME={loaderVersion:"1.7",codeSource:source,version:version(code)};
    const receipt=await new AsyncFunction("Script","config","__ORE_STAGE__","__ORE_ACTIVE__",code)(facade,mode,stage,active);
    if(count!==1||!staged)throw new Error("Widget not staged exactly once");
    if((source==="network"||atLeast(code,75))&&(!receipt||receipt.dashboard!=="ore-dashboard"||receipt.version!==version(code)||receipt.rendered!==true))throw new Error("Invalid render receipt");
    return staged;
  },widgetMode?10200:16500,source+"-render",until);
  return result.ok?result.value:null;
}
let marker=null;
try{
  // Best effort safety widget, before filesystem/network/native work. iOS may
  // still discard an extension killed before it commits a timeline.
  if(widgetMode)Script.setWidget(notice("ダッシュボード更新","更新が完了しない場合はタップして再実行してください。"));
  const st=storage();
  marker=beginWidgetRun(st);
  if(marker?.recover){
    await show(notice("前回の更新が中断","予定・期限・天気は未取得です。次の更新で再取得します。"));
    return;
  }
  const candidates=recoveryCandidates(st);
  const reserve=widgetMode?4200:5500;
  const download=await bounded(async ()=>{
    const req=new Request(REMOTE+"?ts="+Date.now());req.timeoutInterval=widgetMode?3:5;
    const code=await req.loadString();
    const status=req.response?.statusCode;
    if(typeof status==="number"&&(status<200||status>=300))throw new Error("HTTP");
    if(!validCode(code,true))throw new Error("Invalid download");
    new AsyncFunction(code);return code;
  },widgetMode?3300:5500,"download");
  let rendered=false;
  let triedNewer=null;
  if(download.ok&&releaseNumber(candidates[0])>releaseNumber(download.value)){
    triedNewer=candidates[0];
    const widget=await runCandidate(triedNewer,"lastGood",deadline-reserve);
    if(widget){await show(widget);rendered=true;}
  }
  if(download.ok&&!rendered){
    const hasAlternate=candidates.some(code=>code!==download.value&&validCode(code,false));
    const widget=await runCandidate(download.value,"network",deadline-(hasAlternate?reserve:250));
    if(widget){await show(widget);rendered=true;save(st,download.value);}
  }
  if(!rendered){
    const [primary,previous]=candidates;
    const usable=candidates.filter(code=>validCode(code,false)&&code!==download.value&&code!==triedNewer);
    for(const [index,code] of usable.entries()){
      const remaining=deadline-250-Date.now();
      const later=usable.length-index-1;
      const until=deadline-250-(later?Math.min(reserve,Math.max(0,remaining/2)):0);
      const widget=await runCandidate(code,"lastGood",until);
      if(widget){await show(widget);rendered=true;break;}
    }
    if(!rendered){
      const title=!st||st.cacheReadFailed?"ダッシュボード起動失敗":primary||previous?(validCode(primary||previous,false)?"ダッシュボード起動失敗":"最新版を取得できません"):"初回取得に失敗";
      await show(notice(title,"通信・更新状況を確認し、タップして再実行してください。個人設定と保存版は保持します。"));
    }
  }
}catch(_){
  console.log("[loader] unexpected-failure");
  try{await show(notice("ダッシュボード起動失敗","タップして再実行してください。個人設定は保持します。"));}catch(_){}
}finally{finishWidgetRun(marker);Script.complete();}
