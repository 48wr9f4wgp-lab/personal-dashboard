// 俺専用ダッシュボード Loader v1.5
// Replace ONLY loader body. Keep the existing device-local ORE_DASH_CONFIG above it.
globalThis.ORE_DASH_CONFIG=globalThis.ORE_DASH_CONFIG||{};
const REMOTE="https://raw.githubusercontent.com/48wr9f4wgp-lab/personal-dashboard/main/scriptable-dashboard/main.js";
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const widgetMode=!!config.runsInWidget;
const q=typeof args!=="undefined"?args.queryParameters||{}:{};
const family=(widgetMode?config.widgetFamily:(q.family||(globalThis.ORE_DASH_CONFIG.cfg||{}).previewFamily))==="large"?"large":"medium";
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
  w.refreshAfterDate=new Date(Date.now()+5*60000);
  return w;
}
async function show(w){
  if(widgetMode)Script.setWidget(w);
  else if(family==="large")await w.presentLarge();
  else await w.presentMedium();
}
function bounded(start,limit,label){
  return new Promise(resolve=>{
    let done=false,timer=null;
    const active=()=>!done;
    const finish=(ok,value,reason)=>{
      if(done)return;done=true;try{if(timer)timer.invalidate();}catch(_){}
      console.log("[loader] "+label+"="+reason);resolve({ok,value,reason});
    };
    try{
      const ms=Math.min(limit,deadline-Date.now());
      if(ms<=0){finish(false,null,"budget-exhausted");return;}
      if(typeof Timer==="undefined"||typeof Timer.schedule!=="function"){finish(false,null,"timer-unavailable");return;}
      timer=Timer.schedule(ms,false,()=>finish(false,null,"timeout"));
      Promise.resolve(start(active)).then(value=>finish(true,value,"ok"),()=>finish(false,null,"failed"));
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
function save(st,code){
  if(!st)return;
  try{
    const fm=st.fm;if(!fm.fileExists(st.dir))fm.createDirectory(st.dir,true);
    const old=readSaved(st,st.path);
    if(old===code)return;
    // Never overwrite a previous recovery slot with an unverified primary.
    if(!fm.fileExists(st.previous)&&validCode(old,false)){try{new AsyncFunction(old);verifiedMove(st,st.previous,old);}catch(_){}}
    verifiedMove(st,st.path,code);console.log("[loader] cache=saved");
  }catch(_){console.log("[loader] cache=write-failed");}
}
async function runCandidate(code,source){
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
    globalThis.ORE_DASH_RUNTIME={loaderVersion:"1.5",codeSource:source,version:version(code)};
    const receipt=await new AsyncFunction("Script","config","__ORE_STAGE__","__ORE_ACTIVE__",code)(facade,mode,stage,active);
    if(count!==1||!staged)throw new Error("Widget not staged exactly once");
    if((source==="network"||atLeast(code,75))&&(!receipt||receipt.dashboard!=="ore-dashboard"||receipt.version!==version(code)||receipt.rendered!==true))throw new Error("Invalid render receipt");
    return staged;
  },widgetMode?10200:16500,source+"-render");
  return result.ok?result.value:null;
}
try{
  // Best effort safety widget, before filesystem/network/native work. iOS may
  // still discard an extension killed before it commits a timeline.
  if(widgetMode)Script.setWidget(notice("ダッシュボード更新","更新が完了しない場合はタップして再実行してください。"));
  const st=storage();
  const download=await bounded(async ()=>{
    const req=new Request(REMOTE+"?ts="+Date.now());req.timeoutInterval=widgetMode?3:5;
    const code=await req.loadString();
    const status=req.response?.statusCode;
    if(typeof status==="number"&&(status<200||status>=300))throw new Error("HTTP");
    if(!validCode(code,true))throw new Error("Invalid download");
    new AsyncFunction(code);return code;
  },widgetMode?3300:5500,"download");
  let rendered=false;
  if(download.ok){
    const widget=await runCandidate(download.value,"network");
    if(widget){await show(widget);rendered=true;save(st,download.value);}
  }
  if(!rendered){
    const primary=readSaved(st,st?.path),previous=readSaved(st,st?.previous);
    for(const code of [...new Set([primary,previous].filter(Boolean))]){
      const widget=await runCandidate(code,"lastGood");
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
}finally{Script.complete();}
