export function mountMirror(view,cam,{Layer,Texture,RenderTarget,Entity,Color,Material,Mesh,Instance,V,rgba},home){
 const {app}=view,dev=app.graphicsDevice,xr=app.xr
 const button=document.getElementById('glass'),meter=document.getElementById('meter')
 home()
 document.getElementById('home').onclick=home
 const layer=new Layer({name:'Single wall mirror'})
 app.scene.layers.insertOpaque(layer,0)
 const world=cam.camera.layers.slice()
 cam.camera.layers=[...world,layer.id]
 const tex=new Texture(dev,{width:192,height:640,format:rgba,mipmaps:false,addressU:1,addressV:1})
 const eye=new Entity('Mirror view',app)
 app.root.addChild(eye)
 eye.addComponent('camera',{priority:cam.camera.priority-2,renderTarget:new RenderTarget({colorBuffer:tex,depth:true}),layers:world,clearColor:new Color(.24,.205,.18),farClip:50,frustumCulling:false})
 const plane=4.1972,left=1.8063,right=.9253,bottom=.01,top=2.895
 let x=1,z=1.52,d=2
 eye.camera.calculateProjection=m=>{
   const n=eye.camera.nearClip,k=n/d
   m.setFrustum((x-left)*k,(x-right)*k,(bottom-z)*k,(top-z)*k,n,50)
 }
 const mat=new Material()
 mat.useLighting=false;mat.cull=0;mat.emissiveMap=tex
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
 const target=new V(),up=new V(0,0,1)
 app.on('update',()=>{
  const vr=xr?.active
  const down=vr&&xr.input.inputSources.some(s=>!s.hand&&s.gamepad?.buttons[1]?.pressed)
  if(down&&!held)button.click()
  held=down
  const p=cam.getPosition()
  x=p.x;z=p.z;d=plane-p.y
  const live=view.state.loaded&&!xr?.cloudVisible&&!document.getElementById('only').checked
  const enabled=on&&live&&d>.06
  eye.enabled=pane.visible=enabled
  mask.setValue(enabled?1:0)
  if(enabled){
   eye.setPosition(x,plane+d,z)
   eye.lookAt(target.set(x,plane,z),up)
   eye.camera.nearClip=d+.12
  }
  app.renderNextFrame=true
  if(!live||document.hidden){reset();return}
  const key=vr?'VR '+Math.round(xr.tourScale*100)+'% AA'+xr.aaLevel:'Экран '+innerWidth+'×'+innerHeight
  if(mode!==key){mode=key;rates=[];reset();show()}
  const now=performance.now()
  if(now<start)return
  if(!frames)start=now
  frames++
  if(now-start>=2000){rates[+on]=+((frames-1)*1000/(now-start)).toFixed(1);show();frames=0}
 })
 show()
}
