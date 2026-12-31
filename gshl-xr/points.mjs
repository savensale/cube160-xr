const vertexGLSL=`
attribute vec3 vertex_position;
uniform mat4 matrix_viewProjection;
uniform vec3 pulse;
uniform vec3 headPos,headRight,headUp;
varying vec2 disc;
varying vec4 tint;
void main(){
 vec3 p=vertex_position;
 float h=fract(sin(dot(p,vec3(73.17,12.4,81.3)))*4153.2);
 float scatter=1.0-smoothstep(0.0,1.55,pulse.x-h*.35);
 p.x+=scatter*(h-.5+.42*sin(p.z*4.+pulse.x*3.));
 p.z+=scatter*(h-.5)*1.3;
 // One physical disc per sample. Both eyes see the same geometry, size and color.
 float dist=length(p-headPos);
 int corner=gl_VertexID & 3;
 disc=vec2(float(corner & 1),float(corner >> 1))*2.0-1.0;
 float radius=clamp(.0048+.0012*dist,.003,.012);
 vec3 offset=(headRight*disc.x+headUp*disc.y)*radius;
 gl_Position=matrix_viewProjection*vec4(p+offset,1.);
 float g=.5+.5*sin(p.x*.72-p.z*.96+pulse.y*.65);
 vec3 c=mix(vec3(.20,.93,1.),vec3(.62,.42,1.),smoothstep(.0,.56,g));
 c=mix(c,vec3(1.,.61,.24),smoothstep(.52,.98,g));
 float band=exp(-5.*abs(p.z-3.5*fract(pulse.y*.24)));
 tint=vec4(c+.36*band,pulse.z*(.6+.4*h)*smoothstep(.38,.78,dist)*clamp(1.5-dist*.13,.24,1.));
}`
const fragmentGLSL=`
varying vec4 tint;
varying vec2 disc;
void main(){
 float r=length(disc)*.5;
 if(r>.5)discard;
 gl_FragColor=vec4(tint.rgb,tint.a*(1.-smoothstep(.27,.5,r)));
}`
export function installPoints(app,Mesh,Instance,Shader,blend,cam){
 const axes=[new Float32Array(3),new Float32Array(3),new Float32Array(3)]
 const xr=app.xr,layer=app.scene.layers.getLayerById(0)
 const mix=app.graphicsDevice.scope.resolve('tourCloudMix')
 const pulse=new Float32Array(3)
 let instance,active=false,held=false,intro=false,points=false,time=0,value=0
 mix.setValue(0)
 function set(v){
  value=v;mix.setValue(v)
  if(instance){instance.visible=v>0; pulse[2]=v}
  app.renderNextFrame=true
 }
 function start(){
  if(!instance)return
  active=true;held=false;intro=true;points=false;time=0;set(1)
 }
 function end(){active=false;held=false;intro=false;points=false;set(0)}
 xr.on('start',start);xr.on('end',end)
 window.roomCloud.then(raw=>{
  const count=raw.length/3,coords=new Float32Array(count*12),indices=new Uint32Array(count*6)
  for(let i=0;i<count;i++){
   const j=i*4,k=i*6
   for(let v=0;v<4;v++){
    const a=3*(j+v)
    coords[a]=-raw[3*i]/55;coords[a+1]=-raw[3*i+1]/55;coords[a+2]=raw[3*i+2]/55
   }
   indices[k]=j;indices[k+1]=j+1;indices[k+2]=j+2
   indices[k+3]=j+2;indices[k+4]=j+1;indices[k+5]=j+3
  }
  const mesh=new Mesh(app.graphicsDevice)
  mesh.setPositions(coords);mesh.setIndices(indices);mesh.update()
  const mat=new Shader({uniqueName:'RoomCloudXR',attributes:{vertex_position:'POSITION'},vertexGLSL,fragmentGLSL})
  mat.blendType=blend;mat.depthWrite=true;mat.cull=0;mat.setParameter('pulse',pulse);mat.setParameter('headPos',axes[0]);mat.setParameter('headRight',axes[1]);mat.setParameter('headUp',axes[2]);mat.update()
  instance=new Instance(mesh,mat,app.root);instance.cull=false;instance.visible=false
  layer.addMeshInstances([instance])
  if(xr.active)start()
 }).catch(e=>console.warn('XR points unavailable',e))
 app.on('update',dt=>{
  if(!active)return
  const right=xr.input.inputSources.find(s=>!s.hand&&s.handedness==='right'&&s.gamepad)
  const down=!!right?.gamepad.buttons[5]?.pressed
  if(xr.session?.visibilityState&&xr.session.visibilityState!=='visible'){held=down;return}
  if(down&&!held){points=!points;intro=false}
  held=down
  time+=Math.min(.06,dt)
  if(intro&&time>=2.6)intro=false
  if(!intro&&!points&&!value)return
  const m=cam.getWorldTransform().data
  axes[0].set(m.subarray(12,15));axes[1].set(m.subarray(0,3));axes[2].set(m.subarray(4,7))
  pulse[0]=intro?time:2;pulse[1]=time
  const step=Math.min(.06,dt)/(points?.5:1.05)
  set(intro||points?Math.min(1,value+step):Math.max(0,value-step))
 })
}
