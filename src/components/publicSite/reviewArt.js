// Canvas charts use the same four points as the accessible timeline.
export function drawReview(root, points, limit, mode) {
 const $=(selector,node=root)=>node.querySelector(selector)
 const $$=(selector,node=root)=>Array.from(node.querySelectorAll(selector))
 const reduce=()=>root.dataset.motion==='quiet'
 const frontTrades=points,frontLimit=limit
 const sizeY=qty=>(3.85-qty)/3.6
 const timeFraction=t=>t.x
 const positionY=value=>(400-value)/462
// Render the data on demand at the current pixel density. CSS handles the motion.
function drawSurface(cv,draw,redraw=false){
 if(!cv||!cv.isConnected)return
 const w=cv.clientWidth,h=cv.clientHeight
 if(!w||!h)return
 const density=Math.max(1.75,Math.min(3,devicePixelRatio||1))
 const dw=Math.round(density*w),dh=Math.round(density*h)
 if(!redraw&&cv.dataset.painted&&cv.width===dw&&cv.height===dh)return
 const ctx=cv.getContext('2d')
 if(!ctx)return
 if(cv.width!==dw||cv.height!==dh){cv.width=dw;cv.height=dh}
 else{ctx.resetTransform();ctx.clearRect(0,0,dw,dh)}
 ctx.setTransform(dw/w,0,0,dh/h,0,0)
 const stops=(paint,s)=>{for(const [p,c] of s)paint.addColorStop(p,c);return paint}
 const linear=(x,y,x1,y1,s)=>stops(ctx.createLinearGradient(x,y,x1,y1),s)
 const radial=(x,y,r,s)=>stops(ctx.createRadialGradient(x,y,0,x,y,r),s)
 ctx.save();draw(ctx,w,h,linear,radial);ctx.restore()
 cv.dataset.painted='true'
}
function paintPosition(){
 drawSurface($('.cs-line'),(g,w,h,linear)=>{
  const at=t=>w*timeFraction(t), y=n=>h*sizeY(n)
  const ceiling=sizeY(frontLimit)
  const path=new Path2D()
  let lastX=0,lastY=y(frontTrades[0].size)
  path.moveTo(lastX,lastY)
  for(const t of frontTrades){
   const x=at(t),py=y(t.size),run=(x-lastX)*.44
   path.bezierCurveTo(lastX+run,lastY,x-run,py,x,py)
   lastX=x;lastY=py
  }
  path.lineTo(w,lastY)
  const area=new Path2D(path)
  area.lineTo(w,h);area.lineTo(0,h);area.closePath()
  g.fillStyle=linear(0,y(3),0,h,[[0,'#ff697844'],[.3,'#f4657629'],[.45,'#569af825'],[.8,'#317cff18'],[1,'#2364dc00']])
  g.fill(area)
  for(const t of frontTrades){
   const x=at(t),v=y(t.size),alert=t.size>frontLimit
   g.beginPath();g.moveTo(x,v);g.lineTo(x,h)
   g.strokeStyle=linear(0,v,0,h,[[0,alert?'#ff9a9edb':'#8cc9ff88'],[1,alert?'#ff7c8663':'#9dcbff20']])
   g.lineWidth=alert?1.35:1;g.setLineDash([2,4]);g.stroke()
  }
  g.setLineDash([])
  g.strokeStyle=linear(0,0,0,h,[[0,'#ff9c97'],[ceiling-.005,'#ff747b'],[ceiling+.005,'#99d6ff'],[.8,'#629fff'],[1,'#528bff']])
  g.lineWidth=w>=440?2.6:2.2;g.lineJoin='round';g.stroke(path)
  g.globalCompositeOperation='destination-in'
  g.fillStyle=linear(0,0,w,0,[[0,'#0000'],[.066,'#000'],[.939,'#000'],[1,'#0000']])
  g.fillRect(0,0,w,h)
 })
}
// Each separate beveled plate represents one contract in the two compared positions.
function paintPlate(cv){
 const hot=cv.dataset.high==='true',top=cv.dataset.top==='true'
 drawSurface(cv,(g,w,h,linear,radial)=>{
  g.scale(w/240,h/156)
  const base=hot?'#fe6976':'#4a8aff',rim=hot?'#ffb7ac':'#a4dfff'
  const side=hot?['#c74755','#771f3a','#c73450','#ff9b94','#9c243e','#52172b','#fb7379']:['#5ba9fd','#1c4597','#2863cb','#8ed6ff','#1848a3','#10296a','#68a7ff']
  const facet=(offset,inset=0)=>{
   const corners=[[120,3+offset+inset*.55],[237-inset,66+offset],[120,129+offset-inset*.55],[3+inset,66+offset]]
   const p=new Path2D(),mix=([x,y],[a,b],n)=>[x+(a-x)*n,y+(b-y)*n]
   const pad=.095
   p.moveTo(...mix(corners[0],corners[1],pad))
   for(let i=1;i<=4;i++){
    const v=corners[i%4]
    p.lineTo(...mix(v,corners[(i-1)%4],pad))
    p.quadraticCurveTo(...v,...mix(v,corners[(i+1)%4],pad))
   }
   p.closePath()
   return p
  }
  const stroke=(p,paint,n)=>{g.strokeStyle=paint;g.lineWidth=n;g.stroke(p)}
  const fill=(p,paint)=>{g.fillStyle=paint;g.fill(p)}
  const face=facet(0)
  const foot=facet(17)
  g.save();g.shadowBlur=8;g.shadowOffsetY=6;g.shadowColor='#020512af'
  fill(foot,hot?'#43101f':'#07183b');g.restore()
  const sides=linear(7,0,233,0,side.map((colour,i)=>[[0,.07,.46,.5,.54,.89,1][i],colour]))
  const block=new Path2D(foot)
  block.rect(8.6,66,222.8,17)
  fill(block,sides)
  stroke(foot,linear(7,0,232,0,[[0,rim+'a1'],[.12,base+'a5'],[.5,rim+'bf'],[.82,base+'85'],[1,rim+'c9']]),1.15)
  stroke(facet(13),base+'65',1.4)
  stroke(facet(4),'#ffffff42',1)
  fill(face,linear(33,20,166,141,hot?[[0,'#ffac9e'],[.26,'#ff8180'],[.6,'#f65969'],[.87,'#c73555'],[1,'#f98479']]:[[0,'#81caff'],[.32,'#5298ff'],[.64,'#306ef6'],[.9,'#2749bf'],[1,'#467df5']]))
  g.save();g.clip(face)
  g.fillStyle=radial(103,119,128,[[0,rim+'9e'],[.58,base+'20'],[1,base+'00']]);g.fillRect(0,0,240,152)
  g.fillStyle=linear(59,31,160,113,[[0,'#fff0'],[.24,'#ffffff25'],[.245,'#ffffff04'],[.62,'#ffffff03'],[.63,'#ffffff22'],[1,'#ffffff04']])
  g.fillRect(0,0,240,152)
  if(!top){
   g.fillStyle=radial(120,36,113,[[0,'#040d2be6'],[.69,'#06184c9e'],[1,'#1c57b909']])
   g.fillRect(0,0,240,150)
  }
  for(let i=0;i<15;i++)for(let j=0;j<24;j++){
   const x=j*11+(i%2)*5.5,y=i*6
   if(top&&Math.abs(x-120)+Math.abs(y-66)*1.7<64)continue
   g.fillStyle='#f7fdff45';g.beginPath();g.ellipse(x,y,.86,.55,0,0,Math.PI*2);g.fill()
  }
  if(top&&typeof Path2D==='function'){
   g.save();g.translate(120,65);g.transform(.48,.255,-.42,.237,0,0);g.translate(-64,-64)
   for(const el of $$('#folio path',root)){
    const mark=new Path2D(el.getAttribute('d'))
    g.fillStyle='#ffffffd9';g.fill(mark)
   }
   g.restore()
  }
  g.restore()
  stroke(facet(0,9),'#e6f5ff38',1.1)
  stroke(face,linear(49,7,142,126,[[0,rim],[.4,'#ffffff85'],[.7,rim],[1,'#ffffffda']]),1.9)
 })
}
// The marker is the user's chosen threshold. Only the part beyond it gets warning stripes.
function paintLimit(cv,value){
 const meter=cv?.parentElement
 if(!meter)return
 const cap=Number(meter.dataset.limit)
 drawSurface(cv,(g,w,h,linear,radial)=>{
  g.scale(w/400,h/252)
  const cx=200,cy=216.72,r=164
  const theta=v=>Math.PI*(v/4-1)
  const pt=(v,radius)=>[cx+Math.cos(theta(v))*radius,cy+Math.sin(theta(v))*radius]
  const under=value<=cap
  function stroke(from,to,radius,breadth,colour){
   if(to<=from)return
   g.beginPath();g.lineCap='butt';g.arc(cx,cy,radius,theta(from),theta(to))
   g.strokeStyle=colour;g.lineWidth=breadth;g.stroke()
  }
  function line(v,r0,r1,thickness,colour){
   g.beginPath();g.moveTo(...pt(v,r0));g.lineTo(...pt(v,r1))
   g.strokeStyle=colour;g.lineWidth=thickness;g.stroke()
  }
  function sector(from,to,ink){
   g.beginPath();g.moveTo(cx,cy);g.arc(cx,cy,r-10,theta(from),theta(to));g.closePath();g.fillStyle=ink;g.fill()
  }
  const blue=linear(26,cy,331,94,[[0,'#295bc7'],[.45,'#468dff'],[1,'#8ad5ff']])
  const warning=linear(...pt(cap,r),...pt(4,r),[[0,'#ff9c7b'],[.55,'#ff6769'],[1,'#fc4860']])
  const outer=c=>radial(cx,cy,r,[[0,c+'00'],[.56,c+'00'],[1,c+'29']])
  sector(0,Math.min(value,cap),outer('#508dff'))
  if(!under)sector(cap,value,outer('#fa5a6b'))
  stroke(0,4,r,20,'#253246')
  stroke(0,Math.min(value,cap),r,20,blue)
  stroke(0,Math.min(value,cap),r+9.6,1,'#b4dfff')
  if(!under){
   stroke(cap,value,r,20,warning);stroke(cap,value,r+9.5,1.1,'#ffb0ac')
   for(let i=cap+.014;i<value-.046;i+=.065){
    g.beginPath();g.moveTo(...pt(i,r+10));g.lineTo(...pt(i+.042,r-10));g.lineWidth=2.45;g.strokeStyle='#67132947';g.stroke()
   }
  }
  stroke(0,4,r-17,.85,'#b5cdeb38')
  for(let n=0;n<=80;n++){
   const v=n/20
   if(n%20===0)continue
   let ink=v>value?'#6b7c926d':v>cap?'#ff858dbb':'#86b8f4c4'
   line(v,r-20,n%5===0?r-30:r-24,n%5===0?1.65:1,ink)
  }
  for(let k=0;k<=4;k++){
   const major=k===cap,active=k===value
   line(k,r-31,r-16,1.6,major?'#fff':active?(under?'#a5cdff':'#ffa3a8'):'#b1c4dd')
   if(k>0&&k<4&&k!==cap&&k!==value)line(k,r-11,r+11,2.2,'#0c1725')
   if(major)continue
   const [x,y]=pt(k,r+25)
   g.fillStyle=active?(under?'#abdaff':'#ff9a94'):'#a8b8d0'
   g.font='500 '+(w<303?19:17)+'px "Space Grotesk",sans-serif'
   g.textAlign='center';g.textBaseline='middle'
   const end=k===0||k===4
   g.fillText(String(k),end?(k===0?36:364):x,end?cy+20:y)
  }
  if(value!==cap)line(cap,r-12,r+16,3.1,'#fff')
  const [x,y]=pt(value,r)
  for(const [s,color]of [[11,'#0a1424'],[8.5,'#f6fbff'],[5,under?'#448aff':'#ef4357']]){
   g.beginPath();g.arc(x,y,s,0,2*Math.PI);g.fillStyle=color;g.fill()
  }
 },true)
}
let meterFrame=0,meterValue=0,activeDial=null
function releaseDial(){
 if(meterFrame)cancelAnimationFrame(meterFrame)
 meterFrame=0;meterValue=0;activeDial=null
}
function paintReview(d,instant=false){
 if(d.mode!==2){
  releaseDial()
  if(d.mode===0)redrawTrades(d)
  else $$('.crystal',$('.recall')).forEach(paintPlate)
  return
 }
 const cv=$('.risk-arc')
 if(!cv||(cv===activeDial&&meterFrame))return
 const start=meterValue,target=d.current.size
 const duration=activeDial?265:490
 if(meterFrame)cancelAnimationFrame(meterFrame)
 activeDial=cv;meterFrame=0
 if(instant||reduce()||start===target){
  meterValue=target;paintLimit(cv,target);return
 }
 const since=performance.now()
 cv.dataset.sweep='true'
 const step=now=>{
  if(!cv.isConnected||cv!==activeDial)return
  const t=reduce()?1:Math.max(0,Math.min(1,(now-since)/duration))
  meterValue=t===1?target:start+(target-start)*(1-Math.pow(1-t,2.45))
  paintLimit(cv,meterValue)
  if(t<1)meterFrame=requestAnimationFrame(step)
  else{meterFrame=0;delete cv.dataset.sweep}
 }
 step(since)
}



function redrawTrades(d){
 const cv=$('.session-canvas')
 if(!cv||!cv.isConnected||d.mode!==0)return
 const r=cv.getBoundingClientRect(),w=r.width,h=r.height
 if(w<=0||h<=0)return
 const ratio=Math.min(3,Math.max(1.5,devicePixelRatio||1))
 const cw=Math.round(w*ratio),ch=Math.round(h*ratio)
 const g=cv.getContext('2d')
 if(!g)return
 const at=t=>w*timeFraction(t),y=n=>positionY(n)*h
 if(cv.width!==cw||cv.height!==ch||!cv.dataset.painted){
  cv.width=cw;cv.height=ch;g.setTransform(cw/w,0,0,ch/h,0,0)
  const grad=(x,y,ex,ey,colors)=>{
   const paint=g.createLinearGradient(x,y,ex,ey)
   for(const [fraction,c] of colors)paint.addColorStop(fraction,c)
   return paint
  }
  const baseline=y(0)
  g.strokeStyle='#c5d6f02b';g.lineWidth=.85
  g.beginPath();g.moveTo(0,baseline);g.lineTo(w,baseline);g.stroke()
  const draw=()=>{
   g.beginPath();g.moveTo(0,baseline)
   let prev=0,end=baseline
   for(const t of frontTrades){
    let x=at(t),top=y(t.net),c=(x-prev)*.41
    g.bezierCurveTo(prev+c,end,x-c,top,x,top)
    prev=x;end=top
   }
   g.lineTo(w,end)
  }
  draw()
  g.lineTo(w,baseline);g.lineTo(0,baseline);g.closePath()
  g.fillStyle=grad(0,0,0,baseline,[[0,'#72bbff40'],[1,'#3d72e504']]);g.fill()
  draw()
  g.strokeStyle=grad(0,0,w,0,[[0,'#84a6fc33'],[.08,'#82aaff'],[.58,'#9ad1fa'],[.92,'#72dfbd'],[1,'#72dfbd11']])
  g.lineWidth=2.35;g.stroke()
  cv.dataset.painted='true'
 }
}

 const panel=$('#recall-body'),size=$('.contract-study')
 const data={mode,current:points[2]}
 function refresh(){
  if(!panel.isConnected)return
  paintPosition()
  paintReview(data,true)
 }
 const observer=window.ResizeObserver?new ResizeObserver(refresh):null
 observer?.observe(panel)
 observer?.observe(size)
 window.addEventListener('resize',refresh,{passive:true})
 paintPosition()
 paintReview(data)
 return ()=>{
  releaseDial()
  observer?.disconnect()
  window.removeEventListener('resize',refresh)
 }
}
