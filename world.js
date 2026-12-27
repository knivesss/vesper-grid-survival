'use strict';

const World = (() => {
  const canvas = document.querySelector('#field');
  const ctx = canvas.getContext('2d'), floor = document.createElement('canvas');
  const g = floor.getContext('2d');
  let fog=Fog.create(ctx), visionKey;
  const camera = { x: 0, y: 0, zoom: 1 };
  const shades = ['#ff101c', '#ff7833', '#ec47ff', '#ffbd39', '#ef1842', '#ff694f'];
  const resources={
    source:{color:'#ffad36',secondary:'#ffe599'},
    tech:{color:'#ae70ff',secondary:'#e1aaff'}
  };
  const tau = Math.PI * 2;
  const noise = (x,y) => ((Math.imul(x, 73781) ^ Math.imul(y, 229627)) >>> 0) % 997 / 997;
  const slope = .577, chunkSize = 10, terrainBudget = 64*1024*1024;
  const terrain = new Map();
  let terrainBytes = 0;
  let w, h, u, v, ox, oy, lastKey, boardKey, board, routing, links = [], objects = [];
  let components=[];
  let bursts = [], beams = [], picks = [];
  let findPickup;
  const turrets = new Map(), hits = new Map();
  const connectedAt=new Map();
  const startup=1000;
  const gunRadius=Sim.footprint(0)[0]*2, creepLift=.12;
  const radius = b => u*(b.size??(Sim.isWall(b.kind)?1:Sim.footprint(b.kind)[0]*2));
  function bearing(b,tx,ty) {
    const dx=tx-b.x, dy=ty-b.y;
    const elevation=Hardware.height[b.kind]*gunRadius/100-creepLift;
    return Math.atan2(dx+dy+elevation/.577,dx-dy);
  }
  const project = (x,y) => [ox + (x-y)*u, oy + (x+y)*v];
  function unproject(px,py) {
    const a = (px-ox)/u, b = (py-oy)/v;
    return [(b+a)/2,(b-a)/2];
  }
  function pan(dx,dy) {
    camera.x -= (dx/u + dy/v)/2;
    camera.y -= (dy/v - dx/u)/2;
  }
  function zoom(factor, x=w/2, y=h/2) {
    const old = camera.zoom;
    camera.zoom = Math.max(.32,Math.min(5,old*factor));
    pan((x-w/2)*(1-camera.zoom/old),(y-h*.49)*(1-camera.zoom/old));
  }
  function center({x=0,y=0,zoom=1}={}) { Object.assign(camera,{x,y,zoom}); }
  function line(c,points,color,width=1) {
    c.strokeStyle=color;
    c.lineWidth=width;
    c.beginPath();
    for (const p of points) c.lineTo(...p);
    c.stroke();
  }
  function ellipse(c,x,y,r,color,width=1,fill=false) {
    c.beginPath();
    c.ellipse(x,y,r,r*slope,0,0,tau);
    if (fill) { c.fillStyle=color; c.fill(); }
    else { c.strokeStyle=color; c.lineWidth=width; c.stroke(); }
  }
  function strip(path,x,y,length) {
    const a=x-y,b=(x+y)*slope;
    path.moveTo(a,b-slope);
    path.lineTo(a+1,b);
    path.lineTo(a+1-length,b+length*slope);
    path.lineTo(a-length,b+(length-1)*slope);
    path.closePath();
  }
  function circuits(players) {
    const layers=new Map();
    const pads=[];
    const scale=1/board.pitch;
    for(const {owner,points,role,lane,id,terminal,intake,contact,channel} of board.paths) {
      const fan=role==='fan', power=!fan&&lane===0;
      if(u<28&&!terminal&&((fan&&lane!==0)||lane>2)) continue;
      const [a,b]=points[0], [p,q]=points.at(-1);
      const x=ox+a*u*scale,y=oy+b*v*scale;
      const margin=points.length*u*scale;
      if(x<-margin||x>w+margin||y<-margin||y>h+margin) continue;
      const wire=Sim.colors[channel]||(connectedAt.has(id)&&!fan?'#ffffff':players[owner].circuit);
      if(!layers.has(wire)) layers.set(wire,{main:new Path2D(),rails:new Path2D(),fine:new Path2D()});
      const layer=layers.get(wire);
      if(contact) pads.push([ox+contact[0]*u*scale,oy+contact[1]*v*scale,power?.054:.033,wire]);
      const trace=power?layer.main:lane%2?layer.fine:layer.rails;
      const output=!channel&&connectedAt.has(id)&&(!fan||terminal&&lane===0);
      const pulse=power||output||(intake&&terminal&&u>28)?new Path2D():null;
      trace.moveTo(x,y);
      if(pulse) pulse.moveTo(a*scale,b*scale);
      let length=0;
      for(let i=1;i<points.length;i++) {
        const [cx,cy]=points[i];
        if(output) {
          const [px,py]=points[i-1];
          length+=Math.hypot(cx-px,cy-py)*scale;
        }
        if(i<points.length-1) {
          const [ax,ay]=points[i-1],[bx,by]=points[i+1];
          if(ax+bx===2*cx&&ay+by===2*cy) continue;
        }
        trace.lineTo(ox+cx*u*scale,oy+cy*v*scale);
        if(pulse) pulse.lineTo(cx*scale,cy*scale);
      }
      if(pulse) links.push({pulse,distance:id*.19+lane*.45,color:wire,intake,output,id,length,lane,fan});
      if(fan&&!terminal) pads.push([ox+p*u*scale,oy+q*v*scale,lane===0?.034:.024,wire]);
      if(role==='tap') pads.push([x,y,.033,wire]);
    }
    g.save();
    g.lineCap='round';g.lineJoin='round';
    const width=Math.max(.72,Math.min(1.65,u*.013));
    function stroke(path,color,size) {
      g.lineWidth=size*width;g.strokeStyle=color;g.stroke(path);
    }
    // Batch the light spill under the copper, leaving dark space between traces.
    g.globalCompositeOperation='lighter';
    layers.forEach(({main,rails},color)=>{
      g.shadowBlur=Math.min(u*.16,18);
      g.shadowColor=color;
      stroke(main,color+'40',2.5);
      stroke(rails,color+'21',1.5);
      g.shadowBlur=0;
      stroke(main,color+'14',3.5);
    });
    g.globalCompositeOperation='source-over';
    layers.forEach(({main,rails,fine},color)=>{
      stroke(fine,color+'a0',.8);
      stroke(rails,color+'dc',.9);
      stroke(rails,'#ffffff64',.5);
      stroke(main,color,1.24);
      stroke(main,'#ffffffcc',.55);
    });
    for(const [x,y,size,color] of pads) {
      ellipse(g,x,y,Math.max(.92,u*size),color,1,true);
    }
    for(const [x,y] of board.holes) ellipse(g,ox+x*u*scale,oy+y*v*scale,u*.045,'#cccccc',width);
    g.restore();
  }
  function plate(c,x,y,w,h,fill) {
    const cut=.24;
    c.beginPath();
    c.moveTo(x+cut,y); c.lineTo(x+w-cut,y); c.lineTo(x+w,y+cut);
    c.lineTo(x+w,y+h-cut); c.lineTo(x+w-cut,y+h); c.lineTo(x,y+h);
    c.lineTo(x,y+cut); c.closePath();
    c.fillStyle=fill; c.fill();
    c.strokeStyle='#858d920d'; c.lineWidth=.025; c.stroke();
  }
  function resourceSurround(c,{x,y,kind,size},scale) {
    const r=size===2?1.28:.65+(size??.5)*.27;
    const color=resources[kind].color;
    const stain=c.createRadialGradient(x,y,r*.15,x,y,r);
    stain.addColorStop(0,color+'35'); stain.addColorStop(.62,color+'20'); stain.addColorStop(1,color+'00');
    c.fillStyle=stain; c.fillRect(x-r,y-r,2*r,2*r);
    if(scale<=12) return;
    c.save();
    c.translate(x,y);
    if(kind==='source') {
      for(let i=0;i<4;i++) {
        c.fillStyle=i%2?'#a262352c':'#bd844640';
        c.fillRect(-r*.42+i*r*.23,r*.47,r*.13,r*.26);
        c.rotate(Math.PI/2);
      }
    } else {
      for(let i=0;i<4;i++) {
        const a=r*.68,b=r*.38;
        line(c,[[-b,-a],[-a,-a],[-a,-b]],color+'63',.037);
        c.rotate(Math.PI/2);
      }
    }
    c.restore();
  }
  function terrainDetails(c,surface,x0,y0,scale) {
    const n=chunkSize;
    c.save();
    c.clip(surface);
    c.transform(1,slope,-1,slope,-x0+y0,-(x0+y0)*slope);
    // Use world-space seeds, including neighbors whose artwork can cross a chunk edge.
    for(let x=x0-5;x<=x0+n;x+=5) for(let y=y0-5;y<=y0+n;y+=5) {
      const seed=noise(x+19,y-51);
      if(seed<.22) continue;
      const a=x-1+noise(x-24,y+7)*3,b=y-1+noise(x+8,y+22)*3;
      const w=1.7+noise(x-49,y+8)*2,h=.95+noise(x+32,y-67)*1.7;
      plate(c,a,b,w,h,seed<.49?'#020810':seed<.72?'#041321':'#030e18');
      if(scale>=48&&seed>.58) {
        line(c,[[a+.27,b+h-.23],[a+w*.66,b+h-.23]],'#a1a6a41a',.021);
        line(c,[[a+.23,b+.42],[a+.23,b+h*.56]],'#080c1060',.037);
      }
    }
    if(scale>12) {
      const x=x0+Math.floor(noise(x0+27,y0-69)*6)+2;
      const y=y0+Math.floor(noise(x0-31,y0+17)*6)+2;
      const alongX=noise(x0-72,y0+43)>.5;
      if([-1,0,1].every(i=>Sim.tile(x+(alongX?i:0),y+(alongX?0:i))==='flat')) {
        c.save();
        c.translate(x,y);
        if(!alongX) c.rotate(Math.PI/2);
        c.fillStyle='#11749742'; c.fillRect(-1.42,-.25,2.84,.5);
        for(const side of [-1,1]) {
          line(c,[[-1.42,side*.25],[-.62,side*.25]],'#43c9f594',.022);
          line(c,[[.62,side*.25],[1.42,side*.25]],'#43c9f594',.022);
        }
        line(c,[[-.26,-.13],[0,0],[-.26,.13]],'#60eaffc9',.043);
        line(c,[[.1,-.13],[.36,0],[.1,.13]],'#60eaffc9',.043);
        c.restore();
      }
    }
    c.restore();
  }
  function mountainMesh(x0,y0,kindAt) {
    const tiles=[], vertices=new Map();
    // Sample shared half-tile vertices in world space so neighboring chunks meet.
    function vertex(x,y) {
      const key=(2*x+1)*(2*chunkSize+1)+2*y+1;
      if(vertices.has(key)) return vertices.get(key);
      let inset=2;
      for(let i=Math.ceil(x-2.5);i<=x+2.5;i++) for(let j=Math.ceil(y-2.5);j<=y+2.5;j++) {
        if(kindAt(i,j)==='mountain') continue;
        const dx=Math.max(0,Math.abs(x-i)-.5), dy=Math.max(0,Math.abs(y-j)-.5);
        inset=Math.min(inset,Math.sqrt(dx*dx+dy*dy));
      }
      const wx=x0+x, wy=y0+y;
      const relief=Sim.mountainRelief(wx,wy), grain=noise(2*wx+17,2*wy-31);
      const summit=Number.isInteger(wx)&&Number.isInteger(wy);
      const shoulder=Math.sqrt(inset*.5)*(.38+1.65*relief+.32*grain);
      const z=shoulder+(summit ? .12+.94*grain**2 : 0);
      const offset=inset ? (noise(2*wx-43,2*wy+7)-.5)*.34 : 0;
      const p={x:wx-wy+offset,y:(wx+wy)*slope-z,depth:wx+wy,z};
      vertices.set(key,p);
      return p;
    }
    for(let x=0;x<chunkSize;x++) for(let y=0;y<chunkSize;y++) {
      if(kindAt(x,y)!=='mountain') continue;
      const faces=[];
      function triangle(a,b,c) {
        // Cull the far side of each ridge and light the remaining facets from the upper left.
        if((b.x-a.x)*(c.y-a.y)<=(b.y-a.y)*(c.x-a.x)) return;
        const dx=(b.z-a.z)*(c.depth-a.depth)-(c.z-a.z)*(b.depth-a.depth);
        const dy=(b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z);
        const light=(.38+dx*.8+dy*.42)/Math.hypot(.5,dx,dy);
        const top=Math.min(a.y,b.y,c.y), bottom=Math.max(a.y,b.y,c.y);
        const height=Math.max(a.z,b.z,c.z);
        const lighting=Math.max(0,Math.min(1,(light+.5)*.8));
        const path=new Path2D();
        path.moveTo(a.x,a.y);
        function edge(p,q) {
          // Both faces sharing a long descent must bend at the same point.
          if(Math.abs(p.z-q.z)>.72) {
            const high=p.z>q.z?p:q, low=high===p?q:p;
            const t=.46+.3*noise(2*high.depth,Math.round(low.x*17));
            const bend=(noise(Math.round(low.x*31),2*low.depth)-.5)*.2;
            path.lineTo(high.x+(low.x-high.x)*t+bend,high.y+(low.y-high.y)*t);
          }
          path.lineTo(q.x,q.y);
        }
        edge(a,b); edge(b,c); edge(c,a); path.closePath();
        faces.push({path,depth:a.depth+b.depth+c.depth,lighting,height,top,bottom});
      }
      for(let i=x-.5;i<=x;i+=.5) for(let j=y-.5;j<=y;j+=.5) {
        const a=vertex(i,j),b=vertex(i+.5,j),c=vertex(i+.5,j+.5),d=vertex(i,j+.5);
        if(a.z+c.z>b.z+d.z) {
          triangle(a,b,c); triangle(a,c,d);
        } else {
          triangle(a,b,d); triangle(b,c,d);
        }
      }
      tiles.push({x:x0+x,y:y0+y,faces});
    }
    return tiles.length?{tiles}:null;
  }
  function bakeTerrain(x0,y0,scale) {
    const n=chunkSize;
    const image=document.createElement('canvas'), c=image.getContext('2d');
    const left=-n*scale-2, top=-Math.ceil(slope*scale)-2;
    image.width=-2*left;
    image.height=Math.ceil((2*n-1)*slope*scale)-top+2;
    c.setTransform(scale,0,0,scale,-left,-top);

    const rim=new Path2D(), surface=new Path2D(), seams=new Path2D();
    rim.moveTo(0,-slope); rim.lineTo(n,(n-1)*slope);
    rim.lineTo(0,(2*n-1)*slope); rim.lineTo(-n,(n-1)*slope); rim.closePath();
    const tiles=[], deposits=[], cliffs=new Path2D();
    const kinds=Array.from({length:n+6},(_,x)=>Array.from({length:n+6},(_,y)=>Sim.tile(x0+x-3,y0+y-3)));
    const kindAt=(x,y)=>kinds[x+3][y+3];
    for(let x=0;x<n;x++) {
      let start=0;
      for(let y=0;y<=n;y++) {
        const kind=y===n?'void':kindAt(x,y);
        if(kind==='void') {
          if(y>start) strip(surface,x,start,y-start);
          start=y+1;
          continue;
        }
        if(kind==='flat') tiles.push([x0+x,y0+y]);
        else if(kind!=='mountain') {
          const node=Sim.deposit(x0+x,y0+y,kind);
          if(node) deposits.push({...node,offline:true,resource:true});
        }
        strip(seams,x,y,1);
        const a=x-y,b=(x+y)*slope;
        if(scale>=24) {
          seams.moveTo(a-.5,b-slope/2); seams.lineTo(a+.5,b+slope/2);
          seams.moveTo(a+.5,b-slope/2); seams.lineTo(a-.5,b+slope/2);
        }
        for(const side of [-1,1]) for(const direction of [-1,1]) {
          const neighbor=side===direction ? kindAt(x+direction,y) : kindAt(x,y+direction);
          if(neighbor!=='void') continue;
          cliffs.moveTo(a,b+direction*slope); cliffs.lineTo(a+side,b);
        }
      }
    }
    c.save();
    c.clip(rim);
    // Faces extend downhill into adjacent chunks; bake the overlap into the receiving chunk.
    for(let x=-3;x<=n;x++) for(let y=-3;y<=n;y++) {
      const kind=kindAt(x,y);
      if(kind==='void') continue;
      const a=x-y,b=(x+y)*slope;
      for(const side of [-1,1]) {
        if(kindAt(x+(side===1),y+(side===-1))!=='void') continue;
        // Shear the wall so its light falls the same distance below the entire rim.
        c.save();
        c.transform(side,-slope,0,1,a,b+slope);
        const depth=4*slope;
        const gradient=c.createLinearGradient(0,0,0,depth);
        gradient.addColorStop(0,'#0087b3'); gradient.addColorStop(.1,'#00233b');
        gradient.addColorStop(.4,'#010611'); gradient.addColorStop(.76,'#100b0b');
        gradient.addColorStop(1,'#100b0b00');
        c.fillStyle=gradient;
        c.fillRect(0,0,1,depth);
        const strands=c.createLinearGradient(0,0,0,depth);
        strands.addColorStop(0,'#67ffff'); strands.addColorStop(.45,'#008cce25');
        strands.addColorStop(.88,'#ff9826aa'); strands.addColorStop(1,'#ff982600');
        c.fillStyle=strands;
        for(let i=0;i<10;i++) {
          const seed=noise((x0+x)*10+i,y0+y+side*13);
          c.globalAlpha=.18+.66*seed;
          c.fillRect(i/10,0,1/scale,depth*(seed>.62?1:.14+seed));
        }
        c.restore();
      }
    }
    c.restore();
    c.fillStyle='#020b14'; c.fill(surface);
    terrainDetails(c,surface,x0,y0,scale);
    c.strokeStyle='#10608c66'; c.lineWidth=Math.max(1/scale,.014); c.stroke(seams);
    c.lineCap='round';
    for(const [width,color] of [[.22,'#00cfff14'],[.1,'#00dfff38'],[.05,'#00eaff'],[.023,'#baffff']]) {
      c.strokeStyle=color; c.lineWidth=Math.max(1/scale,width); c.stroke(cliffs);
    }
    const peaks=mountainMesh(x0,y0,kindAt);
    return {image,surface,tiles,deposits,peaks,left,top,bytes:image.width*image.height*4};
  }
  function drawTerrain(surface,occupied,dpr,isLive) {
    const n=chunkSize, scale=[12,24,48,96].find(step=>step>=u*dpr)||96;
    const bottom=h+4*u; // Mountain peaks can extend above their tiles into view.
    const xmin=Math.floor(unproject(-u,-u)[0]/n), xmax=Math.floor(unproject(w+u,bottom)[0]/n);
    const ymin=Math.floor(unproject(w+u,-u)[1]/n), ymax=Math.floor(unproject(-u,bottom)[1]/n);
    const visible=[];
    for(let cx=xmin;cx<=xmax;cx++) for(let cy=ymin;cy<=ymax;cy++) {
      const x=cx*n,y=cy*n;
      const [a,b]=project(x,y);
      if(a+n*u<-u||a-n*u>w+u||b+(2*n-1)*v<-u||b-v>bottom) continue;
      const key=`${cx}/${cy}/${scale}`;
      let chunk=terrain.get(key);
      if(chunk) terrain.delete(key);
      else {
        chunk=bakeTerrain(x,y,scale);
        terrainBytes+=chunk.bytes;
      }
      terrain.set(key,chunk);
      const {image,left,top}=chunk, ratio=u/scale;
      g.drawImage(image,a+left*ratio,b+top*ratio,image.width*ratio,image.height*ratio);
      surface.addPath(chunk.surface,new DOMMatrix([u,0,0,u,a,b]));
      for(const deposit of chunk.deposits) if(!occupied.has(`${deposit.x},${deposit.y}`)) objects.push(deposit);
      visible.push(chunk);
    }
    // Keep the current view resident even if it alone exceeds the cache budget.
    while(terrainBytes>terrainBudget&&terrain.size>visible.length) {
      const key=terrain.keys().next().value;
      terrainBytes-=terrain.get(key).bytes;
      terrain.delete(key);
    }
    const faces=[];
    for(const {peaks} of visible) {
      if(!peaks) continue;
      for(const tile of peaks.tiles) {
        const [x,y]=project(tile.x,tile.y);
        if(x<-u||x>w+u||y<-v||y>bottom+v) continue;
        const powered=!!findPickup(tile.x,tile.y,isLive);
        for(const face of tile.faces) faces.push({face,powered});
      }
    }
    // Depth order spans chunks so far slopes never cover nearer terrain.
    faces.sort((a,b)=>a.face.depth-b.face.depth);
    g.save(); g.translate(ox,oy); g.scale(u,u);
    g.lineWidth=Math.max(.8/u,.018); g.lineJoin='round';
    for(const {face:{path,lighting,height,top,bottom},powered} of faces) {
      const rise=Math.min(1,height/1.2);
      const light=lighting*rise;
      g.fillStyle=`rgb(3,${Math.round(8+light*19)},${Math.round(18+light*24)})`;
      g.fill(path);
      // Let the wireframe fade down the slopes rather than outlining the tile grid.
      const edge=g.createLinearGradient(0,top,0,bottom);
      edge.addColorStop(0,powered?'#a2ffff':'#38f5ff');
      edge.addColorStop(.55,powered?'#16ceff':'#089fc8');
      edge.addColorStop(1,'#03355340');
      g.globalAlpha=rise*(.7+.3*lighting)*Math.min(1,.18+bottom-top);
      g.strokeStyle=edge; g.stroke(path);
      g.globalAlpha=1;
    }
    g.restore();
    return visible;
  }
  const domain=document.createElement('canvas').getContext('2d');
  function powerDomain(buildings,me,dpr) {
    const area=new Path2D();
    for(const b of buildings) {
      if(b.owner!==me.id||b.offline||(b.kind!=='core'&&b.kind!=='relay')) continue;
      const [x,y]=project(b.x,b.y), r=Sim.items[b.kind].range*u*Math.SQRT2;
      area.moveTo(x+r,y);
      area.ellipse(x,y,r,r*slope,0,0,tau);
    }
    if(domain.canvas.width!==floor.width||domain.canvas.height!==floor.height) {
      domain.canvas.width=floor.width;
      domain.canvas.height=floor.height;
    }
    domain.setTransform(dpr,0,0,dpr,0,0);
    domain.clearRect(0,0,w,h);
    domain.strokeStyle=me.color+'aa';
    domain.lineWidth=3;
    domain.stroke(area);
    // Erase every stroke inside the union, leaving only its outer edge.
    domain.globalCompositeOperation='destination-out';
    domain.fill(area);
    domain.globalCompositeOperation='source-over';
    g.fillStyle=me.color+'10';
    g.fill(area);
    g.drawImage(domain.canvas,0,0,w,h);
  }
  function grid(s,dpr,buildings,builder) {
    g.fillStyle='#01040a'; g.fillRect(0,0,w,h);
    for(let i=0;i<w*h/1400;i++) {
      g.fillStyle=i%3?'#555555':'#333333';
      g.fillRect(noise(i,3)*w,noise(4,i)*h,1.3,1.3);
    }
    const occupied = new Set(s.buildings.map(b=>`${b.x},${b.y}`));
    const surface=new Path2D();
    objects=[]; links=[];
    const visible=drawTerrain(surface,occupied,dpr,id=>buildings.has(id)&&!buildings.get(id).offline);
    g.save();g.clip(surface);
    g.save();
    g.transform(u,v,-u,v,ox,oy);
    for(const b of s.buildings) {
      if(b.offline||!resources[b.kind]) continue;
      const [x,y]=project(b.x,b.y);
      if(x>=-2*u&&x<=w+2*u&&y>=-2*v&&y<=h+2*v) resourceSurround(g,b,u*dpr);
    }
    g.restore();
    if(builder) powerDomain(s.buildings,builder,dpr);
    circuits(s.players);
    components=[];
    for(const {tiles} of visible) for(const [x,y] of tiles) {
      for(const [tx,ty,type,size] of Circuits.contactPoints(x,y)) {
        const key=Circuits.key(tx,ty);
        if(board.blockedPads.has(key)) continue;
        const px=ox+tx*u/board.pitch,py=oy+ty*v/board.pitch,r=u*size*1.6;
        if(px<-2*r||px>w+2*r||py<-r||py>h+3*r) continue;
        const color=s.players[board.connectedPads.get(key)]?.circuit;
        components.push({type,color,px,py,r});
        ellipse(g,px,py,r*1.4,'#00000099',1,true);
      }
    }
    g.restore();
    objects.push(...s.buildings.map(b=>({id:b.id,x:b.x,y:b.y})));
    objects.sort((a,b)=>a.x+a.y-b.x-b.y);
  }

  function virus(kind) {
    const image=document.createElement('canvas');
    image.width=image.height=128;
    const c=image.getContext('2d'), color=shades[kind];
    c.translate(64,64);
    const glow=c.createRadialGradient(0,0,5,0,0,64);
    glow.addColorStop(0,color); glow.addColorStop(.4,color+'99'); glow.addColorStop(1,color+'00');
    c.fillStyle=glow; c.fillRect(-64,-64,128,128);
    const n=[8,5,6,4,10,12][kind];
    for(let i=0;i<n;i++) {
      c.rotate(tau/n);
      line(c,[[0,0],[0,42]],'#29122d',7);
      line(c,[[0,18],[0,42]],color,3);
      c.fillStyle='#ffdab9'; c.fillRect(-2,39,4,4);
      c.beginPath(); c.moveTo(0,0); c.lineTo(-16,22); c.lineTo(0,31); c.lineTo(14,22);
      c.closePath(); c.fillStyle=i%2?'#541936':'#862756'; c.fill();
      c.strokeStyle=color; c.lineWidth=2; c.stroke();
    }
    c.fillStyle='#240f30'; c.beginPath(); c.arc(0,0,17,0,tau); c.fill();
    c.shadowColor=color;c.shadowBlur=10;
    c.fillStyle=color; c.fillRect(-14,-7,28,14);
    c.fillStyle='#fff'; c.fillRect(-9,-3,18,5);
    return image;
  }
  const viruses=shades.map((_,i)=>i===0?null:virus(i));
  const glows=new Map();
  function glow(x,y,r,color) {
    if(!glows.has(color)) {
      const img=document.createElement('canvas');
      img.width=img.height=128;
      const c=img.getContext('2d'), light=c.createRadialGradient(64,64,0,64,64,64);
      light.addColorStop(0,color+'98');light.addColorStop(.35,color+'42');light.addColorStop(1,color+'00');
      c.fillStyle=light;c.fillRect(0,0,128,128);
      if(glows.size>=32) glows.delete(glows.keys().next().value);
      glows.set(color,img);
    }
    ctx.drawImage(glows.get(color),x-r,y-r,r*2,r*2);
  }
  function effects(events) {
    const stamp=performance.now();
    for(const e of events) {
      const list=e.type==='death'||e.type==='destroy'?bursts:beams;
      if(e.type==='attack') hits.set(`${e.tx},${e.ty}`,stamp);
      if(e.towerId!=null&&turrets.get(e.towerId)?.shot!==stamp) {
        turrets.set(e.towerId,{angle:bearing(e,e.tx,e.ty),shot:stamp,last:stamp});
      }
      list.push({...e,stamp});
    }
    if(bursts.length>250) bursts=bursts.slice(-250);
    if(beams.length>400) beams=beams.slice(-400);
  }
  function turret(b,now) {
    const t=turrets.get(b.id)||{angle:.56,last:now,shot:-Infinity};
    if(now-t.shot>145&&!b.offline) {
      const goal=Number.isFinite(b.aimX)?bearing(b,b.aimX,b.aimY):.54+.48*Math.sin(now*.001+b.id*2);
      const delta=goal-t.angle;
      t.angle+=Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-(now-t.last)*.022));
    }
    t.last=now;
    turrets.set(b.id,t);
    return t;
  }
  let navigation;
  function drawRoute(ex,ey,now,color) {
    const points=Sim.creepPath(navigation,ex,ey).map(([x,y])=>project(x,y));
    if(points.length<2) return;
    line(ctx,points,color+'99',1.5);
    const spacing=Math.max(24,u*.86), size=Math.min(7,spacing*.17);
    let offset=now*.001*spacing%spacing;
    ctx.beginPath();
    for(let i=1;i<points.length;i++) {
      const [x,y]=points[i-1], [a,b]=points[i];
      const length=Math.hypot(a-x,b-y);
      if(!length) continue;
      const dx=(a-x)/length, dy=(b-y)/length;
      for(;offset<length;offset+=spacing) {
        const px=x+dx*offset, py=y+dy*offset;
        ctx.moveTo(px-size*(dx+.65*dy),py-size*(dy-.65*dx));
        ctx.lineTo(px,py);
        ctx.lineTo(px-size*(dx-.65*dy),py-size*(dy+.65*dx));
      }
      offset-=length;
    }
    ctx.strokeStyle=color;
    ctx.lineWidth=2;
    ctx.stroke();
  }
  function drawEnemies(s,now,blend,showDetails) {
    const incoming=new Set();
    const visible=[];
    for(const e of s.enemies) {
      const ex=e.x+(e.dx||0)*blend,ey=e.y+(e.dy||0)*blend;
      if(fog.state(ex,ey)!==2) continue;
      if(showDetails) drawRoute(ex,ey,now,shades[e.kind]);
      const [x,y]=project(ex,ey);
      const size=u*([.74,.61,.93,.63,1.08,1.46][e.kind]);
      if(x<-size||x>w+size||y<-size||y>h+size) {
        const dx=x-w/2,dy=y-h/2;
        const angle=Math.atan2(dy,dx),sector=Math.round(angle*12);
        if(!incoming.has(sector)) {
          incoming.add(sector);
          const scale=Math.min((w/2-16)/Math.abs(dx),Math.max(30,h/2-92)/Math.abs(dy));
          const a=w/2+dx*scale,b=h/2+dy*scale;
          glow(a,b,15,shades[e.kind]);
          line(ctx,[[a-9*Math.cos(angle+.6),b-9*Math.sin(angle+.6)],[a,b],
            [a-9*Math.cos(angle-.6),b-9*Math.sin(angle-.6)]],shades[e.kind],2);
        }
        continue;
      }
      const lift=Math.sin(now*.006+e.id)*size*.038;
      if(e.kind===0) {
        const cy=y-size*.3+lift;
        glow(x,cy,size*.62,shades[0]);
        Hardware.draw('virus',shades[0],null,null,x,cy,size*.54,now+e.id*340);
      }
      visible.push({e,x,y,size,lift});
    }
    return visible;
  }
  function combat(s,now,visible) {
    for(const {e,x,y,size,lift} of visible) {
      if(e.kind!==0) ctx.drawImage(viruses[e.kind],x-size/2,y-size*.67+(u>25?lift:0),size,size);
      if(e.hp<e.maxHp && u>28) {
        const top=y-size*(e.kind===0?.76:.58);
        ctx.fillStyle='#140b23';ctx.fillRect(x-size*.3,top,size*.6,3);
        ctx.fillStyle=shades[e.kind];ctx.fillRect(x-size*.3,top,size*.6*e.hp/e.maxHp,2);
      }
    }
    ctx.globalCompositeOperation='lighter';
    beams=beams.filter(e=>now-e.stamp<165);
    for(const e of beams) {
      if(fog.state(e.x,e.y)!==2||fog.state(e.tx,e.ty)!==2) continue;
      const age=(now-e.stamp)/165, family=Math.floor(e.kind/3);
      const [x,y]=project(e.x,e.y), [a,b]=project(e.tx,e.ty);
      const attack=e.type==='attack';
      const color=attack?shades[e.kind]:s.players[e.owner].secondary;
      ctx.globalAlpha=1-age;
      const end=b-u*(attack?.39:creepLift);
      glow(a,end,u*.62,color);
      let sx=x,sy=y-u*creepLift;
      if(e.towerId!=null) {
        const unit=radius(e)/100, angle=turrets.get(e.towerId)?.angle??bearing(e,e.tx,e.ty);
        const length=Hardware.barrels[e.kind];
        const barrel=length?(length-14*(1-age))*unit:0;
        sx+=barrel*Math.cos(angle);
        sy=y-Hardware.height[e.kind]*unit+barrel*Math.sin(angle)*.577;
        glow(sx,sy,u*.38,color);
      }
      const pts=[[sx,sy]];
      if(!attack&&family===2) for(let i=1;i<9;i++) pts.push([sx+(a-sx)*i/9+(Math.random()-.5)*u*.35,sy+(end-sy)*i/9]);
      pts.push([a,end]);
      if(e.pulse) {
        ellipse(ctx,x,y,u*e.pulse*Math.SQRT2*Math.sqrt(age),color,3);
      } else {
        line(ctx,pts,color+'50',family===4?11:6);
        line(ctx,pts,color,family===0?1.5:3);
        if(family!==0) line(ctx,pts,'white',1);
      }
      ellipse(ctx,a,b,u*(.12+age*(e.blast||.32)),color,2);
    }
    bursts=bursts.filter(e=>now-e.stamp<510);
    for(const e of bursts) {
      if(fog.state(e.x,e.y)!==2) continue;
      const age=(now-e.stamp)/510, [x,y]=project(e.x,e.y);
      ctx.globalAlpha=(1-age)**2;
      const big=e.kind===5||e.type==='destroy',size=u*(big?2:1);
      const color=e.type==='destroy'?'#ffffff':shades[e.kind];
      glow(x,y,size*1.3,color);
      ellipse(ctx,x,y,size*(age+.15),color,3);
      for(let i=0;i<(big?32:12);i++) {
        const angle=i*2.4, d=u*(.3+i*.12)*Math.sqrt(age);
        ctx.fillStyle=i%3?color:'#ffffff';
        if(e.kind===2||e.kind===4) ctx.fillRect(x+Math.sin(angle)*d*.45,y-d*1.6,u*.05,u*.34);
        else ctx.fillRect(x+Math.sin(angle)*d,y+Math.cos(angle)*d*.58-u*.45*Math.sin(age*Math.PI),u*.065,u*.12);
      }
    }
    ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over';
  }
  function draw(s,me,hover,kind,selected,blend,showDetails,energy) {
    const now=performance.now();
    const dpr=Math.min(devicePixelRatio,1.75);
    if(w!==innerWidth||h!==innerHeight||canvas.width!==Math.floor(innerWidth*dpr)) {
      w=innerWidth;h=innerHeight;
      canvas.width=floor.width=w*dpr; canvas.height=floor.height=h*dpr;
      ctx.scale(dpr,dpr);g.scale(dpr,dpr);lastKey=null;
    }
    u=Math.min(67,Math.max(33,Math.min(w/21,h/13)))*camera.zoom; v=u*slope;
    ox=w/2-(camera.x-camera.y)*u; oy=h*.49-(camera.x+camera.y)*v;
    const buildings=new Map(s.buildings.map(b=>[b.id,b]));
    const topology=s.buildings.map(b=>`${b.id}:${b.kind}:${b.x}:${b.y}:${b.owner}:${b.parent}:${b.offline?1:0}:${b.type}:${b.feed}`).join('/');
    const sightKey=topology+'/'+s.buildings.filter(b=>Sim.isTower(b.kind)).map(b=>b.path).join('/');
    if(sightKey!==visionKey) {
      fog.update(!me.type&&me.hp?[{kind:'survey',x:0,y:0}]:s.buildings,now);
      visionKey=sightKey;
    } else fog.advance(now);
    if(sightKey!==boardKey) {
      navigation={buildings:s.buildings};
      const returns=new Set();
      for(const source of s.buildings) if(source.kind==='source') {
        for(let b=source;b&&b.kind!=='core';b=buildings.get(b.parent)) {
          returns.add(b.id);
          if(!connectedAt.has(b.id)) connectedAt.set(b.id,now);
        }
      }
      for(const id of connectedAt.keys()) if(!returns.has(id)) connectedAt.delete(id);
      routing=Circuits.plan(s.buildings,Sim.tile);
      boardKey=sightKey;
    }
    // Keep the last complete board visible while routing a large expansion.
    while(routing&&(!board||performance.now()-now<6)) {
      const step=routing.next();
      if(step.done) {
        board=step.value;
        findPickup=Circuits.pickupIndex(board);
        routing=null;
        lastKey=null;
      }
    }
    const builder=kind!==null?me:null;
    const key=[u,ox,oy,builder?.id,s.players.map(p=>p.color+p.circuit),topology].join('/');
    if(key!==lastKey) {
      grid(s,dpr,buildings,builder);lastKey=key;
      for(const id of turrets.keys()) if(!buildings.has(id)) turrets.delete(id);
    }
    for(const [cell,stamp] of hits) if(now-stamp>220) hits.delete(cell);
    ctx.drawImage(floor,0,0,w,h);
    if(!me.type&&me.hp) ellipse(ctx,ox,oy,Sim.survey*u*Math.SQRT2,me.color,2);
    if(u>24) {
      ctx.save();
      ctx.globalCompositeOperation='lighter';
      ctx.lineCap='round';
      ctx.translate(ox,oy);ctx.scale(u,v);
      ctx.setLineDash([.14,3.4]);
      for(const {pulse,distance,color,intake,output,id,length,lane,fan} of links) {
        if(output) {
          if(!connectedAt.has(id)) continue;
          const travel=(now-connectedAt.get(id)-startup*.4)*.002-lane*.32;
          if(travel<0) continue;
          ctx.save();
          ctx.setLineDash([.2,travel<length?length+1:1.9]);
          // Supply links end at the generator, while its terminal fans start there.
          ctx.lineDashOffset=fan?-travel:travel+.2-length;
          ctx.strokeStyle='#ffffff77';ctx.lineWidth=.115;ctx.stroke(pulse);
          ctx.globalCompositeOperation='source-over';
          ctx.strokeStyle='#ffffff';ctx.lineWidth=.054;ctx.stroke(pulse);
          ctx.restore();
          continue;
        }
        ctx.lineDashOffset=distance*Math.SQRT2+now*(intake?.0015:-.0015);
        ctx.strokeStyle=color+'33';ctx.lineWidth=.062;ctx.stroke(pulse);
        ctx.strokeStyle=color;ctx.lineWidth=.022;ctx.stroke(pulse);
      }
      ctx.restore();
    }
    const color=me.color;
    const target=buildings.get(selected);
    if(!builder&&(target?.kind==='core'||target?.kind==='relay')) {
      ellipse(ctx,...project(target.x,target.y),Sim.items[target.kind].range*u*Math.SQRT2,s.players[target.owner].color+'aa');
    }
    if(showDetails) for(const b of s.buildings) {
      if(!Sim.isTower(b.kind)) continue;
      const [x,y]=project(b.x,b.y), r=Sim.stats(b.kind,b.path).range*u*Math.SQRT2;
      const tint=s.players[b.owner].color;
      if(b===target) ellipse(ctx,x,y,r,tint+'12',1,true);
      ellipse(ctx,x,y,r,tint+'aa');
    }
    let preview;
    if(hover) {
      const tint=kind!==null && Sim.check(s,me.id,kind,...hover)?'#ff5366':color;
      const [wx,wy]=kind===null?[.25,.25]:Sim.footprint(kind);
      const outline=[[-wx,-wy],[wx,-wy],[wx,wy],[-wx,wy]].map(([a,b])=>project(hover[0]+a,hover[1]+b));
      line(ctx,[...outline,outline[0]],tint,1.5);
      if(kind!==null) {
        if(showDetails&&Sim.isTower(kind)) {
          const range=Sim.stats(kind).range;
          ellipse(ctx,...project(...hover),range*u*Math.SQRT2,tint);
        }
        preview={kind,x:hover[0],y:hover[1],owner:me.id,preview:true,tint,type:energy};
      }
    }
    picks=[];
    Hardware.begin(w,h,dpr);
    for(const {type,color,px,py,r} of components) Hardware.draw(type,color,null,null,px,py,r);
    const overlays=[];
    for(const ref of preview?[...objects,preview]:objects) {
      const b=ref.id==null?ref:buildings.get(ref.id);
      const [x,y]=project(b.x,b.y);
      const core=b.kind==='core', tech=b.kind==='tech';
      const r=radius(b);
      if(x<-r*2||x>w+2*r||y<-r||y>h+3.2*r) continue;
      const player=s.players[b.owner],resource=resources[b.kind];
      const tint=resource?.color??(b.offline?'#aaaaaa':b.preview?b.tint:player.color);
      if(!b.resource&&!b.preview) {
        const extra=b.kind==='capacitor'?b.path.length*.285:b.kind==='relay'?(Hardware.relayStretch-1)*.73:0;
        if(fog.state(b.x,b.y)) picks.push({x,y:y-r*extra,r,extra,id:b.id,kind:b.kind});
        if(b.id===selected) {
          ctx.setLineDash([r*.5,r*.13,r*.08,r*.13]);ctx.lineDashOffset=now*.012;
          ellipse(ctx,x,y,r*(Sim.isWall(b.kind)?.73:1.31),tint,2);ctx.setLineDash([]);
        }
      }
      const tracking=typeof b.kind==='number'&&!b.preview?turret(b,now):null;
      const age=b.model&&!b.offline?now-connectedAt.get(b.id):0;
      const power=Math.min(1,age/startup);
      const pool=player&&Sim.bank(player,b.type);
      const charge=resource?(b.offline?0:b.model?power:1):
        b.kind==='capacitor'&&!b.preview?(b.offline?0:Math.min(1,pool.energy/pool.capacity)):1;
      const kick=tracking?Math.max(0,1-(now-tracking.shot)/165):0;
      if(!Sim.isWall(b.kind)) {
        ctx.save();
        ctx.translate(x,y+r*.09);
        ctx.scale(1,.577);
        glow(0,0,r*1.42,'#000000');
        if(!b.offline) {
          if(b.model) ctx.globalAlpha=power;
          glow(0,0,r*1.26,tint);
        }
        ctx.restore();
      }
      const secondary=resource?.secondary??(b.offline||b.preview&&b.tint!==color?tint:core?player.secondary:Sim.colors[b.type]||player.secondary);
      const time=b.model?noise(b.x,b.y)*9000+power*(age-startup*power/2):b.offline?0:now+(b.id||0)*340;
      const brightness=b.model?(b.offline?.46:.08+.92*Math.round(power*32)/32):b.preview?.55:b.offline?.36:1;
      Hardware.draw(b.kind,tint,secondary,b.path,x,y,r,time,tracking?.angle??.55,
        kick,charge,b.offline?null:board.contacts.get(b.id),u/board.pitch,brightness,player?.circuit,b.model,b.type,player?.panels);
      overlays.push({b,x,y,r,tint,secondary,core,tech,resource,kick,tracking});
    }
    navigation.fieldRadius=s.fieldRadius;
    const enemies=drawEnemies(s,now,blend,showDetails);
    Hardware.finish(ctx);
    for(const {b,x,y,r,tint,secondary,core,tech,resource,kick,tracking} of overlays) {
      if(!b.offline&&(core||b.kind==='relay'||tracking&&!Hardware.barrels[b.kind])) {
        const lift=core?Hardware.coreHeight[b.type]:b.kind==='relay'?146*Hardware.relayStretch:Hardware.height[b.kind];
        glow(x,y-r*lift/100,r*(.65+kick*.4),secondary);
      }
      if(kick&&Hardware.barrels[b.kind]) {
        const length=(Hardware.barrels[b.kind]-14*kick)*r/100;
        glow(x+length*Math.cos(tracking.angle),y-r*Hardware.height[b.kind]/100+length*Math.sin(tracking.angle)*.577,r*kick,secondary);
      }
      if(hits.has(`${b.x},${b.y}`)) glow(x,y-r*.55,r*1.6,'#ff433f');
      if(!core&&b.hp<b.maxHp) {
        ctx.fillStyle='#080808';ctx.fillRect(x-r*.7,y+r*.7,r*1.4,5);
        ctx.fillStyle=b.hp/b.maxHp>.4?tint:'#ff4555';
        ctx.fillRect(x-r*.7,y+r*.7+1,r*1.4*b.hp/b.maxHp,3);
      }
      if(b.offline&&u>25&&(!resource||showDetails)) {
        ctx.font='bold 11px Consolas,monospace';ctx.textAlign='center';ctx.fillStyle=tint;
        ctx.fillText(tech?'◆ TECH':resource?`ϟ +${Sim.generators[b.model].output} E/s · OFFLINE`:'NO LINK',x,y+r*.66+15);
      }
    }
    combat(s,now,enemies);
    fog.draw(now,w,h,u,v,ox,oy,objects);
  }
  function pick(px,py) {
    return picks.findLast(p=>{
      if(Sim.isWall(p.kind)) {
        const dx=(px-p.x)/u,dy=(py-p.y+.14*u)/v;
        return Math.abs(dx)<=.61&&Math.abs(dy-(p.kind==='wall'?dx:-dx))<.46;
      }
      return ((px-p.x)/p.r)**2+((py-p.y+p.r*.62)/(p.r*(1.24+p.extra)))**2<1;
    })?.id;
  }
  return {draw,pan,zoom,center,effects,pick,cell(x,y,kind){
      const scale=Sim.placementScale(kind);
      return unproject(x,y).map(n=>Math.round(n*scale)/scale);
    },
    reset(){fog=Fog.create(ctx);visionKey=lastKey=boardKey=board=routing=null;findPickup=null;bursts=[];beams=[];hits.clear();turrets.clear();connectedAt.clear();components=[];center();}};
})();
