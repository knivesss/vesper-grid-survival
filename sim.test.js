'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('./sim.js');

function setup(type='Kinetic') {
  const s = Sim.create(0);
  Sim.join(s, 'First', '#00f');
  assert.equal(Sim.command(s,0,{type:'deploy',x:0,y:0,energy:type}),'');
  return s;
}
function build(s, kind, x, y, id = 0) {
  assert.equal(Sim.command(s, id, { type: 'build', kind, x, y }), '');
  return s.buildings.find(b => b.x === x && b.y === y);
}
function advance(s, frames) {
  for (let i = 0; i < frames; i++) {
    s.effects.length = 0;
    Sim.tick(s);
  }
}

test('map seeds vary survey terrain and deposits while preserving the starting area', () => {
  function survey(seed) {
    const s=Sim.create(seed);
    Sim.join(s,'Pilot','#00f');
    const barriers=[], resources=[];
    for(let x=-16;x<=16;x++) for(let y=-16;y<=16;y++) {
      if(x*x+y*y>Sim.survey**2) continue;
      const kind=Sim.tile(x,y,s.mapSeed);
      if(kind==='mountain'||kind==='void') barriers.push([x,y]);
      const node=Sim.deposit(x,y,kind,s.mapSeed);
      if(node) resources.push(node);
      assert.equal(Sim.check(s,0,'core',x,y)==='',kind==='flat');
    }
    assert.equal(Sim.command(s,0,{type:'deploy',x:0,y:0,energy:'Kinetic'}),'');
    assert.ok(s.buildings.some(b=>b.kind==='source'&&b.model==='coil'));
    return {barriers,resources};
  }
  const first=survey(123), second=survey(456);
  assert.notDeepEqual(first.barriers,second.barriers);
  assert.notDeepEqual(first.resources,second.resources);
  assert.deepEqual(survey(123),first);
});

test('planning is frozen, and placement works on a minimal client snapshot', () => {
  const s = setup();
  const p = Sim.join(s, 'Second', '#f00');
  assert.equal(Sim.command(s,1,{type:'deploy',x:3,y:0,energy:'Kinetic'}),'');
  assert.equal(s.buildings.filter(b => b.kind === 0).length, 2);
  assert.ok(s.buildings.some(b => b.kind === 'source' && b.parent === 0));
  const copy = JSON.parse(JSON.stringify(s));
  advance(s, 40);
  assert.deepEqual(s, copy);
  const { players, buildings, over } = copy;
  assert.equal(Sim.check({ players, buildings, over }, 1, 1, 2, -1), '');
  build(s, 1, 2, -1, p.id);
  assert.equal(p.energy, 300 - Sim.items[1].cost);
  for (const [kind, x, y] of [[0, 2, -1], ['core', 2, 0], [0, 1.25, 1], [0, 6, 0], [0, 0, 8]]) {
    const reason = Sim.check(s, 0, kind, x, y);
    assert.ok(reason);
    assert.equal(Sim.command(s, 0, { type: 'build', kind, x, y }), reason);
  }
  assert.equal(s.players[0].energy, 300);
});

test('relay networks are personal, collect resources and reroute before sale', () => {
  const s = setup(), p = s.players[0];
  const q = Sim.join(s, 'Second', '#f00');
  assert.equal(Sim.command(s,1,{type:'deploy',x:1,y:-1,energy:'Kinetic'}),'');
  const relay = build(s, 'relay', 3, 2);
  assert.ok(p.production > q.production && p.research > q.research);
  assert.ok(Sim.check(s, 1, 0, 7, 1));
  const gun = build(s, 0, 7, 1);
  assert.equal(gun.parent, relay.id);
  const sell = { type: 'sell', id: relay.id };
  assert.ok(Sim.command(s, 1, sell));
  assert.ok(Sim.command(s, 0, sell));
  assert.equal(gun.parent, relay.id);
  const alt = build(s, 'relay', 4, 0);
  assert.equal(Sim.command(s, 0, sell), '');
  assert.equal(gun.parent, alt.id);
  assert.equal(p.research, q.research);
  assert.ok(s.buildings.every(b => b.parent !== relay.id));
});

test('transformers meter typed storage, routed capacitors, upkeep and ammunition', () => {
  const s=setup('Laser'), p=s.players[0];
  const convert=(energy,x)=>Sim.command(s,0,{type:'build',kind:'transformer',energy,x,y:0});
  assert.match(Sim.check(s,0,0,3,1),/Kinetic/);
  assert.ok(convert('Laser',1));
  assert.equal(convert('Kinetic',1),'');
  assert.ok(convert('Kinetic',2));
  assert.equal(convert('Arc',2),'');
  assert.equal(convert('Void',3),'');
  assert.deepEqual(Object.values(p.banks).map(b=>b.ratio),[2,4,8]);
  p.energy=400;
  Sim.command(s,0,{type:'start'});
  s.pending=0;
  advance(s,20);
  assert.equal(Math.round(p.banks.Kinetic.energy),4);
  assert.ok(Math.abs(p.energy-(400+10-p.upkeep-56))<1e-6);
  const transformer=s.buildings.find(b=>b.kind==='transformer');
  p.tech=12;
  assert.equal(Sim.command(s,0,{type:'upgrade',id:transformer.id,branch:'A'}),'');
  assert.equal(p.banks.Kinetic.throughput,8);
  assert.equal(p.banks.Kinetic.ratio,2);
  const relay=build(s,'relay',4,0);
  const cap=build(s,'capacitor',7,0);
  const change=energy=>Sim.command(s,0,{type:'switch',id:cap.id,energy});
  assert.equal(change('Kinetic'),'');
  assert.deepEqual(cap.feed,[transformer.id,relay.id]);
  assert.equal(p.banks.Kinetic.capacity,700);
  assert.equal(change('Laser'),'');
  assert.equal(p.banks.Kinetic.capacity,400);
  assert.equal(cap.feed,undefined);
  p.banks.Kinetic.energy=100;
  const gun=build(s,0,7,1);
  assert.deepEqual(gun.feed,[transformer.id,relay.id]);
  assert.equal(p.banks.Kinetic.energy,45);
  assert.ok(Sim.command(s,0,{type:'sell',id:transformer.id}));
  creep(s,9,1);
  advance(s,1);
  const st=Sim.stats(0);
  assert.ok(gun.dps>0);
  assert.ok(Math.abs(p.banks.Kinetic.energy-(45+(8-st.upkeep)/20-st.shot))<1e-6);
});

test('deployment is bounded and the last surviving core decides the run',()=>{
  const s=Sim.create(0);
  for(const name of ['A','B']) Sim.join(s,name,'#ffffff');
  const deploy=(i,x)=>Sim.command(s,i,{type:'deploy',x,y:0,energy:'Plasma'});
  assert.ok(deploy(0,17));
  assert.equal(deploy(0,-3),'');
  assert.ok(deploy(1,-3));
  assert.ok(Sim.command(s,0,{type:'start'}));
  assert.equal(deploy(1,4),'');
  assert.equal(Sim.command(s,0,{type:'start'}),'');
  s.pending=0;
  for(const [id,x] of [[0,-3],[1,4]]) {
    creep(s,x,0).damage=100;
    advance(s,1);
    assert.equal(s.players[id].hp,0);
    assert.equal(s.over,id===1);
    assert.ok(!s.buildings.some(b=>b.owner===id));
    assert.ok(Sim.command(s,id,{type:'build',kind:'wall',x,y:0}));
  }
});

test('research is spent only on legal branches and upgrades affect live stats', () => {
  const s = setup('Laser'), p = s.players[0], gun = build(s, 12, 2, -1);
  const upgrade = branch => Sim.command(s, 0, { type: 'upgrade', id: gun.id, branch });
  assert.ok(upgrade('B'));
  p.tech = 100;
  const before = p.income;
  assert.ok(upgrade('AA'));
  assert.equal(upgrade('B'), '');
  assert.ok(p.income < before);
  assert.equal(upgrade('A'), '');
  assert.equal(gun.path, 'BA');
  assert.ok(Sim.stats(gun.kind, gun.path).slow > 0);
  const remaining = p.tech;
  assert.ok(remaining < 100 && upgrade('B'));
  assert.equal(p.tech, remaining);
});

test('capacity and CPU constraints survive building and selling', () => {
  const s = setup(), p = s.players[0], original = p.capacity;
  const cap = build(s, 'capacitor', 1, 0);
  const upgrade = () => Sim.command(s, 0, { type: 'upgrade', id: cap.id, branch: 'A' });
  p.tech = 36;
  assert.equal(upgrade(), '');
  assert.equal(p.capacity, original + 600);
  assert.equal(upgrade(), '');
  assert.equal(p.capacity, original + 900);
  assert.equal(p.tech, 0);
  assert.equal(upgrade(), 'Invalid upgrade');
  p.energy = p.capacity;
  assert.ok(p.energy > original);
  assert.equal(Sim.command(s, 0, { type: 'sell', id: cap.id }), '');
  assert.equal(p.energy, original);
  for (let x = -2; x <= 2 && p.count < p.limit; x++) {
    for (let y = -2; y <= 2 && p.count < p.limit; y++) {
      p.energy = p.capacity;
      if (!Sim.check(s, 0, 0, x, y)) build(s, 0, x, y);
    }
  }
  assert.ok(Sim.check(s, 0, 0, 3, 0));
  const cpu = build(s, 'cpu', 0, 3);
  const extra = build(s, 0, 3, 0);
  assert.ok(Sim.command(s, 0, { type: 'sell', id: cpu.id }));
  assert.equal(Sim.command(s, 0, { type: 'sell', id: extra.id }), '');
  assert.equal(Sim.command(s, 0, { type: 'sell', id: cpu.id }), '');
  assert.equal(p.count, p.limit);
});

test('four capacitors fit in one half-tile placement slot and upgrades keep them there', () => {
  const s = setup(), p = s.players[0], original = p.capacity;
  const caps = [[1,0], [1.25,0], [1,.25], [1.25,.25]].map(([x,y]) => build(s,'capacitor',x,y));
  assert.equal(p.capacity, original + 4 * 300);
  assert.equal(Sim.check(s,0,'capacitor',1.25,.25), 'Space occupied');
  assert.equal(Sim.check(s,0,'capacitor',1.125,0), 'Invalid tile');
  assert.equal(Sim.check(s,0,'relay',1.25,.25), 'Invalid tile');
  assert.equal(Sim.check(s,0,'capacitor',-3.75,0), 'Requires flat ground');
  assert.equal(Sim.check(s,0,'capacitor',-3.5,0), 'Requires flat ground');
  p.tech = 36;
  for (let i=0;i<2;i++) assert.equal(Sim.command(s,0,{type:'upgrade',id:caps[0].id,branch:'A'}), '');
  assert.equal(p.capacity, original + 3 * 300 + 900);
});

test('all weapon families fire, deal damage and emit JSON-safe results', () => {
  for (let kind = 0; kind < 18; kind++) {
    const s = setup(Sim.items[kind].type);
    const starter = s.buildings.find(b => b.free);
    Sim.command(s, 0, { type: 'sell', id: starter.id });
    const gun = build(s, kind, 2, -1);
    Sim.command(s, 0, { type: 'start' });
    let fired = false;
    for (let i = 0; i < 320; i++) {
      advance(s, 1);
      if (s.effects.some(e => e.type === 'shot' && e.kind === kind)) fired = true;
    }
    assert.ok(fired && gun.dps > 0 && s.players[0].dps > 0, Sim.items[kind].name);
    assert.deepEqual(JSON.parse(JSON.stringify(s.buildings)), s.buildings);
  }
});

test('passive upkeep leaves room for shots and does not charge idle guns for ammunition', () => {
  const s = setup(), p = s.players[0], gun = Sim.stats(0);
  const fullFire = gun.shot / gun.interval;
  assert.ok(gun.upkeep >= .1 * fullFire && gun.upkeep <= .15 * fullFire);
  Sim.command(s, 0, { type: 'start' });
  const before = p.energy;
  advance(s, 20);
  assert.ok(Math.abs(p.energy - before - p.income) < 1e-8);
  assert.ok(Math.abs(p.production - p.income - gun.upkeep) < 1e-8);
});

test('weapon-specific final upgrades work against groups, heavy targets and runners', () => {
  function volley(kind, path) {
    const s = setup(Sim.items[kind].type);
    const gun = s.buildings.find(b => b.free);
    gun.kind = kind;
    s.players[0].tech = 100;
    for (const branch of path) assert.equal(Sim.command(s, 0, { type: 'upgrade', id: gun.id, branch }), '');
    Sim.command(s, 0, { type: 'start' });
    s.pending = 0;
    s.enemies = Array.from({ length: 10 }, (_, i) => ({
      x: -1, y: i * .2, tx: 0, ty: 0, speed: 1, steps: 1,
      hp: 400, maxHp: 1000, id: 100 + i, kind: 2
    }));
    Sim.tick(s);
    assert.ok(gun.dps > 0 && Number.isFinite(gun.dps), `${kind} ${path}`);
    return s;
  }
  const names = new Set();
  for (let kind = 0; kind < 18; kind++) {
    for (const branch of ['A', 'B']) {
      names.add(Sim.stats(kind, branch).options.find(o => o.branch === branch).name);
      volley(kind, branch + branch);
    }
  }
  assert.equal(names.size, 36);
  assert.equal(volley(0, 'BB').effects.filter(e => e.type === 'shot').length, 2);
  assert.equal(volley(6, 'AA').effects.filter(e => e.type === 'shot').length, 9);
  assert.ok(volley(9, 'AA').enemies.some(e => e.slow === 1));
  assert.equal(volley(17, 'AA').kills, 1);
  assert.equal(volley(17, 'BB').kills, 0);
});

test('procedural terrain has small pits and chasms that cross render chunks without isolating ground', () => {
  const width=161, floor=new Set(), gaps=new Set(), boundary=[];
  let mountains=0;
  for(let x=0;x<width;x++) for(let y=0;y<width;y++) {
    const cell=x*width+y, kind=Sim.tile(x-80,y-80);
    if(kind==='mountain') mountains++;
    if(kind==='void'||kind==='mountain') gaps.add(cell);
    else {
      floor.add(cell);
      if(!x||!y||x===width-1||y===width-1) boundary.push(cell);
    }
  }
  function flood(cells,queue) {
    for(const cell of queue) cells.delete(cell);
    for(const cell of queue) {
      const x=Math.floor(cell/width), y=cell%width;
      for(const next of [x?cell-width:-1,x<width-1?cell+width:-1,y?cell-1:-1,y<width-1?cell+1:-1]) {
        if(cells.delete(next)) queue.push(next);
      }
    }
    return queue;
  }
  flood(floor,boundary);
  assert.ok(mountains>100,'expected multiple mountain ranges');
  assert.equal(floor.size,0,'isolated walkable tiles');
  let small=0, large=0;
  while(gaps.size) {
    const pit=flood(gaps,[gaps.values().next().value]);
    if(pit.some(cell=>cell<width||cell>=width*(width-1)||cell%width===0||cell%width===width-1)) continue;
    if(pit.length<=6) small++;
    if(pit.length>=100) large++;
  }
  assert.ok(small>=10,'expected scattered small pits');
  assert.ok(large>=5,'expected several chasms larger than a render chunk');
});

test('mountain tiles cannot be built on', () => {
  const s=setup();
  assert.equal(Sim.tile(-7,-6),'mountain');
  assert.equal(Sim.check(s,0,'relay',-7,-6),'Requires flat ground');
});

test('flow avoids gaps, waves escalate and cloned simulations replay identically', () => {
  const s = setup();
  Sim.command(s, 0, { type: 'start' });
  const firstEnd = s.nextWave;
  advance(s, 120);
  const copy = JSON.parse(JSON.stringify(s));
  for (let i = 0; i < 4000 && !s.over; i++) {
    advance(s, 1);
    advance(copy, 1);
    for (const e of s.enemies) assert.equal(Sim.tile(Math.round(e.x), Math.round(e.y)), 'flat');
  }
  assert.deepEqual(s, copy);
  assert.ok(s.time > firstEnd && s.wave > 1 && s.kills > 0);
  assert.ok(s.over && !s.running && !s.players[0].hp);
  const ended = s.time;
  advance(s, 10);
  assert.equal(s.time, ended);
});

test('one boss leads every 15th wave and skips intervening fifth waves', () => {
  for (const wave of [5, 10, 14, 15, 16, 20, 25, 30, 45]) {
    const s = skirmish();
    s.wave = wave - 1;
    s.nextWave = 0;
    advance(s, 1);
    const bossWave = wave % 15 === 0;
    assert.equal(s.enemies[0].kind === 5, bossWave, `wave ${wave} leader`);
    advance(s, 200);
    assert.equal(s.enemies.filter(e => e.kind === 5).length, bossWave ? 1 : 0, `wave ${wave}`);
  }
});

function skirmish(type) {
  const s = setup(type);
  const starter = s.buildings.find(b => b.free);
  Sim.command(s, 0, { type: 'sell', id: starter.id });
  Sim.command(s, 0, { type: 'start' });
  s.pending = 0;
  s.nextWave = 1000;
  return s;
}

function creep(s, x, y, speed = 1.5) {
  const e = { id: s.nextId++, kind: 0, x, y, speed, hp: 500, maxHp: 500, damage: 5 };
  s.enemies.push(e);
  return e;
}

test('preview follows the flow around new walls without moving the creep', () => {
  const s=skirmish(), e=creep(s,4,0);
  const before={...e};
  assert.ok(Sim.creepPath(s,e.x,e.y).every(([,y])=>y===0));
  build(s,'wallY',2,0);
  const route=Sim.creepPath(s,e.x,e.y);
  assert.deepEqual(route[0],[4,0]);
  assert.deepEqual(route.at(-1),[0,0]);
  assert.ok(route.some(([x,y])=>Math.abs(x-2)<.25&&Math.abs(y)>.5));
  assert.deepEqual(e,before);
});

test('weapon spending tracks paid shots, not attempts without energy', () => {
  const s=skirmish(), p=s.players[0];
  build(s,1,1,0);
  creep(s,3,0);
  const cost=Sim.stats(1).shot;
  p.energy=0;
  advance(s,1);
  assert.equal(p.shotRate,0);
  assert.ok(!s.effects.some(e=>e.type==='shot'));
  p.energy=cost;
  advance(s,1);
  assert.equal(p.shotRate,cost);
  assert.ok(Math.abs(p.energy-p.income/20)<1e-8);
  advance(s,1);
  assert.ok(p.shotRate>0&&p.shotRate<cost);
});

test('creeps attack offset capacitors without moving through them', () => {
  const s = skirmish(), cap = build(s,'capacitor',1.25,0);
  const e = creep(s,3,0);
  for (let n=0;n<300 && cap.hp;n++) {
    advance(s,1);
    assert.ok(Math.abs(e.x-cap.x)>=.225 || Math.abs(e.y-cap.y)>=.225);
  }
  assert.ok(!s.buildings.includes(cap));
  advance(s,60);
  assert.equal(s.players[0].hp,95);
});

test('creeps steer around terrain with hull clearance and reject builds underneath them', () => {
  const s = skirmish();
  const runner = creep(s, 8, 7, 3);
  let checked = false;
  for (let n = 0; n < 160 && s.enemies.length; n++) {
    advance(s, 1);
    for (const dx of [-.15, .15]) for (const dy of [-.15, .15]) {
      assert.equal(Sim.tile(Math.round(runner.x + dx), Math.round(runner.y + dy)), 'flat');
    }
    if (!checked && runner.x < 3) {
      const x = Math.round(runner.x*2)/2, y = Math.round(runner.y*2)/2;
      assert.equal(Sim.check(s, 0, 'cpu', x, y), 'Enemy in the way');
      checked = true;
    }
  }
  assert.ok(checked);
  assert.equal(s.players[0].hp, 95);
});

test('half-tile relays capture integer resources and placement checks the entire footprint', () => {
  const s = setup();
  const relay = build(s,'relay',3.5,.5);
  assert.ok(s.buildings.some(b=>b.parent===relay.id && b.x===6 && b.y===0));
  assert.ok(Sim.check(s,0,0,5.5,0));
  assert.ok(Sim.check(s,0,0,.5,0));
  build(s,0,2.5,1);
  build(s,0,2.5,1.5);
  assert.ok(Sim.check(s,0,'wallY',2.5,2));
  assert.equal(Sim.check(s,0,'wall',2.5,2),'');
});

test('a 2x2 nexus blocks four tiles but only one relay collects its output', () => {
  const s = setup(), p = s.players[0];
  for (const b of s.buildings) {
    b.x -= 37.5;
    b.y += 45.5;
  }
  const initial = p.production;
  const first = build(s, 'relay', -37.5, 41.5);
  const plant = s.buildings.find(b => b.model === 'nexus');
  assert.equal(plant.parent, first.id);
  const otherOutput=s.buildings.filter(b=>b.kind==='source'&&b!==plant&&b.parent===first.id)
    .reduce((sum,b)=>sum+Sim.generators[b.model].output,0);
  assert.equal(p.production, initial + 30 + otherOutput);
  const second = build(s, 'relay', -37, 41);
  assert.equal(p.production, initial + 30 + otherOutput);
  assert.equal(s.buildings.filter(b => b.model === 'nexus').length, 1);
  for (const x of [-38,-37]) for (const y of [36,37]) {
    assert.equal(Sim.tile(x,y), 'source');
    assert.equal(Sim.check(s, 0, 0, x, y), 'Requires flat ground');
  }
  assert.equal(Sim.command(s, 0, { type: 'sell', id: first.id }), '');
  assert.equal(plant.parent, second.id);
  assert.equal(Sim.command(s, 0, { type: 'sell', id: second.id }), '');
  assert.ok(!s.buildings.includes(plant));
  const retainedOutput=s.buildings.filter(b=>b.kind==='source'&&b.parent===0&&b.id!==1)
    .reduce((sum,b)=>sum+Sim.generators[b.model].output,0);
  assert.equal(p.production, initial + retainedOutput);
});

test('viruses detour around connected wall segments without crossing or attacking them', () => {
  const s=skirmish();
  const walls=[-1,0,1].map(y=>build(s,'wallY',2.5,y));
  const e=creep(s,4,0);
  for(let i=0;i<160 && s.enemies.length;i++) {
    advance(s,1);
    if(Math.abs(e.x-2.5)<.225) assert.ok(Math.abs(e.y)>=1.625);
  }
  assert.ok(walls.every(b=>b.hp===b.maxHp));
  assert.equal(s.players[0].hp,95);
});

test('a sealed ring of walls forces a breach', () => {
  const s=skirmish();
  for(const sign of [-1,1]) {
    for(const x of [-1.5,-.5,.5,1.5]) build(s,'wall',x,sign*1.5);
    for(const y of [-.5,.5]) build(s,'wallY',sign*1.5,y);
  }
  const e=creep(s,4,0);
  e.damage=40;
  advance(s,150);
  assert.ok(s.buildings.filter(b=>Sim.isWall(b.kind)).length<12);
  assert.equal(s.players[0].hp,60);
});

test('a jammed creep gets past a frozen crowd without displacing it', () => {
  const s=skirmish(), runner=creep(s,4,0,1);
  const crowd=[];
  for(let j=-3;j<=3;j++) {
    const e=creep(s,3.7,j*.25);
    e.chill=300;
    e.slow=1;
    crowd.push(e);
  }
  advance(s,15);
  assert.ok(runner.x>=4);
  advance(s,115);
  assert.equal(s.players[0].hp,95);
  assert.deepEqual(s.enemies,crowd);
  crowd.forEach((e,i)=>assert.deepEqual([e.x,e.y],[3.7,(i-3)*.25]));
});

test('a stranded creep re-enters on a reachable route without healing or awarding a kill', () => {
  const s=skirmish(), e=creep(s,12,0);
  e.hp=71;
  e.chill=60;
  e.slow=1;
  advance(s,60);
  assert.deepEqual([e.x,e.y],[12,0]);
  advance(s,40);
  assert.equal(s.enemies[0],e);
  assert.equal(e.hp,71);
  assert.equal(s.kills,0);
  assert.ok(Sim.creepPath(s,e.x,e.y).length>1);
  advance(s,350);
  assert.equal(s.players[0].hp,95);
});

test('coincident spawns separate and faster creeps sidestep a slow leader', () => {
  const s = skirmish();
  const a = creep(s, 4, 0), b = creep(s, 4, 0);
  advance(s, 10);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > .35);
  const queue = skirmish();
  const slow = creep(queue, 4, 0, .65), fast = creep(queue, 5, 0, 2.1);
  advance(queue, 25);
  assert.ok(fast.x < slow.x && Math.abs(fast.y - slow.y) > .2);
  advance(queue, 150);
  assert.equal(queue.players[0].hp, 90);
});

test('sealed core forces a breach, never a walk through a surviving wall', () => {
  const s = skirmish();
  const wall = build(s, 'capacitor', 1, 0);
  for (const [x, y] of [[0, 1], [0, -1], [-1, 0]]) build(s, 'capacitor', x, y);
  const e = creep(s, 3, 0);
  let hits = 0;
  for (let n = 0; n < 300 && wall.hp; n++) {
    advance(s, 1);
    assert.ok(e.x > 1.5);
    assert.equal(s.players[0].hp, 100);
    if (s.effects.some(f => f.type === 'attack' && f.kind === e.kind && f.tx === 1 && f.ty === 0)) hits++;
  }
  assert.ok(hits > 1);
  assert.ok(s.effects.some(f => f.type === 'destroy' && f.x === 1 && f.y === 0));
  assert.ok(!s.buildings.includes(wall));
  advance(s, 60);
  assert.equal(s.players[0].hp, 95);
});

test('destroyed relays reroute through surviving links, including during replay', () => {
  const s = skirmish();
  const link = build(s, 'relay', 3, 2);
  const gun = build(s, 0, 7, 1);
  const backup = build(s, 'relay', 4, 0);
  const attacker = creep(s, 3, 3);
  attacker.damage = 40;
  advance(s, 3);
  assert.equal(gun.parent, link.id);
  assert.ok(link.hp < link.maxHp);
  const copy = JSON.parse(JSON.stringify(s));
  advance(s, 20);
  advance(copy, 20);
  assert.equal(gun.parent, backup.id);
  assert.ok(!gun.offline);
  assert.deepEqual(copy, s);
});

test('relay loss strands dependents without refunds; a replacement restores the whole branch', () => {
  const s = skirmish(), p = s.players[0];
  const link = build(s, 'relay', 4, 0);
  const branch = build(s, 'relay', 8, 1);
  const gun = build(s, 0, 10, 0);
  const cpu = build(s, 'cpu', 9, 1);
  const { research, production, limit, income, energy } = p;
  const attacker = creep(s, 3, 0);
  attacker.damage = link.maxHp;
  advance(s, 1);
  assert.ok(!s.buildings.includes(link));
  assert.equal(p.energy, energy + income / 20);
  for (const b of [branch, gun, cpu]) assert.ok(b.offline && b.parent === null);
  assert.ok(!s.buildings.some(b => b.parent === branch.id || b.parent === link.id));
  assert.ok(p.research < research && p.production < production && p.limit < limit);
  assert.ok(Sim.check(s, 0, 0, 11, 1));
  const prey = creep(s, 10, 1);
  advance(s, 2);
  assert.equal(prey.hp, prey.maxHp);
  p.energy = 100;
  const replacement = build(s, 'relay', 4, 0);
  assert.equal(branch.parent, replacement.id);
  for (const b of [branch, gun, cpu]) assert.ok(!b.offline);
  assert.deepEqual([p.research, p.production, p.limit, p.income], [research, production, limit, income]);
  advance(s, 1);
  assert.ok(prey.hp < prey.maxHp);
});

test('towers track between volleys and only direct beams identify the firing tower', () => {
  const s = skirmish('Arc');
  const gun = build(s, 6, 2, 1);
  const primary = creep(s, 3, 0);
  creep(s, 4, 0);
  advance(s, 1);
  const [first, chain] = s.effects.filter(f => f.type === 'shot');
  assert.equal(first.towerId, gun.id);
  assert.ok(!('towerId' in chain));
  assert.deepEqual([gun.aimX, gun.aimY], [primary.x, primary.y]);
  advance(s, 3);
  assert.ok(gun.cooldown > 0 && gun.aimX < first.tx);
  assert.equal(gun.hp, gun.maxHp);
  creep(s, 2, 2);
  advance(s, 1);
  assert.ok(gun.hp < gun.maxHp);
});
