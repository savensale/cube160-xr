import {download} from './download.mjs?v=mone1'
import {install,free} from './xr.mjs?v=mone1'
export async function start(create,settings,attach,Mesh,Instance,Material,V,Color){
 const el=id=>document.getElementById(id)
 const lite=new URLSearchParams(location.search).get('lite')==='1'
 const mone=!!document.body.dataset.mone
 const cx=mone?0:-9.5,cz=mone?3:0,k=mone?15:20,eye=mone?.61:1.85
 const model=mone?'mone.sog':lite?'m60-lite.sog':'room.m60k.sog'
 const {grid}=await (await fetch(mone?'mone-map.json':'m60-map.json')).json()
 if(mone)Object.assign(grid,{k,cx,cz,floor:-.92})
 const places=mone?[['Старт',-2.3,.55,0],['У прохода',-.5,.85,1.57],['Дальняя комната',-1.6,3.8,3.14],['У стола',-1.4,-2.5,1.57]]:[['Гостиная',7.75,.25,0],['У окна',7.8,3.35,3.55],['Холл',10,.22,-1.57],['Коридор',12.6,.23,-1.57]]
 const menu=el('places'),surface=el('scene'),map=el('map'),ctx=map.getContext('2d')
 let x,y,yaw,pitch,drag,dirty=true
 const keys=new Set()
 function reset(i){[,x,y,yaw]=places[i];pitch=-.12;dirty=true;menu.selectedIndex=i}
 places.forEach(([name],i)=>menu.add(new Option(name,i)))
 reset(0)
 menu.onchange=()=>reset(menu.selectedIndex)
 el('home').onclick=()=>reset(0)
 el('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
 map.width=map.height=180
 const place=(a,b)=>{if(free(grid,-cx-a,-b)){x=a;y=b;dirty=true}}
 map.onclick=e=>{const r=map.getBoundingClientRect();place(-cx-90/k+180/k*(e.clientX-r.left-6)/(r.width-12),90/k-180/k*(e.clientY-r.top-6)/(r.height-12))}
 function paint(){
  ctx.clearRect(0,0,180,180);ctx.fillStyle='#ffedd1'
  grid.forEach((v,i)=>{if(v)ctx.fillRect(i%180,Math.floor(i/180),1,1)})
  ctx.save();ctx.translate(90+(x+cx)*k,90-y*k);ctx.rotate(yaw)
  ctx.fillStyle='#c45d25';ctx.beginPath();ctx.moveTo(0,-9);ctx.lineTo(5,5);ctx.lineTo(-5,5);ctx.fill();ctx.restore()
 }
 surface.onpointerdown=e=>{surface.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,yaw,pitch]}
 surface.onpointermove=e=>{if(!drag)return;const d=e.pointerType==='mouse'?.004:-.004;yaw=drag[2]+(e.clientX-drag[0])*d;pitch=Math.max(-1.5,Math.min(1.5,drag[3]-(e.clientY-drag[1])*d));dirty=true}
 surface.onlostpointercapture=()=>drag=null
 window.addEventListener('keydown',e=>keys.add(e.code))
 window.addEventListener('keyup',e=>keys.delete(e.code))
 window.addEventListener('blur',()=>keys.clear())
 window.addEventListener('resize',()=>dirty=true)
 const options=settings()
 options.cameras[0].initial={position:[-x,eye,y+cz],target:[-x,eye-.12,y+cz+1],fov:82}
 const blob=await download(model,el('loading'))
 el('loading').textContent='Подготавливаю сцену…'
 const view=await create({container:el('engine'),settings:options,contentUrl:model,contents:Promise.resolve(new Response(blob,{headers:{'Content-Length':String(blob.size)}})),ui:false,renderer:'webgl',noanim:true,nofx:true,stochastic:'off',lang:'ru'})
 view.state.inputEnabled=false
 const app=view.app,cam=app.root.findByName('camera')
 for(const key of ['mirrorActive','kitchenActive'])app.graphicsDevice.scope.resolve(key).setValue(0)
 if(app.xr)attach(app,Mesh,Instance,Material,V,Color,cam)
 install(view,cam,grid,V,Color,()=>{keys.clear();dirty=true;return [x+cx,y,1.53,yaw]},()=>{},true)
 if(mone){el('model').textContent='1,76 млн';el('swap').style.display='none'}
 const held=(a,b)=>Number(keys.has(a)||keys.has(b))
 app.on('update',dt=>{
   if(app.xr?.active)return
   const stride=Math.min(.05,dt)*1.25,u=Math.sin(yaw),v=Math.cos(yaw)
   const f=stride*(held('KeyW','ArrowUp')-held('KeyS','ArrowDown')),r=stride*(held('KeyD','ArrowRight')-held('KeyA','ArrowLeft'))
   if(f||r){place(x+u*f+v*r,y);place(x,y+v*f-u*r)}
   cam.setPosition(-x,eye,y+cz);cam.lookAt(new V(-x-u,eye+Math.tan(pitch),y+cz+v),new V(0,1,0))
   cam.camera.horizontalFov=innerWidth>innerHeight;cam.camera.fov=85;cam.camera.nearClip=.04
   if(dirty){paint();app.renderNextFrame=true;dirty=false}
   if(view.state.loaded)el('loading').style.display='none'
 })
 app.renderNextFrame=true
}
