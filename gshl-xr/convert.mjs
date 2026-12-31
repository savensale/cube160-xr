import {Decoder} from '../gshl/js/decoder.js'
const clamp=(v,n)=>Math.max(0,Math.min(n,Math.round(v*n)))
function rotation(q,o){
 let k=0
 for(let j=1;j<4;j++)if(Math.abs(q[o+j])>Math.abs(q[o+k]))k=j
 let r=k,f=Math.sign(q[o+k])*Math.SQRT1_2
 for(let j=0;j<4;j++)if(j!==k)r=(r<<10)|clamp(q[o+j]*f+.5,1023)
 return r
}
function pack(a,i,min,max){
 const norm=j=>(a[i+j]-min[j])/(max[j]-min[j]||1)
 return clamp(norm(0),2047)<<21|clamp(norm(1),1023)<<11|clamp(norm(2),2047)
}
export async function convert(blob,label){
 const d=await Decoder.create({workers:2})
 let header,buffer,meta,v,sh,count=0,total
 try{
 await d.decode(new Uint8Array(await blob.arrayBuffer()),{
 header(h){
 total=h.splats
 const blocks=Math.ceil(total/256)
 const props=(type,names)=>names.map(n=>'property '+type+' '+n+'\n').join('')
 header='ply\nformat binary_little_endian 1.0\nelement chunk '+blocks+'\n'+props('float','min_x min_y min_z max_x max_y max_z min_scale_x min_scale_y min_scale_z max_scale_x max_scale_y max_scale_z min_r min_g min_b max_r max_g max_b'.split(' '))+'element vertex '+total+'\n'+props('uint','packed_position packed_rotation packed_scale packed_color'.split(' '))+'element sh '+total+'\n'+props('uchar',Array.from({length:45},(_,i)=>'f_rest_'+i))+'end_header\n'
 buffer=new ArrayBuffer(blocks*72+total*61)
 meta=new Float32Array(buffer,0,blocks*18)
 v=new Uint32Array(buffer,meta.byteLength,total*4)
 sh=new Uint8Array(buffer,meta.byteLength+v.byteLength)
 },
 chunk(c){
 // Fill complete 256-splat blocks even across decoder chunk boundaries.
 for(let i=0;i<c.splats;i++){
 const j=i*4,p=count%256,t=p*9
 for(let k=0;k<3;k++){
 tmp[t+k]=c.posOpacity[j+k]+[-30.5,45,0][k]
 tmp[t+3+k]=c.scaleRed[j+k]
 tmp[t+6+k]=.5+.28209479177*(k?c.greenBlue[j+k-1]:c.scaleRed[j+3])
 }
 v[count*4+1]=rotation(c.rotation,j)
 v[count*4+3]=clamp(1/(1+Math.exp(-c.posOpacity[j+3])),255)
 const f=c.greenBlue[j+2]/127
 for(let k=0;k<45;k++){
 const a=k%15,b=(k/15|0)*4+(a>>2)
 sh[count*45+k]=clamp(.5+c.sh[(b*c.texels+i)*4+(a&3)]*f/2,254)
 }
 count++
 if(p===255||count===total){
 const start=count-p-1
 for(let b=0;b<3;b++){
 const o=(start/256)*18+b*6,lo=meta.subarray(o,o+3),hi=meta.subarray(o+3,o+6)
 lo.fill(Infinity);hi.fill(-Infinity)
 for(let m=0;m<=p;m++)for(let k=0;k<3;k++){
 const x=tmp[m*9+b*3+k];lo[k]=Math.min(lo[k],x);hi[k]=Math.max(hi[k],x)
 }
 for(let m=0;m<=p;m++){
 const a=m*9+b*3,r=(start+m)*4
 if(b<2)v[r+b*2]=pack(tmp,a,lo,hi)
 else for(let k=0;k<3;k++)v[r+3]|=clamp((tmp[a+k]-lo[k])/(hi[k]-lo[k]||1),255)<<(24-8*k)
 }
 }
 }
 }
 label.textContent='GSHL · Подготовка '+Math.round(count/total*100)+'%'
 }})
 if(count!==total)throw Error('Incomplete GSH3')
 return new Blob([header,buffer])
 }finally{for(const t of d.pool)t.worker.terminate()}
}
const tmp=new Float32Array(256*9)
