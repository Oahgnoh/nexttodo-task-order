// Render our built pages in a fresh, headless test profile with a simulated NextTodo bridge.
// Run after `npm run build`: node tests/smoke.mjs [path-to-chromium]. No NextTodo account needed.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { checkAppearance } from './appearance.mjs';
import { checkPhoneGrid } from './phone-grid.mjs';
import { checkCard } from './card.mjs';
import { checkAddLayout } from './add-layout.mjs';
import { mockHostControls } from './native-controls.mjs';
import { mockAssignment } from './assignment-host.mjs';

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
  const memory = window.memory = new Map([['q:t2',0],['q:t8',3],['pulse:appearance','dark']]);
  const local = window.local = new Map();
  let session = 0;
  const log = window.log = {reads:[], writes:[], ops:[], toast:[], choose:[], open:[], close:[], dialogs:[], swipes:[], menus:[], confirms:[]};
  window.fire = event => {
    if (event === 'context') {
      document.documentElement.toggleAttribute('data-host-dark',nt.context.theme.dark);
      document.documentElement.dataset.ntScheme=nt.context.theme.dark?'dark':'light';
    }
    return handlers[event]?.(nt.context);
  };
  window.nt = {
    context:{language:'zh',layout:'wide',theme:{dark:false},place:location.href.includes('index.html')?'page':'dialog',
      args:{q:1,folder:'f1',rootName:'我的 <收件箱>',date:date(0),starred:true,rules:{days:3,undatedInbox:false}}},
    on:(name,fn)=>{handlers[name]=fn;return ()=>{};}, id:()=>nt.context.place==='page'?`dialog-${++session}`:'new-task',
    device:{storage:{get:async k=>local.get(k),set:async(k,v)=>{if(window.noSpace)throw {code:'too_fast'};local.set(k,structuredClone(v))}}},
    cards:{
      list:async()=>window.published ? [structuredClone(window.published)] : [],
      set:async(name,card)=>{
        if(window.rejectCard)throw {code:'too_fast'};
        window.cardWrites=(window.cardWrites??0)+1;
        window.published=card ? {name,card:structuredClone(card)} : null;
      },
    },
    data:async()=>structuredClone(state),
    apply:async ops=>{
      if(window.denied) throw {code:'forbidden'};
      log.ops.push(ops);
      for (const op of ops) {
        if(op.op==='task.create')state.tasks.push({...op,status:'ready',done_at:null});
        else if (op.op==='task.delete') state.tasks=state.tasks.filter(t=>t.id!==op.id);
        else if (op.op==='task.update') Object.assign(state.tasks.find(t=>t.id===op.id),
          'starred' in op ? {starred:op.starred} : {status:op.done?'done':'ready',done_at:op.done?Date.now():null,updated_at:Date.now()});
      }
      window.fire('data');
    },
    storage:{get:async k=>{log.reads.push(k);return memory.get(k)},keys:async()=>[...memory.keys()],
      set:async(k,v)=>{if(window.noSpace)throw {code:'too_fast'};log.writes.push(k);memory.set(k,v);window.fire('data')},
      remove:async k=>{log.writes.push(k);memory.delete(k);window.fire('data')}},
    format:{due:async d=>`${d.date<date(0)?'逾期 1 天':d.date===date(0)?'今天':Number(d.date.slice(5,7))+'月'+Number(d.date.slice(8))+'日'}${d.time?' '+d.time:''}`,date:async d=>d},
      ui:{choose:async (options,{at,value})=>{log.options=options;log.pick=[at.dataset.option||at.dataset.act,value];if(at.matches('.row'))log.menus.push(at.dataset.id);return log.choose.shift()??null},open:async id=>log.open.push(id),
      swipe:async(id,side,{at})=>{log.swipes.push([id,side,at.dataset.id]);if(window.unsupported)throw {code:'unsupported'}},
      close:async arg=>{if(window.closeFailures){window.closeFailures--;throw {code:'too_fast'}}log.close.push(arg)},
      toast:async text=>{log.toast.push(text)},confirm:async text=>{log.confirms.push(text);return !window.decline},sound:async()=>{},
      onBack:handler=>{const back=window.back=()=>{window.back=null;handler()};return ()=>{if(window.back===back)window.back=null}},
      dialog:async(id,o)=>{log.dialogs.push([id,o]);
        const result=window.dialogResult??null;window.dialogResult=null;return result},pickDate:async()=>date(1),pickTime:async()=>'19:15',pickFolder:async()=>'f2'},
  };
  if(location.pathname.endsWith('/background.html')) nt.context.place='background';
  if(location.pathname.endsWith('/add.html')) memory.set('rules',nt.context.args.rules);
  if(location.pathname.endsWith('/inbox.html')) nt.context.args={range:'all',folder:'',sort:'due',starOnly:false,done:true,compact:false,grid:true,target:'t13'};
  if(location.pathname.endsWith('/assign.html')) nt.context.args={id:'t13'};
  document.addEventListener('DOMContentLoaded',()=>{
    const el=document.createElement('style');el.textContent=`
      :root { --nt-font:'Segoe UI','Microsoft YaHei UI',sans-serif;--nt-font-size:16px;--nt-space:8px;--nt-line-height:1.45;
      --nt-text:#202630;--nt-text-variant:#65717b;--nt-surface:#f5f6f8;--nt-surface-container:#fcfdff;--nt-surface-high:#f0f2f5;
      --nt-group:white;--nt-icon-stroke:1.85;--nt-radius-small:10px;--nt-separator-inset:16px;
      --nt-selection:#d9f2e9;--nt-on-selection:#00694d;background:var(--nt-surface);
      --nt-primary:#078568;--nt-on-primary:white;--nt-on-primary-container:#016952;--nt-primary-container:#dff4ed;
      --nt-rail:#e6eceb;--nt-outline:#94a2b0;--nt-outline-variant:#e0e4e8;--nt-card-margin:14px;--nt-radius:18px;--nt-radius-button:11px;
      --nt-card-edge:0 1px 2px #182e4810,0 0 0 1px #182e4805;--nt-press:#1827390c;
      --nt-error:#c83e3b;--nt-warn:#ad5917;--nt-error-container:#fff0ef;--nt-success:#20a87d;
      --nt-color-red:#ec5f58;--nt-color-blue:#5089e9;--nt-color-amber:#f3a72b;--nt-color-orange:#e99524;--nt-color-teal:#2bb486;
      --nt-inverse-surface:#25323a;--nt-on-inverse-surface:white;--nt-inverse-primary:#7de9c3}
      html[data-host-dark] {--nt-surface:#171a1e;--nt-group:#262b33;--nt-surface-container:#222831;--nt-surface-high:#383f49;
        --nt-text:#f5f6f7;--nt-text-variant:#bdc4ce;--nt-outline-variant:#414953;--nt-outline:#8895a4;--nt-rail:#404753;
        --nt-selection:#283d62;--nt-on-selection:#dce8ff;--nt-primary:#9ebfff;--nt-on-primary:#11264a;
        --nt-primary-container:#283d62;--nt-on-primary-container:#dce8ff;--nt-error:#ff9292;--nt-press:#ffffff12}
      body{margin:0;font-family:var(--nt-font);font-size:var(--nt-font-size);color:var(--nt-text);line-height:var(--nt-line-height)}
      *{box-sizing:border-box;scrollbar-width:none}
      button{min-height:40px;padding:0 20px;white-space:nowrap;border-radius:var(--nt-radius-button)}
      input{min-height:48px}
       nt-card,nt-row{display:block}nt-card [slot=note]{display:block;font-size:13px}
       nt-card{margin-inline:var(--nt-card-margin);background:var(--nt-group);border-radius:var(--nt-radius);box-shadow:var(--nt-card-edge)}
       nt-row+nt-row{border-top:1px solid var(--nt-outline-variant)}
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
  return new Promise((resolve,reject)=>{
    const id=++seq;
    const timeout=setTimeout(()=>{pending.delete(id);reject(Error(`Browser did not answer ${method} ${params.expression?.slice(0,80) ?? ''}`))},7000);
    pending.set(id,{resolve:value=>{clearTimeout(timeout);resolve(value)},reject:error=>{clearTimeout(timeout);reject(error)}});
    ws.send(JSON.stringify({method,params,id}));
  });
}
async function evaluate(expression){
  const info=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(info.exceptionDetails)throw Error(info.exceptionDetails.exception.description);
  return info.result.value;
}
async function settle() {
  await evaluate('new Promise(r=>{setTimeout(r,150);requestAnimationFrame(()=>requestAnimationFrame(r))})');
}
async function size(width,height,scale=1) {
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:width<760});await settle();
}
async function load(name,selector,fragment=''){
  const url=pathToFileURL(path.join(root,'dist/plugin/'+name+'.html')).href+fragment;
  await call('Page.navigate',{url});
  for(let i=0;i<100;i++) {
    if(await evaluate(`location.href===${JSON.stringify(url)}&&!!document.querySelector(${JSON.stringify(selector)})`).catch(()=>false)){await settle();return}
    await wait(35);
  }
  throw Error(`Failed to render ${name} ${JSON.stringify(errors)}`);
}
async function click(selector){
  await evaluate(`(() => {const el=(window.pickerDoc?.querySelector(${JSON.stringify(selector)}) ?? document.querySelector(${JSON.stringify(selector)}));(el.matches('nt-button') ? el.shadowRoot.querySelector('button') : el).click()})()`);await settle();
}
const native = (selector, part) => `document.querySelector(${JSON.stringify(selector)}).shadowRoot.querySelector(${JSON.stringify(part)})`;
async function clickNative(selector, part){
  await evaluate(`${native(selector,part)}.click()`);await settle();
}
async function selectRange(value){
  await clickNative('.ranges',`[data-value="${value}"]`);
}
async function toggleOption(key){
  await evaluate(`{const prefs=local.get('board-filters')??{range:'all',folder:'',sort:'due',starOnly:false,done:false,compact:false,grid:true};
    prefs.${key}=!prefs.${key};local.set('board-filters',prefs);fire('context')}`);await settle();
}
async function checkDisplayLatency(){
  await size(390,740);await load('index','#app.tiled .panel','?display-latency');
  await checkToolbar();
  // Hold a real board refresh open. A settings change must paint from the last
  // snapshot before the host returns tasks, even if focus arrives mid-refresh.
  const timing=await evaluate(`(async()=>{
    const frame=()=>new Promise(r=>requestAnimationFrame(r));
    const set=grid=>local.set('board-filters',{range:'all',folder:'',sort:'due',starOnly:false,done:false,compact:false,grid});
    const data=nt.data;let unblock;const barrier=new Promise(r=>{unblock=r});
    nt.data=async()=>{await barrier;return data()};
    set(false);const start=performance.now(), pending=fire('data');await frame();await frame();
    const changed=!!document.querySelector('.tiles'), ms=Math.round(performance.now()-start);
    set(true);window.dispatchEvent(new Event('focus'));await frame();await frame();
    const returned=!!document.querySelector('#app.tiled');
    nt.data=data;unblock();await pending;
    return {changed,returned,latest:!!document.querySelector('#app.tiled'),ms};
  })()`);
  console.log('Layout during blocked task read:',timing);
  assert.ok(timing.changed && timing.returned && timing.latest, JSON.stringify(timing));

  // Simulate an embedded settings page with shared device storage. There is no
  // focus, visibility or data event when its switch is pressed.
  const settings=readFileSync(path.join(root,'dist/plugin/settings.html'),'utf8')
    .replace('<head>','<head><script>nt.context.place="settings";nt.device.storage=parent.nt.device.storage</script>');
  await evaluate(`new Promise(resolve=>{const f=window.settingsFrame=document.createElement('iframe');
    f.hidden=true;f.onload=()=>resolve(true);f.srcdoc=${JSON.stringify(settings)};document.body.append(f)})`);
  await evaluate(`window.toggleGrid=()=>settingsFrame.contentDocument.querySelector('#option-grid').shadowRoot.querySelector('button').click();
    window.previousData=nt.data;window.taskReads=0;nt.data=()=>{taskReads++;return previousData()};toggleGrid()`);
  await settle();
  assert.ok(await evaluate(`!local.get('board-filters').grid && !!document.querySelector('.tiles') && taskReads===0`),'settings frame should switch layout without a task read');
  await evaluate(`toggleGrid();toggleGrid();toggleGrid()`);await settle();
  assert.ok(await evaluate(`local.get('board-filters').grid && !!document.querySelector('#app.tiled') && taskReads===0`));
  await evaluate(`window.noSpace=true;toggleGrid()`);await settle();
  assert.ok(await evaluate(`!!settingsFrame.contentDocument.querySelector('#retry-save') && !!document.querySelector('#app.tiled')`));
  await evaluate(`settingsFrame.remove();window.noSpace=false`);

  // A sandboxed phone settings frame can write device storage but cannot
  // broadcast to the board. Returning from the sheet need not focus the page.
  const isolated=settings.replace('nt.context.place="settings"','window.BroadcastChannel=undefined;nt.context.place="settings"');
  await evaluate(`new Promise(resolve=>{const f=window.settingsFrame=document.createElement('iframe');
    f.hidden=true;f.onload=()=>resolve(true);f.srcdoc=${JSON.stringify(isolated)};document.body.append(f)})`);
  for (const grid of [false,true]) {
    const state=await evaluate(`(async()=>{
      const start=performance.now(), selector=${JSON.stringify(grid?'#app.tiled':'.tiles')};
      toggleGrid();
      while(!document.querySelector(selector) && performance.now()-start<1200) await new Promise(r=>setTimeout(r,20));
      return {saved:local.get('board-filters').grid,painted:!!document.querySelector(selector),taskReads,ms:Math.round(performance.now()-start)};
    })()`);
    console.log('Phone layout without broadcast, host events or taps:',state);
    assert.ok(state.saved===grid && state.painted && state.taskReads===0,'layout must switch both ways without touching the board');
  }
  await evaluate(`settingsFrame.remove();nt.data=previousData`);

  // Two foreground notifications, with the stale storage response arriving last.
  await evaluate(`{const get=nt.device.storage.get;nt.device.storage.get=()=>new Promise(r=>{window.stale=()=>r({...local.get('board-filters'),grid:false})});
    window.dispatchEvent(new Event('focus'));nt.device.storage.get=get;window.dispatchEvent(new Event('pageshow'));stale()}`);
  await settle();assert.ok(await evaluate(`!!document.querySelector('#app.tiled')`));

  // No device polling while hidden or wide. Returning to the board should
  // immediately pick up a switch changed while the WebView was hidden.
  await evaluate(`window.readCount=0;window.originalGet=nt.device.storage.get;
    nt.device.storage.get=k=>{readCount++;return originalGet(k)};
    Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));
    local.get('board-filters').grid=false`);
  await wait(550);assert.equal(await evaluate('readCount'),0);
  await evaluate(`delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))`);await settle();
  assert.ok(await evaluate(`!!document.querySelector('.tiles')`));
  await size(980,740);await evaluate('readCount=0');await wait(550);
  assert.equal(await evaluate('readCount'),0);

  // NextTodo isolates plugin frames: device writes don't notify peers, but
  // nt.storage writes make the host fire `data` for every foreground frame.
  // Wire both stores to the same host, without a channel or synthetic focus.
  const wired=isolated.replace('nt.device.storage=parent.nt.device.storage',
    'nt.device.storage=parent.nt.device.storage;nt.storage=parent.nt.storage;nt.id=()=>parent.nt.id()');
  for (const width of [980,390]) {
    await size(width,740);await load('index','#app .panel',`?display-host-${width}`);
    await evaluate(`new Promise(resolve=>{const f=window.settingsFrame=document.createElement('iframe');
      f.hidden=true;f.onload=()=>resolve(true);f.srcdoc=${JSON.stringify(wired)};document.body.append(f)})`);
    await evaluate(`window.notifications=[];window.settingsRoot=settingsFrame.contentDocument;
      window.sendChange=nt.storage.set;nt.storage.set=async(k,v)=>{
        if(window.rejectNotice)throw {code:'too_fast'};
        notifications.push([k,v]);await sendChange(k,v);
        if(!window.delayNotice)settingsFrame.contentWindow.fire('data')};
      window.pressSwitch=key=>settingsRoot.querySelector('#option-'+key).shadowRoot.querySelector('button').click();
      const tasks=nt.data;let resume;const barrier=new Promise(r=>{resume=r});window.resumeTasks=resume;
      nt.data=async()=>{await barrier;return tasks()}`);
    const cases=[['compact','#app.compact'],['starOnly','.clear-star'],['done','.row.done']];
    if(width===390)cases.push(['grid','#app.tiled']);
    for(const [key,selector] of cases) for(const on of key==='grid'?[false,true]:[true,false]) {
      const state=await evaluate(`(async()=>{
        const start=performance.now();pressSwitch('${key}');
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        return {saved:local.get('board-filters').${key},painted:!!document.querySelector('${selector}'),ms:Math.round(performance.now()-start)};
      })()`);
      assert.ok(state.saved===on && state.painted===on,`${width}px ${key}=${on} without focus or task data: ${JSON.stringify(state)}`);
    }
    const signals=await evaluate('notifications');
    assert.equal(signals.length,cases.length*2);
    assert.ok(signals.every(([key,value])=>key==='board-display-revision' && typeof value==='string'));
    assert.equal(new Set(signals.map(([,v])=>v)).size,signals.length);
    // Reverse direction: a board action must reach the already mounted form.
    await evaluate(`pressSwitch('starOnly')`);await settle();await click('.clear-star');
    assert.ok(await evaluate(`!settingsRoot.querySelector('#option-starOnly[checked]') && !local.get('board-filters').starOnly`));
    // Even if this frame has not heard the notice yet, editing a different
    // switch must not put its old Starred only value back into storage.
    await evaluate(`pressSwitch('starOnly');window.delayNotice=true`);await settle();await click('.clear-star');
    assert.ok(await evaluate(`!!settingsRoot.querySelector('#option-starOnly[checked]')`));
    await evaluate(`pressSwitch('done')`);await settle();
    assert.ok(await evaluate(`!local.get('board-filters').starOnly && !settingsRoot.querySelector('#option-starOnly[checked]') && !document.querySelector('.clear-star')`));
    await evaluate(`window.delayNotice=false;pressSwitch('done')`);await settle();
    await evaluate(`window.rejectNotice=true;pressSwitch('compact')`);await settle();
    assert.ok(await evaluate(`local.get('board-filters').compact && !!settingsRoot.querySelector('#retry-save')`));
    await evaluate(`window.rejectNotice=false;
      nt.device.storage.set=async()=>{throw Error('retry must not rewrite saved switches')};settingsRoot.querySelector('#retry-save').shadowRoot.querySelector('button').click()`);
    await settle();assert.ok(await evaluate(`!settingsRoot.querySelector('#retry-save') && !!document.querySelector('#app.compact')`));
    await evaluate(`resumeTasks();settingsFrame.remove()`);
    console.log(`PASS: ${width}px isolated settings, ${cases.length} switches both ways within two frames without board input, notification retry`);
  }
}
async function checkDisplaySettings(){
  await size(320,640);await load('settings','#option-grid');
  assert.ok(await evaluate(`document.querySelectorAll('#rules nt-switch').length===4 && !!document.querySelector('#option-grid[checked]') && !document.querySelector('[data-option=folder],[data-option=sort]')`));
  await clickNative('#option-grid','button');await click('[data-option=compact]');
  await evaluate(`window.noSpace=true`);await click('[data-option=starOnly]');
  assert.ok(await evaluate(`!!document.querySelector('#retry-save') && !local.get('board-filters').starOnly`));
  await evaluate(`window.noSpace=false`);await click('#retry-save');
  await evaluate(`for(const k of ['done','compact','compact'])document.querySelector('[data-option='+k+']').click()`);await settle();
  const stored=await evaluate(`local.get('board-filters')`);
  assert.deepEqual(stored,{grid:false,compact:true,done:true,starOnly:true,range:'all',sort:'due',folder:''});
  await screenshot('board-settings');
  const {grid,...legacy}=stored;
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:`local.set('board-filters',${JSON.stringify({...legacy,folder:'f1',sort:'star',range:'today'})})`});
  await load('index','#app.tiled.compact .clear-star');await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  assert.ok(await evaluate(`!!document.querySelector('.clear-folder') && !!document.querySelector('.clear-star')
    && document.querySelector('.ranges').getAttribute('value')==='today'
    && document.querySelector('[data-act=sort]').title.includes('标星优先')`));
  await click('.clear-star');await click('.clear-folder');await selectRange('week');await evaluate(`log.choose.push('f1','new')`);
  await click('.top [data-act=folder]');await click('.top [data-act=sort]');
  const chosen = await evaluate(`local.get('board-filters')`);
  assert.deepEqual(chosen,{...stored,grid:true,starOnly:false,range:'week',folder:'f1',sort:'new'});
  assert.deepEqual(await evaluate(`log.writes`),['board-display-revision']);
  await evaluate(`local.get('board-filters').grid=false;window.dispatchEvent(new Event('focus'))`);await settle();
  assert.ok(await evaluate(`document.querySelector('.tiles') && document.querySelector('.clear-folder span').textContent==='设计项目' && document.querySelector('[data-act=sort]').title.includes('添加时间') && document.querySelector('.ranges').getAttribute('value')==='week'`));
  await click('.tray-btn');assert.deepEqual(await evaluate('log.dialogs.at(-1)'),['inbox',{title:'待分配',args:{...chosen,grid:false,target:''}}]);
  assert.ok(await evaluate(`!document.querySelector('.tray,.tray-scrim') && document.activeElement.matches('.tray-btn')`));

  // Top filters are device-local board state: selecting them survives leaving
  // the page, and changing a settings switch must not restore old defaults.
  const reloadWithDevice = async (name, selector) => {
    const values = await evaluate('[...local]');
    const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument',{source:`for(const [k,v] of ${JSON.stringify(values)})local.set(k,v)`});
    try { await load(name,selector,'?remembered-filters'); }
    finally { await call('Page.removeScriptToEvaluateOnNewDocument',{identifier}); }
  };
  await reloadWithDevice('settings','#option-compact');
  await click('[data-option=compact]');
  assert.deepEqual(await evaluate(`local.get('board-filters')`),{...chosen,grid:false,compact:false});
  await reloadWithDevice('index','.panel');
  assert.ok(await evaluate(`document.querySelector('.ranges').getAttribute('value')==='week'
    && document.querySelector('[data-act=folder]').title.includes('设计项目')
    && document.querySelector('[data-act=sort]').title.includes('添加时间')`));
  await evaluate(`fixture.folders=fixture.folders.filter(f=>f.id!=='f1');fire('data')`);await settle();
  await evaluate(`window.dispatchEvent(new Event('focus'))`);await settle();
  assert.ok(await evaluate(`!document.querySelector('.clear-folder') && document.querySelector('.ranges').getAttribute('value')==='week'`));
  await evaluate(`log.choose.push('root')`);await click('[data-act=folder]');await click('.clear-folder');
  await selectRange('all');
  assert.deepEqual(await evaluate(`local.get('board-filters')`),{...chosen,grid:false,compact:false,range:'all',folder:''});
  assert.deepEqual(await evaluate('log.writes'),[]);
}
async function checkRefreshRegressions(){
  // An open settings page follows a remote rule change and refuses to put a
  // stale draft back over the newer value.
  await size(390,700);await load('settings','#urgent-days','?refresh-rules');
  await evaluate(`memory.set('rules',{days:5,undatedInbox:false});fire('data')`);await settle();
  assert.equal(await evaluate(`document.querySelector('#urgent-days').getAttribute('value')`),'5');
  await evaluate(`document.querySelector('#urgent-days').shadowRoot.querySelector('[data-step="1"]').click();memory.set('rules',{days:2,undatedInbox:true});fire('data')`);await settle();
  assert.equal(await evaluate(`document.querySelector('#urgent-days').getAttribute('value')`),'2');
  assert.match(await evaluate(`document.querySelector('#notice').textContent`),/其他页面更新|changed elsewhere/);
  assert.equal(await evaluate(`memory.get('rules').days`),2);
  // Save before any notification: check the remote baseline again, and don't close.
  await evaluate(`memory.set('rules',{days:12,undatedInbox:false});${native('#urgent-days','[data-step="1"]')}.click();${native('#finish','button')}.click()`);await settle();
  assert.deepEqual(await evaluate(`[document.querySelector('#urgent-days').getAttribute('value'),memory.get('rules'),log.writes,log.close]`),['12',{days:12,undatedInbox:false},[],[]]);
  await clickNative('#urgent-days','[data-step="1"]');await click('#finish');
  assert.deepEqual(await evaluate(`memory.get('rules')`),{days:13,undatedInbox:false});

  // The add preview reads the current rules instead of keeping the opener's
  // stale snapshot for the life of the dialog.
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:`memory.set('rules',{days:1,undatedInbox:true});Object.assign(nt.context.args,{q:-1,folder:null,date:'',starred:false})`});
  await load('add','#task-title','?refresh-add');await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  assert.match(await evaluate(`document.querySelector('[data-testid=quadrant-value]').textContent`),/待分配/);
  await evaluate(`window.draftTitle=document.querySelector('#task-title');draftTitle.focus();draftTitle.value='输入中';draftTitle.dispatchEvent(new Event('input'));draftTitle.setSelectionRange(1,2);
    memory.set('rules',{days:1,undatedInbox:false});fire('data')`);await settle();
  assert.match(await evaluate(`document.querySelector('[data-testid=quadrant-value]').textContent`),/暂时搁置/);
  assert.deepEqual(await evaluate(`[document.activeElement===draftTitle,draftTitle.value,draftTitle.selectionStart,draftTitle.selectionEnd]`),[true,'输入中',1,2]);
  await click('[data-testid=quadrant-2]');await evaluate(`memory.delete('rules');fire('data')`);await settle();
  assert.equal(await evaluate(`document.querySelector('.placement').textContent`),'手动固定');
  await click('[data-testid=quadrant-auto]');assert.match(await evaluate(`document.querySelector('.placement').textContent`),/待分配/);

  // The embedded Inbox picker also follows title, pin and rule changes while
  // it is open, without requiring the user to close and reopen it.
  await load('inbox','.tray .row','?refresh-inbox');await click('[data-id=t13] .move');
  assert.equal(await evaluate(`document.querySelector('#assign-task').textContent`),'给阳台的绿植换盆');
  await evaluate(`fixture.tasks[13].title='更新后的标题';memory.set('rules',{days:1,undatedInbox:false});fire('data')`);await settle();
  assert.equal(await evaluate(`document.querySelector('#assign-task').textContent`),'更新后的标题');
  assert.equal(await evaluate(`document.querySelector('#assign [aria-current=true] small').textContent`),'暂时搁置');
  await evaluate(`memory.set('q:t13',4);fire('data')`);await settle();
  assert.equal(await evaluate(`document.querySelector('#assign [aria-current=true]').dataset.q`),'4');
  await evaluate(`memory.delete('q:t13');fire('data')`);await settle();
  await click('#assign button[data-q="1"]');assert.equal(await evaluate(`memory.get('q:t13')`),1);
  await evaluate(`memory.set('q:t14',4);fire('data')`);await settle();await click('[data-id=t14] .move');
  await evaluate(`fixture.tasks.pop();fire('data')`);await settle();
  assert.ok(await evaluate(`document.querySelector('#assign').hidden && !document.querySelector('#app').hidden && !window.back`));
  console.log('PASS: local filters across pages, settings conflicts, live add preview and Inbox assignment');
}
async function keyboard(selector,key) {
  await evaluate(`(() => {
    const el=(window.pickerDoc??document).querySelector(${JSON.stringify(selector)});el.focus();
    el.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}));
  })()`);await settle();
}
async function screenshot(name){
  const {data}=await call('Page.captureScreenshot',{format:'png'});
  writeFileSync(path.join(tmp,name+'.png'),Buffer.from(data,'base64'));
}
async function checkHostTheme(selector,light,dark) {
  for (const mode of [false,true,false]) {
    await evaluate(`nt.context.theme.dark=${mode};fire('context')`);await settle();
    const state=await evaluate(`(() => {
      const bg=el=>getComputedStyle(el.matches('nt-button') ? el.shadowRoot.querySelector('button') : el).backgroundColor;
      return {canvas:bg(document.documentElement),body:bg(document.body),root:bg(document.querySelector('main')),
        target:bg(document.querySelector(${JSON.stringify(selector)})),color:getComputedStyle(document.querySelector('main')).color,
        oldThemeAccess:[...log.reads,...log.writes].includes('pulse:appearance')};
    })()`);
    assert.deepEqual(state,{canvas:mode?'rgb(23, 26, 30)':'rgb(245, 246, 248)',
      body:'rgba(0, 0, 0, 0)',root:'rgba(0, 0, 0, 0)',target:mode?dark:light,
      color:mode?'rgb(245, 246, 247)':'rgb(32, 38, 48)',oldThemeAccess:false});
  }
}
async function checkToolbar(){
  const row=await evaluate(`(() => {
    const groups=document.querySelector('.ranges'), range=groups.getBoundingClientRect();
    const narrow=document.querySelector('#app').classList.contains('narrow');
    const folder=document.querySelector('[data-act=folder]').getBoundingClientRect();
    const sort=document.querySelector('[data-act=sort]').getBoundingClientRect();
    const icons=['folder','sort'].map(act=>document.querySelector('[data-act='+act+'] .io').getBoundingClientRect());
    const ref=narrow?document.querySelector('.tray-btn').getBoundingClientRect():range;
    const segments=[...groups.shadowRoot.querySelectorAll('button')];
    return {
      aligned:[folder,sort].every(b=>Math.abs(ref.y+ref.height/2-b.y-b.height/2)<1),
      fits:range.left>=0 && ref.right<=folder.left+1 && folder.right<=sort.left+1 && sort.right<=innerWidth && (!narrow||range.top>=sort.bottom),
      target:[folder,sort].every(b=>b.width>=44&&b.height>=44),
      iconSize:!narrow || icons.every(b=>b.width===20&&b.height===20),
      nativeHeight:segments.every(b=>b.offsetHeight===parseFloat(getComputedStyle(b).minHeight)),
      readable:segments.length===4 && segments.every(b=>b.scrollWidth<=b.clientWidth+1)
    };
  })()`);
  assert.deepEqual(row,{aligned:true,fits:true,target:true,iconSize:true,nativeHeight:true,readable:true});
}
async function checkLayout(width){
  await checkToolbar();
  const metrics=await evaluate(`(() => {
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const native=[...document.querySelector('.ranges').shadowRoot.querySelectorAll('button')];
    const clipped=[...native,...document.querySelectorAll('.tile,.ranges,.controls button,.controls,.toolbar,.top,.copy,.title,.hint,.panel header')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.textContent.trim());
    const visibleGlyphs=[...document.querySelectorAll('.glyph use')].filter(el=>el.getBoundingClientRect().width>0).length;
    return {width:document.documentElement.scrollWidth,clipped,visibleGlyphs,
      controls:Math.round(rect('.controls').height),firstRow:Math.round(rect('.panel .row').top),
      overlaps:[...document.querySelectorAll('.controls button')].some((b,i,buttons)=>buttons.slice(i+1).some(other=>{
        const a=b.getBoundingClientRect(),c=other.getBoundingClientRect();
        return Math.min(a.right,c.right)-Math.max(a.left,c.left)>1 && Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top)>1;
      }))};
  })()`);
  console.log(width,metrics);
  assert(metrics.width<=width+1);assert.deepEqual(metrics.clipped,[]);assert.equal(metrics.overlaps,false);
  assert.equal(metrics.visibleGlyphs,4);
}
const destination = q => `#assign button[data-q="${q}"]`;
async function checkAssignment(){
  await size(390,714,2);await load('index','.panel');
  await evaluate(`window.dialogResult={action:'add'}`);await click('.tray-btn');
  assert.equal(await evaluate('log.dialogs.at(-1)[1].args.q'),4);
  await click('.panel .inline-add');assert.equal(await evaluate('log.dialogs.at(-1)[1].args.q'),0);
  const first='.panel [data-id=t0] .move', id='t0';
  await click(first);
  assert.deepEqual(await evaluate('log.dialogs.at(-1)'),['assign',{title:'调整象限',args:{id}}]);
  assert.ok(await evaluate(`!document.querySelector('dialog,#assign') && !pickerDoc.querySelector('dialog,header,.close') && !window.back`));
  assert.equal(await evaluate(`pickerDoc.querySelector('#assign-task').textContent===fixture.tasks.find(t=>t.id==='${id}').title`),true);
  assert.equal(await evaluate(`pickerDoc.querySelector('#assign [aria-current=true] small').textContent`),'立即处理');
  assert.deepEqual(await evaluate(`Array.from(pickerDoc.querySelectorAll('#assign .quadrant-card'),b=>b.dataset.q)`),['0','1','2','3','-1','4']);
  assert.deepEqual(await evaluate(`Array.from(pickerDoc.querySelectorAll('#assign .quadrant-card'),b=>b.querySelector('.glyph use').getAttribute('href'))`),['#bolt','#plan','#chat','#pause','#auto','#inbox']);
  assert.deepEqual(await evaluate(`Array.from(pickerDoc.querySelectorAll('#assign .quadrant-card'),b=>b.querySelector('strong').textContent).slice(0,4)`),['立即处理','计划安排','尽快协调','暂时搁置']);
  assert.equal(await evaluate(`new Set([...pickerDoc.querySelectorAll('#assign .quadrant-card')].slice(0,4).map(b=>getComputedStyle(b).backgroundColor)).size`),4);
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.tile')).every((tile,i)=>getComputedStyle(tile).getPropertyValue('--tone')===getComputedStyle(pickerDoc.querySelectorAll('#assign .quadrant-card')[i]).getPropertyValue('--tone'))`),true);
  for(const width of [320,390]) {
    await size(width,714,2);
    assert.ok(await evaluate(`Array.from(pickerDoc.querySelectorAll('#assign button')).every(b=>{
      const r=b.getBoundingClientRect();return r.width>=44 && r.height>=44 && b.contains(pickerDoc.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })`));
    assert.ok(await evaluate(`[...pickerDoc.querySelectorAll('#assign .quadrant-copy > *')].every(el=>el.clientHeight<1.1*parseFloat(getComputedStyle(el).lineHeight))`));
  }
  await screenshot('assign');
  await keyboard(destination(0),'ArrowDown');
  assert.equal(await evaluate('pickerDoc.activeElement.dataset.q'),'2');
  await keyboard(destination(2),'Escape');
  assert.ok(await evaluate(`!window.pickerDoc && document.activeElement.matches('.panel .move') && !window.back`));
  await click(first);await evaluate('dismissPicker()');await settle();
  assert.ok(await evaluate(`!window.pickerDoc`));
  await click(first);await click('#host-assignment button');await click(first);await click('#host-assignment');
  await click(first);await evaluate('window.closeFailures=1');await click(destination(0));
  assert.ok(await evaluate(`!!pickerDoc && log.toast.at(-1).includes('操作太频繁') && !log.writes.length`));
  await click(destination(-1));
  await click(first);await click(destination(-1));
  assert.equal(await evaluate('log.writes.length+log.ops.length'),0);
  await evaluate('window.noSpace=true');await click(first);await click(destination(0));
  assert.ok(await evaluate(`log.toast.at(-1).includes('操作太频繁') && !log.writes.length && document.querySelectorAll('.panel .move').length===3`));
  await evaluate('window.noSpace=false');
  await click(first);await click(destination(1));
  assert.ok(await evaluate(`document.querySelector('#feedback').textContent.includes('计划安排')`));
  assert.equal(await evaluate(`memory.get('q:${id}')`),1);
  assert.equal(await evaluate(`document.querySelector('.panel .targeted').dataset.id`),id);
  await click('#feedback button');
  assert.equal(await evaluate(`document.querySelector('.panel[data-q="0"] .targeted').dataset.id`),id);
  await click(first);await click(destination(3));
  assert.ok(await evaluate(`!document.querySelector('.tray') && document.querySelector('.panel').dataset.q==='3' && !!document.querySelector('.panel .targeted')`));
  await click('.panel .targeted .move');
  assert.equal(await evaluate('log.dialogs.at(-1)[1].title'),'调整象限');
  assert.equal(await evaluate(`pickerDoc.querySelector('#assign [aria-current=true] small').textContent`),'已固定');
  assert.equal(await evaluate(`pickerDoc.querySelector('#assign [aria-current=true]').dataset.q`),'3');
  await click('#assign button[data-q="-1"] small');
  assert.ok(await evaluate(`!memory.has('q:t0') && !!document.querySelector('[data-q="0"] [data-id=t0]')`));
  assert.equal(await evaluate('log.ops.length'),0);
  await click(first);await click(destination(0));
  assert.ok(await evaluate(`!!document.querySelector('[data-id=t0] .pinned')`));
  await evaluate(`nt.context.language='en';nt.context.theme.dark=true;fire('context')`);await settle();
  await click(first);
  assert.equal(await evaluate(`log.dialogs.at(-1)[1].title`),'Change quadrant');
  assert.equal(await evaluate(`pickerDoc.querySelector('[aria-current=true] small').textContent`),'Pinned');
  await screenshot('assign-dark');
  await evaluate(`pickerDoc.body.style.fontSize='20px';fixture.tasks[0].title='<b>long</b>'.repeat(30);fire('data')`);await settle();
  assert.equal(await evaluate(`pickerDoc.querySelector('#assign-task').textContent`),'<b>long</b>'.repeat(30));
  assert.equal(await evaluate(`pickerDoc.querySelectorAll('#assign-task b').length`),0);
  for(const [w,h] of [[320,550],[600,290],[950,700]]){
    await size(w,h);
    assert.ok(await evaluate(`(() => { const d=pickerDoc.querySelector('#assign'),f=document.querySelector('#host-assignment iframe');
      return d.scrollWidth<=d.clientWidth && f.clientHeight>=d.offsetHeight && document.querySelector('#host-assignment section').getBoundingClientRect().bottom<=innerHeight+1 && [...d.querySelectorAll('button')].every(b=>b.clientHeight>=44 && b.scrollWidth<=b.clientWidth+1) })()`));
  }
  const n=await evaluate('log.writes.length');
  await evaluate(`fixture.tasks[0].status='done';fire('data')`);await settle();
  assert.ok(await evaluate(`!window.pickerDoc && !window.back`));
  assert.equal(await evaluate('log.writes.length'),n);
}
async function checkDailyList() {
  await size(390,680);await load('index','.panel');
  await click('.progress');
  assert.deepEqual(await evaluate(`log.dialogs.at(-1)`),['finished',{title:'今日完成',args:{filter:{range:'all',folder:'',sort:'due',starOnly:false,done:false}}}]);
  assert.ok(await evaluate(`!document.querySelector('#finished') && !window.back && !log.open.length && document.querySelector('.tile[aria-pressed=true]').dataset.q==='0'`));
  await evaluate(`window.dialogResult={id:'t11'}`);await click('.progress');
  assert.deepEqual(await evaluate('log.open'),['t11']);
  await size(1150,680);await click('.tray-btn');await click('.tray .complete');
  assert.equal(await evaluate(`document.querySelector('.progress strong').textContent`),'4');
  await toggleOption('done');
  assert.match(await evaluate(`document.querySelector('.tray .done-heading').textContent`),/今日完成 · 1/);
  await selectRange('today');
  assert.ok(await evaluate(`document.querySelector('.controls').nextElementSibling.matches('.tray') && !document.querySelector('.chips,.scope,.filtered')`));
  await click('.progress');
  assert.equal(await evaluate('log.dialogs.at(-1)[1].args.filter.range'),'today');
  await evaluate(`fixture.tasks=fixture.tasks.filter(t=>t.id==='t13');fire('data')`);await settle();
  for (const [width,language,dark] of [[320,'en',true],[1150,'zh',false]]) {
    await size(width,680);
    await evaluate(`nt.context.language=${JSON.stringify(language)};nt.context.theme.dark=${dark};fire('context')`);
    await settle();
    if (width>760) await click('.tray-btn');
    await checkToolbar();
    assert.ok(await evaluate(`(() => {
      const root=document.querySelector('#app'),empty=root.querySelector('.panel .empty');
      return root.querySelector('.controls').nextElementSibling.matches(innerWidth>760?'.tray':'.tiles') && !root.querySelector('.chips,.scope,.filtered,[data-act=reset],.row')
        && root.querySelector('.ranges').getAttribute('value')==='today'
        && [...root.querySelectorAll('.panel,.tray')].every(panel=>panel.querySelectorAll('[data-act=add]').length===1)
        && empty.textContent.includes(${JSON.stringify(language==='en'?'Add task':'添加事项')})
        && empty.clientHeight<=62 && root.scrollWidth<=root.clientWidth;
    })()`));
  }
  await screenshot('empty-filter');
  await selectRange('all');
  assert.ok(await evaluate(`document.querySelector('.ranges').getAttribute('value')==='all'`));
  assert.equal(await evaluate(`document.querySelector('.progress strong').textContent`),'1');
  assert.ok(await evaluate(`document.querySelector('.tray .done') && !document.querySelector('.filtered')`));
  await toggleOption('done');await selectRange('none');
  assert.ok(await evaluate(`!document.querySelector('.chips,.scope,.filtered') && document.querySelector('.ranges').getAttribute('value')==='none'`));
  await evaluate(`fixture.tasks=[];fire('data')`);await click('.progress');
  assert.equal(await evaluate(`log.dialogs.at(-1)[0]`),'finished');
}
async function checkFinishedDialog() {
  await size(390,680);await load('finished','.finished-summary');
  assert.match(await evaluate('document.querySelector(".finished-summary").textContent'),/全部进度 3\/15/);
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('nt-card.finished-section'),card=>[
    card.dataset.q, card.querySelector('h2 .badge').textContent, card.querySelectorAll('.finished-task').length])`),[['1','1',1],['2','2',2]]);
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".finished-task")].map(e=>e.dataset.id).sort()'),['t10','t11','t12']);
  await evaluate(`nt.context.args={filter:{range:'today'}};fixture.tasks.find(t=>t.id==='t13').done_at=Date.now();fire('context')`);await settle();
  assert.match(await evaluate('document.querySelector(".finished-summary").textContent'),/全部进度 4\/15.*当前筛选 2\/7/);
  assert.ok(await evaluate(`!!document.querySelector('[data-q="4"] [data-id=t13]') && !!document.getElementById('check')`));
  await evaluate(`document.querySelector('[data-id=t11]').focus();
    const getData=nt.data;let release;
    nt.data=async()=>{const data=await getData();await new Promise(r=>release=r);return data};
    fire('data');window.updateFinished=()=>{nt.data=getData;fixture.tasks[11].title='<long>'.repeat(55);fire('data');release()}`);
  await settle();await evaluate('updateFinished()');await settle();
  assert.equal(await evaluate(`document.activeElement.dataset.id`),'t11');
  assert.equal(await evaluate(`document.querySelector('[data-id=t11] bdi').textContent`),'<long>'.repeat(55));
  assert.equal(await evaluate(`document.querySelectorAll('[data-id=t11] bdi > *').length`),0);
  for (const [w,h,lang,dark,glass] of [[320,290,'en',true,true],[960,680,'zh',false,false]]) {
    await size(w,h);await evaluate(`nt.context.language='${lang}';nt.context.theme.dark=${dark};nt.context.theme.base=${glass ? "'glass'" : "''"};fire('context')`);await settle();
    const metrics=await evaluate(`(() => {
      const row=document.querySelector('[data-id=t11]');row.scrollIntoView({block:'center'});
      const r=row.getBoundingClientRect(), hit=document.elementFromPoint(r.left+20,Math.min(r.bottom-1,innerHeight-1));
      return {lang:document.documentElement.lang,glass:document.documentElement.hasAttribute('data-glass'),
        fits:document.documentElement.scrollWidth<=innerWidth && row.scrollWidth<=row.clientWidth+1 && row.clientHeight>=44,
        reachable:row.contains(hit),text:getComputedStyle(row).color};
    })()`);
    assert.deepEqual(metrics,{lang:lang==='en'?'en':'zh-CN',glass,fits:true,reachable:true,text:dark?'rgb(245, 246, 247)':'rgb(32, 38, 48)'});
    assert.equal(await evaluate('document.querySelector(".finished-summary").textContent'),lang==='en'?'Overall 4/15 Filtered 2/7':'全部进度 4/15 当前筛选 2/7');
    await screenshot(dark?'finished-narrow-glass':'finished-wide');
  }
  await evaluate(`window.closeFailures=1`);await click('[data-id=t11]');
  assert.match(await evaluate('log.toast.at(-1)'),/无法打开事项/);
  await click('[data-id=t11]');assert.deepEqual(await evaluate('log.close'),[{id:'t11'}]);
  await evaluate(`fixture.tasks=[];fire('data')`);await settle();
  assert.match(await evaluate(`document.querySelector('.finished-empty').textContent`),/没有已完成/);
  assert.ok(await evaluate(`!document.body.innerText.includes('0/0') && !document.querySelector('.finished-section')`));
}
async function checkRepeatCompletionDay() {
  const cases = [
    {status:'waiting', last:'2026-12-25', advance:true, prompt:/等待中/, day:'2026-12-27'},
    {status:'ready', last:'2026-12-26', advance:true, prompt:/今天已完成过/, day:'2026-12-27'},
    {status:'ready', last:'2026-12-26', prompt:/今天已完成过/, day:'2026-12-26'},
    {status:'ready', last:'2026-12-26', prompt:/今天已完成过/, change:true},
  ];
  await size(1150,760);
  for (const {status,last,advance=false,prompt,day,change=false} of cases) {
    await load('index','.panel');
    await evaluate(`(() => {
      const RealDate=Date;
      let now=new RealDate(2026,11,26,23,59,57).getTime();
      window.Date=class extends RealDate {
        constructor(...args){super(...(args.length ? args : [now]));}
        static now(){return now;}
      };
      fixture.tasks=[{...fixture.tasks[0],id:'repeat-test',status:${JSON.stringify(status)},done_at:null,
        due:{date:'2026-12-26',repeat:{}},completions:{count:2,last:${JSON.stringify(last)}}}];
      log.confirm=[];
      nt.ui.confirm=text=>new Promise(resolve=>{
        log.confirm.push(text);window.allowRepeat=()=>{
          if (${advance}) now=new RealDate(2026,11,27,0,0,2).getTime();
          if (${change}) fixture.tasks[0].due.date='2026-12-29';
          resolve(true);
        };
      });
      nt.apply=async ops=>{
        log.ops.push(ops);
        const task=fixture.tasks[0];
        task.completions={count:task.completions.count+1,last:ops[0].today};
        task.due.date='2026-12-28';
      };
      return fire('data');
    })()`);
    await click('[data-id=repeat-test] .complete');
    assert.match(await evaluate('log.confirm[0]'),prompt);
    assert.equal(await evaluate('log.ops.length'),0);
    await evaluate('allowRepeat()');await settle();
    assert.equal(await evaluate('log.confirm.length'),1);
    if (change) {
      assert.equal(await evaluate('log.ops.length'),0);
      assert.match(await evaluate('log.toast.at(-1)'),/重复事项已发生变化/);
    } else {
      assert.deepEqual(await evaluate('log.ops'),[[{op:'task.update',id:'repeat-test',done:true,today:day,
        occurrence:{due:'2026-12-26',completions:2}}]]);
      assert.match(await evaluate('log.toast.at(-1)'),/已完成本次/);
    }
  }
}
async function checkCompact() {
  await size(320,640);await load('index','.panel');
  await evaluate(`Object.assign(fixture.tasks[1],{title:'确认测试版的发布流程和时间安排',status:'waiting'});
    memory.set('q:t1',0);fire('data')`);
  await toggleOption('compact');
  for (const px of [16,20]) {
    await evaluate(`document.body.style.fontSize='${px}px'`);await settle();
    const widths=await evaluate(`(() => {const row=document.querySelector('[data-id=t1]');
      const text=row.querySelector('.text').getBoundingClientRect(), date=row.querySelector('.date');
      return {title:text.width,below:date.getBoundingClientRect().top>=text.bottom,
        fits:date.scrollWidth<=date.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth,
        flags:!!row.querySelector('.pinned') && !!row.querySelector('.star') && row.innerText.includes('等待中') && date.innerText.includes('10:30')};})()`);
    console.log('compact',px,widths);
    assert.ok(widths.title>145 && widths.below && widths.fits && widths.flags);
    await screenshot('compact-'+px);
  }
}
async function checkPinCache() {
  await size(1150,760);await load('index','.panel');
  await click('[data-id=t3] .move');
  assert.equal(await evaluate(`pickerDoc.querySelector('[aria-current=true] small').textContent`),'计划安排');
  assert.match(await evaluate(`pickerDoc.querySelector('#assign [data-q="1"].quadrant-card small').textContent`),/固定/);
  await click(destination(1));assert.match(await evaluate(`document.querySelector('#feedback').textContent`),/已固定在「计划安排」/);
  await click('[data-id=t3] .move');await click(destination(-1));
  assert.equal(await evaluate(`memory.has('q:t3')`),false);
  await evaluate(`fixture.tasks=Array.from({length:150},(_,i)=>({...fixture.tasks[0],id:'p'+i,title:'p'+i}));
    memory.clear();fixture.tasks.forEach(t=>memory.set('q:'+t.id,0));fire('data')`);
  await evaluate(`log.reads=[]`);await click('[data-id=p0] .move');await click(destination(1));
  const reads=await evaluate(`log.reads.filter(k=>k.startsWith('q:'))`);
  console.log('150 pins: preview + verify only the chosen pin',reads.length);assert.deepEqual(reads,['q:p0','q:p0']);
  await evaluate(`memory.set('q:p1',2);fire('data')`);
  assert.ok(await evaluate(`!!document.querySelector('.panel[data-q="2"] [data-id=p1]')`));
  await evaluate(`memory.delete('q:p1');fire('data')`);
  assert.ok(await evaluate(`document.querySelector('.panel[data-q="0"] [data-id=p1] .move:not(.pinned)')!==null`));
}
async function checkDeferredSettings() {
  await load('settings','#urgent-days');
  const up=native('#urgent-days','[data-step="1"]'), finish=native('#finish','button');
  const later=native('#undated-placement','[data-value="later"]');
  await evaluate(`window.queue=[];window.releaseWrite=null;nt.storage.set=(k,v)=>new Promise(resolve=>{
    queue.push(v);window.releaseWrite=()=>{memory.set(k,v);resolve()};});
    ${up}.click()`);
  await evaluate(`new Promise(resolve=>{const check=()=>window.releaseWrite?resolve(true):requestAnimationFrame(check);check()})`);
  await evaluate(`${up}.click();${up}.click();${later}.click();${finish}.click()`);
  assert.deepEqual(await evaluate(`[document.querySelector('#urgent-days').getAttribute('value'),queue.length,log.close.length,document.querySelector('#urgent-days').inert,document.querySelector('#undated-placement').inert]`),['4',1,0,true,true]);
  await evaluate('releaseWrite()');await settle();
  assert.deepEqual(await evaluate('[queue.at(-1),queue.length,log.close.length]'),[{days:4,undatedInbox:false},2,0]);
  await evaluate('releaseWrite()');await settle();
  assert.deepEqual(await evaluate(`[memory.get('rules'),log.close.length]`),[{days:4,undatedInbox:false},1]);
  await load('settings','#urgent-days');await evaluate(`window.noSpace=true;${up}.click();${finish}.click()`);await settle();
  assert.ok(await evaluate(`document.querySelector('nt-button#retry-save')!==null && !log.close.length && document.querySelector('#urgent-days').getAttribute('value')==='2'`));
  await evaluate('window.noSpace=false');await click('#retry-save');
  assert.deepEqual(await evaluate('[log.writes.length,log.close.length]'),[1,0]);
  await evaluate('window.closeFailures=1');await click('#finish');
  assert.match(await evaluate(`document.querySelector('#notice').textContent`),/已保存/);
  await click('#finish');assert.deepEqual(await evaluate('[log.writes.length,log.close.length]'),[1,1]);
}
async function checkNativeSettings() {
  await size(320,400);await load('settings','#urgent-days');
  for (const [w,h,lang,dark,glass] of [[320,400,'zh',true,true],[375,520,'en',false,true],[940,720,'en',false,false]]) {
    await size(w,h);await evaluate(`nt.context.language='${lang}';nt.context.theme.dark=${dark};nt.context.theme.base='${glass?'glass':'default'}';fire('context')`);await settle();
    const state=await evaluate(`(() => {const days=document.querySelector('#urgent-days'),target=document.querySelector('#undated-placement'),
      selected=target.shadowRoot.querySelector('[aria-pressed=true]');return {tags:[days.tagName,target.tagName,document.querySelector('#finish').tagName],
        fits:document.documentElement.scrollWidth<=innerWidth && [...target.shadowRoot.querySelectorAll('button')].every(b=>b.scrollWidth<=b.clientWidth+1)
          && (innerWidth>420 || target.getBoundingClientRect().top>=target.previousElementSibling.getBoundingClientRect().bottom)
          && Math.abs(document.querySelector('#finish').getBoundingClientRect().right-document.querySelector('nt-card').getBoundingClientRect().right)<1,
        options:[...target.querySelectorAll('option')].map(o=>o.textContent),color:getComputedStyle(selected).backgroundColor,glass:document.documentElement.hasAttribute('data-glass')};})()`);
    assert.deepEqual(state,{tags:['NT-STEPPER','NT-SEGMENTED','NT-BUTTON'],fits:true,options:lang==='zh'?['待分配','暂时搁置']:['Inbox','Later'],color:dark?'rgb(40, 61, 98)':'rgb(217, 242, 233)',glass});
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('#rules nt-card')].map(el=>el.getAttribute('label'))`),lang==='zh'?['看板显示','分类规则']:['Board display','Classification rules']);
    assert.equal(await evaluate(`document.querySelector('#rules nt-card').getBoundingClientRect().top`),0);
    assert.ok(await evaluate(`document.querySelector('#option-grid').getBoundingClientRect().top<document.querySelector('#urgent-days').getBoundingClientRect().top`));
    await screenshot(dark?'rules-narrow-dark':'rules-wide');
  }
  const up=native('#urgent-days','[data-step="1"]'), down=native('#urgent-days','[data-step="-1"]'), input=native('#urgent-days','input');
  assert.equal(await evaluate(`${down}.disabled`),true);
  await evaluate(`{const el=${input};el.focus();el.value='35';el.dispatchEvent(new Event('input'));}`);await settle();
  assert.equal(await evaluate(`${up}.disabled`),true);
  assert.match(await evaluate('document.querySelector("#window-text").textContent'),/next 29 days/);
  await clickNative('#undated-placement','[data-value="later"]');await click('#finish');
  assert.deepEqual(await evaluate('memory.get("rules")'),{days:30,undatedInbox:false});
  await load('settings','#urgent-days');await evaluate(`nt.context.place='settings';fire('context')`);
  assert.equal(await evaluate(`document.querySelector('#rules nt-card').getBoundingClientRect().top`),0);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('#rules nt-card')].map(el=>el.getAttribute('label'))`),['看板显示','分类规则']);
  await clickNative('#urgent-days','[data-step="1"]');
  assert.ok(await evaluate(`!document.querySelector('#finish') && memory.get('rules')?.days===2 && !log.close.length`));
}
async function verify(){
  const plugin=JSON.parse(readFileSync(path.join(root,'dist/plugin/plugin.json'),'utf8'));
  const page=plugin.pages.find(p=>p.id==='matrix');
  assert.deepEqual(page.title,{zh:'事序',en:'Task Order'});
  assert.deepEqual(plugin.name,{zh:'事序（四象限）',en:'Task Order (Quadrants)'});
  assert.equal(page.icon,plugin.icon);
  assert.deepEqual(plugin.dialogs.find(d=>d.id==='finished'),{id:'finished',file:'finished.html'});
  assert.deepEqual(plugin.dialogs.find(d=>d.id==='inbox'),{id:'inbox',file:'inbox.html'});
  assert.ok(!plugin.dialogs.some(d=>d.id==='filters') && !plugin.permissions.includes('undo'));
  assert.deepEqual(plugin.dialogs.find(d=>d.id==='assign'),{id:'assign',file:'assign.html'});
  assert.equal(plugin.settings,'settings.html');
  assert.ok(!plugin.dialogs.some(d=>d.id==='rules'||d.file===plugin.settings));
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
  const assignHtml=readFileSync(path.join(root,'dist/plugin/assign.html'),'utf8');
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`(${mock.toString()})();(${mockHostControls.toString()})();(${mockAssignment.toString()})(${JSON.stringify(assignHtml)});`});
  let hosts=0;
  const loadHost=async html=>{
    const file=path.join(profile,`add-host-${++hosts}.html`);writeFileSync(file,html);
    await call('Page.navigate',{url:pathToFileURL(file).href});
  };
  await checkCard({plugin,root,size,load,evaluate,click,settle,screenshot});
  if(process.env.NT_TEST_CARD_ONLY==='1') {assert.deepEqual(errors,[]);return;}
  await checkDisplayLatency();
  if(process.env.NT_TEST_DISPLAY_ONLY==='1') {assert.deepEqual(errors,[]);return;}
  await checkPhoneGrid({size,load,click,evaluate,settle,screenshot,toggleOption,selectRange,call});
  if(process.env.NT_TEST_PHONE_GRID_ONLY==='1') { assert.deepEqual(errors,[]);return; }
  await checkDisplaySettings();
  await checkRefreshRegressions();
  // Exercise the original single-list layout and desktop transitions with the switch off.
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.pathname.endsWith('/index.html')) local.set('board-filters',{range:'all',folder:'',sort:'due',starOnly:false,done:false,compact:false,grid:false})`});
  await checkAddLayout({addHtml:readFileSync(process.env.NT_TEST_ADD_SOURCE??path.join(root,'dist/plugin/add.html'),'utf8'),size,loadHost,evaluate,settle});
  await checkAppearance({size,load,click,evaluate,settle,screenshot});
  await size(1150,760,2);await load('index','.panel');
  assert.equal(await evaluate('document.querySelector(".ranges").tagName'),'NT-SEGMENTED');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".ranges option")].map(o=>o.value)'),['all','today','week','none']);
  const installedRanges=native('.ranges','[data-value="today"]'), installedInbox=`document.querySelector('.tray-btn')`;
  await evaluate(`window.rangePart=${installedRanges};rangePart.focus();rangePart.click()`);await settle();
  await evaluate('fire("data")');await settle();
  assert.ok(await evaluate(`${installedRanges}===rangePart && document.activeElement.matches('.ranges') && rangePart.getAttribute('aria-pressed')==='true'`));
  await selectRange('all');
  await evaluate(`window.inboxPart=${installedInbox};inboxPart.focus();inboxPart.click()`);await settle();
  assert.ok(await evaluate(`${installedInbox}===inboxPart && document.activeElement.matches('button.tray-btn[aria-expanded=true]') && document.querySelector('.tray')`));
  await keyboard('.tray-btn','Escape');
  assert.equal(await evaluate(`document.querySelector('.tray-btn').getAttribute('aria-expanded')`),'false');
  await checkHostTheme('.panel','rgb(255, 255, 255)','rgb(38, 43, 51)');
  assert.equal(await evaluate('document.querySelectorAll("canvas,aside,#search-panel,[data-act=theme],[data-act=list]").length'),0);
  await evaluate(`document.documentElement.style.cssText='--nt-group:rgba(20,40,60,.6);--nt-radius:4px;--nt-card-backdrop:blur(6px);--nt-primary:#8053ca'`);
  assert.deepEqual(await evaluate(`(() => {const s=getComputedStyle(document.querySelector('.panel'));
    return [s.backgroundColor,s.borderRadius,s.backdropFilter,getComputedStyle(document.querySelector('.progress circle:last-child')).stroke]})()`),
    ['rgba(20, 40, 60, 0.6)','4px','blur(6px)','rgb(128, 83, 202)']);
  await evaluate(`document.documentElement.style.cssText=''`);
  assert.equal(await evaluate('document.querySelector(".progress strong").textContent'),'3');
  assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),10);
  assert.equal(await evaluate('log.writes.length+log.ops.length'),0);
  for(const [w,h,scale,shot] of [[1150,710,2,'desktop'],[950,740],[768,700],[430,820],[390,550,2,'mobile'],[375,700],[360,700],[336,650],[320,650]]){
    await size(w,h,scale);
    assert.equal(await evaluate('document.querySelectorAll(".panel").length'),w>760?4:1);
    assert.equal(await evaluate('document.querySelectorAll(".tile").length'),w>760?0:4);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.glyph > svg > use')].map(el=>el.getAttribute('href'))`),['#bolt','#plan','#chat','#pause']);
    assert.deepEqual(await evaluate('[...document.querySelector(".top").children].map(el=>el.dataset.act||el.className)'),w>760?['finished','inbox']:['finished','inbox','tools']);
    assert.ok(await evaluate(`!document.querySelector('.controls [data-act=add]') && [...document.querySelectorAll('.panel')].every(p=>p.querySelectorAll('[data-act=add]').length===1)`));
    assert.equal(await evaluate('document.querySelector(".top").textContent.includes("事序")'),false);
    assert.equal(await evaluate('document.querySelectorAll(".progress").length'),1);
    assert.equal(await evaluate('document.querySelector(".progress strong").textContent'),'3');
    assert.ok(await evaluate(`Array.from(document.querySelectorAll('.panel .move')).every(b=>
      b.closest('.row').draggable===${w>760} && (b.matches('.pinned') ? !!b.querySelector('use[href="#pin"]') : b.querySelectorAll('.matrix-icon i').length===4))`));
    assert.equal(await evaluate(`document.querySelector('[data-q="2"] .title').firstChild.textContent`),'尽快协调');
    await checkLayout(w);if(shot)await screenshot(shot);
  }
  await keyboard('.tile[aria-pressed=true]','ArrowDown');
  assert.equal(await evaluate('document.activeElement.dataset.q'),'2');
  await keyboard('.tile[aria-pressed=true]','Home');
  await evaluate(`log.choose.push('f1')`);await click('[data-act=folder]');await toggleOption('starOnly');
  assert.equal(await evaluate('document.querySelectorAll(".chip").length'),2);
  await click('.clear-star');
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.row')].map(el=>el.dataset.id)`),['t0']);
  assert.equal(await evaluate('document.querySelector(".clear-folder span").textContent'),'设计项目');
  await click('.clear-folder');
  assert.equal(await evaluate('document.querySelectorAll(".row").length'),3);
  await evaluate(`nt.context.language='en';fire('context')`);await settle();
  assert.equal(await evaluate('document.querySelector(".top").textContent.includes("Task Order")'),false);
  assert.equal(await evaluate(`document.querySelector('.tile[data-q="2"] .title').firstChild.textContent`),'Coordinate');
  await checkLayout(320);
  await evaluate(`nt.context.language='zh';fire('context')`);await settle();
  await click('.tile[data-q="2"]');assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),2);
  assert.equal(await evaluate(`document.querySelector('.tile[aria-pressed="true"] .title').textContent`),'尽快协调');
  assert.equal(await evaluate('document.querySelector(".panel").getAttribute("aria-label")'),'尽快协调');
  await evaluate(`fixture.prefs.root_name='我的 <收件箱>';fire('data')`);await settle();
  await click('.panel .inline-add');
  const [dialog,options]=await evaluate('log.dialogs.at(-1)');
  assert.equal(dialog,'add');assert.equal(options.args.q,2);
  assert.equal(options.args.rootName,'我的 <收件箱>');
  assert.deepEqual(options.args.rules,{days:1,undatedInbox:true});
  await click('.move');await click(destination(0));assert.equal(await evaluate('memory.get("q:t6")'),0);
  await click('#feedback button');assert.equal(await evaluate('memory.has("q:t6")'),false);
  await size(1140,780);
  await evaluate(`log.choose.push('f1');fixture.folders[1].name='设计项目'.repeat(30);fire('data')`);await settle();
  await click('[data-act=folder]');await toggleOption('starOnly');
  for(const w of [1140,950,761]) {
    await size(w,780);await checkToolbar();
    assert.ok(await evaluate(`(() => {
      const folder=document.querySelector('.folder-filter [data-act=folder]'),clear=document.querySelector('.folder-filter [data-act=clear-folder]');
      return !document.querySelector('.chip.clear-folder') && folder.title==='设计项目'.repeat(30) && folder.querySelector('span').clientWidth>0
        && clear.clientWidth>=44 && clear.clientHeight>=44 && folder.getBoundingClientRect().right<=clear.getBoundingClientRect().left+1
        && document.documentElement.scrollWidth<=innerWidth;
    })()`));
  }
  await click('.panel [data-act=add]');assert.equal(await evaluate('log.dialogs.at(-1)[1].args.folder'),'f1');
  await evaluate(`document.querySelector('[data-act=clear-folder]').focus()`);await click('[data-act=clear-folder]');
  assert.ok(await evaluate(`document.activeElement.matches('[data-act=folder]') && !!document.querySelector('.clear-star') && !document.querySelector('[data-act=clear-folder]')`));
  await click('.clear-star');await evaluate(`fixture.folders[1].name='设计项目';fire('data')`);await size(1140,780);
  await evaluate(`{const row=document.querySelector('.row'),target=row.closest('.panel'),dt=new DataTransfer();
    for(const [el,type] of [[row,'dragstart'],[target,'drop']])el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt}));}`);await settle();
  assert.equal(await evaluate('memory.has("q:t0")'),false);
  await evaluate(`{const src=document.querySelector('.row'),target=document.querySelectorAll('.panel')[2],dataTransfer=new DataTransfer();for(const [el,event] of [[src,'dragstart'],[target,'dragover'],[target,'drop']])el.dispatchEvent(new DragEvent(event,{bubbles:true,cancelable:true,dataTransfer}));}`);await settle();
  assert.equal(await evaluate('memory.get("q:t0")'),2);assert.equal(await evaluate('log.ops.length'),0);
  assert.match(await evaluate('document.querySelector("#feedback").textContent'),/尽快协调/);
  await click('[data-id="t0"] .move');await click(destination(-1));assert.equal(await evaluate('memory.has("q:t0")'),false);
  await click('.complete');assert.equal(await evaluate('document.querySelector(".progress strong").textContent'),'4');
  assert.match(await evaluate('document.querySelector("#feedback").textContent'),/提交首页改版设计稿/);
  await click('#feedback button');assert.equal(await evaluate('document.querySelector(".progress strong").textContent'),'3');
  await click('.row-main');assert.equal(await evaluate('log.open[0]'),'t0');
  await click('.panel [data-act="add"]');assert.equal(await evaluate('log.dialogs.at(-1)[1].args.q'),0);
  await click('.panel[data-q="2"] [data-act="zoom"]');
  assert.equal(await evaluate('document.querySelectorAll(".panel").length'),1);
  await keyboard('[data-act="zoom"]','Escape');
  assert.equal(await evaluate('document.querySelectorAll(".panel").length'),4);
  await evaluate('log.choose.push("new","due")');
  await click('[data-act="sort"]');assert.match(await evaluate(`document.querySelector('[data-act="sort"]').title`),/添加时间/);
  await toggleOption('compact');assert.equal(await evaluate('document.querySelectorAll(".meta").length'),0);
  assert.match(await evaluate('document.querySelector(".compact .late").textContent'),/逾期/);
  assert.match(await evaluate('document.querySelector(".compact [data-id=t1] .today").textContent'),/10:30/);
  await toggleOption('compact');await click('[data-act="sort"]');
  assert.equal(await evaluate('document.querySelectorAll(".panel .meta").length'),10);
  await selectRange('today');assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),5);
  await evaluate(`window.dialogResult={id:'t3'}`);await click('.panel[data-q="1"] [data-act=add]');
  assert.equal(await evaluate('document.querySelector(".ranges").getAttribute("value")'),'today');
  assert.equal(await evaluate('document.querySelector("#feedback button").textContent'),'清除筛选并查看');
  await click('#feedback button');
  assert.equal(await evaluate('document.querySelector(".targeted").dataset.id'),'t3');
  await selectRange('all');await click('.tray-btn');assert.equal(await evaluate('document.querySelectorAll(".tray .row").length'),2);
  await evaluate('window.denied=true');await click('.panel .complete');assert.match(await evaluate('log.toast.at(-1)'),/权限/);
  await evaluate(`nt.context.language='en';nt.context.theme.dark=true;fire('context')`);await settle();
  assert.match(await evaluate('document.querySelector(".title").innerText'),/Do now/);await screenshot('dark');
  await click('.tray-btn');
  for (const w of [1031,881,761,336,360,375,390]) {await size(w,740);await checkLayout(w)}
  await screenshot('dark-mobile');await size(1140,780);
  await evaluate(`fixture.tasks=Array.from({length:300},(_,i)=>({...fixture.tasks[0],id:'a'+i,title:'<b>Long</b> '.repeat(30)}));fire('data')`);
  const longLines=await evaluate(`(() => {const el=document.querySelector('.task-title .text');return el.clientHeight/parseFloat(getComputedStyle(el).lineHeight)})()`);
  assert.ok(Math.abs(longLines-2)<0.1);
  assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),3);
  assert.ok(await evaluate(`document.querySelector('.panel[data-q="2"]').getBoundingClientRect().top < 480`));
  await size(1140,1050);
  assert.ok(await evaluate(`document.querySelectorAll('.panel .row').length > 3`));
  await size(1140,760);await click('.more');
  assert.equal(await evaluate('document.querySelectorAll(".panel").length'),1);
  assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),300);
  assert.equal(await evaluate('document.querySelectorAll(".row b").length'),0);
  await click('[data-act=zoom]');assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),3);
  await size(390,740);await click('.tile[data-q="0"]');
  await evaluate(`fixture.tasks[299].starred=false;fixture.tasks[298].starred=false;fire('data')`);await settle();
  assert.equal(await evaluate('document.querySelectorAll(".panel .row").length'),298);
  assert.ok(await evaluate(`document.querySelector('.panel .inline-add').getBoundingClientRect().bottom<=document.querySelector('.panel .row').getBoundingClientRect().top`));
  await evaluate('window.scrollTo(0,1200)');await settle();
  assert.equal(await evaluate(`document.querySelector('.tiles').getBoundingClientRect().top`),0);
  assert.ok(await evaluate(`document.querySelector('.tiles.stuck').getBoundingClientRect().height < 70`));
  await click('.tile[data-q="2"]');
  assert.equal(await evaluate('document.querySelector(".row").dataset.id'),'a298');
  assert.ok(await evaluate(`document.querySelector('.row').getBoundingClientRect().top >= document.querySelector('.tiles').getBoundingClientRect().bottom`));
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
  await click('[data-id="source"] .move');await click(destination(1));
  const movedIds=await evaluate('[...document.querySelectorAll(`[data-q="1"] .row`)].map(row=>row.dataset.id)');
  assert.equal(movedIds.length,12,JSON.stringify(movedIds));
  assert.equal(await evaluate('document.querySelector(`[data-id="source"]`).classList.contains("targeted")'),true);
  await click('#feedback button');
  assert.equal(await evaluate('document.querySelectorAll(`[data-q="2"] .row`).length'),1);
  assert.equal(await evaluate('document.querySelector(`[data-id="source"]`).classList.contains("targeted")'),true);
  await click('[data-act=zoom]');
  await evaluate(`(() => {
    const addDays=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
    const sample=fixture.tasks[0];
    fixture.tasks=[
      ...Array.from({length:11},(_,i)=>({...sample,id:'add-target'+i,title:'add-target'+i,starred:true,due:{date:addDays(i+2)},status:'ready',done_at:null,created_at:i+1,updated_at:i+1})),
      {...sample,id:'added',title:'added',starred:true,due:{date:addDays(20)},status:'ready',done_at:null,created_at:20,updated_at:20},
    ];
    memory.clear();dialogResult={id:'added'};fire('data');
  })()`);await settle();await click('.panel[data-q="1"] [data-act=add]');
  assert.equal(await evaluate('document.querySelectorAll(`[data-q="1"] .row`).length'),12);
  assert.equal(await evaluate('document.querySelector(`[data-id="added"]`).classList.contains("targeted")'),true);
  await click('[data-act=zoom]');
  await evaluate(`(() => {
    const addDays=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
    const sample=fixture.tasks[0];
    fixture.tasks=[
      ...Array.from({length:50},(_,i)=>({...sample,id:'open'+i,title:'open'+i,starred:true,due:{date:addDays(i+2)},status:'ready',done_at:null,created_at:i+1,updated_at:i+1})),
      {...sample,id:'finished',title:'finished',starred:true,due:{date:addDays(20)},status:'done',done_at:Date.now(),created_at:20,updated_at:20},
    ];
    memory.clear();fire('data');
  })()`);await settle();await click('.progress');
  assert.equal(await evaluate(`document.querySelector('.progress strong').textContent`),'1');
  assert.equal(await evaluate(`log.dialogs.at(-1)[0]`),'finished');
  assert.equal(await evaluate('document.querySelectorAll(`.panel[data-q="1"] .row`).length'),3);
  await toggleOption('done');
  assert.equal(await evaluate(`document.querySelectorAll('.panel .row').length`),3);
  await click('.more');assert.match(await evaluate('document.querySelector(".done-heading").textContent'),/今日完成 · 1/);
  await click('[data-act=zoom]');
  await evaluate('fixture.tasks=[];fire("data")');assert.equal(await evaluate('document.querySelectorAll(".panel .empty").length'),4);
  await click('.panel[data-q="2"] .empty');assert.equal(await evaluate('log.dialogs.at(-1)[1].args.q'),2);
  await checkDailyList();
  await checkFinishedDialog();
  await checkRepeatCompletionDay();
  await checkCompact();
  await checkPinCache();
  await checkNativeSettings();
  await checkDeferredSettings();
  await load('add','#task-title');
  await evaluate(`const draft=document.querySelector('#task-title');draft.focus();draft.value='试用草稿';draft.dispatchEvent(new Event('input'));draft.setSelectionRange(1,2)`);
  await checkHostTheme('nt-button[data-testid=save]','rgb(7, 133, 104)','rgb(158, 191, 255)');
  assert.deepEqual(await evaluate('[document.activeElement===draft,draft.value,draft.selectionStart,draft.selectionEnd]'),[true,'试用草稿',1,2]);
  assert.equal(await evaluate(`document.querySelectorAll('.quadrant-card .glyph svg').length`),6);
  await evaluate(`draft.value='';draft.dispatchEvent(new Event('input'))`);await screenshot('add');
  await click('[data-testid="save"]');
  assert.equal(await evaluate(`document.activeElement.getAttribute('aria-invalid')`),'true');
  await evaluate(`{const input=document.querySelector('#task-title');input.value='测试输入';input.dispatchEvent(new Event('input'));window.savedDraft=input;}`);
  assert.equal(await evaluate(`document.querySelector('#add-error').hidden`),true);
  await keyboard('[data-testid="quadrant-1"]','ArrowDown');
  assert.equal(await evaluate('document.activeElement.dataset.q'),'3');
  await click('[data-testid="quadrant-auto"]');
  assert.equal(await evaluate('document.querySelector(".placement").textContent'),'自动 · 立即处理');
  await click('[data-testid="star-toggle"]');
  assert.equal(await evaluate('document.querySelector(".placement").textContent'),'自动 · 尽快协调');
  assert.equal(await evaluate(`document.querySelector('#task-title')===savedDraft`),true);
  await evaluate(`nt.ui.pickFolder=async()=>null`);await click('[data-testid="folder-pick"]');
  assert.equal(await evaluate(`document.querySelector('[data-testid="folder-value"]').textContent`),'设计项目');
  await evaluate(`nt.ui.pickFolder=async()=>{throw {code:'forbidden'}}`);await click('[data-testid="folder-pick"]');
  assert.match(await evaluate(`document.querySelector('[data-testid=error]').textContent`),/未更改文件夹/);
  assert.equal(await evaluate(`document.querySelector('[data-testid="folder-value"]').textContent`),'设计项目');
  assert.equal(await evaluate(`document.querySelector('[data-testid=folder-clear]').title`),'移回我的 <收件箱>');
  await evaluate('window.pickCount=0;nt.ui.pickFolder=async()=>{pickCount++;return "f2"}');
  await click('[data-testid=folder-clear]');
  assert.deepEqual(await evaluate(`[pickCount,document.querySelector('[data-testid=folder-value]').textContent,document.activeElement.dataset.testid]`),[0,'我的 <收件箱>','folder-pick']);
  await click('[data-testid="date-clear"]');assert.ok(await evaluate(`document.querySelector('[data-testid=time-pick]').matches('[aria-disabled=true]:not([clickable])')`));
  assert.equal(await evaluate('document.querySelector(".placement").textContent'),'自动 · 暂时搁置');
  await click('[data-testid="date-pick"]');assert.ok(await evaluate(`document.querySelector('[data-testid=time-pick]').matches('[clickable]:not([aria-disabled])')`));
  assert.equal(await evaluate('document.querySelector(".placement").textContent'),'自动 · 尽快协调');
  await click('[data-testid="star-toggle"]');
  await click('[data-testid="quadrant-2"]');
  assert.equal(await evaluate('document.querySelector(".quadrant-card.is-selected strong").textContent'),'尽快协调');
  assert.equal(await evaluate('document.querySelector(".placement").textContent'),'手动固定');
  await evaluate(`nt.context.language='en';fire('context')`);await settle();
  assert.equal(await evaluate('document.querySelector(".placement").textContent'),'Pin manually');
  assert.equal(await evaluate('document.querySelector(".quadrant-card.is-selected strong").textContent'),'Coordinate');
  await size(320,600);await evaluate(`document.body.style.fontSize='20px'`);await settle();
  assert.ok(await evaluate('document.documentElement.scrollWidth<=320'));
  await size(320,240);
  assert.ok(await evaluate(`(() => {
    const panel=document.scrollingElement;if(panel.scrollHeight<=panel.clientHeight)return false;
    return ['task-title','time-pick','save'].every(id=>{
      const el=document.querySelector('[data-testid='+id+']');el.scrollIntoView({block:'nearest'});
      const r=el.getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });})()`));
  assert.equal(await evaluate(`document.querySelectorAll('.quadrant-card[tabindex="0"]').length`),1);
  await evaluate(`document.body.style.fontSize=''`);await size(390,740);
  await evaluate(`nt.context.language='zh';fire('context')`);await click('[data-testid="quadrant-1"]');
  await evaluate(`{const el=document.querySelector('#task-title');el.value='  新事项  ';el.dispatchEvent(new Event('input'));el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}));}`);
  assert.equal(await evaluate('log.ops.length'),0);await click('[data-testid="time-pick"]');await evaluate('window.closeFailures=1');await click('[data-testid="save"]');
  assert.equal(await evaluate('log.ops.length'),1);assert.equal(await evaluate('log.ops[0][0].title'),'新事项');
  assert.equal(await evaluate('log.ops[0][0].due.time'),'19:15');assert.equal(await evaluate('memory.get("q:new-task")'),1);
  assert.match(await evaluate('document.querySelector(`[data-testid="save"]`).textContent'),/重试关闭/);
  assert.equal(await evaluate('document.querySelector(`[data-testid="task-title"]`).disabled'),true);
  assert.ok(await evaluate(`document.querySelector('nt-card.details').inert && document.querySelector('nt-button[data-testid=cancel]').hasAttribute('disabled') && document.activeElement.dataset.testid==='save'`));
  await click('[data-testid="save"]');assert.equal(await evaluate('log.close.at(-1).q'),1);
  await size(650,790);await load('add','#task-title');await evaluate(`window.noSpace=true;document.querySelector('#task-title').value='partial'`);await click('[data-testid="save"]');
  assert.equal(await evaluate('log.ops.length'),1);
  assert.match(await evaluate('document.querySelector(`[data-testid="save"]`).textContent'),/重试保存/);
  assert.match(await evaluate('document.querySelector(`[data-testid="error"]`).textContent'),/保存象限分类失败/);
  await evaluate('window.noSpace=false');await click('[data-testid="save"]');
  assert.equal(await evaluate('log.close.at(-1)?.q'),1);assert.equal(await evaluate('memory.get("q:new-task")'),1);
  await checkAssignment();
  assert.deepEqual(errors,[]);
  console.log('PASS: built pages / mock host, quadrant picker, consecutive assignments, drag, undo, progress, repeat completion day, filters, permissions, 300 rows, empty, settings, add and partial failure');
}
const timeout=setTimeout(()=>{proc.kill();process.exit(2)},100000);
try {await verify()} finally {
  clearTimeout(timeout);
  if(ws?.readyState===1){ws.send(JSON.stringify({id:++seq,method:'Browser.close'}));ws.close()}
  else if(proc.exitCode==null)proc.kill();
}
