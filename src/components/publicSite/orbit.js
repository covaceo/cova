let orbitTracks=null
const flightPeriod=96000
function prepareFlight(){
 if(orbitTracks)return orbitTracks
 const {sin,cos,PI}=Math
 const tracks={earth:[],suit:[],stars:[],sun:[],beam:[],visor:[]}
 const n=192
 const dec=v=>+v.toFixed(6)
 const move=(x,y,deg,scale=1)=>'translate3d('+dec(x)+'%,'+dec(y)+'%,0) rotate('+dec(deg)+'deg) scale('+dec(scale)+')'
 for(let i=0;i<=n;i++){
  const a=2*PI*(i%n)/n
  // Two camera arcs and three close passes over a single shared period.
  // Parallax comes from distance. Keep the camera roll smaller than the suit roll.
  const camera=2*a+.19*sin(a+.34)
  const bearing=3*a+.25*sin(a-.52)-.045*sin(2*a+.18)
  const groundX=1.04*sin(camera-.37)+.31*sin(a+.8)
  const groundY=1.42*cos(camera-.98)+.48*cos(a+.4)
  const tilt=-.69*sin(camera+.24)+.25*cos(a)
  const x=-5.45*sin(bearing+.2)+1.74*cos(a+.82)
  const y=6.32*cos(bearing+1.09)+1.1*sin(2*a-.7)-1.28
  const roll=-2.01+2.8*sin(camera+.32)-2.25*cos(bearing+.04)
  const distance=1-.021*cos(bearing-.56)+.016*sin(2*a+.28)-.026*cos(a+1.55)
  const exposure=.5+.5*cos(camera-.49)
  const reflection=Math.pow(Math.max(0,cos(bearing-.82+.14*tilt)),6)
  const glint=.20+.48*reflection+.14*exposure
  if(i%2===0)tracks.earth.push({transform:move(groundX,groundY,tilt,1.004+.004*cos(camera+.46))})
  tracks.suit.push({transform:'translate(-50%,-50%) '+move(x*.5,y*.5,roll,.500/distance)})
  if(i%4===0)tracks.stars.push({transform:move(.32*sin(camera-.37),.35*cos(camera-.98),.13*sin(a),1.022)})
  if(i%2===0)tracks.sun.push({transform:'scale('+dec(.98+.15*exposure)+')',opacity:dec(.73+.19*exposure)})
  if(i%2===0)tracks.beam.push({transform:'scale('+dec(.75+.18*exposure)+')',opacity:dec(.33+.22*exposure)})
  if(i%2===0)tracks.visor.push({transform:move(-roll*.19,.18*roll,-roll,.82+.28*glint),opacity:dec(glint)})
 }
 // Glare crosses in front of the astronaut but stays centered on the sun.
 tracks.lens=tracks.earth
 // A few brief streaks follow the direction of the horizon, away from the words.
 const trace=[]
 for(const [start,span,strength] of [[.021,.022,.58],[.364,.019,.4],[.751,.025,.49]]){
  for(const [k,t,o,s] of [[0,0,0,.29],[.21,-47,1,.83],[.65,-160,.65,1],[1,-266,0,.22]]){
   trace.push({offset:start+span*k,opacity:strength*o,transform:'translateX('+t+'%) scaleX('+s+')'})
  }
 }
 tracks.trace=[{...trace[0],offset:0},...trace,{...trace[0],offset:1}]
 orbitTracks=tracks
 return tracks
}


const introKey='cova.orbit.introSeen'
let seen=false
function firstVisit(){
 if(seen)return false
 seen=true
 for(const storeName of ['localStorage','sessionStorage']){
  try{
   const store=window[storeName]
   if(store.getItem(introKey)==='1')return false
   store.setItem(introKey,'1')
   break
  }catch{}
 }
 return true
}

// Each mount owns its observers and animations. A form or mobile menu pauses the scene.
export function animateHome(root){
 const $=(selector,node=root)=>node.querySelector(selector)
 const $$=(selector,node=root)=>Array.from(node.querySelectorAll(selector))
 const reduce=()=>root.dataset.motion==='quiet'
 const covered=()=>root.dataset.covered==='true'
 let orbitElapsed=0,openingRun=null,disposed=false
function attachOrbit(){
 const op=$('.opener')
 if(!op)return
 const el={earth:$('.earth-pan',op),suit:$('.spacewalker',op),stars:$('.high-orbit .stars',op),sun:$('.corona',op),beam:$('.dawn-ray',op),visor:$('.helmet-light',op),trace:$('.sky-trace',op),lens:$('.sun-position',op)}
 let scene=[],shown=op.getBoundingClientRect().bottom>0,running=false,alive=true
 const stop=()=>{
  if(scene.length)orbitElapsed=(scene[0].currentTime??orbitElapsed)%flightPeriod
  for(const track of scene)track.cancel()
  scene=[];running=false
 }
 const sync=()=>{
  if(!alive)return
  const off=reduce()||!el.suit.animate
  const visible=shown&&!document.hidden&&!covered()&&!off
  op.dataset.hold=String(!visible)
  if(off){stop();return}
  if(running===visible)return
  if(visible&&!scene.length){
   const keys=prepareFlight()
   for(const [key,element] of Object.entries(el)){
    if(!element)continue
    const track=element.animate(keys[key],{duration:flightPeriod,iterations:Infinity,fill:'both',easing:'linear'})
    track.id='flight-'+key
    track.currentTime=orbitElapsed
    scene.push(track)
   }
  }else{
   for(const track of scene)visible?track.play():track.pause()
  }
  running=visible
 }
 const observer='IntersectionObserver' in window?new IntersectionObserver(entries=>{
  const entry=entries[entries.length-1]
  shown=entry.isIntersecting&&entry.intersectionRatio>=.001
  sync()
 },{threshold:[0,.001]}):null
 const cover=new MutationObserver(sync)
 cover.observe(root,{attributes:true,attributeFilter:['data-motion','data-covered']})
 observer?.observe(op)
 document.addEventListener('visibilitychange',sync)
 sync()
 return ()=>{
  alive=false
  observer?.disconnect()
  cover.disconnect()
  document.removeEventListener('visibilitychange',sync)
  stop()

 }
}
function finishOpening(run=openingRun){
 if(!run||run!==openingRun)return
 openingRun=null
 run.nav.classList.remove('in-transfer')
 run.mark.remove()
 run.tracks.forEach(t=>t.cancel())
}

function playOpening(){
 finishOpening()
 const heading=$('#opening-title'),nav=$('.public-nav')
 if(!heading||!nav||reduce()||document.hidden||covered()||!heading.animate)return
 const logo=$('.brand .wordmark',nav),lines=$$('.type-line',heading)
 if(!logo||lines.length!==2)return
 const r=heading.getBoundingClientRect(),z=nav.getBoundingClientRect(),to=logo.getBoundingClientRect()
 if(r.bottom<0||!r.width||!to.width)return
 const w=Math.min(r.width*.957,r.height*3.53),h=w*318/1375
 const x=r.left-z.left-.031*w,y=r.top-z.top+(r.height-h)*.5
 const dx=to.left-z.left-x,dy=to.top-z.top-y
 const transfer=document.createElement('i')
 transfer.className='transfer-mark'
 transfer.setAttribute('aria-hidden','true')
 Object.assign(transfer.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
 const run=openingRun={tracks:[],nav,mark:transfer,width:innerWidth,height:innerHeight}
 const ease='cubic-bezier(.2,.72,.23,1)'
 function move(el,frames,duration,delay=0,easing=ease){
  const a=el.animate(frames,{duration,delay,easing,fill:'both',iterations:1})
  run.tracks.push(a)
  a.pause()
  a.currentTime=0
 }
 function rise(el,duration,delay,offset){
  move(el,[{opacity:0,transform:'translateY('+offset+'%)'},{opacity:1,transform:'translateY(0)'}],duration,delay)
 }
 nav.append(transfer)
 nav.classList.add('in-transfer')
 try{
  move(transfer,[
   {opacity:.55,transform:'translate(0,4px) scale(.973)',offset:0,easing:ease},
   {opacity:1,transform:'translate(0,0) scale(1)',offset:.245,easing:'linear'},
   {opacity:1,transform:'translate(0,0) scale(1)',offset:.40,easing:'cubic-bezier(.68,.01,.19,1)'},
   {opacity:1,transform:`translate(${dx}px,${dy}px) scale(${to.width/w},${to.height/h})`,offset:1}
  ],1370,0,'linear')
  rise(lines[0],715,881,15)
  rise(lines[1],804,981,19)
  Promise.all(run.tracks.map(t=>t.finished)).then(()=>finishOpening(run),()=>finishOpening(run))
  const ready=[document.fonts.ready,...$$('.opener img').map(img=>img.decode().catch(()=>{}))]
  Promise.all(ready).then(()=>requestAnimationFrame(()=>{
   if(run!==openingRun)return
   if(reduce()||document.hidden||covered()||heading.getBoundingClientRect().bottom<0){finishOpening(run);return}
   for(const track of run.tracks)track.play()
  }),()=>finishOpening(run))
 }catch{finishOpening(run)}
}


 const disposeFlight=attachOrbit()
 const resize=()=>{
  if(openingRun&&(innerWidth!==openingRun.width||innerHeight!==openingRun.height))finishOpening()
 }
 const start=()=>{
  if(disposed||document.hidden||covered()||reduce()||window.scrollY>20)return
  if(firstVisit())playOpening()
 }
 const sync=()=>{
  if(reduce()||document.hidden||covered())finishOpening()
  else start()
 }
 const observer=new MutationObserver(sync)
 observer.observe(root,{attributes:true,attributeFilter:['data-motion','data-covered']})
 window.addEventListener('resize',resize,{passive:true})
 document.addEventListener('visibilitychange',sync)
 // Defer the once-per-device flag until React has committed the visible page.
 queueMicrotask(start)
 return ()=>{
  disposed=true
  observer.disconnect()
  window.removeEventListener('resize',resize)
  document.removeEventListener('visibilitychange',sync)
  finishOpening()
  disposeFlight?.()
 }
}
