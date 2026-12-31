import test from 'node:test';
import assert from 'node:assert/strict';
import {distance,distanceToSegment,segmentCrossing,noteForLength,midpoint,NOTES,chromaticNote,defaultZoneNotes,noteForZone} from '../public/src/music.js';
test('distance calculates two-dimensional distance',()=>assert.equal(distance({x:0,y:0},{x:3,y:4}),5));
test('segmentCrossing returns the point along the string',()=>assert.equal(segmentCrossing({x:5,y:-5},{x:5,y:5},{x:0,y:0},{x:10,y:0}),.5));
test('parallel segments do not count as a crossing',()=>assert.equal(segmentCrossing({x:0,y:2},{x:10,y:2},{x:0,y:0},{x:10,y:0}),null));
test('longer strings produce lower notes',()=>assert.ok(noteForLength(900).freq<noteForLength(200).freq));
test('note scale contains playable frequencies',()=>assert.ok(NOTES.length>=24&&NOTES.every(n=>n.freq>0)));

test('distanceToSegment measures the closest point on a string',()=>assert.equal(distanceToSegment({x:5,y:3},{x:0,y:0},{x:10,y:0}),3));

test('pinch midpoint stays centred between thumb and index anchors',()=>assert.deepEqual(midpoint({x:2,y:4},{x:8,y:10}),{x:5,y:7}));

test('note zone presets provide supported zone counts',()=>{
  assert.deepEqual(defaultZoneNotes(4),[60,64,67,72]);
  assert.equal(defaultZoneNotes(6).length,6);
  assert.equal(defaultZoneNotes(8).length,8);
  assert.equal(defaultZoneNotes(12).length,12);
});

test('note zone lookup maps top and bottom canvas positions correctly',()=>{
  const notes=[60,62,64,65];
  assert.equal(noteForZone(0,400,notes),60);
  assert.equal(noteForZone(99,400,notes),60);
  assert.equal(noteForZone(100,400,notes),62);
  assert.equal(noteForZone(399,400,notes),65);
  assert.equal(noteForZone(400,400,notes),65);
});

test('chromatic note frequencies and names are correct',()=>{
  assert.equal(chromaticNote(69).name,'A4');
  assert.equal(chromaticNote(69).freq,440);
  assert.equal(chromaticNote(60).name,'C4');
});
