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

export async function checkPhoneGrid({size,load,click,evaluate,settle,screenshot,toggleOption,selectRange}) {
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
}
