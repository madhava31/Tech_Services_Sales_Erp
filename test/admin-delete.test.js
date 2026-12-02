// Permanent deletes only an admin may make: contacts, follow-ups, requirements and unused catalogue entries.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, createClient } from './helpers/server.js';
import { createCompany, createUser, dealFieldsFor, login, signedInSalesperson } from './helpers/fixtures.js';
import { query } from './helpers/testDb.js';

let server;
let ravi;
let admin;
let manager;
let companyId;

before(async () => {
  server = await startTestServer();
  ravi = await signedInSalesperson(server.baseUrl, 'Ravi', createClient);
  await createUser('boss', 'admin');
  admin = createClient(server.baseUrl);
  await login(admin, 'boss');
  await createUser('manager', 'sales_manager');
  manager = createClient(server.baseUrl);
  await login(manager, 'manager');
  companyId = await createCompany('Delete Labs', { city: 'Hyderabad', createdBy: ravi.userId });
});

after(async () => {
  await server?.close();
});

const del = (client, kind, id) => client.request('DELETE', `/api/admin-delete/${kind}/${id}`);
const exists = async (table, id) => (await query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE id = $1`, [id]))[0].n === 1;

test('only an admin; a contact goes and what named it stays', async () => {
  const [contact] = await query(`INSERT INTO company_contact (company_id, name, created_by) VALUES ($1, 'Mr. Gone', $2) RETURNING id`, [companyId, ravi.userId]);
  const [visit] = await query(
    `INSERT INTO visit (company_id, contact_id, salesperson_id, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
    [companyId, contact.id, ravi.salespersonId, ravi.userId]
  );
  assert.equal((await del(ravi.client, 'contacts', contact.id)).status, 403);
  assert.equal((await del(manager, 'contacts', contact.id)).status, 403);
  assert.equal((await del(admin, 'contacts', contact.id)).status, 200);
  assert.equal(await exists('company_contact', contact.id), false);
  assert.equal(await exists('visit', visit.id), true);
  assert.equal((await query(`SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'company_contact.deleted' AND entity_id = $1`, [contact.id]))[0].n, 1);
  assert.equal((await del(admin, 'contacts', contact.id)).status, 404);
  assert.equal((await del(admin, 'users', ravi.userId)).status, 404, 'accounts are not deletable');
});

test('a follow-up and a requirement are removed', async () => {
  const [task] = await query(
    `INSERT INTO task (company_id, assignee_salesperson_id, task_type, title, due_date, created_by) VALUES ($1, $2, 'call', 'Call', CURRENT_DATE, $3) RETURNING id`,
    [companyId, ravi.salespersonId, ravi.userId]
  );
  const [requirement] = await query(
    `INSERT INTO requirement (company_id, salesperson_id, description, created_by) VALUES ($1, $2, 'A balance', $3) RETURNING id`,
    [companyId, ravi.salespersonId, ravi.userId]
  );
  assert.equal((await del(admin, 'tasks', task.id)).status, 200);
  assert.equal((await del(admin, 'requirements', requirement.id)).status, 200);
  assert.equal(await exists('task', task.id), false);
  assert.equal(await exists('requirement', requirement.id), false);
});

test('a catalogue entry in use stays; an unused one goes', async () => {
  const fields = await dealFieldsFor('AD-1');
  const res = await ravi.client.request('POST', '/api/opportunities', { company_id: companyId, title: 'Uses a product', ...fields });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [used] = await query(`SELECT product_id AS id FROM opportunity_product WHERE opportunity_id = $1`, [res.body.id]);
  const refused = await del(admin, 'products', used.id);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /Deactivate/);
  const [usedOem] = await query(`SELECT oem_id AS id FROM opportunity_oem WHERE opportunity_id = $1`, [res.body.id]);
  assert.equal((await del(admin, 'oems', usedOem.id)).status, 409);

  const [oem] = await query(`INSERT INTO oem (name) VALUES ('Unused Make') RETURNING id`);
  const [segment] = await query(`INSERT INTO market_segment (name, sort_order) VALUES ('Unused Segment', 999) RETURNING id`);
  assert.equal((await del(admin, 'oems', oem.id)).status, 200);
  assert.equal((await del(admin, 'market-segments', segment.id)).status, 200);
});

test('a sales manager may delete an unused product, but nothing else; a salesperson may not', async () => {
  const [oem] = await query(`INSERT INTO oem (name) VALUES ('Product Make') RETURNING id`);
  const make = async (part) => (await query(`INSERT INTO product (part_number, name, oem_id, category, is_active) VALUES ($1, $1, $2, 'Balances', TRUE) RETURNING id`, [part, oem.id]))[0];
  const first = await make('MGR-1');
  const second = await make('MGR-2');
  assert.equal((await del(ravi.client, 'products', first.id)).status, 403);
  assert.equal((await del(manager, 'products', first.id)).status, 200);
  assert.equal(await exists('product', first.id), false);
  assert.equal((await query(`SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'product.deleted' AND entity_id = $1`, [first.id]))[0].n, 1);
  // Anything else stays with the admin.
  assert.equal((await del(manager, 'oems', oem.id)).status, 403);
  assert.equal((await del(admin, 'products', second.id)).status, 200);
});
