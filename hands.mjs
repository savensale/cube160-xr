 // One mesh per tracked hand. PlayCanvas joints are already in world space.
const links=[[0,1],[1,2],[2,3],[3,4]]
for(const base of [5,10,15,20]){
  links.push([0,base])
  for(let j=0;j<4;j++)links.push([base+j,base+j+1])
}
const palm=[[0,1,5],[1,2,6],[1,6,5]]
for(const b of [5,10,15])palm.push([0,b,b+5],[b,b+1,b+6],[b,b+6,b+5])
const N=8
const ring=Array.from({length:N},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)])
const radii=[16,12,11,9,8,...[1,1,.94,.82].flatMap(k=>[12,11,9,8,7].map(v=>k*v))].map(x=>x*.001)
export function geometry(){
  const coords=[],colors=[],indices=[]
  const vertex=(x,y,z,light,tip=false)=>{
    coords.push(x,y,z)
    const rgb=tip?[64,243,210]:[215,233,248]
    colors.push(...rgb.map(v=>Math.round(v*light)),255)
  }
  function join(a,b){
    for(let i=0;i<N;i++){const j=(i+1)%N;indices.push(a+i,b+i,b+j,a+i,b+j,a+j)}
  }
  function build(p){
    coords.length=colors.length=indices.length=0
    const pinch=Math.hypot(p[4].x-p[9].x,p[4].y-p[9].y,p[4].z-p[9].z)<.032
    for(const [a,b,c] of palm){
      const offset=coords.length/3
      for(const i of [a,b,c])vertex(p[i].x,p[i].y,p[i].z,.68)
      indices.push(offset,offset+1,offset+2)
    }
    for(const [a,b] of links){
      const A=p[a],B=p[b],dx=B.x-A.x,dy=B.y-A.y,dz=B.z-A.z
      const len=Math.hypot(dx,dy,dz)||1,x=dx/len,y=dy/len,z=dz/len
      const h=Math.hypot(x,y),u=h>1e-5?-y/h:1,v=h>1e-5?x/h:0
      const start=coords.length/3
      for(const i of [a,b])for(const [cs,sn] of ring){
        const nx=u*cs-z*v*sn,ny=v*cs+z*u*sn,nz=h*sn,r=radii[i]
        vertex(p[i].x+r*nx,p[i].y+r*ny,p[i].z+r*nz,.74+.21*nz-.07*nx)
      }
      join(start,start+N)
    }
    for(let i=0;i<25;i++){
      const r=radii[i],a=p[i]
      for(let j=0;j<=4;j++){
        const lat=(j-2)*Math.PI/4,t=Math.cos(lat)*r,k=Math.sin(lat)
        const start=coords.length/3
        for(const [cs,sn] of ring)vertex(a.x+t*cs,a.y+t*sn,a.z+r*k,.74+.21*k-.05*cs,pinch&&(i===4||i===9))
        if(j)join(start-N,start)
      }
    }
    return {coords,colors,indices}
  }
  return build
}
export function attachHands(app,Mesh,Instance,Material,V,Color,cam){
  const models=new Map(),xr=app.xr
  const layer=app.scene.layers.getLayerById(0)
  function create(){
    const mat=new Material()
    mat.useLighting=false;mat.cull=0;mat.diffuse.set(0,0,0)
    mat.emissive.set(1,1,1);mat.emissiveVertexColor=true;mat.emissiveVertexColorChannel='rgb';mat.update()
    const mesh=new Mesh(app.graphicsDevice),build=geometry()
    let instance
    return {
      draw(p){
        const {coords,colors,indices}=build(p)
        mesh.setPositions(coords);mesh.setColors32(colors)
        if(!instance)mesh.setIndices(indices)
        mesh.update()
        if(!instance){
          instance=new Instance(mesh,mat,app.root);instance.cull=false
          layer.addMeshInstances([instance])
        }
        instance.visible=true
      },
      hide(){if(instance)instance.visible=false},
      dispose(){if(instance){layer.removeMeshInstances([instance]);instance.destroy()}mat.destroy()}
    }
  }
  const names=['wrist']
  for(const finger of ['thumb','index-finger','middle-finger','ring-finger','pinky-finger']){
    for(const segment of ['metacarpal','phalanx-proximal','phalanx-intermediate','phalanx-distal','tip']){
      if(finger==='thumb'&&segment==='phalanx-intermediate')continue
      names.push(finger+'-'+segment)
    }
  }
  const glyph={H:'bcefg',J:'bcde',0:'abcdef',1:'bc',2:'abdeg',3:'abcdg',4:'bcfg',5:'acdfg',6:'acdefg',7:'abc',8:'abcdefg',9:'abcdfg'}
  const lines={a:[0,0,1,0],b:[1,0,1,1],c:[1,1,1,2],d:[0,2,1,2],e:[0,1,0,2],f:[0,0,0,1],g:[0,1,1,1]}
  function hud(n,j){
    const c=j?new Color(.25,1,.75):new Color(1,.68,.22)
    const m=cam.getWorldTransform()
    const point=(x,y)=>m.transformPoint(new V((x-4.5)*.012,-.13-y*.012,-.68))
    let i=0
    for(const char of 'H'+n+' J'+String(j).padStart(2,'0')){
      for(const token of glyph[char]||''){
        const [x,y,u,v]=lines[token]
        app.drawLine(point(i+x,y),point(i+u,v),c,false)
      }
      i+=1.55
    }
  }
  let samples=[],peak=0,since=0
  xr.on('start',()=>{peak=0;since=performance.now()})
  xr.on('end',()=>{
    document.getElementById('lastHands').textContent='Последний сеанс · суставов одновременно до '+peak+' из 50'
    samples=[];xr.tourHands=[]
    for(const m of models.values())m.dispose()
    models.clear()
  })
  xr.on('update',frame=>{
    samples=[]
    if(!frame?.session||frame.session.visibilityState==='hidden')return
    for(const source of frame.session.inputSources){
      if(!source.hand)continue
      const points=names.map(name=>{
        const space=source.hand.get(name)
        if(!space)return null
        try{
          const pose=frame.getJointPose?.(space,xr._referenceSpace)??frame.getPose?.(space,xr._referenceSpace)
          if(!pose)return null
          const {x,y,z}=pose.transform.position
          return new V(x,y,z)
        }catch{return null}
      })
      samples.push({key:source.handedness,points})
    }
  })
  const cyan=new Color(.2,1,.85)
  app.on('update',()=>{
    for(const m of models.values())m.hide()
    if(!xr.active||xr.session?.visibilityState==='hidden')return
    let count=0;xr.tourHands=[]
    const world=cam.parent.getWorldTransform()
    for(const {key,points} of samples){
      const p=points.map(v=>v&&world.transformPoint(v))
      xr.tourHands.push({key,p})
      const n=p.filter(Boolean).length
      count+=n
      for(const [a,b] of links)if(p[a]&&p[b])app.drawLine(p[a],p[b],cyan,false)
      if(n!==25||!layer)continue
      try{
        if(!models.has(key))models.set(key,create())
        models.get(key).draw(p)
      }catch(e){console.warn('Hand surface',e.message)}
    }
    peak=Math.max(peak,count)
    if(xr.requireHands&&(performance.now()-since<5000))hud(samples.length,count)
  })
}
