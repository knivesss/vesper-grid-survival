'use strict';

const Fog = (sim => {
  const radii = {core:6, relay:5.75, cpu:sim.items.cpu.vision, capacitor:sim.items.capacitor.vision, transformer:3, survey:sim.survey/Math.SQRT2};
  const key = (x,y) => `${x},${y}`;

  function vision(ranges=radii) {
    const known=new Set();
    let visible=new Set(), pending=[], revision=0;
    function update(buildings,now) {
      advance(now);
      const next=new Set(), arrivals=new Map();
      for(const b of buildings) {
        const r=(ranges[b.kind]??(sim.isTower(b.kind)?1.5*sim.stats(b.kind,b.path).range:0))*Math.SQRT2;
        if(!r) continue;
        for(let x=Math.ceil(b.x-r);x<=b.x+r;x++) {
          for(let y=Math.ceil(b.y-r);y<=b.y+r;y++) {
            const d=Math.hypot(x-b.x,y-b.y);
            if(d>r) continue;
            const id=key(x,y);
            next.add(id);
            if(!known.has(id)) arrivals.set(id,Math.min(arrivals.get(id)??Infinity,
              now+(revision?Math.floor(d*10/r)*55:0)));
          }
        }
      }
      // Keep an in-flight sweep on schedule across unrelated building changes.
      for(const [id,time] of pending) if(arrivals.has(id)) arrivals.set(id,Math.min(time,arrivals.get(id)));
      pending=Array.from(arrivals).sort((a,b)=>b[1]-a[1]);
      visible=next;
      revision++;
      advance(now);
    }
    function advance(now) {
      while(pending.length&&pending[pending.length-1][1]<=now) {
        known.add(pending.pop()[0]);
        revision++;
      }
    }
    function state(x,y) {
      const id=key(Math.round(x),Math.round(y));
      return !known.has(id)?0:visible.has(id)?2:1;
    }
    return {update,advance,state,get revision(){return revision;}};
  }

  // Periodic value noise: bake the octaves once, then drift two tiled layers.
  function clouds(color) {
    const tile=document.createElement('canvas');
    const n=256;
    tile.width=tile.height=n;
    const c=tile.getContext('2d'), image=c.createImageData(n,n);
    const field=new Float32Array(n*n);
    const smooth=t=>t*t*(3-2*t);
    for(let size=4;size<=128;size*=2) {
      const samples=Float32Array.from({length:size*size},()=>Math.random()-.5);
      const at=(x,y)=>samples[(y%size)*size+x%size];
      for(let i=0;i<field.length;i++) {
        const x=i%n*size/n,y=Math.floor(i/n)*size/n;
        const a=Math.floor(x),b=Math.floor(y),s=smooth(x-a),t=smooth(y-b);
        field[i]+=((at(a,b)*(1-s)+at(a+1,b)*s)*(1-t)+
          (at(a,b+1)*(1-s)+at(a+1,b+1)*s)*t)*Math.pow(4/size,.72);
      }
    }
    field.forEach((value,i)=>{
      image.data.set([...color,Math.max(0,value+.26)**2*145],i*4);
    });
    c.putImageData(image,0,0);
    return tile;
  }

  function create(ctx) {
    const sight=vision();
    let cache,patterns,unknown,memory,edge,particles,hasFog,hasMemory,panels,grid,neon,markers;
    function masks(w,h,u,v,ox,oy,sites) {
      hasFog=hasMemory=false;
      unknown=new Path2D();
      unknown.rect(-1,-1,w+2,h+2);
      memory=new Path2D();
      edge=new Path2D();
      grid=new Path2D();
      panels=Array.from({length:6},()=>new Path2D());
      particles=[];
      markers=[];
      const sectors=new Set();
      for(const site of sites) {
        if(!site.resource||sight.state(site.x,site.y)) continue;
        const x=ox+(site.x-site.y)*u,y=oy+(site.x+site.y)*v;
        const sector=key(Math.floor(site.x/4),Math.floor(site.y/4));
        if(x<-u||x>w+u||y<-v||y>h+v||sectors.has(sector)) continue;
        sectors.add(sector);
        markers.push([x,y]);
      }
      const period=9*u;
      const origin=ox+oy*.37;
      const start=origin-Math.ceil(origin/period)*period;
      const cycles=Math.ceil((w+h*.37-start)/period);
      const length=period*cycles/(1+.37**2);
      neon=ctx.createLinearGradient(start,0,start+length,length*.37);
      const colors=['#ba51ff','#9350ff','#548bff','#00d9ff','#12baff','#745bff'];
      for(let i=0;i<=cycles*colors.length;i++) neon.addColorStop(i/(cycles*colors.length),colors[i%colors.length]);
      const transform=new DOMMatrix([u,v,-u,v,ox,oy]);
      const discovered=new Path2D(), dim=new Path2D();
      const segment=(x,y,dx,dy)=>{
        const a=ox+(x-y)*u,b=oy+(x+y)*v,step=(dx-dy)*u;
        edge.moveTo(a,b);
        edge.lineTo(a+step,b+v);
        // Group the rising glass fragments by phase to animate them in batches.
        for(let i=0;i<5;i++) {
          const seed=Math.abs(Math.sin(x*143+y*57+dx*31+i*17)*43758);
          const path=panels[Math.floor(seed)%panels.length];
          const height=u*(.1+.87*(seed%1)**3);
          const px=a+step*i/5,py=b+v*i/5;
          path.moveTo(px,py);
          path.lineTo(px,py-height);
          path.lineTo(px+step/5,py-height+v/5);
          path.lineTo(px+step/5,py+v/5);
          path.closePath();
          if(seed%3<1) path.rect(px,py-height,u*.012,-height*.85);
          if(seed%4<1) path.rect(px,py-height*.95,step*.18,-u*.18);
        }
      };
      // Intersect each grid row with the viewport, not the extent of the map.
      const left=-ox/u-2,right=(w-ox)/u+2,top=-oy/v-2,bottom=(h-oy)/v+2;
      for(let y=Math.ceil((top-right)/2);y<=(bottom-left)/2;y++) {
        const start=Math.ceil(Math.max(left+y,top-y)),end=Math.floor(Math.min(right+y,bottom-y));
        let knownStart,dimStart;
        for(let x=start;x<=end+1;x++) {
          const state=x>end?0:sight.state(x,y);
          if(state) {
            knownStart??=x;
            if(!sight.state(x-1,y)) segment(x-.5,y-.5,0,1);
            if(!sight.state(x+1,y)) segment(x+.5,y-.5,0,1);
            if(!sight.state(x,y-1)) segment(x-.5,y-.5,1,0);
            if(!sight.state(x,y+1)) segment(x-.5,y+.5,1,0);
          } else {
            if(knownStart!==undefined) {
              discovered.rect(knownStart-.5,y-.5,x-knownStart,1);
              knownStart=undefined;
            }
            if(x<=end) {
              hasFog=true;
              const seed=(Math.imul(x,73856093)^Math.imul(y,19349663))>>>0;
              const a=ox+(x-y)*u,b=oy+(x+y)*v;
              grid.moveTo(a-u,b);grid.lineTo(a,b-v);grid.lineTo(a+u,b);
              if(seed%3===0) particles.push([ox+(x-y+seed%89/100-.45)*u,oy+(x+y)*v,seed]);
            }
          }
          if(state===1) dimStart??=x;
          else if(dimStart!==undefined) {
            hasMemory=true;
            dim.rect(dimStart-.5,y-.5,x-dimStart,1);
            dimStart=undefined;
          }
        }
      }
      unknown.addPath(discovered,transform);
      memory.addPath(dim,transform);
    }
    function draw(now,w,h,u,v,ox,oy,sites) {
      const view=[sight.revision,w,h,u,ox,oy].join('/');
      if(cache!==view) {
        masks(w,h,u,v,ox,oy,sites);
        cache=view;
      }
      if(hasMemory) {
        ctx.save();
        ctx.clip(memory);
        ctx.globalCompositeOperation='saturation';
        ctx.fillStyle='#000a';ctx.fillRect(0,0,w,h);
        ctx.globalCompositeOperation='source-over';
        ctx.fillStyle='#05071c8c';ctx.fillRect(0,0,w,h);
        ctx.restore();
      }
      if(!hasFog) return;
      ctx.save();
      ctx.clip(unknown,'evenodd');
      ctx.fillStyle='#01051ab8';ctx.fillRect(0,0,w,h);
      ctx.strokeStyle='#477fde1a';ctx.lineWidth=.85;ctx.stroke(grid);
      patterns??=[ctx.createPattern(clouds([95,137,211]),'repeat'),ctx.createPattern(clouds([127,76,199]),'repeat')];
      for(const [i,pattern] of patterns.entries()) {
        const scale=u*(i?13:19)/256;
        pattern.setTransform(new DOMMatrix([scale,scale*(i?.12:-.14),0,scale*(i?.47:.68),ox+now*u*(i?-.00013:.00008),oy+now*v*(i?.00008:-.00005)]));
        ctx.fillStyle=pattern;ctx.fillRect(0,0,w,h);
      }
      for(const [x,y,seed] of particles) {
        const t=(now/4300+seed%101/101)%1;
        ctx.globalAlpha=.72*Math.sin(t*Math.PI);
        ctx.fillStyle=['#8daaff','#4dfaff','#ee79ff'][seed%7%3];
        const size=Math.max(1,Math.min(3,u*.042));
        ctx.fillRect(x,y+(.5-t)*v,size,size*(seed%5?1:3));
      }
      ctx.globalAlpha=.8+.12*Math.sin(now*.002);
      ctx.strokeStyle=ctx.fillStyle='#a4d9ff';
      ctx.lineWidth=1.2;
      ctx.textAlign='center';ctx.textBaseline='middle';
      const r=Math.min(35,u*.5);
      ctx.font=`bold ${r}px Consolas,monospace`;
      ctx.shadowColor='#629aff';ctx.shadowBlur=12;
      for(const [x,y] of markers) {
        ctx.beginPath();ctx.moveTo(x-r,y);ctx.lineTo(x,y-r*.75);
        ctx.lineTo(x+r,y);ctx.lineTo(x,y+r*.75);ctx.closePath();ctx.stroke();
        ctx.fillText('?',x,y);
      }
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation='lighter';
      ctx.lineCap='round';
      ctx.strokeStyle=patterns[0];
      ctx.lineWidth=u*1.3;ctx.globalAlpha=.22;ctx.stroke(edge);
      ctx.lineWidth=u*.68;ctx.globalAlpha=.32;ctx.stroke(edge);
      ctx.strokeStyle=ctx.fillStyle=neon;
      for(const [i,path] of panels.entries()) {
        ctx.globalAlpha=.095+.065*Math.sin(now*.002+i);
        ctx.fill(path);
        ctx.lineWidth=.85;ctx.stroke(path);
      }
      for(const [width,alpha] of [[1.1,.025],[.77,.035],[.51,.05],[.32,.07],[.18,.11],[.09,.22],[.032,.86]]) {
        ctx.globalAlpha=alpha;
        ctx.lineWidth=Math.max(1.4,width*u);
        ctx.stroke(edge);
      }
      ctx.globalAlpha=.42;ctx.strokeStyle='#e7f6ff';ctx.lineWidth=.9;ctx.stroke(edge);
      ctx.restore();
    }
    return {update:sight.update,advance:sight.advance,state:sight.state,draw};
  }
  return {create,vision};
})(typeof module!=='undefined'?require('./sim.js'):Sim);

if(typeof module!=='undefined') module.exports=Fog;
