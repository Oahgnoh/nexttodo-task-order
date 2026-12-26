import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBoard, readRules, markDone, setPin, paths } from '../src/store.ts';

test('pinning only touches the selected task key; clearing restores automation', async () => {
  const map = new Map([['q:other', 3], ['q:malformed', 44], ['q:unavailable', 1]]);
  const storage = { keys:async () => [...map.keys()], get:async key => map.get(key),
    set:async (key,v) => map.set(key,v), remove:async key => map.delete(key) };
  const snapshot = { tasks: [{id:'a',starred:true,due:{date:'2031-01-01'}},{id:'other'},{id:'malformed'}] };
  const host = {data:async () => snapshot, storage};
  await setPin(storage, 'a', 0);
  const {pinned} = await readBoard(host);
  assert.deepEqual([...pinned], [['a',0],['other',3]]);
  await setPin(storage, 'a', 4);
  assert.equal((await readBoard(host)).pinned.get('a'), 4);
  await setPin(storage, 'a', undefined);
  assert.equal(map.has('q:a'), false);
  assert.equal(map.get('q:unavailable'),1);
  assert.deepEqual(snapshot.tasks[0], {id:'a',starred:true,due:{date:'2031-01-01'}});
});

test('local refresh reuses pins, checks changed keys and drops removed or inaccessible IDs', async () => {
  const tasks = Array.from({length:150}, (_,i) => ({id:`a${i}`}));
  const store = new Map(tasks.map(({id}) => ['q:'+id,0]));
  const reads = [];
  const host = {data:async()=>({tasks}),storage:{keys:async()=>[...store.keys()],get:async key=>{
    if(key.startsWith('q:')) reads.push(key);
    return store.get(key);
  }}};
  const {pinned} = await readBoard(host);
  assert.equal(reads.length,150);
  reads.length = 0;
  const reuse = new Map(pinned);
  reuse.delete('a3'); store.set('q:a3',2);
  store.delete('q:a4'); tasks.pop();
  store.set('q:new',4); tasks.push({id:'new'});
  const next = await readBoard(host,reuse);
  assert.deepEqual(reads,['q:a3','q:new']);
  assert.equal(next.pinned.get('a3'),2);
  assert.equal(next.pinned.get('new'),4);
  assert.equal(next.pinned.has('a4'),false);
  assert.equal(next.pinned.has('a149'),false);
  assert.equal(pinned.get('a3'),0);
  store.set('q:a9',1);
  assert.equal((await readBoard(host)).pinned.get('a9'),1);
});

test('rules have bounded defaults and a real false value survives loading', () => {
  assert.deepEqual(readRules(undefined), {days:1,undatedInbox:true});
  assert.deepEqual(readRules({days:3,undatedInbox:false}), {days:3,undatedInbox:false});
  assert.equal(readRules({days:-9}).days, 1);
  assert.equal(readRules({days:31}).days, 1);
});

test('ordinary tasks change only done; repeats specify the exact displayed occurrence', async () => {
  const ops = [], host = {apply:async value => ops.push(value)};
  await markDone(host,{id:'a',status:'ready'},'2026-12-31');
  await markDone(host,{id:'b',status:'done'},'2026-12-31');
  await markDone(host,{id:'r',status:'ready',due:{date:'2026-12-30',repeat:{}},completions:{count:3}},'2026-12-31');
  assert.deepEqual(ops, [[{op:'task.update',id:'a',done:true}], [{op:'task.update',id:'b',done:false}],
    [{op:'task.update',id:'r',done:true,today:'2026-12-31',occurrence:{due:'2026-12-30',completions:3}}]]);
});

test('a row with a completion timestamp reopens even before the status field catches up', async () => {
  const ops = [], host = {apply:async value => ops.push(...value)};
  await markDone(host,{id:'a',status:'ready',done_at:Date.now()},'2026-12-26');
  assert.deepEqual(ops,[{op:'task.update',id:'a',done:false}]);
});

test('folder menu respects hidden ancestors and tolerates partial scopes', () => {
  const folders=[{id:'hidden',name:'x',plugin:{access:'hidden'}},{id:'nested',name:'y',parent_id:'hidden'},
    {id:'root1',name:'work',parent_id:'unavailable'},{id:'child',name:'design',parent_id:'root1'}];
  assert.deepEqual([...paths({folders})],[['root1','work'],['child','work / design']]);
});
