'use strict';

const Circuits = (sim => {
  // Square PCB coordinates, before the camera's vertical foreshortening.
  const pitch=20, stride=1048576;
  const key=(x,y)=>x*stride+y;
  const dirs=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
  const size=kind=>kind==='core'?16:kind==='capacitor'?4:typeof kind==='number'||kind==='relay'?8:10;
  const distance=(x,y)=>10*Math.max(Math.abs(x),Math.abs(y))+4*Math.min(Math.abs(x),Math.abs(y));
  function terminal(i,j) {
    let seed=Math.imul(i,374761393)^Math.imul(j,668265263);
    seed=Math.imul(seed^seed>>>13,1274126177);
    return [(i-j)*pitch+(seed>>>0)%13-6,(i+j)*pitch+(seed>>>8)%13-6];
  }
  function random(i,j,n) {
    let seed=Math.imul(i+31+n*17,374761393)^Math.imul(j-19+n*29,668265263);
    seed=Math.imul(seed^seed>>>13,1274126177);
    return (seed>>>0)/4294967296;
  }
  function contactPoints(i,j) {
    const roll=random(i,j,0);
    const count=roll<.68?0:roll<.94?1:roll<.993?2:3;
    const cx=(i-j)*pitch,cy=(i+j)*pitch,points=[];
    for(let n=0;n<count;n++) {
      const x=Math.floor(random(i,j,n*2+1)*17)-8;
      const y=Math.floor(random(i,j,n*2+2)*17)-8;
      points.push([
        cx+x-y,cy+x+y,
        random(i,j,n+101)<.5?'microcap':'microchip',
        .0556+random(i,j,n+103)*.0069
      ]);
    }
    return points;
  }

  function* plan(buildings,tile) {
    const parts=new Map(), bodies=new Map(), copper=new Map(), diagonals=new Set();
    const paths=[],holes=[],terrain=new Map(),primary=new Map(),blockedPads=new Set(),contacts=new Map();
    const footprints=new Map(),connectedPads=new Map();
    for(const b of [...buildings].sort((a,b)=>a.id-b.id)) {
      const x=(b.x-b.y)*pitch,y=(b.x+b.y)*pitch,r=b.size?b.size*pitch:size(b.kind);
      if(b.kind==='wall'||b.kind==='wallY') {
        const along=b.kind==='wall'?1:-1;
        for(let i=-12;i<=12;i++) for(let j=-12;j<=12;j++) {
          if(Math.abs(i+along*j)<=20&&Math.abs(i-along*j)<=4) bodies.set(key(x+i,y+j),b);
        }
        continue;
      }
      const part={...b,x,y,r,load:0,pins:[]};
      parts.set(b.id,part);
      contacts.set(b.id,[]);
      for(let i=-r;i<=r;i++) for(let j=-r;j<=r;j++) {
        if(Math.abs(i)+Math.abs(j)<=r) bodies.set(key(x+i,y+j),part);
      }
    }
    function loadCell(a,b) {
      const cell=key(a,b);
      if(!terrain.has(cell)) {
        const kind=tile(a,b);
        terrain.set(cell,kind!=='void'&&kind!=='mountain');
        // Even the outermost pad is four track steps from its tile edge.
        if(kind==='flat') for(const [x,y] of contactPoints(a,b)) {
          const pad=key(x,y), cells=[];
          for(let i=-2;i<=2;i++) for(let j=-2;j<=2;j++) {
            if(i*i+j*j<=5) cells.push(key(x+i,y+j));
          }
          if(cells.some(k=>bodies.has(k))) blockedPads.add(pad);
          else for(const k of cells) footprints.set(k,pad);
        }
      }
      return terrain.get(cell);
    }
    // Leave a tenth of a tile around exposed edges, including diagonal corners.
    const inset=pitch*.8;
    function onBoard(x,y) {
      const a=Math.round((y+x)/(2*pitch)), b=Math.round((y-x)/(2*pitch));
      if(!loadCell(a,b)) return false;
      const dx=y+x-2*pitch*a, dy=y-x-2*pitch*b;
      const edgeX=Math.abs(dx)>inset, edgeY=Math.abs(dy)>inset;
      if(edgeX&&!loadCell(a+Math.sign(dx),b)) return false;
      if(edgeY&&!loadCell(a,b+Math.sign(dy))) return false;
      return !edgeX||!edgeY||loadCell(a+Math.sign(dx),b+Math.sign(dy));
    }
    function solid(x,y) {
      return onBoard(x,y)&&!footprints.has(key(x,y));
    }
    function clear(x,y) {
      const k=key(x,y);
      return !bodies.has(k)&&!copper.has(k)&&solid(x,y);
    }
    function crosses(x,y,dx,dy) {
      return dx&&dy&&diagonals.has(key(2*x+dx,2*y+dy));
    }
    function commit(points,part,role,lane) {
      const trace={id:part.id,owner:part.owner,parent:part.parent,role,lane,points};
      if(part.channel) trace.channel=part.channel;
      if(role==='fan'&&part.kind==='capacitor') trace.intake=true;
      if(role==='fan'&&footprints.has(key(...points.at(-1)))) {
        trace.terminal=true;
        trace.pad=footprints.get(key(...points.at(-1)));
        connectedPads.set(trace.pad,part.owner);
      }
      for(const point of [points[0],points.at(-1)]) {
        const device=bodies.get(key(...point));
        if(!device) continue;
        contacts.get(device.id).push([point[0]-device.x,point[1]-device.y]);
        if(device===part) trace.contact=point;
      }
      for(let i=0;i<points.length;i++) {
        const [x,y]=points[i];
        copper.set(key(x,y),trace);
        if(i) {
          const [a,b]=points[i-1];
          if(x!==a&&y!==b) diagonals.add(key(x+a,y+b));
        }
      }
      paths.push(trace);
      if(role==='link'&&!lane&&!part.branch) primary.set(part.id,points);
    }
    // Each pin has its own landing inside the footprint and a free escape cell.
    for(const p of parts.values()) {
      if(p.offline) continue;
      for(let d=0;d<8;d++) {
        const [dx,dy]=dirs[d], scale=Math.hypot(dx,dy);
        for(let i=-Math.floor(p.r*.41/scale);i<=Math.floor(p.r*.41/scale);i++) {
          const n=dx&&dy?p.r/2:p.r-Math.abs(i);
          const x=p.x+dx*n-dy*i, y=p.y+dy*n+dx*i;
          if(bodies.get(key(x,y))!==p||!onBoard(x,y)||!clear(x+dx,y+dy)) continue;
          p.pins.push({x,y,dx,dy,d,i});
        }
      }
    }
    const available=p=>!copper.has(key(p.x,p.y))&&clear(p.x+p.dx,p.y+p.dy)&&!crosses(p.x,p.y,p.dx,p.dy);
    const live=[...parts.values()].filter(b=>!b.offline&&b.kind!=='core'&&parts.has(b.parent)&&!parts.get(b.parent).offline);
    live.sort((a,b)=>a.id-b.id);
    for(const b of live) {
      const parent=parts.get(b.parent);
      parent.load++;
      if(b.kind==='relay') {
        let ancestor=parent;
        while(ancestor.kind!=='core'&&parts.has(ancestor.parent)) {
          ancestor=parts.get(ancestor.parent);
          ancestor.load++;
        }
      }
    }

    // Relays keep their primary input and carry separate transformer nets.
    const branches=new Map();
    for(const b of live) {
      if(!b.feed) continue;
      b.channel=parts.get(b.feed[0]).type;
      for(let i=1;i<b.feed.length;i++) {
        const parent=b.feed[i-1], relay=parts.get(b.feed[i]);
        branches.set(`${parent}:${relay.id}:${b.channel}`,{...relay,parent,channel:b.channel,branch:true});
      }
    }
    // A translated track keeps every bend in register with the first one.
    // Its two ends must still land on their own packages, not just near them.
    function parallel(b,lane) {
      const original=primary.get(b.id);
      if(!original) return false;
      const a=parts.get(b.parent);
      const angle=Math.atan2(b.y-a.y,b.x-a.x);
      const normal=(Math.round(angle*4/Math.PI)+10)%8;
      const [dx,dy]=dirs[normal];
      const shift=Math.ceil(lane/2)*(lane%2?1:-1);
      const path=original.map(([x,y])=>[x+dx*shift,y+dy*shift]);
      for(const device of [a,b]) {
        while(path.length>2&&bodies.get(key(...path[1]))===device) path.shift();
        const [x,y]=path[0],[p,q]=path[1];
        for(let i=1;i<=4&&!bodies.has(key(...path[0]));i++) path.unshift([x+(x-p)*i,y+(y-q)*i]);
        if(bodies.get(key(...path[0]))!==device||!onBoard(...path[0])||copper.has(key(...path[0]))) return false;
        path.reverse();
      }
      for(let i=1;i<path.length;i++) {
        const [x,y]=path[i],[p,q]=path[i-1];
        if(crosses(x,y,p-x,q-y)||i<path.length-1&&!clear(x,y)) return false;
      }
      commit(path,b,'link',lane);
      return true;
    }

    // Escape aligned pad banks in a staggered staircase on each side of the
    // centerline. The gaps between the banks stay available to later routes.
    function dogleg(a,b,lane) {
      const vx=b.x-a.x,vy=b.y-a.y;
      if(vx&&vy&&Math.abs(vx)!==Math.abs(vy)) return false;
      const dx=Math.sign(vx),dy=Math.sign(vy), d=dirs.findIndex(([x,y])=>x===dx&&y===dy);
      const side=lane%2?-1:1, index=Math.floor(lane/2);
      const offset=side*(index+(side===1?0:1));
      const from=a.pins.find(p=>p.d===d&&p.i===offset);
      const to=b.pins.find(p=>p.d===(d+4)%8&&p.i===-offset);
      if(!from||!to||!available(from)||!available(to)) return false;
      const length=Math.max(Math.abs(to.x-from.x),Math.abs(to.y-from.y));
      if(length<9) return false;
      const first=Math.max(1,Math.floor(length*.25)-index*2);
      const bend=Math.min(Math.floor(length*.18),6);
      const steps=length+(dx&&dy?bend:0);
      const points=[[from.x,from.y]];
      let x=from.x,y=from.y;
      for(let i=0;i<steps;i++) {
        const t=Math.min(i,steps-i-1);
        const turn=t>=first&&t<first+bend?side*(i<steps/2?1:-1):0;
        const [mx,my]=dirs[(d+turn+8)%8];
        if(crosses(x,y,mx,my)) return false;
        x+=mx;y+=my;
        if(i<steps-1&&!clear(x,y)) return false;
        points.push([x,y]);
      }
      if(x!==to.x||y!==to.y) return false;
      commit(points,b,'link',lane);
      return true;
    }

    // A* on individual copper tracks. Staggered pin preferences and a turn
    // penalty produce parallel doglegs rather than a single centerline.
    function route(b,lane,mode='surface') {
      const tap=mode==='tap', bridge=mode==='bridge';
      const a=parts.get(b.parent), vx=b.x-a.x,vy=b.y-a.y, span=Math.hypot(vx,vy);
      if(mode==='surface'&&dogleg(a,b,lane)) return true;
      const side=lane%2?-1:1, offset=side*Math.floor((lane+1)/2);
      const bias=span>a.r+b.r+9?3:0;
      function pinCost(p,device,sign) {
        const x=p.x-device.x,y=p.y-device.y;
        const front=(x*vx+y*vy)*sign/span;
        const lateral=(y*vx-x*vy)/span;
        return Math.round(Math.abs(lateral-offset-sign*bias)*22+(device.r-front)*5);
      }
      const targets=new Map();
      if(!tap) for(const p of a.pins) if(available(p)) {
        targets.set(key(p.x+p.dx,p.y+p.dy),{pin:p,cost:pinCost(p,a,1)});
      }
      if(!tap&&!targets.size) return false;
      const best=new Map(), buckets=[];
      let cursor=Infinity,limit=distance(vx,vy)+(bridge?2400:lane?270:850),end;
      function push(x,y,cost,prev,dx,dy,pin) {
        const k=key(x,y);
        if(cost>=(best.get(k)??Infinity)) return;
        const h=tap?0:Math.max(0,distance(x-a.x,y-a.y)-11*(a.r+1));
        const score=cost+Math.floor(h*1.13);
        if(score>limit) return;
        best.set(k,cost);
        (buckets[score]??=[]).push({x,y,cost,prev,dx,dy,pin});
        if(score<cursor) cursor=score;
      }
      for(const p of b.pins) if(available(p)) {
        push(p.x+p.dx,p.y+p.dy,tap?0:pinCost(p,b,-1),null,p.dx,p.dy,p);
      }
      let budget=lane?650:bridge?18000:tap?2600:7200;
      while(cursor<=limit&&budget>0) {
        const node=buckets[cursor]?.pop();
        if(!node) {cursor++;continue;}
        const {x,y,cost}=node,k=key(x,y);
        if(cost!==best.get(k)) continue;
        budget--;
        const goal=targets.get(k);
        if(goal&&cost+goal.cost<=limit) {
          end={node,pin:goal.pin};limit=cost+goal.cost;
        }
        for(const [dx,dy] of dirs) {
          const crossing=crosses(x,y,dx,dy);
          if(crossing&&!bridge) continue;
          const nx=x+dx,ny=y+dy;
          if(tap) {
            const wire=copper.get(key(nx,ny));
            if(wire?.parent===b.parent&&wire.owner===b.owner&&wire.channel===b.channel&&!bodies.has(key(nx,ny))) {
              end={node,pin:{x:nx,y:ny}};limit=-1;break;
            }
          }
          const turn=dx!==node.dx||dy!==node.dy;
          const nextKey=key(nx,ny);
          const next=cost+(dx&&dy?14:10)+(turn?17:0)+(bridge&&(crossing||copper.has(nextKey))?90:0);
          if(next>=limit||next>=(best.get(nextKey)??Infinity)) continue;
          if(bridge?bodies.has(nextKey)||!solid(nx,ny):!clear(nx,ny)) continue;
          push(nx,ny,next,node,dx,dy);
        }
      }
      if(!end) return false;
      const points=[[end.pin.x,end.pin.y]];
      for(let n=end.node;n;n=n.prev) {
        points.push([n.x,n.y]);
        if(n.pin) points.push([n.pin.x,n.pin.y]);
      }
      if(bridge) {
        // Leave the surface only underneath obstructing copper. Both ends
        // of an underpass get a plated via, never a painted intersection.
        let segment=[];
        for(const point of points) {
          const [x,y]=point, prev=segment.at(-1);
          const occupied=copper.has(key(x,y));
          if(prev&&(occupied||crosses(x,y,prev[0]-x,prev[1]-y))) {
            holes.push(prev);
            commit(segment,b,'bridge',lane);
            segment=[];
          }
          if(occupied) continue;
          if(!segment.length&&point!==points[0]) holes.push(point);
          segment.push(point);
        }
        commit(segment,b,'bridge',lane);
      } else commit(points,b,tap?'tap':'link',lane);
      return true;
    }

    // All required connections precede extra lanes. A buried connection uses
    // paired vias if a crowded surface cannot reach even a branch of its net.
    for(const b of [...live,...branches.values()]) {
      yield;
      const a=parts.get(b.parent);
      if(route(b,0)||route(b,0,'tap')||route(b,0,'bridge')) continue;
      for(const device of [a,b]) {
        const pin=device.pins.find(available);
        if(!pin) continue;
        const points=[[pin.x,pin.y],[pin.x+pin.dx,pin.y+pin.dy]];
        commit(points,b,'via',0);
        holes.push(points[1]);
      }
    }
    for(let lane=1;lane<=2;lane++) for(const b of live) {
      if(!primary.has(b.id)||lane===2&&b.kind!=='relay') continue;
      yield;
      if(!parallel(b,lane)&&!b.full&&!route(b,lane)) b.full=true;
    }

    function advance(points,dx,dy) {
      const [x,y]=points.at(-1);
      if(!clear(x+dx,y+dy)||crosses(x,y,dx,dy)) return false;
      points.push([x+dx,y+dy]);
      return true;
    }
    function connectPad(p,tx,ty,pad) {
      const pins=p.pins.filter(pin=>available(pin)&&(tx-pin.x)*pin.dx+(ty-pin.y)*pin.dy>0);
      const span=pin=>distance(tx-pin.x,ty-pin.y);
      pins.sort((a,b)=>span(a)-span(b));
      for(const pin of pins) for(const diagonalFirst of [true,false]) {
        const x=pin.x+pin.dx,y=pin.y+pin.dy;
        const points=[[pin.x,pin.y],[x,y]];
        let rx=tx-x,ry=ty-y;
        while(rx||ry) {
          const ax=diagonalFirst||Math.abs(rx)>=Math.abs(ry)?Math.sign(rx):0;
          const ay=diagonalFirst||Math.abs(ry)>=Math.abs(rx)?Math.sign(ry):0;
          if(points.length===2&&ax*pin.dx+ay*pin.dy<=0) break;
          const [u,v]=points.at(-1);
          if(Math.hypot(u+ax-p.x,v+ay-p.y)>p.limit) break;
          if(footprints.get(key(u+ax,v+ay))===pad&&onBoard(u+ax,v+ay)&&!copper.has(key(u+ax,v+ay))&&!crosses(u,v,ax,ay)) {
            points.push([u+ax,v+ay]);
            commit(points,p,'fan',pin.i);
            return true;
          }
          if(!advance(points,ax,ay)) break;
          rx-=ax;ry-=ay;
        }
      }
      return false;
    }

    // Reserve nearby floor contacts before any decorative dead ends.
    const priority=p=>p.kind==='core'?0:p.kind==='relay'?1:2;
    const devices=[...parts.values()].filter(p=>!p.offline).sort((a,b)=>priority(a)-priority(b)||a.id-b.id);
    const targets=[];
    for(const p of devices) {
      yield;
      const tower=sim.isTower(p.kind), item=sim.items[p.kind];
      const range=tower?sim.stats(p.kind,p.path).range:item.range;
      // Unranged hardware fans out from the socket edge, not inside the package.
      p.limit=range?range*pitch/Math.SQRT2:p.r+(item.vision||2)*pitch/Math.SQRT2;
      const resource=p.kind==='source'||p.kind==='tech';
      p.remaining=tower||resource?12:p.kind==='capacitor'?8:Infinity;
      const a=(p.x+p.y)/(2*pitch), b=(p.y-p.x)/(2*pitch);
      const radius=(p.limit+Math.sqrt(5))/(pitch*Math.SQRT2)+.4;
      for(let i=Math.ceil(a-radius);i<=a+radius;i++) for(let j=Math.ceil(b-radius);j<=b+radius;j++) {
        if(!loadCell(i,j)) continue;
        for(const [x,y] of contactPoints(i,j)) {
          const pad=key(x,y), span=Math.hypot(x-p.x,y-p.y);
          if(span<=p.limit+Math.sqrt(5)&&footprints.get(pad)===pad) targets.push({p,x,y,pad,span});
        }
      }
    }
    targets.sort((a,b)=>a.span-b.span);
    for(const {p,x,y,pad} of targets) {
      if(!p.remaining||connectedPads.has(pad)) continue;
      yield;
      if(connectPad(p,x,y,pad)) p.remaining--;
    }
    for(const p of devices) {
      yield;
      const core=p.kind==='core',relay=p.kind==='relay';
      const density=core?Math.min(1,p.load/14):relay?Math.min(1,p.load/7):0;
      const count=core?2+Math.round(4*density):relay?1+Math.round(2*density):Math.max(1,Math.floor(p.r/8));
      const reach=core?29+Math.round(25*density):relay?15+Math.round(20*density):Math.max(12,p.r);
      if(Number.isFinite(p.remaining)) p.pins.sort((a,b)=>Math.abs(a.i)-Math.abs(b.i));
      for(const pin of p.pins) {
        if(!p.remaining) break;
        const {x,y,dx,dy,d,i}=pin, diagonal=dx&&dy;
        if(Math.abs(i)>Math.round(count/(diagonal?1.414:1))||!available(pin)) continue;
        const side=Math.sign(i)||((d%4<2)?1:-1);
        const [sx,sy]=dirs[(d+side+8)%8];
        const length=Math.round((reach-(Math.abs(i)*3+d*5)%Math.ceil(reach*.36))/(diagonal?1.414:1));
        const first=Math.max(2,Math.round(length*(core?.23:.42))-Math.abs(i));
        const turn=Math.max(2,Math.round(length*.26));
        const points=[[x,y]];
        for(let j=0;j<length;j++) {
          const bend=j>=first&&j<first+turn;
          if(!advance(points,bend?sx:dx,bend?sy:dy)&&!advance(points,bend?dx:sx,bend?dy:sy)) break;
          const [a,b]=points.at(-1);
          if(Math.hypot(a-p.x,b-p.y)>p.limit) {
            points.pop();
            break;
          }
        }
        if(points.length>=5) {
          commit(points,p,'fan',i);
          p.remaining--;
        }
      }
    }
    for(const p of buildings) {
      const a=Math.round(p.x), b=Math.round(p.y);
      for(let i=a-1;i<=a+1;i++) for(let j=b-1;j<=b+1;j++) {
        loadCell(i,j);
      }
    }
    return {paths,holes,pitch,blockedPads,connectedPads,contacts};
  }
  function layout(buildings,tile) {
    const work=plan(buildings,tile);
    let step;
    do { step=work.next(); } while(!step.done);
    return step.value;
  }
  function pickupIndex({paths,pitch}) {
    const reach=4*Math.SQRT2*pitch, buckets=new Map();
    for(const {id,owner,points} of paths) for(let i=1;i<points.length;i++) {
      const [ax,ay]=points[i-1], [bx,by]=points[i];
      const segment={id,owner,ax,ay,dx:bx-ax,dy:by-ay};
      for(let a=Math.floor(Math.min(ax,bx)/reach);a<=Math.floor(Math.max(ax,bx)/reach);a++) {
        for(let b=Math.floor(Math.min(ay,by)/reach);b<=Math.floor(Math.max(ay,by)/reach);b++) {
          const k=key(a,b);
          if(!buckets.has(k)) buckets.set(k,[]);
          buckets.get(k).push(segment);
        }
      }
    }
    return (x,y,isLive)=>{
      const a=(x-y)*pitch,b=(x+y)*pitch,i=Math.floor(a/reach),j=Math.floor(b/reach);
      let best=reach*reach, match=null;
      for(let cx=i-1;cx<=i+1;cx++) for(let cy=j-1;cy<=j+1;cy++) {
        for(const {id,owner,ax,ay,dx,dy} of buckets.get(key(cx,cy))??[]) {
          if(!isLive(id)) continue;
          const t=Math.max(0,Math.min(1,((a-ax)*dx+(b-ay)*dy)/(dx*dx+dy*dy||1)));
          const px=ax+t*dx,py=ay+t*dy, dist=(a-px)**2+(b-py)**2;
          if(dist<=best) {
            best=dist;
            match={owner,x:(py+px)/(2*pitch),y:(py-px)/(2*pitch)};
          }
        }
      }
      return match;
    };
  }
  return {layout,plan,terminal,contactPoints,key,pickupIndex};
})(typeof module!=='undefined'?require('./sim.js'):Sim);

if(typeof module!=='undefined') module.exports=Circuits;
