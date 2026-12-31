const vertexGLSL=`
layout(location=0) in vec3 vertex_position;
uniform mat4 matrix_viewProjection;
uniform vec4 pulse;
uniform vec3 headPos,headRight,headUp;
out vec2 disc;
out float softness;
out vec4 tint;
void main(){
 vec3 p=vertex_position;
 float h=fract(sin(dot(p,vec3(73.17,12.4,81.3)))*4153.2);
 float scatter=1.0-smoothstep(0.0,1.55,pulse.x-h*.35);
 p.x+=scatter*(h-.5+.42*sin(p.z*4.+pulse.x*3.));
 p.z+=scatter*(h-.5)*1.3;
 // One physical disc per sample. Both eyes see the same geometry, size and color.
 float dist=length(p-headPos);softness=pulse.w;
 int corner=gl_VertexID & 3;
 disc=vec2(float(corner & 1),float(corner >> 1))*2.0-1.0;
 float radius=clamp(.0048+.0012*dist,.003,.012)+pulse.w*min(.005,.0013*dist);
 vec3 offset=(headRight*disc.x+headUp*disc.y)*radius;
 gl_Position=matrix_viewProjection*vec4(p+offset,1.);
 float g=.5+.5*sin(p.x*.72-p.z*.96+pulse.y*.65);
 vec3 c=mix(vec3(.20,.93,1.),vec3(.62,.42,1.),smoothstep(.0,.56,g));
 c=mix(c,vec3(1.,.61,.24),smoothstep(.52,.98,g));
 float band=exp(-5.*abs(p.z-3.5*fract(pulse.y*.24)));
 tint=vec4(c+.36*band,pulse.z*(.6+.4*h)*smoothstep(.38,.78,dist)*clamp(1.5-dist*.13,.24,1.));
}`
const fragmentGLSL=`
in vec4 tint;
in vec2 disc;
in float softness;
void main(){
 float r=length(disc)*.5;
 float edge=max(.23,min(.5,.23+softness*fwidth(r)));if(r>.5)discard;
 pixel=vec4(tint.rgb,tint.a*(1.-smoothstep(.5-edge,.5,r)));
}`
export function makeStereo(gl,raw){
 const program=gl.createProgram()
 for(const [kind,src] of [[gl.VERTEX_SHADER,vertexGLSL],[gl.FRAGMENT_SHADER,'out vec4 pixel;'+fragmentGLSL]]){
  const shader=gl.createShader(kind)
  gl.shaderSource(shader,'#version 300 es\nprecision highp float;\n'+src)
  gl.compileShader(shader)
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
  gl.attachShader(program,shader);gl.deleteShader(shader)
 }
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 const vao=gl.createVertexArray(),old=gl.getParameter(gl.VERTEX_ARRAY_BINDING),buffer=gl.getParameter(gl.ARRAY_BUFFER_BINDING)
 gl.bindVertexArray(vao)
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
 gl.bufferData(gl.ARRAY_BUFFER,Float32Array.from(raw,(v,i)=>v/(i%3===2?55:-55)),gl.STATIC_DRAW)
 gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(0,1)
 gl.bindVertexArray(old);gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
 const [vp,pulse,pos,right,up]=['matrix_viewProjection','pulse','headPos','headRight','headUp'].map(k=>gl.getUniformLocation(program,k))
 return (fb,views,m,animation)=>{
  const get=k=>gl.getParameter(k)
  const flags=[gl.BLEND,gl.DEPTH_TEST,gl.CULL_FACE,gl.STENCIL_TEST,gl.SCISSOR_TEST]
  const enabled=flags.map(k=>gl.isEnabled(k))
  const [target,prog,vertices,rect,scissor,mask,write,depth,src,dst,sa,da,eq,ea]=
   [gl.DRAW_FRAMEBUFFER_BINDING,gl.CURRENT_PROGRAM,gl.VERTEX_ARRAY_BINDING,gl.VIEWPORT,gl.SCISSOR_BOX,gl.COLOR_WRITEMASK,gl.DEPTH_WRITEMASK,gl.DEPTH_FUNC,gl.BLEND_SRC_RGB,gl.BLEND_DST_RGB,gl.BLEND_SRC_ALPHA,gl.BLEND_DST_ALPHA,gl.BLEND_EQUATION_RGB,gl.BLEND_EQUATION_ALPHA].map(get)
  try{
   gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,fb)
   gl.useProgram(program);gl.bindVertexArray(vao)
   gl.disable(gl.CULL_FACE);gl.disable(gl.STENCIL_TEST);gl.enable(gl.SCISSOR_TEST)
   gl.colorMask(true,true,true,true);gl.enable(gl.BLEND);gl.blendEquation(gl.FUNC_ADD)
   gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
   gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.depthFunc(gl.LEQUAL)
   gl.uniform4fv(pulse,animation);gl.uniform3fv(pos,m.subarray(12,15))
   gl.uniform3fv(right,m.subarray(0,3));gl.uniform3fv(up,m.subarray(4,7))
   for(const v of views){
    const {x,y,z,w}=v.viewport
    gl.viewport(x,y,z,w);gl.scissor(x,y,z,w)
    gl.clearBufferfv(gl.DEPTH,0,[1])
    gl.uniformMatrix4fv(vp,false,v.projViewOffMat.data)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,raw.length/3)
   }
  }finally{
   gl.bindVertexArray(vertices);gl.useProgram(prog);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,target)
   gl.viewport(...rect);gl.scissor(...scissor);gl.colorMask(...mask)
   gl.depthMask(write);gl.depthFunc(depth);gl.blendFuncSeparate(src,dst,sa,da);gl.blendEquationSeparate(eq,ea)
   flags.forEach((k,i)=>enabled[i]?gl.enable(k):gl.disable(k))
  }
 }
}
export function installPoints(app,Mesh,Instance,Shader,blend,cam){
 const xr=app.xr
 const mix=app.graphicsDevice.scope.resolve('tourCloudMix')
 const pulse=new Float32Array(4)
 let instance,active=false,held=false,intro=false,points=false,time=0,value=0
 mix.setValue(0)
 function set(v){
  value=v;xr.cloudVisible=v>0;mix.setValue(v)
  pulse[2]=v
  app.renderNextFrame=true
 }
 function start(){
  if(!instance)return
  active=true;held=false;intro=true;points=false;time=0;set(0)
 }
 function end(){active=false;held=false;intro=false;points=false;set(0)}
 xr.on('start',start);xr.on('end',end)
 window.roomCloud.then(raw=>{
  instance=makeStereo(app.graphicsDevice.gl,raw)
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
  pulse[0]=intro?time:2;pulse[1]=time;pulse[3]=[0,0,.52,1][xr.aaLevel??1]
  const step=Math.min(.06,dt)/(points?.5:1.05)
  set(intro?1:points?Math.min(1,value+step):Math.max(0,value-step))
 })

 app.on('postrender',()=>{
  if(!active||!value)return
  const views=xr.views.list,fb=xr.session?.renderState?.baseLayer?.framebuffer
  if(!fb||views.length!==2||views.some(v=>!v.viewport.z||!v.viewport.w)){end();return}
  try{instance(fb,views,cam.getWorldTransform().data,pulse)}
  catch(e){end();console.error(e)}
 })
}
