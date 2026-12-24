// Original game foley and Snow Valley effects. All samples stay on this origin.
// Decoding is deferred until a gesture so Safari can unlock its audio session.
const snowSound = (() => {
  const clips = ['guard','catch','throw','void','rush','ping','snap','break','rise','beam','quake','stream'];
  const gap = {ping:.105,snap:.11,break:.16,catch:.09,void:.18,rush:.2,beam:.7,quake:.65,rise:.32};
  const buffers = new Map(), last = new Map(), voices = new Set();
  const toggle = document.getElementById('sound'), ident = document.getElementById('ident');
  let muted = false, media = false, ctx, master, wind, inFlight = false;
  const pref = 'snow-valley.silent';
  try { muted = localStorage.getItem(pref) === '1'; } catch {}
  function label() {
    toggle.setAttribute('aria-pressed',String(!muted));
    toggle.querySelector('span').textContent = muted ? '音效关' : '音效开';
  }
  label();
  async function load(name) {
    const url = './fx/'+name+'.mp3';
    if (media) {
      const tag = new Audio(url);
      tag.preload = 'auto';
      buffers.set(name,tag);
      return;
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(name);
    const sample = await ctx.decodeAudioData(await response.arrayBuffer());
    buffers.set(name,sample);
    if (name==='stream' && inFlight && !muted) breeze(0);
    if (name==='guard' && inFlight && !muted) play('guard',.65);
  }
  function unlock() {
    if (muted || document.hidden) return;
    try {
      const Context=window.AudioContext || window.webkitAudioContext;
      if (!Context && !media) {
        media = true;
        for (const name of clips) load(name);
      }
      if (media) return;
      if (!ctx) {
        ctx = new Context();
        master = ctx.createGain();
        master.gain.value = .78;
        const limit = ctx.createDynamicsCompressor();
        limit.threshold.value = -14;
        limit.knee.value = 10;
        limit.ratio.value = 5;
        master.connect(limit).connect(ctx.destination);
        for (const name of clips) load(name).catch(()=>console.warn('Missing effect',name));
      }
      if (ctx.state !== 'running') ctx.resume().catch(()=>{});
    } catch { toggle.disabled = true; toggle.querySelector('span').textContent='音效不可用'; }
  }
  function play(name,level=.6,pan=0,loop=false) {
    if ((!ctx && !media) || muted || document.hidden || !buffers.has(name)) return;
    const now=media?performance.now()/1000:ctx.currentTime;
    if (voices.size>=14 || now-(last.get(name)??-1)<(gap[name]??.06)) return;
    last.set(name,now);
    if (media) {
      const tag=buffers.get(name);
      tag.volume=Math.min(1,level*.68);
      tag.loop=loop;
      tag.currentTime=0;
      voices.add(tag);
      tag.onended=()=>voices.delete(tag);
      tag.play().catch(()=>{voices.delete(tag); if(loop) wind=null;});
      return tag;
    }
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffers.get(name);
    source.loop = loop;
    gain.gain.value = level;
    source.connect(gain);
    if (pan && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-.82,Math.min(.82,pan));
      gain.connect(panner).connect(master);
    } else gain.connect(master);
    voices.add(source);
    source.onended = ()=>{voices.delete(source); source.disconnect(); gain.disconnect();};
    source.start();
    return gain;
  }
  function breeze(speed) {
    if (!inFlight || muted || (!ctx && !media)) return;
    if (!wind) wind=play('stream',0,0,true);
    if (!wind) return;
    const gain=.1+Math.min(speed/300,1)*.92;
    if (media) wind.volume=gain*.65;
    else wind.gain.setTargetAtTime(gain,ctx.currentTime,.12);
  }
  function quiet() {
    for (const voice of voices) media ? voice.pause() : voice.stop();
    voices.clear(); last.clear(); wind = null;
  }
  function state(next) {
    quiet();
    inFlight = next==='play';
    if (inFlight) { breeze(0); play('guard',.65); }
    if (next==='won') play('rise',.9);
    if (next==='fail') play('quake',.75);
  }
  function change() {
    muted = !muted;
    try { localStorage.setItem(pref,muted?'1':'0'); } catch {}
    label();
    if (muted) quiet();
    else { unlock(); play('ping'); if(inFlight) breeze(0); }
  }
  toggle.onclick=change;
  function dismiss() {ident.hidden=true;}
  ident.addEventListener('animationend',e=>{if(e.target===ident)dismiss()});
  ident.onclick=dismiss;
  setTimeout(dismiss,3600);
  window.addEventListener('keydown',e=>{
    if(e.repeat || e.altKey || e.metaKey || e.ctrlKey) return;
    if(e.code==='KeyB') {change();return;}
    if (!ident.hidden) dismiss();
    unlock();
  },true);
  for (const event of ['pointerdown','touchend','click']) {
    window.addEventListener(event,e=>{if(!toggle.contains(e.target)) unlock();},true);
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden) quiet()});
  window.addEventListener('pagehide',quiet);
  return {play,state,breeze};
})();
