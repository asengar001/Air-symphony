import { Synth, INSTRUMENTS } from './audio.js';
import { distance, distanceToSegment, segmentCrossing, noteForLength, NOTES } from './music.js';

const MEDIAPIPE_SOURCES = [
  { module: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/vision_bundle.mjs', wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm' },
  { module: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.22/vision_bundle.mjs', wasm: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.22/wasm' }
];
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const $ = id => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d', { alpha: false });
const video = $('cameraFeed');
const intro = $('intro');
const stageWrap = $('stageWrap');
const synth = new Synth();
const state = { stream:null, tracker:null, running:false, cameraVisible:true, hands:[], strings:[], pull:null, retune:null, pointer:null, previousTips:new Map(), lastVideoTime:-1, lastFrame:0, fps:0, theme:0, mode:'camera', sound:'piano', status:'Ready to play', lastPluck:0 };
const palettes = [ ['#ff9b70','#fa75bd','#aa8bfa','#65d7ff','#7bf0d1'], ['#ff744f','#ffb45e','#ffe6a3'], ['#dbeafe','#ffffff','#a5b4fc'] ];
let logicalWidth=1280, logicalHeight=720, raf=0;

function setStatus(message, active=false){ $('statusText').textContent=message; $('liveDot').classList.toggle('on',active); }
function resize(){
  const rect=canvas.getBoundingClientRect();
  if(!rect.width) return;
  const ratio=state.stream && video.videoWidth ? video.videoWidth/video.videoHeight : (innerWidth<700?4/3:16/9);
  logicalWidth=1280; logicalHeight=Math.round(logicalWidth/ratio);
  const dpr=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.round(rect.width*dpr); canvas.height=Math.round(rect.width/ratio*dpr);
  canvas.style.aspectRatio=`${logicalWidth}/${logicalHeight}`;
  ctx.setTransform(canvas.width/logicalWidth,0,0,canvas.height/logicalHeight,0,0);
}
function toPoint(p){ return {x:(1-p.x)*logicalWidth,y:p.y*logicalHeight}; }
function handPoint(lm){ return toPoint(lm[8]); }
function pinch(lm){
  const span=Math.max(distance(lm[0],lm[9]),distance(lm[5],lm[17])*1.4,0.02);
  return distance(lm[4],lm[8])/span < 0.34 && distance(lm[4],lm[12])/span < 0.48;
}
function noteFor(length){return noteForLength(length);}
function addString(a,b){
  const len=distance(a,b); if(len<75) return;
  const note=noteFor(len);
  state.strings.push({id:crypto.randomUUID?.()||String(performance.now()),a:{...a},b:{...b},length:len,note,born:performance.now(),last:-1000,wave:0});
  if(state.strings.length>12) state.strings.shift();
  $('stageHint').textContent=`${note.name} string created · Flick a finger across it to play`;
}
function releasePull(){if(state.pull){addString(state.pull.a,state.pull.b);state.pull=null;}}
function playString(s,point,speed,at){
  const now=performance.now(); if(now-s.last<75||now-s.born<180)return;
  s.last=now;s.wave=1;
  const velocity=Math.max(.12,Math.min(1,(speed-90)/1000));
  synth.pluck(s.note.freq,velocity,state.sound);
  state.lastPluck=now;
  $('stageHint').textContent=`Playing ${s.note.name} · ${INSTRUMENTS[state.sound].hint}`;
}
function processHands(landmarks,now){
  state.hands=landmarks.map((lm,index)=>({lm,id:index,pinched:pinch(lm)}));
  $('handCount').textContent=`${state.hands.length} ${state.hands.length===1?'hand':'hands'}`;
  const held=state.hands.filter(h=>h.pinched);
  if(held.length===2){
    state.retune=null;
    const a=toPoint(held[0].lm[8]),b=toPoint(held[1].lm[8]);
    if(!state.pull)state.pull={a,b}; else {state.pull.a=a;state.pull.b=b;}
  } else {
    if(state.pull) releasePull();
    if(held.length===1){
      const p=toPoint(held[0].lm[8]);
      if(!state.retune){
        let closest=null,nearest=78;
        for(const string of state.strings)for(const end of ['a','b']){const d=distance(p,string[end]);if(d<nearest){nearest=d;closest={string,end};}}
        if(closest)state.retune=closest;
      }
      if(state.retune){
        const {string,end}=state.retune, fixed=string[end==='a'?'b':'a'];
        string[end]=p;string.length=distance(fixed,p);string.note=noteFor(string.length);
      }
    } else state.retune=null;
  }
  // A finger crossing a string creates a pluck. Pinched hands are reserved for draw/retune gestures.
  state.hands.forEach(h=>{
    if(h.pinched)return;
    [8,12,16,20].forEach((tip,i)=>{
      const key=`${h.id}:${tip}`,p=toPoint(h.lm[tip]),prev=state.previousTips.get(key);
      if(prev){const moved=distance(prev,p),speed=moved*1000/Math.max(1,now-(h.lastAt||now-16));if(moved>2&&moved<180){
        for(const s of state.strings){const at=segmentCrossing(prev,p,s.a,s.b);if(at!==null&&speed>100)playString(s,{x:s.a.x+(s.b.x-s.a.x)*at,y:s.a.y+(s.b.y-s.a.y)*at},speed,at);}
      }}
      state.previousTips.set(key,p);
    });h.lastAt=now;
  });
  for(const key of state.previousTips.keys())if(!state.hands.some(h=>key.startsWith(`${h.id}:`)))state.previousTips.delete(key);
}
function drawGlowLine(a,b,color,width=2,alpha=1){
  ctx.save();ctx.globalAlpha=alpha;ctx.lineCap='round';
  for(const [w,o] of [[24,.07],[12,.13],[5,.35]]){ctx.strokeStyle=color;ctx.globalAlpha=alpha*o;ctx.lineWidth=w+width;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
  ctx.globalAlpha=alpha;ctx.strokeStyle='#fff';ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.restore();
}
function draw(now){
  const w=logicalWidth,h=logicalHeight;
  ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
  ctx.fillStyle='#050711';ctx.fillRect(0,0,w,h);
  if(state.stream&&state.cameraVisible&&video.readyState>=2){ctx.save();ctx.translate(w,0);ctx.scale(-1,1);ctx.globalAlpha=.48;ctx.drawImage(video,0,0,w,h);ctx.restore();ctx.fillStyle='rgba(4,7,20,.43)';ctx.fillRect(0,0,w,h);}
  const palette=palettes[state.theme];
  state.strings.forEach((s,i)=>{
    const color=palette[i%palette.length];
    const age=(now-s.last)/1000;const energy=s.wave*Math.exp(-Math.max(0,age)*2.8);s.wave=energy;
    const dx=s.b.x-s.a.x,dy=s.b.y-s.a.y,len=Math.max(1,s.length),nx=-dy/len,ny=dx/len;
    const path=[];for(let k=0;k<=42;k++){const u=k/42;const d=Math.sin(u*Math.PI)*Math.sin(now/75)*energy*17;path.push({x:s.a.x+dx*u+nx*d,y:s.a.y+dy*u+ny*d});}
    for(const [lineWidth,alpha] of [[25,.05],[12,.12],[5,.32]]){ctx.beginPath();ctx.moveTo(path[0].x,path[0].y);path.slice(1).forEach(p=>ctx.lineTo(p.x,p.y));ctx.strokeStyle=color;ctx.globalAlpha=alpha+energy*.2;ctx.lineWidth=lineWidth;ctx.lineCap='round';ctx.stroke();}
    ctx.globalAlpha=1;ctx.beginPath();ctx.moveTo(path[0].x,path[0].y);path.slice(1).forEach(p=>ctx.lineTo(p.x,p.y));ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke();
    [s.a,s.b].forEach(p=>{const g=ctx.createRadialGradient(p.x,p.y,1,p.x,p.y,15);g.addColorStop(0,'#fff');g.addColorStop(.25,color);g.addColorStop(1,'transparent');ctx.fillStyle=g;ctx.beginPath();ctx.arc(p.x,p.y,15,0,Math.PI*2);ctx.fill();});
    ctx.fillStyle='#fff';ctx.font='600 16px "Space Grotesk"';ctx.shadowColor=color;ctx.shadowBlur=12;ctx.fillText(s.note.name,s.a.x+10,s.a.y-15);ctx.shadowBlur=0;
  });
  if(state.pull){drawGlowLine(state.pull.a,state.pull.b,'#a78bfa',2,1);[state.pull.a,state.pull.b].forEach(p=>{ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.fill();});}
  state.hands.forEach(h=>{
    const color=h.pinched?'#fff':palette[h.id%palette.length];
    [4,8,12,16,20].forEach(tip=>{const p=toPoint(h.lm[tip]);ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=13;ctx.beginPath();ctx.arc(p.x,p.y,4,0,Math.PI*2);ctx.fill();});ctx.shadowBlur=0;
    if(h.pinched){const p=toPoint(h.lm[8]);ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(p.x,p.y,13,0,Math.PI*2);ctx.stroke();}
  });
  if(state.pointer){ctx.fillStyle='#fff';ctx.shadowColor='#a78bfa';ctx.shadowBlur=14;ctx.beginPath();ctx.arc(state.pointer.x,state.pointer.y,5,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;}
  if(now-state.lastFrame>0){state.fps=.85*state.fps+.15*(1000/(now-state.lastFrame));$('fpsLabel').textContent=`${Math.round(state.fps)} FPS`; }state.lastFrame=now;
}
async function loadHandTracker(){
  const failures=[];
  for(const source of MEDIAPIPE_SOURCES){
    try{
      setStatus('Loading hand tracking library…');
      const {FilesetResolver,HandLandmarker}=await import(source.module);
      const files=await FilesetResolver.forVisionTasks(source.wasm);
      const options={baseOptions:{modelAssetPath:HAND_MODEL,delegate:'GPU'},runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.45,minHandPresenceConfidence:.4,minTrackingConfidence:.4};
      try{return await HandLandmarker.createFromOptions(files,options);}
      catch(gpuError){
        options.baseOptions.delegate='CPU';
        try{return await HandLandmarker.createFromOptions(files,options);}
        catch(cpuError){throw new Error(`GPU and CPU hand tracking initialization failed: ${cpuError.message||gpuError.message}`);}
      }
    }catch(error){
      failures.push(`${source.module}: ${error.message||error}`);
    }
  }
  throw new Error(`Could not load MediaPipe from either CDN. Check your internet connection, ad blocker, or network firewall. ${failures.join(' | ')}`);
}
async function startCamera(){
  $('startCamera').disabled=true;setStatus('Requesting camera…');
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera access needs HTTPS. Open this site using its Cloudflare HTTPS address.');
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}}});
    state.stream=stream;video.srcObject=stream;await video.play();setStatus('Loading hand tracking…');
    state.tracker=await loadHandTracker();state.mode='camera';await enterStage();
  }catch(err){
    console.error('Air Symphony camera startup failed:',err);
    state.stream?.getTracks().forEach(t=>t.stop());state.stream=null;
    const message=err.name==='NotAllowedError'?'Camera permission was denied. Allow camera access and try again.':err.message||'Could not start camera.';
    setStatus(message);$('startCamera').disabled=false;
  }
}
async function startTouch(){state.mode='touch';await enterStage();$('stageHint').textContent='Drag anywhere to draw a string, then swipe across it to play';}
async function enterStage(){await synth.start();intro.hidden=true;stageWrap.hidden=false;document.body.classList.add('playing');$('modeLabel').textContent=state.mode==='camera'?'Live hand performance':'Touch / mouse performance';setStatus(state.mode==='camera'?'Camera active':'Touch mode active',true);resize();if(!raf)loop();}
function loop(){if(!state.running&&stageWrap.hidden)return;const now=performance.now();if(state.tracker&&video.readyState>=2&&video.currentTime!==state.lastVideoTime){state.lastVideoTime=video.currentTime;const result=state.tracker.detectForVideo(video,now);processHands(result.landmarks||[],now);}draw(now);raf=requestAnimationFrame(loop);}
function canvasPoint(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)/r.width*logicalWidth,y:(e.clientY-r.top)/r.height*logicalHeight};}
let pointerStart=null,pointerLast=null,pointerHeld=null;
canvas.addEventListener('pointerdown',e=>{if(state.mode!=='touch'&&!e.pointerType)return;canvas.setPointerCapture(e.pointerId);const p=canvasPoint(e);state.pointer=p;pointerHeld=null;for(const s of state.strings){for(const end of ['a','b'])if(distance(p,s[end])<26){pointerHeld={s,end};break;}if(pointerHeld)break;}if(!pointerHeld){const touchingString=state.strings.some(s=>distanceToSegment(p,s.a,s.b)<22);pointerStart=touchingString?null:p;}pointerLast={p,t:performance.now()};});
canvas.addEventListener('pointermove',e=>{if(!pointerLast)return;const p=canvasPoint(e),now=performance.now();state.pointer=p;if(pointerHeld){const fixed=pointerHeld.s[pointerHeld.end==='a'?'b':'a'];pointerHeld.s[pointerHeld.end]=p;pointerHeld.s.length=distance(fixed,p);pointerHeld.s.note=noteFor(pointerHeld.s.length);}else if(pointerStart){/* live preview is rendered below */state.pull={a:pointerStart,b:p};}else if(pointerLast){const speed=distance(pointerLast.p,p)*1000/Math.max(1,now-pointerLast.t);for(const s of state.strings){const at=segmentCrossing(pointerLast.p,p,s.a,s.b);if(at!==null&&speed>80)playString(s,p,speed,at);}}pointerLast={p,t:now};});
function endPointer(){if(pointerHeld){pointerHeld=null;}else if(pointerStart){if(state.pull)releasePull();pointerStart=null;}pointerLast=null;}
canvas.addEventListener('pointerup',endPointer);canvas.addEventListener('pointercancel',endPointer);canvas.addEventListener('pointerleave',()=>{state.pointer=null;});
$('startCamera').addEventListener('click',startCamera);$('startTouch').addEventListener('click',startTouch);
$('undoBtn').addEventListener('click',()=>state.strings.pop());$('clearBtn').addEventListener('click',()=>{state.strings=[];state.pull=null;state.retune=null;state.previousTips.clear();});
$('songBtn').addEventListener('click',()=>{const h=logicalHeight;state.strings=[];const song=[['C4',.22],['E4',.38],['G4',.54],['C5',.70],['G4',.84]];song.forEach(([n,y],i)=>{const note=NOTES.find(x=>x.name===n)||NOTES[i+6];const yy=h*y;state.strings.push({id:`song-${i}`,a:{x:logicalWidth*.12,y:yy},b:{x:logicalWidth*.88,y:yy},length:logicalWidth*.76,note,born:0,last:-1000,wave:0});});$('stageHint').textContent='Preset loaded · Sweep across a glowing string to play';});
document.querySelectorAll('[data-instrument]').forEach(button=>button.addEventListener('click',()=>{
  const instrument=button.dataset.instrument;
  if(!INSTRUMENTS[instrument])return;
  state.sound=instrument;
  document.querySelectorAll('[data-instrument]').forEach(option=>{
    const selected=option.dataset.instrument===instrument;
    option.classList.toggle('active',selected);
    option.setAttribute('aria-pressed',String(selected));
  });
  $('stageHint').textContent=`${INSTRUMENTS[instrument].label} selected · ${INSTRUMENTS[instrument].hint}`;
}));
$('lookBtn').addEventListener('click',()=>{state.theme=(state.theme+1)%palettes.length;});$('cameraBtn').addEventListener('click',()=>{state.cameraVisible=!state.cameraVisible;});
$('exitBtn').addEventListener('click',()=>{cancelAnimationFrame(raf);raf=0;state.tracker?.close?.();state.tracker=null;state.stream?.getTracks().forEach(t=>t.stop());state.stream=null;video.srcObject=null;state.hands=[];state.pull=null;state.retune=null;state.previousTips.clear();state.strings=[];stageWrap.hidden=true;intro.hidden=false;document.body.classList.remove('playing');$('startCamera').disabled=false;setStatus('Ready to play');});
$('helpBtn').addEventListener('click',()=>$('helpDialog').showModal());$('closeHelp').addEventListener('click',()=>$('helpDialog').close());$('helpDialog').addEventListener('click',e=>{if(e.target===$('helpDialog'))$('helpDialog').close();});
addEventListener('resize',resize);addEventListener('orientationchange',()=>setTimeout(resize,250));
