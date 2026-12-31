export const NOTES=Array.from({length:25},(_,i)=>{const midi=48+i*2;const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];return{index:i,name:names[midi%12]+(Math.floor(midi/12)-1),freq:440*2**((midi-69)/12)};});
export function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
export function noteForLength(length,scale=NOTES){const t=Math.max(0,Math.min(1,(length-110)/(960-110)));return scale[Math.round((1-t)*(scale.length-1))];}
export function segmentCrossing(p0,p1,a,b){const rx=p1.x-p0.x,ry=p1.y-p0.y,sx=b.x-a.x,sy=b.y-a.y,den=rx*sy-ry*sx;if(Math.abs(den)<1e-9)return null;const qx=a.x-p0.x,qy=a.y-p0.y,t=(qx*sy-qy*sx)/den,u=(qx*ry-qy*rx)/den;return t>0&&t<=1&&u>=0&&u<=1?u:null;}

export function distanceToSegment(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,u=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-u*dx,p.y-a.y-u*dy);}

// Six fixed horizontal placement zones, from top to bottom.
export const STRING_ZONES = [
  { id: 1, name: 'Zone 1', note: 'E5', freq: 659.255, color: '#a855f7' },
  { id: 2, name: 'Zone 2', note: 'B4', freq: 493.883, color: '#3b82f6' },
  { id: 3, name: 'Zone 3', note: 'G4', freq: 391.995, color: '#14b8a6' },
  { id: 4, name: 'Zone 4', note: 'D4', freq: 293.665, color: '#eab308' },
  { id: 5, name: 'Zone 5', note: 'A3', freq: 220.000, color: '#f97316' },
  { id: 6, name: 'Zone 6', note: 'E3', freq: 164.814, color: '#ef4444' }
];
export function zoneForY(y, height) {
  const safeHeight = Math.max(1, Number(height) || 1);
  const normalized = Math.max(0, Math.min(0.999999, (Number(y) || 0) / safeHeight));
  return Math.min(5, Math.floor(normalized * STRING_ZONES.length));
}

// MediaPipe's hand landmarks do not consistently expose visibility scores.
// Validate the thumb using optional confidence metadata plus its geometry.
// This is a conservative visual-marker gate, not a guarantee of physical
// visibility when the thumb is fully occluded from the camera.
export function isThumbLandmarkReliable(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return false;
  const ids = [0, 1, 2, 3, 4, 5, 9, 13, 17];
  for (const id of ids) {
    const p = landmarks[id];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    if (p.x < -0.08 || p.x > 1.08 || p.y < -0.08 || p.y > 1.08) return false;
    const confidence = p.visibility ?? p.presence;
    if (Number.isFinite(confidence) && confidence < 0.35) return false;
  }
  const palmScale = distance(landmarks[0], landmarks[9]);
  if (palmScale < 0.025) return false;
  const chain = [distance(landmarks[1], landmarks[2]), distance(landmarks[2], landmarks[3]), distance(landmarks[3], landmarks[4])];
  if (chain.some(length => length < palmScale * 0.035 || length > palmScale * 1.4)) return false;
  if (chain.reduce((sum, length) => sum + length, 0) < palmScale * 0.25) return false;
  if (distance(landmarks[0], landmarks[4]) < palmScale * 0.16) return false;

  // A thumb-tip estimate buried deep inside the palm is commonly an
  // occlusion hallucination. A real pinch near the index tip is allowed.
  const tip = landmarks[4];
  const polygon = [landmarks[0], landmarks[5], landmarks[9], landmarks[13], landmarks[17]];
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    const crosses = ((a.y > tip.y) !== (b.y > tip.y)) &&
      (tip.x < (b.x - a.x) * (tip.y - a.y) / ((b.y - a.y) || 1e-9) + a.x);
    if (crosses) inside = !inside;
  }
  const nearIndexTip = distance(tip, landmarks[8]) < palmScale * 0.42;
  return !inside || nearIndexTip;
}


// Drawing eligibility is intentionally independent from gesture eligibility.
// MediaPipe provides a thumb-tip estimate even for side-on hands where the
// conservative occlusion heuristic may reject it. Draw only finite, in-frame
// coordinates; pinch logic continues to use its own palm-relative test.
export function isLandmarkDrawable(landmarks, index) {
  if (!Array.isArray(landmarks) || index < 0 || index >= landmarks.length) return false;
  const point = landmarks[index];
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y) &&
    point.x >= -0.05 && point.x <= 1.05 && point.y >= -0.05 && point.y <= 1.05;
}

export function pinchRatio(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return Infinity;
  const palmScale = Math.max(distance(landmarks[0], landmarks[9]), distance(landmarks[5], landmarks[17]) * 1.15, 0.02);
  return distance(landmarks[4], landmarks[8]) / palmScale;
}

export function isPinch(landmarks, sensitivity = 36, wasPinched = false) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return false;
  // Require usable coordinates for the four landmarks that define a pinch.
  // Do not gate this on the separate thumb-marker heuristic: it is deliberately
  // conservative for drawing and can reject valid side-on thumb poses.
  for (const id of [0, 5, 8, 9, 17, 4]) {
    const p = landmarks[id];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    if (p.x < -0.15 || p.x > 1.15 || p.y < -0.15 || p.y > 1.15) return false;
  }
  const ratio = pinchRatio(landmarks);
  if (!Number.isFinite(ratio)) return false;
  // Palm-relative thresholds work across hand sizes and camera distance.
  // Sensitivity raises the close threshold; hysteresis keeps a held pinch stable.
  const level = (Math.max(20, Math.min(55, Number(sensitivity) || 36)) - 20) / 35;
  const close = 0.24 + level * 0.14;
  const release = close + 0.10;
  return ratio < (wasPinched ? release : close);
}

// A two-hand string is committed only after the hands have stretched meaningfully beyond their starting span.
export function shouldCommitStringGesture(startLength, maxLength, minIncrease = 40, minLength = 90) {
  return Number.isFinite(startLength) && Number.isFinite(maxLength) && maxLength >= minLength && maxLength >= startLength + minIncrease;
}
