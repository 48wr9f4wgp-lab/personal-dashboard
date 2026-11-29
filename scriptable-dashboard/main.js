// 俺専用ダッシュボード v1.90-github
// Remote main for Scriptable loader.
// IMPORTANT: Script.complete() は loader 側で呼ぶ。

const VERSION = "1.90-github";

const USER = globalThis.ORE_DASH_CONFIG || {};
// Calendar snapshot shared by both layouts. Advance it once if acquisition spans midnight.
let RUN_NOW = new Date();

const CFG = Object.assign({
  fallbackCity:"予備地点",
  fallbackLat:null,
  fallbackLon:null,
  maxEvents:6,
  deadlineLookAheadDays:180,
  deadlineDisplayDays:30,
  deadlineMaxItems:4,
  anniversaryMonth:null,
  anniversaryDay:null,
  refreshMinutes:5,
  previewFamily:"medium",
  calendarOpenURL:"calshow:"
}, USER.cfg || {});

const UNRESOLVED_CITY = "現在地・地名不明";

const C = {
  bg:Color.dynamic(new Color("#F2F2F7"),new Color("#0B0B0D")),
  text:Color.dynamic(new Color("#1D1D1F"),new Color("#F5F5F7")),
  sub:Color.dynamic(new Color("#6E6E73"),new Color("#A1A1AA")),
  blue:Color.dynamic(new Color("#0066CC"),new Color("#0A84FF")),
  green:Color.dynamic(new Color("#34C759"),new Color("#30D158")),
  orange:Color.dynamic(new Color("#A64B00"),new Color("#FF9F0A")),
  red:Color.dynamic(new Color("#C62828"),new Color("#FF453A")),
  purple:Color.dynamic(new Color("#7C3AED"),new Color("#BF5AF2")),
  gray:Color.dynamic(new Color("#8E8E93"),new Color("#8E8E93")),
  separator:Color.dynamic(new Color("#D1D1D6",0.75),new Color("#38383A",0.9)),
  card:Color.dynamic(new Color("#FFFFFF",0.98),new Color("#1C1C1E",0.98)),
  weakCard:Color.dynamic(new Color("#FFFFFF",0.96),new Color("#1C1C1E",0.96))
};

function icon(stack,name,color,size=12){const sf=SFSymbol.named(name)||SFSymbol.named("questionmark.circle");if(!sf)return singleText(stack,"?",Font.systemFont(size),color);sf.applyFont(Font.systemFont(size));const i=stack.addImage(sf.image);i.imageSize=new Size(size,size);i.tintColor=color;return i;}
function normalize(v){return v?String(v).replace(/\s+/g," ").trim():"";}
function shorten(v,n){
  v=normalize(v);
  const parts=typeof Intl!=="undefined"&&Intl.Segmenter
    ?Array.from(new Intl.Segmenter("ja",{granularity:"grapheme"}).segment(v),x=>x.segment):Array.from(v);
  return parts.length<=n?v:parts.slice(0,Math.max(0,n-1)).join("")+"…";
}
function fmtTime(d,allDay=false){if(allDay)return "終日";const f=new DateFormatter();f.dateFormat="HH:mm";return f.string(d);}
function fmtDate(d){const f=new DateFormatter();f.locale="ja_JP";f.dateFormat="M/d";return f.string(d);}
function forecastDayLabel(iso){
  const d=parseISODate(iso);
  return d?d.getDate()+["日","月","火","水","木","金","土"][d.getDay()]:"--";
}
function todayText(){const f=new DateFormatter();f.locale="ja_JP";f.dateFormat="M月d日 EEE";return f.string(RUN_NOW);}
function dayStart(d){return new Date(d.getFullYear(),d.getMonth(),d.getDate());}
function sameCalendarDay(a,b){return !!a&&!!b&&dayStart(a).getTime()===dayStart(b).getTime();}
function addDays(d,n){const x=new Date(d);x.setDate(x.getDate()+n);return x;}
function daysBetween(a,b){return Math.round((dayStart(b)-dayStart(a))/86400000);}
function relativeDay(d){const n=daysBetween(RUN_NOW,d);if(n<0)return Math.abs(n)+"日超過";if(n===0)return "今日";if(n===1)return "明日";return "あと"+n+"日";}
function realEventEnd(e){const d=new Date(e.endDate);if(e.isAllDay)d.setMilliseconds(d.getMilliseconds()-1);return d;}
function eventKey(event){
  const start=+new Date(event.startDate);
  const calendar=event.calendar?.identifier||calName(event);
  const id=event.identifier||[normalize(event.title).toLowerCase(),+new Date(event.endDate),!!event.isAllDay];
  return JSON.stringify([calendar,id,start]);
}
function validEvent(e){
  return !!e&&e.startDate!=null&&e.endDate!=null&&Number.isFinite(+new Date(e.startDate))&&Number.isFinite(+new Date(e.endDate));
}
function calName(x){return x.calendar&&x.calendar.title?normalize(x.calendar.title):"";}
function mkCard(p){const c=p.addStack();c.layoutVertically();c.backgroundColor=C.card;c.cornerRadius=14;c.setPadding(10,11,10,11);return c;}
function section(p,symbol,title,color){const r=p.addStack();r.centerAlignContent();icon(r,symbol,color,12);r.addSpacer(5);const t=r.addText(title);t.font=Font.boldSystemFont(12);t.textColor=C.text;return r;}

// Bound independent reads so one stalled native API does not hide the others.
function componentGuard(label,start,ms){
  return new Promise(resolve=>{
    let done=false,timer=null;
    const expiresAt=Date.now()+ms;
    const active=()=>!done&&Date.now()<expiresAt&&(typeof __ORE_ACTIVE__!=="function"||__ORE_ACTIVE__());
    const finish=(ok,value,reason)=>{
      if(done)return;
      done=true;try{if(timer)timer.invalidate();}catch(_){}
      if(!ok)console.log("[component] "+label+"="+reason);
      resolve({ok,value,reason});
    };
    try{
      if(typeof Timer==="undefined"||typeof Timer.schedule!=="function"){
        finish(false,null,"timer-unavailable");return;
      }
      timer=Timer.schedule(ms,false,()=>finish(false,null,"timeout"));
      if(!active()){finish(false,null,"failed");return;}
      Promise.resolve(start(active)).then(value=>active()?finish(true,value,"ok"):finish(false,null,"timeout"),()=>finish(false,null,"failed"));
    }catch(_){finish(false,null,"failed");}
  });
}
async function calendarRead(start,end,label){
  const result=await componentGuard(label,()=>CalendarEvent.between(start,end),config.runsInWidget?3000:5000);
  if(!result.ok||!Array.isArray(result.value))throw new Error("Calendar unavailable");
  return result.value;
}
function fallbackPosition(reason){
  const lat=coordinateOrNull(CFG.fallbackLat,-90,90),lon=coordinateOrNull(CFG.fallbackLon,-180,180);
  const configured=lat!==null&&lon!==null;
  return {ok:false,cityOK:false,configured,city:configured?(normalize(CFG.fallbackCity)||"予備地点"):"位置情報未取得",
    lat,lon,reason,locationReason:reason,geocodeReason:"not-requested"};
}
function publishDashboard(widget,family){
  if(typeof __ORE_STAGE__==="function"){__ORE_STAGE__(widget,family);return;}
  if(config.runsInWidget){Script.setWidget(widget);return;}
  return family==="large"?widget.presentLarge():widget.presentMedium();
}
async function getCoordinates(){
  const widget=config.runsInWidget;
  const staged=typeof __ORE_STAGE__==="function";
  const fixBudget=widget?(staged?4000:6000):(staged?6000:12000);
  const cityBudget=widget?1500:2000;
  const finishBy=Date.now()+(staged?(widget?4300:6300):fixBudget+cityBudget);
  const fix=await componentGuard("position",async active=>{
    Location.setAccuracyToThreeKilometers();
    for(let attempt=0;attempt<2&&active();attempt++){
      let loc;
      try{
        loc=await Location.current();
      }catch(error){
        const message=String(error?.message||error);
        if(attempt===1||/denied|not authori[sz]ed|restrict|拒否|許可されていません/i.test(message))throw error;
        continue;
      }
      const lat=coordinateOrNull(loc?.latitude,-90,90),lon=coordinateOrNull(loc?.longitude,-180,180);
      if(lat!==null&&lon!==null&&!(loc.horizontalAccuracy<0))return {lat,lon};
    }
    return null;
  },fixBudget);
  if(!fix.ok||!fix.value)return fallbackPosition(fix.ok?"invalid-coordinates":fix.reason);
  return {ok:true,...fix.value,cityLookupUntil:Math.min(finishBy,Date.now()+cityBudget)};
}
async function resolveCity(coordinates){
  if(!coordinates.ok)return coordinates;
  const {lat,lon,cityLookupUntil}=coordinates;
  // Keep the fix even when a slow city lookup exhausts its own time allowance.
  const remaining=cityLookupUntil-Date.now();
  const geocode=remaining>0
    ?await componentGuard("geocode",()=>Location.reverseGeocode(lat,lon,"ja_JP"),remaining)
    :{ok:false,reason:"timeout"};
  const place=geocode.ok&&Array.isArray(geocode.value)?geocode.value[0]:null;
  const city=place&&((typeof place.locality==="string"?normalize(place.locality):"")||(typeof place.subLocality==="string"?normalize(place.subLocality):""));
  const geocodeReason=!geocode.ok?geocode.reason:!place?"empty-result":city?"ok":"name-missing";
  return {ok:true,cityOK:!!city,city:city||UNRESOLVED_CITY,lat,lon,
    reason:city?"":"geocode-unavailable",locationReason:"ok",geocodeReason};
}

// Stage-only diagnostics: no coordinates, city, native error text or user settings.
// A generic native rejection is "failed", not an unverified permission diagnosis.
function locationDiagnostic(pos){
  const known=new Set(["ok","failed","timeout","timer-unavailable","invalid-coordinates","not-requested","empty-result","name-missing"]);
  const safe=value=>known.has(value)?value:"unknown";
  return "[location] source="+(pos.ok?"current":"fallback")+
    " gps="+safe(pos.locationReason)+" geocode="+safe(pos.geocodeReason);
}

// The age threshold is a display safety policy, not a forecast-accuracy claim.
const WEATHER_MAX_AGE_MS=90*60*1000;
const WEATHER_FUTURE_TOLERANCE_MS=15*60*1000;
function weatherTimestamp(value,offsetSeconds){
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?$/.exec(String(value||""));
  if(!m||!parseISODate(m[1]+"-"+m[2]+"-"+m[3])||+m[4]>23||+m[5]>59||+(m[6]||0)>59)return null;
  let offset=numberOrNull(offsetSeconds);
  if(m[7]){
    if(m[7]==="Z")offset=0;
    else{
      const tz=/^([+-])(\d{2}):?(\d{2})$/.exec(m[7]);
      if(+tz[2]>14||+tz[3]>59||(+tz[2]===14&&+tz[3]!==0))return null;
      offset=(tz[1]==="-"?-1:1)*(+tz[2]*3600 + +tz[3]*60);
    }
  }
  if(offset===null||!Number.isInteger(offset)||Math.abs(offset)>14*3600)return null;
  const ms=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+(m[6]||0))-offset*1000;
  return Number.isFinite(ms)?new Date(ms):null;
}
function weatherFailureText(weather){
  if(weather.stale)return "天気データ古い";
  if(weather.timeUnverified)return "天気時刻不明";
  return "天気を取得できません";
}
function dailyRainLabel(weather){
  const rain=precipitationProbabilityOrNull(weather.rain);
  const otherDay=weather.localDate&&weather.localDate!==isoDay(RUN_NOW);
  const label=(weather.fromCache?"前回":otherDay?"":"今日")+(otherDay?fmtDate(parseISODate(weather.localDate)):"")+"降水";
  return rain===null?label+"不明":label+Math.round(rain)+"%";
}
function scheduleFailureText(events,future){
  if(!events.ok&&!future.ok)return "予定を取得できません";
  if(!events.ok)return "今日の予定を取得できません";
  if(!future.ok)return "明日以降の予定を取得できません";
  return "";
}
function renderReceipt(){
  // Loader v1.4 only saves code after the widget or preview was actually produced.
  // Older installed loaders can keep running this main without modification.
  return {dashboard:"ore-dashboard",version:VERSION,rendered:true};
}
// v1.83: at most two requests; a separate, local, last-good weather cache.
// Source time, location scope and daily validity are revalidated on every cache read.
const WEATHER_REQUEST_SECONDS=4;
const WEATHER_REQUEST_WALL_MS=4500;
const WEATHER_CACHE_SCHEMA=1;
const WEATHER_CACHE_MAX_BYTES=64000;
function weatherUnavailable(reason="unavailable"){
  return Object.assign({ok:false,partial:true,stale:false,timeUnverified:false,
    temp:null,code:-1,isDay:null,currentPrecip:null,currentRain:null,currentShowers:null,currentSnowfall:null,
    max:null,min:null,rain:null,daily:[],localDate:isoDay(RUN_NOW),sourceTime:"",apiLat:null,apiLon:null},{errorReason:reason,fromCache:false});
}
function forecastForDate(daily,localDate){
  const base=parseISODate(localDate);
  const days=[0,1,2,3].map(n=>daily.find(day=>day.date===isoDay(addDays(base,n))));
  const first=days[0]||{};
  return {max:first.max??null,min:first.min??null,rain:first.rain??null,
    partial:days.some(day=>!day||[day.code,day.max,day.min,day.rain].some(x=>x===null))};
}
function parseWeatherPayload(j,receivedAt=new Date()){
  const missing=weatherUnavailable("invalid-data");
  try{
    if(!j||typeof j!=="object"||Array.isArray(j)||j.error||!j.current||typeof j.current!=="object"||Array.isArray(j.current))return missing;
    const expectedUnits={temperature_2m:"°C",temperature_2m_max:"°C",temperature_2m_min:"°C",precipitation_probability_max:"%"};
    for(const units of [j.current_units,j.daily_units]){
      if(units&&Object.keys(expectedUnits).some(k=>units[k]!=null&&units[k]!==expectedUnits[k]))return missing;
    }
    const rawOffset=numberOrNull(j.utc_offset_seconds);
    const offset=rawOffset!==null&&Number.isInteger(rawOffset)&&Math.abs(rawOffset)<=14*3600?rawOffset:null;
    const localDate=offset===null?isoDay(receivedAt):new Date(receivedAt.getTime()+offset*1000).toISOString().slice(0,10);
    const validAt=weatherTimestamp(j.current.time,offset);
    const localStamp=validAt&&offset!==null?new Date(+validAt+offset*1000).toISOString().slice(0,19):String(j.current.time||"");
    const ageMs=validAt?receivedAt.getTime()-validAt.getTime():null;
    const stale=ageMs!==null&&ageMs>WEATHER_MAX_AGE_MS;
    const timeUnverified=validAt===null||offset===null||(ageMs!==null&&ageMs < -WEATHER_FUTURE_TOLERANCE_MS);
    const d=j.daily||{};
    const read=(key,i)=>Array.isArray(d[key])?d[key][i]:null;
    const daily=(Array.isArray(d.time)?d.time:[]).map((date,i)=>{
      const code=weatherCodeOrNull(read("weather_code",i));
      const max=temperatureOrNull(read("temperature_2m_max",i));
      const min=temperatureOrNull(read("temperature_2m_min",i));
      const rain=precipitationProbabilityOrNull(read("precipitation_probability_max",i));
      const coherent=max===null||min===null||max>=min;
      return {date,code,max:coherent&&max!==null?Math.round(max):null,min:coherent&&min!==null?Math.round(min):null,
        rain:rain===null?null:Math.round(rain)};
    }).filter(day=>parseISODate(day.date));
    const tempRaw=temperatureOrNull(j.current.temperature_2m);
    const temp=tempRaw===null?null:Math.round(tempRaw),code=weatherCodeOrNull(j.current.weather_code);
    const isDay=j.current.is_day===0?false:j.current.is_day===1?true:null;
    const currentPrecip=precipitationAmountOrNull(j.current.precipitation);
    const currentRain=precipitationAmountOrNull(j.current.rain);
    const currentShowers=precipitationAmountOrNull(j.current.showers);
    const currentSnowfall=precipitationAmountOrNull(j.current.snowfall);
    const {max,min,rain,partial}=forecastForDate(daily,localDate);
    return {ok:temp!==null&&code!==null,partial:partial||stale||timeUnverified,stale,timeUnverified,temp,code:code===null?-1:code,isDay,
      currentPrecip,currentRain,currentShowers,currentSnowfall,
      max,min,rain,daily,localDate,offset,
      validAt,receivedAt,sourceTime:localStamp,sourceLocalDate:localStamp.slice(0,10),
      apiLat:coordinateOrNull(j.latitude,-90,90),apiLon:coordinateOrNull(j.longitude,-180,180)};
  }catch(_){return missing;}
}
function usableWeather(value){return !!value&&value.ok&&!value.stale&&!value.timeUnverified;}
function weatherExpiresAt(weather){
  const since=weather.fromCache?Math.min(+weather.receivedAt,+weather.validAt):+weather.validAt;
  // The sample is valid through the inclusive 90-minute boundary.
  return since+WEATHER_MAX_AGE_MS+1;
}
function weatherForDisplay(weather,now){
  if(!usableWeather(weather))return weather;
  if(+now>=weatherExpiresAt(weather))return {...weather,stale:true,partial:true};
  const localDate=new Date(+now+weather.offset*1000).toISOString().slice(0,10);
  if(localDate===weather.localDate)return weather;
  if(weather.fromCache)return weatherUnavailable("expired");
  return {...weather,...forecastForDate(weather.daily,localDate),localDate};
}
function weatherPayloadReason(value){
  if(value.stale)return "stale";
  if(value.timeUnverified)return "unverified-time";
  return "invalid-data";
}
function weatherStatus(request){
  try{const n=request.response&&request.response.statusCode;return Number.isInteger(n)&&n>=100&&n<=599?n:null;}catch(_){return null;}
}
function weatherHasRetryAfter(request){
  try{return Object.keys(request.response&&request.response.headers||{}).some(key=>key.toLowerCase()==="retry-after");}catch(_){return false;}
}
function weatherHTTPFailure(request){
  const status=weatherStatus(request);
  if(status===null||(status>=200&&status<300))return null;
  return {ok:false,reason:status===429?"rate-limit":"http",status,
    retryable:(status===408||status>=500)&&!weatherHasRetryAfter(request)};
}
function weatherRequest(url){
  // timeoutInterval is an idle timeout. Timer additionally bounds our await when available.
  // A wall timeout does not cancel native I/O, so it does not start a concurrent retry.
  return new Promise(resolve=>{
    let request,timer=null,settled=false;
    const finish=result=>{if(settled)return;settled=true;try{if(timer)timer.invalidate();}catch(_){}resolve(result);};
    try{
      request=new Request(url);request.timeoutInterval=WEATHER_REQUEST_SECONDS;
      try{
        if(typeof Timer!=="undefined"&&typeof Timer.schedule==="function")
          timer=Timer.schedule(WEATHER_REQUEST_WALL_MS,false,()=>finish({ok:false,reason:"time-budget",status:null,retryable:false}));
      }catch(_){} // Native request timeout still applies; GPS has its own policy.
      Promise.resolve().then(()=>request.loadJSON()).then(data=>{
        const http=weatherHTTPFailure(request);
        finish(http||{ok:true,data,status:weatherStatus(request)});
      },error=>{
        const http=weatherHTTPFailure(request);if(http){finish(http);return;}
        // Classify locally, but never log raw messages/URLs/provider bodies.
        const message=String(error&&error.message||"");
        const reason=/timed?\s*out|timeout|タイムアウト/i.test(message)?"timeout":
          error&&error.name==="SyntaxError"||/json|unexpected\s+(?:token|end)/i.test(message)?"invalid-json":"network";
        finish({ok:false,reason,status:weatherStatus(request),retryable:true});
      });
    }catch(_){finish({ok:false,reason:"request-unavailable",status:null,retryable:false});}
  });
}
function weatherRetryPause(){
  return new Promise(resolve=>{
    try{
      if(typeof Timer==="undefined"||typeof Timer.schedule!=="function"){resolve();return;}
      let timer=Timer.schedule(250,false,()=>{try{timer.invalidate();}catch(_){}resolve();});
    }catch(_){resolve();}
  });
}
function weatherLocationKey(pos){
  const lat=coordinateOrNull(pos&&pos.lat,-90,90),lon=coordinateOrNull(pos&&pos.lon,-180,180);
  if(lat===null||lon===null)return null;
  // Preserve the v1 cache key so existing entries remain usable.
  // The key is stored only locally, never included in diagnostics or public files.
  return [pos.ok?"current":"fallback",lat.toFixed(2),lon.toFixed(2),normalize(pos.city)].join("|");
}
function weatherCacheAccess(){
  const fm=FileManager.local(),dir=fm.joinPath(fm.documentsDirectory(),"ore-dashboard-weather");
  return {fm,dir,path:fm.joinPath(dir,"last-good-v1.json")};
}
function weatherCacheEligible(weather,now){
  if(!usableWeather(weather)||weather.sourceLocalDate!==weather.localDate)return false;
  const age=+now-+weather.validAt;
  return Number.isFinite(age)&&age>=-WEATHER_FUTURE_TOLERANCE_MS&&age<=WEATHER_MAX_AGE_MS;
}
function completeWeek(weather){
  const base=parseISODate(weather.localDate);
  return base&&[0,1,2,3,4,5].every(n=>{
    const matches=weather.daily.filter(d=>d.date===isoDay(addDays(base,n)));
    return matches.length===1&&[matches[0].code,matches[0].max,matches[0].min,matches[0].rain].every(x=>x!==null);
  });
}
function weatherSlotPrefix(key){
  let hash=2166136261;
  for(let i=0;i<key.length;i++)hash=Math.imul(hash^key.charCodeAt(i),16777619);
  return "model-"+(hash>>>0).toString(16)+"-";
}
function readWeatherEntry(fm,path,key,now,allowUnnamed){
  if(typeof fm.fileSize==="function"&&fm.fileSize(path)>WEATHER_CACHE_MAX_BYTES)return {reason:"invalid-cache"};
  const text=fm.readString(path);
  if(typeof text!=="string"||text.length>WEATHER_CACHE_MAX_BYTES)return {reason:"invalid-cache"};
  const entry=JSON.parse(text);
  if(!entry||entry.schema!==WEATHER_CACHE_SCHEMA||entry.provider!=="open-meteo-nearest-v1"||typeof entry.key!=="string")return {reason:"invalid-cache"};
  if(entry.key!==key){
    const cell=key.split("|").slice(0,3).join("|")+"|";
    if(!allowUnnamed||!entry.key.startsWith(cell))return {reason:"location-mismatch"};
    const storedCity=entry.key.slice(cell.length),requestedCity=key.slice(cell.length);
    if(!storedCity||(storedCity!==UNRESOLVED_CITY&&requestedCity!==UNRESOLVED_CITY))return {reason:"location-mismatch"};
  }
  if(!Number.isFinite(entry.savedAt)||entry.savedAt>+now||+now-entry.savedAt>WEATHER_MAX_AGE_MS)return {reason:"expired"};
  const weather=parseWeatherPayload(entry.payload,now);
  if(!weatherCacheEligible(weather,now)||!completeWeek(weather))return {reason:weather.stale?"expired":"invalid-cache"};
  // Preserve the real fetch time. A cache read never extends savedAt or sourceTime.
  weather.receivedAt=new Date(entry.savedAt);weather.fromCache=true;
  return {weather,reason:"hit",key:entry.key,payload:entry.payload};
}
function readWeatherCache(pos,now=new Date()){
  try{
    const key=weatherLocationKey(pos);if(key===null)return {reason:"invalid-position"};
    const {fm,dir,path}=weatherCacheAccess();
    const prefix=weatherSlotPrefix(key);
    const allowUnnamed=pos.ok===true;
    const unnamedPrefix=allowUnnamed?weatherSlotPrefix(weatherLocationKey({...pos,city:UNRESOLVED_CITY})):null;
    const slots=typeof fm.listContents==="function"&&fm.fileExists(dir)?fm.listContents(dir).filter(name=>{
      const match=/^model-[0-9a-f]+-(\d{13})\.json$/.exec(name);
      if(!match)return false;
      if(name.startsWith(prefix))return true;
      // Older filenames hash the city. Search other recent slots only for a missing city.
      const age=+now-Number(match[1]);
      return allowUnnamed&&(pos.city===UNRESOLVED_CITY||name.startsWith(unnamedPrefix))&&
        age>=-WEATHER_FUTURE_TOLERANCE_MS&&age<=WEATHER_MAX_AGE_MS;
    }).sort().reverse():[];
    let last={reason:"missing"};
    // Validate the full scope in the entry as well as its filename. Legacy
    // last-good-v1.json remains readable on the first offline run after upgrade.
    const paths=slots.map(name=>fm.joinPath(dir,name));
    if(fm.fileExists(path))paths.push(path);
    let newest=null;
    for(const candidate of paths){
      let result;
      try{result=readWeatherEntry(fm,candidate,key,now,allowUnnamed);}catch(_){result={reason:"read-failed"};}
      if(result.weather&&(!newest||+result.weather.validAt>+newest.weather.validAt))newest=result;
      if(!result.weather)last=result;
    }
    return newest||last;
  }catch(_){return {reason:"read-failed"};}
}
function cacheWeatherPayload(data){
  // Store only the exact provider fields consumed by the renderer, never arbitrary response extras.
  const current={},daily={};
  for(const key of ["time","temperature_2m","weather_code","is_day","precipitation","rain","showers","snowfall"])
    current[key]=data.current[key];
  for(const key of ["time","weather_code","temperature_2m_max","temperature_2m_min","precipitation_probability_max"])
    daily[key]=Array.isArray(data.daily&&data.daily[key])?data.daily[key].slice(0,7):[];
  return {utc_offset_seconds:data.utc_offset_seconds,latitude:data.latitude,longitude:data.longitude,current,daily};
}
function saveWeatherCache(pos,data,weather){
  const now=new Date();
  if(!weatherCacheEligible(weather,now)||weather.partial)return "not-eligible";
  // Do not replace a complete last-good bundle with a partial six-day forecast.
  const payload=cacheWeatherPayload(data);
  if(!completeWeek(weather)||!completeWeek(parseWeatherPayload(payload,now)))return "not-eligible";
  let storage,temp;
  try{
    const key=weatherLocationKey(pos);if(key===null)return "not-eligible";
    storage=weatherCacheAccess();const {fm,dir,path}=storage;
    // A complete temporary file is required. Never fall back to overwriting last-good in place.
    if(typeof fm.move!=="function"||typeof fm.remove!=="function")return "unavailable";
    if(!fm.fileExists(dir))fm.createDirectory(dir,true);
    const entry={schema:WEATHER_CACHE_SCHEMA,provider:"open-meteo-nearest-v1",key,savedAt:+now,payload};
    const text=JSON.stringify(entry);if(text.length>WEATHER_CACHE_MAX_BYTES)return "too-large";
    const slots=typeof fm.listContents==="function";
    const target=slots?fm.joinPath(dir,weatherSlotPrefix(key)+(+weather.validAt)+".json"):path;
    // A five-minute refresh can receive exactly the same provider data more than once.
    if(fm.fileExists(target)){
      const latest=readWeatherCache(pos,now);
      if(latest.weather&&+latest.weather.validAt>+weather.validAt)return "older-model";
      if(latest.key===key&&JSON.stringify(latest.payload)===JSON.stringify(payload))return "unchanged";
    }
    temp=fm.joinPath(dir,"pending-"+Date.now()+"-"+Math.random().toString(36).slice(2)+".json");
    fm.writeString(temp,text);
    if(fm.readString(temp)!==text)throw new Error("Unverified cache write");
    const previous=readWeatherCache(pos,now);
    if(previous.reason==="read-failed")return "write-failed";
    if(previous.weather&&+previous.weather.validAt>+weather.validAt)return "older-model";
    fm.move(temp,target);temp=null;
    if(slots){
      // Only remove expired files created by this writer family.
      for(const name of fm.listContents(dir)){
        const match=/^model-[0-9a-f]+-(\d{13})\.json$/.exec(name);
        if(match&&+now-Number(match[1])>WEATHER_MAX_AGE_MS){
          try{fm.remove(fm.joinPath(dir,name));}catch(_){}
        }
      }
    }
    return "saved";
  }catch(_){return "write-failed";}
  finally{if(temp&&storage){try{if(storage.fm.fileExists(temp))storage.fm.remove(temp);}catch(_){}}}
}
function weatherFetchLog(result){
  // All values are closed enums or numbers. No precise location, URL or provider error body.
  const reasons=new Set(["none","recovered","invalid-position","invalid-data","stale","unverified-time","http","rate-limit","timeout","time-budget","network","invalid-json","request-unavailable","api-error","older-model"]);
  const caches=new Set(["unused","missing","hit","expired","location-mismatch","invalid-position","invalid-cache","read-failed"]);
  const saves=new Set(["not-attempted","saved","unchanged","not-eligible","unavailable","too-large","write-failed","older-model"]);
  console.log("[weather-fetch] source="+(["network","cache","none"].includes(result.source)?result.source:"none")+
    " attempts="+(Number.isInteger(result.attempts)?result.attempts:"unknown")+
    " reason="+(reasons.has(result.reason)?result.reason:"invalid-data")+
    " http="+(Number.isInteger(result.status)?result.status:"none")+
    " cache="+(caches.has(result.cache)?result.cache:"unused")+
    " save="+(saves.has(result.save)?result.save:"not-attempted"));
}
async function getWeather(coordinates,active=()=>true,namedPosition=coordinates){
  if(!active())return weatherUnavailable("time-budget");
  if(weatherLocationKey(coordinates)===null){
    weatherFetchLog({source:"none",attempts:0,reason:"invalid-position"});
    return weatherUnavailable("invalid-position");
  }
  const url="https://api.open-meteo.com/v1/forecast?latitude="+coordinates.lat+"&longitude="+coordinates.lon+"&current=temperature_2m,weather_code,is_day,precipitation,rain,showers,snowfall&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=celsius&timezone=auto&forecast_days=7&cell_selection=nearest";
  let attempts=0,last={reason:"network",status:null},failedWeather=null;
  for(let attempt=0;attempt<2;attempt++){
    attempts++;
    const response=await weatherRequest(url);
    if(!active())return weatherUnavailable("time-budget");
    if(response.ok){
      const weather=parseWeatherPayload(response.data);
      if(usableWeather(weather)){
        const pos=await namedPosition;
        if(!active())return weatherUnavailable("time-budget");
        const save=saveWeatherCache(pos,response.data,weather);
        if(save!=="saved"&&save!=="unchanged"){
          const latest=readWeatherCache(pos);
          if(latest.weather&&+latest.weather.validAt>+weather.validAt){
            weatherFetchLog({source:"cache",attempts,reason:"older-model",status:response.status,cache:"hit",save});
            return latest.weather;
          }
        }
        weather.fromCache=false;
        weatherFetchLog({source:"network",attempts,reason:attempt?"recovered":"none",status:response.status,cache:"unused",save});
        return weather;
      }
      failedWeather=weather;
      last={reason:response.data?.error?"api-error":weatherPayloadReason(weather),status:response.status,retryable:!response.data?.error};
    }else last=response;
    if(attempt!==0||!last.retryable)break;
    await weatherRetryPause();
    if(!active())return weatherUnavailable("time-budget");
  }
  const pos=await namedPosition;
  if(!active())return weatherUnavailable("time-budget");
  const cached=readWeatherCache(pos);
  weatherFetchLog({source:cached.weather?"cache":"none",attempts,reason:last.reason,status:last.status,cache:cached.reason});
  if(cached.weather){cached.weather.fetchFailure=last.reason;return cached.weather;}
  return failedWeather||weatherUnavailable(last.reason);
}


function weatherInfo(code){
  if(code===0)return ["快晴","sun.max.fill"];
  if(code===1)return ["晴れ","cloud.sun.fill"];
  if(code===2)return ["一部曇り","cloud.sun.fill"];
  if(code===3)return ["くもり","cloud.fill"];
  if([45,48].includes(code))return ["霧","cloud.fog.fill"];
  if([56,57].includes(code))return ["着氷性霧雨","cloud.drizzle.fill"];
  if([66,67].includes(code))return ["着氷性の雨","cloud.rain.fill"];
  if([51,53,55].includes(code))return ["霧雨","cloud.drizzle.fill"];
  if([61,63,65,80,81,82].includes(code))return ["雨","cloud.rain.fill"];
  if([71,73,75,77,85,86].includes(code))return ["雪","cloud.snow.fill"];
  if([95,96,99].includes(code))return ["雷雨","cloud.bolt.rain.fill"];
  return ["不明","questionmark.circle.fill"];
}

async function getEvents(){
  try{
    const now=new Date(RUN_NOW);
    // Use the same calendar-day snapshot as the header and upcoming query.
    // A slow location request can cross midnight before this read starts.
    const list=await calendarRead(dayStart(now),addDays(dayStart(now),1),"calendar-today");
    const seen=new Set();

    const all=list.filter(validEvent)
      .filter(e=>!isHolidayCalendarTitle(calName(e)))
      .filter(e=>!isInactiveTitle(e.title))
      .filter(e=>!isDeadlineEvent(e))
      .filter(e=>isAllDayLikeEvent(e)||e.endDate>now||(hasUnannouncedTime(e)&&sameCalendarDay(new Date(e.startDate),now)))
      .sort((a,b)=>{
        const aa=isAllDayLikeEvent(a),bb=isAllDayLikeEvent(b);
        if(aa&&!bb)return -1;
        if(!aa&&bb)return 1;
        return a.startDate-b.startDate;
      })
      .filter(e=>{
        const key=eventKey(e);
        if(seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    return {ok:list.every(validEvent),total:all.length,items:all};
  }catch(_){return {ok:false,total:0,items:[]};}
}

// Canonicalize only for classification. Keep the original spelling on the widget.
function deadlineWords(text){
  return normalize(text)
    .replace(/申し込み?|申込み/g,"申込")
    .replace(/締め?切り?|〆切り?/g,"締切")
    .replace(/(申込|申請|受付|提出|応募|回答|予約|入金|支払|登録)\s*〆(?![ぁ-んァ-ヶ一-龠])/g,"$1締切")
    .replace(/無期限|(?:期限|締切)日?\s*(?:[はがもの：:]\s*)?(?:設定\s*(?:[はが：:]\s*)?)?(?:なし|無し|ナシ|ありません|ございません|ない)/g," ");
}
function isDeadlineText(text){
  return /締切|期限|最終日|必着/.test(deadlineWords(text));
}

function cleanDeadlineTitle(title,date){
  let v=normalize(title);
  v=v.replace(/^放送大学\s*[|｜:：\-]*\s*/,"");
  if(date&&!/[（(][^（）()]*回\s*[）)]/.test(v)){
    const m=date.getMonth()+1,d=date.getDate();
    // Remove a redundant standalone date only. Embedded dates can describe a course or range.
    const tokens=v.split(" ");
    v=tokens.filter((token,i)=>{
      if(token!==m+"/"+d&&token!==m+"月"+d+"日")return true;
      const before=tokens[i-1]||"",after=tokens[i+1]||"";
      return /[\/／年〜～~–—−-]$/.test(before)||/^(?:[\/／〜～~–—−-]|から|まで)/.test(after);
    }).join(" ");
  }
  return normalize(v)||"重要期限";
}

async function getImportantDeadlines(){
  const out={ok:false,items:[]};
  try{
    const now=new Date(RUN_NOW);
    const start=dayStart(now);
    // The exclusive end includes the entire last display day, even across DST.
    const visibleEnd=addDays(start,Number(CFG.deadlineDisplayDays)+1);
    const endSearch=new Date(Math.min(+visibleEnd,+addDays(now,CFG.deadlineLookAheadDays)));
    const es=await calendarRead(start,endSearch,"calendar-deadlines");
    out.ok=true;

    const seen=new Set();
    for(const e of es){
      if(!validEvent(e)){out.partial=true;continue;}
      const calendarTitle=calName(e);
      if(isHolidayCalendarTitle(calendarTitle)) continue;

      const title=normalize(e.title);
      if(!title || isInactiveTitle(title)) continue;

      // 説明欄に別日の「期限」が書かれていても、そのイベント自体を期限扱いしない。
      // 重要期限はイベント名が期限を明示しているものだけを採用する。
      if(!isDeadlineEvent(e)) continue;

      const date=new Date(e.startDate);
      const cleaned=cleanDeadlineTitle(title,date);
      const key=eventKey(e);
      if(seen.has(key)) continue;
      seen.add(key);

      out.items.push({
        title:cleaned,
        rawTitle:title,
        date,
        allDay:e.isAllDay===true,
        hasTime:e.isAllDay===false&&!hasUnannouncedTime(e),
        timeUnknown:hasUnannouncedTime(e),
        color:C.red,
        source:calendarTitle||"カレンダー"
      });
    }

    out.items=out.items
      .filter(x=>x.date>=dayStart(now))
      .sort((a,b)=>a.date-b.date);

  }catch(_){out.ok=false;}

  return out;
}


function isHolidayCalendarTitle(title){
  const t=normalize(title).toLowerCase();
  return t.includes("祝日") || t.includes("holiday");
}

function isInactiveTitle(title){
  const t=normalize(title);
  // Explicit status markers also work after a calendar/category prefix.
  if(/[【\[(（]\s*(?:完了|中止|取消|キャンセル|cancelled|canceled)\s*[】\])）]/iu.test(t))return true;
  return /(?:^|[|｜\s])(?:✅|☑️?|完了[：:\s]|中止[：:\s]|取消[：:\s]|キャンセル[：:\s])/u.test(t);
}

function stripLeadingSportEmoji(value){
  const cps=Array.from(normalize(value));
  const sports=new Set(["🥊","🥋","⚽"]);
  while(cps.length){
    const cp=cps[0];
    if(sports.has(cp) || cp==="\uFE0E" || cp==="\uFE0F" || cp==="\uFFFD"){
      cps.shift();
      continue;
    }
    break;
  }
  return cps.join("").trim();
}

function hasFlagEmoji(value){
  return Array.from(String(value||"")).some(ch=>{
    const cp=ch.codePointAt(0);
    return cp>=0x1F1E6 && cp<=0x1F1FF;
  });
}


function isCombatEvent(title,calendarTitle=""){
  if(isInactiveTitle(title)) return false;

  const clean=normalize(title);
  const first=Array.from(clean)[0]||"";
  if(first==="🥊" || first==="🥋") return true;

  const t=(clean+" "+normalize(calendarTitle)).toLowerCase();
  const patterns=[
    /(^|\s|[^a-z0-9])ufc([^a-z0-9]|$)/,
    /rizin/,
    /(^|\s|[^a-z0-9])mma([^a-z0-9]|$)/,
    /(^|\s|[^a-z0-9])pfl([^a-z0-9]|$)/,
    /bellator/,
    /one\s+(championship|samurai|fight\s*night)/,
    /k[- ]?1/,
    /knock\s*out/,
    /(^|\s|[^a-z0-9])rise\s*\d|rise\s+world\s+series/,
    /prime\s*video\s*boxing/,
    /boxing/,
    /ボクシング/,
    /格闘技/,
    /修斗/,
    /pancrase/,
    /deep\s*\d|deep\s*jewels/
  ];
  return patterns.some(r=>r.test(t));
}

function isSoccerEvent(title,calendarTitle="",notes=""){
  if(isInactiveTitle(title)) return false;

  const raw=normalize(title);
  const t=(raw+" "+normalize(calendarTitle)+" "+normalize(notes)).toLowerCase();

  if(t.includes("fotmob") || t.includes("fotmob.com")) return true;
  if(t.includes("⚽") || t.includes("サッカー") || t.includes("football") || t.includes("soccer")) return true;

  // 国代表は国名だけで判定せず、旗＋対戦区切りがある試合タイトルだけ拾う。
  if(hasFlagEmoji(raw) && /(\s-\s|\svs\.?\s|\sv\s)/i.test(raw)) return true;

  const known=[
    "manchester united","manchester city","liverpool","arsenal","chelsea","tottenham",
    "real madrid","atlético madrid","atletico madrid","barcelona","bayern","dortmund",
    "inter milan","ac milan","juventus","paris saint-germain","psg","augsburg"
  ];
  return known.some(k=>t.includes(k)) && /(\s-\s|\svs\.?\s|\sv\s)/i.test(raw);
}

function isAllDayLikeEvent(e){
  if(e.isAllDay===true)return true;
  if(e.isAllDay===false)return false;

  const start=new Date(e.startDate);
  const end=new Date(e.endDate);
  const midnight=start.getHours()===0 && start.getMinutes()===0;
  const duration=end-start;

  return midnight && duration>=23*60*60*1000 && duration<=25*60*60*1000;
}

function upcomingPriority(item){
  if(item.source==="家族") return 0;
  if(item.source==="予定") return 1;
  return 2;
}

async function getUpcomingNext(ann){
  const now=new Date(RUN_NOW);
  const start=addDays(dayStart(now),1);
  const end=addDays(start,30);
  const out=[];
  let calendarOK=false;

  try{
    const es=await calendarRead(start,end,"calendar-future");
    calendarOK=true;
    for(const e of es){
      if(!validEvent(e)){calendarOK=false;continue;}
      const d=new Date(e.startDate);
      if(d<start || d>=end) continue;

      const calendarTitle=calName(e);
      if(isHolidayCalendarTitle(calendarTitle)) continue;

      const title=normalize(e.title);
      if(!title || isInactiveTitle(title)) continue;

      // Use the same classifier as the deadline list. Notes can mention another deadline.
      if(isDeadlineEvent(e)) continue;

      out.push({
        title,
        date:d,
        key:eventKey(e),
        endDate:new Date(e.endDate),
        allDay:isAllDayLikeEvent(e),
        source:"予定",
        kind:"予定",
        color:C.blue,
        combat:isCombatEvent(title,calendarTitle),
        soccer:isSoccerEvent(title,calendarTitle,e.notes)
      });
    }
  }catch(_){calendarOK=false;}

  if(ann && ann.date>=dayStart(now) && ann.date<end){
    out.push({
      title:"結婚記念日",
      date:ann.date,
      allDay:true,
      today:sameCalendarDay(ann.date,now),
      source:"家族",
      kind:"予定",
      color:C.orange
    });
  }

  const seen=new Set();
  const items=out
    .sort((a,b)=>{
      const da=dayStart(a.date)-dayStart(b.date);
      if(da!==0) return da;
      const p=upcomingPriority(a)-upcomingPriority(b);
      if(p!==0) return p;
      return a.date-b.date;
    })
    .filter(x=>{
      // 同じ日に同名イベントが複数あっても、開始時刻が違えば別予定として残す。
      const k=x.key||JSON.stringify([x.source,x.title,+x.date]);
      if(seen.has(k)) return false;
      seen.add(k);
      return true;
    });

  return {ok:calendarOK,items};
}

function upcomingDayLabel(d){
  const n=daysBetween(new Date(),d);
  if(n===1) return "明日";
  return fmtDate(d);
}

function deadlineColor(date){
  const n=daysBetween(RUN_NOW,date);
  if(n<=3) return C.red;
  if(n<=7) return C.orange;
  return C.sub;
}

// Both sizes preserve status/class/year and unknown suffixes before native ellipsis.
function eventDisplayTitle(item){
  let title=stripLeadingSportEmoji(item.title).replace(/[\uFE0E\uFE0F\uFFFD]/g,"").trim();
  if(item.soccer||item.combat)title=safeSoccerTitle(title);
  if(item.combat)title=title.replace(/\bK[- ]?1\s+WORLD\s+(?:GRAND\s+PRIX|GP)\b/gi,"K-1 WGP");
  return title;
}
function compactUpcomingTitle(item){return eventDisplayTitle(item);}

// Unknown suffixes are kept. Important tags go first so narrow rows do not hide them.
function safeSoccerTitle(value){
  const original=normalize(value), labels=[];
  const provider=/^(?:fotmob(?:\.com)?|フットモブ)$/i;
  const important=/^(?:中止|取消|キャンセル|延期|順延|中断|cancelled|canceled|postponed|suspended|U[-\s‐‑–]?\d{1,2}|女子|女子代表|男子|男子代表|women|men|women's|men's)$/i;
  const remember=label=>{
    if(!labels.some(x=>x.toLowerCase()===label.toLowerCase()))labels.push(label);
  };
  const cleaned=original.split(/[|｜]/).map(part=>{
    let text=normalize(part);
    if(provider.test(text))return "";
    if(important.test(text)){remember(text);return "";}
    text=text.replace(/[（(【\[]([^（）()【】\[\]]+)[）)】\]]/gu,(whole,inside)=>{
      const label=normalize(inside);
      if(provider.test(label))return "";
      if(important.test(label)){remember(label);return "";}
      return whole;
    });
    return normalize(text);
  }).filter(Boolean).join(" | ");
  return labels.map(label=>"【"+label+"】").join("")+(cleaned||(!labels.length?original:""));
}

// A fixed-size image avoids text-layout compression of a single emoji in a narrow cell.
// The image is rendered on-device with the system emoji font; it is not a downloaded asset.
const COMBAT_ICON_CACHE=new Map();
function combatIcon(parent,item,size=12){
  const emoji=combatEmoji(item);
  try{
    let image=COMBAT_ICON_CACHE.get(emoji);
    if(!image){
      const ctx=new DrawContext();ctx.size=new Size(32,32);
      ctx.opaque=false;ctx.respectScreenScale=true;
      ctx.setFont(Font.systemFont(24));ctx.setTextColor(new Color("#000000"));
      ctx.setTextAlignedCenter();ctx.drawTextInRect(emoji,new Rect(1,0,30,32));
      image=ctx.getImage();if(!image)throw new Error("Emoji image unavailable");
      COMBAT_ICON_CACHE.set(emoji,image);
    }
    const view=parent.addImage(image);view.imageSize=new Size(size,size);
    view.applyFittingContentMode();return view;
  }catch(_){
    // Retain a visible image marker when offscreen emoji drawing is unavailable.
    return icon(parent,emoji==="🥊"?"figure.boxing":"sportscourt",C.sub,size);
  }
}

function combatEmoji(it){
  const t=normalize(it.title).toLowerCase();
  if(t.includes("boxing") || t.includes("ボクシング") || t.includes("prime video boxing") || t.includes("pbc")) return "🥊";
  return "🥋";
}

function futureIconName(it){
  if(it.source==="家族" || normalize(it.title).includes("誕生日")) return "gift.fill";
  if(it.soccer) return "soccerball";
  return "calendar";
}

function futureIconColor(it){
  return C.sub;
}

function anniversary(){
  if(!CFG.anniversaryMonth || !CFG.anniversaryDay) return null;
  const n=new Date(RUN_NOW);let t=new Date(n.getFullYear(),CFG.anniversaryMonth-1,CFG.anniversaryDay);
  if(dayStart(t)<dayStart(n))t=new Date(n.getFullYear()+1,CFG.anniversaryMonth-1,CFG.anniversaryDay);
  return {date:t,days:daysBetween(n,t)};
}

// Shared audit fixes. No Calendar write APIs are used.
function numberOrNull(value){return typeof value==="number"&&Number.isFinite(value)?value:null;}
function boundedNumberOrNull(value,min,max){
  const n=numberOrNull(value);
  return n!==null&&n>=min&&n<=max?n:null;
}
const WMO_WEATHER_CODES=new Set([0,1,2,3,45,48,51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,99]);
function weatherCodeOrNull(value){
  const n=numberOrNull(value);
  return n!==null&&Number.isInteger(n)&&WMO_WEATHER_CODES.has(n)?n:null;
}
function temperatureOrNull(value){return boundedNumberOrNull(value,-100,70);}
function precipitationProbabilityOrNull(value){return boundedNumberOrNull(value,0,100);}
function precipitationAmountOrNull(value){return boundedNumberOrNull(value,0,1000);}
function coordinateOrNull(value,min,max){return boundedNumberOrNull(value,min,max);}
function roundedOrNull(value){const n=numberOrNull(value);return n===null?null:Math.round(n);}
function numberLabel(value){return numberOrNull(value)===null?"--":String(value);}
function parseISODate(value){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||""));
  if(!m)return null;
  const d=new Date(+m[1],+m[2]-1,+m[3]);
  return d.getFullYear()===+m[1]&&d.getMonth()===+m[2]-1&&d.getDate()===+m[3]?d:null;
}
function isoDay(date){return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");}
function timelineDay(date,now=RUN_NOW){
  const n=daysBetween(now,date);
  return n===0?"今日":n===1?"明日":fmtDate(date);
}
function isDeadlineEvent(e){return !!e&&!isInactiveTitle(e.title)&&isDeadlineText(e.title);}
function calendarURL(){
  // Opens Calendar; does not create/edit events. The native route needs device validation.
  const custom=String(CFG.calendarOpenURL||"").trim();
  return /^(calshow:|https:\/\/calendar\.google\.com\/)/i.test(custom)?custom:"calshow:";
}
function resolveFamily(){
  if(config.runsInWidget)return config.widgetFamily;
  const query=typeof args!=="undefined"&&args.queryParameters?args.queryParameters:{};
  const requested=String(query.family||CFG.previewFamily||"medium").toLowerCase();
  return requested==="large"?"large":"medium";
}
function currentWeatherInfo(weather){
  const parsedCode=weatherCodeOrNull(weather&&weather.code);
  const code=parsedCode===null?-1:parsedCode;
  // Preserve the provider's weather code, including thunderstorm and freezing-rain states.
  // Precipitation/snowfall are interval totals, not a second instantaneous observation.
  // Keep those values for diagnostics; never use them or daily probability to overwrite the code.
  // Reference: https://open-meteo.com/en/docs (weather_code vs precipitation time aggregation).

  const info=weatherInfo(code);
  if([0,1,2].includes(code)&&weather&&weather.isDay!==true&&weather.isDay!==false)
    return [info[0],"circle.dotted",code,"day-night-unknown"];
  if(weather&&weather.isDay===false&&code===0)return [info[0],"moon.stars.fill",code,"weather-code"];
  if(weather&&weather.isDay===false&&[1,2].includes(code))return [info[0],"cloud.moon.fill",code,"weather-code"];
  return [info[0],info[1],code,"weather-code"];
}
function deadlineHasTime(item){return !!item&&item.hasTime===true;}
function isInternalTarget(item){return /内部(?:締切|期限|目標)/.test(deadlineWords(item&&item.title));}
function deadlineKindLabel(item){
  if(isInternalTarget(item))return "内部目標";
  return /(?:申込|申請)(?:締切|期限)/.test(deadlineWords(item&&item.title))?"申込締切":"重要期限";
}
function deadlineTimeElapsed(item,now=STATUS_NOW){return deadlineHasTime(item)&&+item.date<=+now;}
function deadlineCountdown(item,now=STATUS_NOW){
  const days=daysBetween(now,item.date);
  const action=isInternalTarget(item)?"目標":"締切";
  if(item.timeUnknown)return fmtDate(item.date)+" 時刻未定";
  if(!deadlineHasTime(item))return days===0?"今日"+action:days===1?"明日"+action:relativeDay(item.date);
  const time=fmtTime(item.date);
  if(deadlineTimeElapsed(item,now))return time+action+"経過";
  return (days===0?"今日":days===1?"明日":"あと"+days+"日 ")+time+action;
}
// Medium-only display abbreviation. Never rewrite a Calendar record or guess a date.
// Accept only an explicit course application deadline followed by one dated session.
// Unknown wording, extra conditions or ambiguous dates keep the original display path.
function mediumSessionDeadlineTitle(value){
  if(typeof value!=="string")return null;
  const match=/^((?:【[^【】]+】\s*)*)([^：:（）()【】]+)\s*[：:]\s*受講申込期限\s*([（(])\s*([^（）()]+?)\s*([)）])$/.exec(normalize(value));
  if(!match||(match[3]==="（"?match[5]!=="）":match[5]!==")"))return null;
  const course=match[2].trim();
  if(!/(?:講習|講習会|講座|研修|セミナー)$/.test(course))return null;
  const session=match[4].trim();
  const date=/^(?:(\d{4})\/)?(0?[1-9]|1[0-2])\/(0?[1-9]|[12]\d|3[01])\s*回$/.exec(session)||
    /^(?:(\d{4})年)?(0?[1-9]|1[0-2])月(0?[1-9]|[12]\d|3[01])日\s*回$/.exec(session);
  if(!date)return null;
  // No year inference: a yearless Feb 29 is possible. Explicit invalid dates stay intact.
  const year=date[1]===undefined?null:Number(date[1]),month=Number(date[2]),day=Number(date[3]);
  const leap=year===null||year%400===0||(year%4===0&&year%100!==0);
  const maxDay=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
  if(year===0||day>maxDay)return null;
  // Preserve category/condition tags and full course name. Put the session/action first
  // so exceptionally long names, not the target date or deadline state, are ellipsized.
  return match[1]+session+" 申込〆 "+course;
}
function mediumDeadlineTitle(item){
  if(isInternalTarget(item))return (deadlineTimeElapsed(item)?"【内部目標経過】":"【内部目標】")+item.title;
  const compact=mediumSessionDeadlineTitle(item.title);
  if(compact!==null)return (deadlineTimeElapsed(item)?"【締切経過】":"")+compact;
  if(!deadlineHasTime(item))return item.title;
  return (deadlineTimeElapsed(item)?"【締切経過】":"【締切】")+item.title;
}
// Only an explicit title marker makes a clock unannounced. Midnight alone is valid.
function hasUnannouncedTime(item){
  return /(?:^|[【\[(（\s｜|:：])(?:開始)?(?:時間|時刻)(?:未定|未発表|未公表)(?=$|[】\])）\s｜|:：])/.test(normalize(item&&item.title));
}
function agendaPresentation(item,previous=null,now=STATUS_NOW){
  const start=item.date,end=item.endDate,hasEnd=end instanceof Date&&Number.isFinite(+end)&&+end>+start;
  let title=eventDisplayTitle(item);
  const unannounced=hasUnannouncedTime(item);
  const ongoing=hasEnd&&!item.allDay&&!unannounced&&+start<=+now&&+end>+now;
  const carryAllDay=hasEnd&&item.allDay&&+start<+dayStart(now)&&+end>+now;
  if(ongoing){
    const fromEarlierDay=+start<+dayStart(now);
    title=(sameCalendarDay(end,now)?"":fmtDate(end)+"まで｜")+(fromEarlierDay?fmtDate(start)+"開始｜":"")+title;
    return {day:"開催中",time:fmtTime(end),until:"まで",title};
  }
  if(carryAllDay&&!unannounced){
    // All-day end is exclusive. Show the stored span, without inventing a clock time.
    title=fmtDate(start)+"～"+fmtDate(new Date(+end-1))+"｜"+title;
    return {day:"継続中",time:"終日",title};
  }
  const previousOngoing=previous&&!hasUnannouncedTime(previous)&&previous.endDate instanceof Date&&+previous.date<=+now&&+previous.endDate>+now&&
    (!previous.allDay||+previous.date<+dayStart(now));
  const repeated=previous&&!previousOngoing&&sameCalendarDay(previous.date,start);
  // A date-only/unknown-time row must stand on its own, including after an all-day row.
  return {day:unannounced?fmtDate(start):repeated?"":timelineDay(start,now),time:unannounced?"未定":fmtTime(start,item.allDay),title};
}
function weatherTint(code,isDay=true){
  if([0,1,2].includes(code))return isDay===false?C.purple:isDay===true?C.orange:C.gray;
  if([3,45,48].includes(code))return C.gray;
  if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(code))return C.blue;
  if([71,73,75,77,85,86].includes(code))return Color.dynamic(new Color("#32ADE6"),new Color("#64D2FF"));
  if([95,96,99].includes(code))return C.purple;
  return C.gray;
}
function mediumWeatherStamp(weather){
  if(!weather.ok||weather.stale||weather.timeUnverified)return "";
  return "天気 "+(weatherAsOfLabel(weather)||"時刻不明")+
    (weather.isDay===null?"・昼夜不明":"");
}

function weatherAsOfLabel(weather){
  const m=/T(\d{2}:\d{2})/.exec(String(weather&&weather.sourceTime||""));
  const day=weather.sourceLocalDate&&weather.sourceLocalDate!==isoDay(RUN_NOW)?fmtDate(parseISODate(weather.sourceLocalDate))+" ":"";
  return m?(weather.fromCache?"前回 ":"")+day+m[1]+"推定":"";
}
function forecastGrid(weather,now=RUN_NOW){
  const base=parseISODate(weather.localDate)||dayStart(now);
  return [1,2,3].map(offset=>{
    const date=isoDay(addDays(base,offset));
    // Stale/undated responses are not presented as a fresh next-three-days forecast.
    const empty={date,code:null,max:null,min:null,rain:null};
    if(!weather.ok||weather.stale||weather.timeUnverified)return empty;
    return (weather.daily||[]).find(day=>day.date===date)||empty;
  });
}
function nextRefresh(){
  const now=new Date();
  // refreshAfterDate is a request to iOS, not a guaranteed execution time.
  if(!sameCalendarDay(RUN_NOW,now))return now;
  const minutes=numberOrNull(CFG.refreshMinutes);
  const boundaries=[...actionableDeadlines.filter(deadlineHasTime).map(item=>+item.date),
    ...scheduleRows.filter(item=>!item.allDay&&!hasUnannouncedTime(item)).flatMap(item=>[+item.date,+item.endDate])]
    .filter(time=>Number.isFinite(time)&&time>+now);
  return new Date(Math.min(now.getTime()+Math.max(1,minutes===null?5:minutes)*60000,
    addDays(dayStart(now),1).getTime(),usableWeather(W)?Math.max(+now,weatherExpiresAt(W)):Infinity,...boundaries));
}

// A conservative 155pt content budget; 141pt compact mode omits only the redundant heading.
// These are design budgets, not a claim that Scriptable exposes the live widget frame.
function mediumMetrics(){
  let screenWidth=393;
  try{screenWidth=Math.min(Device.screenSize().width,Device.screenSize().height);}catch(_){}
  const compact=screenWidth<=320||CFG.mediumCompact===true;
  const width=screenWidth<=320?272:screenWidth<=375?301:screenWidth<=414?318:344;
  return {width,compact,top:4,bottom:5,header:44,gap:2,cardPad:4,
    heading:compact?0:13,headingGap:compact?0:1,row:15,divider:3,
    forecastWidth:146,dayWidth:38,timeWidth:44,iconWidth:14,columnGap:3};
}
function singleText(parent,value,font,color){
  const t=parent.addText(String(value));t.font=font;t.textColor=color;t.lineLimit=1;t.minimumScaleFactor=1;return t;
}
function fixedRow(parent,width,height){const row=parent.addStack();row.size=new Size(width,height);row.centerAlignContent();return row;}
function centeredRow(parent,width,height,draw){
  const row=fixedRow(parent,width,height);row.addSpacer();draw(row);row.addSpacer();return row;
}
function loaderWarning(){
  const runtime=globalThis.ORE_DASH_RUNTIME;
  if(!runtime||runtime.codeSource==="network")return "";
  return runtime.codeSource==="lastGood"?"前回コード":"取得元不明";
}
function mediumState(events,future,deadlines,weather,position,runtime){
  const issues=[];
  if(!events.ok&&!future.ok)issues.push("予定未取得");
  else if(!events.ok||!future.ok)issues.push("予定一部未取得");
  if(!deadlines.ok)issues.push("期限未取得");
  else if(deadlines.partial)issues.push("期限一部未取得");
  if(!position.ok)issues.push(position.configured?"予備地点":"位置情報未取得");
  else if(position.cityOK===false)issues.push("地名未取得");
  if(!weather.ok)issues.push("天気未取得");
  else if(weather.stale)issues.push("天気データ古い");
  else if(weather.timeUnverified)issues.push("天気時刻不明");
  else if(weather.partial)issues.push("予報一部未取得");
  if(weather.ok&&weather.isDay===null)issues.push("昼夜不明");
  if(runtime.codeSource==="lastGood")issues.push("前回コード");
  return {issues,label:issues.length>1?"一部未取得":(issues[0]||"")};
}

const fetchedAt=new Date(RUN_NOW);
async function calendarSnapshot(){
  const ann=anniversary();
  const [eventsData,deadlineData,upcomingData]=await Promise.all([getEvents(),getImportantDeadlines(),getUpcomingNext(ann)]);
  return {ann,eventsData,deadlineData,upcomingData};
}
const calendarPromise=calendarSnapshot();
const coordinatesPromise=getCoordinates();
const positionPromise=coordinatesPromise.then(resolveCity);
// The provider needs only coordinates. Resolve the city in parallel and use it for cache validation.
const weatherPromise=coordinatesPromise.then(async coordinates=>{
  const result=await componentGuard("weather",active=>getWeather(coordinates,active,positionPromise),config.runsInWidget?5500:9700);
  if(result.ok)return result.value;
  const cached=readWeatherCache(await positionPromise);
  weatherFetchLog({source:cached.weather?"cache":"none",attempts:result.reason==="timer-unavailable"?0:null,reason:"time-budget",cache:cached.reason});
  if(cached.weather){cached.weather.fetchFailure=result.reason;return cached.weather;}
  return weatherUnavailable("time-budget");
});
const [position,acquiredWeather,firstCalendar]=await Promise.all([positionPromise,weatherPromise,calendarPromise]);
let calendar=firstCalendar,renderedAt=new Date();
if(!sameCalendarDay(RUN_NOW,renderedAt)){
  RUN_NOW=renderedAt;
  calendar=await calendarSnapshot();
  renderedAt=new Date();
}
const {ann,eventsData,deadlineData,upcomingData}=calendar;
const W=weatherForDisplay(acquiredWeather,renderedAt);
console.log(locationDiagnostic(position));
const upcoming7=upcomingData.items;
// An exceptional second clock jump requests an immediate refresh without looping.
const STATUS_NOW=sameCalendarDay(RUN_NOW,renderedAt)?renderedAt:RUN_NOW;

const todaySchedule=eventsData.items.filter(e=>isAllDayLikeEvent(e)||+new Date(e.endDate)>+STATUS_NOW||(hasUnannouncedTime(e)&&sameCalendarDay(new Date(e.startDate),STATUS_NOW))).slice(0,CFG.maxEvents).map(e=>{
  const calendarTitle=calName(e);
  return {
    title:normalize(e.title),
    key:eventKey(e),
    date:new Date(e.startDate),
    endDate:new Date(e.endDate),
    allDay:isAllDayLikeEvent(e),
    source:"予定",
    kind:"予定",
    color:C.blue,
    today:true,
    combat:isCombatEvent(e.title,calendarTitle),
    soccer:isSoccerEvent(e.title,calendarTitle,e.notes)
  };
});

// Prefer actual Calendar occurrences when the local anniversary describes the same day.
const calendarAnniversary=ann&&[...todaySchedule,...upcoming7].some(row=>
  row.source==="予定"&&row.allDay&&row.title==="結婚記念日"&&sameCalendarDay(row.date,ann.date));
const allScheduleRows=[
  ...upcoming7.filter(it=>it.today),
  ...todaySchedule,
  ...upcoming7.filter(it=>!it.today)
];

// Home screen policy: show the next six things, not the size of the backlog.
const scheduleRows=[],seenRows=new Set();
for(const row of allScheduleRows){
  if(calendarAnniversary&&row.source==="家族")continue;
  const key=row.key||JSON.stringify([row.source,row.title,+row.date]);
  if(seenRows.has(key))continue;
  seenRows.add(key);
  scheduleRows.push(row);
  if(scheduleRows.length===6)break;
}

// Deadlines only earn home-screen space when they are actionable soon.
// Far-future deadlines stay in Calendar and naturally surface as they approach.
const actionableDeadlines=deadlineData.items.filter(it=>{
  const days=daysBetween(RUN_NOW,it.date);
  return days>=0 && days<=CFG.deadlineDisplayDays;
}).sort((a,b)=>Number(deadlineTimeElapsed(a))-Number(deadlineTimeElapsed(b))||a.date-b.date);
const shownDeadlines=actionableDeadlines.slice(0,CFG.deadlineMaxItems);

const [weatherName,weatherIcon,weatherDisplayCode,weatherDisplayReason]=currentWeatherInfo(W);

// MEDIUM v1.79: preserve geometry while exposing data time and event state.
if(resolveFamily()==="medium"){
  const M=mediumMetrics();
  const runtime=globalThis.ORE_DASH_RUNTIME||{};
  const state=mediumState(eventsData,upcomingData,deadlineData,W,position,runtime);
  const mediumWeatherUsable=W.ok&&!W.stale&&!W.timeUnverified;
  const mediumForecastDays=forecastGrid(W);
  const mediumForecastUsable=mediumWeatherUsable&&mediumForecastDays.some(day=>day.code!==null||day.max!==null||day.min!==null);
  const codeSourceWarning=loaderWarning();
  const dataIssues=state.issues.filter(issue=>issue!=="前回コード");
  const dataLabel=dataIssues.length>1?"一部未取得":(dataIssues[0]||"");
  // Compact warnings can occupy the usual timestamp line; keep cached provenance visible.
  const cacheNoticeInForecast=M.compact&&W.fromCache&&!!(codeSourceWarning||dataLabel);
  const mediumDeadline=actionableDeadlines[0]||null;
  const footerNeeded=!!mediumDeadline||!deadlineData.ok||deadlineData.partial;
  const scheduleWarning=scheduleFailureText(eventsData,upcomingData);
  // A failed Calendar read uses one existing row, rather than growing the widget
  // or hiding the failure behind a last-good-code badge.
  const mediumRows=scheduleRows.slice(0,(footerNeeded?4:5)-(scheduleWarning?1:0));
  const rowCount=Math.max(1,mediumRows.length+(scheduleWarning?1:0));
  const bodyHeight=M.cardPad*2+M.heading+M.headingGap+rowCount*M.row+(footerNeeded?M.divider+M.row:0);
  const budget=M.top+M.header+M.gap+bodyHeight+M.bottom;
  if(M.divider!==3)throw new Error("Medium divider geometry mismatch");
  if(budget>(M.compact?141:155))throw new Error("Medium layout budget exceeded");

  const mw=new ListWidget();mw.setPadding(M.top,10,M.bottom,10);mw.backgroundColor=C.bg;
  mw.url=calendarURL();
  const root=mw.addStack();root.layoutVertically();root.size=new Size(M.width,0);
  const header=fixedRow(root,M.width,M.header);header.topAlignContent();
  const leftWidth=M.width-M.forecastWidth-8;
  const left=header.addStack();left.layoutVertically();left.size=new Size(leftWidth,M.header);left.url=calendarURL();

  // Date and current conditions share the left side; the right side is forecast-only.
  const dateRow=fixedRow(left,leftWidth,30);
  const dateNumber=fixedRow(dateRow,39,30);
  singleText(dateNumber,RUN_NOW.getDate(),Font.boldSystemFont(26),C.text);dateRow.addSpacer(5);
  const dateMeta=dateRow.addStack();dateMeta.layoutVertically();dateMeta.size=new Size(leftWidth-44,26);
  singleText(dateMeta,(RUN_NOW.getMonth()+1)+"月 "+["日","月","火","水","木","金","土"][RUN_NOW.getDay()],Font.semiboldSystemFont(11),C.text);
  singleText(dateMeta,shorten((position.configured?"予備 ":"")+position.city,9),Font.mediumSystemFont(9),C.sub);
  dateRow.addSpacer();
  const current=fixedRow(left,leftWidth,14);
  if(M.compact&&codeSourceWarning){
    singleText(current,codeSourceWarning,Font.semiboldSystemFont(10),C.orange);
  }else if(M.compact&&dataLabel){
    singleText(current,dataLabel,Font.semiboldSystemFont(10),C.orange);
  }else if(mediumWeatherUsable){
    singleText(current,numberLabel(W.temp)+"°",Font.semiboldSystemFont(11),C.text);current.addSpacer(4);
    icon(current,weatherIcon,weatherTint(weatherDisplayCode,W.isDay),11);current.addSpacer(4);
    // Compact mode prioritizes the model timestamp over daily rain probability.
    singleText(current,M.compact?mediumWeatherStamp(W):dailyRainLabel(W),Font.mediumSystemFont(M.compact?8:9),W.fromCache||W.rain===null?C.orange:C.sub);
  }else{
    singleText(current,weatherFailureText(W),Font.mediumSystemFont(10),C.orange);
  }
  current.addSpacer();header.addSpacer(8);

  const forecasts=header.addStack();forecasts.size=new Size(M.forecastWidth,M.header);forecasts.topAlignContent();
  if(mediumForecastUsable&&!cacheNoticeInForecast){
    mediumForecastDays.forEach((day,i)=>{
      const cell=forecasts.addStack();cell.layoutVertically();cell.size=new Size(46,M.header);
      // Stack text alignment requires spacers, identically on all three lines.
      centeredRow(cell,46,12,row=>singleText(row,forecastDayLabel(day.date),Font.semiboldSystemFont(10),C.sub));
      cell.addSpacer(1);
      centeredRow(cell,46,14,row=>day.code===null?singleText(row,"未取得",Font.mediumSystemFont(8),C.orange):icon(row,weatherInfo(day.code)[1],weatherTint(day.code),14));
      cell.addSpacer(1);
      centeredRow(cell,46,12,row=>{
        if(day.max===null&&day.min===null){singleText(row,"未取得",Font.mediumSystemFont(8),C.orange);return;}
        singleText(row,day.max===null?"—":numberLabel(day.max),Font.semiboldSystemFont(10),C.red);
        singleText(row,"/",Font.mediumSystemFont(9),C.gray);
        singleText(row,day.min===null?"—":numberLabel(day.min),Font.semiboldSystemFont(10),C.blue);
      });
      if(i<2)forecasts.addSpacer(4);
    });
  }else{
    // Forecast space remains useful when no trustworthy forecast is available.
    // This also keeps weather errors visible in compact mode with a code warning.
    const forecastStatus=forecasts.addStack();forecastStatus.layoutVertically();
    forecastStatus.size=new Size(M.forecastWidth,M.header);
    forecastStatus.addSpacer();
    const warning=forecastStatus.addText(cacheNoticeInForecast?mediumWeatherStamp(W)+"\n再取得に失敗":mediumWeatherUsable?"予報一部未取得":weatherFailureText(W));
    warning.font=Font.mediumSystemFont(10);warning.textColor=C.orange;
    warning.lineLimit=2;warning.minimumScaleFactor=1;
    forecastStatus.addSpacer();
  }
  root.addSpacer(M.gap);

  const card=root.addStack();card.layoutVertically();card.size=new Size(M.width,bodyHeight);
  card.backgroundColor=C.card;card.cornerRadius=12;card.setPadding(M.cardPad,8,M.cardPad,8);card.url=calendarURL();
  const contentWidth=M.width-16;
  if(!M.compact){
    const head=fixedRow(card,contentWidth,M.heading);
    singleText(head,"予定",Font.boldSystemFont(11),C.text);head.addSpacer();
    if(codeSourceWarning)singleText(head,codeSourceWarning,Font.semiboldSystemFont(9),C.orange);
    else if(dataLabel)singleText(head,dataLabel,Font.semiboldSystemFont(9),C.orange);
    else if(!config.runsInWidget)singleText(head,"v"+VERSION.replace("-github",""),Font.mediumSystemFont(8),C.sub);
    head.addSpacer(4);
    if(mediumWeatherUsable){
      singleText(head,mediumWeatherStamp(W),Font.mediumSystemFont(8),W.fromCache?C.orange:C.sub);
    }else{
      singleText(head,"表示 ",Font.mediumSystemFont(8),C.sub);
      const age=head.addDate(fetchedAt);age.applyRelativeStyle();
      age.font=Font.mediumSystemFont(8);age.textColor=C.sub;age.lineLimit=1;age.minimumScaleFactor=1;
    }
    card.addSpacer(M.headingGap);
  }

  // Shared columns apply to both schedule and deadline: when | time/type | content.
  function agendaRow(dayLabel,timeLabel,titleText,dayColor,timeColor,item,until=""){
    const row=fixedRow(card,contentWidth,M.row);row.url=calendarURL();

    const d=fixedRow(row,M.dayWidth,M.row);
    singleText(d,dayLabel,Font.semiboldSystemFont(11),dayColor);
    d.addSpacer();

    row.addSpacer(M.columnGap);

    const tm=fixedRow(row,M.timeWidth,M.row);
    singleText(tm,timeLabel,until?Font.mediumMonospacedSystemFont(10):Font.semiboldSystemFont(11),timeColor);
    if(until)singleText(tm,until,Font.mediumSystemFont(7),timeColor);
    tm.addSpacer();

    row.addSpacer(M.columnGap);

    const ib=fixedRow(row,M.iconWidth,M.row);
    if(item){
      ib.addSpacer();
      if(item.combat)combatIcon(ib,item,12);
      else icon(ib,futureIconName(item),C.sub,10);
      ib.addSpacer();
    }else{
      ib.addSpacer();
    }

    row.addSpacer(M.columnGap);

    const titleWidth=contentWidth-M.dayWidth-M.timeWidth-M.iconWidth-M.columnGap*3;
    const textBox=fixedRow(row,titleWidth,M.row);
    singleText(textBox,titleText,item&&(item.combat||item.soccer)?Font.semiboldSystemFont(11):Font.mediumSystemFont(11),C.text);
    textBox.addSpacer();
  }

  if(scheduleWarning){
    const failed=fixedRow(card,contentWidth,M.row);
    singleText(failed,scheduleWarning,Font.mediumSystemFont(11),C.orange);failed.addSpacer();
  }
  if(!mediumRows.length&&!scheduleWarning){
    const empty=fixedRow(card,contentWidth,M.row);
    const failed=!eventsData.ok||!upcomingData.ok;
    singleText(empty,failed?"予定を取得できません":"直近の予定なし",Font.mediumSystemFont(11),failed?C.orange:C.sub);empty.addSpacer();
  }else{
    mediumRows.forEach((item,i)=>{
      const display=agendaPresentation(item,i>0?mediumRows[i-1]:null);
      agendaRow(display.day,display.time,display.title,item.today?C.blue:C.text,item.today?C.blue:C.sub,item,display.until);
    });
  }
  if(footerNeeded){
    card.addSpacer(1);
    const separator=card.addStack();separator.size=new Size(contentWidth,1);separator.backgroundColor=C.separator;
    card.addSpacer(1);
    if(!mediumDeadline){
      agendaRow("--","期限","取得できません",C.orange,C.orange,null);
    }else{
      // Tomorrow replaces the absolute date; no duplicate countdown at the right edge.
      const urgency=deadlineColor(mediumDeadline.date);
      agendaRow(mediumDeadline.timeUnknown?fmtDate(mediumDeadline.date):timelineDay(mediumDeadline.date),mediumDeadline.timeUnknown?"未定":deadlineHasTime(mediumDeadline)?fmtTime(mediumDeadline.date):"期限",mediumDeadlineTitle(mediumDeadline),urgency,urgency,null);
    }
  }
  mw.addSpacer();
  mw.refreshAfterDate=nextRefresh();
  console.log("[dashboard] "+VERSION+" medium; budget="+budget+"pt; loader="+(runtime.codeSource||"unknown")+"; "+state.issues.join(","));
  await publishDashboard(mw,"medium");
  return renderReceipt();
}

// LARGE v1.81: bounded row allocation, rather than a large unused bottom spacer.
// Device widths select conservative design caps, NOT measured native widget frames.
function largeMetrics(){
  let screenWidth=393;
  try{screenWidth=Math.min(Device.screenSize().width,Device.screenSize().height);}catch(_){}
  const compact=screenWidth<=320,spacious=screenWidth>414;
  return {width:Math.min(329,mediumMetrics().width-8),dayWidth:38,timeWidth:44,iconWidth:12,columnGap:3,
    header:54,row:15,deadlineMeta:compact?12:14,deadlineGap:compact?2:4,agendaHeading:compact?13:16,
    cardPad:compact?2:6,gap:compact?2:spacious?6:4,sectionGap:compact?3:6,weekHeight:68,
    budget:compact?311:screenWidth<=375?338:spacious?382:354};
}
const L=largeMetrics();
const runtime=globalThis.ORE_DASH_RUNTIME||{};
const largeState=mediumState(eventsData,upcomingData,deadlineData,W,position,runtime);
const largeDeadlines=actionableDeadlines.slice(0,2);
const largeWeatherUsable=W.ok&&!W.stale&&!W.timeUnverified;
const agendaSectionGap=L.sectionGap,largeCardGap=L.gap,largeBudget=L.budget;
const largeDisplays=scheduleRows.map((item,index)=>agendaPresentation(item,index?scheduleRows[index-1]:null));
const agendaHeights=Array(Math.max(1,scheduleRows.length)).fill(L.row);
const agendaLines=Array(scheduleRows.length).fill(1),deadlineLines=Array(largeDeadlines.length).fill(1);
// This estimate only chooses which labels deserve a second line. Native ellipsis
// remains the final fallback; fixed boxes keep an underestimated label from overflow.
function estimatedTextWidth(value,size){return Array.from(String(value)).reduce((sum,char)=>sum+(/[\x00-\x7F]/.test(char)?0.62:1.05)*size,0);}
const titleWidth=L.width-24-L.dayWidth-L.timeWidth-L.iconWidth-L.columnGap*3;
const baseHeight=16+L.header+2*largeCardGap+L.cardPad*2+agendaSectionGap+L.agendaHeading+L.weekHeight+
  (largeDeadlines.length?largeDeadlines.length*(L.deadlineMeta+1+15)+(largeDeadlines.length-1)*L.deadlineGap:28)+
  agendaHeights.reduce((sum,height)=>sum+height,0);
let extraHeight=Math.max(0,largeBudget-baseHeight);
// Preserve deadline details first, then the ongoing end label, then long names.
largeDeadlines.forEach((item,index)=>{
  if(estimatedTextWidth(item.title,11)>(L.width-24)*0.92&&extraHeight>=14){deadlineLines[index]=2;extraHeight-=14;}
});
largeDisplays.forEach((display,index)=>{
  if(display.until&&extraHeight>=9){agendaHeights[index]=24;extraHeight-=9;}
});
largeDisplays.forEach((display,index)=>{
  const needed=30-agendaHeights[index];
  if(estimatedTextWidth(display.title,12)>titleWidth*0.92&&extraHeight>=needed){agendaLines[index]=2;agendaHeights[index]=30;extraHeight-=needed;}
});
// Spread the rest into row breathing room, but do not stretch sparse lists indefinitely.
for(let pass=0;pass<7&&extraHeight>0;pass++)agendaHeights.forEach((height,index)=>{
  const cap=agendaLines[index]===2?34:largeDisplays[index]&&largeDisplays[index].until?28:22;
  if(extraHeight>0&&height<cap){agendaHeights[index]++;extraHeight--;}
});
const largeCurrentBudget=baseHeight+deadlineLines.filter(lines=>lines===2).length*14+
  agendaHeights.reduce((sum,height)=>sum+height-L.row,0);
if(largeCurrentBudget>largeBudget)throw new Error("Large layout budget exceeded");
function largeTextCell(parent,width,height){
  const cell=fixedRow(parent,width,height);
  cell.layoutHorizontally();cell.setPadding(0,0,0,0);cell.spacing=0;
  return cell;
}
function largeWeatherTint(code,isDay=true){return weatherTint(code,isDay);}
function largeDeadlineDate(date){return fmtDate(date)+"（"+["日","月","火","水","木","金","土"][date.getDay()]+"）";}
function largeDeadlineCountdown(item){return deadlineCountdown(item);}
function largeAgendaTitle(item){return eventDisplayTitle(item);}
function largeWeatherLocation(parent,maxWidth){
  // Give the city all remaining width, not a tight heuristic glyph width.
  const markerWidth=position.configured?64:0,gap=position.configured?4:0;
  const cityWidth=Math.max(1,maxWidth-markerWidth-gap);
  const cityBox=largeTextCell(parent,cityWidth,14);
  singleText(cityBox,position.city,Font.mediumSystemFont(10),C.sub);cityBox.addSpacer();
  if(position.configured){
    parent.addSpacer(gap);
    const marker=largeTextCell(parent,markerWidth,14);
    singleText(marker,"〈代替地点〉",Font.mediumSystemFont(9),C.orange);marker.addSpacer();
  }
}
function largeForecastHeading(parent,width){
  // Every column has a fixed, zero-padding box. The optional section caption yields
  // to location/disclosure; rain and clock columns never borrow the city's width.
  const row=largeTextCell(parent,width,14),gap=4,rainWidth=88,captionWidth=50;
  const markerWidth=position.configured?68:0;
  const cityFloor=Math.max(80,Math.min(160,Math.ceil(estimatedTextWidth(position.city,10)+20)));
  const captionFits=width-rainWidth-gap-captionWidth-gap-markerWidth>=cityFloor;
  if(captionFits){
    const caption=largeTextCell(row,captionWidth,14);
    singleText(caption,"週間天気",Font.semiboldSystemFont(11),C.sub);caption.addSpacer();
    row.addSpacer(gap);
  }
  largeWeatherLocation(row,width-rainWidth-gap-(captionFits?captionWidth+gap:0));
  row.addSpacer(gap);
  const rain=largeTextCell(row,rainWidth,14);rain.addSpacer();
  const rainKnown=numberOrNull(W.rain)!==null&&W.rain>=0&&W.rain<=100;
  singleText(rain,dailyRainLabel(W),Font.mediumSystemFont(9),rainKnown&&!W.fromCache?C.sub:C.orange);
  return row;
}
const w=new ListWidget();w.setPadding(8,14,8,14);w.backgroundColor=C.bg;w.url=calendarURL();
// HEADER: whole date in natural order, with the weather as the right-side headline.
const header=fixedRow(w,L.width,L.header);header.topAlignContent();
const identityWidth=134,headerGap=12,weatherWidth=L.width-identityWidth-headerGap;
const identity=header.addStack();identity.layoutVertically();identity.size=new Size(identityWidth,L.header);
const dateLine=fixedRow(identity,identityWidth,24);
let t=singleText(dateLine,(RUN_NOW.getMonth()+1)+"月"+RUN_NOW.getDate()+"日",Font.semiboldSystemFont(20),C.text);
t.minimumScaleFactor=0.95;dateLine.addSpacer();
const placeLine=fixedRow(identity,identityWidth,17);
singleText(placeLine,["日","月","火","水","木","金","土"][RUN_NOW.getDay()]+"曜日",Font.semiboldSystemFont(14),C.text);
placeLine.addSpacer();
if(!position.ok){
  // Also disclose fallback beside the top weather time, not only the forecast grid.
  const badge=largeTextCell(placeLine,80,17);badge.addSpacer();
  singleText(badge,position.configured?"代替地点の天気":"位置情報未取得",Font.mediumSystemFont(9),C.orange);
}
if(largeWeatherUsable){
  const asOfLine=fixedRow(identity,identityWidth,13),asOf=weatherAsOfLabel(W);
  singleText(asOfLine,asOf?"天気 "+asOf+(W.isDay===null?"・昼夜不明":""):"天気 時刻不明",Font.mediumSystemFont(9),asOf&&!W.fromCache?C.sub:C.orange);asOfLine.addSpacer();
}
header.addSpacer(headerGap);
const weatherPane=header.addStack();weatherPane.layoutVertically();weatherPane.size=new Size(weatherWidth,L.header);
if(largeWeatherUsable){
  const conditionLine=fixedRow(weatherPane,weatherWidth,27);conditionLine.addSpacer();
  t=singleText(conditionLine,weatherName,Font.boldSystemFont(20),C.text);t.minimumScaleFactor=0.9;
  conditionLine.addSpacer(7);icon(conditionLine,weatherIcon,largeWeatherTint(weatherDisplayCode,W.isDay),25);
  const temperatureLine=fixedRow(weatherPane,weatherWidth,27);temperatureLine.addSpacer();
  singleText(temperatureLine,numberLabel(W.temp)+"°",Font.semiboldSystemFont(22),C.text);temperatureLine.addSpacer(8);
  t=singleText(temperatureLine,"↑"+numberLabel(W.max)+"°  ↓"+numberLabel(W.min)+"°",Font.mediumSystemFont(11),C.sub);t.minimumScaleFactor=0.9;
}else{
  const errorLine=fixedRow(weatherPane,weatherWidth,27);errorLine.addSpacer();
  t=singleText(errorLine,weatherFailureText(W),Font.semiboldSystemFont(10),C.orange);t.minimumScaleFactor=0.9;
  const locationLine=fixedRow(weatherPane,weatherWidth,14);locationLine.addSpacer();
  largeWeatherLocation(locationLine,weatherWidth);
}
w.addSpacer(largeCardGap);
// AGENDA: only the common parent has a background; sub-sections are transparent.
const agendaCard=mkCard(w);agendaCard.size=new Size(L.width,0);agendaCard.setPadding(L.cardPad,12,L.cardPad,12);agendaCard.url=calendarURL();
const contentWidth=L.width-24;
const deadlineCard=agendaCard.addStack();deadlineCard.layoutVertically();deadlineCard.size=new Size(contentWidth,0);
if(deadlineData.ok&&largeDeadlines.length){
  largeDeadlines.forEach((item,index)=>{
    const urgency=deadlineColor(item.date),meta=fixedRow(deadlineCard,contentWidth,L.deadlineMeta);
    singleText(meta,largeDeadlineDate(item.date),Font.semiboldSystemFont(11),urgency);
    meta.addSpacer(6);singleText(meta,deadlineKindLabel(item),Font.mediumSystemFont(9),C.sub);
    meta.addSpacer();singleText(meta,largeDeadlineCountdown(item),Font.semiboldSystemFont(10),urgency);
    deadlineCard.addSpacer(1);
    const titleBox=largeTextCell(deadlineCard,contentWidth,deadlineLines[index]===2?29:15);
    t=titleBox.addText(item.title);t.font=Font.mediumSystemFont(11);t.textColor=C.text;t.lineLimit=deadlineLines[index];t.minimumScaleFactor=1;
    // WidgetText.leftAlignText() does not position text inside a Stack.
    // A trailing flexible spacer pins this one/two-line label to the leading edge.
    titleBox.addSpacer();
    if(index<largeDeadlines.length-1)deadlineCard.addSpacer(L.deadlineGap);
  });
}else{
  const dh=fixedRow(deadlineCard,contentWidth,14);singleText(dh,"重要期限",Font.mediumSystemFont(11),C.sub);dh.addSpacer();
  singleText(deadlineCard,deadlineData.ok&&!deadlineData.partial?CFG.deadlineDisplayDays+"日以内の重要期限なし":"取得失敗",Font.mediumSystemFont(10),deadlineData.ok?C.sub:C.orange);
}
if(agendaSectionGap)agendaCard.addSpacer(agendaSectionGap);
const scheduleCard=agendaCard.addStack();scheduleCard.layoutVertically();scheduleCard.size=new Size(contentWidth,0);
const sh=fixedRow(scheduleCard,contentWidth,L.agendaHeading);
singleText(sh,"予定",Font.semiboldSystemFont(11),C.sub);sh.addSpacer(7);
sh.addSpacer();
const schedulePartial=!eventsData.ok||!upcomingData.ok;
const codeSourceWarning=loaderWarning();
if(deadlineData.partial){singleText(sh,"期限一部未取得",Font.mediumSystemFont(8),C.orange);sh.addSpacer(4);}
if(actionableDeadlines.length>largeDeadlines.length){singleText(sh,"期限は直近2件",Font.mediumSystemFont(8),C.sub);sh.addSpacer(6);}
if(codeSourceWarning){singleText(sh,codeSourceWarning,Font.semiboldSystemFont(9),C.orange);if(schedulePartial)sh.addSpacer(6);}
if(schedulePartial)singleText(sh,!eventsData.ok&&!upcomingData.ok?"一部取得失敗":!eventsData.ok?"今日未取得":"以後未取得",Font.mediumSystemFont(8),C.orange);
sh.addSpacer(4);
singleText(sh,"画面作成 "+fmtTime(renderedAt),Font.mediumSystemFont(8),C.sub);
if(!scheduleRows.length){
  const empty=fixedRow(scheduleCard,contentWidth,agendaHeights[0]);
  singleText(empty,schedulePartial?"予定を取得できません":"直近の予定なし",Font.mediumSystemFont(11),schedulePartial?C.orange:C.sub);
}else{
  scheduleRows.forEach((item,index)=>{
    const agendaRowHeight=agendaHeights[index];
    const line=largeTextCell(scheduleCard,contentWidth,agendaRowHeight);line.url=calendarURL();
    const display=largeDisplays[index],dayBox=largeTextCell(line,L.dayWidth,agendaRowHeight);
    singleText(dayBox,display.day,Font.semiboldSystemFont(10),item.today?C.blue:C.text);
    dayBox.addSpacer();line.addSpacer(L.columnGap);
    const timeBox=largeTextCell(line,L.timeWidth,agendaRowHeight);
    // Reserve 44pt for the complete HH:mm. Equal-width digits avoid time-dependent fit.
    const timeFont=item.allDay?Font.mediumSystemFont(10):Font.mediumMonospacedSystemFont(10);
    if(display.until&&agendaRowHeight>=24){
      timeBox.layoutVertically();timeBox.addSpacer();
      singleText(timeBox,display.time,timeFont,item.today?C.blue:C.sub);
      singleText(timeBox,display.until,Font.mediumSystemFont(8),item.today?C.blue:C.sub);
    }else{
      singleText(timeBox,display.time,timeFont,item.today?C.blue:C.sub);
      if(display.until)singleText(timeBox,display.until,Font.mediumSystemFont(7),item.today?C.blue:C.sub);
    }
    timeBox.addSpacer();line.addSpacer(L.columnGap);
    const iconBox=largeTextCell(line,L.iconWidth,agendaRowHeight);
    if(item.combat)combatIcon(iconBox,item,10);else icon(iconBox,futureIconName(item),C.sub,10);
    line.addSpacer(L.columnGap);
    const titleWidth=contentWidth-L.dayWidth-L.timeWidth-L.iconWidth-L.columnGap*3,titleBox=largeTextCell(line,titleWidth,agendaRowHeight);
    // Emphasis follows timing, not sport/category. Native ellipsis is the last fallback.
    t=singleText(titleBox,display.title,item.today?Font.semiboldSystemFont(12):Font.mediumSystemFont(12),C.text);t.lineLimit=agendaLines[index];titleBox.addSpacer();
  });
}
w.addSpacer(largeCardGap);
// FORECAST: independent six-day context; slightly larger, consistently aligned numbers.
if(largeWeatherUsable){
  const weatherBase=parseISODate(W.localDate)||dayStart(RUN_NOW);
  const weekDays=[0,1,2,3,4,5].map(offset=>{
    const date=isoDay(addDays(weatherBase,offset));return (W.daily||[]).find(day=>day.date===date)||{date,code:null,max:null,min:null};
  });
  const weekAvailable=weekDays.some(day=>day.code!==null||day.max!==null||day.min!==null);
  const weekCard=mkCard(w);weekCard.size=new Size(L.width,0);weekCard.setPadding(5,12,5,12);
  const wh=largeForecastHeading(weekCard,contentWidth);
  // The body below already explains missing forecasts. Do not append another
  // badge to this fixed-width location/rain row on narrow screens.
  weekCard.addSpacer(2);
  if(weekAvailable){
    const grid=weekCard.addStack(),gap=3,cellWidth=(contentWidth-gap*5)/6;
    weekDays.forEach((day,index)=>{
      const cell=grid.addStack();cell.layoutVertically();cell.size=new Size(cellWidth,42);
      const date=parseISODate(day.date),label=index===0&&day.date===isoDay(RUN_NOW)?"今日":date.getDate()+["日","月","火","水","木","金","土"][date.getDay()];
      centeredRow(cell,cellWidth,12,row=>singleText(row,label,Font.mediumSystemFont(9),index===0?C.red:C.sub));cell.addSpacer(1);
      centeredRow(cell,cellWidth,16,row=>day.code===null?singleText(row,"未取得",Font.mediumSystemFont(8),C.orange):icon(row,weatherInfo(day.code)[1],largeWeatherTint(day.code),15));cell.addSpacer(1);
      centeredRow(cell,cellWidth,12,row=>{
        if(day.max===null&&day.min===null){singleText(row,"未取得",Font.mediumSystemFont(8),C.orange);return;}
        singleText(row,day.max===null?"—":numberLabel(day.max),Font.semiboldSystemFont(10),C.red);singleText(row,"/",Font.mediumSystemFont(9),C.sub);singleText(row,day.min===null?"—":numberLabel(day.min),Font.semiboldSystemFont(10),C.blue);
      });
      if(index<weekDays.length-1)grid.addSpacer(gap);
    });
  }else{
    const missing=fixedRow(weekCard,contentWidth,14);
    singleText(missing,"一部未取得",Font.mediumSystemFont(8),C.orange);missing.addSpacer(6);
    singleText(missing,"週間予報を取得できません",Font.mediumSystemFont(10),C.orange);missing.addSpacer();
  }
}
w.addSpacer();w.refreshAfterDate=nextRefresh();
console.log("[dashboard] "+VERSION+" large; budgetMax="+largeBudget+"pt; stateBudgetBound="+largeCurrentBudget+"pt; loader="+(runtime.codeSource||"unknown")+"; "+largeState.issues.join(","));
await publishDashboard(w,"large");
return renderReceipt();
