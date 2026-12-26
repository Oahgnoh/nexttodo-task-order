import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deletionMarker, deletionToUndo } from '../src/phone-actions.ts';

const context = {plugin:'task-order', user:'owner'};
const deletion = {...context, id:'change', batch:14, head:{task:'one'}, undone:false, undoes:null, items:[{change:'deleted'}]};

test('deletion undo requires a newer, single-task batch from this plugin and user', async () => {
  const history = async opts => opts.batch ? [deletion] : [{...deletion,items:undefined}];
  const host = {context,history};
  assert.equal(await deletionToUndo(host,'one',13),14);
  assert.equal(await deletionToUndo(host,'one',await deletionMarker(host)),undefined);
  assert.equal(await deletionToUndo(host,'two',13),undefined);
  for (const change of [{id:'different'},{batch:15},{plugin:'other'},{user:'other'},{undone:true},{undoes:3},
    {head:{task:'other'}},{items:undefined},{items:[{change:'updated'}]},{items:[...deletion.items,{change:'deleted'}]}]) {
    const history = async opts => opts.batch ? [{...deletion,...change}] : [deletion];
    assert.equal(await deletionToUndo({context,history},'one',13),undefined,JSON.stringify(change));
  }
});

test('missing, scoped or offline history never offers speculative undo', async () => {
  const host = {context,history:async()=>{throw new Error('offline')}};
  assert.equal(await deletionMarker(host),undefined);
  assert.equal(await deletionToUndo(host,'one',13),undefined);
  assert.equal(await deletionToUndo({context,history:async()=>[deletion]},'one',undefined),undefined);
  assert.equal(await deletionMarker({context,history:async()=>[]}),0);
});
