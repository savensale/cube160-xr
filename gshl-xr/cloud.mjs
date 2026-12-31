const get=id=>document.getElementById(id)
const canvas=get('cloud'), only=get('only'),panel=get('panelStats')
get('statsBtn').onclick=()=>panel.hidden=!panel.hidden
const gl=canvas.getContext('webgl2',{alpha:false,antialias:false})
const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches
let pose=[[-.1,1.1,1.52],[-.9934,-.1147,0],[.0205,-.1778,.9838],[.1129,-.9773,-.179],0]
let ready=0,frames=0,last=0,rate=0,inVR=false
window.cloudFrame=(eye,x,y,z,f,loaded,xr)=>{
 pose=[eye,x,y,z,f];inVR=xr
 const t=performance.now()
 if(loaded&&!ready)ready=t
 frames++
 if(t-last>750){
 rate=Math.round(frames*1000/(t-last));frames=0;last=t
 const mode=get('codec').value
 get('metrics').innerText=({ultra:'GSHL Ultra · 15,38 МБ',high:'GSHL High · 13,44 МБ',web:'GSHL Web · 11,50 МБ',sog:'SOG · 17,60 МБ'})[mode]+'\nДо сцены · '+(ready/1000).toFixed(1)+' с\n'+rate+' Гц · цикл приложения'
 }
}
async function start(){
 if(!gl)throw Error('WebGL2')
 const response=await fetch('./cloud.bin')
 if(!response.ok)throw Error('cloud')
 const points=new Int16Array(await response.arrayBuffer())
 const program=gl.createProgram()
 function shader(type,src){
 const s=gl.createShader(type);gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+src);gl.compileShader(s)
 if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
 gl.attachShader(program,s)
 }
 shader(gl.VERTEX_SHADER,`
 layout(location=0) in vec3 p;
 uniform vec3 eye,X,Y,Z;
 uniform vec4 view;
 uniform float time;
 out vec4 tint;
 void main(){
 vec3 a=p/55.;
 float h=fract(sin(float(gl_VertexID)*23.76)*43758.);
 float wave=1.-smoothstep(.0,1.65,time-h*.45);
 vec3 d=a-eye;
 d.x+=wave*(2.*h-1.+sin(a.z*4.+time*3.))*.65;
 d.z+=wave*(h-.5)*1.6;
 float z=dot(d,Z);
 gl_Position=vec4(2.*view.z*vec2(dot(d,X),dot(d,Y))/view.xy,z-.18,z);
 gl_PointSize=view.w*clamp(5.2/max(z,.4),1.65,3.6)*(.8+h*.6);
 float g=smoothstep(-3.,3.,a.x*.75+a.z-1.6);
 vec3 col=mix(vec3(.24,.96,.99),vec3(.62,.49,1.),smoothstep(0.,.58,g));
 col=mix(col,vec3(1.,.65,.32),smoothstep(.5,.97,g));
 float band=exp(-5.*abs(a.z-3.4*fract(time*.32)));
 tint=vec4(col+band*.37,(.38+.54*h)*smoothstep(0.,.55,time)*clamp(1.45-z*.14,.38,1.));
 }`)
 shader(gl.FRAGMENT_SHADER,`
 in vec4 tint;out vec4 color;
 void main(){if(length(gl_PointCoord-.5)>.49)discard;color=vec4(tint.rgb,tint.a*(1.-smoothstep(.25,.52,length(gl_PointCoord-.5))));}`)
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('link')
 gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW)
 gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.SHORT,false,0,0)
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.enable(gl.DEPTH_TEST);gl.clearColor(.025,.045,.095,1)
 const loc=name=>gl.getUniformLocation(program,name),u=['eye','X','Y','Z','view','time'].map(loc)
 const begin=performance.now()
 let fading=0,active=false
 function draw(t){
 active=true
 const dt=reduced?2.45:(t-begin)/1000
 const show=!inVR&&(!ready||only.checked||dt<2.1)
 if(show){fading=0;canvas.style.opacity=1}
 else if(!fading){canvas.style.opacity=0;fading=t}
 if(!show&&(inVR||t-fading>1200)){active=false;return}
 const scale=Math.min(devicePixelRatio,2),w=innerWidth,h=innerHeight
 if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
 canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);gl.viewport(0,0,canvas.width,canvas.height)
 }
 for(let i=0;i<4;i++)gl.uniform3fv(u[i],pose[i])
 gl.uniform4f(u[4],w,h,pose[4]||Math.max(w*.51,h*.72),scale);gl.uniform1f(u[5],dt)
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.drawArrays(gl.POINTS,0,points.length/3)
 requestAnimationFrame(draw)
 }
 get("vr").addEventListener("click",()=>{only.checked=false;panel.hidden=true;canvas.style.opacity=0})
 only.onchange=()=>{if(!active)requestAnimationFrame(draw)}
 requestAnimationFrame(draw)
}
start().catch(e=>{console.warn('Preview unavailable',e);only.disabled=true;canvas.hidden=true})
