'use strict';

function createModel(scene){
  const base=group(scene), drive=group(scene), deck=group(scene), forks=group(scene), core=group(scene);

  // Foundation: recessed power bus, segmented feet and service hatches.
  disk(base,black,.13,2.14,.25,12,2.23);
  disk(base,blue,.27,2.15,.06);
  disk(base,navy,.42,2.21,.24);
  disk(base,steel,.61,1.99,.16,12,2.2);
  disk(base,black,.71,1.88,.09);
  ring(base,lilac,.76,1.76,.016);
  radial(base,12,2.12,.37,(p,i)=>{
    box(p,black,0,0,0,.95,.34,.16);
    box(p,i%3===0?shell:steel,0,.12,.05,.91,.15,.17);
    box(p,cyan,0,-.07,.087,.72,.032,.015);
    for(const x of [-.39,.39]) bolt(p,x,.12,.14);
    if(i%3) {
      for(let j=-3;j<=3;j++) box(p,black,j*.08,.2,.045,.039,.012,.11);
      return;
    }
    box(p,navy,0,-.03,.14,.66,.53,.37);
    box(p,shell,0,.2,.14,.75,.15,.43);
    box(p,black,0,.02,.34,.48,.19,.04);
    for(let j=-1;j<=1;j++) box(p,amber,j*.108,.02,.369,.055,.105,.018).rotation.z=-.35;
    box(p,black,0,-.26,.19,.74,.18,.42);
  });
  radial(base,72,1.64,.764,(p,i)=>box(p,i%6?steel:ice,0,0,0,.027,.014,i%6?.084:.16));
  disk(base,navy,.82,1.48,.18,12,1.57);
  disk(base,black,.96,1.28,.13);
  ring(base,cyan,.96,1.29,.035);

  // Reactor stack: luminous coils behind alternating armor and heat sinks.
  disk(drive,black,1.54,1.05,1.04);
  for(let i=0;i<5;i++){
    disk(drive,i===2?ice:cyan,1.13+i*.18,1.08,.09,32);
    disk(drive,navy,1.21+i*.18,1.14,.07,32);
  }
  radial(drive,8,1.15,1.51,(p,i)=>{
    box(p,black,0,0,0,.5,1.04,.21);
    box(p,i%2?steel:shell,0,0,.09,.46,.93,.18);
    box(p,navy,0,0,.19,.33,.72,.04);
    for(let j=-3;j<=3;j++) box(p,j===3?amber:steel,0,j*.088,.22,.245,.036,.035);
    for(const x of [-.19,.19]) box(p,edge,x,0,.183,.018,.78,.02);
  });
  disk(drive,steel,2.02,1.44,.18,12,1.25);
  disk(drive,black,2.15,1.48,.12);
  ring(drive,cyan,2.15,1.46,.036);

  // Gimbal and projection well.
  disk(deck,navy,2.31,1.78,.24,12,1.51);
  disk(deck,shell,2.49,1.71,.14,12,1.78);
  disk(deck,black,2.57,1.47,.08);
  radial(deck,12,1.678,2.39,(p,i)=>{
    box(p,black,0,0,0,.74,.17,.08);
    box(p,i%3?lilac:cyan,0,0,.048,.52,.042,.014);
    for(const x of [-.33,.33]) bolt(p,x,0,.045);
  });
  for(let i=0;i<3;i++){
    disk(deck,i===2?black:steel,2.65+i*.11,1.18-i*.22,.11,32);
    ring(deck,i===1?lilac:cyan,2.708+i*.11,1.08-i*.22,.024);
  }
  disk(deck,cyan,2.935,.44,.036,32);
  ring(deck,ice,2.967,.35,.017);
  radial(deck,32,1.32,2.62,(p,i)=>box(p,i%4?steel:cyan,0,0,0,.048,.029,.15));

  // Mirror the two magnetic lances. Details are fitted to both faces.
  for(const side of [-1,1]){
    const p=group(forks);
    p.scale.x=side;
    const spine=[[1.06,2.58],[1.67,2.58],[2.01,3.34],[2.01,4.85],[1.57,5.77],[1.39,5.65],[1.51,4.72],[1.51,3.65]];
    panel(p,black,spine,.66);
    panel(p,steel,[[1.57,3.49],[2.06,3.7],[2.06,4.9],[1.6,5.87],[1.55,4.65]],.72);
    panel(p,cyan,[[1.47,3.65],[1.54,3.64],[1.54,4.78],[1.41,5.61],[1.35,5.59],[1.47,4.69]],.52,0,.009);
    panel(p,navy,[[1.01,2.58],[1.76,2.58],[2.14,3.33],[2.14,3.91],[1.66,3.75]],1.01);
    box(p,black,2.067,4.34,0,.08,.77,.56);
    for(let j=-3;j<=3;j++) box(p,j===2?amber:shell,2.12,4.34+j*.091,0,.09,.039,.43);
    for(const face of [-1,1]){
      const q=group(p);
      q.scale.z=face;
      panel(q,shell,[[1.64,3.87],[2.08,4.06],[2.08,4.87],[1.6,5.87],[1.64,4.83]],.085,.415);
      panel(q,navy,[[1.7,4.11],[1.94,4.23],[1.94,4.87],[1.7,5.42]],.018,.473,.008);
      box(q,cyan,1.79,4.62,.496,.041,.63,.02);
      box(q,ice,1.79,5.035,.496,.041,.09,.02);
      panel(q,shell,[[1.14,2.72],[1.69,2.72],[2.09,3.39],[2.09,3.78],[1.69,3.64]],.085,.545);
      panel(q,steel,[[1.37,2.85],[1.61,2.85],[1.98,3.45],[1.77,3.45]],.022,.609,.008);
      for(let j=0;j<3;j++) box(q,black,1.57+j*.09,3+j*.14,.63,.139,.058,.02);
      bolt(q,1.93,3.6,.6);
      bolt(q,1.97,4.15,.466);
      box(q,lilac,1.88,3.89,.42,.44,.042,.05).rotation.z=.39;
      const hub=group(q,1.37,2.79,.63);
      hub.rotation.x=Math.PI/2;
      disk(hub,black,0,.315,.17,16);
      disk(hub,steel,.101,.25,.05,16);
      disk(hub,navy,.14,.19,.05,16);
      ring(hub,cyan,.17,.143,.022);
      disk(hub,edge,.17,.075,.04,6);
    }
  }

  // Faceted prism with separately lit, alternating triangular cuts.
  const gem=group(core,0,4.38);
  const facets=[light(0x10bcd6),light(0x35ffeb,1.4),light(0x227ebc),light(0x80fff2,1.7),light(0x4856da)];
  const point=(i,y,r)=>[r*Math.cos(i*tau/6),y,r*Math.sin(i*tau/6)];
  function cut(a,b,c,m){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute([...a,...b,...c],3));
    m.side=T.DoubleSide;
    mesh(gem,geo,m);
  }
  for(let i=0;i<6;i++){
    const a=point(i,.18,.639), b=point(i+1,.18,.639), c=point(i+.5,-.21,.58), d=point(i+1.5,-.21,.58);
    cut(a,b,[0,1.22,0],facets[[1,0,3,1,0,3][i]]);
    cut(a,b,c,facets[i%2?0:3]);
    cut(b,c,d,facets[i%2?1:2]);
    cut(c,d,[0,-1.14,0],facets[[2,0,4,2,0,4][i]]);
  }
  const orbit=group(core,0,4.38), dial=group(core,0,4.38);
  orbit.rotation.z=.31;
  dial.rotation.z=-.29;
  for(let i=0;i<3;i++){
    const a=i*tau/3;
    ring(orbit,navy,0,1.24,.061,a,1.8);
    ring(orbit,cyan,.041,1.26,.021,a,1.8);
    ring(dial,lilac,0,1.05,.015,a,1.62);
    mesh(orbit,new T.OctahedronGeometry(.109),ice,1.24*Math.cos(a),0,-1.24*Math.sin(a));
  }
  radial(dial,60,1.11,0,(p,i)=>box(p,i%5?blue:ice,0,0,0,.019,.022,i%5?.052:.14));
  const lamp=new T.PointLight(0x11ffee,7,4);
  core.add(lamp);
  lamp.position.y=4.38;
  const motes=group(core);
  for(let i=0;i<44;i++){
    const r=.38+(i%9)*.093;
    box(motes,i%4?cyan:lilac,r*Math.cos(i*2.4),3,r*Math.sin(i*2.4),.015,.03+i%5*.019,.015);
  }

  [base,drive,deck,forks,dial].forEach(batch);

  const blast=group(scene);
  const beam=box(blast,ice,0,0,12,.12,.12,24);
  const wave=ring(blast,cyan,0,1,.022);
  wave.rotation.x=0;
  return function update(dt,t,spread,shot){
    drive.position.y=spread*.84;
    deck.position.y=spread*1.68;
    forks.position.y=spread*2.44;
    core.position.y=spread*3.54;
    const flash=Math.max(0,1-Math.abs(shot-.42)*3);
    lamp.intensity=6+Math.sin(t*2)+flash*20;
    gem.rotation.y=t*.49+flash*.4;
    gem.position.y=4.38+.09*Math.sin(t*1.68);
    orbit.rotation.y=t*.43;
    dial.rotation.y=-t*.63;
    motes.children.forEach((m,i)=>m.position.y=3.03+((i*.73+t*(.46+i%3*.12))%2.76));
    blast.visible=shot>.36&&shot<.86;
    blast.position.set(0,core.position.y+gem.position.y,0);
    blast.rotation.y=-.44;
    beam.scale.x=beam.scale.y=Math.max(.001,(.86-shot)*.47);
    wave.scale.setScalar(Math.max(.01,(shot-.36)*4.8));
    wave.position.z=(shot-.36)*8;
    const state=shot<.36?'Charging':shot<.86?'Discharge':'Online';
    return state;
  };
}
