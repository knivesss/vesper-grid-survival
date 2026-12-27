'use strict';

const Hardware = (() => {
  const T=THREE, tau=2*Math.PI, tilt=.577, rise=Math.sqrt(1-tilt*tilt);
  const relayStretch=.5/(2*Sim.footprint('relay')[0]);
  const barrels=[113,148,94,0,112,0,0,0,0,146,0,0,0,153,124,0,0,0];
  const height=[96,118,86,144,119,135,179,150,174,104,125,135,156,128,108,132,146,147];
  const ink='#101010', black='#202020', panel='#363636', steel='#595959', silver='#999999', white='#ffffff';
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true})||
    canvas.getContext('webgl',{alpha:true,antialias:true});
  if(!context) {
    const message='WebGL is required for the 3D board. Enable hardware acceleration and reload.';
    document.body.textContent=message;
    throw new Error(message);
  }
  const renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,1,100000);
  camera.position.set(0,tilt*40000,rise*40000);
  camera.lookAt(0,0,0);
  const key=new T.DirectionalLight(0xffffff,2.6), rim=new T.DirectionalLight(0xffffff,1.9);
  key.position.set(-4,7,3);rim.position.set(3,2,-4);
  scene.add(key,rim,new T.HemisphereLight(0xffffff,0x666666,1.05));
  const metal=new T.MeshLambertMaterial();
  const neon=new T.MeshBasicMaterial();
  const glass=new T.MeshBasicMaterial({transparent:true,opacity:.14,depthWrite:false});
  const energy=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{clock:{value:0}},
    vertexShader:`
      attribute vec3 edgeCoord;
      varying vec3 tint, localPoint, viewNormal, edgePoint;
      void main() {
        tint=instanceColor;
        localPoint=position;
        edgePoint=edgeCoord;
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        viewNormal=normalize(transformedNormal);
        #include <begin_vertex>
        #include <project_vertex>
      }`,
    fragmentShader:`
      uniform float clock;
      varying vec3 tint, localPoint, viewNormal, edgePoint;
      void main() {
        vec3 n=normalize(viewNormal);
        float rim=pow(1.0-abs(n.z),2.0);
        vec3 p=abs(edgePoint);
        float edge=min(p.x,min(p.y,p.z));
        float wire=1.0-smoothstep(.008,.049,edge);
        float sweep=pow(.5+.5*cos(localPoint.y*9.0-clock),8.0);
        float light=.11+.19*max(0.0,dot(n,vec3(-.55,.75,.36)))+.3*sweep;
        float glow=max(rim,wire);
        gl_FragColor=vec4(tint*(light+glow)+vec3(.16*glow),.66+.32*glow);
        #include <colorspace_fragment>
      }`
  });
  // One barycentric coordinate vanishes on each edge of a triangular face.
  function faceted(shape) {
    const edges=new Float32Array(shape.attributes.position.count*3);
    for(let i=0;i<edges.length;i+=9) edges[i]=edges[i+4]=edges[i+8]=1;
    shape.setAttribute('edgeCoord',new T.BufferAttribute(edges,3));
    return shape;
  }
  const strand=Array.from({length:17},(_,i)=>{
    const a=i*tau/16;
    return new T.Vector3(.36*Math.cos(a),i/8-1,.36*Math.sin(a));
  });
  const helix=new T.TubeGeometry(new T.CatmullRomCurve3(strand),16,.135,3).toNonIndexed();
  helix.computeVertexNormals();
  const shapes={
    box:new T.BoxGeometry(),
    gem:new T.OctahedronGeometry(1),
    cell:faceted(new T.IcosahedronGeometry(1)),
    shard:faceted(new T.TetrahedronGeometry(1)),
    helix:faceted(helix),
    ball:new T.SphereGeometry(1,16,10),
    ring:new T.TorusGeometry(1,.085,8,32),
    hoop:new T.TorusGeometry(1,.18,8,32),
    cone:new T.ConeGeometry(1,1,8)
  };
  // Keep the original coordinate-plane highlights on diamonds and power orbs.
  for(const shape of [shapes.gem,shapes.ball]) shape.setAttribute('edgeCoord',shape.attributes.position);
  for(const n of [6,8,12,24]) shapes[n]=new T.CylinderGeometry(1,1,1,n);

  // A single depth buffer for every component. Batch by shape and finish, not by tower.
  const batches=new Map(), colors=new Map();
  const local=new T.Object3D(), transform=new T.Matrix4(), root=new T.Matrix4(), joint=new T.Matrix4();
  let parent=root, width, screenHeight, dim, dormant;
  function begin(w,h,dpr) {
    width=w;screenHeight=h;
    energy.uniforms.clock.value=performance.now()*.002;
    const pw=Math.floor(w*dpr),ph=Math.floor(h*dpr);
    if(renderer.domElement.width!==pw||renderer.domElement.height!==ph) renderer.setSize(pw,ph,false);
    camera.left=-w/2;camera.right=w/2;camera.top=h/2;camera.bottom=-h/2;
    camera.updateProjectionMatrix();
    for(const batch of batches.values()) batch.count=0;
  }
  function part(shape,paint,x,y,z,w,h,d,lit=false,rx=0,ry=0,rz=0) {
    const finish=dormant?metal:lit===true?neon:lit||metal;
    const id=shape+':'+finish.id;
    let mesh=batches.get(id);
    if(!mesh||mesh.count===mesh.instanceMatrix.count) {
      const next=new T.InstancedMesh(shapes[shape],finish,mesh?mesh.count*2:128);
      next.frustumCulled=false;
      next.count=mesh?.count||0;
      if(mesh) {
        next.instanceMatrix.array.set(mesh.instanceMatrix.array);
        next.setColorAt(0,new T.Color());
        next.instanceColor.array.set(mesh.instanceColor.array);
        scene.remove(mesh);mesh.dispose();
      }
      scene.add(next);batches.set(id,next);mesh=next;
    }
    local.position.set(x,y,z);local.scale.set(w,h,d);local.rotation.set(rx,ry,rz,'YXZ');
    local.updateMatrix();
    transform.multiplyMatrices(parent,local.matrix);
    mesh.setMatrixAt(mesh.count,transform);
    const code=paint+dim;
    if(!colors.has(code)) colors.set(code,new T.Color(paint).multiplyScalar(dim));
    mesh.setColorAt(mesh.count++,colors.get(code));
  }
  function finish(ctx) {
    for(const mesh of batches.values()) {
      mesh.visible=mesh.count>0;
      if(!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate=true;
      mesh.instanceColor.needsUpdate=true;
    }
    renderer.render(scene,camera);
    ctx.drawImage(renderer.domElement,0,0,width,screenHeight);
  }
  function box(p,x,y,z,w,h,d,lit=false,angle=0) {
    part('box',p,x,y,z,w,h,d,lit,0,angle);
  }
  function drum(p,x,y,z,r,h,n=12,lit=false) {
    part(n,p,x,y,z,r,h,r,lit);
  }
  function orb(p,x,y,z,r) {
    if(p!==ink&&p!==steel) {
      part('ball',p,x,y,z,r*.42,r*.42,r*.42,true);
      part('ball',p,x,y,z,r,r,r,energy);
    } else part('ball',p,x,y,z,r,r,r);
  }
  function ring(p,y,r,lean=0,turn=0,heavy=false) {
    part(heavy?'hoop':'ring',p,0,y,0,r,r,r,!heavy,Math.PI/2+lean,turn);
  }
  function crystal(p,x,y,z,r,h,yaw,lean=0) {
    part('gem',p,x,y,z,r*.35,h*.54,r*.35,true,0,yaw,lean);
    part('gem',p,x,y,z,r,h,r,energy,0,yaw,lean);
  }
  function rotate(angle,y=0,back=0) {
    joint.makeRotationY(-angle);
    joint.setPosition(-back*Math.cos(angle),y,-back*Math.sin(angle));
    parent=joint.premultiply(root);
  }

  // Convert each actual PCB landing into a solder foot, upright and top shoulder.
  function socket(color,contacts,step,circuit,panels=ink) {
    rotate(tau/8);
    box(panels,0,12,0,122,22,122);
    box(steel,0,24,0,119,3,119);
    box(black,0,27,0,114,4,114);
    box(color,0,30,0,103,2,103,true);
    box(ink,0,32,0,95,3,95);
    if(contacts) for(const [a,b] of contacts) {
      const x=(a+b)*step/Math.SQRT2,z=(b-a)*step/Math.SQRT2;
      const alongX=Math.abs(x)>=Math.abs(z);
      const sign=Math.sign(alongX?x:z), end=Math.max(Math.abs(x),Math.abs(z));
      const landing=alongX?z:x;
      const lateral=Math.max(-58,Math.min(58,landing));
      const w=Math.min(7,step*.7);
      function pin(p,t,y,length,h,breadth,lit=false) {
        if(alongX) box(p,sign*t,y,lateral,length,h,breadth,lit);
        else box(p,lateral,y,sign*t,breadth,h,length,lit);
      }
      pin(steel,(end+62)/2,2,end-58,4,w);
      if(landing!==lateral) {
        const mid=(landing+lateral)/2,span=Math.abs(landing-lateral)+w;
        if(alongX) box(steel,end*sign,2,mid,w,4,span);
        else box(steel,mid,2,end*sign,span,4,w);
      }
      pin(silver,64,10,6,17,w);
      pin(circuit,67.2,11,1.5,14,w*.6,true);
      pin(circuit,62,19,10,3,w,true);
    }
    parent=root;
  }
  function generator(model,color,light,time) {
    const t=time*.001, wave=Math.sin(t*2.4);
    drum(black,0,42,0,49,18);
    if(model==='rotor') {
      drum(steel,0,63,0,25,28);
      ring(color,68+wave*6,30);
      ring(panel,88,54,0,0,true);
      rotate(t*2.5);
      for(let i=0;i<6;i++) {
        const a=i*tau/6;
        box(i%2?color:light,30*Math.cos(a),88,30*Math.sin(a),35,8,11,true,-a-.3);
      }
      drum(light,0,88,0,13,12,8,true);
    } else if(model==='coil') {
      drum(color,0,82,0,37,73);
      for(const x of [-28,28]) for(const z of [-28,28]) box(steel,x,82,z,6,70,6);
      for(let i=0;i<3;i++) ring(light,54+((time*.024+i*21)%63),41);
      drum(panel,0,121,0,45,12);
      ring(color,129,34);
    } else if(model==='twin') {
      for(const s of [-1,1]) {
        const x=s*29, y=115+s*wave*17;
        drum(panel,x,68,0,21,46,8);
        drum(color,x,(y+77)/2,0,14,y-77,8,true);
        drum(steel,x,y,0,23,10,8);
        for(let i=0;i<3;i++) drum(i===1?light:color,x,57+i*12,0,22,4,8,true);
      }
    } else if(model==='fusion') {
      drum(steel,0,61,0,24,30,8);
      drum(light,0,99,0,14,48,8,true);
      ring(steel,117,51,.82,t*.7,true);
      ring(color,117,44,-.82,-t);
    } else if(model==='nexus') {
      ring(color,56,42);
      ring(panel,69,36,.3,t,true);
      drum(light,0,64,0,21,28,8,true);
      for(let i=0;i<8;i++) {
        rotate(i*tau/8);
        const lift=7*Math.sin(t*2+i*tau/8);
        box(panel,51,56,0,15,35,18);
        box(color,51,76+lift,0,12,18,14,true);
        box(steel,51,86+lift,0,16,5,19);
      }
    }
    parent=root;
  }
  const coreHeight={Kinetic:90,Plasma:89,Arc:135,Cryo:105,Laser:133,Void:103};
  function reactor(type,trim,light,phase,panel) {
    rotate(tau/8);
    if(type==='Kinetic') {
      // Flywheel and six reciprocating hydraulic rams.
      drum(panel,0,49,0,57,32,12);
      drum(light,0,62,0,56,5,12,true);
      drum(ink,0,76,0,49,23,12);
      ring(steel,88,43,0,0,true);
      ring(light,91,36);
      for(let i=0;i<6;i++) {
        rotate(i*tau/6);
        const lift=9+8*Math.sin(phase*4+i*tau/6);
        drum(black,52,56,0,12,44,8);
        drum(steel,52,77,0,11,7,8);
        drum(silver,52,80+lift/2,0,6,lift,8);
        drum(light,52,80+lift,0,9,5,8,true);
      }
      for(let i=0;i<10;i++) {
        rotate(phase*1.8+i*tau/10);
        box(i%2?steel:silver,23,90,0,23,10,8,false,.3);
        box(light,31,96,-2,6,2,6,true);
      }
      drum(black,0,98,0,17,22,6);
      drum(trim,0,110,0,12,4,6,true);
      drum(steel,0,115,0,8,7,6);
    } else if(type==='Plasma') {
      // Twin horizontal containment vessels, clamped to a common manifold.
      box(black,0,45,0,105,24,98);
      for(const z of [-26,26]) {
        box(steel,0,59,z,91,15,26);
        part(24,light,0,83,z,20,93,20,true,0,0,tau/4);
        part(24,light,0,83,z,24,81,24,glass,0,0,tau/4);
        for(const x of [-49,-33,-11,11,33,49]) {
          const cap=Math.abs(x)===49;
          part(12,cap?panel:steel,x,83,z,25,cap?13:5,25,false,0,0,tau/4);
          if(cap) {
            box(panel,x,62,z,13,48,42);
            part(12,ink,x*1.14,83,z,18,4,18,false,0,0,tau/4);
            part(12,light,x*1.2,83,z,11,3,11,true,0,0,tau/4);
          }
        }
        box(white,35*Math.sin(phase*2+z),103,z,7,3,10,true);
      }
      box(ink,0,99,0,78,14,13);
      for(let i=-3;i<=3;i++) box(trim,i*10,107,0,6,3,9,true);
    } else if(type==='Arc') {
      drum(black,0,43,0,57,20,6);
      for(let i=0;i<3;i++) {
        rotate(i*tau/3+.3);
        const top=i===0?172:123;
        drum(panel,32,66,0,23,44,8);
        drum(trim,32,79,0,22,4,8,true);
        drum(silver,32,(top+80)/2,0,9,top-80);
        for(let j=0;j<(i===0?7:3);j++) {
          const h=90+j*12;
          drum(black,32,h,0,18,8);
          drum(Math.sin(phase*6-j)>.7?white:light,32,h+4,0,17,3,12,true);
        }
        drum(steel,32,top,0,21,12);
        drum(light,32,top+7,0,16,4,12,true);
        drum(silver,32,top+11,0,9,6);
        box(steel,9,top-5,0,29,6,7);
        box(light,1,top-1,0,13,3,6,true);
      }
      drum(light,0,109,0,4,121,8,true);
    } else if(type==='Cryo') {
      box(panel,0,48,0,105,29,97);
      for(const x of [-36,0,36]) {
        const h=x===0?153:115;
        box(light,x,(h+56)/2,0,21,h-56,65,true);
        for(let y=64;y<h;y+=10) box(silver,x,y,0,32,5,79);
        box(steel,x,h,0,31,8,80);
        for(const z of [-21,21]) {
          drum(ink,x,h+5,z,13,4);
          drum(light,x,h+8,z,10,2,12,true);
          for(let i=0;i<3;i++) box(panel,x,h+10,z,19,2,3,false,phase*2+i*tau/6);
        }
        for(const z of [-42,42]) {
          drum(steel,x,(h+42)/2,z,6,h-42);
          drum(trim,x,h-10,z,7,6,8,true);
        }
      }
    } else if(type==='Laser') {
      box(ink,0,48,0,109,30,78);
      for(const sign of [-1,1]) {
        const x=sign*39;
        box(panel,x,105,0,25,120,44);
        box(steel,x,105,-17,30,130,13);
        box(light,x,105,23,10,103,4,true);
        for(let j=0;j<5;j++) box(black,x,71+j*11,23,25,5,6);
        box(black,x,151,0,32,35,38);
        for(const [offset,r] of [[16,17],[21,13],[26,9]]) {
          part(12,r===9?light:steel,x-sign*offset,151,0,r,6,r,r===9,0,0,tau/4);
        }
        part('box',steel,x,83,32,14,86,13,false,-.38);
        box(trim,x,170,0,20,3,21,true);
      }
      drum(steel,0,69,0,17,16);
      drum(light,0,114,0,5,75,8,true);
      box(white,0,151,0,28,4+Math.sin(phase*6),5,true);
    } else if(type==='Void') {
      parent=root;
      drum(panel,0,46,0,55,26,8);
      for(const sign of [-1,1]) {
        part('box',steel,sign*41,76,0,16,79,38,false,0,0,-sign*.38);
        box(black,sign*51,103,0,18,42,42);
        box(trim,sign*51,104,22,10,28,3,true);
      }
      part(24,ink,0,105,0,45,26,45,false,tau/4);
      ring(panel,105,48,-tau/4,0,true);
      part('ring',light,0,105,15,38,38,38,true);
      for(let i=0;i<16;i++) {
        const a=i*tau/16;
        part('box',i%2?steel:black,49*Math.cos(a),105+49*Math.sin(a),0,15,13,32,false,0,0,a);
        for(const r of [21,30]) {
          const t=a+phase*(r===21?1:-1);
          part('box',i%4?light:white,r*Math.cos(t),105+r*Math.sin(t),14,3,6,2,true,0,0,t);
        }
      }
    }
    parent=root;
  }
  function infrastructure(kind,color,secondary,time,type) {
    const phase=time*.001;
    rotate(tau/8);
    if(kind==='transformer') {
      box(panel,0,41,0,98,14,85);
      for(const x of [-24,24]) {
        const tint=x<0?color:secondary;
        drum(ink,x,78,0,19,64,12);
        for(let j=0;j<8;j++) drum(tint,x,52+j*7,0,22,4,12,true);
        drum(steel,x,111,0,17,8,12);
        orb(tint,x,120,0,9);
      }
      for(const z of [-27,27]) box(steel,0,88,z,86,10,9);
      box(white,Math.sin(phase*4)*20,120,0,9,4,5,true);
    } else if(kind==='cpu') {
      box(panel,0,42,0,99,17,99);
      box(ink,0,53,0,92,6,92);
      for(const x of [-22,22]) for(const z of [-22,22]) {
        box(secondary,x,58,z,39,4,39,true);
        box(black,x,63,z,34,7,34);
        for(let i=-1;i<=1;i++) box(steel,x+i*9,69,z,4,7,30);
      }
    } else if(kind==='relay') {
      for(const x of [-31,31]) for(const z of [-31,31]) box(steel,x,83,z,6,96,6);
      for(let i=0;i<3;i++) {
        const y=43+i*39;
        box(black,0,y,0,84,15,84);
        box(color,0,y+9,0,80,4,80,true);
        box(panel,0,y+13,0,66,4,66);
        box(ink,0,y+16,0,46,3,46);
      }
      ring(color,147+7*Math.sin(phase*2),28);
      orb(secondary,0,147,0,12);
    } else if(kind==='tech') {
      drum(panel,0,44,0,48,20,8);
      ring(color,57,36);
      box(ink,0,59,0,44,10,44);
      for(const x of [-12,0,12]) box(secondary,x,65,0,6,2,30,true);
    }
    parent=root;
  }
  function gun(kind,color,angle,kick) {
    const length=barrels[kind], wide=kind===2||kind===14;
    rotate(angle,height[kind],kick*14);
    const w=wide?108:kind===9?62:88;
    if(kind===4) {
      drum(black,-12,0,0,54,53);
      drum(panel,-12,29,0,42,9);
      drum(color,-12,35,0,23,4,12,true);
    } else {
      box(black,-10,0,0,94,44,w);
      box(panel,-17,24,0,75,10,w*.78);
      for(let i=0;i<3;i++) box(i===0?color:steel,-39+i*16,31,0,6,5,w*.57,i===0);
    }
    for(const side of [-1,1]) {
      box(steel,-16,6,side*w*.49,77,32,9);
      box(color,-16,9,side*w*.55,48,5,3,true);
      if(kind===1||kind===13) part('box',panel,-20,30,side*32,96,20,11,false,0,0,-.16);
      if(kind===2) part(8,steel,-14,0,side*62,18,59,18,false,0,0,tau/4);
      if(kind===14) crystal(color,-10,36,side*32,12,27,0,-.6);
    }
    const rails=kind===1?[-19,19]:wide?[-33,0,33]:kind===0?[-13,13]:[0];
    for(const z of rails) {
      const end=length-(kind===14&&z?26:0), r=kind===4?31:kind===13?15:10;
      if(kind===1||kind===14) {
        box(panel,(end+30)/2,0,z,end-30,25,19);
        box(color,(end+32)/2,13,z,end-32,3,6,true);
      } else {
        part(12,steel,(end+30)/2,0,z,r,end-30,r,false,0,0,tau/4);
        for(let i=0;i<3;i++) part(12,i===1?color:ink,43+i*13,0,z,r+3,7,r+3,i===1,0,0,tau/4);
      }
      if(kind===9) {
        crystal(color,end-32,0,z,16,33,0,tau/4);
      } else {
        part(12,black,end-9,0,z,r+3,18,r+3,false,0,0,tau/4);
        part(12,kick>.4?white:color,end,0,z,r*.73,2,r*.73,true,0,0,tau/4);
        part(12,ink,end+1,0,z,r*.44,2,r*.44,false,0,0,tau/4);
      }
    }
    parent=root;
  }
  function tower(kind,primary,color,path,time,angle,kick,panels=panel) {
    const y=height[kind],deck=barrels[kind]?y-24:68;
    const sides=[8,12,6,8,6,24][Math.floor(kind/3)],phase=time*.001;
    drum(panels,0,(deck+32)/2,0,48,deck-32,sides);
    drum(ink,0,40,0,54,10,sides);
    drum(primary,0,47,0,51,4,sides,true);
    drum(black,0,deck,0,52,10,sides);
    ring(color,deck+6,39);
    if(path) for(const side of [-1,1]) {
      if(path[0]==='A') part('box',steel,side*57,61,0,14,69,34,false,0,0,-side*.21);
      else drum(color,side*56,60,0,13,53,8);
      if(path.length===2) drum(path[1]==='A'?white:color,side*60,98,0,16,10,8,true);
    }
    if(barrels[kind]) return gun(kind,color,angle,kick);
    if(kind===3) {
      drum(panel,0,94,0,31,46,8);
      drum(color,0,110,0,33,6,8,true);
      orb(color,0,y,0,34);
      for(let i=0;i<4;i++) {
        rotate(i*tau/4);
        box(steel,34,112,0,11,82,14);
        box(primary,40,126,0,3,41,7,true);
      }
      parent=root;
      ring(panel,y,36,0,0,true);
      ring(color,y+6,36);
    } else if(kind>=6&&kind<=8) {
      for(const x of kind===7?[-34,34]:kind===8?[-47,0,47]:[0]) {
        const tip=y-(kind===8&&x?44:0);
        drum(steel,x,(tip+65)/2,0,12,tip-65);
        for(let i=0;i<3;i++) {
          drum(black,x,tip-23-i*15,0,24,9);
          drum(color,x,tip-18-i*15,0,21,3,12,true);
        }
        drum(steel,x,tip,0,kind===6?27:17,13);
        drum(color,x,tip+8,0,kind===6?22:13,5,12,true);
        drum(panel,x,tip+13,0,10,6);
      }
    } else if(kind===10) {
      drum(black,0,104,0,29,66,8);
      drum(color,0,y,0,33,29,8,true);
      for(let i=0;i<8;i++) {
        rotate(i*tau/8);
        box(silver,35,112,0,11,79,12);
        box(color,41,115,0,3,43,7,true);
      }
      parent=root;
      drum(panel,0,y+16,0,39,11,8);
      drum(color,0,y+24,0,24,7,8,true);
    } else if(kind>=15) {
      rotate(angle);
      for(const side of [-1,1]) {
        box(steel,0,(y+72)/2,side*39,22,y-60,14);
        box(primary,0,y-17,side*47,10,32,3,true);
      }
      part(12,panel,0,y,0,37,78,37,false,tau/4);
      part(24,ink,16,y,0,34,45,34,false,0,0,tau/4);
      for(let i=0;i<kind-13;i++) {
        part(12,color,6+i*10,y,0,36,4,36,true,0,0,tau/4);
      }
      part(24,color,40,y,0,26,4,26,true,0,0,tau/4);
      part(12,black,43,y,0,18,5,18,false,0,0,tau/4);
      parent=root;
    } else {
      const count=kind===5?3:kind===11?6:4;
      drum(panel,0,(y+68)/2,0,24,y-68,8);
      drum(color,0,y-19,0,26,35,8,true);
      for(let i=0;i<count;i++) {
        rotate(i*tau/count+phase*.25);
        box(steel,32,(y+71)/2,0,14,y-63,15);
        box(color,40,y-23,0,3,38,8,true);
        if(kind===5) drum(black,32,y,0,14,19,8);
        if(kind===11) for(let j=0;j<4;j++) box(silver,36,y-11*j,0,19,5,19);
      }
      parent=root;
      drum(black,0,y,0,33,9,8);
      drum(color,0,y+6,0,23,5,12,true);
      if(kind===12) {
        rotate(angle);
        part(12,steel,6,y+19,0,16,57,16,false,0,0,tau/4);
        part(12,color,36,y+19,0,12,5,12,true,0,0,tau/4);
        parent=root;
      }
    }
  }
  const singleCellScale=new T.Vector3(1.85,1,1.85);
  function capacitor(color,secondary,tier,charge,time) {
    rotate(tau/8);
    const h=150+tier*57,fill=(h-20)*charge;
    box(ink,0,5,0,138,10,138);
    box(color,0,11,0,133,3,133,true);
    joint.scale(singleCellScale);
    box(black,0,15,0,62,6,62);
    box(color,0,(h+16)/2,0,56,h-16,56,glass);
    if(fill>0) {
      box(color,0,18+fill/2,0,46,fill,46);
      box(color,0,18+fill,0,51,3,51,true);
      box(secondary,0,20+fill,0,40,1.5,40,true);
    }
    for(let y=32;y<h-6;y+=19) {
      const active=y<=18+fill;
      box(color,0,y,0,58,active?3:1.5,58,active?true:glass);
    }
    for(const side of [-1,1]) {
      box(silver,side*27,(h+16)/2,side*27,2,h-16,2);
      box(secondary,side*27,h,0,5,4,59,true);
      box(secondary,0,h,side*27,49,4,5,true);
    }
    if(time&&charge>0) {
      const f=time*.00055%1,size=6*(1-f)*Math.sqrt(charge);
      box(white,0,21+fill+f*49,0,size,size,size,true);
    }
  }
  function microComponent(kind,color) {
    const accent=color||'#436575', powered=!!color;
    if(kind==='microcap') {
      drum(ink,0,12,0,100,24);
      drum('#122433',0,122,0,83,200);
      for(const y of [42,178,212]) drum(accent,0,y,0,88,12,12,powered);
      drum(steel,0,227,0,78,10);
      drum(ink,0,234,0,61,5);
      drum(accent,0,238,0,37,5,12,powered);
      box(accent,0,110,83,16,134,5,powered);
    } else {
      rotate(tau/8);
      for(const z of [-46,0,46]) box(powered?accent:silver,0,12,z,184,18,18,powered);
      box(ink,0,39,0,128,58,146);
      box(accent,0,70,0,124,9,142,powered);
      box('#243747',0,84,0,111,20,129);
      box(accent,0,96,0,50,5,58,powered);
    }
  }
  function place(x,y,r,stretch,opacity) {
    const scale=r/100;
    root.makeScale(scale,scale/rise*stretch,scale);
    root.setPosition(x-width/2,0,(y-screenHeight/2)/tilt);
    parent=root;dim=opacity;
    return scale;
  }
  function drawVirus(kind,color,x,y,r,time) {
    place(x,y,r,1,1);
    dormant=false;
    const t=time*.001;
    switch(kind) {
      case 0: // Diamond
        crystal(color,0,0,0,43,63,t*1.5);
        break;
      case 1: { // Needle
        const a=.45*Math.sin(t*2);
        crystal(color,0,0,0,23,79,t*2);
        for(const side of [-1,1]) {
          crystal(color,side*24*Math.cos(a),-14,-side*24*Math.sin(a),14,46,a,side*.41);
        }
        break;
      }
      case 2: { // Cell
        const radius=48+3*Math.sin(t*3);
        part('cell',color,0,0,0,23,23,23,true,0,-t);
        part('cell',color,0,0,0,radius,radius,radius,energy,0,t*.55);
        for(let i=0;i<8;i++) {
          const a=i*tau/8+t*.55;
          part('gem',color,radius*Math.sin(a),0,radius*Math.cos(a),11,22,11,energy,tau/4,a);
        }
        for(const side of [-1,1]) part('gem',color,0,side*radius,0,12,22,12,energy,0,t);
        break;
      }
      case 3: // Fragment
        for(let i=0;i<3;i++) {
          const a=i*tau/3+t*.75, dx=34*Math.cos(a), dy=33*Math.sin(a);
          part('shard',color,dx,dy,0,13,13,13,true,t+i,a);
          part('shard',color,dx,dy,0,32,32,32,energy,t+i,a);
        }
        break;
      case 4: // Helix
        for(const turn of [0,Math.PI]) part('helix',color,0,0,0,81,66,81,energy,0,t*1.4+turn);
        crystal(color,0,0,0,13,25,-t);
        break;
      case 5: { // Eclipse
        const pulse=Math.sin(t*2.4);
        // Sweep alternating lances around the shell, behind the eye.
        for(let i=0;i<12;i++) {
          const a=i*tau/12+t*.22, radius=61+4*pulse;
          crystal(color,-radius*Math.sin(a),radius*Math.cos(a),-10,14,i%2?24:39,0,a+.24);
        }
        part('cell',color,0,0,0,55,55,55,energy,.4,-t*.38);
        for(let i=0;i<6;i++) {
          const a=i*tau/6-t*.55;
          part('shard',color,48*Math.cos(a),48*Math.sin(a),24,13,15,13,energy,a,t);
        }
        // Offset depth along the camera sightline to keep the pupil centered.
        part('cell','#24000b',0,48*tilt,48,35,35,16,true,-.52,0,t*.3);
        part('ring',color,0,54*tilt,54,32,32,32,true,-.52);
        crystal(color,0,66*tilt,66,15+3*pulse,29,t);
        part('gem','#fff1cc',0,76*tilt,76,4,17,4,true);
        break;
      }
    }
  }
  function draw(kind,color,secondary,path,x,y,r,time,angle,kick,charge=1,contacts,pitchUnit,opacity=1,circuit=color,model,type,panels) {
    const scale=place(x,y,r,kind==='relay'?relayStretch:1,opacity);
    dormant=(kind==='source'||kind==='tech')&&charge===0;
    if(dormant) {
      color='#606060';
      secondary='#898989';
    }
    if(kind==='microchip'||kind==='microcap') {
      microComponent(kind,color);
    } else if(Sim.isWall(kind)) {
      rotate(kind==='wall'?tau/8:3*tau/8);
      box(black,0,14,0,141,28,28);
      box(steel,0,29,0,141,3,28);
      box(color,0,31,0,141,3,6,true);
      for(let i=-2;i<=2;i++) box(secondary,i*28,16,0,21,4,29,true);
    } else if(kind==='capacitor') {
      capacitor(color,secondary,path?.length||0,charge,time);
    } else {
      socket(color,contacts,contacts?pitchUnit/scale:0,circuit,typeof kind==='number'||kind==='core'?panels:undefined);
      if(typeof kind==='number') tower(kind,color,secondary,path,time,angle,kick,panels);
      else if(kind==='core') reactor(type,color,secondary,time*.001,panels??panel);
      else if(kind==='source') generator(model,color,secondary,time);
      else infrastructure(kind,color,secondary,time,type);
    }
  }
  return {begin,draw,drawVirus,finish,height,barrels,relayStretch,coreHeight};
})();
