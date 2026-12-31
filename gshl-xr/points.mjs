const vertexGLSL=`
attribute vec3 vertex_position;
uniform mat4 matrix_viewProjection;
uniform vec3 pulse;
varying vec4 tint;
void main(){
 vec3 p=vertex_position;
 float h=fract(sin(dot(p,vec3(73.17,12.4,81.3)))*4153.2);
 float scatter=1.0-smoothstep(0.0,1.55,pulse.x-h*.35);
 p.x+=scatter*(h-.5+.42*sin(p.z*4.+pulse.x*3.));
 p.z+=scatter*(h-.5)*1.3;
 vec4 clip=matrix_viewProjection*vec4(p,1.);
 gl_Position=clip;
 gl_PointSize=clamp(7.5/max(clip.w,.3),1.6,6.);
 float g=.5+.5*sin(p.x*.72-p.z*.96+pulse.y*.65);
 vec3 c=mix(vec3(.20,.93,1.),vec3(.62,.42,1.),smoothstep(.0,.56,g));
 c=mix(c,vec3(1.,.61,.24),smoothstep(.52,.98,g));
 float band=exp(-5.*abs(p.z-3.5*fract(pulse.y*.24)));
 tint=vec4(c+.36*band,pulse.z*(.6+.4*h)*smoothstep(.12,.45,clip.w)*clamp(1.5-clip.w*.13,.24,1.));
}`
const fragmentGLSL=`
varying vec4 tint;
void main(){
 float r=length(gl_PointCoord-.5);
 if(r>.5)discard;
 gl_FragColor=vec4(tint.rgb,tint.a*(1.-smoothstep(.27,.5,r)));
}`
export function installPoints(app,Mesh,Instance,Shader,blend){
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
  const coords=Float32Array.from(raw,(v,i)=>v/(i%3===2?55:-55))
  const mesh=new Mesh(app.graphicsDevice)
  mesh.setPositions(coords);mesh.update(0)
  const mat=new Shader({uniqueName:'RoomCloudXR',attributes:{vertex_position:'POSITION'},vertexGLSL,fragmentGLSL})
  mat.blendType=blend;mat.depthWrite=false;mat.cull=0;mat.setParameter('pulse',pulse);mat.update()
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
  pulse[0]=intro?time:2;pulse[1]=time
  const step=Math.min(.06,dt)/(points?.5:1.05)
  set(intro||points?Math.min(1,value+step):Math.max(0,value-step))
 })
}
