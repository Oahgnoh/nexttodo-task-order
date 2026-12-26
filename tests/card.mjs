import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Render the actual published HTML and package CSS, not the design preview.
function mount(css) {
  const host=document.createElement('div');
  host.style.cssText='padding:12px;background:var(--nt-group);border-radius:24px;margin:12px;overflow:hidden';
  document.body.append(host);
  const shadow=host.attachShadow({mode:'open'});
  // NextTodo desktop.css: even one card occupies just one auto-fill track.
  // The 340px desktop widget and 360px tray leave 126px and 136px respectively.
  const panel=document.createElement('div');
  panel.innerHTML='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin:0 12px"><div style="overflow:hidden;background:var(--nt-group)"><div class="plugin-card" style="position:relative;height:100%;padding:12px 14px;overflow:hidden;contain:layout paint"><div class="pc-own" style="position:relative;height:100%;container-type:inline-size"></div></div></div></div>';
  const own=panel.querySelector('.pc-own'), desktop=own.attachShadow({mode:'open'});
  const sheet=new CSSStyleSheet();sheet.replaceSync(css);desktop.adoptedStyleSheets=[sheet];
  window.desktopCard=width=>{
    document.body.style.cssText='margin:0';
    document.body.replaceChildren(panel);panel.style.width=width+'px';
    desktop.innerHTML=published.card.html;
    const all=s=>[...desktop.querySelectorAll(s)];
    const cells=all('.cell').map(e=>e.getBoundingClientRect());
    const rows=all('.entry');
    const titles=all('.task').map(e=>e.clientWidth);
    const clipped=all('.matrix,.head,.label,.head b,.cell,.vacant,.entry,.mast,.metric,.metric b').filter(e=>e.offsetWidth && (e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1));
    return {width,inner:own.clientWidth,height:own.clientHeight,columns:new Set(cells.map(r=>r.left)).size,
      summary:all('.metric b').filter(e=>e.clientWidth>0).length,
      labels:all('.label').filter(e=>e.clientHeight>=11).length,
      clipped:clipped.map(e=>e.className||e.tagName),
      rows:rows.length,shown:rows.filter(e=>e.clientHeight>=15).length,
      titleWidth:titles.length?Math.min(...titles):null,
      bottom:Math.ceil(cells[3].bottom-own.getBoundingClientRect().top)};
  };
  window.showCard=(width,height,nested=false)=>{
    // A short menu may scroll a natural-height desktop card. Its height must
    // not be mistaken for the height of a fixed-size widget.
    document.body.replaceChildren(host);
    document.body.style.containerType=nested?'size':'normal';
    document.body.style.height=nested?'180px':'auto';
    host.style.width=width+'px';
    host.style.containerType=height && !nested?'size':'inline-size';
    host.style.height=height?height+'px':'auto';
    shadow.innerHTML='<style>'+css+'</style>'+published.card.html;
    const all=s=>[...shadow.querySelectorAll(s)], root=shadow.querySelector('.matrix');
    const entries=all('.now .entry').filter(el=>el.offsetHeight);
    const cells=all('.cell').map(el=>el.getBoundingClientRect());
    const [a,b,c,d]=cells;
    return {
      height:host.offsetHeight, content:root.offsetHeight, visible:entries.length, counts:all('.head b').map(el=>el.textContent),
      grid:cells.length===4 && a.right<b.left && a.bottom<c.top && d.left===b.left && d.bottom<=root.getBoundingClientRect().bottom+1,
      clipped:all('.matrix,.cell,.mast,.metric,.head,.entry,.label,.time,.vacant').filter(el=>el.offsetWidth && (el.scrollWidth>el.clientWidth+1 || el.scrollHeight>el.clientHeight+1)).map(el=>el.className),
      colors:new Set(all('.cell').map(el=>getComputedStyle(el).backgroundColor)).size,
      empty:all('.vacant').length,
    };
  };
}

export async function checkCard({plugin,root,size,load,evaluate,click,settle,screenshot}) {
  assert.equal(plugin.background,'background.html');
  const css=readFileSync(join(root,'dist/plugin',plugin.cards.css),'utf8');
  assert.ok(Buffer.byteLength(css)<=8192);
  await size(420,410,2);await load('background','body');
  const published=await evaluate('window.published');
  assert.equal(published.name,'quadrants');assert.equal(published.card.title,'事序 · 四象限');
  assert.equal(published.card.value,'12 项待办');
  assert.equal(published.card.progress,3/15);assert.match(published.card.text,/待分配 2/);
  assert.match(published.card.html,/逾期/);assert.match(published.card.html,/10:30/);
  await evaluate(`(${mount})(${JSON.stringify(css)})`);
  const checkDesktop=async width=>{
    const info=await evaluate(`desktopCard(${width})`), detail=JSON.stringify(info);
    assert.deepEqual(info.clipped,[],detail);
    assert.equal(info.summary,2,detail);assert.equal(info.labels,4,detail);
    assert.equal(info.shown,info.rows,detail);
    assert.ok(info.titleWidth===null||info.titleWidth>=72,detail);
    assert.ok(info.height>=286 && info.bottom<=info.height+1,detail);
    assert.equal(info.columns,info.inner<=224?1:2,detail);
  };
  await checkDesktop(340);
  await screenshot('card-widget-340');
  await checkDesktop(360);
  const check=async (width,height,visible,nested=false)=>{
    const info=await evaluate(`showCard(${width},${height},${nested})`);
    assert.deepEqual(info.clipped,[],`${width}×${height}: ${JSON.stringify(info)}`);
    assert.equal(info.visible,visible,`${width}×${height}`);
    assert.equal(info.height,height||310);assert.equal(info.content,info.height-24);
    assert.ok(info.grid);assert.equal(info.colors,4);
    return info;
  };
  // Desktop has width but no assigned height: all three rows must be visible.
  assert.deepEqual((await check(376,0,3)).counts,['3','3','2','2']);
  await screenshot('card-desktop');
  await check(320,0,3,true);
  await check(376,310,3,true);
  await check(172,172,0,true);
  await evaluate(`fire('card.refresh')`);assert.equal(await evaluate('cardWrites'),1);
  await evaluate(`fixture.tasks[0].title='已修改标题';fire('task.updated');fire('changed')`);
  assert.ok(await evaluate(`cardWrites===2 && published.card.html.includes('已修改标题')`));
  await evaluate(`memory.set('q:t0',3);fire('data')`);
  assert.deepEqual((await check(376,0,2)).counts,['2','3','2','3']);
  await evaluate(`memory.set('rules',{days:1,undatedInbox:false});fire('card.refresh')`);
  assert.deepEqual((await check(376,0,2)).counts,['2','3','2','5']);

  await evaluate(`{
    fixture.folders.push({id:'secret',parent_id:null,plugin:{access:'hidden'}});
    fixture.tasks.push({...fixture.tasks[0],id:'blocked',folder_id:'secret',title:'not-published'});
    for(let q=0;q<4;q++)for(let i=0;i<101;i++){
      const id='long'+q+'-'+i;memory.set('q:'+id,q);
      fixture.tasks.unshift({...fixture.tasks[0],id,title:'<b>&'.repeat(100),due:{date:'2000-01-01',time:'12:30'}});
    }
  }`);
  for (const lang of ['zh','en']) for (const dark of [false,true]) {
    await evaluate(`nt.context.language='${lang}';nt.context.theme.dark=${dark};nt.context.theme.base='glass';fire('context')`);
    const card=await evaluate('published.card');
    assert.ok(Buffer.byteLength(card.html)<16384 && card.title.length<=20 && card.text.length<=200 && card.value.length<=12);
    assert.match(card.html,/&lt;b&gt;&amp;/);assert.doesNotMatch(card.html,/not-published|<script|<use |href=/);
    assert.equal(card.value,lang==='zh'?'99+ 项待办':'99+ open');
    assert.equal((card.html.match(/class="entry"/g)??[]).length,12);
    for (const width of [280,320,331,332,340,360,396,420,480,490,640]) await checkDesktop(width);
    for(const args of [[376,0,3],[300,0,3],[376,310,3],[320,262,2],[376,186,1],[172,172,0],[148,148,0]]){
      assert.deepEqual((await check(...args)).counts,Array(4).fill('99+'));
    }
  }
  // A failed write must not replace the last snapshot. A later refresh retries.
  await evaluate(`fixture.tasks=[];window.rejectCard=true;fire('card.refresh')`);
  assert.equal((await check(376,0,3)).empty,0);
  await evaluate(`window.rejectCard=false;fire('card.refresh')`);
  assert.equal((await check(376,0,0)).empty,4);
  assert.equal(await evaluate('published.card.progress'),0);
  assert.equal(await evaluate('published.card.value'),'0 open');
  for (const lang of ['zh','en']) {
    await evaluate(`nt.context.language='${lang}';nt.context.theme.dark=${lang==='en'};fire('context')`);
    for(const width of [280,332,340,360,460]) await checkDesktop(width);
    for (const [w,h] of [[320,0],[376,186],[172,172]]) assert.equal((await check(w,h,0)).empty,4);
  }
  await evaluate(`fixture.tasks.push({id:'done',title:'Completed',status:'done',done_at:Date.now(),folder_id:null});fire('task.completed')`);
  assert.deepEqual(await evaluate('[published.card.value,published.card.progress]'),['0 open',1]);
  await evaluate(`nt.data=async()=>{throw {code:'forbidden'}};fire('card.refresh')`);
  assert.equal(await evaluate('published'),null);

  // Changes made by this plugin do not generate a native task.* event.
  await load('index','.panel','?local-card');
  // Hosts that only send data to the foreground must also refresh the card
  // when an existing pin changes value or disappears, without a task event.
  await evaluate(`memory.set('q:t2',4);fire('data')`);await settle();
  assert.match(await evaluate('published.card.text'),/待分配 3/);
  await evaluate(`memory.delete('q:t2');fire('data')`);await settle();
  assert.match(await evaluate('published.card.text'),/待分配 2/);
  await click('[data-id=t0] .complete');
  assert.ok(await evaluate(`published.card.text.includes('今日完成 4') && !published.card.html.includes('提交首页改版设计稿')`));
  await load('settings','#urgent-days','?rule-card');
  await evaluate(`nt.context.place='settings';fire('context');document.querySelector('#undated-placement').shadowRoot.querySelector('[data-value=later]').click()`);
  await settle();assert.ok(await evaluate(`published.card.text.includes('待分配 0')`));
  console.log('PASS: published card, large desktop, responsive mobile, escaped previews, synced updates, retries and permissions');
}
