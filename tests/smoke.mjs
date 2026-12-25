// Render our built pages in a fresh, headless test profile with a simulated NextTodo bridge.
// Run after `npm run build`: node tests/smoke.mjs [path-to-chromium]. No NextTodo account needed.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

function mock() {
  const handlers = {};
  const date = n => {
    const d = new Date(); d.setDate(d.getDate()+n);
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  const samples = [
    ['提交首页改版设计稿',1,-1,'',true], ['和客户确认上线时间',0,0,'10:30',true], ['缴纳本月电费',2,0,'18:00'],
    ['梳理下一季度产品路线图',0,2,'',true], ['预约年度体检',2,4,'',true], ['制定英语阅读计划',3,null,'',true],
    ['请小林预订下午的会议室',0,0,'11:00'], ['请同事帮忙领取活动物料',1,0,'16:00'],
    ['整理手机相册里的截图',2,null], ['收集周末露营攻略',2,7], ['确认本周排期',0,0], ['整理读书笔记',3,2,'',true],
    ['请同事核对发票信息',0,0], ['给阳台的绿植换盆',2,null], ['回复设计交流会邀请',1,null],
  ];
  const state = window.fixture = {
    tasks:samples.map(([title,f,n,time,starred],i)=>{
      const done = i>=10 && i<=12;
      return {id:`t${i}`,folder_id:`f${f}`,title,starred,due:n==null?null:{date:date(n),time},created_at:i,updated_at:i,
        status:done?'done':'ready',done_at:done?Date.now():null};
    }),
    folders:['工作','设计项目','个人生活','学习成长'].map((name,i)=>({id:`f${i}`,parent_id:null,name})),
    prefs:{},completions:[],
  };
  const memory = window.memory = new Map([['q:t2',0],['q:t8',3]]);
  const log = window.log = {writes:[], ops:[], toast:[], choose:[], open:[], close:[], dialogs:[]};
  window.fire = event => handlers[event]?.(nt.context);
  window.nt = {
    context:{language:'zh',layout:'wide',theme:{dark:false},place:location.href.includes('index.html')?'page':'dialog',
      args:{q:1,folder:'f1',date:date(0),starred:true}},
    on:(name,fn)=>{handlers[name]=fn;return ()=>{};}, id:()=> 'new-task',
    data:async()=>structuredClone(state),
    apply:async ops=>{
      if(window.denied) throw {code:'forbidden'};
      log.ops.push(ops);
      for (const op of ops) {
        if(op.op==='task.create')state.tasks.push({...op,status:'ready',done_at:null});
        else if (op.op==='task.update') Object.assign(state.tasks.find(t=>t.id===op.id),
          'starred' in op ? {starred:op.starred,updated_at:Date.now()} : {status:op.done?'done':'ready',done_at:op.done?Date.now():null,updated_at:Date.now()});
      }
      window.fire('data');
    },
    storage:{get:async k=>memory.get(k),keys:async()=>[...memory.keys()],
      set:async(k,v)=>{if(window.noSpace)throw {code:'too_fast'};log.writes.push(k);memory.set(k,v);window.fire('data')},
      remove:async k=>{log.writes.push(k);memory.delete(k);window.fire('data')}},
    format:{due:async d=>`${d.date<date(0)?'逾期 1 天':d.date===date(0)?'今天':Number(d.date.slice(5,7))+'月'+Number(d.date.slice(8))+'日'}${d.time?' '+d.time:''}`,date:async d=>d},
      ui:{choose:async options=>{log.options=options;return log.choose.shift()??null},open:async id=>log.open.push(id),
      close:async arg=>{if(window.closeFailures){window.closeFailures--;throw {code:'too_fast'}}log.close.push(arg)},
      toast:async text=>log.toast.push(text),confirm:async()=>true,sound:async()=>{},onBack:()=>()=>{},
      dialog:async(id,o)=>{log.dialogs.push([id,o]);const result=window.dialogResult??null;window.dialogResult=null;return result},pickDate:async()=>date(1),pickTime:async()=>'19:15',pickFolder:async()=>'f2'},
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const el=document.createElement('style');el.textContent=`
      :root { --nt-font:'Segoe UI','Microsoft YaHei UI',sans-serif;--nt-font-size:16px;--nt-space:8px;--nt-line-height:1.45;
      --nt-text:#202630;--nt-text-variant:#68737f;--nt-surface:white;--nt-surface-container:white;--nt-surface-high:#f2f5f6;
      --nt-primary:#078568;--nt-on-primary:white;--nt-on-primary-container:#016952;--nt-primary-container:#dff4ed;
      --nt-rail:#e6eceb;--nt-outline:#94a2b0;--nt-outline-variant:#e0e4e8;--nt-card-margin:14px;--nt-radius:18px;--nt-radius-button:11px;
      --nt-card-edge:0 1px 2px #182e4810,0 0 0 1px #182e4805;--nt-press:#1827390c;
      --nt-error:#c83e3b;--nt-warn:#ad5917;--nt-error-container:#fff0ef;--nt-success:#20a87d;
      --nt-color-red:#ec5f58;--nt-color-blue:#5089e9;--nt-color-amber:#f3a72b;--nt-color-orange:#e99524;--nt-color-teal:#2bb486;
      --nt-inverse-surface:#25323a;--nt-on-inverse-surface:white;--nt-inverse-primary:#7de9c3}
      html.dark {--nt-surface:#171a1e;--nt-surface-container:#262b33;--nt-surface-high:#383f49;--nt-text:#f5f6f7;--nt-text-variant:#bdc4ce}
      body{margin:0;font-family:var(--nt-font);font-size:16px;background:var(--nt-surface);line-height:1.45}
      nt-card,nt-row{display:block}nt-row{padding:10px}nt-row [slot=sub],nt-card [slot=note]{display:block;font-size:13px}
    `;document.head.prepend(el);
  });
}

const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = path.join(root,'.check'); mkdirSync(tmp,{recursive:true});
const profile = mkdtempSync(path.join(tmp,'render-'));
const bin=process.argv[2] || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const proc=spawn(bin,['--headless','--disable-background-networking','--disable-sync','--disable-extensions','--disable-gpu',
  '--no-first-run','--no-default-browser-check','--disable-breakpad','--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore',windowsHide:true});
const pending = new Map(), errors=[];
let ws,seq=0;
function call(method,params={}) {
  return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({method,params,id}))});
}
async function evaluate(expression){
  const info=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(info.exceptionDetails)throw Error(info.exceptionDetails.exception.description);
  return info.result.value;
}
async function settle() {
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
}
async function size(width,height,scale=1) {
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:width<760});await settle();
}
async function load(name,selector){
  const url=pathToFileURL(path.join(root,'dist/plugin/'+name+'.html')).href;
  await call('Page.navigate',{url});
  for(let i=0;i<100;i++) {
    if(await evaluate(`location.href===${JSON.stringify(url)}&&!!document.querySelector(${JSON.stringify(selector)})`).catch(()=>false)){await settle();return}
    await wait(35);
  }
  throw Error(`Failed to render ${name} ${JSON.stringify(errors)}`);
}
async function click(selector){
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await settle();
}
async function screenshot(name){
  const {data}=await call('Page.captureScreenshot',{format:'png'});
  writeFileSync(path.join(tmp,name+'.png'),Buffer.from(data,'base64'));
}
async function checkLayout(width){
  const metrics=await evaluate(`(() => {
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const clipped=[...document.querySelectorAll('.nav-link,.controls button,.controls,.toolbar,.top,.copy,.title,.hint,.panel header,.identity,.progress')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.textContent.trim());
    const visibleGlyphs=[...document.querySelectorAll('.glyph use')].filter(el=>el.getBoundingClientRect().width>0).length;
    const sculptures=[...document.querySelectorAll('.sculpture')].filter(c=>c.width===900 && c.getContext('2d').getImageData(360,120,160,150).data.some(x=>x>180)).length;
    return {width:document.documentElement.scrollWidth,clipped,visibleGlyphs,sculptures,
      controls:Math.round(rect('.controls').height),firstRow:Math.round(rect('.panel .row').top),
      overlaps:[...document.querySelectorAll('.controls button')].some((b,i,buttons)=>buttons.slice(i+1).some(other=>{
        const a=b.getBoundingClientRect(),c=other.getBoundingClientRect();
        return Math.min(a.right,c.right)-Math.max(a.left,c.left)>1 && Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top)>1;
      }))};
  })()`);
  console.log(width,metrics);
  assert(metrics.width<=width+1);assert.deepEqual(metrics.clipped,[]);assert.equal(metrics.overlaps,false);
  assert.equal(metrics.visibleGlyphs,4);
  assert.equal(metrics.sculptures,4);
}
async function verify(){
  const plugin=JSON.parse(readFileSync(path.join(root,'dist/plugin/plugin.json'),'utf8'));
  const page=plugin.pages.find(p=>p.id==='matrix');
  assert.deepEqual(page.title,plugin.name);
  assert.equal(page.icon,plugin.icon);
  const endpoint=path.join(profile,'DevToolsActivePort');
  for(let i=0;i<150 && !existsSync(endpoint);i++) { if(proc.exitCode!=null) throw Error('Renderer exit '+proc.exitCode);await wait(80); }
  const port=Number(readFileSync(endpoint,'utf8').split('\n')[0]);
  const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(pages.find(p=>p.type==='page'&&p.url==='about:blank').webSocketDebuggerUrl);
  ws.onmessage=({data})=>{
    const {method,params,id,result,error}=JSON.parse(data);
    if(method==='Runtime.exceptionThrown')errors.push(params.exceptionDetails.exception?.description);
    const req=pending.get(id);if(!req)return;pending.delete(id);if(error)req.reject(Error(error.message));else req.resolve(result);
  };
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
  await call('Page.enable');await call('Runtime.enable');
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`(${mock.toString()})()`});
  await size(1150,760,2);await load('index','.panel');
  assert.equal(await evaluate('document.querySelector(".progress strong").textContent'),'3/13');
  assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),10);
  assert.equal(await evaluate('log.writes.length+log.ops.length'),0);
  for(const [w,h,scale,shot] of [[1440,900,1.5,'desktop'],[1150,760],[950,740],[768,700],[430,820],[390,844,2,'mobile'],[320,650]]){
    await size(w,h,scale);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".nav-link")].map(el=>el.dataset.act)'),['matrix','list','inbox']);
    assert.equal(await evaluate('document.querySelectorAll(".identity svg").length'),1);
    assert.equal(await evaluate('document.querySelectorAll(".panel").length'),4);
    assert.equal(await evaluate('document.querySelectorAll(".progress").length'),1);
    assert.equal(await evaluate('document.querySelector(".progress strong").textContent'),'3/13');
    assert.equal(await evaluate(`document.querySelector('[data-q="2"] .title').firstChild.textContent`),'尽快协调');
    await checkLayout(w);if(shot)await screenshot(shot);
  }
  await evaluate(`nt.context.language='en';fire('context')`);await settle();
  assert.equal(await evaluate('document.querySelector(".identity strong").textContent'),'Task Order');
  assert.equal(await evaluate(`document.querySelector('.panel[data-q="2"] .title').firstChild.textContent`),'Coordinate');
  await checkLayout(320);
  await evaluate(`nt.context.language='zh';fire('context')`);await settle();
  await click('.panel[data-q="2"] .band');assert.equal(await evaluate('document.querySelectorAll(".panel.folded").length'),1);
  await click('.panel[data-q="2"] .expand');assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),2);
  assert.equal(await evaluate(`document.querySelector('.panel .title').textContent`),'尽快协调');
  assert.equal(await evaluate('document.querySelector(".panel").getAttribute("aria-label")'),'尽快协调');
  await click('.top .primary');
  const [dialog,options]=await evaluate('log.dialogs.at(-1)');
  assert.equal(dialog,'add');assert.equal(options.args.q,2);
  await evaluate('log.choose.push("0")');await click('.move');assert.equal(await evaluate('memory.get("q:t6")'),0);
  assert.equal(await evaluate('log.options.find(option=>option.value==="2").label'),'尽快协调');
  await click('#feedback button');assert.equal(await evaluate('memory.has("q:t6")'),false);
  await click('.expand');
  await size(1140,780);
  await evaluate(`{const src=document.querySelector('.row'),target=document.querySelectorAll('.panel')[2],dataTransfer=new DataTransfer();for(const [el,event] of [[src,'dragstart'],[target,'dragover'],[target,'drop']])el.dispatchEvent(new DragEvent(event,{bubbles:true,cancelable:true,dataTransfer}));}`);await settle();
  assert.equal(await evaluate('memory.get("q:t0")'),2);assert.equal(await evaluate('log.ops.length'),0);
  assert.match(await evaluate('document.querySelector("#feedback").textContent'),/尽快协调/);
  await evaluate('log.choose.push("auto")');await click('[data-id="t0"] .move');assert.equal(await evaluate('memory.has("q:t0")'),false);
  await click('.complete');assert.equal(await evaluate('document.querySelector(".progress strong").textContent'),'4/13');
  await click('#feedback button');assert.equal(await evaluate('document.querySelector(".progress strong").textContent'),'3/13');
  await click('.row-main');assert.equal(await evaluate('log.open[0]'),'t0');
  await click('.panel [data-act="add"]');assert.equal(await evaluate('log.dialogs.at(-1)[1].args.q'),0);
  await click('.panel[data-q="2"] [data-act="zoom"]');
  assert.equal(await evaluate('document.querySelectorAll(".panel").length'),1);
  await click('[data-act="zoom"]');
  await evaluate('log.choose.push("new","compact","compact","due")');
  await click('[data-act="sort"]');assert.match(await evaluate(`document.querySelector('[data-act="sort"]').title`),/添加时间/);
  await click('.tune');assert.equal(await evaluate('document.querySelectorAll(".meta").length'),0);
  await click('.tune');await click('[data-act="sort"]');
  assert.equal(await evaluate('document.querySelectorAll(".panel .meta").length'),10);
  await click('[data-range="today"]');assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),5);
  await click('[data-range="all"]');await click('.tray-btn');assert.equal(await evaluate('document.querySelectorAll(".tray .row").length'),2);
  await click('[data-act="list"]');assert.equal(await evaluate('document.querySelectorAll(".sheet .row").length'),12);
  await click('[data-act="matrix"]');
  await click('[data-folder="f1"]');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".panel .row")].map(row=>row.dataset.id)'),['t0','t7']);
  await click('[data-folder="f1"]');
  await click('.search');await evaluate(`{const input=document.querySelector('#query');input.value='拍摄';input.dispatchEvent(new Event('input'))}`);
  assert.equal(await evaluate('document.querySelectorAll("#matches [data-id]").length'),0);
  await evaluate(`{const input=document.querySelector('#query');input.value='首页';input.dispatchEvent(new Event('input'))}`);
  await click('#matches button');assert.equal(await evaluate('log.open.at(-1)'),'t0');
  await click('[data-id="t6"] .star');assert.equal(await evaluate('log.ops.at(-1)[0].starred'),true);
  assert.equal(await evaluate('document.querySelector(`[data-q="0"] [data-id="t6"]`) !== null'),true);
  await click('#feedback button');assert.equal(await evaluate('log.ops.at(-1)[0].starred'),false);
  await click('[data-act="theme"]');assert.equal(await evaluate('document.documentElement.classList.contains("light")'),true);
  await screenshot('light');await click('[data-act="theme"]');
  await evaluate('window.denied=true');await click('.panel .complete');assert.match(await evaluate('log.toast.at(-1)'),/权限/);
  await evaluate(`nt.context.language='en';nt.context.theme.dark=true;fire('context')`);await settle();
  assert.match(await evaluate('document.querySelector(".title").innerText'),/Do now/);await screenshot('dark');
  for (const w of [1031,881,761,390]) {await size(w,740);await checkLayout(w)}
  await screenshot('dark-mobile');await size(1140,780);
  await evaluate(`fixture.tasks=Array.from({length:300},(_,i)=>({...fixture.tasks[0],id:'a'+i,title:'<b>Long</b> '.repeat(30)}));fire('data')`);
  assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),10);await click('.more');
  assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),300);
  assert.equal(await evaluate('document.querySelectorAll(".row b").length'),0);
  await evaluate(`document.body.style.fontSize='18px';fixture.tasks.forEach((t,i)=>{
    t.starred=false;if(i>=180)t.due=null;
  });fire('data')`);
  for(const w of [761,320,390]) {await size(w,720);await checkLayout(w)}
  await evaluate(`document.body.style.fontSize='';nt.context.language='zh';fire('context')`);await size(1140,780);
  await evaluate(`(() => {
    const addDays=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
    const sample=fixture.tasks[0];
    fixture.tasks=[
      {...sample,id:'source',title:'source',starred:false,due:{date:addDays(30)},status:'ready',done_at:null,created_at:0,updated_at:0},
      ...Array.from({length:11},(_,i)=>({...sample,id:'target'+i,title:'target'+i,starred:true,due:{date:addDays(i+2)},status:'ready',done_at:null,created_at:i+1,updated_at:i+1})),
    ];
    memory.clear();memory.set('q:source',2);fire('data');
  })()`);await settle();
  await evaluate('log.choose.push("1")');await click('[data-id="source"] .move');
  const movedIds=await evaluate('[...document.querySelectorAll(`[data-q="1"] .row`)].map(row=>row.dataset.id)');
  assert.equal(movedIds.length,12,JSON.stringify(movedIds));
  assert.equal(await evaluate('document.querySelector(`[data-id="source"]`).classList.contains("targeted")'),true);
  await click('#feedback button');
  assert.equal(await evaluate('document.querySelectorAll(`[data-q="2"] .row`).length'),1);
  assert.equal(await evaluate('document.querySelector(`[data-id="source"]`).classList.contains("targeted")'),true);
  await evaluate(`(() => {
    const addDays=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
    const sample=fixture.tasks[0];
    fixture.tasks=[
      ...Array.from({length:11},(_,i)=>({...sample,id:'add-target'+i,title:'add-target'+i,starred:true,due:{date:addDays(i+2)},status:'ready',done_at:null,created_at:i+1,updated_at:i+1})),
      {...sample,id:'added',title:'added',starred:true,due:{date:addDays(20)},status:'ready',done_at:null,created_at:20,updated_at:20},
    ];
    memory.clear();dialogResult={id:'added'};fire('data');
  })()`);await settle();await click('.top .primary');
  assert.equal(await evaluate('document.querySelectorAll(`[data-q="1"] .row`).length'),12);
  assert.equal(await evaluate('document.querySelector(`[data-id="added"]`).classList.contains("targeted")'),true);
  await evaluate(`(() => {
    const addDays=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
    const sample=fixture.tasks[0];
    fixture.tasks=[
      ...Array.from({length:11},(_,i)=>({...sample,id:'open'+i,title:'open'+i,starred:true,due:{date:addDays(i+2)},status:'ready',done_at:null,created_at:i+1,updated_at:i+1})),
      {...sample,id:'finished',title:'finished',starred:true,due:{date:addDays(20)},status:'done',done_at:Date.now(),created_at:20,updated_at:20},
    ];
    memory.clear();fire('data');
  })()`);await settle();await click('.progress');
  assert.equal(await evaluate('document.querySelector(`[data-id="finished"]`)?.classList.contains("done")'),true);
  assert.equal(await evaluate('document.querySelectorAll(`[data-q="1"] .row`).length'),12);
  await evaluate('fixture.tasks=[];fire("data")');assert.equal(await evaluate('document.querySelectorAll(".panel .empty").length'),4);
  await click('.panel[data-q="2"] .empty');assert.equal(await evaluate('log.dialogs.at(-1)[1].args.q'),2);
  await size(390,740);await load('settings','#toggle');await screenshot('rules');await click('[data-step="1"]');await click('#toggle');
  assert.deepEqual(await evaluate('memory.get("rules")'),{days:2,undatedInbox:false});
  await load('add','#task-title');await screenshot('add');
  await click('[data-testid="date-clear"]');assert.equal(await evaluate('document.querySelector(`[data-testid="time-pick"]`).disabled'),true);
  await click('[data-day="1"]');assert.equal(await evaluate('document.querySelector(`[data-testid="time-pick"]`).disabled'),false);
  await click('[data-testid="quadrant-2"]');
  assert.equal(await evaluate('document.querySelector(".quadrant-card.is-selected strong").textContent'),'尽快协调');
  assert.equal(await evaluate('document.querySelector(".selection-label").textContent'),'尽快协调');
  await evaluate(`nt.context.language='en';fire('context')`);await settle();
  assert.equal(await evaluate('document.querySelector(".selection-label").textContent'),'Coordinate');
  await evaluate(`nt.context.language='zh';fire('context')`);await click('[data-testid="quadrant-1"]');
  await evaluate(`{const el=document.querySelector('#task-title');el.value='  新事项  ';el.dispatchEvent(new Event('input'));el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}));}`);
  assert.equal(await evaluate('log.ops.length'),0);await click('[data-testid="time-pick"]');await evaluate('window.closeFailures=1');await click('[data-testid="save"]');
  assert.equal(await evaluate('log.ops.length'),1);assert.equal(await evaluate('log.ops[0][0].title'),'新事项');
  assert.equal(await evaluate('log.ops[0][0].due.time'),'19:15');assert.equal(await evaluate('memory.get("q:new-task")'),1);
  assert.match(await evaluate('document.querySelector(`[data-testid="save"]`).textContent'),/重试关闭/);
  assert.equal(await evaluate('document.querySelector(`[data-testid="task-title"]`).disabled'),true);
  await click('[data-testid="save"]');assert.equal(await evaluate('log.close.at(-1).q'),1);
  await size(650,790);await load('add','#task-title');await evaluate(`window.noSpace=true;document.querySelector('#task-title').value='partial'`);await click('[data-testid="save"]');
  assert.equal(await evaluate('log.ops.length'),1);assert.equal(await evaluate('log.close.at(-1)?.q'),-1);
  assert.deepEqual(errors,[]);
  console.log('PASS: built pages / mock host, drag, undo, progress, filters, permissions, 300 rows, empty, settings, add and partial failure');
}
const timeout=setTimeout(()=>{proc.kill();process.exit(2)},40000);
try {await verify()} finally {
  clearTimeout(timeout);
  if(ws?.readyState===1){ws.send(JSON.stringify({id:++seq,method:'Browser.close'}));ws.close()}
  else if(proc.exitCode==null)proc.kill();
}
