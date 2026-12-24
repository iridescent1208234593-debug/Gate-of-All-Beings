// Keep a stable object so the live camera and HUD see changes, including a reset.
window.SnowPrefs = (() => {
  'use strict';
  const storageKey = 'snow-valley.preferences.v1';
  const panel = document.getElementById('prefs');
  const settings = document.getElementById('settings');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const defaults = () => ({ mouse: 1, touch: 1, hit: 0.8, shake: reduced.matches ? 0 : 0.35, interval: 1 });
  const prefs = {
    ...defaults(),
    get open() { return !!panel?.open; },
    reset() {
      Object.assign(prefs, defaults());
      custom = {};
      try { localStorage.removeItem(storageKey); } catch { /* Private session. */ }
      render();
    }
  };
  let custom = {};
  const sliders = panel?.querySelectorAll('input[type=range]') || [];
  const options = panel?.querySelectorAll('input[name=interval]') || [];
  function render() {
    for (const input of sliders) {
      const value = prefs[input.name];
      const label = input.max === '3' ? value.toFixed(2) + '×' : value ? Math.round(value * 100) + '%' : '关闭';
      input.value = String(value);
      input.style.setProperty('--fill', (value - input.min) / (input.max - input.min) * 100 + '%');
      input.setAttribute('aria-valuetext', label);
      input.parentElement.querySelector('output').textContent = label;
    }
    for (const radio of options) radio.checked = Number(radio.value) === prefs.interval;
  }
  if (panel && settings) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      for (const input of sliders) {
        const value = saved?.[input.name];
        if (Number.isFinite(value) && value >= Number(input.min) && value <= Number(input.max)) {
          input.value = String(value);
          custom[input.name] = prefs[input.name] = input.valueAsNumber;
        }
      }
      if ([1.5, 1, 0.8].includes(saved?.interval)) custom.interval = prefs.interval = saved.interval;
    } catch { /* Use defaults when storage is unavailable or corrupt. */ }
    render();
    reduced.addEventListener?.('change', () => {
      if (custom.shake === undefined) { prefs.shake = defaults().shake; render(); }
    });
    panel.addEventListener('input', event => {
      const input = event.target;
      if (!input.matches('input[type=range], input[name=interval]')) return;
      custom[input.name] = prefs[input.name] = Number(input.value);
      render();
      try { localStorage.setItem(storageKey, JSON.stringify(custom)); } catch { /* Session only. */ }
    });
    settings.addEventListener('click', () => {
      panel.showModal();
      panel.scrollTop = 0;
    });
    panel.querySelector('.pref-reset').addEventListener('click', prefs.reset);
    panel.addEventListener('click', event => {
      if (event.target !== panel) return;
      const bounds = panel.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) panel.close();
    });
    // A single Escape must never both close the dialog and resume a paused flight.
    window.addEventListener('keydown', event => {
      if (!panel.open || event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (!event.repeat) panel.close();
    }, true);
  }
  return prefs;
})();

// Snow Valley • one input state for the browser renderer and touch overlay.
window.SnowInput = function SnowInput(canvas, root) {
  'use strict';
  const down = new Set(), taps = new Set(), pointers = new Map();
  const cleanup = [];
  let active = true, moveId = null, lookId = null, mouseButtons = 0;
  let stickX = 0, stickY = 0, boost = false, lastDown = -Infinity;
  let locked = false, resetTimer = 0;
  const touchDevice = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
  const controls = {
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
    shield: false, gather: false, sprint: false,
    take(name) { return active && taps.delete(name); },
    get enabled() { return active; },
    set enabled(value) {
      if (active === !!value) return;
      active = !!value;
      root.hidden = !active;
      clear();
      if (!active && document.pointerLockElement === canvas) document.exitPointerLock?.();
    },
    destroy() {
      controls.enabled = false;
      cleanup.forEach(remove => remove());
      root.replaceChildren();
      root.removeAttribute('data-snow');
      root.hidden = false;
      canvas.style.touchAction = oldTouch;
      canvas.style.webkitTouchCallout = oldCallout;
    }
  };

  const oldTouch = canvas.style.touchAction, oldCallout = canvas.style.webkitTouchCallout;
  canvas.style.touchAction = 'none';
  canvas.style.webkitTouchCallout = 'none';
  root.dataset.snow = touchDevice ? 'touch' : 'desktop';
  root.hidden = false;
  const icons = {
    up: 'M5 15l7-7 7 7 M6 6h12',
    down: 'M5 9l7 7 7-7 M6 19h12',
    shield: 'M12 2l8 4v5c0 5-4 9-8 11-4-2-8-6-8-11V6z M12 7v9',
    gather: 'M3 5h6v9a3 3 0 0 0 6 0V5h6v9a9 9 0 0 1-18 0z M3 9h6 M15 9h6',
    swallow: 'M20 8a9 9 0 1 1-10-5 M4 6l6 6 M5 12h5V7 M20 18l-6-6 M19 12h-5v5',
    dash: 'M4 6l6 6-6 6 M12 6l6 6-6 6',
    view: 'M2 12Q12-3 22 12Q12 27 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15 M15 6v15',
    restart: 'M4 11a8 8 0 1 1 3 8 M4 4v7h7',
    pause: 'M8 5v14 M16 5v14'
  };
  const button = (action, name, hint = name) =>
    `<button type="button" data-key="${action}" aria-label="${hint}" title="${hint}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[action]}"/></svg>${name}</button>`;

  root.innerHTML = `<style>
    #controls[data-snow] {
      --u:clamp(44px,12.5vmin,59px); --gap:clamp(6px,1.8vmin,11px);
      --left:max(14px,env(safe-area-inset-left)); --right:max(14px,env(safe-area-inset-right));
      --edge:calc(13px + env(safe-area-inset-bottom));
      --ice:#91e9dd; --gold:#ffd18c; --glass:rgba(5,23,30,.57);
      position:fixed;inset:0;pointer-events:none;user-select:none;-webkit-user-select:none;
      -webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;overflow:hidden;z-index:4;
    }
    #controls[data-snow][hidden],#controls[data-snow="desktop"] { display:none!important }
    #controls[data-snow] .sv {
      position:absolute;display:flex;align-items:center;gap:var(--gap);bottom:var(--edge);
    }
    #controls[data-snow] button {
      box-sizing:border-box;margin:0;padding:0;display:flex;align-items:center;justify-content:center;
      flex-direction:column;gap:2px;width:var(--u);height:var(--u);border:1px solid #b2e6e75c;
      border-radius:8px;color:#fff6e4;background:var(--glass);touch-action:none;pointer-events:auto;
      box-shadow:inset 0 1px #e1faff12,0 2px 9px #030f161f;appearance:none;-webkit-appearance:none;
      font:500 clamp(10px,2.6vmin,12px)/1.1 system-ui,sans-serif;letter-spacing:.04em;
      -webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px);
    }
    #controls[data-snow] svg { width:47%;height:47%;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linejoin:round;stroke-linecap:round }
    #controls[data-snow] .sv-top { right:var(--right);top:calc(7px + env(safe-area-inset-top));bottom:auto;gap:5px }
    #controls[data-snow] .sv-top button { width:44px;height:43px;border-color:#c7fbfb30 }
    #controls[data-snow] .sv-top [data-key="restart"] { width:61px }
    #controls[data-snow] .sv-top svg { width:17px;height:17px }
    #controls[data-snow] .sv-alt { left:calc(var(--left) + var(--u)*2.9);flex-direction:column;bottom:calc(var(--edge) + 6px) }
    #controls[data-snow] .sv-act { right:var(--right);display:grid;grid-template-columns:auto auto;justify-items:center }
    #controls[data-snow] .sv-act button:is([data-key="shield"],[data-key="gather"]) {
      color:var(--ice);height:calc(var(--u)*1.21);width:calc(var(--u)*1.21);border-color:#91e9dda6
    }
    #controls[data-snow] .sv-act [data-key="gather"] { color:var(--gold);border-color:#ffd18c92 }
    #controls[data-snow] button.pressed { background:#16484de6;color:white;border-color:currentColor;box-shadow:0 0 12px #91e9dd33 }
    #controls[data-snow] button[data-key="restart"].pressed {
      color:var(--gold);background:linear-gradient(#854a28e0,#854a28e0) left/0% 100% no-repeat,var(--glass);
      animation:sv-reset .85s linear forwards
    }
    @keyframes sv-reset { to { background-size:100% 100% } }
    #controls[data-snow] .sv-pad {
      position:absolute;left:calc(var(--left) + var(--u)*1.36);bottom:calc(var(--edge) + var(--u)*1.26);
      width:calc(var(--u)*2.14);height:calc(var(--u)*2.14);transform:translate(-50%,50%);border-radius:50%;
      background:radial-gradient(circle,transparent 46%,#061f2936 48%,#0719225c);border:1px solid #dcffff77;
      display:grid;place-items:center;color:var(--ice)
    }
    #controls[data-snow] .sv-pad:before { content:'››';position:absolute;top:0;line-height:16px;font:17px/1 system-ui;transform:rotate(-90deg) }
    #controls[data-snow] .sv-pad.boost { color:var(--gold);border-color:currentColor }
    #controls[data-snow] .sv-pad i { width:41%;height:41%;border:1px solid currentColor;border-radius:50%;background:#092932a3;box-shadow:inset 0 0 10px #dafff833 }
    @media(orientation:portrait) {
      #controls[data-snow] { --u:44px;--gap:5px }
      #controls[data-snow] .sv-alt { left:var(--left);bottom:calc(var(--edge) + 120px);flex-direction:row }
    }
  </style>
  <div class="sv-pad" aria-hidden="true"><i></i></div>
  <div class="sv sv-alt">${button('up','上升')}${button('down','下降','下降，双击俯冲')}</div>
  <div class="sv sv-act">${button('swallow','吞噬','吞噬或制伏')}${button('dash','突进')}${button('shield','隔绝')}${button('gather','控金')}</div>
  <div class="sv sv-top">${button('restart','长按重置')}${button('map','地图')}${button('view','视角')}${button('pause','暂停')}</div>`;
  const pad=root.querySelector('.sv-pad'), knob=pad.querySelector('i');
  const buttons=Array.from(root.querySelectorAll('button'));
  function on(node, name, handler, options = {passive:false}) {
    node.addEventListener(name,handler,options);
    cleanup.push(() => node.removeEventListener(name,handler,options));
  }
  const held = name => {
    for (const p of pointers.values()) if (p.key === name) return true;
    return false;
  };
  function update() {
    let x = stickX + Number(down.has('KeyD')) - Number(down.has('KeyA'));
    let y = stickY + Number(down.has('KeyW')) - Number(down.has('KeyS'));
    const len=Math.max(1,Math.hypot(x,y));
    controls.x=x/len;
    controls.y=y/len;
    controls.z=Number(held('up') || down.has('Space')) -
      Number(held('down') || down.has('ControlLeft') || down.has('ControlRight'));
    controls.shield=!!(mouseButtons&1) || held('shield');
    controls.gather=!!(mouseButtons&2) || held('gather');
    controls.sprint=boost || down.has('ShiftLeft') || down.has('ShiftRight');
  }
  function releaseStick() {
    stickX=stickY=0;
    boost=false;
    moveId=null;
    pad.removeAttribute('style');
    knob.removeAttribute('style');
    pad.classList.remove('boost');
  }
  function clear() {
    clearTimeout(resetTimer);
    for (const [id,p] of pointers) {
      if (p.target.hasPointerCapture?.(id)) p.target.releasePointerCapture(id);
    }
    pointers.clear();
    down.clear();
    taps.clear();
    buttons.forEach(b => b.classList.remove('pressed'));
    controls.yaw=controls.pitch=mouseButtons=0;
    lookId=null;
    lastDown=-Infinity;
    releaseStick();
    update();
  }
  function aim(dx,dy,isTouch) {
    const gain = isTouch
      ? window.SnowPrefs.touch * Math.PI / Math.max(285,Math.min(innerWidth,innerHeight))
      : window.SnowPrefs.mouse * .0034;
    controls.yaw += dx*gain;
    controls.pitch -= dy*gain;
  }
  function descend() {
    const now=performance.now();
    if (now-lastDown<=310) { taps.add('dive'); lastDown=-Infinity; }
    else lastDown=now;
  }
  const single={
    KeyE:'swallow',KeyF:'dash',KeyV:'view',KeyM:'map',KeyR:'restart',Escape:'pause'
  };
  const movement=['KeyW','KeyA','KeyS','KeyD','Space','ControlLeft','ControlRight','ShiftLeft','ShiftRight'];
  on(window,'keydown',e=>{
    if (!active || e.metaKey || e.altKey || e.target?.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return;
    if (!single[e.code] && !movement.includes(e.code)) return;
    e.preventDefault();
    if (e.repeat || down.has(e.code)) return;
    down.add(e.code);
    if (single[e.code]) taps.add(single[e.code]);
    if (e.code.startsWith('Control')) descend();
    update();
  });
  on(window,'keyup',e=>{ if(down.delete(e.code)) update(); });

  function begin(e) {
    if (!active || pointers.has(e.pointerId)) return;
    const mouse=e.pointerType==='mouse', target=e.target.closest?.('button[data-key]');
    const key=target?.dataset.key;
    const id=e.pointerId;
    if (e.cancelable) e.preventDefault();
    if (!mouse) root.dataset.snow='touch';
    if (mouse && !key && e.button===1) {
      if (document.pointerLockElement!==canvas) {
        try { canvas.requestPointerLock?.()?.catch?.(()=>{}); } catch { /* Drag still works. */ }
      }
      return;
    }
    const p={x:e.clientX,y:e.clientY,key,target:target || canvas,mouse};
    if (key) {
      target.classList.add('pressed');
      if (key==='down') descend();
      else if (key==='restart') {
        clearTimeout(resetTimer);
        resetTimer=setTimeout(()=>{if(active && held('restart')) taps.add('restart');},850);
      } else if (!['shield','gather','up'].includes(key)) taps.add(key);
    } else if (mouse) {
      mouseButtons=e.buttons;
    } else if (e.clientX<innerWidth*.44) {
      if(moveId!==null) return;
      moveId=id;
      p.radius=Math.max(30,pad.offsetWidth*.4);
      pad.style.left=p.x+'px';
      pad.style.bottom=(innerHeight-p.y)+'px';
    } else {
      if(lookId!==null) return;
      lookId=id;
    }
    pointers.set(id,p);
    if (!locked) { try { p.target.setPointerCapture(id); } catch { /* Window handlers below. */ } }
    update();
  }
  function move(e) {
    if (!active) return;
    const p=pointers.get(e.pointerId);
    if (!p) return;
    const dx=e.clientX-p.x, dy=e.clientY-p.y;
    if (e.cancelable) e.preventDefault();
    if (e.pointerId===moveId) {
      const distance=Math.hypot(dx,dy), length=Math.max(1,distance);
      const force=Math.min(1,Math.max(0,(distance/p.radius-.10)/.9));
      stickX=dx/length*force;
      stickY=-dy/length*force;
      boost=distance>p.radius*(boost?1.07:1.25);
      const d=Math.min(distance,p.radius*.9)/length;
      knob.style.transform='translate('+dx*d+'px,'+dy*d+'px)';
      pad.classList.toggle('boost',boost);
    } else {
      // Buttons can be held during a camera turn, including simultaneous
      // movement, climb and defence. A dedicated look finger takes priority.
      if(p.mouse && !p.key) {
        mouseButtons=e.buttons;
        if(!locked && mouseButtons) aim(dx,dy,false);
      } else if(e.pointerId===lookId || (lookId===null && ['shield','gather'].includes(p.key))) {
        aim(dx,dy,true);
      }
      p.x=e.clientX;p.y=e.clientY;
    }
    update();
  }
  function end(e) {
    const p=pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    if(e.pointerId===moveId) releaseStick();
    if(e.pointerId===lookId) lookId=null;
    if(p.mouse && !p.key) mouseButtons=0;
    if(p.key && !held(p.key)) {
      p.target.classList.remove('pressed');
      if(p.key==='restart')clearTimeout(resetTimer);
    }
    update();
  }
  for(const node of [canvas,root]) {
    on(node,'pointerdown',begin);
    on(node,'lostpointercapture',end);
    for(const name of ['contextmenu','dragstart','gesturestart','gesturechange','selectstart'])
      on(node,name,e=>{if(active && e.cancelable)e.preventDefault();});
  }
  on(window,'pointermove',move);
  on(window,'pointerup',end);
  on(window,'pointercancel',end);
  // Pointer events only report the first down and final up in a mouse chord.
  const syncMouse=e=>{
    if(active && (locked || (e.target===canvas && e.button!==1))) {
      mouseButtons=e.buttons;
      update();
    }
  };
  on(window,'mousedown',syncMouse);
  on(window,'mouseup',syncMouse);
  on(document,'mousemove',e=>{if(active && locked) aim(e.movementX||0,e.movementY||0,false);});
  on(document,'pointerlockchange',()=>{
    const was=locked;
    locked=document.pointerLockElement===canvas;
    if(was && !locked) {
      clear();
      if(active) taps.add('pause');
    }
  });
  on(window,'blur',clear);
  on(window,'pagehide',clear);
  on(document,'visibilitychange',()=>{if(document.hidden)clear();});
  on(window,'orientationchange',clear);
  return controls;
};
