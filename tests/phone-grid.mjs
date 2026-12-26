import assert from 'node:assert/strict';

// Same dates, stars and folder associations as the real board: no mock HTML.
function populate() {
  const day = offset => {
    const d = new Date(); d.setDate(d.getDate()+offset);
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  const sets = [
    ['提交改版设计稿','确认上线时间','核对合同条款','评审产品原型','缴纳本月电费','回复客户邮件','整理发布清单','备份项目文件'],
    ['制定季度计划','预约年度体检','梳理产品路线图','准备读书分享','更新作品集','规划假期行程','整理课程笔记'],
    ['预订会议室','联系印刷厂','请小林核对发票','确认到货时间','安排物料配送','同步本周排期'],
    ['挑选桌面台灯','整理旅行照片','收集露营攻略','整理手机相册','清理收藏夹','归档旧项目'],
  ];
  const times=['09:30','10:30','14:00','15:30','18:00','18:30','19:00','20:00'];
  const tasks = sets.flatMap((names,q)=>names.map((title,i)=>{
    const id=`cell${q}-${i}`;
    const pin=(q===0&&i===4)||(q===3&&i>=3);
    if(pin)memory.set('q:'+id,q);
    const due=pin&&q===3?null:{date:day(q%2 ? i+1 : q===0&&!i?-1:0),time:q%2?'':times[i]};
    return {...fixture.tasks[0],id,title,due,starred:q<2&&!pin,folder_id:'f'+(q===3?2:q)};
  }));
  fixture.tasks=[...tasks,...fixture.tasks.slice(10)];
  return fire('data');
}

function geometry(){
  const all=s=>[...document.querySelectorAll(s)];
  const cells=all('.panel').map(el=>el.getBoundingClientRect());
  const [a,b,c,d]=cells;
  const clipped=[...all('.panel header,.panel-title,.title,.controls,.top,.toolbar,.mini-meta,.row-main,.stack'),
    ...document.querySelector('.ranges').shadowRoot.querySelectorAll('button')]
    .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className+':'+el.textContent.trim().slice(0,12));
  const rows=all('.panel .stack').map(el=>{
    const list=el.getBoundingClientRect();
    return [...el.querySelectorAll('.row')].filter(row=>{
      const box=row.getBoundingClientRect();return box.top>=list.top-.5&&box.bottom<=list.bottom+.5;
    }).length;
  });
  return {clipped,rows,onePage:document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight+1,
    fits:cells.length===4&&a.right<b.left&&a.bottom<c.top&&b.top===a.top&&d.left===b.left&&d.bottom<=innerHeight,
    empty:all('.board .empty').length};
}

export async function checkPhoneGrid({size,load,click,evaluate,settle,screenshot,toggleOption,selectRange,call}) {
  await size(390,844,2);await load('index','#app.tiled .panel','?phone-grid');
  await evaluate(`(${populate})()`);await settle();
  const inspect=async()=>{
    const info=await evaluate(`(${geometry})()`);
    assert.ok(info.fits&&info.onePage,JSON.stringify(info));assert.deepEqual(info.clipped,[]);
    return info;
  };
  assert.deepEqual((await inspect()).rows,[6,6,6,6]);
  assert.ok(await evaluate(`!!document.querySelector('.top [data-act=folder] + [data-act=sort]')&&!document.querySelector('.tune,.tiles,.board .more,.board .move')&&document.querySelectorAll('.panel header [data-act=add]').length===4`));
  await screenshot('phone-grid');
  const scrolls=`[...document.querySelectorAll('.board .stack')].map(s=>s.scrollTop)`;
  await evaluate(`document.querySelector('.board .stack').scrollTop=100`);await settle();
  const before=await evaluate(scrolls);assert.ok(before[0]>50);assert.deepEqual(before.slice(1),[0,0,0]);
  await click('.panel[data-q="1"] .panel-title');
  assert.ok(await evaluate(`!!window.back && !!document.querySelector('.board.single [data-q="1"] .move')`));
  await evaluate(`fire('context')`);await settle();
  assert.ok(await evaluate(`!!document.querySelector('.single .all-quadrants')`));
  await evaluate(`window.back()`);await settle();assert.deepEqual(await evaluate(scrolls),before);
  await click('.tray-btn');
  assert.ok(await evaluate(`log.dialogs.at(-1)[0]==='inbox' && !document.querySelector('.tray,.tray-scrim') && !document.querySelector('.board').inert`));
  assert.deepEqual(await evaluate(scrolls),before);
  await click('.panel[data-q="2"] header [data-act=add]');assert.equal(await evaluate('log.dialogs.at(-1)[1].args.q'),2);
  await click('[data-id="cell2-0"] .complete');assert.deepEqual(await evaluate(scrolls),before);
  await click('#feedback button');assert.ok(await evaluate(`!!document.querySelector('[data-id="cell2-0"].targeted')`));
  await selectRange('none');assert.equal((await inspect()).empty,3);
  await click('.no-match');assert.equal((await inspect()).empty,0);
  await toggleOption('compact');assert.deepEqual((await inspect()).rows,[7,7,6,6]);
  await toggleOption('compact');
  for(const [w,h] of [[320,568],[360,740],[390,844],[430,932]]){
    await size(w,h);
    for(const mode of [false,true]){
      await evaluate(`nt.context.language=${mode}?'en':'zh';nt.context.theme.dark=${mode};fire('context')`);await settle();
      const info=await inspect();assert.ok(info.rows.every(n=>n>=4),JSON.stringify(info));
      if(w===390){
        await click('.tray-btn');
        assert.equal(await evaluate(`log.dialogs.at(-1)[1].title`),mode?'Inbox':'待分配');
      }
    }
  }
  await size(320,640);await evaluate(`document.body.style.fontSize='20px';fixture.tasks[0].title='<b>Long title</b>'.repeat(40);
    fixture.tasks[0].status='waiting';fixture.folders[2].name='Long name'.repeat(40);fire('data')`);await settle();
  await inspect();assert.ok(await evaluate(`!document.querySelector('.task-title b')&&!!document.querySelector('.waiting-label')`));
  await evaluate(`fixture.tasks=[];fire('data')`);await settle();assert.equal((await inspect()).empty,4);
  await evaluate(`document.body.style.fontSize='';fire('context')`);await settle();
  await click('.panel[data-q="3"] .panel-title');await toggleOption('grid');
  assert.ok(await evaluate(`!window.back && !!document.querySelector('.tile[data-q="3"][aria-pressed=true]')`));
  await toggleOption('grid');await inspect();
  await size(1024,768);assert.ok(await evaluate(`!!document.querySelector('.wide .toolbar [data-act=folder]') && !document.querySelector('.phone-grid,.tune')`));
  await size(390,740);await inspect();
  console.log('PASS: phone grid, 24 visible rows at 390x844, independent scroll, zoom, inbox, filters and layout changes');
  await checkPhoneActions({size,load,click,evaluate,settle,screenshot,toggleOption,call});
}

async function checkPhoneActions({size,load,click,evaluate,settle,screenshot,toggleOption,call}) {
  const point = selector => evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing '+${JSON.stringify(selector)});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  const touch = (type,at) => call('Input.dispatchTouchEvent',{type,touchPoints:at?[at]:[]});
  const hold = async selector => {
    const pos=await point(selector);
    const hit=await evaluate(`document.elementFromPoint(${pos.x},${pos.y})?.closest('.row')?.dataset.id`);
    assert.equal(hit,await evaluate(`document.querySelector(${JSON.stringify(selector)}).closest('.row').dataset.id`),JSON.stringify({selector,pos,hit}));
    await touch('touchStart',pos);
    await evaluate('new Promise(r=>setTimeout(r,550))');
    assert.ok(await evaluate(`!!document.querySelector('.dragging') && !!document.querySelector('.touch-drag-label')`),selector);
  };
  async function over(selector) {
    await touch('touchMove',await point(selector));await settle();
    assert.ok(await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)}),style=getComputedStyle(el);return el.matches('.drop-target') && style.boxShadow.includes('inset') && style.boxShadow.includes('2px') && style.getPropertyValue('--tone').trim()!==''})()`),selector);
  }
  const release=async(type='touchEnd')=>{await touch(type);await settle();assert.ok(await evaluate(`!document.querySelector('.touch-drag-label,.dragging,.drop-target,.touch-drag-tiles')`))};
  const row='[data-id=t0] .row-main';
  await size(390,740);await load('index','.tiled .panel','?drag');
  await call('Emulation.setTouchEmulationEnabled',{enabled:true});
  await touch('touchStart',await point(row));await touch('touchEnd');await settle();
  assert.deepEqual(await evaluate('log.open'),['t0']);
  await hold(row);await over('.panel[data-q="3"]');await screenshot('drag-grid');await release();
  assert.ok(await evaluate(`memory.get('q:t0')===3 && !!document.querySelector('.tiled [data-q="3"] .targeted') && !log.ops.length`));
  await click('#feedback button');
  await hold(row);await over('.panel[data-q="1"]');await release('touchCancel');
  await hold(row);await release();
  assert.ok(await evaluate(`!memory.has('q:t0') && !log.menus.length && !log.swipes.length && log.open.length===1 && log.writes.length===2`));
  await click('.panel[data-q="0"] .panel-title');await hold(row);await over('.touch-drag-tiles [data-q="2"]');await release();
  assert.ok(await evaluate(`memory.get('q:t0')===2 && !!document.querySelector('.single [data-q="2"] [data-id=t0]')`));
  await click('#feedback button');await toggleOption('grid');
  await size(320,568);await evaluate(`nt.context.language='en';nt.context.theme={dark:true,base:'glass'};fire('context')`);await settle();
  await hold(row);await over('.tile[data-q="1"]');await screenshot('drag-tiles');await release();
  assert.ok(await evaluate(`memory.get('q:t0')===1 && !!document.querySelector('.tile[data-q="1"][aria-pressed=true]')`));
  await click('#feedback button');
  await evaluate(`fixture.tasks.push(...Array.from({length:25},(_,i)=>({...fixture.tasks[0],id:'extra'+i})));fire('data')`);await settle();
  await evaluate(`scrollTo(0,600)`);await settle();
  const visible=await evaluate(`document.elementFromPoint(145,255).closest('.row').dataset.id`);
  await hold(`[data-id="${visible}"] .row-main`);await over('.tiles.stuck .tile[data-q="3"]');await release();
  assert.equal(await evaluate(`memory.get('q:${visible}')`),3);
  await click('#feedback button');await evaluate(`scrollTo(0,0)`);await settle();
  const p=await point(row);await touch('touchStart',p);await touch('touchMove',{x:p.x,y:p.y-90});await settle();await release();
  assert.ok(await evaluate(`scrollY>0 && !memory.has('q:t0') && log.open.length===1 && !log.ops.length`));
  await call('Emulation.setTouchEmulationEnabled',{enabled:false});
  await size(1024,740);await evaluate(`scrollTo(0,0);nt.context.swipe={left:'delete',right:'more'};fire('context')`);await settle();
  const pos=await point('.panel .row-main');
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...pos,button:'right',clickCount:1});
  await settle();assert.deepEqual(await evaluate('[log.menus,log.swipes,log.ops,log.confirms]'),[[],[],[],[]]);
  await size(390,660);await load('inbox','.inbox-dialog .tray .move');
  assert.ok(await evaluate(`!!document.querySelector('[data-id=t13].targeted') && !document.querySelector('.controls,.board,.tray-scrim') && document.querySelector('.assign-label').textContent==='分配'`));
  await click('.tray .move');await evaluate('window.back()');await settle();
  assert.ok(await evaluate(`document.activeElement.matches('.tray .move') && !log.writes.length && !log.dialogs.length`));
  await click('.tray .move');await click('.quadrant-card[data-q="1"]');
  assert.ok(await evaluate(`document.querySelectorAll('.tray .move').length===1 && document.activeElement.matches('.tray .move') && !log.close.length`));
  await click('#feedback button');assert.equal(await evaluate(`document.querySelectorAll('.tray .move').length`),2);
  await click('.tray .complete');assert.ok(await evaluate(`document.querySelector('.tray .done-heading').textContent.includes('今日完成')`));await click('#feedback button');
  await call('Emulation.setTouchEmulationEnabled',{enabled:true});
  await hold('[data-id=t13] .row-main');await over('.touch-drag-tiles [data-q="0"]');await release();
  assert.equal(await evaluate(`memory.get('q:t13')`),0);await click('#feedback [data-show]');
  assert.deepEqual(await evaluate(`log.close.at(-1)`),{action:'view',id:'t13'});
  await call('Emulation.setTouchEmulationEnabled',{enabled:false});
  await size(320,430);await evaluate(`nt.context.language='en';nt.context.theme={dark:true,base:'glass'};fixture.tasks.find(t=>t.id==='t14').title='<b>Long</b>'.repeat(50);fire('context')`);await settle();
  assert.ok(await evaluate(`!document.querySelector('.row b') && document.documentElement.scrollWidth<=innerWidth`));await screenshot('inbox-native');
  await click('.tray .row-main');assert.deepEqual(await evaluate('log.close.at(-1)'),{action:'open',id:'t14'});
  await evaluate(`fixture.tasks=[];fire('data')`);await settle();assert.ok(await evaluate(`!!document.querySelector('.inbox-empty')`));
  await click('.tray [data-act=add]');assert.deepEqual(await evaluate('log.close.at(-1)'),{action:'add'});
  console.log('PASS: touch drag, target colors, cancel, scroll, sticky tabs, no task menus, native Inbox and undo');
}
