'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Circuits=require('./circuits.js');
const Sim=require('./sim.js');
const core={kind:'core',id:0,x:0,y:0,owner:0};
const tower=(id,x,y,parent=0,kind=0)=>({id,kind,owner:0,x,y,parent});
const flat=()=>'flat';

function checkClearance({paths}) {
  const cells=new Map(),edges=new Set();
  for(const path of paths) {
    for(const [i,[x,y]] of path.points.entries()) {
      const cell=`${x},${y}`;
      if(i===0&&path.role==='tap') {
        assert.equal(cells.get(cell)?.parent,path.parent);
      } else {
        assert.ok(!cells.has(cell),`overlap at ${cell} on device ${path.id}`);
      }
      cells.set(cell,path);
      if(i) {
        const [p,q]=path.points[i-1];
        assert.equal(Math.max(Math.abs(x-p),Math.abs(y-q)),1);
        const midpoint=`${x+p},${y+q}`;
        assert.ok(!edges.has(midpoint),`crossing at ${midpoint}`);
        edges.add(midpoint);
      }
    }
  }
}

test('transformer feeds share relay hardware without replacing its primary circuit',()=>{
  const converter={...tower(1,1,0,0,'transformer'),type:'Laser'};
  const relay=tower(2,4,0,0,'relay');
  const gun={...tower(3,7,1,2,12),feed:[1,2]};
  const board=Circuits.layout([core,converter,relay,gun],flat);
  checkClearance(board);
  const links=board.paths.filter(p=>p.role==='link'&&!p.lane);
  assert.ok(links.some(p=>p.id===2&&p.parent===0&&!p.channel));
  assert.ok(links.some(p=>p.id===2&&p.parent===1&&p.channel==='Laser'));
  assert.ok(links.some(p=>p.id===3&&p.parent===2&&p.channel==='Laser'));
});

test('floor contacts are sparse, deterministic, and stay inside their tile',()=>{
  let empty=0,total=0;
  for(let i=-20;i<20;i++) for(let j=-20;j<20;j++) {
    const points=Circuits.contactPoints(i,j);
    assert.deepEqual(points,Circuits.contactPoints(i,j));
    if(!points.length) empty++;
    total++;
    const cx=(i-j)*20,cy=(i+j)*20;
    for(const [x,y,type,size] of points) {
      assert.equal(Number.isInteger(x)&&Number.isInteger(y),true);
      assert.ok(Math.abs((x-cx+y-cy)/40)<=.4);
      assert.ok(Math.abs((y-cy-x+cx)/40)<=.4);
      assert.ok(type==='microcap'||type==='microchip');
      assert.ok(size>=1/18&&size<=1/16);
    }
  }
  assert.ok(empty>total/2);
});

test('aligned components use multiple bent tracks to their own relay',()=>{
  const relay=tower(1,3,-1,0,'relay'), gun=tower(2,6,2,1);
  const board=Circuits.layout([core,relay,gun,tower(3,5,2)],flat);
  const links=board.paths.filter(p=>p.id===gun.id&&p.role==='link');
  assert.equal(links.length,2);
  for(const {points} of links) {
    const [x,y]=points[0], [a,b]=points.at(-1);
    assert.equal(Math.abs(x-4*board.pitch)+Math.abs(y-2*board.pitch),8);
    assert.equal(Math.abs(a-4*board.pitch)+Math.abs(b-8*board.pitch),8);
  }
  assert.ok(new Set(links[0].points.map(p=>p[0])).size>2);
  checkClearance(board);
});

test('traces skirt floor components and only fan ends touch their edges',()=>{
  const board=Circuits.layout([core,tower(1,-4,0),tower(2,3,-1,0,'relay')],flat);
  const reached=new Set();
  for(const path of board.paths) for(const point of path.points) {
    const [x,y]=point;
    const i=Math.round((x+y)/(2*board.pitch)),j=Math.round((y-x)/(2*board.pitch));
    for(const [tx,ty] of Circuits.contactPoints(i,j)) {
      const pad=Circuits.key(tx,ty);
      if(board.blockedPads.has(pad)||Math.hypot(tx-x,ty-y)>2.25) continue;
      assert.equal(path.role,'fan');
      assert.equal(point,path.points.at(-1));
      assert.equal(path.pad,pad);
      assert.ok(Math.hypot(tx-x,ty-y)>=Math.SQRT2);
      reached.add(pad);
    }
  }
  assert.ok(reached.size>0);
  assert.deepEqual(reached,new Set(board.connectedPads.keys()));
});

test('sparse fan budgets favor floor contacts over dead ends',()=>{
  for(const [kind,budget] of [[13,12],['capacitor',8]]) {
    const board=Circuits.layout([tower(1,0,0,0,kind)],flat);
    checkClearance(board);
    assert.equal(board.paths.length,budget);
    if(kind===13) assert.equal(board.connectedPads.size,budget);
  }
});

test('generator and tech fans share the tower budget without losing supply links or floor contacts',()=>{
  for(const kind of ['source','tech']) {
    const site=tower(1,4,0,0,kind);
    if(kind==='source') site.size=Sim.generators.nexus.size;
    const board=Circuits.layout([core,site],flat);
    checkClearance(board);
    const paths=board.paths.filter(p=>p.id===site.id);
    assert.ok(paths.some(p=>p.role==='link'&&p.parent===core.id));
    const fans=paths.filter(p=>p.role==='fan');
    assert.equal(fans.length,12);
    assert.ok(fans.some(p=>p.terminal));
  }
});

test('range upgrades open more floor contacts without exceeding half firing range',()=>{
  const base=Sim.stats(0).range/2;
  for(const path of ['', 'B']) {
    const board=Circuits.layout([{...tower(1,0,0),path}],flat);
    const radius=Sim.stats(0,path).range/2;
    const tiles=([x,y])=>Math.hypot(x,y)/(board.pitch*Math.SQRT2);
    for(const fan of board.paths) assert.ok(fan.points.every(point=>tiles(point)<=radius));
    if(path) assert.ok(board.paths.some(fan=>fan.terminal&&tiles(fan.points.at(-1))>base));
  }
});

test('quarter-tile capacitor intakes meet the compact footprint and reach floor terminals',()=>{
  const board=Circuits.layout([core,tower(1,3.25,1,0,'capacitor')],flat);
  const fans=board.paths.filter(p=>p.intake);
  assert.ok(fans.some(p=>p.terminal));
  for(const {points} of fans) {
    const [x,y]=points[0];
    assert.equal(Math.abs(x-2.25*board.pitch)+Math.abs(y-4.25*board.pitch),4);
  }
  checkClearance(board);
});

test('tower sockets exclude passing traces while wired floor components remain visible',()=>{
  const board=Circuits.layout([core,tower(1,4,0),tower(2,2,0)],flat);
  const center=2*board.pitch;
  for(const path of board.paths) {
    for(const point of path.points) {
      if(Math.abs(point[0]-center)+Math.abs(point[1]-center)>8) continue;
      assert.equal(path.id,2);
      assert.equal(point,path.contact);
    }
    if(path.terminal) {
      const k=path.pad;
      assert.ok(!board.blockedPads.has(k));
      assert.equal(board.connectedPads.get(k),path.owner);
    }
  }
  assert.ok(board.connectedPads.size>0);
  assert.ok(board.paths.some(p=>p.id===2&&p.contact));
  assert.ok(!board.blockedPads.has(Circuits.key(...Circuits.terminal(15,15))));
  checkClearance(board);
});

test('pins align with both ends of a live route and walls keep copper out',()=>{
  const board=Circuits.layout([core,tower(1,3.5,0),tower(2,1.5,0,0,'wallY')],flat);
  const link=board.paths.find(p=>p.role==='link'&&p.id===1);
  assert.ok(link);
  const [a,b]=link.points.at(-1);
  assert.ok(board.contacts.get(0).some(([x,y])=>x===link.points[0][0]&&y===link.points[0][1]));
  assert.ok(board.contacts.get(1).some(([x,y])=>x===a-3.5*board.pitch&&y===b-3.5*board.pitch));
  for(const path of board.paths) for(const [x,y] of path.points) {
    assert.ok(Math.abs((x+y)/(2*board.pitch)-1.5)>.1 || Math.abs((y-x)/(2*board.pitch))>.5);
  }
  checkClearance(board);
});

test('routing and fan terminals stay off voids and mountains',()=>{
  const tile=(x,y)=>x===2&&Math.abs(y)<2?(y<0?'void':'mountain'):'flat';
  const board=Circuits.layout([core,tower(1,4,0)],tile);
  assert.ok(board.paths.some(p=>p.id===1&&p.role==='link'));
  for(const path of board.paths) for(const [x,y] of path.points) {
    const a=(x+y)/(2*board.pitch), b=(y-x)/(2*board.pitch);
    assert.ok(a<=1.4||a>=2.6||Math.abs(b)>=1.6,`trace too close to cliff at ${a},${b}`);
  }
  checkClearance(board);
});

test('landmarks receive the nearest live trace within four world tiles',()=>{
  const pitch=16, pickup=Circuits.pickupIndex({pitch,paths:[
    { id:1, owner:0, points:[[0,0],[pitch*8,pitch*8]] },
    { id:2, owner:1, points:[[-pitch*3,pitch*3],[pitch*5,pitch*11]] }
  ]});
  const active=id=>id===1;
  assert.deepEqual(pickup(3,4,active),{owner:0,x:3,y:0});
  assert.equal(pickup(3,4.01,active),null);
  assert.deepEqual(pickup(3,4.01,()=>true),{owner:1,x:3,y:3});
  assert.equal(pickup(3,0,()=>false),null);
});

test('Core and relay pin density grows with downstream loads',()=>{
  function density(parts,id) {
    const board=Circuits.layout(parts,flat);
    checkClearance(board);
    return board.paths.filter(p=>p.role==='fan'?p.id===id:p.parent===id).length;
  }
  const relay=tower(1,4,0,0,'relay');
  const parts=[core,relay];
  const coreStart=density(parts,0),relayStart=density(parts,1);
  for(const [x,y] of [[-3,0],[0,3],[0,-3],[-2,2]]) parts.push(tower(parts.length,x,y,0,'relay'));
  assert.ok(density(parts,0)>coreStart);
  for(const [x,y] of [[6,0],[7,2],[6,-2],[5,-3]]) parts.push(tower(parts.length,x,y,1));
  assert.ok(density(parts,1)>relayStart);
});

test('nearby components displace terminal fans without crossing the power tree',()=>{
  const parts=[core,tower(1,-3,1,0,'relay'),tower(2,3,-1,0,'relay')];
  for(let x=-4;x<=4;x++) for(let y=-2;y<=2;y++) {
    if(parts.some(p=>p.x===x&&p.y===y)||Math.abs(x)+Math.abs(y)<2) continue;
    parts.push(tower(parts.length,x,y,x<0?1:2));
  }
  const board=Circuits.layout(parts,flat);
  checkClearance(board);
  assert.deepEqual(Circuits.layout([...parts].reverse(),flat),board);
  for(const b of parts.slice(1)) assert.ok(board.paths.some(p=>p.id===b.id&&p.role!=='fan'));
  parts.at(-1).offline=true;
  const next=Circuits.layout(parts,flat);
  assert.ok(!next.paths.some(p=>p.id===parts.at(-1).id));
  checkClearance(next);
});
