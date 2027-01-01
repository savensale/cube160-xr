import {Decoder} from '../gshl/js/decoder.js'

// Keep the WASM decoder's float attributes and signed SH bytes, including per-splat range.
const shader = `
vec3 getCenter(){return loadPosOpacity().xyz;}
vec4 getRotation(){return normalize(loadRotation());}
vec3 getScale(){return exp(loadScaleRed().xyz);}
vec4 getColor(){
 return vec4(vec3(loadScaleRed().w, loadGreenBlue().xy)*0.28209479177+0.5,
  1.0/(1.0+exp(-loadPosOpacity().w)));
}
int signedByte(uint a,int shift){return int(a << uint(24-shift)) >> 24;}
void readSHData(out vec3 sh[15],out float scale){
 uvec4 r=loadShTexture0(),g=loadShTexture1(),b=loadShTexture2();
 scale=loadGreenBlue().z/127.0;
 for(int i=0;i<15;i++){
  int j=i/4,k=(i%4)*8;
  sh[i]=vec3(signedByte(r[j],k),signedByte(g[j],k),signedByte(b[j],k));
 }
}`
export async function direct(device,blob,label,{Base,Format,float,uint}){
 const names=['posOpacity','scaleRed','rotation','greenBlue','shTexture0','shTexture1','shTexture2']
 class Resource extends Base{
  constructor(n){
   const centers=new Float32Array(3*n)
   super(device,{numSplats:n,getCenters:()=>centers,calcAabb:box=>{box.center.set(0,-1.5,0);box.halfExtents.set(12,6,12)}})
   this._format=new Format(device,names.map((name,i)=>({name,format:i<4?float:uint})),{readGLSL:shader})
   this.streams.init(this.format,n)
  }
  configureMaterialDefines(d){d.set('SH_BANDS',3)}
 }
 const decoder=await Decoder.create({workers:2})
 let resource,textures,data,count=0
 try{
  await decoder.decode(new Uint8Array(await blob.arrayBuffer()),{
   header(h){
    resource=new Resource(h.splats)
    textures=names.map(name=>resource.streams.getTexture(name))
    data=textures.map(t=>t.lock())
   },
   chunk(c){
    const p=c.posOpacity,centers=resource.centers
    for(let i=0;i<c.splats;i++){
     const j=4*i,k=(count+i)*3
     centers[k]=p[j]-=30.5;centers[k+1]=p[j+1];centers[k+2]=p[j+2]+=45
    }
    for(let a=0;a<4;a++)data[a].set(c[names[a]].subarray(0,c.splats*4),count*4)
    const words=new Uint32Array(c.sh.buffer,c.sh.byteOffset,c.sh.byteLength/4)
    for(let a=0;a<3;a++)for(let j=0;j<4;j++){
     const offset=(4*a+j)*c.texels,dst=data[4+a]
     for(let i=0;i<c.splats;i++)dst[4*(i+count)+j]=words[offset+i]
    }
    count+=c.splats
    label.textContent='GSHL · GPU '+Math.round(count/resource.numSplats*100)+'%'
   }
  })
  if(count!==resource.numSplats)throw Error('Incomplete GSH3')
  textures.forEach(t=>t.unlock())
  return resource
 }catch(e){resource?.destroy();throw e}
 finally{decoder.pool.forEach(t=>t.worker.terminate())}
}
