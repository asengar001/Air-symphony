import test from 'node:test';
import assert from 'node:assert/strict';
import {distance,distanceToSegment,segmentCrossing,noteForLength,midpoint,nearestEndpoint,NOTES} from '../public/src/music.js';
test('distance calculates two-dimensional distance',()=>assert.equal(distance({x:0,y:0},{x:3,y:4}),5));
test('segmentCrossing returns the point along the string',()=>assert.equal(segmentCrossing({x:5,y:-5},{x:5,y:5},{x:0,y:0},{x:10,y:0}),.5));
test('parallel segments do not count as a crossing',()=>assert.equal(segmentCrossing({x:0,y:2},{x:10,y:2},{x:0,y:0},{x:10,y:0}),null));
test('longer strings produce lower notes',()=>assert.ok(noteForLength(900).freq<noteForLength(200).freq));
test('note scale contains playable frequencies',()=>assert.ok(NOTES.length>=24&&NOTES.every(n=>n.freq>0)));

test('distanceToSegment measures the closest point on a string',()=>assert.equal(distanceToSegment({x:5,y:3},{x:0,y:0},{x:10,y:0}),3));

test('pinch midpoint stays centred between thumb and index anchors',()=>assert.deepEqual(midpoint({x:2,y:4},{x:8,y:10}),{x:5,y:7}));

test('nearestEndpoint only selects an endpoint inside the retune radius',()=>{
  const string={a:{x:10,y:10},b:{x:100,y:10}};
  assert.equal(nearestEndpoint({x:40,y:10},[string],64).end,'a');
  assert.equal(nearestEndpoint({x:250,y:10},[string],64),null);
});
