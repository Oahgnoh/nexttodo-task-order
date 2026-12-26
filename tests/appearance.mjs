import assert from 'node:assert/strict';

// Simulate the transparent layers and large corner radii exposed by NextTodo's Glass theme.
// Use a patterned backing, not an account or a user's wallpaper.
function glass(dark, blur) {
  nt.context.theme={base:'glass',controls:'glass',dark};
  const style=document.documentElement.style;
  const tokens={
    'surface':dark?'#15211e':'#edf7f2',
    'surface-container':dark?'rgba(255,255,255,.08)':'rgba(255,255,255,.5)',
    'surface-high':dark?'rgba(40,44,50,.82)':'rgba(255,255,255,.82)',
    'group':dark?'rgba(30,36,40,.46)':'rgba(255,255,255,.46)',
    'card-edge':'inset 0 0 0 .5px rgba(255,255,255,.25),0 10px 30px -12px rgba(0,0,0,.3)',
    'card-backdrop':blur?'blur(16px) saturate(1.4)':'none',
    'radius':'24px','radius-button':'20px','radius-small':'10px','space':'16px','card-margin':'16px',
  };
  for (const [key,value] of Object.entries(tokens)) style.setProperty('--nt-'+key,value);
  style.backgroundImage=dark?'linear-gradient(115deg,#111f2e,#524958,#173634)':'linear-gradient(120deg,#bbd4e1,#ecf5d7,#efcdd4)';
  return fire('context');
}

function inspectSurface(selector) {
  const el=document.querySelector(selector), s=getComputedStyle(el);
  const rgba=color=>{
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
    return Array.from(ctx.getImageData(0,0,1,1).data);
  };
  const box=el.getBoundingClientRect();
  return {alpha:rgba(s.backgroundColor)[3],radius:parseFloat(s.borderTopLeftRadius),
    bottomRadius:parseFloat(s.borderBottomRightRadius),overflow:s.overflowX,
    fits:box.left>=-1 && box.right<=innerWidth+1 && box.bottom<=innerHeight+1 && el.scrollWidth<=el.clientWidth+1};
}

// Composite each colour on the actual backing before measuring the WCAG text contrast.
function minContrast(selector) {
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
  const ctx=canvas.getContext('2d');
  const light=()=>{
    const [r,g,b]=[...ctx.getImageData(0,0,1,1).data].map(c=>{
      const v=c/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
    });
    return .2126*r+.7152*g+.0722*b;
  };
  const paint=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1)};
  const matches=document.querySelectorAll(selector);
  if (!matches.length) throw Error('No text for contrast check: '+selector);
  return Math.min(...Array.from(matches,el=>{
    const dialog=el.closest('#assign,.add-shell,#filters,#rules');
    const css=getComputedStyle(dialog);
    if(dialog.matches('#assign,#filters,#rules')) paint(css.getPropertyValue('--nt-surface'));
    else {paint(css.backgroundColor);paint(css.getPropertyValue('--nt-surface-high'))}
    const card=el.closest('.quadrant-card,nt-card');
    if(card) paint(getComputedStyle(card).backgroundColor);
    const bg=light();paint(getComputedStyle(el).color);const fg=light();
    return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
  }));
}

export async function checkAppearance({size,load,click,evaluate,settle,screenshot}) {
  const theme=async (dark,blur=true)=>{await evaluate(`(${glass})(${dark},${blur})`);await settle()};
  const surface=selector=>evaluate(`(${inspectSurface})(${JSON.stringify(selector)})`);
  const contrast=async selector=>{
    const ratio=await evaluate(`(${minContrast})(${JSON.stringify(selector)})`);
    console.log('Glass minimum text contrast:',selector,ratio.toFixed(2));
    assert.ok(ratio>=4.5,selector);
  };
  await size(390,740);await load('index','.panel');await theme(true);
  const panel=await surface('.panel');
  assert.equal(panel.radius,24);assert.ok(panel.alpha<255 && panel.alpha>0);
  assert.equal(panel.overflow,'clip');
  for (const dark of [true,false]) {
    await theme(dark);
    assert.ok(await evaluate(`(() => {const b=document.querySelector('.tray-btn'),p=document.querySelector('.progress');
      return b.clientHeight>=44 && b.clientHeight===p.clientHeight && b.querySelector('.tray-icon').clientWidth>=18 &&
        getComputedStyle(b).color===getComputedStyle(p).color && getComputedStyle(b).backgroundColor==='rgba(0, 0, 0, 0)';})()`));
    await click('.tray-btn');
    assert.ok(await evaluate(`document.querySelector('.tray-btn').ariaExpanded==='true' && getComputedStyle(document.querySelector('.tray-btn')).backgroundColor!=='rgba(0, 0, 0, 0)'`));
    await screenshot(`inbox-glass-${dark?'dark':'light'}`);
    await click('.tray-btn');
  }
  const switcher=await evaluate(`(() => {
    const s=getComputedStyle(document.querySelector('.tiles'));
    return {radius:parseFloat(s.borderTopLeftRadius),pad:parseFloat(s.paddingTop),gap:parseFloat(s.rowGap),bottom:parseFloat(s.marginBottom)};
  })()`);
  assert.deepEqual({pad:switcher.pad,gap:switcher.gap,bottom:switcher.bottom},{pad:3,gap:3,bottom:6});
  assert.equal((await surface('.tile:first-child')).radius,switcher.radius-switcher.pad);
  await click('.tray-btn');
  for (const w of [390,320]) {
    await size(w,740);
    const gaps=await evaluate(`(() => {const rect=s=>document.querySelector(s).getBoundingClientRect();
      return [rect('.tiles').top-rect('.tray').bottom,rect('.board').top-rect('.tiles').bottom]})()`);
    assert.deepEqual(gaps,[6,6]);
  }
  await click('.tray-btn');
  await size(320,640);await evaluate(`document.body.style.fontSize='20px';nt.context.language='en';fire('context')`);await settle();
  const clipped=await evaluate(`[...document.querySelectorAll('.top,.controls button,.ranges,.tile,.tile .title')]
    .filter(el=>el.clientWidth+1<el.scrollWidth).map(el=>el.className+': '+el.textContent.trim())`);
  assert.deepEqual(clipped,[]);
  assert.ok(await evaluate(`[...document.querySelectorAll('.controls button,.tile')]
    .every(b=>b.getBoundingClientRect().height>=44)`));
  await evaluate(`document.body.style.fontSize='';nt.context.language='zh';fire('context')`);await size(390,740);
  await evaluate(`fixture.tasks.push(...Array.from({length:30},(_,i)=>({...fixture.tasks[0],id:'long'+i})));fire('data')`);
  await evaluate('scrollTo(0,500)');await settle();
  assert.equal((await surface('.tiles.stuck')).alpha,255);
  await size(1060,760);await click('.panel[data-q="0"] [data-act=zoom]');
  await evaluate('scrollTo(0,600)');await settle();
  assert.equal((await surface('.single header')).alpha,255);
  assert.equal(await evaluate(`document.querySelector('.single header').getBoundingClientRect().top`),0);
  assert.ok(await evaluate(`(() => {const rect=s=>document.querySelector(s).getBoundingClientRect();
    return Math.abs(rect('.single header').width-rect('.single .panel').width)<1;})()`));
  await size(390,620);await load('assign','#assign-task');
  for(const dark of [true,false]) {
    await theme(dark);
    const picker=await surface('#assign');
    assert.ok(picker.fits && picker.alpha===0 && picker.radius===0,'the host owns the dialog surface');
    await contrast('#assign-task,#assign .quadrant-copy > *');
    await screenshot(`glass-assign-${dark?'dark':'light'}`);
  }
  await size(320,290);await evaluate(`document.body.style.fontSize='20px';nt.context.language='en';fire('context')`);await settle();
  assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth && scrollY===0 && document.querySelector('#assign [aria-current=true] strong').textContent==='Automatic'`));
  assert.ok(await evaluate(`Array.from(document.querySelectorAll('#assign button')).every(b=>b.scrollWidth<=b.clientWidth+1)`));
  assert.ok(await evaluate(`(() => {window.scrollTo(0,document.documentElement.scrollHeight);
    const b=document.querySelector('#assign button[data-q="4"]'),r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`));
  await evaluate(`fixture.tasks=[];fire('data')`);await settle();
  assert.ok(await evaluate(`log.close.length===1 && log.close[0]===null && !document.querySelector('.quadrant-card')`));
  await size(320,600);
  for (const [page,target,layer] of [['add','#task-title','.add-shell'],['filters','nt-switch','#filters'],['settings','#urgent-days','#rules']]) {
    await load(page,target);
    for (const dark of [true,false]) {
      await theme(dark);
      if(page==='add') {
        assert.equal((await surface(layer)).alpha,255);
        await click('[data-testid=quadrant-auto]');
        await contrast('.add-shell .quadrant-copy > *,.placement,.selection-label,.row-action bdi');
      } else {
        assert.equal((await surface(layer)).alpha,0);
        const edge=page==='filters'?'left':'right';
        const action=page==='filters'?'[data-option=reset]':'#finish';
        assert.ok(await evaluate(`(() => {
          const card=document.querySelector('nt-card'),button=document.querySelector('.dialog-actions nt-button${action}:only-child');
          if (!button) return false;
          const r=button.getBoundingClientRect();
          return getComputedStyle(document.querySelector('main')).backgroundImage==='none' &&
            Math.abs(card.getBoundingClientRect().${edge}-r.${edge})<1 && r.width<innerWidth/2 && r.height>=44;
        })()`),`${page}: no extra glass backing; only ${action} aligns to the ${edge} edge of the card`);
        await contrast(page==='filters'?'#filters .link-label,#filters bdi':'#rules nt-row,#rules .placement');
        await screenshot(`${page}-glass-${dark?'dark':'light'}`);
      }
      assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`));
    }
    await screenshot('glass-'+page);
    if(page==='settings') {
      await evaluate(`nt.context.place='settings';fire('context')`);await settle();
      assert.equal((await surface('#rules')).alpha,0,'embedded settings must retain the host background');
    }
    await evaluate(`nt.context.theme.base='plain';document.documentElement.style.cssText='';fire('context')`);await settle();
    assert.equal((await surface(layer)).alpha,0);
  }
}
