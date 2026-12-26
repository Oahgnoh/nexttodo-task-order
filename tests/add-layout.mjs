import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

// Model NextTodo's fitted dialog: the iframe starts at 0px and grows to the
// document height reported by the injected bridge, not to its scrollHeight.
export async function checkAddLayout({ addHtml, size, loadHost, evaluate, settle }) {
  const observe = `<script>
    addEventListener('load', () => {
      const root = document.documentElement;
      new ResizeObserver(([entry]) => parent.postMessage({nt:'height',
        px:entry.contentRect.height ? Math.ceil(root.getBoundingClientRect().height) : 0}, '*')).observe(root);
    });
  </script>`;
  const host = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body { margin:0; font:16px/1.4 sans-serif; }
      .modal { display:flex; flex-direction:column; width:min(440px, 100% - 24px);
        max-height:calc(100dvh - 24px); margin:12px auto; }
      header { flex:none; padding:12px 16px; }
      .modal-body { min-height:0; overflow:auto; }
      iframe { display:block; width:100%; border:0; }
      @media (max-width:600px) { .modal { width:100%; margin:0; max-height:100dvh; } }
    </style><script>
      window.addHeights=[];
      addEventListener('message',e=>{
        const frame=document.querySelector('iframe');
        if(e.source!==frame?.contentWindow || e.data?.nt!=='height')return;
        addHeights.push(e.data.px);frame.style.height=e.data.px+'px';
      });
    </script>`;

  for (const { width, height, language, font, empty } of [
    { width:928, height:784, language:'zh', font:16 },
    { width:320, height:548, language:'en', font:22 },
    { width:280, height:220, language:'en', font:24, empty:true },
  ]) {
    await size(width, height);
    const setup = `<script>
      nt.context.language=${JSON.stringify(language)};
      ${empty ? 'nt.context.args={}; fixture.folders=[];' : "fixture.folders[1].name='LongFolderName'.repeat(24);"}
    </script><style>body { font-size:${font}px!important; }</style>`;
    const srcdoc = addHtml.replace('<head>', `<head>${setup}${observe}`);
    const attribute = srcdoc.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    await loadHost(`${host}<section class="modal" role="dialog" aria-label="Add task"><header>Add task</header>
      <div class="modal-body"><iframe style="height:0px" srcdoc="${attribute}"></iframe></div></section>`);
    for (let i=0;i<60 && !await evaluate('window.addHeights?.length>0');i++) await wait(25);
    assert.ok(await evaluate('addHeights[0]>=300'), `zero-height iframe failed to report its natural size (${width}×${height}): ${await evaluate('JSON.stringify(addHeights)')}`);

    const frame = expression => evaluate(`document.querySelector('iframe').contentWindow.eval(${JSON.stringify(expression)})`);
    const testId = id => `[data-testid="${id}"]`;
    const rect = selector => frame(`(() => {const el=document.querySelector(${JSON.stringify(selector)}),r=el.getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2,top:r.top,bottom:r.bottom,width:r.width,height:r.height,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};})()`);
    const reachable = async id => {
      const r = await rect(testId(id));
      assert.ok(r.hit && r.height>=44, `iframe clips ${id} at ${width}×${height}`);
      assert.ok(await evaluate(`(() => {
        const scroller=document.querySelector('.modal-body'),frame=scroller.firstElementChild,s=scroller.getBoundingClientRect();
        scroller.scrollTop+=frame.getBoundingClientRect().top+${r.y}-s.top-s.height/2;
        const f=frame.getBoundingClientRect();return document.elementFromPoint(f.left+${r.x},f.top+${r.y})===frame;
      })()`), `host clips ${id} at ${width}×${height}`);
      return r;
    };
    assert.ok(await frame('document.documentElement.scrollWidth<=innerWidth+1 && document.documentElement.scrollHeight<=innerHeight+1'));
    const title = await reachable('task-title');
    const last = await reachable('time-pick');
    const cancel = await reachable('cancel');
    const save = await reachable('save');
    assert.ok(title.bottom<last.top && last.bottom<=Math.min(cancel.top,save.top), 'fields and actions overlap');
    assert.equal(await frame('document.querySelector("[data-testid=time-pick]").matches(\'nt-row[aria-disabled=true]:not([clickable])\')'), Boolean(empty));
    assert.equal(await frame('document.querySelectorAll("nt-card.details nt-row").length'),3);
    assert.equal(await frame('document.querySelectorAll(".dialog-actions nt-button").length'),2);
    assert.ok(await frame(`Array.from(document.querySelectorAll('.row-action')).every(row=>row.scrollWidth<=row.clientWidth+1)`));
    const folder = await frame('document.querySelector("[data-testid=folder-value]").textContent');
    assert.ok(empty ? folder==='Root' : folder.includes('LongFolderName'));

    if (width===928) assert.ok(await evaluate('document.querySelector(".modal-body").scrollTop===0'));
    else assert.ok(await evaluate('document.querySelector(".modal-body").scrollTop>0'));
    await frame(`document.querySelector('${testId('save')}').click()`);await settle();
    assert.equal(await frame('document.activeElement.id'), 'task-title');
    const error = await rect('#add-error');
    assert.ok(error.top>=title.bottom && error.bottom<(await rect('.quadrant-grid')).top, 'title error is not beside the title');
    assert.ok(await evaluate('addHeights.at(-1)>addHeights[0]'), 'host did not expand to fit validation text');
  }
}
