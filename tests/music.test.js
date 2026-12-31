import test from 'node:test';
import assert from 'node:assert/strict';
import {distance,distanceToSegment,segmentCrossing,noteForLength,NOTES,STRING_ZONES,zoneForY,isThumbLandmarkReliable,isLandmarkDrawable,isPinch,pinchRatio,shouldCommitStringGesture} from '../public/src/music.js';
test('distance calculates two-dimensional distance',()=>assert.equal(distance({x:0,y:0},{x:3,y:4}),5));
test('segmentCrossing returns the point along the string',()=>assert.equal(segmentCrossing({x:5,y:-5},{x:5,y:5},{x:0,y:0},{x:10,y:0}),.5));
test('parallel segments do not count as a crossing',()=>assert.equal(segmentCrossing({x:0,y:2},{x:10,y:2},{x:0,y:0},{x:10,y:0}),null));
test('longer strings produce lower notes',()=>assert.ok(noteForLength(900).freq<noteForLength(200).freq));
test('note scale contains playable frequencies',()=>assert.ok(NOTES.length>=24&&NOTES.every(n=>n.freq>0)));

test('distanceToSegment measures the closest point on a string',()=>assert.equal(distanceToSegment({x:5,y:3},{x:0,y:0},{x:10,y:0}),3));

test('six string zones map top to bottom in order',()=>{assert.equal(STRING_ZONES.length,6);assert.deepEqual([0,100,250,350,450,599].map(y=>zoneForY(y,600)),[0,1,2,3,4,5]);});
test('zone mapping clamps points outside the canvas',()=>{assert.equal(zoneForY(-20,600),0);assert.equal(zoneForY(900,600),5);});

function sampleHand({ thumbTip = { x: 0.18, y: 0.40 }, thumbIp = { x: 0.23, y: 0.48 }, thumbMcp = { x: 0.28, y: 0.57 } } = {}) {
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  points[0] = { x: 0.50, y: 0.82, z: 0 };
  points[1] = { x: 0.35, y: 0.66, z: 0 };
  points[2] = { ...thumbMcp, z: 0 };
  points[3] = { ...thumbIp, z: 0 };
  points[4] = { ...thumbTip, z: 0 };
  points[5] = { x: 0.42, y: 0.53, z: 0 };
  points[6] = { x: 0.40, y: 0.40, z: 0 };
  points[7] = { x: 0.39, y: 0.31, z: 0 };
  points[8] = { x: 0.38, y: 0.22, z: 0 };
  points[9] = { x: 0.53, y: 0.49, z: 0 };
  points[13] = { x: 0.65, y: 0.53, z: 0 };
  points[17] = { x: 0.75, y: 0.60, z: 0 };
  return points;
}
test('visible extended thumb passes landmark validation', () => assert.equal(isThumbLandmarkReliable(sampleHand()), true));
test('thumb estimate buried inside palm is rejected', () => assert.equal(isThumbLandmarkReliable(sampleHand({ thumbMcp:{x:.42,y:.63}, thumbIp:{x:.47,y:.61}, thumbTip:{x:.51,y:.58} })), false));
test('pinch is recognised relative to palm size', () => {
  const hand = sampleHand({ thumbMcp:{x:.31,y:.55}, thumbIp:{x:.34,y:.43}, thumbTip:{x:.37,y:.25} });
  hand[4] = { x: hand[8].x + .015, y: hand[8].y + .01, z: 0 };
  assert.ok(pinchRatio(hand) < .16 + (36-20)/35*.18);
  assert.equal(isPinch(hand, 36, false), true);
});
test('open thumb and index do not count as a pinch', () => assert.equal(isPinch(sampleHand(), 36, false, true), false));
test('pinch detection is independent of the conservative thumb-marker gate', () => {
  const hand = sampleHand();
  hand[4] = { x: hand[8].x + .01, y: hand[8].y + .01, z: 0 };
  assert.equal(isPinch(hand, 36, false), true);
});
test('pinch hysteresis keeps a held pinch active through small movement', () => {
  const hand = sampleHand();
  hand[4] = { x: hand[8].x + .14, y: hand[8].y, z: 0 };
  assert.equal(isPinch(hand, 36, true), true);
  assert.equal(isPinch(hand, 36, false), false);
});
test('missing pinch landmarks safely return false', () => {
  const hand = sampleHand(); hand[4] = { x: NaN, y: .2 };
  assert.equal(isPinch(hand), false);
});

test('thumb marker draws a valid thumb landmark even when conservative thumb heuristic rejects the pose',()=>{const hand=sampleHand();hand[4]={x:0.31,y:0.58,z:0};assert.equal(isLandmarkDrawable(hand,4),true);});
test('thumb marker hides missing or invalid thumb coordinates',()=>{const hand=sampleHand();hand[4]={x:NaN,y:0.4};assert.equal(isLandmarkDrawable(hand,4),false);hand[4]={x:1.4,y:0.4};assert.equal(isLandmarkDrawable(hand,4),false);});

test('string gesture commits after meaningful stretch',()=>assert.equal(shouldCommitStringGesture(300,345),true));
test('string gesture does not commit without enough stretch',()=>assert.equal(shouldCommitStringGesture(300,330),false));
test('string gesture rejects spans below minimum playable length',()=>assert.equal(shouldCommitStringGesture(40,80),false));
