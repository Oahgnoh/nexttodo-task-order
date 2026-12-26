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
  assert.ok(await evaluate(`!!document.querySelector('.top .tune')&&!document.querySelector('.tiles,.board .more,.board .move')&&document.querySelectorAll('.panel header [data-act=add]').length===4`));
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
  assert.ok(await evaluate(`!!window.back && !!document.querySelector('.tray[aria-modal=true] .move') && document.querySelector('.board').inert`));
  await evaluate('window.back()');await settle();assert.deepEqual(await evaluate(scrolls),before);
  await click('.tray-btn');await click('.tray-scrim');
  assert.ok(await evaluate(`!window.back && !document.querySelector('.board').inert`));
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
        const alpha=await evaluate(`(() => {const ctx=document.createElement('canvas').getContext('2d');
          ctx.fillStyle=getComputedStyle(document.querySelector('.tray-scrim')).backgroundColor;
          ctx.fillRect(0,0,1,1);return ctx.getImageData(0,0,1,1).data[3]/255})()`);
        assert.ok(Math.abs(alpha-(mode?.65:.35))<.01);
        await click('.tray-scrim');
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
  await size(1024,768);assert.ok(await evaluate(`!!document.querySelector('.wide .toolbar .tune') && !document.querySelector('.phone-grid')`));
  await size(390,740);await inspect();
  console.log('PASS: phone grid, 24 visible rows at 390x844, independent scroll, zoom, inbox, filters and layout changes');
  await checkPhoneActions({size,load,click,evaluate,settle,screenshot,toggleOption,call});
}

async function checkPhoneActions({size,load,click,evaluate,settle,screenshot,toggleOption,call}) {
  await load('index','#app.tiled .panel','?phone-actions');
  async function menu(action,id='t0') {
    await evaluate(`log.choose.push(${JSON.stringify(action)});document.querySelector('[data-id="${id}"] .row-main')
      .dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);
    await settle();
  }
  const undo='#feedback button';
  await menu('move');
  assert.equal(await evaluate(`pickerDoc.querySelector('#assign-task').textContent`),'提交首页改版设计稿');
  await evaluate('dismissPicker()');await settle();
  assert.ok(await evaluate(`document.activeElement.matches('[data-id=t0] .row-main')&&!log.writes.length`));
  await menu('move');await click('.quadrant-card[data-q="3"]');
  assert.ok(await evaluate(`!!document.querySelector('#app.tiled .panel[data-q="3"] [data-id=t0].targeted') && memory.get('q:t0')===3 && !log.ops.length`));
  await click(undo);
  assert.ok(await evaluate(`!memory.has('q:t0') && !!document.querySelector('[data-q="0"] [data-id=t0].targeted')`));
  await menu('star');
  assert.ok(await evaluate(`!!document.querySelector('[data-q="2"] [data-id=t0].targeted') && document.querySelector('#feedback').innerText.includes('已取消标星 · 尽快协调')`));
  await click(undo);
  assert.ok(await evaluate(`!!document.querySelector('[data-q="0"] [data-id=t0] .star')`));
  await menu('star','t2');
  assert.ok(await evaluate(`!!document.querySelector('[data-q="0"] [data-id=t2] .star') && memory.get('q:t2')===0`));
  await evaluate(`fixture.tasks[2].updated_at++;`);await click(undo);
  assert.deepEqual(await evaluate(`[fixture.tasks[2].starred,log.toast]`),[true,['事项已更改，未撤销。']]);
  await toggleOption('starOnly');await menu('star');
  assert.ok(await evaluate(`!document.querySelector('[data-id=t0]') && document.querySelector('#feedback').innerText.includes('当前筛选下不可见')`));
  await click(undo);await toggleOption('starOnly');await toggleOption('done');
  await menu(null,'t10');assert.deepEqual(await evaluate('log.options.map(x=>x.value)'),['star','delete']);
  await evaluate(`nt.context.swipe={left:'delete',right:'more'};nt.context.language='en';nt.context.theme={dark:true,base:'glass'};fire('context')`);await settle();
  await menu('more');
  assert.deepEqual(await evaluate('log.options.map(x=>x.label)'),['Change quadrant','Unstar','More actions','Delete task']);
  assert.deepEqual(await evaluate('log.swipes'),[['t0','right','t0']]);
  await evaluate(`window.decline=true`);await menu('delete');
  assert.ok(await evaluate(`log.confirms.length===1 && !!document.querySelector('[data-id=t0]')`));
  await evaluate(`window.decline=false;nt.context.plugin='task-order';nt.context.user='owner';
    window.original=structuredClone(fixture.tasks[0]);nt.history=async ({batch})=>fixture.tasks.some(t=>t.id==='t0')?[]:
    [{plugin:'task-order',user:'owner',id:'deletion',batch:7,undoes:null,undone:false,head:{task:'t0'},items:batch?[{change:'deleted'}]:undefined}];
    nt.undo=async batch=>{log.batch=batch;fixture.tasks.unshift(original);return 8}`);
  await menu('delete');assert.ok(await evaluate(`!document.querySelector('[data-id=t0]') && document.querySelector('#feedback').innerText.includes('Deleted')`));
  await click(undo);assert.ok(await evaluate(`log.batch===7 && !!document.querySelector('[data-id=t0].targeted')`));
  await evaluate(`nt.history=async()=>{throw {code:'forbidden'}}`);await menu('delete');
  assert.ok(await evaluate(`!document.querySelector('[data-id=t0]') && document.querySelector('#feedback').hidden && log.toast.at(-1).includes('change log')`));

  await call('Emulation.setTouchEmulationEnabled',{enabled:true});
  async function pull(dx,dy,cancel=false) {
    const {x,y}=await evaluate(`(() => {const r=document.querySelector('.tray header').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+12}})()`);
    const touch=(type,touchPoints)=>call('Input.dispatchTouchEvent',{type,touchPoints});
    await touch('touchStart',[{x,y}]);await touch('touchMove',[{x:x+dx,y:y+dy}]);await settle();
    const moved=await evaluate(`document.querySelector('.tray').classList.contains('pulling')`);
    await touch(cancel?'touchCancel':'touchEnd',[]);await settle();
    return moved;
  }
  await size(320,568);await evaluate(`fixture.tasks.find(t=>t.id==='t13').title='Long title '.repeat(60);fire('data')`);await settle();
  await click('.tray-btn');await screenshot('grid-inbox-glass');
  assert.ok(await evaluate(`document.documentElement.hasAttribute('data-glass') && [...document.querySelectorAll('.tray,.tray header,.tray .stack')].every(el=>el.scrollWidth<=el.clientWidth+1)`));
  assert.ok(await pull(0,30));assert.ok(!await pull(85,65));assert.ok(await pull(0,76,true));
  assert.ok(await evaluate(`!!window.back && !document.querySelector('.tray').style.getPropertyValue('--pull')`));
  assert.ok(await pull(0,80));
  assert.ok(await evaluate(`!window.back && !document.querySelector('.tray') && !document.querySelector('.board').inert && document.activeElement.matches('.tray-btn')`));
  await size(430,932);await evaluate(`fixture.tasks=[];nt.context.language='zh';nt.context.theme={dark:false};fire('context')`);await settle();
  await click('.tray-btn');assert.ok(await evaluate(`!!document.querySelector('.tray .empty')`));
  await pull(0,65);assert.ok(await evaluate(`!document.querySelector('.tray')`));
  await call('Emulation.setTouchEmulationEnabled',{enabled:false});
  console.log('PASS: long-press assignment, star and verified deletion undo, native menu, touch pull and cancel');
}
