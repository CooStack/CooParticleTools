import assert from 'node:assert/strict';
import test from 'node:test';
import { clipSnapshot, duplicateClips, snapTick } from '../src/modules/animation/clip-edits.js';
import { newClip, newPath } from '../src/modules/animation/score.js';

test('snap either clip edge within the pixel tolerance converted to ticks', () => {
  assert.deepEqual(snapTick(42.8, 10, [42, 53], 0, 100, 1), { start: 43, guide: 53 });
  assert.deepEqual(snapTick(30.8, 10, [30, 41], 0, 100, .1), { start: 31, guide: null });
  assert.deepEqual(snapTick(8.5, 10, [8], 10, 100, 4), { start: 10, guide: null });
});

test('copy preserves timing offsets and clones instance-owned paths, variables and bindings', () => {
  const first = { ...newClip({id:'asset'}), id:'first', branch:'main', publicState:true,
    localPath:newPath('Local'), savedLocalPath:newPath('Saved'), writes:[{driver:'private'}] };
  const second = { ...newClip({id:'asset'}), id:'second', branch:'main', path:'shared',
    link:{clip:'first',edge:'end'}, writes:[{driver:'state:first'},{driver:'global'}] };
  const v = { id:'private', owner:'first', keys:[{id:'k',tick:10,value:1}],
    axisKeys:{x:[{id:'axis',tick:15,value:2}],y:[],z:[]} };
  const snapshot = clipSnapshot({variables:[v,{id:'global',keys:[]}]}, [
    {clip:second,start:50}, {clip:first,start:10}
  ], ['first','second']);
  const score={starts:new Map([['child',60]]),limits:new Map([['child',150]])};
  const places=new Map([['first',{branch:'child',start:70}],['second',{branch:'child',start:110}]]);
  first.localPath.anchors[0].point.x=42;
  const {clips:[a,b],variables:[variable]}=duplicateClips(snapshot,places,score);
  assert.deepEqual([a.start,a.end,b.start,b.end],[10,50,50,90]);
  assert.notEqual(a.id,first.id);
  assert.notEqual(a.savedLocalPath.id,first.savedLocalPath.id);
  assert.notEqual(a.localPath.id,first.localPath.id);
  assert.equal(a.localPath.anchors[0].point.x,0);
  assert.equal(b.path,'shared');
  assert.equal(b.link,undefined);
  assert.equal(variable.owner,a.id);
  assert.equal(a.writes[0].driver,variable.id);
  assert.deepEqual(b.writes.map(w=>w.driver),[`state:${a.id}`,'global']);
  assert.deepEqual([variable.keys[0].tick,variable.axisKeys.x[0].tick],[70,75]);
  assert.notEqual(variable.keys[0].id,v.keys[0].id);
  assert.notEqual(variable.axisKeys.x[0].id,v.axisKeys.x[0].id);
  assert.notEqual(duplicateClips(snapshot,places,score).clips[0].id,a.id);
  places.get('second').start=150;
  assert.equal(duplicateClips(snapshot,places,score),null);
});
