import assert from 'node:assert/strict';
import test from 'node:test';
import { mdmRoute } from '../supabase/functions/kfc-api/mdm.ts';

const reply = (data, status = 200) => Response.json(data, { status });

test('device management enforces administrator access and only consumes a pairing code once', async () => {
  const rows = [];
  const db = { from: () => new Query() };
  class Query {
    filters = [];
    select() { return this; }
    update(values) { this.values = values; return this; }
    insert(values) { rows.push({ id: '7b28ca24-1686-4f1b-bca3-aa786f858884', ...values }); return this; }
    eq(key, value) {
      this.filters.push(row => key.startsWith('telemetry->>') ? String(row.telemetry?.[key.slice(12)]) === value : row[key] === value);
      return this;
    }
    is(key) { this.filters.push(row => row[key] == null); return this; }
    not(key) { this.filters.push(row => row[key] != null); return this; }
    gt(key, value) { this.filters.push(row => row[key] > value); return this; }
    gte(key, value) { this.filters.push(row => row[key] >= value); return this; }
    maybeSingle() { this.single = true; return this; }
    then(resolve) {
      const selected = rows.filter(row => this.filters.every(filter => filter(row)));
      for (const row of selected) Object.assign(row, this.values);
      resolve({ data: this.single ? selected[0] ?? null : selected });
    }
  }
  const admin = () => ({ id: 1 });
  const denied = () => { throw new Error('admin required'); };
  const send = (path, method, fields = {}, authorize = denied) =>
    mdmRoute(db, path, method, fields, authorize, reply);
  await assert.rejects(send('admin/mdm/codes', 'POST', { label: 'K.F.C.' }), /admin required/);
  const created = await send('admin/mdm/codes', 'POST', { label: 'K.F.C.' }, admin);
  assert.equal(created.status, 201);
  const { code } = await created.json();
  assert.match(code, /^[a-f0-9]{32}$/);
  assert.notEqual(rows[0].code_hash, code);
  const fields = { code, model: 'SM-G930S', sdk: 34, owner: true };
  const results = await Promise.all([
    send('mdm/enroll', 'POST', fields), send('mdm/enroll', 'POST', fields),
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), [201, 404]);
  const { token } = await results.find(result => result.ok).json();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.notEqual(rows[0].token_hash, token);
  const path = 'admin/mdm/' + rows[0].id;
  assert.equal((await send(path, 'PATCH', { disableCamera: true }, admin)).status, 200);
  const sync = { token, owner: true, cameraApplied: false };
  assert.deepEqual(await (await send('mdm/sync', 'POST', sync)).json(), { disableCamera: true });
  assert.equal((await send(path + '/lock', 'POST', {}, admin)).status, 409);
  const modern = { ...sync, agentVersion: 2, telemetry: {
    battery: 73, charge: 'charging', secureScreen: true, lockPermission: true, session: true, userPin: 'TEST VALUE',
  } };
  assert.equal((await send('mdm/sync', 'POST', modern)).status, 200);
  assert.equal(rows[0].telemetry.battery, 73);
  assert.equal(rows[0].telemetry.charge, 'charging');
  assert.equal('userPin' in rows[0].telemetry, false);
  assert.equal((await send(path, 'PATCH', { wifiLocked: true, filesRestricted: true }, admin)).status, 200);
  assert.equal((await send(path, 'PATCH', { bluetoothBlocked: 'true' }, admin)).status, 400);
  assert.equal((await send(path + '/lock', 'POST', {}, admin)).status, 200);
  const policy = await (await send('mdm/sync', 'POST', modern)).json();
  assert.equal(policy.disableCamera, true);
  assert.equal(policy.wifiLocked, true);
  assert.equal(policy.filesRestricted, true);
  assert.equal(policy.lockCommand, rows[0].lock_request);
  const stale = await (await send('mdm/sync', 'POST', { ...modern, lockAck: 'stale' })).json();
  assert.equal(stale.lockCommand, policy.lockCommand);
  const ack = await (await send('mdm/sync', 'POST', { ...modern, lockAck: policy.lockCommand })).json();
  assert.equal(ack.lockCommand, null);
  assert.ok(rows[0].lock_applied_at);
  assert.equal((await send(path, 'DELETE', {}, admin)).status, 200);
  assert.equal((await (await send('mdm/sync', 'POST', sync)).json()).code, 'DEVICE_REVOKED');
});
