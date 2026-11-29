'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const loader = fs.readFileSync(path.join(root, 'loader.js'), 'utf8');
const fixture = fs.readFileSync(path.join(__dirname, 'regression.cjs'),'utf8');
const helpers = new Function('require','__dirname',
  fixture.slice(0,fixture.indexOf('async function main(){'))+'\nreturn {env,texts,weatherJSON,NOW,CACHE};')(require,__dirname);
const {env,texts,weatherJSON,NOW,CACHE} = helpers;
const previous = '/documents/ore-dashboard-loader/main.previous.js';
const release = /const VERSION\s*=\s*"([^"]+)"/.exec(main)[1];
const stalled = 'const VERSION='+JSON.stringify(release)+'; await new Promise(()=>{});';
const never = () => new Promise(()=>{});
const flush = () => new Promise(resolve=>setImmediate(resolve));

async function render(code, opts={}, inject=()=>{}, horizon=30000) {
  const e=env(opts);
  const c=e.context;
  const tasks=[];
  let time=0, error, done=false;
  const base=opts.now??NOW;
  c.Date=class extends Date{
    constructor(...args){super(...(args.length?args:[base+time]));}
    static now(){return base+time;}
  };
  function schedule(ms, fn){
    const task={at:time+ms,fn,active:true};tasks.push(task);
    return {invalidate(){task.active=false;}};
  }
  c.Timer.schedule=(ms,repeat,fn)=>schedule(ms,fn);
  const delay=(ms,value)=>new Promise(resolve=>schedule(ms,()=>resolve(value)));
  const fm=c.FileManager.local();
  fm.listContents=dir=>[...e.files.keys()].filter(p=>p.startsWith(dir+'/')).map(p=>p.slice(dir.length+1));
  const exists=fm.fileExists;
  fm.fileExists=p=>exists(p)||fm.listContents(p).length>0;
  inject(c,delay,e);
  new vm.Script('(async function(){\n'+code+'\n})()').runInContext(c,{timeout:2000})
    .then(()=>{done=true;},ex=>{error=ex;});
  await flush();
  while(true){
    tasks.sort((a,b)=>a.at-b.at);
    const i=tasks.findIndex(t=>t.active&&t.at<=horizon);
    if(i<0)break;
    const [task]=tasks.splice(i,1);time=task.at;task.fn();await flush();
  }
  if(error)throw error;
  const widget=e.record.published.at(-1)||e.record.presented.at(-1)?.widget;
  return {...e,done,labels:widget?texts(widget):[]};
}
function event(title,start,end,id){
  return {title,startDate:new Date(start),endDate:new Date(end),isAllDay:false,
    calendar:{title:'Synthetic',identifier:id},identifier:id};
}
function has(r,text){assert.ok(r.labels.some(label=>label.includes(text)),text);}

test('an interrupted widget completes its next scheduled run without network or timers',async()=>{
  const files=new Map();
  const stall=c=>{c.Timer.schedule=()=>({invalidate(){}});c.Request.prototype.loadString=never;};
  const first=await render(loader,{files},stall);
  assert.equal(first.done,false);
  const retry=await render(loader,{files,now:NOW+60000},stall);
  assert.equal(retry.done,true);assert.equal(retry.record.complete,1);
  assert.equal(retry.record.requests.length,0);has(retry,'前回の更新が中断');has(retry,'1月30日');
  const recovered=await render(loader,{files,now:NOW+120000});
  has(recovered,'Schedule today');assert.equal(recovered.record.complete,1);
});
test('slow network candidate leaves time for healthy cached code',async()=>{
  const r=await render(loader,{cache:main},(c,delay)=>{
    c.Request.prototype.loadString=()=>delay(3200,stalled);
    c.Location.current=()=>delay(2300,{latitude:35,longitude:139});
    c.Location.reverseGeocode=()=>delay(1000,[{locality:'Synthetic'}]);
  });
  has(r,'前回コード');has(r,'Schedule today');assert.equal(r.record.complete,1);
});
test('primary stall leaves a running previous generation time to finish',async()=>{
  const files=new Map([[CACHE,stalled],[previous,main]]);
  const r=await render(loader,{files},(c,delay)=>{
    c.Request.prototype.loadString=never;
    c.Location.current=()=>delay(2200,{latitude:35,longitude:139});
  });
  has(r,'前回コード');has(r,'Schedule today');
});
test('late native results cannot publish or save expired candidate or weather',async()=>{
  const r=await render(loader,{},(c,delay)=>{
    const schedule=c.Timer.schedule;
    c.Timer.schedule=(ms,repeat,fn)=>schedule(ms+12000,repeat,fn);
    c.Request.prototype.loadString=()=>delay(3000,main);
    c.Location.current=()=>delay(12500,{latitude:35,longitude:139});
  });
  assert.equal(r.done,true);assert.equal(r.files.has(CACHE),false);
  assert.ok(![...r.files.keys()].some(k=>k.includes('/model-')));
  assert.ok(!r.labels.includes('Schedule today'));
});
test('manual family resolves consistently regardless of capitalization',async()=>{
  const r=await render(loader,{preview:true},c=>{c.args.queryParameters.family='LARGE';});
  assert.equal(r.record.presented[0].family,'large');has(r,'Schedule today');
});
test('only successfully rendered code is kept in the two newest generation files',async()=>{
  const files=new Map([[CACHE,stalled]]);
  for(const v of ['8.01','8.02','8.03']){
    await render(loader,{files,remoteCode:main.replaceAll(release,v+'-github')});
  }
  const copies=[...files].filter(([name])=>name.includes('/rendered-'));
  assert.equal(copies.length,2);assert.ok(copies.every(([,body])=>body!==stalled));
  const r=await render(loader,{files,remoteCode:main});
  assert.equal(r.context.ORE_DASH_RUNTIME.version,'8.03-github');has(r,'前回コード');
});
test('separate Calendar records survive at equal times, including deadlines',async()=>{
  for(const [title,offset] of [['Synthetic event',3600000],['Synthetic event',86400000],['合成提出期限',86400000]]){
    const start=NOW+offset, events=['a','b'].map(id=>event(title,start,start+1000,id));
    const r=await render(main,{events});
    assert.equal(r.labels.filter(t=>t===title).length,2);
  }
});
test('the seventh appointment fills the row when six previous events end during acquisition',async()=>{
  const events=Array.from({length:6},(_,i)=>event('ending'+i,NOW-60000,NOW+100+i,'c'));
  events.push(event('still active',NOW+600000,NOW+660000,'d'));
  const r=await render(main,{events},(c,delay)=>{c.Request.prototype.loadJSON=()=>delay(1500,weatherJSON());});
  has(r,'still active');assert.ok(!r.labels.includes('直近の予定なし'));
});
test('deadline cleanup keeps the session date and explicit unknown time in both layouts',async()=>{
  for(const family of ['large','medium']){
    const events=[event('合成講習：受講申込期限（1/30回）',NOW+60000,NOW+120000,'a')];
    has(await render(main,{family,events}),'1/30回');
    const tomorrow=Date.parse('2030-01-31T00:00:00+09:00');
    const unknown=await render(main,{family,events:[event('合成申込期限【時刻未発表】',tomorrow,tomorrow+1000,'b')]});
    has(unknown,'未定');assert.ok(!unknown.labels.some(x=>x.includes('00:00')));
  }
});
test('a damaged six-day cache is rejected and an older valid model cannot displace a newer one',async()=>{
  const files=new Map();
  await render(main,{files});
  const target=[...files.keys()].find(p=>p.includes('/model-'));assert.ok(target);
  const older=await render(main,{files,now:NOW+60000,data:weatherJSON(NOW-900000)});
  has(older,'前回 12:00推定');
  const offline=await render(main,{files,now:NOW+120000,weatherError:true});
  has(offline,'前回 12:00推定');
  const damaged=JSON.parse(files.get(target));damaged.payload.daily.temperature_2m_min[5]=null;
  files.set(target,JSON.stringify(damaged));
  const r=await render(main,{files,weatherError:true});has(r,'天気を取得できません');
});
test('model slots skip identical data, accept corrections, and keep newer forecasts ahead of partial data',async()=>{
  const files=new Map(), data=weatherJSON(NOW);
  const run=(now,data,opts={})=>render(main,{runtime:null,files,now,data,...opts});
  await run(NOW,data);
  const same=await run(NOW+60000,data);
  assert.equal(same.record.writes.length,0);
  assert.ok(same.record.logs.some(line=>line.includes('source=network')&&line.includes('save=unchanged')));
  data.current.temperature_2m=25;
  const corrected=await run(NOW+120000,data);
  assert.ok(corrected.record.logs.some(line=>line.includes('save=saved')));
  const newer=weatherJSON(NOW+5*60000);
  await run(NOW+5*60000,newer);
  has(await run(NOW+6*60000,data),'前回 12:05推定');
  data.daily.weather_code[2]=null;
  has(await run(NOW+7*60000,data),'前回 12:05推定');
  const moved=await run(NOW+7*60000,data,{locationResult:{latitude:36,longitude:140}});
  has(moved,'天気 12:00推定');assert.ok(!moved.labels.some(t=>t.includes('前回')));
});
test('local weather date and units survive timezone and midnight boundaries',async()=>{
  const now=Date.parse('2030-01-30T23:59:59+09:00');
  const crossed=await render(main,{now},(c,delay)=>{c.Request.prototype.loadJSON=()=>delay(1500,weatherJSON(now+1500));});
  has(crossed,'1月31日');has(crossed,'今日降水92%');has(crossed,'天気 00:00推定');
  const data=weatherJSON();data.current.time='2030-01-30T03:00Z';
  has(await render(main,{data}),'12:00推定');
  data.current_units={temperature_2m:'°F'};
  has(await render(main,{data}),'天気を取得できません');
});
for(const family of ['medium','large']){
  test('first render after New Year uses the new agenda, deadline, anniversary and forecast '+family,async()=>{
    const now=Date.parse('2030-12-31T23:59:59+09:00'),midnight=now+1000;
    const events=[event('前日提出期限',now-60000,now-30000,'old'),
      event('新年の予定',midnight+60000,midnight+90000,'new'),
      event('年明け申込締切',midnight+95000,midnight+120000,'due')];
    let gps=0,forecasts=0;
    const r=await render(main,{family,now,events,runtime:null,cfg:{anniversaryMonth:1,anniversaryDay:1}},(c,delay)=>{
      const locate=c.Location.current;c.Location.current=()=>{gps++;return locate();};
      c.Request.prototype.loadJSON=()=>{forecasts++;return Promise.resolve(weatherJSON(now));};
      // The weather returns before midnight; Calendar finishes after it.
      const read=c.CalendarEvent.between;c.CalendarEvent.between=async(a,b)=>delay(1400,await read(a,b));
    });
    has(r,'今日');has(r,'新年の予定');has(r,'結婚記念日');has(r,'年明け申込締切');
    assert.ok(!r.labels.includes('前日提出期限'));has(r,'今日降水60%');has(r,'12/31 23:59推定');
    assert.equal(+r.record.published[0].refreshAfterDate,midnight+60000);
    assert.equal(gps,1);assert.equal(forecasts,1);assert.equal(r.record.published.length,1);
  });
  test('request refresh at forecast expiry and suppress weather expiring during a slow Calendar read '+family,async()=>{
    const now=Date.parse('2030-01-30T12:29:59+09:00'),data=weatherJSON(now-89*60000-59000);
    const opts={family,now,data,events:[],runtime:null};
    const fresh=await render(main,opts);
    has(fresh,'11:00推定');assert.equal(+fresh.record.published[0].refreshAfterDate,now+1001);
    const slow=await render(main,opts,(c,delay)=>{c.CalendarEvent.between=()=>delay(1500,[]);});
    has(slow,'天気データ古い');assert.ok(!slow.labels.some(t=>t.includes('11:00推定')));
    assert.equal(+slow.record.published[0].refreshAfterDate,now+1500+5*60000);
  });
}
test('new-day Calendar failure is disclosed while weather is retained and never refetched',async()=>{
  const now=Date.parse('2030-12-31T23:59:59+09:00');
  const r=await render(main,{now,runtime:null,events:[event('年末提出期限',now-60000,now-30000,'old')]},(c,delay)=>{
    let reads=0;
    const read=c.CalendarEvent.between;
    c.CalendarEvent.between=async(a,b)=>{if(++reads>3)throw Error('Access lost');return read(a,b);};
    c.Request.prototype.loadJSON=()=>delay(1500,weatherJSON(now+1500));
  });
  has(r,'1月1日');has(r,'取得失敗');has(r,'今日降水92%');assert.ok(!r.labels.includes('年末提出期限'));
  assert.equal(r.record.requests.length,1);assert.equal(r.record.published.length,1);
});
test('an offline forecast expiring at midnight cannot appear as the new day’s weather',async()=>{
  const now=Date.parse('2030-12-31T23:59:59+09:00'),files=new Map();
  await render(main,{files,now:now-60000});
  const r=await render(main,{files,now,weatherError:true,events:[]},(c,delay)=>{
    c.CalendarEvent.between=()=>delay(1600,[]);
  });
  assert.ok(r.record.logs.some(line=>line.includes('source=cache')));
  has(r,'1月1日');has(r,'天気を取得できません');
  assert.ok(!r.labels.some(t=>/降水\d|前回 .*推定/.test(t)));
});
test('cache expiry uses the earlier of the save time and forecast time on both sides of the boundary',async()=>{
  const files=new Map();
  await render(main,{now:NOW,files,data:weatherJSON(NOW+5*60000)});
  const before=await render(main,{files,now:NOW+89*60000,weatherError:true,events:[]});
  has(before,'前回 12:05推定');assert.equal(+before.record.published[0].refreshAfterDate,NOW+90*60000+1);
  const after=await render(main,{files,now:NOW+90*60000+1,weatherError:true,events:[]});
  has(after,'天気を取得できません');assert.ok(!after.labels.some(t=>t.includes('前回 12:05推定')));
});
test('freezing precipitation and partial day cells are explicit; diagnostics omit locations',async()=>{
  for(const code of [56,57,66,67]){
    const data=weatherJSON();data.current.weather_code=code;data.daily.weather_code[2]=null;
    const r=await render(main,{data});has(r,'着氷');has(r,'未取得');has(r,'31木');
    assert.ok(r.record.logs.every(x=>!x.includes('35.68')&&!x.includes('テスト市')));
  }
});

test('upcoming deadline stays visible after earlier deadlines expire',async()=>{
  const events=[-3,-2,4].map((h,i)=>event('受付'+i+'申込期限',NOW+h*3600000,NOW+h*3600000+60000,String(i)));
  for(const family of ['large','medium']){
    const r=await render(loader,{events,family});
    has(r,'受付2申込期限');
    if(family==='large'){has(r,'期限は直近2件');has(r,'画面作成');}
  }
});
test('Large shows creation time alongside a fallback warning',async()=>{
  const r=await render(loader,{cache:main,remoteError:true});has(r,'前回コード');has(r,'画面作成');
});
test('completed launch survives a marker cleanup failure',async()=>{
  const files=new Map();
  const first=await render(loader,{files},c=>{
    const fm=c.FileManager.local(),remove=fm.remove;
    fm.remove=p=>{if(p.endsWith('/active-large.txt'))throw Error('cleanup');remove(p);};
  });
  has(first,'Schedule today');
  const next=await render(loader,{files,now:NOW+60000});has(next,'Schedule today');
});
test('first migration preserves the last working legacy release',async()=>{
  const old=main.replaceAll(release,'1.85-github');
  const r=await render(loader,{cache:old});
  assert.equal(r.files.get('/documents/ore-dashboard-loader/rendered-100085.js'),old);
  assert.equal(r.files.get(CACHE),main);
});
test('partial temperatures retain the known half',async()=>{
  for(const key of ['temperature_2m_max','temperature_2m_min']){
    const data=weatherJSON();data.daily[key][1]=null;
    for(const family of ['large','medium']){
      const r=await render(loader,{data,family});has(r,'—');
      const other=key.endsWith('max')?'temperature_2m_min':'temperature_2m_max';
      assert.ok(r.labels.includes(String(data.daily[other][1])));
    }
  }
});

test('direct widgets keep slow live fixes even when city lookup stalls',async()=>{
  for(const family of ['medium','large']){
    const r=await render(main,{family,runtime:null},(c,delay)=>{
      c.Location.current=()=>delay(5200,{latitude:36.5,longitude:138.5});
      c.Location.reverseGeocode=never;
    });
    assert.equal(r.done,true);has(r,'Schedule today');
    assert.ok(r.record.requests.some(url=>new URL(url).searchParams.get('latitude')==='36.5'));
    assert.ok(!r.labels.includes('取得元不明'));
    assert.ok(r.record.logs.includes('[location] source=current gps=ok geocode=timeout'));
  }
});
test('retry a settled transient rejection or an invalid fix once',async()=>{
  for(const first of [()=>Promise.reject(Error('temporarily unavailable')),()=>({latitude:400}),()=>({latitude:40,longitude:140,horizontalAccuracy:-1})]){
    let calls=0;
    const r=await render(main,{runtime:null},c=>{
      c.Location.current=async()=>++calls===1?first():{latitude:38,longitude:138};
    });
    assert.equal(calls,2);has(r,'テスト市');
    assert.ok(r.record.requests.some(url=>new URL(url).searchParams.get('latitude')==='38'));
  }
});
test('live fix denial and a stalled request do not start repeated reads or fetch default-city weather',async()=>{
  for(const fail of [never,()=>Promise.reject(Error('permission denied'))]){
    let calls=0;
    const r=await render(main,{runtime:null},c=>{
      delete c.ORE_DASH_CONFIG;
      c.Location.current=()=>{calls++;return fail();};
    });
    assert.equal(calls,1);assert.equal(r.done,true);has(r,'位置情報未取得');has(r,'Schedule today');
    assert.equal(r.record.requests.length,0);assert.ok(!r.labels.includes('代替地点の天気'));
  }
});
test('deadline search includes the entire final display day and honors a shorter search limit',async()=>{
  const start=new Date(NOW);start.setHours(0,0,0,0);
  const exclusive=new Date(start);exclusive.setDate(exclusive.getDate()+31);
  const last=+exclusive-60000;
  const records=[event('最終日の申込期限',last,+exclusive,'inside'),event('翌日分の申込期限',+exclusive,+exclusive+60000,'outside')];
  const r=await render(main,{runtime:null,events:records});
  const scan=r.record.calendarReads.find(x=>x.start===+start&&x.end===+exclusive);
  assert.ok(scan);has(r,'最終日の申込期限');assert.ok(!r.labels.includes('翌日分の申込期限'));
  const short=await render(main,{events:records,cfg:{deadlineLookAheadDays:3}});
  const cap=new Date(NOW);cap.setDate(cap.getDate()+3);
  assert.ok(short.record.calendarReads.some(x=>x.start===+start&&x.end===+cap));
});

test('weather and city lookup overlap after the GPS fix; refresh honors settings and nearer events',async()=>{
  let fixAt,cityAt,forecastAt,publishedAt;
  const result=await render(main,{runtime:null,events:[]},(c,delay)=>{
    c.Location.current=async()=>{const fix=await delay(1000,{latitude:35.68,longitude:139.76});fixAt=c.Date.now();return fix;};
    c.Location.reverseGeocode=()=>{cityAt=c.Date.now();return delay(1000,[{locality:'Synthetic'}]);};
    c.Request.prototype.loadJSON=()=>{forecastAt=c.Date.now();return delay(2000,weatherJSON());};
    const publish=c.Script.setWidget;c.Script.setWidget=w=>{publishedAt=c.Date.now();publish(w);};
  });
  assert.equal(cityAt,fixAt);assert.equal(forecastAt,fixAt);assert.equal(publishedAt-NOW,3000);
  const widget=result.record.published.at(-1);
  assert.equal(+widget.refreshAfterDate,publishedAt+5*60000);
  const configured=await render(main,{events:[],cfg:{refreshMinutes:12}});
  assert.equal(+configured.record.published.at(-1).refreshAfterDate,NOW+12*60000);
  const due=NOW+2*60000;
  const boundary=await render(main,{events:[event('提出〆',due,due+1000,'due')]});
  assert.equal(+boundary.record.published.at(-1).refreshAfterDate,due);
});
test('deadline spellings and negations land in the right section without changing titles',async()=>{
  for(const [title,deadline] of [
    ['参加申込締め切り',true],['参加申込〆',true],['資料の提出締切り',true],['参加申し込み〆切り',true],
    ['資料整理（期限なし）',false],['受付締め切り：無し',false],['無期限の展示',false],
    ['会食で〆鯖',false],['提出期限（閲覧期限なし）',true],
    ['参加申込締切日なし',false],['資料整理（提出期限の設定なし）',false],
    ['受付締切日は設定がありません',false],['資料整理（期限のない作業）',false],
    ['提出期限（閲覧期限の設定なし）',true],['参加申込締切日のお知らせ',true]
  ]){
    const when=NOW+86400000;
    const r=await render(main,{runtime:null,events:[event(title,when,when+60000,'x')]});
    const divider=r.labels.indexOf('予定'), row=r.labels.indexOf(title);
    assert.ok(row>=0&&divider>=0,title);assert.equal(row<divider,deadline,title);
    assert.ok(r.labels.includes(deadline?'直近の予定なし':'30日以内の重要期限なし'));
  }
});
test('v1.87 city-hashed slots recover at the same GPS cell when the city cannot resolve',async()=>{
  const files=new Map();
  await render(main,{files});
  const slot=[...files.keys()].find(k=>k.includes('/model-'));
  assert.ok(slot);
  const orig=files.get(slot);
  const opts={files,now:NOW+5*60000,weatherError:true,runtime:null};
  const offline=await render(main,{...opts,geocodeError:true});
  has(offline,'前回 12:00推定');has(offline,'現在地・地名不明');assert.equal(files.get(slot),orig);
  for(const change of [{locationResult:{latitude:36,longitude:140},geocodeError:true},
    {geocodeResult:[{locality:'Different'}]},{locationError:true},{now:NOW+91*60000,geocodeError:true}]){
    const other=await render(main,{...opts,...change});
    has(other,'天気を取得できません');assert.ok(!other.labels.some(t=>t.includes('前回 12:00推定')));
  }
  const unnamed=new Map();
  await render(main,{files:unnamed,geocodeError:true});
  has(await render(main,{...opts,files:unnamed}),'前回 12:00推定');
});
