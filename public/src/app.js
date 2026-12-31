import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { Synth, INSTRUMENTS } from './audio.js';
import { distance, distanceToSegment, segmentCrossing, noteForLength, midpoint, NOTES } from './music.js';

const HAND_MODEL = '/models/hand_landmarker.task';
const WASM_ROOT = '/wasm';
const $ = id => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d', { alpha: false });
const video = $('cameraFeed');
const cameraPreview = $('cameraPreview');
const cameraOverlay = $('cameraOverlay');
const cameraOverlayCtx = cameraOverlay.getContext('2d');
const intro = $('intro');
const stageWrap = $('stageWrap');
const synth = new Synth();
const savedCalibration = (()=>{ try { return JSON.parse(localStorage.getItem('airSymphonyCalibration') || '{}'); } catch { return {}; } })();
const state = { stream:null, tracker:null, running:false, cameraVisible:true, hands:[], strings:[], pull:null, retune:null, pointer:null, previousTips:new Map(), handFilters:new Map(), pinchStates:new Map(), lastVideoTime:-1, lastFrame:0, fps:0, theme:0, mode:'camera', sound:'piano', status:'Ready to play', lastPluck:0, drawGestureActive:false, drawReleaseAt:0, calibration:{ pinchSensitivity:Math.min(55,Math.max(20,Number(savedCalibration.pinchSensitivity)||36)), smoothing:Math.min(85,Math.max(25,Number(savedCalibration.smoothing)||48)) } };
const palettes = [ ['#ff9b70','#fa75bd','#aa8bfa','#65d7ff','#7bf0d1'], ['#ff744f','#ffb45e','#ffe6a3'], ['#dbeafe','#ffffff','#a5b4fc'] ];
let logicalWidth=1280, logicalHeight=720, raf=0;

function setStatus(message, active=false){ $('statusText').textContent=message; $('liveDot').classList.toggle('on',active); }
function syncCalibrationUI(){
  const pinch=$('pinchSensitivity'), smooth=$('trackingSmoothing');
  if(!pinch||!smooth)return;
  pinch.value=String(state.calibration.pinchSensitivity);
  smooth.value=String(state.calibration.smoothing);
  $('pinchSensitivityValue').textContent=`${state.calibration.pinchSensitivity}%`;
  $('trackingSmoothingValue').textContent=state.calibration.smoothing<=40?'Smoother':state.calibration.smoothing>=70?'More responsive':'Balanced';
}
function saveCalibration(){
  try{localStorage.setItem('airSymphonyCalibration',JSON.stringify(state.calibration));}catch(error){console.warn('Could not save calibration settings:',error);}
  syncCalibrationUI();
  $('calibrationStatus').textContent='Settings saved on this device';
}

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
// Use the centre of the thumb/index pinch as the string anchor. The index tip
// alone moves when the fingers open and makes a newly-created string appear to drift.
function pinchPoint(lm){ return toPoint(midpoint(lm[4],lm[8])); }
function thumbIsReliable(landmarks){
  // Keep this check deliberately permissive: thumb geometry changes a lot
  // with camera angle and MediaPipe can slightly collapse the thumb chain.
  // Reject only missing/out-of-frame landmarks or an explicit low score.
  const thumb=landmarks.slice(2,5);
  if(thumb.length!==3) return false;
  return thumb.every(point =>
    Number.isFinite(point.x) && Number.isFinite(point.y) &&
    point.x >= -0.08 && point.x <= 1.08 &&
    point.y >= -0.08 && point.y <= 1.08 &&
    (!Number.isFinite(point.visibility ?? point.presence) ||
      (point.visibility ?? point.presence) >= 0.25)
  );
}
function pinch(lm, wasPinched=false, thumbValid=true){
  if(!thumbValid) return false;
  // Normalize thumb/index distance by palm size so the gesture works at
  // different camera distances. Use index pinch only; middle-finger distance
  // was making valid pinches unnecessarily difficult.
  const span=Math.max(distance(lm[0],lm[9]),distance(lm[5],lm[17])*1.4,0.025);
  const indexGap=distance(lm[4],lm[8])/span;
  const closeThreshold=state.calibration.pinchSensitivity/100;
  const releaseThreshold=closeThreshold+0.12;
  return wasPinched ? indexGap<releaseThreshold : indexGap<closeThreshold;
}
function smoothLandmarks(id, landmarks, now){
  const previous=state.handFilters.get(id);
  if(!previous || previous.points.length!==landmarks.length){
    const points=landmarks.map(p=>({...p}));
    state.handFilters.set(id,{points,lastSeen:now});
    return points;
  }
  let motion=0;
  for(let i=0;i<landmarks.length;i++) motion=Math.max(motion,Math.hypot(landmarks[i].x-previous.points[i].x,landmarks[i].y-previous.points[i].y));
  // Smooth small jitter more strongly, but reduce smoothing during fast moves
  // so quick plucks and changes of direction remain responsive.
  const baseAlpha=state.calibration.smoothing/100;
  const alpha=motion>0.075?Math.max(baseAlpha,0.82):motion>0.035?Math.max(baseAlpha,0.68):baseAlpha;
  const points=landmarks.map((p,i)=>({
    x:previous.points[i].x+(p.x-previous.points[i].x)*alpha,
    y:previous.points[i].y+(p.y-previous.points[i].y)*alpha,
    z:(previous.points[i].z||0)+((p.z||0)-(previous.points[i].z||0))*alpha
  }));
  state.handFilters.set(id,{points,lastSeen:now});
  return points;
}
function noteFor(length){return noteForLength(length);}
function addString(a,b){
  const len=distance(a,b); if(len<75) return;
  const note=noteFor(len);
  state.strings.push({id:crypto.randomUUID?.()||String(performance.now()),a:{...a},b:{...b},length:len,note,born:performance.now(),last:-1000,wave:0});
  if(state.strings.length>12) state.strings.shift();
  $('stageHint').textContent=`${note.name} string created · Flick a finger across it to play`;
}
function releasePull(){
  if(!state.pull)return;
  // Copy the final two pinch anchors before clearing the live preview. From this
  // point the created string is independent of subsequent hand/finger movement.
  const fixedA={...state.pull.a},fixedB={...state.pull.b};
  state.pull=null;
  addString(fixedA,fixedB);
}
function playString(s,point,speed,at){
  const now=performance.now(); if(now-s.last<75||now-s.born<180)return;
  s.last=now;s.wave=1;
  const velocity=Math.max(.12,Math.min(1,(speed-90)/1000));
  synth.pluck(s.note.freq,velocity,state.sound);
  state.lastPluck=now;
  $('stageHint').textContent=`Playing ${s.note.name} · ${INSTRUMENTS[state.sound].hint}`;
}
function processHands(landmarks,now,handedness=[]){
  state.hands=landmarks.map((raw,index)=>{
    const label=handedness[index]?.[0]?.categoryName || handedness[index]?.[0]?.displayName;
    const id=label ? label.toLowerCase() : `hand-${index}`;
    const thumbValid=thumbIsReliable(raw);
    const lm=smoothLandmarks(id,raw,now);
    const wasPinched=state.pinchStates.get(id)||false;
    const pinched=pinch(lm,wasPinched,thumbValid);
    state.pinchStates.set(id,pinched);
    return {lm,id,pinched,thumbValid};
  });
  $('handCount').textContent=`${state.hands.length} ${state.hands.length===1?'hand':'hands'}`;
  const activeIds=new Set(state.hands.map(h=>h.id));
  for(const [id,filter] of state.handFilters){
    if(!activeIds.has(id)&&now-filter.lastSeen>700){state.handFilters.delete(id);state.pinchStates.delete(id);}
  }
  const held=state.hands.filter(h=>h.pinched);
  if(held.length===2){
    // Start/continue one two-hand draw. Save the actual thumb/index pinch
    // centres, never the index fingertips, as the string endpoints.
    state.drawGestureActive=true;
    state.drawReleaseAt=0;
    state.retune=null;
    const ordered=[...held].sort((a,b)=>a.id.localeCompare(b.id));
    const a=pinchPoint(ordered[0].lm),b=pinchPoint(ordered[1].lm);
    if(!state.pull)state.pull={a,b,handIds:ordered.map(hand=>hand.id)};
    else {
      state.pull.a=a;state.pull.b=b;
      state.pull.handIds=ordered.map(hand=>hand.id);
    }
  } else if(state.drawGestureActive){
    // If only one hand is still pinched, keep updating only its matching
    // endpoint. The released endpoint remains frozen at its last pinch point.
    if(held.length===1 && state.pull?.handIds){
      const hand=held[0],slot=state.pull.handIds.indexOf(hand.id);
      if(slot===0)state.pull.a=pinchPoint(hand.lm);
      if(slot===1)state.pull.b=pinchPoint(hand.lm);
      state.drawReleaseAt=0;
    } else if(held.length===0){
      if(!state.drawReleaseAt)state.drawReleaseAt=now;
      // A short grace period absorbs a missed tracking frame, then commits
      // exactly once after both pinches have been released.
      if(now-state.drawReleaseAt>=180){
        releasePull();
        state.drawGestureActive=false;
        state.drawReleaseAt=0;
      }
    }
    state.retune=null;
  } else if(held.length===1){
    const p=toPoint(held[0].lm[8]);
    if(!state.retune){
      let closest=null,nearest=92;
      for(const string of state.strings)for(const end of ['a','b']){const d=distance(p,string[end]);if(d<nearest){nearest=d;closest={string,end};}}
      if(closest)state.retune=closest;
    }
    if(state.retune){
      const {string,end}=state.retune, fixed=string[end==='a'?'b':'a'];
      string[end]=p;string.length=distance(fixed,p);string.note=noteFor(string.length);
    }
  } else {
    state.retune=null;
  }
  // A finger crossing a string creates a pluck. Use real elapsed time between
  // detections (not an assumed 16 ms) so variable camera FPS behaves smoothly.
  state.hands.forEach(h=>{
    const tipKeys=[8,12,16,20].map(tip=>`${h.id}:${tip}`);
    if(h.pinched){tipKeys.forEach(key=>state.previousTips.delete(key));return;}
    [8,12,16,20].forEach(tip=>{
      const key=`${h.id}:${tip}`,p=toPoint(h.lm[tip]),prev=state.previousTips.get(key);
      if(prev){
        const moved=distance(prev.point,p),elapsed=Math.max(1,now-prev.time),speed=moved*1000/elapsed;
        if(moved>1.4&&moved<230&&speed>72){
          for(const string of state.strings){
            const at=segmentCrossing(prev.point,p,string.a,string.b);
            if(at!==null)playString(string,{x:string.a.x+(string.b.x-string.a.x)*at,y:string.a.y+(string.b.y-string.a.y)*at},speed,at);
          }
        }
      }
      state.previousTips.set(key,{point:p,time:now});
    });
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
  // Keep the performance canvas clean: the live camera is shown in the sidebar preview.
  cameraPreview.hidden=!(state.stream&&state.cameraVisible);
  cameraPreview.classList.toggle('has-feed',!!state.stream&&video.readyState>=2);
  if(!cameraPreview.hidden && video.videoWidth && video.videoHeight){
    if(cameraOverlay.width!==video.videoWidth || cameraOverlay.height!==video.videoHeight){cameraOverlay.width=video.videoWidth;cameraOverlay.height=video.videoHeight;}
    cameraOverlayCtx.clearRect(0,0,cameraOverlay.width,cameraOverlay.height);
    const links=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[17,0]];
    state.hands.forEach(hand=>{const pts=hand.lm;const color=hand.pinched?'#ffffff':palettes[state.theme][hand.id%palettes[state.theme].length];cameraOverlayCtx.strokeStyle=color;cameraOverlayCtx.fillStyle=color;cameraOverlayCtx.lineWidth=Math.max(2,cameraOverlay.width/480);cameraOverlayCtx.lineCap='round';links.forEach(([a,b])=>{cameraOverlayCtx.beginPath();cameraOverlayCtx.moveTo(pts[a].x*cameraOverlay.width,pts[a].y*cameraOverlay.height);cameraOverlayCtx.lineTo(pts[b].x*cameraOverlay.width,pts[b].y*cameraOverlay.height);cameraOverlayCtx.stroke();});[4,8,12,16,20].forEach(i=>{cameraOverlayCtx.beginPath();cameraOverlayCtx.arc(pts[i].x*cameraOverlay.width,pts[i].y*cameraOverlay.height,Math.max(3,cameraOverlay.width/180),0,Math.PI*2);cameraOverlayCtx.fill();});});
  }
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
    // Draw the thumb marker only when its landmark chain passed validation.
    [8,12,16,20].forEach(tip=>{const p=toPoint(h.lm[tip]);ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=13;ctx.beginPath();ctx.arc(p.x,p.y,4,0,Math.PI*2);ctx.fill();});
    if(h.thumbValid){const p=toPoint(h.lm[4]);ctx.fillStyle='#ffcf70';ctx.shadowColor='#ffcf70';ctx.shadowBlur=16;ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.fill();}
    ctx.shadowBlur=0;
    if(h.pinched){const p=pinchPoint(h.lm);ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(p.x,p.y,13,0,Math.PI*2);ctx.stroke();}
  });
  if(state.pointer){ctx.fillStyle='#fff';ctx.shadowColor='#a78bfa';ctx.shadowBlur=14;ctx.beginPath();ctx.arc(state.pointer.x,state.pointer.y,5,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;}
  if(now-state.lastFrame>0){state.fps=.85*state.fps+.15*(1000/(now-state.lastFrame));$('fpsLabel').textContent=`${Math.round(state.fps)} FPS`; }state.lastFrame=now;
}
async function loadHandTracker(){
  setStatus('Loading hand tracking library…');
  const files = await FilesetResolver.forVisionTasks(WASM_ROOT);
  const options = {
    baseOptions: { modelAssetPath: HAND_MODEL, delegate: 'GPU' },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: .35,
    minHandPresenceConfidence: .35,
    minTrackingConfidence: .35
  };
  try {
    return await HandLandmarker.createFromOptions(files, options);
  } catch (gpuError) {
    options.baseOptions.delegate = 'CPU';
    try {
      return await HandLandmarker.createFromOptions(files, options);
    } catch (cpuError) {
      throw new Error(`Hand tracking initialization failed (GPU and CPU): ${cpuError.message || gpuError.message}`);
    }
  }
}
async function startCamera(){
  $('startCamera').disabled=true;setStatus('Requesting camera…');
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera access needs HTTPS. Open this site using its Cloudflare HTTPS address.');
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'user'},width:{ideal:960},height:{ideal:540},frameRate:{ideal:30,max:30}}});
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
function loop(){if(!state.running&&stageWrap.hidden)return;const now=performance.now();if(state.tracker&&video.readyState>=2&&video.currentTime!==state.lastVideoTime){state.lastVideoTime=video.currentTime;try{const result=state.tracker.detectForVideo(video,now);processHands(result.landmarks||[],now,result.handedness||[]);}catch(error){console.warn('Hand tracking frame skipped:',error);}}draw(now);raf=requestAnimationFrame(loop);}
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
$('lookBtn').addEventListener('click',()=>{state.theme=(state.theme+1)%palettes.length;});$('cameraBtn').addEventListener('click',()=>{state.cameraVisible=!state.cameraVisible;cameraPreview.hidden=!(state.stream&&state.cameraVisible);});
$('exitBtn').addEventListener('click',()=>{cancelAnimationFrame(raf);raf=0;state.tracker?.close?.();state.tracker=null;state.stream?.getTracks().forEach(t=>t.stop());state.stream=null;video.srcObject=null;cameraPreview.hidden=true;state.hands=[];state.pull=null;state.retune=null;state.previousTips.clear();state.handFilters.clear();state.pinchStates.clear();state.drawGestureActive=false;state.drawReleaseAt=0;state.strings=[];stageWrap.hidden=true;intro.hidden=false;document.body.classList.remove('playing');$('startCamera').disabled=false;setStatus('Ready to play');});
$('calibrateBtn').addEventListener('click',()=>{syncCalibrationUI();$('calibrationDialog').showModal();});
$('pinchSensitivity').addEventListener('input',e=>{state.calibration.pinchSensitivity=Number(e.target.value);saveCalibration();});
$('trackingSmoothing').addEventListener('input',e=>{state.calibration.smoothing=Number(e.target.value);saveCalibration();});
$('resetCalibration').addEventListener('click',()=>{state.calibration={pinchSensitivity:36,smoothing:48};saveCalibration();});
$('closeCalibration').addEventListener('click',()=>$('calibrationDialog').close());
$('calibrationDialog').addEventListener('click',e=>{if(e.target===$('calibrationDialog'))$('calibrationDialog').close();});
syncCalibrationUI();
$('helpBtn').addEventListener('click',()=>$('helpDialog').showModal());$('closeHelp').addEventListener('click',()=>$('helpDialog').close());$('helpDialog').addEventListener('click',e=>{if(e.target===$('helpDialog'))$('helpDialog').close();});
addEventListener('resize',resize);addEventListener('orientationchange',()=>setTimeout(resize,250));
