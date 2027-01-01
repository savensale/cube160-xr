export function mountMirror(view,cam,{Layer,Texture,RenderTarget,Entity,Color,Material,Mesh,Instance,V,rgba},home){
 const {app}=view,dev=app.graphicsDevice,xr=app.xr
 const button=document.getElementById('glass'),meter=document.getElementById('meter')
 home()
 document.getElementById('home').onclick=home
 const layer=new Layer({name:'Single wall mirror'})
 app.scene.layers.insertOpaque(layer,0)
 const world=cam.camera.layers.slice()
 cam.camera.layers=[...world,layer.id]

 const plane=4.1972,left=1.8063,right=.9253,bottom=.01,top=2.895
 const stereo=new URLSearchParams(location.search).get('stereo')!=='0'
 const target=new V(),up=new V(0,0,1)
 function reflection(index){
  const tex=new Texture(dev,{width:192,height:640,format:rgba,mipmaps:false,addressU:1,addressV:1})
  const eye=new Entity('Mirror view '+index,app)
  eye.enabled=false
  app.root.addChild(eye)
  eye.addComponent('camera',{priority:cam.camera.priority-2+index,renderTarget:new RenderTarget({colorBuffer:tex,depth:true}),layers:world,clearColor:new Color(.24,.205,.18),farClip:50,frustumCulling:false})
  let x=0,z=0,d=1
  function projection(m){
   const n=eye.camera.nearClip,k=n/d
   m.setFrustum((x-left)*k,(x-right)*k,(bottom-z)*k,(top-z)*k,n,50)
  }
  return {tex,update(p){
   eye.enabled=!!p
   if(!p)return
   x=p[0];z=p[2];d=plane-p[1]
   eye.setPosition(x,plane+d,z)
   eye.lookAt(target.set(x,plane,z),up)
   eye.camera.nearClip=d+.12
   // The off-axis frustum changes even at constant distance to the wall.
   eye.camera.calculateProjection=projection
  }}
 }
 const first=reflection(0),second=reflection(1)
 const mat=new Material()
 mat.useLighting=false;mat.cull=0;mat.emissiveMap=first.tex
 mat.setParameter('mirrorSecond',first.tex)
 mat.getShaderChunks().set('emissivePS',`
 uniform uint view_index;
 uniform sampler2D mirrorSecond;
 uniform vec3 material_emissive;
 uniform float material_emissiveIntensity;
 void getEmission() {
   vec4 reflectionColor = view_index == 1u
      ? texture2D(mirrorSecond, {STD_EMISSIVE_TEXTURE_UV})
      : texture2D({STD_EMISSIVE_TEXTURE_NAME}, {STD_EMISSIVE_TEXTURE_UV});
   dEmission = material_emissive * material_emissiveIntensity *
      {STD_EMISSIVE_TEXTURE_DECODE}(reflectionColor).{STD_EMISSIVE_TEXTURE_CHANNEL};
 }
 `)
 mat.emissiveIntensity=4.2;mat.emissive.set(1,1,1);mat.diffuse.set(0,0,0);mat.update()
 const mesh=new Mesh(dev)
 mesh.setPositions([left,plane,bottom,right,plane,bottom,right,plane,top,left,plane,top])
 mesh.setUvs(0,[0,0,1,0,1,1,0,1]);mesh.setIndices([0,1,2,0,2,3]);mesh.update()
 const pane=new Instance(mesh,mat,app.root)
 pane.cull=false;layer.addMeshInstances([pane])
 const mask=dev.scope.resolve('mirrorActive')
 let lastVR=''
 let on=new URLSearchParams(location.search).get('mirror')!=='0',held=false
 let start=0,frames=0,rates=[],mode=''
 function reset(){start=performance.now()+800;frames=0}
 function show(){
  button.textContent='Зеркало '+(on?'вкл':'выкл')
  button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on))
  const [a,b]=rates
  meter.textContent=mode+'  ·  FPS\nБез  '+(a||'—')+'    С  '+(b||'—')+(a&&b?'    '+(b>=a?'+':'')+Math.round(100*(b-a)/a)+'%':'')
  if(mode.startsWith('VR')&&(a||b))lastVR=meter.textContent
  if(mode.startsWith('Экран')&&lastVR)meter.textContent+='\n'+lastVR
 }
 button.onclick=()=>{on=!on;reset();show()}
 window.addEventListener('keydown',e=>{if(e.code==='KeyM'&&!e.repeat)button.click()})
 const center=new Float32Array(3)
 app.on('update',()=>{
  const vr=xr?.active
  const down=vr&&xr.input.inputSources.some(s=>!s.hand&&s.gamepad?.buttons[1]?.pressed)
  if(down&&!held)button.click()
  held=down
  const p=cam.getPosition()

  const camera=cam.camera.camera
  const views=vr&&stereo&&camera.xrViews?.length===2?camera.xrViews:null
  // Apply the XR rig transform, including teleportation and snap turns.
  if(views)camera.updateViewTransforms()
  center[0]=p.x;center[1]=p.y;center[2]=p.z
  const a=views?views[0].positionData:center,b=views?views[1].positionData:null
  const live=view.state.loaded&&!xr?.cloudVisible&&!document.getElementById('only').checked
  const enabled=on&&live&&plane-a[1]>.06&&(!b||plane-b[1]>.06)
  pane.visible=enabled
  mask.setValue(enabled?1:0)
  first.update(enabled?a:null)
  second.update(enabled?b:null)
  mat.setParameter('mirrorSecond',b?second.tex:first.tex)
  app.renderNextFrame=true
  if(!live||document.hidden){reset();return}
  const key=vr?(views?'VR 3D ':'VR Mono ')+Math.round(xr.tourScale*100)+'% AA'+xr.aaLevel:'Экран '+innerWidth+'×'+innerHeight
  if(mode!==key){mode=key;rates=[];reset();show()}
  const now=performance.now()
  if(now<start)return
  if(!frames)start=now
  frames++
  if(now-start>=2000){rates[+on]=+((frames-1)*1000/(now-start)).toFixed(1);show();frames=0}
 })
 show()
}
