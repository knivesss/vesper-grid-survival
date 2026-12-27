'use strict';

function createModel(parent){
  const body=group(parent);
  const armor=paint(0x573777), ridge=paint(0xab659d), hull=paint(0x251635);
  const hot=light(0xff174d,2.6), pink=light(0xff5688,1.8), pale=light(0xffad75,2.6);
  const up=new T.Vector3(0,1,0);
  mesh(body,new T.IcosahedronGeometry(1.05,2),hot);

  // Inset each triangular shell plate so the live membrane shows through.
  const shellShape=new T.IcosahedronGeometry(1.19,1).attributes.position;
  const plates=[];
  for(let i=0;i<shellShape.count;i+=3){
    const corners=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(shellShape,i+j));
    const center=corners.reduce((s,v)=>s.add(v),new T.Vector3()).divideScalar(3);
    const normal=center.clone().normalize();
    const mount=group(body);
    mount.position.copy(center);
    mount.quaternion.setFromUnitVectors(up,normal);
    const inverse=mount.quaternion.clone().invert();
    const path=corners.map(v=>{
      v.sub(center).applyQuaternion(inverse).multiplyScalar(.89);
      return [v.x,-v.z];
    });
    panel(mount,i%4?armor:steel,path,.094,0,.012).rotation.x=-Math.PI/2;
    plates.push({mount,center,normal});
    if(normal.y<-.35 || normal.z>.74)continue;
    if(i%9===0){
      disk(mount,black,.08,.137,.085,6);
      disk(mount,pink,.135,.104,.03,6);
      disk(mount,ridge,.28,.042,.26,6,.083);
      disk(mount,hull,.438,.154,.104,6,.069);
      disk(mount,hot,.51,.116,.04,6);
      disk(mount,pale,.542,.054,.026,6);
    }else{
      disk(mount,hull,.071,.072,.022,6);
      disk(mount,i%2?pink:ridge,.09,.032,.02,6);
    }
  }
  const eye=group(body,0,.07,.88);
  eye.rotation.x=Math.PI/2-.12;
  disk(eye,hull,.204,.68,.34,12,.77);
  disk(eye,ridge,.404,.61,.09,12,.68);
  disk(eye,black,.462,.552,.085,32);
  ring(eye,hot,.515,.47,.026);
  radial(eye,24,.577,.46,(p,i)=>box(p,i%3?black:pink,0,0,0,.046,.022,.073));
  const iris=group(eye,0,.52);
  mesh(iris,new T.IcosahedronGeometry(.375,2),hot).scale.y=.52;
  mesh(iris,new T.OctahedronGeometry(.31),black,0,.175).scale.set(.46,.28,1);
  mesh(iris,new T.OctahedronGeometry(.14),pale,0,.26).scale.set(.35,.28,1);
  for(const side of [-1,1]){
    const jaw=group(body,side*.39,-.48,.8);
    jaw.scale.x=side;
    panel(jaw,hull,[[0,0],[.32,.05],[.23,-.44],[-.19,-.68],[.02,-.34]],.32);
    panel(jaw,pink,[[.1,-.1],[.19,-.08],[.14,-.36],[-.07,-.53]],.015,.196,.006);
  }
  const legs=[];
  for(const side of [-1,1]){
    for(let row=-1;row<=1;row++){
      const hip=group(parent,side*.65,0,row*.49);
      hip.rotation.y=side*(Math.PI/2-row*.84);
      const thigh=group(hip), shin=group(hip);
      disk(thigh,armor,.5,.144,1,6,.205);
      disk(thigh,hot,.74,.177,.065,6);
      disk(thigh,black,.83,.18,.11,6);
      box(thigh,pink,0,.39,.167,.047,.38,.03);
      const joint=mesh(hip,new T.IcosahedronGeometry(.248,1),ridge);
      const pin=group(joint);
      pin.rotation.z=Math.PI/2;
      for(const s of [-1,1]){
        disk(pin,hull,s*.208,.153,.08,8);
        disk(pin,hot,s*.26,.091,.034,8);
      }
      disk(shin,hull,.5,.018,1,6,.164);
      disk(shin,armor,.238,.105,.45,6,.203);
      disk(shin,hot,.48,.119,.037,6);
      disk(shin,ridge,.56,.086,.092,6,.116);
      disk(shin,pink,.91,.024,.11,6,.057);
      for(const s of [-1,1])box(shin,hot,s*.147,.22,0,.026,.248,.047).rotation.z=s*.21;
      legs.push({hip,thigh,shin,joint,side,row});
    }
  }
  const pulse=ring(parent,hot,.03,1,.025);
  const sparks=group(parent);
  radial(sparks,32,1,.1,(p,i)=>box(p,i%3?hot:pale,0,0,0,.044,.075+i%4*.07,.044));
  const glow=new T.PointLight(0xff1456,5,4);
  parent.add(glow);
  glow.position.y=.7;
  let phase=0;
  const foot=new T.Vector3(), delta=new T.Vector3();
  function link(obj,end){
    obj.scale.y=end.length();
    obj.quaternion.setFromUnitVectors(up,end.normalize());
  }
  return function update(dt,t,paused,age){
    const running=!paused;
    if(running)phase+=dt*6;
    const charge=Math.max(0,1-Math.abs(age-.55)*2);
    body.position.y=1.43+.06*Math.sin(phase*2)+.035*Math.sin(t*3)+charge*.25;
    body.rotation.z=.052*Math.sin(phase);
    iris.position.x=.075*Math.sin(t*2);
    hot.color.setRGB(2.3+charge*3,.012+charge*.16,.12+charge*.22);
    glow.intensity=5+charge*13;
    for(const {mount,center,normal} of plates){
      mount.position.copy(center).addScaledVector(normal,.018*Math.sin(t*4+center.y*3)+charge*.137);
    }
    // Two alternating tripods. Keep stance feet on the floor as the body bobs.
    for(const {hip,thigh,shin,joint,side,row} of legs){
      const a=phase+(side===1?Math.PI:0)+row*Math.PI;
      const stride=.3*Math.cos(a), lift=.34*Math.max(0,Math.sin(a));
      hip.position.y=body.position.y-.43;
      foot.set(-side*Math.cos(row*.84)*stride,lift-hip.position.y,1.73+Math.sin(row*.84)*stride);
      joint.position.set(foot.x*.6,.59+lift*.6,1.02+foot.z*.09);
      link(thigh,delta.copy(joint.position));
      shin.position.copy(joint.position);
      link(shin,delta.subVectors(foot,joint.position));
    }
    const wave=T.MathUtils.clamp((age-.55)/.84,0,1);
    pulse.visible=sparks.visible=wave>0&&wave<1;
    pulse.scale.setScalar(1+wave*3.6);
    sparks.scale.set(1+wave*3,1,1+wave*3);
    sparks.position.y=Math.sin(wave*Math.PI)*.68;
    sparks.rotation.y=wave*.32;
    return age<.55?'Priming':age<1.39?'Infecting':running?'Crawling':'Idle';
  };
}
