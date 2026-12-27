'use strict';
window.addEventListener('error', e => {
  document.querySelector('#error').textContent = `Renderer error: ${e.message}`;
});
const T = THREE;
const renderer = new T.WebGLRenderer({antialias:true});
const canvas = renderer.domElement;
document.body.prepend(canvas);
const scene = new T.Scene(), camera = new T.OrthographicCamera(-5,5,5,-5,.1,100);
scene.background = new T.Color(0x101a36);
scene.fog = new T.FogExp2(0x101a36,.015);
const group = (parent,x=0,y=0,z=0) => {
  const node = new T.Group();
  node.position.set(x,y,z);
  parent.add(node);
  return node;
};
function mesh(parent,geometry,material,x=0,y=0,z=0){
  const obj = new T.Mesh(geometry,material);
  obj.position.set(x,y,z);
  parent.add(obj);
  return obj;
}
const paint = color => new T.MeshStandardMaterial({color,metalness:.32,roughness:.48,flatShading:true});
const light = (color,power=1) => new T.MeshBasicMaterial({color:new T.Color(color).multiplyScalar(power)});
const black=paint(0x10162f), navy=paint(0x222c54), steel=paint(0x45578d),
  shell=paint(0x8498d6), edge=paint(0xc7dcff);
const cyan=light(0x27ffef,2.4), ice=light(0xbfffff,3), blue=light(0x169aaf),
  lilac=light(0x9561ff,1.7), amber=light(0xff7442,2);
const cube = new T.BoxGeometry();
function box(p,m,x,y,z,w,h,d){
  const obj=mesh(p,cube,m,x,y,z);
  obj.scale.set(w,h,d);
  return obj;
}
const tau=Math.PI*2;
function disk(p,m,y,r,h,n=12,bottom=r){
  const obj=mesh(p,new T.CylinderGeometry(r,bottom,h,n),m,0,y);
  obj.rotation.y=Math.PI/n;
  return obj;
}
function ring(p,m,y,r,width=.02,start=0,arc=tau){
  const obj=mesh(p,new T.TorusGeometry(r,width,6,96,arc),m,0,y);
  obj.rotation.set(-Math.PI/2,0,start);
  return obj;
}
function radial(p,count,r,y,build,offset=0){
  for(let i=0;i<count;i++){
    const a=offset+i*tau/count;
    const mount=group(p,r*Math.sin(a),y,r*Math.cos(a));
    mount.rotation.y=a;
    build(mount,i);
  }
}
function panel(p,m,coords,depth,z=0,bevel=.025){
  const path=new T.Shape(coords.map(([x,y])=>new T.Vector2(x,y)));
  path.closePath();
  return mesh(p,new T.ExtrudeGeometry(path,{depth,bevelSize:bevel,bevelThickness:bevel,bevelSegments:1}),m,0,0,z-depth/2);
}
function bolt(p,x,y,z){
  box(p,black,x,y,z,.088,.088,.026).rotation.z=Math.PI/4;
  box(p,edge,x,y,z+.015,.035,.035,.012);
}
scene.add(new T.HemisphereLight(0xdceaff,0x6866bc,1.5));
function sun(hex,intensity,x,y,z){
  const lamp=new T.DirectionalLight(hex,intensity);
  lamp.position.set(x,y,z);
  scene.add(lamp);
}
sun(0xfffaff,2.1,-5,9,4);
sun(0x6784ff,2.8,5,4,-6);
// Batch the repeated hardware in each independently moving assembly.
function batch(root){
  root.updateWorldMatrix(true,true);
  const inverse=root.matrixWorld.clone().invert(), sets=new Map();
  root.traverse(o=>{
    if(o.geometry!==cube)return;
    if(!sets.has(o.material)) sets.set(o.material,[]);
    sets.get(o.material).push(o);
  });
  for(const [material,parts] of sets){
    const instances=new T.InstancedMesh(cube,material,parts.length);
    parts.forEach((o,i)=>{
      const matrix=inverse.clone().multiply(o.matrixWorld);
      if(matrix.determinant()<0) matrix.scale(new T.Vector3(-1,1,1));
      instances.setMatrixAt(i,matrix);
      o.removeFromParent();
    });
    root.add(instances);
  }
}
// Circuit floor, concentric range markings and soft contact shadow.
const virus=document.documentElement.classList.contains('virus');
const ground=group(scene,0,-.02);
const floor=new T.ShaderMaterial({
  vertexShader:`varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 v;
  void main(){
    float r=length(v);
    vec2 d=abs(fract(v+.5)-.5)/max(fwidth(v),vec2(.0001));
    float grid=1.-smoothstep(.1,1.,min(d.x,d.y));
    vec3 c=mix(vec3(.005,.01,.034),vec3(.023,.047,.118),exp(-r*.17));
    c+=grid*vec3(.012,.026,.05)*exp(-r*.15);
    c*=.15+.85*smoothstep(1.9,2.85,length(v-vec2(.22,-.11)));
    gl_FragColor=vec4(c,1.);
  }`
});
mesh(ground,new T.PlaneGeometry(150,150),floor).rotation.x=-Math.PI/2;
const trace=light(0x324c78), dim=light(0x307e9a);
ring(ground,trace,.01,2.82,.009);
ring(ground,trace,.01,3.02,.006);
radial(ground,96,2.943,.01,(p,i)=>box(p,i%8?trace:dim,0,0,0,.018,.008,i%8?.049:.14));
radial(ground,4,2.85,.011,p=>{
  box(p,dim,0,0,.37,.025,.01,.75);
  box(p,dim,.33,0,1.069,.025,.01,.94).rotation.y=Math.PI/4;
  box(p,dim,.66,0,1.79,.025,.01,.79);
  box(p,cyan,.66,0,2.2,.085,.012,.085).rotation.y=Math.PI/4;
  for(const x of [-.15,.15])box(p,trace,x,0,.27,.014,.009,.55);
});
batch(ground);
// HDR geometry pass, highlight extraction, then multi-scale additive bloom.
const target=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:4});
const glow=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
const screen=new T.Scene(), flat=new T.OrthographicCamera(-1,1,1,-1,0,1);
function pass(fragmentShader){
  return new T.ShaderMaterial({
    uniforms:{image:{value:target.texture},halo:{value:glow.texture}},
    vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`varying vec2 v;uniform sampler2D image,halo;void main(){${fragmentShader}}`
  });
}
const extract=pass(`vec3 c=texture2D(image,v).rgb;gl_FragColor=vec4(max(c-.86,0.),1.);`);
const composite=pass(`
  vec3 c=texture2D(image,v).rgb;
  for(int i=1;i<=5;i++){
    float lod=float(i);
    vec2 s=exp2(lod)*.45/vec2(textureSize(halo,0));
    c+=.067*(textureLod(halo,v+s,lod).rgb+textureLod(halo,v-s,lod).rgb+
      textureLod(halo,v+vec2(s.x,-s.y),lod).rgb+textureLod(halo,v+vec2(-s.x,s.y),lod).rgb);
  }
  c*=1.-.83*dot(v-.5,v-.5);
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
`);
const quad=mesh(screen,new T.PlaneGeometry(2,2),extract);
function resize(){
  renderer.setPixelRatio(Math.min(devicePixelRatio,2,2100/Math.max(innerWidth,innerHeight)));
  renderer.setSize(innerWidth,innerHeight);
  target.setSize(canvas.width,canvas.height);
  glow.setSize(Math.ceil(canvas.width/2),Math.ceil(canvas.height/2));
}
window.addEventListener('resize',resize);
resize();
let yaw,pitch,zoom,auto,expanded,spread=0,shot=10;
const ui=id=>document.getElementById(id);
function controls(){
  if(virus)ui('split').lastChild.textContent=expanded?'Resume':'Pause';
  ui('spin').setAttribute('aria-pressed',auto);
  ui('split').setAttribute('aria-pressed',expanded);
}
function reset(){
  yaw=virus?.34:.57; pitch=.42; zoom=1; auto=false; expanded=false;
  controls();
}
reset();
ui('reset').onclick=reset;
ui('spin').onclick=()=>{auto=!auto;controls()};
ui('split').onclick=()=>{
  expanded=!expanded;
  controls();
};
ui('fire').onclick=()=>{shot=0};
const pointers=new Map();
const distance=()=>{
  const [a,b]=pointers.values();
  return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
};
function magnify(factor){zoom=T.MathUtils.clamp(zoom*factor,.55,3.5)}
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,e);
  auto=false;controls();
};
canvas.onlostpointercapture=e=>pointers.delete(e.pointerId);
canvas.onpointermove=e=>{
  const prev=pointers.get(e.pointerId);
  if(!prev)return;
  const before=pointers.size===2?distance():0;
  pointers.set(e.pointerId,e);
  if(before) magnify(distance()/before);
  else{
    yaw-=(e.clientX-prev.clientX)*.009;
    pitch=T.MathUtils.clamp(pitch+(e.clientY-prev.clientY)*.007,.06,1.54);
  }
};
canvas.onwheel=e=>{e.preventDefault();magnify(Math.exp(-e.deltaY*.001))};
const updateModel=createModel(scene);
const clock=new T.Clock();
function animate(){
  const dt=Math.min(clock.getDelta(),.07), t=clock.elapsedTime;
  if(auto)yaw+=dt*.32;
  spread=T.MathUtils.damp(spread,!virus&&expanded?1:0,6,dt);
  const aspect=innerWidth/innerHeight, mid=virus?1.35:2.68+spread*1.73;
  const fit=Math.max(1,.78/(1-Math.min(.45,186/innerHeight)));
  const h=Math.max((virus?6.85:9.35+spread*4.27)*fit,6.4/aspect)/zoom;
  camera.top=h*.495;camera.bottom=-h*.505;
  camera.right=h*aspect/2;camera.left=-camera.right;
  camera.position.setFromSphericalCoords(18,Math.PI/2-pitch,yaw);
  camera.position.y+=mid;
  camera.lookAt(0,mid,0);camera.updateProjectionMatrix();
  shot+=dt;
  const state=updateModel(dt,t,virus?expanded:spread,shot);
  if(ui('status').textContent!==state)ui('status').textContent=state;
  renderer.setRenderTarget(target);renderer.render(scene,camera);
  quad.material=extract;
  renderer.setRenderTarget(glow);renderer.render(screen,flat);
  quad.material=composite;
  renderer.setRenderTarget(null);renderer.render(screen,flat);
  requestAnimationFrame(animate);
}
animate();
