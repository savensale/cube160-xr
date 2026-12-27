import {readFileSync} from "node:fs"
import assert from "node:assert/strict"
const s=readFileSync(new URL("app.js",import.meta.url),"utf8")
let Yi,_m=1,walk=0,innerWidth=1000,innerHeight=600
const Al=()=>500*_m
const Sd={setPointerCapture(){},onpointerdown:e=>Yi=[e.clientX,e.clientY],onpointermove(){},onpointerup(){walk++;Yi=null}}
const document={body:{dataset:{tour:"spirula"}}},window={addEventListener(){}},ps=()=>window
const test=eval(s.slice(s.indexOf("const focusPoint="),s.indexOf("Cl.onpointerdown="))+";({focusPoint,pointDepth})")
const ev=(x,type="touch",id=1,t=100)=>({clientX:x,clientY:300,pointerType:type,pointerId:id,type:"pointerup",timeStamp:t})
const matrix={data:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}
const scene={resource:{centers:Array(10).fill([-1,0,-2,2,0,-4,0,0,-6]).flat()},entity:{getWorldTransform:()=>({clone:()=>({mul2:()=>matrix})})}}
const depth=()=>test.pointDepth(scene,{camera:{}},1)
assert.equal(depth(),6)
Sd.onpointermove(ev(250,"mouse"));assert.equal(depth(),2)
Sd.onpointerdown(ev(250,"mouse"));assert(test.focusPoint.held)
Sd.onpointercancel({pointerType:"mouse",type:"pointercancel"})
const tap=e=>{Sd.onpointerdown(e);Sd.onpointerup(e)}
tap(ev(750));assert.equal(depth(),4);assert.equal(walk,0)
tap(ev(750,"touch",2,320));assert.equal(walk,1)
Sd.onpointerdown(ev(100));Sd.onpointerdown(ev(200,"touch",2))
Sd.onpointermove(ev(300,"touch",2));assert.equal(_m,2)
Sd.onpointerup(ev(100));Sd.onpointerup(ev(300,"touch",2))
assert.equal(walk,1);assert.equal(test.focusPoint.x,.75);assert(!test.focusPoint.held)
console.log("Focus and gestures OK")
