import {install,free,aim} from './xr.mjs'
import {gestures} from './gestures.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const grid=JSON.parse(fs.readFileSync('map.json')).grid
let time=0;globalThis.performance={now:()=>time}
function pose(key,gap,x=.1){
 let p=[]
 p[6]={x,y:-1.1,z:1.07};p[7]={x,y:-1.1,z:1.035};p[9]={x,y:-1.1,z:1};p[4]={x:x+gap,y:-1.1,z:1}
 return {key,p}
}
for(const side of ['left','right']){
 const events={},on=(k,f)=>(events[k]??=[]).push(f),emit=(k,x)=>events[k].forEach(f=>f(x))
 let jumps=0,lines=0,loc
 const rig={setPosition(x,y,z){loc={x,y,z}},setEulerAngles(){},rotateLocal(){},translate(x,y){jumps++;loc.x+=x;loc.y+=y}}
 const s={handedness:side==='left'?'right':'left',targetRayMode:'tracked-pointer',getOrigin:()=>({x:.1,y:-1.1,z:1}),getDirection:()=>({x:0,y:0,z:-1}),gamepad:{axes:[0,0,0,0]}}
 globalThis.document={getElementById:()=>({classList:{contains:()=>false}})}
 const xr={on,input:{on,inputSources:[s]}}
 class V{constructor(x,y,z){Object.assign(this,{x,y,z})}}
 install({app:{xr,on,drawLine(){lines++}}},{parent:rig,getPosition:()=>loc,forward:{x:0,y:1}},grid,V,V,()=>[0,0,1.52,Math.PI],()=>{})
 emit('start')
 const frame=(ms,gap,x)=>{time+=ms;xr.tourHands=gap?[pose(side,gap,x)]:[];emit('update',.01)}
 frame(20,.06);assert.equal(lines,97);frame(170,.031,3);frame(40,.015,3)
 assert.equal(jumps,1);assert.equal(loc.x,.1)
 frame(500,.015);assert.equal(jumps,1)
 frame(30,.06,8);frame(150,.015,8);assert.equal(jumps,1)
 frame(500,.06);frame(200,0);frame(50,.014);assert.equal(jumps,1)
 emit('selectstart',s);emit('selectend',s);assert.equal(jumps,2)
 xr.input.inputSources=[];frame(500,.06);frame(170,.015);assert.equal(jumps,3)
 console.log(side,'OK')
}
