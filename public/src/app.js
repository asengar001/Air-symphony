import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { Synth, INSTRUMENTS } from './audio.js';
import { distance, distanceToSegment, segmentCrossing, noteForLength, NOTES, STRING_ZONES, zoneForY, isThumbLandmarkReliable, isLandmarkDrawable, isPinch, shouldCommitStringGesture } from './music.js';

const HAND_MODEL = '/models/hand_landmarker.task';
const WASM_ROOT = '/wasm';
const $ = id => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d', { alpha: false });
const video = $('cameraFeed');
const intro = $('intro');
const stageWrap = $('stageWrap');
const synth = new Synth();
const savedCalibration = (()=>{ try { const value=JSON.parse(localStorage.getItem('airSymphonyCalibration') || '{}'); return value && typeof value==='object' ? value : {}; } catch { return {}; } })();
const savedShowZones = (()=>{ try { return localStorage.getItem('airSymphonyShowZones') === 'true'; } catch { return false; } })();
const DEFAULT_ZONES = STRING_ZONES.map(zone => ({ ...zone }));
function loadZoneSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('airSymphonyZones') || 'null');
    if (!Array.isArray(saved) || saved.length !== 6) return DEFAULT_ZONES.map(zone => ({ ...zone }));
    return saved.map((zone, index) => {
      const note = NOTES.find(item => item.name === zone?.note) || DEFAULT_ZONES[index];
      const color = /^#[0-9a-f]{6}$/i.test(zone?.color || '') ? zone.color : DEFAULT_ZONES[index].color;
      const name = typeof zone?.name === 'string' ? zone.name.trim().slice(0, 20) : '';
      return { id: index + 1, name: name || `Zone ${index + 1}`, note: note.name, freq: note.freq, color };
    });
  } catch { return DEFAULT_ZONES.map(zone => ({ ...zone })); }
}
const state = { zones:loadZoneSettings(), showZones:savedShowZones, stream:null, tracker:null, cameraVisible:true, hands:[], strings:[], pull:null, retune:null, pointer:null, previousTips:new Map(), handFilters:new Map(), pinchStates:new Map(), lastVideoTime:-1, lastFrame:0, fps:0, theme:0, mode:'camera', sound:'piano', drawGestureActive:false, drawReleaseAt:0, calibration:{ pinchSensitivity:Math.min(55,Math.max(20,Number(savedCalibration.pinchSensitivity)||36)), smoothing:Math.min(85,Math.max(25,Number(savedCalibration.smoothing)||48)) } };
const palettes = [ ['#ff9b70','#fa75bd','#aa8bfa','#65d7ff','#7bf0d1'], ['#ff744f','#ffb45e','#ffe6a3'], ['#dbeafe','#ffffff','#a5b4fc'] ];
let logicalWidth=1280, logicalHeight=720, raf=0;

function setStatus(message, active=false){ $('statusText').textContent=message; $('liveDot').classList.toggle('on',active); const studioDot=$('studioLiveDot'); if(studioDot)studioDot.classList.toggle('on',active); }
function renderZoneEditor(zones=state.zones){
  const list=$('zoneEditorList'); if(!list)return;
  const noteOptions=NOTES.map(n=>`<option value="${n.name}">${n.name}</option>`).join('');
  list.innerHTML=zones.map((zone,index)=>`<div class="zone-editor-row" data-zone-index="${index}"><span class="zone-editor-number" style="--zone-color:${zone.color}">0${index+1}</span><label><span>Zone name</span><input class="zone-name-input" maxlength="20" value="${String(zone.name).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}" aria-label="Zone ${index+1} name"></label><label><span>Musical pitch</span><select class="zone-note-select" aria-label="Zone ${index+1} pitch">${noteOptions}</select></label><label class="zone-color-label"><span>Colour</span><input class="zone-color-input" type="color" value="${zone.color}" aria-label="Zone ${index+1} colour"></label></div>`).join('');
  zones.forEach((zone,index)=>{const row=list.querySelector(`[data-zone-index="${index}"]`);row.querySelector('.zone-note-select').value=zone.note;});
}
function readZoneEditor(){
  return [...$('zoneEditorList').querySelectorAll('.zone-editor-row')].map((row,index)=>{
    const selected=NOTES.find(n=>n.name===row.querySelector('.zone-note-select').value)||DEFAULT_ZONES[index];
    const name=row.querySelector('.zone-name-input').value.trim()||`Zone ${index+1}`;
    return {id:index+1,name,note:selected.name,freq:selected.freq,color:row.querySelector('.zone-color-input').value};
  });
}
function saveZones(){
  state.zones=readZoneEditor();
  try{localStorage.setItem('airSymphonyZones',JSON.stringify(state.zones));}catch(error){console.warn('Could not save zone settings:',error);}
  $('zoneEditorStatus').textContent='Custom zone map saved on this device';
  $('stageHint').textContent='Custom string zones applied · New strings use your selected pitches';
  $('zonesDialog').close();
}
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
function pinch(landmarks, wasPinched = false) {
  // Pinch eligibility is based on the thumb-tip/index-tip geometry itself.
  // The stricter thumb marker heuristic must never veto a real pinch.
  return isPinch(landmarks, state.calibration.pinchSensitivity, wasPinched);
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
function addString(a,b,minLength=90){
  const len=distance(a,b); if(len<minLength) return false;
  // Pitch is selected from the zone containing the new string's midpoint.
  // Hiding the guide never disables the six-zone placement mapping.
  const zoneIndex=zoneForY((a.y+b.y)/2,logicalHeight);
  const zone=state.zones[zoneIndex];
  const note={name:zone.note,freq:zone.freq,index:zoneIndex};
  state.strings.push({id:crypto.randomUUID?.()||String(performance.now()),a:{...a},b:{...b},length:len,note,zoneIndex,born:performance.now(),last:-1000,wave:0});
  if(state.strings.length>12) state.strings.shift();
  $('stageHint').textContent=`${note.name} string created · Flick a finger across it to play`;
  return true;
}
function releasePull(){if(state.pull){const pull=state.pull;state.pull=null;const a=pull.maxA||pull.a,b=pull.maxB||pull.b;const stretched=shouldCommitStringGesture(pull.startLength||0,pull.maxLength||distance(a,b),40,90);if(stretched)addString(a,b,90);else $('stageHint').textContent='Stretch both hands farther apart before releasing';}}
function playString(s,point,speed,at){
  const now=performance.now(); if(now-s.last<75||now-s.born<180)return;
  s.last=now;s.wave=1;
  const velocity=Math.max(.12,Math.min(1,(speed-90)/1000));
  synth.pluck(s.note.freq,velocity,state.sound);
  $('stageHint').textContent=`Playing ${s.note.name} · ${INSTRUMENTS[state.sound].hint}`;
}
function processHands(landmarks,now,handedness=[]){
  state.hands=landmarks.map((raw,index)=>{
    const label=handedness[index]?.[0]?.categoryName || handedness[index]?.[0]?.displayName;
    const id=label ? label.toLowerCase() : `hand-${index}`;
    const lm=smoothLandmarks(id,raw,now);
    const thumbValid=isThumbLandmarkReliable(raw);
    const wasPinched=state.pinchStates.get(id)||false;
    // Use raw landmarks for pinch state to avoid smoothing delaying or
    // widening the thumb-index contact; use filtered landmarks for motion.
    const pinched=pinch(raw,wasPinched);
    state.pinchStates.set(id,pinched);
    return {lm,raw,id,pinched,thumbValid};
  });
  $('handCount').textContent=`${state.hands.length} ${state.hands.length===1?'hand':'hands'}`;
  const gestureStatus=state.hands.length<2?'Show both hands to draw a string':'Pinch thumb + index on both hands, stretch, then release';
  if (!state.drawGestureActive && !state.retune) $('stageHint').textContent=gestureStatus;
  const activeIds=new Set(state.hands.map(h=>h.id));
  for(const [id,filter] of state.handFilters){
    if(!activeIds.has(id)&&now-filter.lastSeen>350){state.handFilters.delete(id);state.pinchStates.delete(id);for(const tip of [8,12,16,20])state.previousTips.delete(`${id}:${tip}`);}
  }
  const held=state.hands.filter(h=>h.pinched);
  if(held.length===2){
    // Both pinches are active: update one preview and remember the widest span.
    state.drawGestureActive=true;
    state.drawReleaseAt=0;
    state.retune=null;
    const a=toPoint(held[0].lm[8]),b=toPoint(held[1].lm[8]);
    if(!state.pull)state.pull={a:{...a},b:{...b},startLength:distance(a,b),maxLength:distance(a,b),maxA:{...a},maxB:{...b},lastBothSeen:now};
    else {
      state.pull.a={...a};state.pull.b={...b};state.pull.lastBothSeen=now;
      const currentLength=distance(a,b);
      if(currentLength>(state.pull.maxLength||0)){state.pull.maxLength=currentLength;state.pull.maxA={...a};state.pull.maxB={...b};}
    }
  } else if(state.drawGestureActive){
    // IMPORTANT: keep sampling both visible index fingertips during release.
    // Pinch state can turn false a frame before the fingers finish opening;
    // measuring only while pinched loses the widest span and used to discard
    // the preview without committing a permanent string.
    if(state.pull && state.hands.length===2){
      const a=toPoint(state.hands[0].lm[8]),b=toPoint(state.hands[1].lm[8]);
      const currentLength=distance(a,b);
      if(currentLength>(state.pull.maxLength||0)){
        state.pull.maxLength=currentLength;state.pull.maxA={...a};state.pull.maxB={...b};
      }
      state.pull.a={...a};state.pull.b={...b};
    }
    // One hand may release before the other. Start a short release debounce
    // whenever fewer than two pinches remain; if both pinches return, resume.
    if(!state.drawReleaseAt)state.drawReleaseAt=now;
    if(now-state.drawReleaseAt>=220){
      releasePull();
      state.drawGestureActive=false;
      state.drawReleaseAt=0;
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
  if(state.stream&&state.cameraVisible&&video.readyState>=2){ctx.save();ctx.translate(w,0);ctx.scale(-1,1);ctx.globalAlpha=.48;ctx.drawImage(video,0,0,w,h);ctx.restore();ctx.fillStyle='rgba(4,7,20,.43)';ctx.fillRect(0,0,w,h);}
  const palette=palettes[state.theme];
  if(state.showZones){
    const zoneHeight=h/STRING_ZONES.length;
    state.zones.forEach((zone,index)=>{
      const y=index*zoneHeight;
      ctx.save();
      ctx.fillStyle=zone.color;ctx.globalAlpha=.15;ctx.fillRect(0,y,w,zoneHeight);
      ctx.globalAlpha=.78;ctx.strokeStyle=zone.color;ctx.lineWidth=2;ctx.setLineDash([10,7]);ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();ctx.setLineDash([]);
      ctx.globalAlpha=.95;ctx.fillStyle='#f4f6ff';ctx.font='600 17px "Space Grotesk"';ctx.fillText(`${zone.name} · ${zone.note}`,22,y+30);
      ctx.globalAlpha=.85;ctx.fillStyle=zone.color;ctx.font='600 13px "Space Grotesk"';ctx.textAlign='right';ctx.fillText(zone.note,w-22,y+30);
      ctx.restore();
    });
  }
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
    const color=h.pinched?'#fff':palette[state.hands.indexOf(h)%palette.length];
    // Draw the thumb marker only when its landmark chain passed validation.
    [8,12,16,20].forEach(tip=>{const p=toPoint(h.lm[tip]);ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=13;ctx.beginPath();ctx.arc(p.x,p.y,4,0,Math.PI*2);ctx.fill();});
    if(isLandmarkDrawable(h.lm,4)){const p=toPoint(h.lm[4]);ctx.fillStyle='#ffcf70';ctx.shadowColor='#ffcf70';ctx.shadowBlur=16;ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.fill();}
    ctx.shadowBlur=0;
    if(h.pinched){const p=toPoint(h.lm[8]);ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(p.x,p.y,13,0,Math.PI*2);ctx.stroke();}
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
function loop(){if(stageWrap.hidden)return;const now=performance.now();if(state.tracker&&video.readyState>=2&&video.currentTime!==state.lastVideoTime){state.lastVideoTime=video.currentTime;try{const result=state.tracker.detectForVideo(video,now);processHands(result.landmarks||[],now,result.handedness||[]);}catch(error){console.warn('Hand tracking frame skipped:',error);}}draw(now);raf=requestAnimationFrame(loop);}
function canvasPoint(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)/r.width*logicalWidth,y:(e.clientY-r.top)/r.height*logicalHeight};}
let pointerStart=null,pointerLast=null,pointerHeld=null;
canvas.addEventListener('pointerdown',e=>{if(state.mode!=='touch')return;canvas.setPointerCapture(e.pointerId);const p=canvasPoint(e);state.pointer=p;pointerHeld=null;for(const s of state.strings){for(const end of ['a','b'])if(distance(p,s[end])<26){pointerHeld={s,end};break;}if(pointerHeld)break;}if(!pointerHeld){const touchingString=state.strings.some(s=>distanceToSegment(p,s.a,s.b)<22);pointerStart=touchingString?null:p;}pointerLast={p,t:performance.now()};});
canvas.addEventListener('pointermove',e=>{if(!pointerLast)return;const p=canvasPoint(e),now=performance.now();state.pointer=p;if(pointerHeld){const fixed=pointerHeld.s[pointerHeld.end==='a'?'b':'a'];pointerHeld.s[pointerHeld.end]=p;pointerHeld.s.length=distance(fixed,p);pointerHeld.s.note=noteFor(pointerHeld.s.length);}else if(pointerStart){/* live preview is rendered below */state.pull={a:pointerStart,b:p};}else if(pointerLast){const speed=distance(pointerLast.p,p)*1000/Math.max(1,now-pointerLast.t);for(const s of state.strings){const at=segmentCrossing(pointerLast.p,p,s.a,s.b);if(at!==null&&speed>80)playString(s,p,speed,at);}}pointerLast={p,t:now};});
function endPointer(){if(pointerHeld){pointerHeld=null;}else if(pointerStart){if(state.pull)releasePull();pointerStart=null;}pointerLast=null;}
canvas.addEventListener('pointerup',endPointer);canvas.addEventListener('pointercancel',endPointer);canvas.addEventListener('pointerleave',()=>{state.pointer=null;});
$('startCamera').addEventListener('click',startCamera);$('startTouch').addEventListener('click',startTouch);
$('undoBtn').addEventListener('click',()=>state.strings.pop());$('clearBtn').addEventListener('click',()=>{state.strings=[];state.pull=null;state.retune=null;state.previousTips.clear();});
$('songBtn').addEventListener('click',()=>{const h=logicalHeight;state.strings=[];const song=[['C4',.22],['E4',.38],['G4',.54],['C5',.70],['G4',.84]];song.forEach(([n,y],i)=>{const note=NOTES.find(x=>x.name===n)||NOTES[i+6];const yy=h*y;state.strings.push({id:`song-${i}`,a:{x:logicalWidth*.12,y:yy},b:{x:logicalWidth*.88,y:yy},length:logicalWidth*.76,note,born:0,last:-1000,wave:0});});$('stageHint').textContent='Preset loaded · Sweep across a glowing string to play';});
const zonesToggle=$('showZones');
if(zonesToggle){
  zonesToggle.checked=state.showZones;
  zonesToggle.addEventListener('change',e=>{
    state.showZones=e.target.checked;
    try{localStorage.setItem('airSymphonyShowZones',String(state.showZones));}catch(error){console.warn('Could not save zone preference:',error);}
    $('stageHint').textContent=state.showZones?'String zones visible · New strings use the zone under their midpoint':'String zones hidden · Zone pitch mapping remains active';
  });
}
$('editZonesBtn').addEventListener('click',()=>{renderZoneEditor();$('zonesDialog').showModal();});
$('closeZones').addEventListener('click',()=>$('zonesDialog').close());
$('cancelZones').addEventListener('click',()=>$('zonesDialog').close());
$('saveZones').addEventListener('click',saveZones);
$('resetZones').addEventListener('click',()=>{renderZoneEditor(DEFAULT_ZONES);$('zoneEditorStatus').textContent='Default pitches and colours restored in the editor';});
$('zonesDialog').addEventListener('click',e=>{if(e.target===$('zonesDialog'))$('zonesDialog').close();});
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
$('exitBtn').addEventListener('click',()=>{cancelAnimationFrame(raf);raf=0;state.tracker?.close?.();state.tracker=null;state.stream?.getTracks().forEach(t=>t.stop());state.stream=null;video.srcObject=null;state.hands=[];state.pull=null;state.retune=null;state.previousTips.clear();state.handFilters.clear();state.pinchStates.clear();state.drawGestureActive=false;state.drawReleaseAt=0;state.strings=[];stageWrap.hidden=true;intro.hidden=false;document.body.classList.remove('playing');$('startCamera').disabled=false;setStatus('Ready to play');});
$('calibrateBtn').addEventListener('click',()=>{syncCalibrationUI();$('calibrationDialog').showModal();});
$('pinchSensitivity').addEventListener('input',e=>{state.calibration.pinchSensitivity=Number(e.target.value);saveCalibration();});
$('trackingSmoothing').addEventListener('input',e=>{state.calibration.smoothing=Number(e.target.value);saveCalibration();});
$('resetCalibration').addEventListener('click',()=>{state.calibration={pinchSensitivity:36,smoothing:48};saveCalibration();});
$('closeCalibration').addEventListener('click',()=>$('calibrationDialog').close());
$('calibrationDialog').addEventListener('click',e=>{if(e.target===$('calibrationDialog'))$('calibrationDialog').close();});
syncCalibrationUI();
$('helpBtn').addEventListener('click',()=>$('helpDialog').showModal());$('closeHelp').addEventListener('click',()=>$('helpDialog').close());$('helpDialog').addEventListener('click',e=>{if(e.target===$('helpDialog'))$('helpDialog').close();});
addEventListener('resize',resize);addEventListener('orientationchange',()=>setTimeout(resize,250));
