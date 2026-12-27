'use strict';
const $ = id => document.getElementById(id);
let solo=true, watching=false, phase='', output, coreType='Kinetic';
const colorFields=['color','secondary','circuit','panels'];
const families = Sim.families;
let state, id=0, socket, addresses=[], lastPacket=0, lost=false;
let selected=null, placing=null, cursor=null, z=4;
let lastDetails='', lastColor='', toastTimeout, audio, sound, muted=false;
const me=()=>state?.players[id];
const host=()=>id===0;
const fixed=n=>+n.toFixed(1);
function notice(text) {
  $('toast').textContent=text;
  $('toast').hidden=false;
  clearTimeout(toastTimeout);
  toastTimeout=setTimeout(()=>$('toast').hidden=true,2600);
}
const tutorial=$('tutorial');
try {
  tutorial.checked=localStorage.getItem('vesper.tutorial')!=='off';
} catch(error) {
  console.warn('Cannot load tutorial preference',error);
}
tutorial.onchange=()=>{
  try {
    localStorage.setItem('vesper.tutorial',tutorial.checked?'on':'off');
  } catch(error) {
    console.warn('Cannot save tutorial preference',error);
  }
  if(state&&!state.lobby) update();
};
const volumeControls=document.querySelectorAll('#audioSettings input[type=range]');
for(const button of document.querySelectorAll('.openSettings')) button.onclick=()=>{
  keys.clear();
  $('audioSettings').showModal();
};
for(const slider of volumeControls) {
  const key='vesper.'+slider.id;
  const output=document.querySelector(`output[for="${slider.id}"]`);
  try {
    const saved=localStorage.getItem(key);
    if(saved!==null) slider.value=saved;
  } catch(error) {
    console.warn('Cannot load audio settings',error);
  }
  slider.oninput=()=>{
    output.value=slider.value+'%';
    sound?.setVolume(slider.id,slider.valueAsNumber/100);
  };
  slider.oninput();
  slider.onchange=()=>{
    try {
      localStorage.setItem(key,slider.value);
    } catch(error) {
      console.warn('Cannot save audio settings',error);
    }
    if(slider.id!=='musicVolume') sound?.confirm();
  };
}
function syncSound() {
  let track=null;
  if(!state||state.lobby) track='menu';
  else if(!state.paused&&!state.over) track=state.running?'combat':'build';
  sound?.sync(muted||document.hidden||lost,track);
}
function unlockSound() {
  if(!audio && window.AudioContext) {
    audio=new AudioContext();
    $('audioHint').style.visibility='hidden';
    sound=createSoundEngine(audio,Object.fromEntries(Array.from(volumeControls,slider=>[slider.id,slider.valueAsNumber/100])));
    syncSound();
  }
  if(audio?.state==='suspended') audio.resume();
}
document.addEventListener('pointerdown',unlockSound);
document.addEventListener('keydown',unlockSound);
document.addEventListener('visibilitychange',syncSound);
$('sound').onclick=()=>{
  muted=!muted;
  $('sound').classList.toggle('muted',muted);
  syncSound();
  sound?.confirm();
};
function consume() {
  const events=state.effects;
  if(!events.length) return;
  World.effects(events);
  sound?.effects(events);
  events.length=0;
}
function resetView() {
  cancel();
  World.reset();
  phase=lastDetails=lastColor='';
  watching=false;
}
function send(a) {
  if(!state||lost) return;
  if(!solo) {
    if(socket.readyState!==1) return notice('No connection to host');
    socket.send(JSON.stringify(a));
  } else if(a.type==='pause') state.paused=!state.paused;
  else if(a.type==='profile') {
    me().name=a.name;
    for(const key of colorFields) me()[key]=a[key];
  }
  else if(a.type==='restart') {
    const p=me();
    state=Sim.create();
    Sim.join(state,p.name,p.color,p.secondary,p.circuit,p.panels);
    resetView();
  } else {
    const error=Sim.command(state,id,a);
    if(error) return notice(error);
  }
  sound?.confirm();
  update();
}
function network(role) {
  solo=false;
  $('lan').hidden=false;
  $('actions').hidden=$('connect').hidden=true;
  $('instructions').textContent='Connecting to host...';
  socket=new WebSocket(`ws://${location.host}`);
  socket.onopen=()=>socket.send(JSON.stringify({type:'join',role,token:sessionStorage.getItem(role)}));
  socket.onmessage=({data})=>{
    const packet=JSON.parse(data);
    if(packet.error) {
      if(!state) $('instructions').textContent=packet.error;
      return notice(packet.error);
    }
    if(packet.token) {
      ({id,addresses}=packet);
      sessionStorage.setItem(role,packet.token);
      return;
    }
    const old=new Map(state?.enemies.map(e=>[e.id,e]));
    packet.enemies=packet.enemies.map(([id,x,y,kind,hp,maxHp])=>{
      const prev=old.get(id);
      x/=100;y/=100;
      return {id,x,y,kind,hp,maxHp,dx:prev?prev.x-x:0,dy:prev?prev.y-y:0};
    });
    if(state && (packet.mapSeed!==state.mapSeed || packet.time<state.time || state.over&&!packet.over || packet.lobby&&!state.lobby)) resetView();
    state=packet;
    lastPacket=performance.now();
    consume();
    update();
  };
  socket.onclose=()=>{
    lost=true;
    syncSound();
    notice('Disconnected. Reload to reconnect.');
    $('hint').textContent=$('instructions').textContent=$('connection').textContent='Disconnected. Reload to reconnect.';
  };
}
function show(panel) {
  const el=$(panel);
  el.hidden=false;
  el.style.zIndex=++z;
  if(panel==='dock') $('reopen').hidden=true;
  if(panel==='profile') {
    $('name').value=me().name;
    for(const key of colorFields) $(key+'Hex').value=$(key).value=me()[key];
    $('connection').textContent=host()?`Hosting. Share with your LAN: ${addresses.map(ip=>`${ip}:${location.port||80}`).join(', ') || 'your IP and port'}`:
        `Connected to ${location.host}`;
  }
}
function closePanel(panel) {
  $(panel).hidden=true;
  if(panel==='inspect') selected=null;
  if(panel==='dock') {
    $('reopen').hidden=false;
    cancel();
  }
}
function cancel() {
  placing=null;
  closePanel('inspect');closePanel('outputs');
  highlight();
}
for(const button of document.querySelectorAll('[data-window]')) button.onclick=()=>{
  if(!state) return;
  const panel=button.dataset.window;
  if($(panel).hidden) show(panel); else closePanel(panel);
};
for(const button of document.querySelectorAll('[data-close]')) button.onclick=()=>closePanel(button.dataset.close);
function movePanel(el,x,y) {
  Object.assign(el.style,{transform:'none',bottom:'auto',right:'auto',
    left:Math.max(0,Math.min(innerWidth-el.offsetWidth,x))+'px',
    top:Math.max(0,Math.min(innerHeight-el.offsetHeight,y))+'px'});
}
for(const rail of document.querySelectorAll('.rail')) {
  const el=rail.parentElement;
  rail.onpointerdown=e=>{
    if(e.target.closest('button')) return;
    const rect=el.getBoundingClientRect(), dx=e.clientX-rect.left,dy=e.clientY-rect.top;
    rail.setPointerCapture(e.pointerId);
    el.style.zIndex=++z;
    rail.onpointermove=m=>movePanel(el,m.clientX-dx,m.clientY-dy);
    rail.onlostpointercapture=()=>rail.onpointermove=null;
  };
}
onresize=()=>{
  for(const el of document.querySelectorAll('.panel:not([hidden])')) {
    if(el.style.left) movePanel(el,el.offsetLeft,el.offsetTop);
  }
};
for(const key of colorFields) {
  const picker=$(key),hex=$(key+'Hex');
  picker.oninput=()=>hex.value=picker.value;
  hex.oninput=()=>{
    if(hex.validity.valid) picker.value='#'+hex.value.replace(/^#/,'');
  };
}
function applyProfile() {
  if(!colorFields.every(key=>$(key+'Hex').reportValidity())) return false;
  send({type:'profile',name:$('name').value.trim()||me().name,...Object.fromEntries(colorFields.map(k=>[k,$(k).value]))});
  return true;
}
$('apply').onclick=()=>{
  if(applyProfile()&&!state.lobby) closePanel('profile');
};
$('connect').onsubmit=e=>{
  e.preventDefault();
  const value=$('address').value.trim();
  if(!/^[\w.-]+(:\d{1,5})?$/.test(value)) return notice('Enter an IP or hostname, optionally with a port');
  try {
    const url=new URL('http://'+value+(value.includes(':')?'':':8080'));
    if(url.origin===location.origin) network('guest');
    else location.href=url.href+'#guest';
  }
  catch { notice('Invalid IP address or port'); }
};

function thumbnail(kind,type) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=170;
  const radius=kind==='relay'?40:typeof kind==='number'||kind==='capacitor'?49:58;
  Hardware.begin(170,170,1);
  const light=kind==='core'&&me()?me().secondary:Sim.colors[type]||me()?.secondary||'#ffffff';
  Hardware.draw(kind,me()?.color||'#42ffef',light,'',85,123,radius,0,-.47,0,1,null,0,1,me()?.circuit,null,type,me()?.panels);
  Hardware.finish(canvas.getContext('2d'));
  return canvas;
}
function showTower(kind) {
  const item=Sim.items[kind], stats=Sim.stats(kind);
  $('mapBase').innerHTML=`<div><b>${item.name} &middot; ${item.cost} ${item.type}</b>
    <p>${item.description}</p><em>${stats.damage} damage / ${stats.interval}s &middot; ${stats.range} range
    <br>${stats.shot} E per shot &middot; ${stats.upkeep} E/s upkeep</em></div>`;
  $('mapBase').prepend(thumbnail(kind,item.type));
  const node=(option,path)=>`<div class="mapNode"><small>${path}</small>
    <b>${option.name}</b> <em>${option.cost} tech</em><p>${option.description}</p></div>`;
  $('mapPaths').innerHTML=stats.options.map(option=>{
    const path=option.branch;
    const leaves=Sim.stats(kind,path).options.map(next=>node(next,path+next.branch));
    return `<div>${node(option,path)}<div class="finishers">${leaves.join('')}</div></div>`;
  }).join('');
}
function mapChoices(container,labels,select) {
  const buttons=labels.map((label,i)=>{
    const button=document.createElement('button');
    button.textContent=label;
    button.onclick=()=>{
      for(const other of buttons) other.setAttribute('aria-pressed',other===button);
      select(i);
    };
    return button;
  });
  container.replaceChildren(...buttons);
  buttons[0].click();
}
$('openMap').onclick=()=>{
  const map=$('towerMap');
  if(!$('mapFamilies').childElementCount) mapChoices($('mapFamilies'),families,i=>{
    const type=families[i];
    map.style.setProperty('--accent',Sim.colors[type]);
    const kinds=Object.keys(Sim.items).filter(k=>Sim.items[k].type===type).map(Number);
    mapChoices($('mapTowers'),kinds.map(k=>Sim.items[k].name),j=>showTower(kinds[j]));
  });
  map.showModal();
};
const infrastructure=['relay','capacitor','cpu','wall','transformer'];
function highlight() {
  [...$('cards').children].forEach(b=>{
    b.classList.toggle('active',b.value===String(placing==='wallY'?'wall':placing));
  });
}
function build(kind) {
  cancel();
  placing=kind;
  highlight();
  update();
}
function chooseOutput() {
  cancel();
  $('outputs').querySelector('small').textContent=`${me().type} INPUT / ${Sim.ratio(state,id)}:1`;
  const list=$('outputs').querySelector('.body');
  list.replaceChildren();
  for(const type of families) {
    if(type===me().type||state.buildings.some(b=>b.kind==='transformer'&&b.owner===id&&b.type===type)) continue;
    const b=document.createElement('button');
    b.textContent=type;b.style.color=Sim.colors[type];
    b.onclick=()=>{output=type;build('transformer');};
    list.append(b);
  }
  if(!list.children.length) return notice('All energy types installed');
  show('outputs');
}
function cards(types) {
  const scroll=$('cards').scrollLeft;
  $('cards').replaceChildren();
  for(const k of [...infrastructure,...types.flatMap(t=>[0,1,2].map(i=>families.indexOf(t)*3+i))]) {
    const item=Sim.items[k], b=document.createElement('button');
    b.className='card';b.value=k;
    b.innerHTML=`${item.name}<em style="color:${Sim.colors[item.type||me().type]}">${item.cost} ${item.type||'E'}</em>`;
    b.title=item.description+(item.type?` ${fixed(Sim.stats(k).damage/Sim.stats(k).interval)} DPS / ${item.range} range`:'');
    b.prepend(thumbnail(k));
    b.onclick=()=>k==='transformer'?chooseOutput():k==='wall'&&Sim.isWall(placing)?rotateWall():placing===k?cancel():build(k);
    $('cards').append(b);
  }
  $('cards').scrollLeft=scroll;
  highlight();
}
function details() {
  if(selected===null) return;
  const b=state.buildings.find(o=>o.id===selected);
  if(!b) return closePanel('inspect');
  const key=[b.id,b.path,b.owner,b.type,b.offline,...Object.keys(me().banks)].join('/');
  if(key!==lastDetails) {
    lastDetails=key;
    const item=Sim.items[b.kind], pane=$('details');
    const source=Sim.generators[b.model];
    const description=source?`${source.tier} generator · +${source.output} Generic Energy/s`:item.description;
    pane.innerHTML=`<h2>${source?.name??item.name} ${b.type||item.type||''}</h2><strong id="integrity"></strong><p>${description}</p>`;
    if(typeof b.kind==='number'||b.kind==='capacitor'||b.kind==='transformer') {
      const st=Sim.stats(b.kind,b.path);
      if(b.kind==='transformer') {
        pane.querySelector('p').textContent=`${state.players[b.owner].type} to ${b.type} / ${b.ratio}:1 / up to ${st.throughput} output/s / ${st.capacity} storage`;
      } else if(b.kind==='capacitor') {
        pane.querySelector('p').textContent=`Tier ${b.path.length+1} / 3 · Stores ${st.capacity} additional energy.`;
        if(b.owner===id) for(const energy of [me().type,...Object.keys(me().banks)]) {
          if(energy===b.type) continue;
          const btn=document.createElement('button');
          btn.textContent=`Switch to ${energy}`;
          btn.title='Excess charge will be lost';
          btn.onclick=()=>send({type:'switch',id:b.id,energy});
          pane.append(btn);
        }
      } else pane.innerHTML+=`<div class="row"><strong id="live"></strong><em>Range ${st.range}</em></div>
        <div class="note">${st.damage} damage / ${st.interval}s &middot; ${st.shot} E per shot<br>
        ${st.upkeep} E/s upkeep &middot; Path ${b.path||'Base'}</div><hr>`;
      if(b.owner===id) for(const opt of st.options) {
        const btn=document.createElement('button');
        btn.className='option';
        btn.innerHTML=`<b>${opt.name} &middot; ${opt.cost} tech</b><span class="note">${opt.description}</span>`;
        btn.onclick=()=>send({type:'upgrade',id:b.id,branch:opt.branch});
        pane.append(btn);
      }
    }
    if(b.owner===id && item.cost) {
      const btn=document.createElement('button');
      btn.className='option';
      btn.textContent=b.free||!Sim.bank(me(),item.type)?'Dismantle (no refund)':`Sell +${Math.floor(item.cost*.75)} ${item.type||me().type}`;
      btn.onclick=()=>send({type:'sell',id:b.id});
      pane.append(btn);
    }
  }
  $('inspect').querySelector('small').textContent=state.players[b.owner].name+' / '+b.x+', '+b.y;
  $('integrity').textContent=(b.maxHp?`${Math.ceil(b.hp)} / ${b.maxHp} HP`:b.kind==='core'?`${state.players[b.owner].hp} / 100 HP`:'')+
    (b.offline?' · Restore the power route':'');
  if($('live')) $('live').textContent=fixed(b.dps)+' live DPS';
}
function readable(color) {
  const {r,g,b}=new THREE.Color(color);
  return .2126*r+.7152*g+.0722*b<.24?`color-mix(in srgb,${color} 45%,white)`:color;
}
function home() {
  const cores=state.buildings.filter(b=>b.kind==='core');
  const target=me().hp?cores.find(b=>b.owner===id):cores[0];
  World.center(target||{zoom:.48});
}
function screens(p) {
  const next=state.lobby?'lobby':!p.hp?'dead':p.type?'play':'deploy';
  if(next===phase) return;
  phase=next;
  cancel();
  $('menu').hidden=phase!=='lobby';
  document.body.className=state.lobby?'front':phase;
  $('deploy').hidden=phase!=='deploy';
  $('dock').hidden=phase!=='play';
  $('reopen').hidden=true;
  $('summary').hidden=true;
  if(state.lobby) {
    $('intro').hidden=true;$('lobby').hidden=false;
    $('settings').append($('profile'));
    show('profile');
    closePanel('help');
    $('launch').hidden=!host();
    return;
  }
  closePanel('profile');
  document.body.append($('profile'));
  home();
  if(phase==='deploy') {
    $('cores').replaceChildren();
    for(const type of families) {
      const b=document.createElement('button');
      b.style.color=Sim.colors[type];
      b.textContent=type;
      const first=3*families.indexOf(type);
      b.title=[0,1,2].map(i=>Sim.items[first+i].name).join(' / ');
      b.prepend(thumbnail('core',type));
      b.onclick=()=>{
        coreType=type;
        for(const button of $('cores').children) button.classList.toggle('active',button===b);
      };
      $('cores').append(b);
      if(type===coreType) b.click();
    }
  }
}
function startupHint(p,waiting) {
  const hint=$('hint');
  if(!tutorial.checked||state.running||!p.hp||lost||waiting||(placing!==null&&!Sim.isTower(placing))) {
    delete hint.dataset.step;
    return '';
  }
  if(phase==='deploy') {
    hint.dataset.step='1';
    return 'Choose a core below, then click flat ground inside the ring. Your core determines your first towers.';
  }
  const preview=placing===null?'':`${Sim.items[placing].name} / ${Sim.items[placing].cost} ${Sim.items[placing].type} / `;
  if(!state.buildings.some(b=>b.owner===id&&!b.free&&Sim.isTower(b.kind))) {
    hint.dataset.step='2';
    if(preview) return preview+'Click inside the power outline near your core. Esc cancels.';
    const tower=Sim.items[families.indexOf(p.type)*3].name;
    return `${$('dock').hidden?'Press B to open Build. ':''}Select ${tower} in the build menu and click near your core, inside the power outline.`;
  }
  hint.dataset.step='3';
  return (preview?preview+'Click to place or Esc to stop. ':'Hold Shift to check tower coverage. ')+(host()?'Choose Start wave when ready.':'The host starts the wave.');
}
function update() {
  syncSound();
  const p=me();
  screens(p);
  if(state.lobby) {
    $('players').textContent=state.players.filter(q=>state.online.includes(q.id)).map(q=>q.name+(q.id?'':' (host)')).join('  /  ');
    return;
  }
  if(placing==='transformer'&&p.banks[output]) cancel();
  const types=p.type?[p.type,...Object.keys(p.banks)]:[];
  const available=types.filter(t=>Sim.bank(p,t).energy>0);
  const signature=colorFields.map(k=>p[k]).join('')+available.join();
  if(lastColor!==signature) {
    const style=document.documentElement.style;
    style.setProperty('--primary',p.color);
    style.setProperty('--secondary',p.secondary);
    style.setProperty('--circuit',p.circuit);
    style.setProperty('--accent',readable(p.color));
    lastColor=signature;
    if(phase==='play') cards(available);
  }
  $('pilotName').textContent=p.name;
  $('health').textContent=p.hp+'%';
  $('bar').value=p.hp/100;
  if(phase!=='deploy') $('energy').innerHTML=!p.hp?'SPECTATING':types.map(t=>{
    const pool=Sim.bank(p,t);
    const shots=pool.shotRate??0, net=fixed(pool.income-shots);
    return `<span style="color:${Sim.colors[t]}" title="Net after upkeep, conversion and weapons (${fixed(shots)} E/s firing)">${t} Energy ${fixed(pool.energy)}/${pool.capacity} <em>${net>=0?'+':''}${net}/s</em></span>`;
  }).join('')+`<span>Generic +${p.production-4}/s</span>`;
  $('tech').textContent=Math.floor(p.tech);
  $('slots').textContent=`${p.count||0}/${p.limit||0}`;
  const waiting=state.online&&!state.online.includes(0)&&state.players[0].hp;
  const guidance=startupHint(p,waiting);
  if(phase==='deploy') {
    if(!lost) $('hint').textContent=guidance||`${coreType} Core / Choose a flat tile inside the survey ring`;
    return;
  }
  $('mode').textContent=state.running?`NEXT IN ${Math.ceil(state.nextWave-state.time)}s`:'SURVIVAL';
  $('wave').textContent='WAVE '+String(state.wave||1).padStart(2,'0');
  $('start').textContent=host()?(state.running?'Pause':'Start wave  \u25B6'):(state.running?state.kills+' kills':'Awaiting host');
  $('start').disabled=!host();
  $('speed').disabled=!host();
  $('speed').textContent=`\u23E9 ${state.speed}\u00D7`;
  $('speed').setAttribute('aria-label',`Game speed ${state.speed}x${host()?', click to cycle':', host controlled'}`);
  $('speed').classList.toggle('active',state.speed>1);
  const eliminated=!p.hp&&!watching&&!state.over&&!state.paused;
  $('summary').hidden=!state.over&&!state.paused&&!eliminated;
  $('result').textContent=state.over?'CORE OFFLINE':'SIMULATION SUSPENDED';
  $('title').textContent=state.over?'Grid lost':'Paused';
  $('score').textContent=`Wave ${state.wave} / ${state.kills} kills / ${Math.floor(state.time)} seconds`;
  $('again').hidden=!host();
  $('again').textContent=state.over?'New run':'Resume';
  if(eliminated) {
    $('result').textContent='CORE OFFLINE';
    $('title').textContent='Eliminated';
    $('again').hidden=false;
    $('again').textContent='Watch';
  }
  if(!lost) $('hint').textContent=waiting?'Host disconnected · Waiting for host':
    guidance?guidance:
    placing!==null?`${Sim.items[placing].name} ${placing==='transformer'?output+' '+Sim.ratio(state,id)+':1':''} / ${Sim.items[placing].cost} ${Sim.items[placing].type||p.type} / ${Sim.isWall(placing)?'R to rotate · ':''}Click to place · Esc to cancel`:
    p.energy<2&&state.running?'Low power · Connect more sources':'';
  if(!$('roster').hidden) {
    $('ranking').innerHTML=`<small>${state.kills} KILLS &middot; ${state.enemies.length} ACTIVE</small>`;
    for(const player of state.players) {
      const row=document.createElement('div');
      row.className='row';
      row.style.color=readable(player.color);
      row.textContent=player.name+` / ${player.hp}%`+(state.online&&!state.online.includes(player.id)?' (offline)':'');
      const label=document.createElement('b');
      label.textContent=fixed(player.dps)+' DPS';
      row.append(label);$('ranking').append(row);
    }
    if(p.hp) $('ranking').insertAdjacentHTML('beforeend',`<hr><small>YOUR GRID</small><p>${p.production} E/s supply &middot; ${fixed(p.upkeep)} E/s primary upkeep<br>${p.research} tech/s</p>`);
  }
  details();
}
$('start').onclick=()=>send({type:state.running?'pause':'start'});
$('speed').onclick=()=>send({type:'speed'});
$('again').onclick=()=>{
  if(!state.over&&!state.paused&&!me().hp) { watching=true;home();update(); }
  else send({type:state.over?'restart':'pause'});
};
$('reopen').onclick=()=>show('dock');
$('home').onclick=home;
$('plus').onclick=()=>World.zoom(1.25);
$('minus').onclick=()=>World.zoom(.8);
const field=$('field'), keys=new Set();
let drag;
field.oncontextmenu=e=>e.preventDefault();
field.onpointerdown=e=>{
  if(!state) return;
  if(e.button===2) return cancel();
  field.setPointerCapture(e.pointerId);
  drag={x:e.clientX,y:e.clientY,moved:false};
};
field.onpointermove=e=>{
  cursor=[e.clientX,e.clientY];
  if(!drag) return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(drag.moved||Math.hypot(dx,dy)>4) {
    World.pan(dx,dy);
    drag={x:e.clientX,y:e.clientY,moved:true};
  }
};
field.onpointerleave=()=>cursor=null;
field.onpointercancel=()=>drag=null;
field.onpointerup=e=>{
  const click=drag&&!drag.moved;
  drag=null;
  if(!click) return;
  const [x,y]=World.cell(e.clientX,e.clientY,phase==='deploy'?'core':placing);
  if(phase==='deploy') return send({type:'deploy',energy:coreType,x,y});
  if(placing!==null) return send({type:'build',kind:placing,x,y,energy:output});
  const hit=World.pick(e.clientX,e.clientY)??state.buildings.find(b=>b.x===x&&b.y===y)?.id;
  cancel();
  if(hit!==undefined) {selected=hit;details();show('inspect');}
};
field.onwheel=e=>{e.preventDefault();World.zoom(Math.exp(-e.deltaY*.001),e.clientX,e.clientY);};
function rotateWall() {
  placing=placing==='wall'?'wallY':'wall';
}
onkeydown=e=>{
  const dialog=document.querySelector('dialog[open]');
  if(dialog) {
    if(e.code==='Escape') dialog.close();
    return;
  }
  if(e.target.tagName==='INPUT'||!state||state.lobby) return;
  if(!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&$('summary').hidden) {
    if(e.code==='KeyH') document.querySelector('[data-window="help"]').click();
    if(e.code==='KeyT') {
      tutorial.click();
      notice(tutorial.checked?'Startup tutorial on':'Startup tutorial off');
    }
  }
  if(e.code==='KeyR'&&!e.repeat&&Sim.isWall(placing)) rotateWall();
  if(e.code==='Space') {e.preventDefault();home();}
  if(e.code==='Escape') {
    cancel();
    for(const panel of ['roster','profile','help']) closePanel(panel);
  }
  if(phase==='play'&&e.code==='KeyB'&&!e.repeat) $('dock').hidden?show('dock'):closePanel('dock');
  keys.add(e.code);
};
onkeyup=e=>keys.delete(e.code);
onblur=()=>keys.clear();
const sunset=$('sunset'),sky=sunset.getContext('2d');
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let lastSunset=-Infinity;
function drawSunset(now) {
  const w=innerWidth,h=innerHeight,scale=Math.min(devicePixelRatio,1.5);
  const width=Math.round(w*scale),height=Math.round(h*scale);
  const t=reducedMotion.matches?0:now/1000;
  if(sunset.width!==width||sunset.height!==height) {
    sunset.width=width;sunset.height=height;
    sky.setTransform(scale,0,0,scale,0,0);
  } else if(t===lastSunset||Math.abs(t-lastSunset)<1/30) return;
  lastSunset=t;
  const horizon=h*.63,mid=w/2,r=Math.min(w*.125,h*.19);
  const x=w*.205,y=horizon-Math.max(r*1.18,h*.21)+Math.sin(t*.35)*r*.04;
  const dusk=sky.createLinearGradient(0,0,0,horizon);
  dusk.addColorStop(0,'#040619');
  dusk.addColorStop(.5,'#20104b');
  dusk.addColorStop(.84,'#8f227c');
  dusk.addColorStop(1,'#ff636d');
  sky.fillStyle=dusk;
  sky.fillRect(0,0,w,horizon);
  for(let i=1;i<=180;i++) {
    const size=i%13===0?2:1;
    sky.fillStyle=`rgba(207,233,255,${.55+.35*Math.sin(i+t*1.5)})`;
    sky.fillRect(w*(i*.618034%1),horizon*.84*(i*i*.414214%1),size,size);
  }
  const glow=sky.createRadialGradient(x,y,r*.8,x,y,r*2.35);
  glow.addColorStop(0,'#ff623dbb');
  glow.addColorStop(1,'#ff167000');
  sky.fillStyle=glow;
  sky.fillRect(0,0,w,horizon);
  const sun=sky.createLinearGradient(0,y-r,0,y+r);
  sun.addColorStop(0,'#fff998');
  sun.addColorStop(.44,'#ff9744');
  sun.addColorStop(1,'#ff168c');
  sky.fillStyle=sun;
  sky.save();
  sky.beginPath();
  sky.arc(x,y,r,0,Math.PI*2);
  sky.clip();
  sky.fillRect(x-r,y-r,2*r,r*.78);
  for(let i=0;i<10;i++) sky.fillRect(x-r,y+r*(i*.125-.2),2*r,r*(.112-i*.009));
  sky.restore();

  // Connect successive ridgelines into a triangular wireframe.
  let ridge=[];
  for(let row=0;row<=6;row++) {
    const next=[];
    for(let i=-1;i<=41;i++) {
      const u=(i+.21*Math.sin(i*71)+row*.12)/40;
      const peak=.17+.64*Math.abs(2*u-1)+.2*Math.cos(u*31-1)+.12*Math.sin(i*47);
      const valley=1-.52*Math.exp(-((u-.205)**2)/.009);
      const altitude=peak*valley*(1-row/6)*(.31+.04*Math.sin(i*.7+t*.55+row*.5));
      next.push([w*u,horizon-h*Math.max(0,altitude)]);
    }
    sky.beginPath();
    sky.moveTo(-w*.05,horizon);
    for(const point of next) sky.lineTo(...point);
    sky.lineTo(w*1.05,horizon);
    sky.fillStyle=row?'#100c30':'#29114b';
    sky.fill();
    sky.beginPath();
    next.forEach((point,i)=>{
      if(i) {sky.moveTo(...next[i-1]);sky.lineTo(...point);}
      if(row) {
        sky.moveTo(...ridge[i]);sky.lineTo(...point);
        if(i) sky.lineTo(...ridge[i-1]);
      }
    });
    sky.strokeStyle=row?`hsla(${302-row*18},100%,67%,.62)`:'#ff91db';
    sky.stroke();
    ridge=next;
  }
  const floor=sky.createLinearGradient(0,horizon,0,h);
  floor.addColorStop(0,'#462066');
  floor.addColorStop(.18,'#130f36');
  floor.addColorStop(1,'#040719');
  sky.fillStyle=floor;
  sky.fillRect(0,horizon,w,h-horizon);
  sky.beginPath();
  for(let i=-36;i<=36;i++) {
    sky.moveTo(mid+i*w*.015,horizon);
    sky.lineTo(mid+i*w*.125,h);
  }
  for(let i=0;i<16;i++) {
    const depth=(i+t*.95%1)/16;
    const line=horizon+(h-horizon)*(Math.exp(depth*2.1)-1)/(Math.exp(2.1)-1);
    sky.moveTo(0,line);sky.lineTo(w,line);
  }
  const grid=sky.createLinearGradient(0,horizon,0,h);
  grid.addColorStop(0,'#ff76eb');
  grid.addColorStop(.18,'#3981fa');
  grid.addColorStop(1,'#32faff');
  sky.strokeStyle=grid;
  sky.stroke();
  sky.fillStyle='#ffb6fb';
  sky.fillRect(0,horizon,w,1.5);
}
let prev=performance.now(),elapsed=0,lastUI=0;
function loop(now) {
  if(!$('menu').hidden) drawSunset(now);
  const dt=Math.min(250,now-prev);
  prev=now;
  if(state&&!lost&&!state.lobby) {
    if(solo&&state.running&&!state.over&&!state.paused) {
      elapsed+=dt*state.speed;
      while(elapsed>=50) {
        for(const e of state.enemies) { e.dx=e.x;e.dy=e.y; }
        Sim.tick(state);
        for(const e of state.enemies) {
          e.dx=(e.dx??e.x)-e.x;
          e.dy=(e.dy??e.y)-e.y;
        }
        consume();elapsed-=50;
      }
    }
    if(now-lastUI>150) {update();lastUI=now;}
    const dx=keys.has('KeyA')-keys.has('KeyD'),dy=keys.has('KeyW')-keys.has('KeyS');
    if(dx||dy) World.pan(dx*dt*.65,dy*dt*.65);
    const kind=phase==='deploy'?'core':placing;
    World.draw(state,me(),cursor&&!drag?World.cell(...cursor,kind):null,kind,selected,
      solo?1-elapsed/50:Math.max(0,1-(now-lastPacket)/100),keys.has('ShiftLeft')||keys.has('ShiftRight'),
      kind==='core'?coreType:kind==='transformer'?output:undefined);
  }
  requestAnimationFrame(loop);
}
$('solo').onclick=()=>{
  state=Sim.create();
  Sim.join(state,'Pilot 1','#42ffef');
  update();
};
if(location.protocol==='https:') $('host').hidden=$('join').hidden=true;
$('host').onclick=()=>{
  if(location.protocol!=='file:') return network('host');
  $('lan').hidden=false;$('connect').hidden=$('actions').hidden=true;
  $('instructions').innerHTML='Run <strong>npm start</strong> in the game folder, then <a href="http://localhost:8080/#host">open the host lobby</a>.';
};
$('join').onclick=()=>{
  $('lan').hidden=$('connect').hidden=false;$('actions').hidden=true;
  $('instructions').textContent='Enter the LAN address shown in the host lobby.';
  if(location.protocol!=='file:') $('address').value=location.host;
};
for(const b of [$('back'),...document.querySelectorAll('.exit')]) b.onclick=()=>{
  history.replaceState(null,'',location.pathname+location.search);
  location.reload();
};
$('launch').onclick=()=>{if(applyProfile()) send({type:'launch'});};
if(location.protocol!=='file:'&&['#host','#guest'].includes(location.hash)) network(location.hash.slice(1));
requestAnimationFrame(loop);
