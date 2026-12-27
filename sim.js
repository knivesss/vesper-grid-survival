'use strict';

var Sim = (() => {
  const DT = 1 / 20;
  const items = {
    core: { name: 'Core', description: 'Refines generic power into your primary energy.', cost: 0, range: 5 },
    transformer: { name: 'Transformer', description: 'Converts core energy into a second type.', cost: 80, range: 5 },
    source: { name: 'Source', description: 'Supplies energy when connected.', cost: 0, range: 0 },
    tech: { name: 'Tech', description: 'Generates 1 tech per second when connected.', cost: 0, range: 0 },
    relay: { name: 'Relay', description: 'Extends your grid and connects nearby resources.', cost: 60, range: 5 },
    cpu: { name: 'CPU', description: 'Supports 8 additional towers.', cost: 85, range: 0, vision: 3 },
    capacitor: { name: 'Capacitor', description: 'Stores 300 additional energy.', cost: 55, range: 0, vision: 2 },
    wall: { name: 'Wall', description: 'One-tile barrier. Press R to rotate. Trapped viruses can break through.', cost: 25, range: 0 }
  };
  items.wallY = items.wall;
  const isWall = kind => kind === 'wall' || kind === 'wallY';
  const families = ['Kinetic','Plasma','Arc','Cryo','Laser','Void'];
  const colors = {Kinetic:'#ffb74e', Plasma:'#ff629b', Arc:'#70aaff', Cryo:'#85faff', Laser:'#ff5555', Void:'#ba84ff'};
  const survey = 16;
  const placementScale = kind => kind === 'core' ? 1 : kind === 'capacitor' ? 4 : 2;
  function footprint(kind) {
    if (kind === 'wall') return [.5, .1];
    if (kind === 'wallY') return [.1, .5];
    const half = kind === 'core' ? .4 : typeof kind === 'number' || kind === 'relay' ? .17 : kind === 'capacitor' ? .1 : .25;
    return [half, half];
  }

  // Damage is per victim. Blast and chain damage do not consume additional energy.
  const towers = [
    ['Gatling', 'Rapid, economical single-target fire.', 55, 4.5, 4, .15, .3],
    ['Railgun', 'Pierces every enemy in a narrow line.', 120, 7, 52, 1.65, 5],
    ['Scatter', 'Shreds a wide cone at short range.', 85, 3.4, 18, .65, 1.6],
    ['Orb', 'Detonates in a small plasma burst.', 80, 4.8, 16, .75, 1.8, { blast: 1.2 }],
    ['Mortar', 'Long-range bombardment with a large blast.', 155, 8, 52, 2.6, 9, { blast: 2.4 }],
    ['Flare', 'Ignites a cluster for extra damage over two seconds.', 105, 5, 15, 1.1, 3, { blast: 1.6, burn: 1.6 }],
    ['Tesla', 'Lightning jumps to three more nearby enemies.', 110, 4.5, 15, .75, 2.2, { jumps: 3 }],
    ['Fork', 'Strikes two targets and chains from each.', 140, 5, 19, 1.1, 3.6, { jumps: 2, targets: 2 }],
    ['Storm', 'Pulses across every enemy in range.', 165, 3.8, 18, 1.15, 4.6, { pulse: true }],
    ['Needle', 'Fast darts slow a target by 50%.', 65, 5.5, 7, .35, .7, { slow: .5 }],
    ['Frost Bomb', 'Slows a cluster by 45%.', 115, 5.5, 18, 1.35, 3.6, { blast: 2, slow: .45 }],
    ['Blizzard', 'Continuously chills all nearby enemies.', 150, 3.6, 5, .55, 2, { pulse: true, slow: .35 }],
    ['Prism', 'Focused beam ramps up to triple damage on one target.', 95, 5, 5, .2, .6],
    ['Lance', 'Snipes the strongest target at extreme range.', 160, 9, 104, 1.85, 7],
    ['Splitter', 'Fires three independent beams at once.', 135, 5.5, 12, .55, 1.8, { targets: 3 }],
    ['Vortex', 'Shreds a cluster, dealing bonus damage based on current health.', 155, 5, 14, .9, 3.4, { blast: 1.7 }],
    ['Gravity', 'Pins enemies in a broad field with a 70% slow.', 145, 5.5, 9, 1.5, 4, { blast: 2.5, slow: .7 }],
    ['Rift', 'Executes wounded enemies below 25% health.', 175, 6, 34, .7, 3]
  ];

  const finishers = [
    [['Sabot', 'Double damage against targets above half health.', { opener: 2 }],
     ['Twin feed', 'Fire at two enemies simultaneously.', { targets: 2 }]],
    [['Broadside', 'Pierce a two-tile-wide corridor.', { width: 1 }],
     ['Shock rail', 'Every pierced enemy is slowed by 55%.', { slow: .55 }]],
    [['Point blank', 'Triple damage within two tiles.', { close: 3 }],
     ['Flak ring', 'Fire in all directions at once.', { pulse: true }]],
    [['Supernova', 'Double the plasma blast radius.', { blast: 2.4 }],
     ['Binary star', 'Launch two explosive orbs per volley.', { targets: 2 }]],
    [['Bunker buster', 'Triple damage in the inner blast.', { center: 3 }],
     ['Crater', 'Leave each blast victim 60% slower.', { slow: .6 }]],
    [['White heat', 'Burn for four times the impact damage.', { burn: 4 }],
     ['Firefront', 'Spread fire over a three-tile radius.', { blast: 3 }]],
    [['Lightning rod', 'Chain up to nine strikes per bolt.', { jumps: 8 }],
     ['Long arc', 'Lightning can jump five tiles between enemies.', { reach: 5 }]],
    [['Trident', 'Launch a third independent chain.', { targets: 3 }],
     ['Feedback', 'Chained hits deal 75% more damage.', { rebound: 1.75 }]],
    [['Overcharge', 'Each additional enemy adds 15% damage, up to double.', { crowd: .15 }],
     ['Static field', 'Slow the entire storm by 35%.', { slow: .35 }]],
    [['Permafrost', 'Freeze each victim in place for one second.', { slow: 1, chill: 20 }],
     ['Ice shards', 'Ricochet to two nearby targets.', { jumps: 2 }]],
    [['Shatter', 'Triple damage to already chilled enemies.', { shatter: 3 }],
     ['Cold snap', 'Slow by 75% for two seconds.', { slow: .75, chill: 40 }]],
    [['Hailstorm', 'Double damage and extend chill to three seconds.', { chill: 60, hail: true }],
     ['Polar night', 'Increase the field slow to 60%.', { slow: .6 }]],
    [['Critical focus', 'Ramp to six times damage at twice the rate.', { focus: 6, ramp: .5 }],
     ['Hot start', 'Begin every new lock at double damage.', { lock: 2 }]],
    [['Titan slayer', 'Add 12% of maximum health, capped at triple damage.', { titan: .12 }],
     ['Crossfire', 'Snipe the two strongest enemies at once.', { targets: 2 }]],
    [['Kaleidoscope', 'Split into six independent beams.', { targets: 6 }],
     ['Refraction', 'Each beam bounces to another enemy.', { jumps: 1 }]],
    [['Event horizon', 'Drain 16% of current health, capped at five times base damage.', { drain: .16, cap: 5 }],
     ['Accretion disk', 'Drain every enemy within tower range.', { pulse: true, blast: 0 }]],
    [['Singularity', 'Hold a cluster at 10% speed for two seconds.', { slow: .9, chill: 40 }],
     ['Tidal force', 'Expand the slowing field to four tiles.', { blast: 4 }]],
    [['Oblivion', 'Execute below 45% health.', { execute: .45 }],
     ['Chain rupture', 'Jump to two more enemies, checking each for execution.', { jumps: 2 }]]
  ];
  const upgrades = {
    A: ['Overdrive', '+60% damage per hit.', 12],
    B: ['Calibration', '+30% range and 20% shorter firing interval.', 12],
    AA: ['Heavy', '+30% damage. ', 28],
    AB: ['Afterburn', 'Add 100% damage as burn over two seconds.', 24],
    BA: ['Stasis', 'Slow targets by 40% of their remaining speed.', 24],
    BB: ['Rapid', '25% shorter interval. ', 28]
  };
  const catalog = towers.map(([name, description, cost, range, damage, interval, shot, extra], kind) => {
    items[kind] = { name, description, cost, range, type: families[Math.floor(kind/3)] };
    const paths = {};
    for (const path of ['', ...Object.keys(upgrades)]) {
      const st = { range, damage, interval, shot, targets: 1, ...extra };
      if (path[0] === 'A') st.damage *= 1.6;
      if (path[0] === 'B') { st.range *= 1.3; st.interval *= .8; }
      if (path === 'AA') st.damage *= 1.3;
      if (path === 'AB') st.burn = (st.burn || 0) + 1;
      if (path === 'BA') st.slow = 1 - (1 - (st.slow || 0)) * .6;
      if (path === 'BB') st.interval *= .75;
      if (path === 'AA' || path === 'BB') {
        Object.assign(st, finishers[kind][path === 'AA' ? 0 : 1][2]);
        if (st.hail) st.damage *= 2;
      }
      st.damage = +st.damage.toFixed(2);
      st.interval = +st.interval.toFixed(3);
      st.shot = +st.shot.toFixed(3);
      st.range = +st.range.toFixed(2);
      st.upkeep = +(.12 * st.shot / st.interval).toFixed(2);
      st.options = path.length === 2 ? [] : ['A', 'B'].map(branch => {
        const next = path + branch;
        const [name, description, cost] = upgrades[next];
        const special = next === 'AA' ? finishers[kind][0] : next === 'BB' ? finishers[kind][1] : null;
        return { branch, name: special ? special[0] : name, description: description + (special ? special[1] : ''), cost };
      });
      paths[path] = st;
    }
    return paths;
  });
  const storage = {
    '': { capacity: 300, options: [{ branch: 'A', name: 'Capacity II', description: 'Increase storage to 600 energy without expanding the footprint.', cost: 12 }] },
    A: { capacity: 600, options: [{ branch: 'A', name: 'Capacity III', description: 'Increase storage to 900 energy without expanding the footprint.', cost: 24 }] },
    AA: { capacity: 900, options: [] }
  };
  const converters = Object.fromEntries(Object.keys(storage).map((path,i) => [path, {
    capacity: 200*(i+1), throughput: 4*(i+1),
    options: storage[path].options.map(o=>({...o,name:`Transformer ${i+2}`,description:`Store ${200*(i+2)} and convert up to ${4*(i+2)} output/s at the same ratio.`}))
  }]));
  const stats = (kind, path = '') => (kind === 'transformer' ? converters : kind === 'capacitor' ? storage : catalog[kind])[path];
  const isTower = k => Number.isInteger(k) && k >= 0 && k < towers.length;
  const sq = (x, y) => x * x + y * y;
  const dist = (a, b) => sq(a.x - b.x, a.y - b.y);
  function hash(x, y, seed = 0) {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
    n = Math.imul(n ^ n >>> 13, 1274126177);
    return (n ^ n >>> 16) >>> 0;
  }
  function terrainNoise(x,y,salt) {
    const i=Math.floor(x), j=Math.floor(y), dx=x-i, dy=y-j;
    const u=dx*dx*(3-2*dx), v=dy*dy*(3-2*dy);
    const a=hash(i+salt,j-salt), b=hash(i+1+salt,j-salt);
    const c=hash(i+salt,j+1-salt), d=hash(i+1+salt,j+1-salt);
    return ((a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v)/0x100000000;
  }
  const mountainRelief=(x,y,seed=0)=>.65*terrainNoise(x/3.8,y/3.8,839+seed)+.35*terrainNoise(x/1.8,y/1.8,937+seed);
  const sectorSize=40, sectorOffset=17, gapsBySector=new Map();
  function sectorEdge(index,salt,seed) {
    return index*sectorSize+sectorOffset+hash(index,salt,seed)%13-6;
  }
  function startingGap(x,y,mapSeed) {
    const cx=Math.floor(x/10), cy=Math.floor(y/10), seed=hash(cx,cy,mapSeed);
    const u=x-cx*10, v=y-cy*10;
    if(u===0||v===0||u===9||v===9) return false;
    const major=2+(seed>>>5)%3, minor=1.5+(seed>>>9)%2;
    return sq((u-4-(seed&1))/(seed&4?major:minor),(v-4-(seed>>1&1))/(seed&4?minor:major))<=1;
  }
  function gapSector(sx,sy,seed) {
    const key=`${seed}:${sx},${sy}`;
    const cached=gapsBySector.get(key);
    if(cached) return cached;
    const x0=sectorEdge(sx,487,seed), y0=sectorEdge(sy,613,seed);
    const width=sectorEdge(sx+1,487,seed)-x0, height=sectorEdge(sy+1,613,seed)-y0;
    const gaps=new Uint8Array(width*height);
    for(let x=1;x<width-1;x++) for(let y=1;y<height-1;y++) {
      const a=x0+x,b=y0+y;
      const distance=sq(a,b);
      if(distance<=36) continue;
      if(distance<=144) {
        gaps[x*height+y]=+startingGap(a,b,seed);
        continue;
      }
      const region=terrainNoise(a/56,b/56,151+seed);
      const basin=terrainNoise(a/18,b/18,263+seed);
      const pits=terrainNoise(a/6,b/6,313+seed);
      const rough=terrainNoise(a/2.4,b/2.4,389+seed);
      const density=.22*region+.44*basin+.25*pits+.09*rough;
      if(density>.602) gaps[x*height+y]=1;
    }
    // Connected sector rims preserve routes without putting a road on every render-chunk edge.
    const queue=[0];
    gaps[0]=2;
    for(let i=0;i<queue.length;i++) {
      const cell=queue[i], x=Math.floor(cell/height), y=cell%height;
      for(const next of [x>0?cell-height:-1,x<width-1?cell+height:-1,y>0?cell-1:-1,y<height-1?cell+1:-1]) {
        if(next<0||gaps[next]) continue;
        gaps[next]=2; queue.push(next);
      }
    }
    for(let i=0;i<gaps.length;i++) {
      if(gaps[i]===2) gaps[i]=0;
      else {
        const x=x0+Math.floor(i/height), y=y0+i%height;
        gaps[i]=sq(x,y)>81&&terrainNoise(x/17,y/17,727+seed)>.46?2:1;
      }
    }
    const sector={x0,y0,height,gaps};
    if(gapsBySector.size>=128) gapsBySector.delete(gapsBySector.keys().next().value);
    gapsBySector.set(key,sector);
    return sector;
  }
  function terrainBarrier(x,y,seed) {
    const sx=Math.floor((x-sectorOffset+6)/sectorSize), sy=Math.floor((y-sectorOffset+6)/sectorSize);
    const {x0,y0,height,gaps}=gapSector(sx-(x<sectorEdge(sx,487,seed)),sy-(y<sectorEdge(sy,613,seed)),seed);
    return gaps[(x-x0)*height+y-y0];
  }

  const generators = {
    rotor: { name: 'Micro turbine', size: .4, tier: 'Small', output: 3 },
    coil: { name: 'Induction coil', size: .6, tier: 'Medium', output: 6 },
    twin: { name: 'Twin dynamo', size: .6, tier: 'Medium', output: 6 },
    fusion: { name: 'Fusion chamber', size: .9, tier: 'Large', output: 12 },
    nexus: { name: 'Solar nexus', size: 2, tier: 'Rare 2x2', output: 30 }
  };
  function baseTile(x, y, seed) {
    if (x === -4 && y === 0) return 'source';
    if (sq(x, y) <= 25) return 'flat';
    if (Math.abs(x) === 6 && !y) return 'source';
    if (!x && Math.abs(y) === 6) return 'tech';
    const barrier=terrainBarrier(x,y,seed);
    if(barrier) return barrier===2?'mountain':'void';
    const roll = hash(x, y, seed) % 79;
    return roll < 2 ? 'source' : roll === 2 ? 'tech' : 'flat';
  }
  // Aligned lots cannot overlap. Leave the starting area and chunk rims alone.
  function nexusLot(x,y,seed) {
    const i=Math.floor(x/2)*2, j=Math.floor(y/2)*2;
    if (sq(i,j)<100 || i%10===0 || j%10===0 || (i+2)%10===0 || (j+2)%10===0) return false;
    if (hash(i+113,j-71,seed)%90) return false;
    return baseTile(i,j,seed)==='flat' && baseTile(i+1,j,seed)==='flat' &&
      baseTile(i,j+1,seed)==='flat' && baseTile(i+1,j+1,seed)==='flat';
  }
  function tile(x,y,seed=0) {
    return nexusLot(x,y,seed) ? 'source' : baseTile(x,y,seed);
  }
  // Only the northwest tile emits a deposit; its center owns the power link.
  function deposit(x,y,kind,seed=0) {
    if (kind==='tech') return {x,y,kind};
    if (kind!=='source') return null;
    if (nexusLot(x,y,seed)) return x%2 || y%2 ? null : {x:x+.5,y:y+.5,kind,model:'nexus',size:generators.nexus.size};
    const roll=hash(x+31,y-17,seed)%100;
    const model=x===-4 && y===0 ? 'coil' : x===6 && y===0 ? 'twin' :
      roll<38 ? 'rotor' : roll<62 ? 'coil' : roll<86 ? 'twin' : 'fusion';
    return {x,y,kind,model,size:generators[model].size};
  }

  function building(id, kind, x, y, owner, parent) {
    const b = { id, kind, x, y, owner, parent, path: '', dps: 0, cooldown: 0 };
    if (items[kind].cost) b.hp = b.maxHp = isWall(kind) ? 320 : isTower(kind) ? 110 : 140;
    return b;
  }
  function create(mapSeed = Math.floor(Math.random() * 4294967296)) {
    return {
      mapSeed, players: [], buildings: [],
      enemies: [], effects: [], wave: 0, nextWave: 0, time: 0, frame: 0,
      kills: 0, running: false, over: false, nextId: 0, speed: 1
    };
  }

  const bank = (p,type) => type && type!==p.type ? p.banks[type] : p;
  function ratio(s,id) {
    let rate=2;
    while(s.buildings.some(b=>b.owner===id && b.kind==='transformer' && b.ratio===rate)) rate*=2;
    return rate;
  }
  function economy(s, p) {
    if(!p.type || !p.hp) return;
    Object.assign(p,{production:4,research:.25,capacity:400,limit:12,count:0,upkeep:0});
    const previous=p.banks;
    p.banks={};
    for(const b of s.buildings) {
      if(b.owner!==p.id || b.kind!=='transformer' || b.offline) continue;
      const {capacity,throughput}=stats(b.kind,b.path);
      p.banks[b.type]={energy:previous[b.type]?.energy??0,shotRate:previous[b.type]?.shotRate??0,capacity,throughput,ratio:b.ratio,upkeep:0,income:0};
    }
    for (const b of s.buildings) {
      if (b.offline || b.owner !== p.id) continue;
      if (b.kind === 'source') p.production += generators[b.model].output;
      if (b.kind === 'tech') p.research++;
      if (b.kind === 'capacitor') bank(p,b.type).capacity += stats(b.kind, b.path).capacity;
      if (b.kind === 'cpu') p.limit += 8;
      if (isTower(b.kind)) { p.count++; bank(p,items[b.kind].type).upkeep += stats(b.kind, b.path).upkeep; }
    }
    p.income=+(p.production-p.upkeep).toFixed(2);
    for(const pool of [p,...Object.values(p.banks)]) pool.energy=Math.min(pool.energy,pool.capacity);
  }

  function charge(p) {
    const pools=Object.values(p.banks);
    // One-second exponential average of actual weapon expenditure for the HUD.
    for(const pool of [p,...pools]) pool.shotRate*=1-DT;
    const supply=p.production-p.upkeep;
    const requests=pools.map(b=>Math.min(b.throughput,(b.capacity-b.energy)/DT+b.upkeep)*b.ratio);
    const demand=requests.reduce((a,b)=>a+b,0);
    // Share input proportionally and reserve half of ongoing generation for the primary grid.
    const available=Math.max(0,(p.energy-60)/DT+Math.max(0,supply)*.5);
    const scale=demand?Math.min(1,available/demand):0;
    p.income=supply-demand*scale;
    p.energy=Math.max(0,Math.min(p.capacity,p.energy+p.income*DT));
    pools.forEach((b,i)=>{
      b.income=requests[i]*scale/b.ratio-b.upkeep;
      b.energy=Math.max(0,Math.min(b.capacity,b.energy+b.income*DT));
    });
  }

  function join(s, name, color, secondary = '#ffffff', circuit = color, panels='#414851') {
    const p = { id: s.players.length, name, color, secondary, circuit, panels, hp:100, energy:300, shotRate:0, banks:{}, tech:0, dps:0 };
    s.players.push(p);
    return p;
  }
  function deploy(s,p,x,y,type) {
    p.type=type;
    const core=building(s.nextId++,'core',x,y,p.id,null);
    core.type=type;
    s.buildings.push(core);
    connect(s,core);
    const spots = [[-2, 1], [2, 1], [1, -2], [-1, -2], [0, 3], [3, 0]];
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
      if (sq(i,j) <= 25) spots.push([i,j]);
    }
    const spot = spots.map(([i,j])=>[x+i,y+j]).find(([a,b])=>tile(a,b,s.mapSeed)==='flat'&&!occupied(s,0,a,b));
    if (spot) {
      const b = building(s.nextId++, families.indexOf(type)*3, ...spot, p.id, core.id);
      b.free = true;
      s.buildings.push(b);
      flows.delete(s);
    }
    economy(s, p);
    return '';
  }

  function supply(buildings, id, x, y) {
    return buildings.find(b => !b.offline && b.owner===id && (b.kind === 'core' || b.kind === 'relay') &&
      sq(x - b.x, y - b.y) <= items[b.kind].range ** 2);
  }
  const body = .125, terrainMargin = .16;
  function occupied(s, kind, x, y) {
    const [w,h] = footprint(kind);
    for (const b of s.buildings) {
      const [bw,bh] = footprint(b.kind);
      if (Math.abs(b.x-x) < w+bw && Math.abs(b.y-y) < h+bh) return 'Space occupied';
    }
    if (s.enemies?.some(e => e.hp > 0 && Math.abs(e.x-x) < w+body && Math.abs(e.y-y) < h+body)) return 'Enemy in the way';
    return '';
  }
  function check(s, id, kind, x, y) {
    const p = s.players[id];
    if (!Number.isInteger(id) || !p) return 'Unknown player';
    if (s.over) return 'Game over';
    if (!p.hp) return 'Core offline';
    if (!isTower(kind) && !isWall(kind) && !['core','transformer','relay', 'cpu', 'capacitor'].includes(kind)) return 'Invalid building';
    const scale = placementScale(kind);
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isSafeInteger(x*scale) || !Number.isSafeInteger(y*scale)) return 'Invalid tile';
    if(kind==='core') {
      if(p.type || s.running) return 'Already deployed';
      if(sq(x,y)>survey**2) return 'Outside survey area';
    } else if(!p.type) return 'Deploy your core first';
    const [w,h] = footprint(kind);
    const [left,right,top,bottom] = kind === 'capacitor'
      ? [Math.round(x-w), Math.round(x+w), Math.round(y-h), Math.round(y+h)]
      : [Math.floor(x), Math.ceil(x), Math.floor(y), Math.ceil(y)];
    for (let i=left;i<=right;i++) for (let j=top;j<=bottom;j++) {
      if (tile(i,j,s.mapSeed) !== 'flat') return 'Requires flat ground';
    }
    const obstruction = occupied(s, kind, x, y);
    if (obstruction) return obstruction;
    if(kind==='core') return '';
    if (!supply(s.buildings, id, x, y)) return 'Outside your power grid';
    if (isTower(kind) && p.count >= p.limit) return 'Build a CPU for more towers';
    const type=items[kind].type||p.type;
    if (!bank(p,type) || bank(p,type).energy < items[kind].cost) return `Not enough ${type} energy`;
    if(type!==p.type && !feed(s.buildings,p,type,{x,y})) return `Extend ${type} power with relays`;
    return '';
  }
  function connect(s, relay) {
    const r = items.relay.range;
    for (let x = Math.floor(relay.x - r); x <= relay.x + r; x++) for (let y = Math.floor(relay.y - r); y <= relay.y + r; y++) {
      const node=deposit(x,y,tile(x,y,s.mapSeed),s.mapSeed);
      if (!node || dist(node,relay)>r*r || s.buildings.some(b=>b.x===node.x && b.y===node.y)) continue;
      s.buildings.push({...building(s.nextId++,node.kind,node.x,node.y,relay.owner,relay.id),...node});
    }
  }

  function feed(buildings,p,type,target) {
    const root=buildings.find(b=>b.owner===p.id && b.kind==='transformer' && b.type===type && !b.offline);
    if(!root) return;
    const paths=new Map([[root,[root.id]]]);
    for(const [node,path] of paths) {
      if(dist(node,target)<=25) return path;
      for(const b of buildings) {
        if(b.owner===p.id && b.kind==='relay' && !b.offline && !paths.has(b) && dist(node,b)<=25)
          paths.set(b,[...path,b.id]);
      }
    }
  }
  function rewire(s, owner, sale) {
    // Resolve the whole reachable network before committing a voluntary sale.
    const remaining = s.buildings.filter(b => b !== sale);
    const grid = remaining.filter(b=>b.kind==='core' && b.owner===owner);
    const parents = new Map();
    const owned = remaining.filter(b => b.owner === owner && b.kind !== 'core');
    for (const source of grid) {
      for (const b of owned) {
        if (parents.has(b) || dist(b, source) > items[source.kind].range ** 2) continue;
        parents.set(b, source.id);
        if (b.kind === 'relay') grid.push(b);
      }
    }
    const network=[...parents.keys()].filter(b=>b.kind==='relay'||b.kind==='transformer').map(b=>({...b,offline:false}));
    const feeds=new Map(), p=s.players[owner];
    for(const b of owned) {
      const type=items[b.kind].type || (b.kind==='capacitor' && b.type);
      if(!type || type===p.type) continue;
      const path=feed(network,p,type,b);
      if(!path) parents.delete(b);
      else if(parents.has(b)) {
        parents.set(b,path.at(-1));
        feeds.set(b,path);
      }
    }
    const lost = owned.filter(b => !parents.has(b));
    if (sale && lost.some(b => items[b.kind].cost && !b.offline)) return 'Remove dependent buildings first';
    const restored = [];
    for (const [b, parent] of parents) {
      if (b.offline && b.kind === 'relay') restored.push(b);
      b.parent = parent;
      if(feeds.has(b)) b.feed=feeds.get(b);
      else delete b.feed;
      delete b.offline;
    }
    s.buildings = remaining.filter(b => b.owner !== owner || b.kind === 'core' || items[b.kind].cost || parents.has(b));
    for (const b of lost) {
      if (items[b.kind].cost) {
        b.offline = true;
        b.parent = null;
        delete b.feed;
        b.dps = 0;
        delete b.aimX;
        delete b.aimY;
      }
    }
    for (const b of lost) {
      if (items[b.kind].cost) continue;
      const next = s.buildings.find(r => !r.offline && (r.kind === 'relay'||r.kind==='core') && dist(r, b) <= items.relay.range ** 2);
      if (!next) continue;
      b.owner = next.owner;
      b.parent = next.id;
      s.buildings.push(b);
      economy(s, s.players[next.owner]);
    }
    for (const relay of restored) connect(s, relay);
    return '';
  }

  function command(s, id, action) {
    const p = s.players[id];
    if (!Number.isInteger(id) || !p) return 'Unknown player';
    if (s.over) return 'Game over';
    if (!action) return 'Invalid command';
    const { type, kind, x, y, branch, energy } = action;
    if (type === 'speed') {
      if (id !== 0) return 'Only the host can change speed';
      s.speed = s.speed === 8 ? 1 : s.speed * 2;
      return '';
    }
    if(!p.hp) return 'Core offline';
    if (type === 'start') {
      if (s.running) return 'Already running';
      if(s.players.some(q=>!q.type && q.hp)) return 'Waiting for core placement';
      s.running = true;
      wave(s);
      return '';
    }
    if(type==='deploy') {
      if(!families.includes(energy)) return 'Choose a core type';
      return check(s,id,'core',x,y)||deploy(s,p,x,y,energy);
    }
    if (type === 'build') {
      const error = check(s,id,kind,x,y);
      if (error) return error;
      if(kind==='core') return 'Choose a core type';
      if(kind==='transformer' && (!families.includes(energy)||energy===p.type||
        s.buildings.some(b=>b.owner===id&&b.kind===kind&&b.type===energy))) return 'Choose an unused output type';
      const b = building(s.nextId++, kind, x, y, id, supply(s.buildings, id, x, y).id);
      if(kind==='transformer') Object.assign(b,{type:energy,ratio:ratio(s,id)});
      if(kind==='capacitor') b.type=p.type;
      bank(p,items[kind].type).energy -= items[kind].cost;
      s.buildings.push(b);
      if (kind === 'relay') connect(s,b);
      const secondary=isTower(kind)&&items[kind].type!==p.type;
      const extendsNetwork=kind==='relay'||kind==='transformer';
      if(secondary || (extendsNetwork && s.buildings.some(r=>r.owner===id && (r.offline||r.feed)))) rewire(s,id);
      flows.delete(s);
    } else {
      const b = s.buildings.find(b => b.id === action.id);
      if (!b || b.owner !== id || !items[b.kind].cost) return 'Select one of your buildings';
      if(type==='switch') {
        if(b.kind!=='capacitor'||!families.includes(energy)||!bank(p,energy)) return 'Choose an available energy type';
        if(energy!==p.type&&!feed(s.buildings,p,energy,b)) return 'Extend transformer range with relays';
        b.type=energy;
        rewire(s,id);
      } else if (type === 'upgrade') {
        if (!isTower(b.kind) && b.kind !== 'capacitor' && b.kind!=='transformer') return 'Cannot upgrade this structure';
        const option = stats(b.kind, b.path).options.find(o => o.branch === branch);
        if (!option) return 'Invalid upgrade';
        if (p.tech < option.cost) return 'Not enough tech';
        p.tech -= option.cost;
        b.path += branch;
      } else if (type === 'sell') {
        if (!b.offline && b.kind === 'cpu' && p.count > p.limit - 8) return 'Remove excess towers first';
        if (b.kind === 'relay'||b.kind==='transformer') {
          const error = rewire(s, id, b);
          if (error) return error;
        } else s.buildings.splice(s.buildings.indexOf(b), 1);
        const pool=bank(p,items[b.kind].type);
        if (!b.free && pool) pool.energy += Math.floor(items[b.kind].cost * .75);
        flows.delete(s);
      } else return 'Invalid command';
    }
    economy(s, p);
    return '';
  }

  // Only flat ground is walkable. Paid structures stay solid without power.
  // Keep only derived data in the cache so replay needs no navigation state.
  const flows = new WeakMap();
  function flow(s, radius) {
    const cached = flows.get(s);
    if (cached && cached.radius >= radius) return cached;
    radius = Math.ceil(radius / 10) * 10;
    // Navigation samples every half tile. Terrain stays on the original grid.
    const side = radius * 4 + 1, center = 2 * radius * (side + 1);
    const steps = new Int32Array(side * side);
    const queue = new Int32Array(steps.length);
    const walls = new Array(steps.length);
    const offsetCaps = new Map();
    for (let i = 0; i < steps.length; i++) {
      const x = (i % side) / 2 - radius, y = Math.floor(i / side) / 2 - radius;
      for (let a=Math.floor(x);a<=Math.ceil(x);a++) for (let b=Math.floor(y);b<=Math.ceil(y);b++) {
        if (tile(a,b,s.mapSeed) !== 'flat') steps[i] = -1;
      }
    }
    for (const b of s.buildings) {
      if (!b.hp || Math.abs(b.x) > radius || Math.abs(b.y) > radius) continue;
      if (b.kind === 'capacitor' && (!Number.isInteger(2*b.x) || !Number.isInteger(2*b.y))) {
        // Offset capacitors don't cover a half-tile sample, but still collide and take damage.
        for (let x=Math.floor(2*b.x);x<=Math.ceil(2*b.x);x++) for (let y=Math.floor(2*b.y);y<=Math.ceil(2*b.y);y++) {
          const i = center + x + y * side;
          if (!offsetCaps.has(i)) offsetCaps.set(i, []);
          offsetCaps.get(i).push(b);
        }
        continue;
      }
      const i = center + 2 * (b.x + b.y * side);
      const span = b.kind === 'wall' ? 1 : b.kind === 'wallY' ? side : 0;
      for (const j of span ? [i-span,i,i+span] : [i]) {
        if (j<0 || j>=steps.length || (span===1 && Math.floor(j/side)!==Math.floor(i/side))) continue;
        walls[j] = b;
        steps[j] = -2;
      }
    }
    const offsets = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (dx || dy) offsets.push({ dx, dy, delta: dx + dy * side });
    }
    function valid(i, { dx, dy }) {
      if (i % side + dx < 0 || i % side + dx >= side) return false;
      return !dx || !dy || (steps[i + dx] >= 0 && steps[i + dy * side] >= 0 &&
        !walls[i + dx] && !walls[i + dy * side]);
    }
    const cores=s.buildings.filter(b=>b.kind==='core');
    let end=0;
    for(const b of cores) {
      const index=center+2*(b.x+b.y*side);
      steps[index]=1;
      queue[end++]=index;
    }
    for (let n = 0; n < end; n++) {
      const i = queue[n];
      for (const d of offsets) {
        const j = i + d.delta;
        if (steps[j] !== 0 || !valid(i, d)) continue;
        steps[j] = steps[i] + 1;
        queue[end++] = j;
      }
    }
    // Only sealed pockets use breach routes. Flood back through the boundary
    // cardinally, so a creep can always get within melee range of its blocker.
    const boundary = end;
    for (let n = 0; n < end; n++) {
      const i = queue[n];
      for (const d of offsets) {
        const j = i + d.delta;
        if (d.dx && d.dy || (steps[j] !== -2 && steps[j] !== 0) || !valid(i, d)) continue;
        steps[j] = n < boundary ? steps.length : steps[i] + 1;
        queue[end++] = j;
      }
    }
    const field = { radius, side, center, steps, walls, offsetCaps, valid, offsets, cores };
    flows.set(s, field);
    return field;
  }

  function waypoint(e, f, x, y) {
    const { center, side, offsets, steps, walls, valid } = f;
    const i = center + x + y * side;
    e.steps = steps[i] - 1;
    const goal=f.cores.reduce((a,b)=>dist(e,a)<=dist(e,b)?a:b);
    const dx=e.x-goal.x,dy=e.y-goal.y;
    e.tx = x/2; e.ty=y/2;
    const span = Math.max(Math.abs(dx),Math.abs(dy),1)*2;
    const idealX = e.x - dx / span, idealY = e.y - dy / span;
    let best = Infinity;
    for (const d of offsets) {
      const j = i + d.delta;
      if (steps[j] !== e.steps || !valid(i, d) || (walls[j] && d.dx && d.dy)) continue;
      const tx = (x + d.dx)/2, ty = (y + d.dy)/2;
      // Prefer a straight approach, without snapping onto tile centers.
      const score = sq(tx - idealX, ty - idealY);
      if (score < best) { e.tx = tx; e.ty = ty; best = score; }
    }
    const t = Math.max(0, (dx*(e.tx-goal.x)+dy*(e.ty-goal.y)) / (sq(dx,dy)||1));
    e.tx += Math.max(-.1, Math.min(.1, goal.x+dx*t-e.tx));
    e.ty += Math.max(-.1, Math.min(.1, goal.y+dy*t-e.ty));
    e.steps = steps[i] - 1;
  }

  function creepPath(s,x,y) {
    const f=flow(s,Math.max(s.fieldRadius||14,Math.abs(x)+2,Math.abs(y)+2));
    const cursor={x,y}, points=[[x,y]];
    if(!f.cores.length) return points;
    let previous=Infinity;
    while(true) {
      const a=Math.round(cursor.x*2), b=Math.round(cursor.y*2);
      const i=f.center+a+b*f.side;
      if(f.steps[i]<=1||f.steps[i]>=previous||f.walls[i]) break;
      previous=f.steps[i];
      waypoint(cursor,f,a,b);
      cursor.x=cursor.tx;
      cursor.y=cursor.ty;
      points.push([cursor.x,cursor.y]);
    }
    return points;
  }

  // Health, speed and hull damage: drones, runners, tanks, swarms, elites, bosses.
  const creeps = [[22, 1.12, 5], [14, 2.1, 4], [82, .78, 12], [9, 1.55, 3], [51, 1.6, 8], [410, .65, 30]];
  function wave(s) {
    const w = ++s.wave;
    s.nextWave = s.time + Math.max(18, 27 - Math.floor(w / 6));
    s.total = Math.ceil((9 + w * 1.6) * (1 + .65 * (s.players.filter(p=>p.hp).length - 1)) * (w % 5 === 3 ? 1.45 : 1));
    s.pending = s.total;
    s.waveStart = s.frame;
    const cores=s.buildings.filter(b=>b.kind==='core');
    s.radius = 12;
    for (const b of s.buildings) s.radius = Math.max(s.radius, Math.ceil(Math.sqrt(Math.min(...cores.map(c=>dist(c,b))))) + 5);
    s.fieldRadius = Math.max(s.fieldRadius || 0, s.radius + survey + 2);
  }
  function entryPoint(s, f, n) {
    const w = s.wave, h = hash(w, n);
    const angle = w * 2.4 + n % Math.min(8, w + 1) * 2.4 + (h % 401 - 200) / 600;
    const core=f.cores[n%f.cores.length];
    let x,y;
    for(let i=0;i<360;i++) {
      const a=angle+i*2.4,r=Math.max(3,s.radius-Math.floor(i/30));
      x=core.x+Math.round(Math.cos(a)*r);
      y=core.y+Math.round(Math.sin(a)*r);
      const index=f.center+2*(x+y*f.side);
      if(f.steps[index]>0&&!f.walls[index]&&f.cores.every(c=>sq(x-c.x,y-c.y)>=64)) return {x,y};
    }
  }
  function spawn(s, f, n) {
    const entry=entryPoint(s,f,n);
    if(!entry) return;
    const {x,y}=entry, w=s.wave;
    let kind = w % 5 === 3 ? 3 : hash(w,n) % Math.min(5, w);
    if (w % 15 === 0 && n === 0) kind = 5;
    else if (w % 5 === 4 && n % 3 === 0) kind = 2;
    const [base, speed, damage] = creeps[kind];
    const hp = Math.round(base * (1 + .10 * (w - 1)) * Math.pow(1.019, w - 1));
    const e = { id: s.nextId++, kind, x, y, tx: x, ty: y, hp, maxHp: hp,
      speed: speed * .84 * Math.min(1.7, 1 + w * .009), damage, chill: 0, burn: 0 };
    s.enemies.push(e);
  }

  function clear(f, x, y) {
    for (let u = Math.floor(2*x); u <= Math.ceil(2*x); u++) for (let v = Math.floor(2*y); v <= Math.ceil(2*y); v++) {
      const i = f.center + u + v * f.side;
      const b = f.walls[i];
      if (b) {
        const [w,h] = footprint(b.kind);
        if (Math.abs(b.x-x)<w+body && Math.abs(b.y-y)<h+body) return false;
      }
      const caps = f.offsetCaps.get(i);
      if (caps) {
        const [w,h] = footprint('capacitor');
        if (caps.some(b => Math.abs(b.x-x)<w+body && Math.abs(b.y-y)<h+body)) return false;
      }
    }
    for (let u=Math.round(x-terrainMargin);u<=Math.round(x+terrainMargin);u++) for (let v=Math.round(y-terrainMargin);v<=Math.round(y+terrainMargin);v++) {
      if (f.steps[f.center+2*(u+v*f.side)]===-1) return false;
    }
    return true;
  }

  // Snapshot local pressure before moving anyone. Bound work even for a pile
  // of identical spawns; a stable pair direction splits coincident bodies.
  function separate(enemies) {
    const heads = new Map(), next = new Int32Array(enemies.length);
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      e.pushX = e.pushY = 0;
      const x = Math.round(e.x * 2), y = Math.round(e.y * 2);
      for (let u = x - 1; u <= x + 1; u++) for (let v = y - 1; v <= y + 1; v++) {
        let j = heads.get(key(u, v)), budget = 12;
        while (j && budget--) {
          const other = enemies[j - 1];
          j = next[j - 1];
          let dx = e.x - other.x, dy = e.y - other.y;
          let d = sq(dx, dy);
          if (d >= .25) continue;
          if (!d) {
            const angle = hash(e.id, other.id) * 1.46291808e-9;
            dx = .01 * Math.cos(angle);
            dy = .01 * Math.sin(angle);
            d = .0001;
          }
          const force = (.5 / Math.sqrt(d) - 1) * .23;
          e.pushX += dx * force;
          e.pushY += dy * force;
          other.pushX -= dx * force;
          other.pushY -= dy * force;
          // Give a faster follower a lateral escape from a straight queue.
          const closing = dx * ((other.vx || 0) - (e.vx || 0)) + dy * ((other.vy || 0) - (e.vy || 0));
          if (closing > 0) {
            const turn = Math.min(.09, closing / d) * (e.id % 2 ? 1 : -1);
            const follower = e.speed > other.speed ? e : other;
            follower.pushX -= dy * turn;
            follower.pushY += dx * turn;
          }
        }
      }
      const cell = key(x, y);
      next[i] = heads.get(cell) || 0;
      heads.set(cell, i + 1);
    }
  }

  function checkProgress(s,e,f,distance) {
    // Count intended travel, not elapsed time, so slows and freezes don't trigger recovery.
    if(e.bestStep==null || (e.steps>=0 && e.steps<e.bestStep)) {
      e.bestStep=e.steps<0?f.steps.length*2:e.steps;
      e.stalled=0;
    }
    e.stalled+=distance;
    if(e.stalled<1.5) return;
    e.bestStep=null;
    e.vx=e.vy=0;
    const a=Math.round(e.x), b=Math.round(e.y);
    if(f.steps[f.center+2*(a+b*f.side)]===0) {
      // An isolated island can lose its only reachable core in co-op.
      const entry=entryPoint(s,f,e.id);
      if(entry) {
        e.x=entry.x;
        e.y=entry.y;
        waypoint(e,f,2*e.x,2*e.y);
      }
    }
    e.recovery=1.5;
  }

  function move(s, e, f, destroyed) {
    const x = Math.round(e.x*2), y = Math.round(e.y*2);
    waypoint(e, f, x, y);
    let distance = e.speed * DT;
    const frozen = e.chill && e.slow === 1;
    if (e.chill) { distance *= 1 - e.slow; e.chill--; }
    if (e.attack > 0) e.attack--;
    let target, reach = 1.02 ** 2;
    for (let i=-2;i<=2;i++) for (let j=-2;j<=2;j++) {
      const cell = f.center + x + i + (y+j) * f.side, b = f.walls[cell];
      if (b && b.hp > 0 && (!isWall(b.kind) || e.steps >= f.steps.length-1)) {
        const r = dist(e,b);
        if (r < reach) { reach = r; target = b; }
      }
      const caps = f.offsetCaps.get(cell);
      if (caps) for (const cap of caps) {
        if (cap.hp <= 0) continue;
        const r = dist(e,cap);
        if (r < reach) { reach = r; target = cap; }
      }
    }
    if (target && !frozen && !e.attack) {
      e.attack = 16;
      target.hp = Math.max(0, target.hp - (e.damage || creeps[e.kind][2]) * 2);
      s.effects.push({ type: 'attack', kind: e.kind, x: e.x, y: e.y, tx: target.x, ty: target.y });
      if (!target.hp) {
        destroyed.add(target);
        s.effects.push({ type: 'destroy', x: target.x, y: target.y });
      }
    }
    if(target) {
      e.bestStep=null;
      e.recovery=0;
    } else if(distance) checkProgress(s,e,f,distance);
    const recovering=e.recovery>0;
    if(recovering) {
      // Follow exact flow samples without inertia or crowd pressure until clear.
      e.tx=e.steps<0?Math.round(e.x):Math.round(e.tx*2)/2;
      e.ty=e.steps<0?Math.round(e.y):Math.round(e.ty*2)/2;
      e.recovery-=distance;
    }
    const dx = e.tx - e.x, dy = e.ty - e.y;
    const speed = target ? 0 : distance / (Math.sqrt(sq(dx, dy)) || 1);
    const blend = target || recovering ? 1 : .45;
    e.vx = (e.vx || 0) * (1 - blend) + dx * speed * blend;
    e.vy = (e.vy || 0) * (1 - blend) + dy * speed * blend;
    if (!distance) return;
    const pressure = recovering ? 0 : Math.min(1, .085 / (Math.sqrt(sq(e.pushX, e.pushY)) || 1));
    const nx = e.x + e.vx + pressure * e.pushX;
    const ny = e.y + e.vy + pressure * e.pushY;
    if (clear(f, nx, e.y)) e.x = nx;
    if (clear(f, e.x, ny)) e.y = ny;
  }

  function destroy(s, destroyed) {
    s.buildings = s.buildings.filter(b => !destroyed.has(b));
    flows.delete(s);
    const affected = new Set();
    for (const b of destroyed) if (b.kind === 'relay'||b.kind==='transformer'||b.kind==='core') affected.add(b.owner);
    for (const owner of affected) rewire(s, owner);
    for (const p of s.players) economy(s, p);
  }

  const bucket = n => Math.floor(n / 3);
  const key = (x, y) => x * 65536 + y;
  function around(grid, pos, range, visit) {
    const right = bucket(pos.x + range), bottom = bucket(pos.y + range);
    for (let x = bucket(pos.x - range); x <= right; x++) {
      for (let y = bucket(pos.y - range); y <= bottom; y++) {
        const list = grid.get(key(x, y));
        if (!list) continue;
        for (const e of list) if (e.hp > 0 && dist(pos, e) <= range * range) visit(e);
      }
    }
  }
  function hit(s, e, damage, b) {
    if (e.hp <= 0) return;
    if (b) b.dps += Math.min(e.hp, damage) * .5;
    e.hp -= damage;
    if (e.hp > 0) return;
    s.kills++;
    s.effects.push({ type: 'death', kind: e.kind, x: e.x, y: e.y });
  }

  function fire(s, grid, b, p) {
    const k = b.kind, st = stats(k, b.path);
    const targets = [];
    const priority = e => k === 13 ? -e.hp : e.steps + Math.hypot(e.tx - e.x, e.ty - e.y) * .5;
    around(grid, b, st.range, e => {
      let i = 0;
      while (i < targets.length && priority(targets[i]) <= priority(e)) i++;
      if (i < st.targets) {
        targets.splice(i, 0, e);
        if (targets.length > st.targets) targets.pop();
      }
    });
    if (!targets.length) {
      delete b.aimX;
      delete b.aimY;
      return;
    }
    b.aimX = targets[0].x;
    b.aimY = targets[0].y;
    if (p.energy < st.shot || b.cooldown > 1e-9) return;
    b.cooldown += st.interval;
    p.energy -= st.shot;
    p.shotRate += st.shot;
    const shot = (a, e) => s.effects.push({ type: 'shot', owner:b.owner, kind: k, ...(a === b && { towerId: b.id }), x: a.x, y: a.y, tx: e.x, ty: e.y,
      pulse: st.pulse ? st.range : 0, blast: st.blast || 0 });
    function strike(e, multiplier = 1) {
      let damage = st.damage * multiplier;
      if (st.opener && e.hp > e.maxHp / 2) damage *= st.opener;
      if (st.close && dist(b, e) <= 4) damage *= st.close;
      if (st.shatter && e.chill) damage *= st.shatter;
      if (st.titan) damage += Math.min(damage * 2, e.maxHp * st.titan);
      if (k === 12) {
        b.focus = b.target === e.id ? Math.min(st.focus || 3, b.focus + (st.ramp || .25)) : st.lock || 1;
        b.target = e.id;
        damage *= b.focus;
      }
      if (k === 15) damage += Math.min(damage * (st.cap || 3), e.hp * (st.drain || .06));
      if (k === 17 && e.hp <= e.maxHp * (st.execute || .25)) damage = Math.max(damage, e.hp);
      if (st.slow) {
        e.slow = Math.max(e.chill ? e.slow : 0, st.slow);
        e.chill = st.chill || 30;
      }
      if (st.burn) {
        e.burn += damage * st.burn;
        e.duration = 40;
        e.igniter = b.id;
      }
      hit(s, e, damage, b);
    }
    const first = targets[0];
    if (st.jumps) {
      const seen = new Set(targets);
      for (const target of targets) {
        shot(b, target);
        strike(target);
        let from = target;
        for (let i = 0; i < st.jumps; i++) {
          let next;
          around(grid, from, st.reach || 2.4, e => {
            if (!seen.has(e) && (!next || dist(from, e) < dist(from, next))) next = e;
          });
          if (!next) break;
          seen.add(next);
          shot(from, next);
          strike(next, st.rebound);
          from = next;
        }
      }
    } else if (st.pulse) {
      shot(b, first);
      let count = 0;
      if (st.crowd) around(grid, b, st.range, () => count++);
      const power = st.crowd ? Math.min(2, 1 + (count - 1) * st.crowd) : 1;
      around(grid, b, st.range, e => strike(e, power));
    } else if (st.blast) {
      for (const target of targets) {
        shot(b, target);
        around(grid, target, st.blast, e => strike(e, st.center && dist(e, target) <= 1 ? st.center : 1));
      }
    } else if (k === 1 || k === 2) {
      shot(b, first);
      const dx = first.x - b.x, dy = first.y - b.y, len = Math.hypot(dx, dy);
      around(grid, b, st.range, e => {
        const x = e.x - b.x, y = e.y - b.y, dot = dx * x + dy * y;
        if (e === first || (dot > 0 && Math.abs(x * dy - y * dx) <= (k === 1 ? (st.width || .4) * len : .75 * dot))) strike(e);
      });
    } else {
      for (const target of targets) { shot(b, target); strike(target); }
    }
  }

  function tick(s) {
    if (!s.running || s.over) return;
    s.time = ++s.frame / 20;
    if (s.time >= s.nextWave) wave(s);
    let radius = s.fieldRadius || 14;
    for (const e of s.enemies) radius = Math.max(radius, Math.abs(e.x) + 2, Math.abs(e.y) + 2);
    s.fieldRadius = Math.ceil(radius);
    const f = flow(s, s.fieldRadius);
    while (s.pending && (s.frame - s.waveStart) * s.total >= (s.total - s.pending) * 200) {
      spawn(s, f, s.total - s.pending--);
    }
    for (const p of s.players) {
      if(!p.hp) continue;
      charge(p);
      p.tech += p.research * DT;
      p.dps = 0;
    }
    const grid = new Map(), guns = new Map(), destroyed = new Set();
    for (const b of s.buildings) {
      if (!isTower(b.kind) || b.offline) continue;
      b.dps *= 1 - DT / 2;
      b.cooldown = b.cooldown > 1e-9 ? b.cooldown - DT : 0;
      guns.set(b.id, b);
    }
    separate(s.enemies);
    for (const e of s.enemies) {
      if (e.burn > 0) {
        const amount = e.burn / e.duration--;
        e.burn -= amount;
        hit(s, e, amount, guns.get(e.igniter));
        if (e.hp <= 0) continue;
      }
      move(s, e, f, destroyed);
      const core=f.cores.find(c=>s.players[c.owner].hp&&dist(e,c)<.25);
      if (core) {
        const victim=s.players[core.owner];
        victim.hp = Math.max(0, victim.hp - (e.damage || creeps[e.kind][2]));
        e.hp = 0;
        if(!victim.hp) {
          victim.dps=0;
          s.effects.push({type:'destroy',x:core.x,y:core.y});
          for(const b of s.buildings) if(b.owner===victim.id && !['source','tech'].includes(b.kind)) destroyed.add(b);
          if(!s.players.some(p=>p.hp)) { s.over=true; s.running=false; break; }
        }
        continue;
      }
      const cell = key(bucket(e.x), bucket(e.y));
      if (!grid.has(cell)) grid.set(cell, []);
      grid.get(cell).push(e);
    }
    if (destroyed.size) destroy(s, destroyed);
    for (const b of guns.values()) {
      if (!b.hp || b.offline) continue;
      const p = s.players[b.owner];
      if(!p.hp) continue;
      if (!s.over && (grid.size || b.aimX != null) && (b.cooldown <= 1e-9 || (s.frame + b.id) % 3 === 0)) fire(s, grid, b, bank(p,items[b.kind].type));
      p.dps += b.dps;
    }
    s.enemies = s.enemies.filter(e => e.hp > 0);
  }
  return { create, join, command, tick, creepPath, tile, deposit, generators, items, stats, check, footprint, placementScale, isWall, isTower, mountainRelief, families, colors, survey, bank, ratio };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
