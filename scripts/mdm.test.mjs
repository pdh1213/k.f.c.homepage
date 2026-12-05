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
    eq(key, value) { this.filters.push(row => row[key] === value); return this; }
    is(key) { this.filters.push(row => row[key] == null); return this; }
    not(key) { this.filters.push(row => row[key] != null); return this; }
    gt(key, value) { this.filters.push(row => row[key] > value); return this; }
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
  assert.equal((await send(path, 'DELETE', {}, admin)).status, 200);
  assert.equal((await (await send('mdm/sync', 'POST', sync)).json()).code, 'DEVICE_REVOKED');
});
