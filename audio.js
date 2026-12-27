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

  function rumble(cutoff,t=ctx.currentTime) {
    const source=ctx.createBufferSource(), filter=ctx.createBiquadFilter();
    source.buffer=noise;
    source.loop=true;
    filter.type='lowpass';
    filter.frequency.value=cutoff;
    source.connect(filter);
    source.start(t,Math.random()*noise.duration);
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
  function burst(hz,end,duration,volume,delay=0) {
    const t=ctx.currentTime+delay, {source,filter}=rumble(hz,t);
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
  function collapse() {
    const pitch=.93+Math.random()*.14;
    burst(4200*pitch,480,.14,.32);
    sweep(104*pitch,36*pitch,.92,.38,'sine');
    burst(560*pitch,75,1.65,1.2);

    const impact=.2+Math.random()*.08;
    sweep(87*pitch,34*pitch,.74,.25,'triangle',impact);
    burst(1150*pitch,95,1.1,.95,impact);
    for(const [delay,weight] of [[.07,1],[.19,.8],[.36,.6],[.63,.4],[.79,.25]]) {
      const at=impact+delay+Math.random()*.06;
      burst(1800+Math.random()*2600,320,.28*weight,.32*weight,at);
    }
  }

  const virusWeight=[1,.82,1.48,.65,1.23,2.1]; // Diamond, Needle, Cell, Fragment, Helix, Eclipse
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

  function zap(pitch,delay) {
    sweep(1560*pitch,190*pitch,.068,.042,'sawtooth',delay);
    sweep(510*pitch,1260*pitch,.038,.022,'square',delay+.026);
  }

  // Indexed by the simulation's tower kind, not the number of targets hit.
  const shots=[
    function gatling(p) {
      sweep(175*p,94,.14,.039,'sine');
      burst(1650,420,.065,.042);
    },
    function railgun(p) {
      sweep(320*p,1480,.085,.036);
      sweep(390*p,82,.23,.06,'sine',.038);
      burst(2300,320,.16,.065);
    },
    function scatter(p) {
      burst(2450*p,470,.15,.092);
      for(const delay of [0,.015,.032]) sweep(185*p,105,.086,.028,'sine',delay);
    },
    function orb(p) {
      sweep(490*p,125,.2,.064);
      sweep(145,62,.27,.093,'sine',.052);
      burst(1450,240,.22,.105);
    },
    function mortar() {
      explosion(.88);
    },
    function flare(p) {
      sweep(245*p,85,.24,.052);
      burst(950,3900,.59,.125);
      burst(3600,520,.18,.07);
    },
    function tesla(p) {
      burst(6400,850,.105,.105);
      zap(p,0);
      sweep(1130*p,280,.052,.026,'sawtooth',.082);
    },
    function fork(p) {
      burst(4800,1250,.16,.077);
      zap(.8*p,0);
      zap(1.18*p,.057);
    },
    function storm(p) {
      burst(2600,130,.42,.17);
      sweep(154*p,48,.57,.17,'sine');
      sweep(82*p,46,.48,.078,'sine',.115);
      sweep(395*p,91,.28,.03,'sawtooth');
    },
    function needle(p) {
      sweep(1640*p,1120,.092,.029,'sine');
      burst(4100,950,.055,.041);
    },
    function frostBomb(p) {
      burst(3700,680,.38,.12);
      sweep(195*p,86,.28,.076,'sine');
      for(const [i,hz] of [920,1460,2180].entries()) {
        sweep(hz*p,hz*p*.96,.29,.026,'sine',.018+i*.032);
      }
    },
    function blizzard(p) {
      burst(750,3200,.81,.11);
      sweep(610*p,830,.63,.014,'sine');
      sweep(617*p,838,.63,.014,'sine');
    },
    laser,
    function lance(p) {
      laser();
      sweep(740*p,185,.19,.043);
      sweep(185,92,.47,.062,'sine',.035);
    },
    function splitter(p) {
      laser();
      for(const [i,hz] of [184,276,368].entries()) {
        sweep(hz*p,hz*1.08,.32,.024,'sine',i*.022);
      }
    },
    function vortex(p) {
      burst(290,1520,.46,.128);
      sweep(76*p,270,.42,.065);
      sweep(264*p,63,.32,.052,'sine',.12);
    },
    function gravity(p) {
      sweep(93*p,42,.82,.104,'sine');
      sweep(99*p,45,.82,.054,'sine');
      burst(440,100,.72,.15);
    },
    function rift(p) {
      sweep(680*p,62,.14,.046,'sawtooth');
      sweep(270*p,49,.19,.071,'sine',.048);
      burst(2950,170,.093,.077);
    }
  ];
  // Bound each layer independently across volleys and catch-up ticks.
  const next={};
  function ready(layer,interval) {
    if(ctx.currentTime<next[layer]) return false;
    next[layer]=ctx.currentTime+interval;
    return true;
  }
  function effects(events) {
    if(silent) return;
    let destroyed=false, attack=false, weight=0;
    for(const e of events) {
      if(e.type==='destroy') destroyed=true;
      else if(e.type==='death') weight=Math.max(weight,virusWeight[e.kind]);
      else if(e.type==='attack') attack=true;
      else if(e.type==='shot') {
        const spacing=Math.min(.25,Sim.stats(e.kind).interval*.45);
        if(ready(e.kind,spacing)) shots[e.kind](.96+Math.random()*.08);
      }
    }
    if(destroyed && ready('heavy',.24)) collapse();
    if(weight && ready(weight===virusWeight[5]?'boss':'fracture',.09)) fracture(weight);
    if(attack && ready('hit',.08)) {
      sweep(156,51,.19,.14);
      burst(1700,210,.13,.17);
    }
  }
  function confirm() {
    if(!silent) sweep(380,760,.12,.055);
  }
  return {sync,effects,confirm,setVolume};
}
