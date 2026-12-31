export const NOTES=Array.from({length:25},(_,i)=>{const midi=48+i*2;const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];return{index:i,name:names[midi%12]+(Math.floor(midi/12)-1),freq:440*2**((midi-69)/12)};});
export function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
export function noteForLength(length,scale=NOTES){const t=Math.max(0,Math.min(1,(length-110)/(960-110)));return scale[Math.round((1-t)*(scale.length-1))];}
export function segmentCrossing(p0,p1,a,b){const rx=p1.x-p0.x,ry=p1.y-p0.y,sx=b.x-a.x,sy=b.y-a.y,den=rx*sy-ry*sx;if(Math.abs(den)<1e-9)return null;const qx=a.x-p0.x,qy=a.y-p0.y,t=(qx*sy-qy*sx)/den,u=(qx*ry-qy*rx)/den;return t>0&&t<=1&&u>=0&&u<=1?u:null;}

export function distanceToSegment(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,u=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-u*dx,p.y-a.y-u*dy);}

export function midpoint(a,b){return{x:(a.x+b.x)/2,y:(a.y+b.y)/2};}


// Chromatic note definitions for the optional horizontal note-zone mode.
export function chromaticNote(midi){
  if(!Number.isInteger(midi)||midi<48||midi>84) throw new RangeError('MIDI note must be an integer from 48 to 84');
  const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  return {name:names[midi%12]+(Math.floor(midi/12)-1),freq:440*2**((midi-69)/12),midi};
}

export function defaultZoneNotes(count){
  const presets={4:[60,64,67,72],6:[60,62,65,67,69,72],8:[60,62,64,65,67,69,71,72],12:Array.from({length:12},(_,i)=>60+i)};
  if(!presets[count]) throw new RangeError('Zone count must be 4, 6, 8, or 12');
  return presets[count].slice();
}

export function noteForZone(y,height,notes){
  if(!Array.isArray(notes)||notes.length===0||!Number.isFinite(y)||!Number.isFinite(height)||height<=0) return null;
  const index=Math.max(0,Math.min(notes.length-1,Math.floor((y/height)*notes.length)));
  return notes[index];
}
