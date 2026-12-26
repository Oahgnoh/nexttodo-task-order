// Models the injected controls used by the board and settings. The shadow buttons
// expose the same reflected values and bubbling change events as the host.
export function mockHostControls() {
  const change = (el, value) => {
    if (el.getAttribute('value') === String(value)) return;
    el.setAttribute('value', value);
    el.dispatchEvent(new Event('change', {bubbles:true}));
  };
  customElements.define('nt-button', class extends HTMLElement {
    static observedAttributes = ['disabled'];
    connectedCallback() {
      if (this.shadowRoot) return;
      this.attachShadow({mode:'open'}).innerHTML = `<style>
        :host{display:inline-flex} button{flex:auto;min-height:40px;padding:0 20px;border:0;border-radius:var(--nt-radius-button);font:600 14px var(--nt-font);display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;color:var(--nt-on-primary);background:var(--nt-primary)}
        :host([variant=tonal]) button{background:var(--nt-primary-container);color:var(--nt-on-primary-container)}
        :host([variant=text]) button{background:none;color:var(--nt-primary);padding:0 14px}
      </style><button><slot></slot></button>`;
      this.attributeChangedCallback();
    }
    attributeChangedCallback() {
      if (this.shadowRoot) this.shadowRoot.querySelector('button').disabled=this.hasAttribute('disabled');
    }
  });
  customElements.define('nt-segmented', class extends HTMLElement {
    static observedAttributes = ['value'];
    connectedCallback() {
      if (this.shadowRoot) return;
      this.attachShadow({mode:'open'}).innerHTML=`<style>
        :host{display:inline-flex}.seg{flex:1;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);background:var(--nt-surface-container);border-radius:var(--nt-radius-button)}
        button{min-width:0;min-height:40px;padding:0 14px;border:0;font:14px var(--nt-font);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:none;color:var(--nt-text)}
        button[aria-pressed=true]{border-radius:var(--nt-radius-button);background:var(--nt-selection);color:var(--nt-on-selection)}
      </style><div class="seg"></div>`;
      const draw=()=>{
        const buttons=[...this.querySelectorAll('option')].map(o=>{
          const b=document.createElement('button'); b.dataset.value=o.value;b.textContent=o.textContent;
          b.addEventListener('click',()=>change(this,o.value));return b;
        });
        this.shadowRoot.querySelector('.seg').replaceChildren(...buttons);this.attributeChangedCallback();
      };
      new MutationObserver(draw).observe(this,{childList:true,subtree:true});draw();
    }
    attributeChangedCallback() {
      for (const b of this.shadowRoot?.querySelectorAll('button')??[])
        b.setAttribute('aria-pressed',String(b.dataset.value===this.getAttribute('value')));
    }
  });
  customElements.define('nt-stepper', class extends HTMLElement {
    static observedAttributes = ['value'];
    connectedCallback() {
      if (this.shadowRoot) return;
      this.attachShadow({mode:'open',delegatesFocus:true}).innerHTML=`<style>
        :host{display:inline-flex;align-items:center;padding:2px;border-radius:10px;background:var(--nt-surface-container)}
        button{width:30px;height:30px;border:0;background:none;color:var(--nt-text)}
        input{width:3ch;height:30px;padding:0;border:0;background:none;color:var(--nt-text);font:600 15px var(--nt-font);text-align:center}
      </style><button data-step="-1">−</button><input inputmode="numeric"><button data-step="1">+</button>`;
      const set=n=>change(this,Math.max(Number(this.getAttribute('min')),Math.min(Number(this.getAttribute('max')),n)));
      const input=this.shadowRoot.querySelector('input');
      for (const button of this.shadowRoot.querySelectorAll('button'))
        button.addEventListener('click',()=>set(Number(this.getAttribute('value'))+Number(button.dataset.step)));
      input.addEventListener('input',()=>{if (input.value && /^\d+$/.test(input.value)) set(Number(input.value));});
      input.addEventListener('blur',()=>this.attributeChangedCallback());
      this.attributeChangedCallback();
    }
    attributeChangedCallback() {
      if (!this.shadowRoot) return;
      const input=this.shadowRoot.querySelector('input'),value=this.getAttribute('value');
      if (this.shadowRoot.activeElement!==input) input.value=value;
      this.shadowRoot.querySelector('[data-step="-1"]').disabled=value===this.getAttribute('min');
      this.shadowRoot.querySelector('[data-step="1"]').disabled=value===this.getAttribute('max');
    }
  });
  customElements.define('nt-switch', class extends HTMLElement {
    static observedAttributes = ['checked'];
    connectedCallback() {
      if (this.shadowRoot) return;
      this.attachShadow({mode:'open'}).innerHTML=`<style>
        :host{display:inline-flex}button{position:relative;width:46px;height:28px;border:0;border-radius:16px;background:var(--nt-rail)}
        button::after{content:'';position:absolute;inset:4px auto auto 4px;width:20px;height:20px;background:white;border-radius:50%}
        :host([checked]) button{background:var(--nt-primary)}:host([checked]) button::after{left:22px}
      </style><button role="switch"></button>`;
      this.shadowRoot.querySelector('button').onclick=()=>{
        this.toggleAttribute('checked');this.dispatchEvent(new Event('change',{bubbles:true}));
      };
      this.attributeChangedCallback();
    }
    attributeChangedCallback() {
      this.shadowRoot?.querySelector('button').setAttribute('aria-checked',String(this.hasAttribute('checked')));
    }
  });
  customElements.define('nt-row', class extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      this.attachShadow({mode:'open'}).innerHTML=`<style>
        :host{display:block}.row{box-sizing:border-box;display:flex;align-items:center;gap:12px;min-height:52px;padding:8px var(--nt-space)}
        .main{flex:1;min-width:0;overflow-wrap:anywhere}.sub{color:var(--nt-text-variant);font-size:13px}
        .chevron{flex:none;text-align:center;width:18px;color:var(--nt-text-variant);font-size:21px}
      </style><div class="row"><div class="main"><slot></slot><div class="sub"><slot name="sub"></slot></div></div><slot name="end"></slot>${this.hasAttribute('chevron')?'<span class="chevron">›</span>':''}</div>`;
      if(this.hasAttribute('clickable')){
        this.shadowRoot.querySelector('.row').tabIndex=0;
        this.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();this.click()}};
      }
    }
  });
}
