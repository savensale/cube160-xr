import {gestures} from './gestures.mjs?v=4'
// PlayCanvas scene uses Z up. Map coordinates are -worldX, -worldY.
export function free(grid,x,y){
  const k=grid.k||20,u=Math.floor(90-x*k),v=Math.floor(90+y*k)
  return u>=0&&u<180&&v>=0&&v<180&&!!grid[u+180*v]
}
export function aim(grid,o,d){
  const t=d.z<-.01 ? (0.025-o.z)/d.z : Infinity
  const reach=t>0?Math.min(t,8):2
  const x=o.x+d.x*reach,y=o.y+d.y*reach,z=o.z+d.z*reach
  return {x,y,z,ok:t>0&&t<=8&&free(grid,x,y)}
}
export function install(view,cam,grid,V,Color,prepare,restore,m60=false){
  const app=view.app,xr=app.xr,rig=cam.parent
  const el=id=>document.getElementById(id)
  const guide=el('guide'),enter=el('enter'),status=el('status')
  const lite=new URLSearchParams(globalThis.location?.search).get('lite')==='1'
  const spirula=document.body?.dataset?.tour==='spirula'
  el('model').textContent=lite?'Lite · 850 тыс.':(m60||spirula)?'Full · 1,50 млн':'Full · 2 млн'
  const other=el('other')
  if(other)other.href=((spirula||m60)?'./':'spirula.html')+'?lite='+(lite?1:0)+'&v=7'
  el('swap').href=lite?'?lite=0':'?lite=1'
  el('swap').textContent=lite?'Открыть Full · больше деталей':'Открыть Lite · быстрее'
  el('scale').value=lite?'0.58':'0.72'
  setupAA(app,xr,el('vrAA'),el('scale'))
  el('fps').checked=true;el('model').textContent=document.querySelector('#codec').selectedOptions[0].textContent
  let mirrors=false,active=false,held=null,latch=false,heading=0
  el('back').onclick=()=>guide.close()
  el('vr').onclick=async()=>{
    guide.showModal()
    status.textContent='Проверяю WebXR…'
    enter.disabled=true
    const ok=await navigator.xr?.isSessionSupported('immersive-vr').catch(()=>false)
    status.textContent=ok?'Оставайтесь внутри границ игровой зоны.':'Откройте ссылку в браузере шлема с поддержкой WebXR.'
    enter.disabled=el("hands").disabled=!ok
  }
  el('hands').onclick=()=>start(true)
  enter.onclick=()=>start(false)
  async function start(hands){
    if(!xr)return
    xr.requireHands=hands
    xr.tourScale=Number(el('scale').value)
    xr.showRate=el('fps').checked
    el('hands').disabled=true
    enter.disabled=true
    try{await view.startXR('vr');guide.close()}
    catch(e){status.textContent=(hands?'Браузер не включил отслеживание рук. Проверьте разрешения и режим рук в Pico. ':'Не удалось войти в VR. ')+e.message}
    finally{enter.disabled=el('hands').disabled=false}
  }
  if(!xr)return
  let calibrate=false
  if(m60){
    xr.tourOwnFloor=true
    // XR update follows a valid viewer pose. Keep subsequent head motion 1:1.
    xr.on('update',()=>{
      if(!active||!calibrate)return
      const measured=cam.getLocalPosition().y
      if(!Number.isFinite(measured))return
      rig.translate(0,calibrate-measured,0)
      calibrate=false
    })
  }
  const pos=(x,y,z)=>new V(x,y,z),mint=new Color(.18,1,.75),red=new Color(1,.17,.08)
  const cx=grid.cx??-9.5,cz=grid.cz??0,floor=grid.floor??.32
  const local=p=>m60?new V(p.x-cx,cz-p.z,p.y-floor):p
  const dir=p=>m60?new V(p.x,-p.z,p.y):p
  const scene=p=>m60?new V(p.x+cx,p.z+floor,cz-p.y):p
  const orient=()=>{rig.setEulerAngles(m60?0:90,0,0);rig.rotateLocal(0,heading,0)}
  const move=(x,y)=>{const p=local(cam.getPosition());if(m60)rig.translate(x-p.x,0,p.y-y);else rig.translate(x-p.x,y-p.y,0)}
  xr.on('start',()=>{
    mirrors=!m60&&!spirula&&el('mirror').classList.contains('on')
    const [x,y,,yaw]=prepare()
    if(m60)calibrate=Number(el("eyeHeight")?.value??1.53)
    heading=180-yaw*180/Math.PI
    if(m60)rig.setPosition(cx-x,floor,cz+y);else rig.setPosition(-x,-y,0);orient()
    active=true;latch=false;held=null
  })
  xr.on('end',()=>{active=false;held=null;if(mirrors)restore()})
  const gesture=gestures(aim,grid,free)
  const controller=s=>!s.hand&&s.targetRayMode==='tracked-pointer'
  const target=s=>aim(grid,local(s.getOrigin()),dir(s.getDirection()))
  const focused=()=>!xr.session?.visibilityState||xr.session.visibilityState==='visible'
  xr.on('end',gesture.cancel)
  xr.input.on('selectstart',s=>{
    if(active&&focused()&&controller(s)&&!held){held=s;gesture.cancel()}
  })
  xr.input.on('remove',s=>{if(s===held)held=null;gesture.cancel()})
  xr.input.on('selectend',s=>{
    if(!active||held!==s)return
    held=null
    if(!focused()||!xr.input.inputSources.includes(s))return
    const p=target(s)
    if(p.ok)move(p.x,p.y)
  })
  const line=(a,b,c)=>app.drawLine(scene(a),scene(b),c,false)
  function show(o,p){
      const c=p.ok?mint:red
      line(o,pos(p.x,p.y,p.z),c)
      if(!p.ok){
        for(const k of [-1,1])line(pos(p.x-.09,p.y-.09*k,p.z-.05),pos(p.x+.09,p.y+.09*k,p.z+.05),red)
        return
      }
      for(const r of [.135,.15,.165]){
        let a=pos(p.x+r,p.y,p.z)
        for(let i=1;i<=32;i++){
          const b=pos(p.x+r*Math.cos(i*Math.PI/16),p.y+r*Math.sin(i*Math.PI/16),p.z)
          line(a,b,c);a=b
        }
      }
  }
  app.on('update',dt=>{
    if(!active)return
    if(!focused()){held=null;gesture.cancel();return}
    if(held){show(local(held.getOrigin()),target(held));return}
    const controllers=xr.input.inputSources.filter(controller)
    const s=controllers.find(c=>c.gamepad?.axes.some(x=>Math.abs(x)>.24))
    if(!s){
      latch=false
      const hands=(xr.tourHands||[]).filter(h=>!controllers.some(c=>c.handedness===h.key))
      const result=gesture.tick(m60?hands.map(h=>({key:h.key,p:h.p.map(v=>v&&local(v))})):hands,performance.now())
      if(result?.jump)move(result.jump.x,result.jump.y)
      else if(result)show(result.o,result.p)
      return
    }
    gesture.cancel()
    const a=s.gamepad?.axes
    if(!a||a.length<2)return
    const h=a[a.length-2],v=a[a.length-1],{x,y}=local(cam.getPosition())
    if(Math.abs(h)<.32)latch=false
    if(Math.abs(h)>.67&&Math.abs(h)>Math.abs(v)){
      if(!latch){heading-=30*Math.sign(h);orient();move(x,y);latch=true}
      return
    }
    if(Math.abs(v)<.25)return
    const f=dir(cam.forward),len=Math.hypot(f.x,f.y)
    if(len<.1)return
    const scale=-Math.sign(v)*(Math.abs(v)-.25)*Math.min(dt,.05)/len
    const nx=x+scale*f.x,ny=y+scale*f.y
    if(free(grid,nx,ny))move(nx,ny)
  })
}

export function setupAA(app,xr,menu,scale){
  const filter=app.graphicsDevice.scope.resolve('xrSmoothing')
  const desktop=[window.tourAdaptive?.48:0,0]
  const levels=[[0,0],[.48,0],[.95,.16],[1.55,.38]]
  let active=false,held=false
  try{
    menu.value=localStorage.getItem('tourAA')??'2'
    scale.value=localStorage.getItem('tourRender')??scale.value
  }catch{menu.value='2'}
  if(!menu.value)menu.value='2'
  if(!scale.value)scale.value='0.72'
  function apply(){
    xr.aaLevel=Number(menu.value)
    filter.setValue(active?levels[xr.aaLevel]:desktop)
    xr.aaUntil=performance.now()+2400
    app.renderNextFrame=true
  }
  menu.onchange=()=>{apply();try{localStorage.setItem('tourAA',menu.value)}catch{}}
  scale.onchange=()=>{try{localStorage.setItem('tourRender',scale.value)}catch{}}
  apply()
  xr.on('start',()=>{active=true;held=false;apply()})
  xr.on('end',()=>{active=false;apply()})
  app.on('update',()=>{
    if(!active)return
    const right=xr.input.inputSources.find(s=>!s.hand&&s.handedness==='right'&&s.gamepad)
    const down=!!right?.gamepad.buttons[4]?.pressed
    if(down&&!held&&(!xr.session?.visibilityState||xr.session.visibilityState==='visible')){
      menu.value=String((xr.aaLevel+1)%levels.length)
      menu.onchange()
    }
    held=down
  })
}
