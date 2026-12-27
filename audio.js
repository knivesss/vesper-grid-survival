'use strict';

function createMusicLoop(ctx,theme) {
  // Render eight bars once. Wrap note tails so the delay survives the loop seam.
  const bpm={menu:50,build:60,combat:72}[theme];
  const rate=theme==='combat'?24000:12000, step=rate*60/bpm/4;
  const buffer=ctx.createBuffer(1,8*16*step,rate);
  const track=buffer.getChannelData(0);
  const wave=(hz,t)=>Math.sin(2*Math.PI*hz*t);
  const note=semitones=>73.416*2**(semitones/12);
  function add(at,length,volume,voice) {
    const start=Math.round(at*step), count=Math.round(length*rate);
    for(let i=0;i<count;i++) {
      const fade=Math.min(1,i/72,(count-i)/192);
      track[(start+i)%track.length]+=volume*fade*voice(i/rate);
    }
  }
  const roots=[0,0,-4,-4,-7,-7,-2,-2];
  const melody=[12,19,22,17,15,19,12,10];
  for(let bar=0;bar<roots.length;bar++) {
    const start=bar*16, bass=note(roots[bar]);
    if(theme==='menu') {
      const length=20*step/rate;
      const third=note(roots[bar]+12+(bar<2?3:4));
      add(start,length,.88,t=>wave(.5/length,t)**2*
        (wave(bass,t)+.65*wave(bass*2,t)+.42*wave(third,t)+.35*wave(bass*3+.12,t)));
      const bell=note(melody[bar]+12);
      for(const [offset,level] of [[3,.66],[9,.23]]) {
        add(start+offset,3,level,t=>(wave(bell,t)+.24*wave(bell*2.01,t))*
          (1-Math.exp(-14*t))*Math.exp(-1.55*t));
      }
      continue;
    }
    if(theme==='build') {
      add(start,5,1.25,t=>wave(.1,t)**2*
        (wave(bass,t)+.48*wave(bass*2,t)+.34*wave(bass*3+.18,t)));
      for(const [index,offset] of [1,9].entries()) {
        const hz=note(melody[(bar*2+index)%melody.length]);
        for(let echo=0;echo<3;echo++) {
          add(start+offset+echo*5,1.8,1.1*.44**echo,t=>
            (wave(hz,t)+.23*wave(hz*2,t))*(1-Math.exp(-24*t))*Math.exp(-2.3*t));
        }
      }
      continue;
    }
    for(const beat of [0,4,8,12]) {
      add(start+beat,.42,4,t=>wave(48,t+.055*(1-Math.exp(-32*t)))*Math.exp(-9*t));
      add(start+beat+2,.09,.62,t=>(Math.random()*2-1)*Math.exp(-46*t));
    }
    for(const offset of [2,6,9,14]) {
      const hz=offset===9?bass*2:bass;
      add(start+offset,.38,2.1,t=>(wave(hz,t)+.26*wave(hz*2,t))*Math.exp(-5*t));
    }
    for(const [index,offset] of [1,7,12].entries()) {
      const hz=note(melody[(bar*3+index)%melody.length]);
      for(let echo=0;echo<3;echo++) {
        add(start+offset+echo*3,.66,1.35*.36**echo,t=>
          (wave(hz,t)+.4*wave(hz*3,t)*Math.exp(-18*t))*Math.exp(-6*t));
      }
    }
    if(bar%2) {
      const repeats=bar%4===3?5:3;
      for(let i=0;i<repeats;i++) {
        const hz=note(31-(i%3)*5);
        add(start+14+i*.375,.048,.56*.82**i,t=>Math.sign(wave(hz,t))*Math.exp(-38*t));
      }
    }
  }
  return buffer;
}

function createSoundEngine(ctx,volumes={}) {
  const mix=ctx.createDynamicsCompressor(), master=ctx.createGain();
  mix.threshold.value=-14;
  mix.knee.value=10;
  mix.ratio.value=6;
  mix.attack.value=.003;
  mix.release.value=.18;
  const levels={masterVolume:ctx.createGain(),musicVolume:ctx.createGain(),effectsVolume:ctx.createGain()};
  for(const [channel,value] of Object.entries(volumes)) levels[channel].gain.value=value;
  levels.effectsVolume.connect(mix);
  levels.musicVolume.connect(mix);
  mix.connect(levels.masterVolume).connect(master).connect(ctx.destination);
  function setVolume(channel,value) {
    levels[channel].gain.setTargetAtTime(value,ctx.currentTime,.01);
  }

  const noise=ctx.createBuffer(1,ctx.sampleRate*4,ctx.sampleRate);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;

  function rumble(cutoff) {
    const source=ctx.createBufferSource(), filter=ctx.createBiquadFilter();
    source.buffer=noise;
    source.loop=true;
    filter.type='lowpass';
    filter.frequency.value=cutoff;
    source.connect(filter);
    source.start(ctx.currentTime,Math.random()*noise.duration);
    return {source,filter};
  }

  const bed=ctx.createGain();
  bed.gain.value=0;
  bed.connect(levels.musicVolume);
  function musicLayer(theme) {
    const music=ctx.createBufferSource(), gain=ctx.createGain();
    music.buffer=createMusicLoop(ctx,theme);
    music.loop=true;
    gain.gain.value=0;
    music.connect(gain).connect(bed);
    music.start();
    return gain.gain;
  }
  const layers={menu:musicLayer('menu'),build:musicLayer('build'),combat:musicLayer('combat')};
  const air=rumble(490), breeze=ctx.createOscillator(), depth=ctx.createGain();
  breeze.frequency.value=.073;
  depth.gain.value=260;
  breeze.connect(depth).connect(air.filter.frequency);
  breeze.start();
  const wind=ctx.createGain();
  wind.gain.value=2;
  air.filter.connect(wind).connect(bed);

  let silent=false, ambient=false, currentTrack=null;
  function sync(mute,track) {
    if(silent!==mute) {
      silent=mute;
      master.gain.setTargetAtTime(mute?0:1,ctx.currentTime,.006);
    }
    if(track && track!==currentTrack) {
      currentTrack=track;
      for(const [name,gain] of Object.entries(layers)) {
        gain.setTargetAtTime(track===name?1:0,ctx.currentTime,.48);
      }
    }
    const active=!!track&&!mute;
    if(ambient!==active) {
      ambient=active;
      bed.gain.setTargetAtTime(active ? .014 : 0,ctx.currentTime,active ? .8 : .09);
    }
  }

  function envelope(node,duration,volume,t) {
    const amp=ctx.createGain();
    amp.gain.setValueAtTime(0,t);
    amp.gain.linearRampToValueAtTime(volume,t+.003);
    amp.gain.exponentialRampToValueAtTime(volume*.035,t+duration*.8);
    amp.gain.linearRampToValueAtTime(0,t+duration);
    node.connect(amp).connect(levels.effectsVolume);
  }
  function sweep(hz,end,duration,volume,type='triangle',delay=0) {
    const osc=ctx.createOscillator(), t=ctx.currentTime+delay;
    osc.type=type;
    osc.frequency.setValueAtTime(hz,t);
    osc.frequency.exponentialRampToValueAtTime(end,t+duration*.52);
    envelope(osc,duration,volume,t);
    osc.start(t);
    osc.stop(t+duration);
  }
  function burst(hz,end,duration,volume) {
    const {source,filter}=rumble(hz), t=ctx.currentTime;
    filter.frequency.setValueAtTime(hz,t);
    filter.frequency.exponentialRampToValueAtTime(end,t+duration*.65);
    envelope(filter,duration,volume,t);
    source.stop(t+duration);
  }
  function explosion(size) {
    const pitch=(.93+Math.random()*.14)/Math.sqrt(size);
    burst(6200*pitch,650,.09*size,.23*size);
    burst(790*pitch,85,.94*size,.68*size);
    sweep(124*pitch,42*pitch,.48*size,.24*size,'sine');
  }

  const virusWeight=[1,.82,1.48,.65,1.23,2.1]; // Diamond, Needle, Cell, Fragment, Helix, Singularity
  function fracture(weight) {
    const pitch=(.96+Math.random()*.08)/weight;
    const level=Math.sqrt(weight);
    burst(4800*pitch,1300,.035*weight,.085*level);
    sweep(1330*pitch,1280*pitch,.16*weight,.034*level,'sine',.008);
    sweep(2010*pitch,1780*pitch,.13*weight,.023*level,'sine',.028*weight);
    sweep(1780*pitch,1690*pitch,.043*weight,.014*level,'sine',.081*weight);
    sweep(142*pitch,78*pitch,.23*weight,.085*weight,'sine',.06*weight);
  }

  // Keep the beam phase continuous across rapid hits and simultaneous towers.
  const beam=ctx.createGain();
  beam.gain.value=0;
  beam.connect(levels.effectsVolume);
  for(const [hz,level] of [[92,1],[184,.42],[187,.28],[368,.12]]) {
    const osc=ctx.createOscillator(), partial=ctx.createGain();
    osc.frequency.value=hz;
    partial.gain.value=level;
    osc.connect(partial).connect(beam);
    osc.start();
  }
  function laser() {
    const t=ctx.currentTime;
    beam.gain.cancelScheduledValues(t);
    beam.gain.setTargetAtTime(.042,t,.02);
    beam.gain.setTargetAtTime(0,t+.24,.052);
  }

  const shots={
    Plasma:[530,108,.17], Arc:[960,180,.075],
    Cryo:[410,820,.14], Void:[165,48,.23]
  };
  // Bound each layer independently across volleys and catch-up ticks.
  const next={};
  function ready(layer,interval) {
    if(ctx.currentTime<next[layer]) return false;
    next[layer]=ctx.currentTime+interval;
    return true;
  }
  function effects(events) {
    if(silent) return;
    let family, firingLaser=false, attack=false, size=0, weight=0;
    for(const e of events) {
      if(e.type==='destroy') size=1.45;
      else if(e.type==='death') weight=Math.max(weight,virusWeight[e.kind]);
      else if(e.type==='attack') attack=true;
      else if(e.type==='shot') {
        const type=Sim.items[e.kind].type;
        if(type==='Laser') firingLaser=true;
        else family??=type;
        if(e.blast) size=Math.max(size,.85);
      }
    }
    if(size && ready(size>1?'heavy':'blast',size>1 ? .24 : .1)) explosion(size);
    if(weight && ready(weight===virusWeight[5]?'boss':'fracture',.09)) fracture(weight);
    if(attack && ready('hit',.08)) {
      sweep(156,51,.19,.14);
      burst(1700,210,.13,.17);
    }
    if(firingLaser) laser();
    if(family && ready('shot',.045)) {
      const pitch=.94+Math.random()*.12;
      if(family==='Kinetic') {
        sweep(175*pitch,94,.14,.039,'sine');
        burst(1650,420,.065,.042);
      } else {
        const [hz,end,duration]=shots[family];
        sweep(hz*pitch,end,duration,.055);
        if(family==='Arc') burst(3800,580,.06,.1);
      }
    }
  }
  function confirm() {
    if(!silent) sweep(380,760,.12,.055);
  }
  return {sync,effects,confirm,setVolume};
}
