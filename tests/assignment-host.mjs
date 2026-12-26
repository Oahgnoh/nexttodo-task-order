// Only the test host draws the title bar and overlay. Load the real built dialog in
// its own fitted frame so that the board cannot reach its DOM or write on dismissal.
export function mockAssignment(html) {
  if (!location.pathname.endsWith('/index.html')) return;
  const dialog = nt.ui.dialog, fire = window.fire;
  let active;
  window.fire = event => {
    const result = fire(event);
    if (active) {
      Object.assign(active.nt.context, {language:nt.context.language,theme:nt.context.theme});
      active.fire(event);
    }
    return result;
  };
  nt.ui.dialog = (name, options) => {
    if (name !== 'assign') return dialog(name, options);
    log.dialogs.push([name,options]);
    if (active) throw Error('Overlapping assignment dialogs');
    return new Promise(resolve => {
      const shell=document.createElement('div');
      shell.id='host-assignment';
      shell.innerHTML=`<style>
        #host-assignment {position:fixed;inset:0;z-index:30;display:grid;place-items:center;background:rgb(0 0 0 / .32);backdrop-filter:blur(4px)}
        #host-assignment section {width:min(440px,100%);background:var(--nt-surface);border-radius:var(--nt-radius);display:flex;flex-direction:column;max-height:95dvh;overflow:hidden}
        #host-assignment header {display:flex;align-items:center;justify-content:space-between;padding:6px 10px 6px 16px;font-weight:600}
        #host-assignment button {color:var(--nt-text-variant);background:none;border:0;width:44px;padding:0;font-size:22px}
        #host-assignment div {overflow:auto} #host-assignment iframe {display:block;width:100%;height:0;border:0}
        @media(max-width:760px){#host-assignment {align-items:end} #host-assignment section {border-bottom-left-radius:0;border-bottom-right-radius:0}}
      </style><section role="dialog"><header><span></span><button>×</button></header><div><iframe></iframe></div></section>`;
      shell.querySelector('span').textContent=options.title;
      const frame=shell.querySelector('iframe');
      const finish=result=>{
        active=null;window.pickerDoc=null;shell.remove();resolve(result);
      };
      window.dismissPicker=()=>finish(null);
      shell.onclick=e=>{if(e.target===shell || e.target.closest('button'))finish(null)};
      window.connectPicker=child=>{
        active=child;window.pickerDoc=child.document;
        Object.assign(child.nt.context,{language:nt.context.language,theme:nt.context.theme,args:options.args});
        child.nt.data=nt.data;
        child.nt.storage={get:nt.storage.get};
        child.nt.ui.toast=nt.ui.toast;
        child.nt.ui.close=async value=>{await nt.ui.close(value);finish(value)};
        child.addEventListener('keydown',e=>{if(e.key==='Escape')finish(null)});
        child.addEventListener('load',()=>{
          child.document.documentElement.toggleAttribute('data-host-dark',nt.context.theme.dark);
          new child.ResizeObserver(()=>{
            frame.style.height=Math.ceil(child.document.documentElement.getBoundingClientRect().height)+'px';
          }).observe(child.document.documentElement);
        });
      };
      frame.srcdoc=html.replace('<head>','<head><script>parent.connectPicker(window)</script>');
      document.body.append(shell);
    });
  };
}
