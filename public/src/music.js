export const NOTES=Array.from({length:25},(_,i)=>{const midi=48+i*2;const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];return{index:i,name:names[midi%12]+(Math.floor(midi/12)-1),freq:440*2**((midi-69)/12)};});
export function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
export function noteForLength(length,scale=NOTES){const t=Math.max(0,Math.min(1,(length-110)/(960-110)));return scale[Math.round((1-t)*(scale.length-1))];}
export function segmentCrossing(p0,p1,a,b){const rx=p1.x-p0.x,ry=p1.y-p0.y,sx=b.x-a.x,sy=b.y-a.y,den=rx*sy-ry*sx;if(Math.abs(den)<1e-9)return null;const qx=a.x-p0.x,qy=a.y-p0.y,t=(qx*sy-qy*sx)/den,u=(qx*ry-qy*rx)/den;return t>0&&t<=1&&u>=0&&u<=1?u:null;}

export function distanceToSegment(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,u=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-u*dx,p.y-a.y-u*dy);}

export function midpoint(a,b){return{x:(a.x+b.x)/2,y:(a.y+b.y)/2};}

// Return the closest string endpoint only when it is inside the intentional retune radius.
export function nearestEndpoint(point, strings, maxDistance=64){
  let closest=null,nearest=maxDistance;
  for(const string of strings){
    for(const end of ['a','b']){
      const d=distance(point,string[end]);
      if(d<=nearest){nearest=d;closest={string,end,distance:d};}
    }
  }
  return closest;
}
