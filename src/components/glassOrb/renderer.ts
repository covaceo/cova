// An analytic sphere with a refracted chord through a moving 3-D fog field.
// The field, light and camera stay fixed in object space across request states.
export type GlassOrbState = 'idle' | 'pending' | 'needs-input' | 'success' | 'error';
const materials = {
  idle:          [[.16,.30,.95], [.80,.90,1.0], [.50,.70,1.0], .10, .14],
  pending:       [[.50,.18,1.0], [.35,.85,1.0], [.62,.50,1.0], .75, .62],
  'needs-input': [[1.0,.40,.06], [1.0,.88,.45], [1.0,.70,.30], .22, .50],
  success:       [[.05,.75,.45], [.80,1.0,.82], [.40,1.0,.70], .08, .26],
  error:         [[.67,.21,.28], [.98,.76,.75], [.92,.56,.60], .08, .16],
} as const;
const vertex=`attribute vec2 a; varying vec2 uv;
void main(){ uv=a; gl_Position=vec4(a,0.,1.); }`;
const fragment=`precision highp float;
varying vec2 uv;
uniform vec3 glass,light,rimColor;
uniform float time,pixels,energy;
float hash(vec3 p){ p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z); }
float noise3(vec3 p){
 vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
 vec4 a=vec4(hash(i),hash(i+vec3(1,0,0)),hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)));
 i.z+=1.; vec4 b=vec4(hash(i),hash(i+vec3(1,0,0)),hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)));
 a=mix(a,b,f.z); return mix(mix(a.x,a.y,f.x),mix(a.z,a.w,f.x),f.y);
}
float fbm(vec3 p){return .55*noise3(p)+.30*noise3(2.1*p+3.4)+.15*noise3(4.3*p-1.8);}
void main(){
 vec2 p=uv*1.32; float r=length(p), z=sqrt(max(0.,1.-r*r));
 float edge=1.-smoothstep(1.-2.1/pixels,1.+2.1/pixels,r);
 float aura=exp(-4.4*max(0.,r-1.))*(1.-smoothstep(1.06,1.32,r));
 vec3 bloom=rimColor*(.44+.36*energy);
 // Output premultiplied color: transparent canvas pixels contribute no blue to the page.
 float glowAlpha=aura*(.15+.19*energy);
 if(r>1.012){gl_FragColor=vec4(bloom*glowAlpha,glowAlpha);return;}
 vec3 normal=vec3(p,z), ray=refract(vec3(0.,0.,-1.),normal,1./1.4);
 float chord=2.*dot(-ray,normal); vec3 volume=vec3(0.);
 for(int i=0;i<10;i++){
   vec3 pos=normal+ray*(chord*(float(i)+.5)/10.);
   // Twist around the vertical axis before folding the volume back over itself.
   float turn=.7*time+pos.y*(.6+energy);float c=cos(turn),s=sin(turn);
   vec3 v=vec3(c*pos.x-s*pos.z,pos.y,s*pos.x+c*pos.z)*2.1;
   float warp=fbm(v*.79+vec3(.24*time,.11*time,-.15*time));
   vec3 folded=v+1.6*vec3(warp,warp*.72,-warp)+vec3(.6,1.8,-.9);
   float n=fbm(folded),density=smoothstep(.40,.78,n);
   float depth=1.-smoothstep(.35,1.02,length(pos));
   float thread=pow(1.-abs(2.*noise3(1.6*folded)-1.),10.);
   vec3 fog=mix(glass,light,smoothstep(.42,.83,n));
   volume+=depth*(density*fog*.31 + thread*light*(.5+energy*2.2)*.063);
 }
 vec3 col=1.-exp(-volume*1.3);col+=glass*.042;
 float edgeLight=1.-z;
 col+=rimColor*vec3(pow(edgeLight,2.1),pow(edgeLight,2.6),pow(edgeLight,3.3))*.51;
 // Slightly rounded, angled studio softbox and its faint secondary reflection.
 vec2 h=p-vec2(-.405,.475);h=mat2(.94,-.342,.342,.94)*h;
 float d=length(max(abs(h)-vec2(.041,.017),0.));
 col+=light*.34*exp(-dot(h,h)*52.)+vec3(.95,.97,1.)*exp(-d*d*1200.);
 vec2 echo=p-vec2(.46,-.48);col+=light*.065*exp(-dot(echo,echo)*56.);
 col+=(hash(vec3(gl_FragCoord.xy,19.))-.5)*.018;
 float opacity=mix(glowAlpha,1.,edge);
 gl_FragColor=vec4(mix(bloom*glowAlpha,clamp(col,0.,1.),edge),opacity);
}`;

/** Owns precisely one canvas/context. Releasing an old StrictMode mount cannot lose its successor. */
export function mountGlassOrb(host: HTMLDivElement, initial: GlassOrbState) {
  const canvas=document.createElement('canvas');
  host.appendChild(canvas);
  let gl: WebGLRenderingContext | null=null;
  try { gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,powerPreference:'low-power'}); } catch { /* Static fallback is always present. */ }
  const ctx=gl;
  if(!ctx) return { setState:(_state:GlassOrbState)=>{}, dispose:()=>canvas.remove() };
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let program:WebGLProgram|null=null, buffer:WebGLBuffer|null=null;
  let loc:Record<string,WebGLUniformLocation|null>={};
  let state=initial, clock=4.8, previous=0, frame=0, onScreen=true, disposed=false;
  function targetFor(next:GlassOrbState){
    const [glass,light,rim,speed,energy]=materials[next];
    return new Float32Array([...glass,...light,...rim,speed,energy]);
  }
  let target=targetFor(state), elapsed=0;
  const values=target.slice(), velocity=new Float32Array(values.length);
  const glass=values.subarray(0,3), light=values.subarray(3,6), rim=values.subarray(6,9);
  function stop(){cancelAnimationFrame(frame);frame=0;previous=0;}
  function release(){ctx!.deleteBuffer(buffer);ctx!.deleteProgram(program);buffer=null;program=null;}
  function size(){return Math.min(448,Math.max(1,Math.round(host.clientWidth*Math.min(devicePixelRatio||1,1.6))));}
  function draw(now:number,force=false){
    if(disposed||!program||!onScreen||document.hidden)return;
    if(force||!previous||now-previous>=32){
      const dt=previous?Math.min((now-previous)/1000,.10):0;
      if(!motion.matches)elapsed+=dt;
      const pulse=state==='pending' ? .16*Math.sin(elapsed*3.1) : state==='needs-input' ? .5*Math.sin(elapsed*2.4)**2 : 0;
      // Exact critically damped step. Retain velocity across state changes, but
      // jump straight to the static material when motion is reduced.
      if(motion.matches){values.set(target);velocity.fill(0);}
      else {
        const decay=Math.exp(-8*dt);
        for(let i=0;i<values.length;i++){
          const goal=target[i]+(i===10?pulse:0), x=values[i]-goal, v=velocity[i]+8*x;
          values[i]=goal+(x+v*dt)*decay;velocity[i]=(velocity[i]-8*v*dt)*decay;
        }
        clock+=dt*values[9];
      }
      previous=now;
      ctx!.uniform1f(loc.energy,values[10]);ctx!.uniform3fv(loc.rimColor,rim);
      ctx!.uniform3fv(loc.glass,glass);ctx!.uniform3fv(loc.light,light);ctx!.uniform1f(loc.time,clock);
      ctx!.drawArrays(ctx!.TRIANGLES,0,3);host.dataset.orbRenderer='webgl';
    }
    if(!motion.matches)frame=requestAnimationFrame(t=>{frame=0;draw(t);});
  }
  function refresh(){stop();if(!program||!onScreen||document.hidden||disposed)return;
    const n=size();if(n<=1)return;
    if(canvas.width!==n||canvas.height!==n){canvas.width=n;canvas.height=n;}
    ctx!.viewport(0,0,n,n);ctx!.uniform1f(loc.pixels,n);draw(performance.now(),true);
  }
  function initialize(){
    const shaders:WebGLShader[]=[];
    try {
      program=ctx!.createProgram();if(!program)throw Error();
      for(const [kind,source] of [[ctx!.VERTEX_SHADER,vertex],[ctx!.FRAGMENT_SHADER,fragment]] as const){
        const shader=ctx!.createShader(kind);if(!shader)throw Error();shaders.push(shader);
        ctx!.shaderSource(shader,source);ctx!.compileShader(shader);ctx!.attachShader(program,shader);
      }
      ctx!.linkProgram(program);if(!ctx!.getProgramParameter(program,ctx!.LINK_STATUS))throw Error();
      ctx!.useProgram(program);buffer=ctx!.createBuffer();if(!buffer)throw Error();ctx!.bindBuffer(ctx!.ARRAY_BUFFER,buffer);
      ctx!.bufferData(ctx!.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),ctx!.STATIC_DRAW);
      const a=ctx!.getAttribLocation(program,'a');ctx!.enableVertexAttribArray(a);ctx!.vertexAttribPointer(a,2,ctx!.FLOAT,false,0,0);
      loc=Object.fromEntries(['glass','light','rimColor','energy','time','pixels'].map(k=>[k,ctx!.getUniformLocation(program!,k)]));refresh();
    }catch{release();host.dataset.orbRenderer='fallback';}
    finally{for(const s of shaders)ctx!.deleteShader(s);}
  }
  function lost(e:Event){e.preventDefault();stop();buffer=null;program=null;host.dataset.orbRenderer='fallback';}
  const resize=new ResizeObserver(refresh);
  const intersection=new IntersectionObserver(([entry])=>{onScreen=entry.isIntersecting;refresh();});
  canvas.addEventListener('webglcontextlost',lost);canvas.addEventListener('webglcontextrestored',initialize);
  document.addEventListener('visibilitychange',refresh);motion.addEventListener('change',refresh);
  resize.observe(host);intersection.observe(host);initialize();
  return { setState(next:GlassOrbState){if(next!==state){state=next;target=targetFor(next);refresh();}}, dispose(){
    disposed=true;stop();resize.disconnect();intersection.disconnect();motion.removeEventListener('change',refresh);
    document.removeEventListener('visibilitychange',refresh);canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',initialize);
    if(!ctx.isContextLost()){release();ctx.getExtension('WEBGL_lose_context')?.loseContext();}canvas.remove();host.dataset.orbRenderer='fallback';
  }};
}
