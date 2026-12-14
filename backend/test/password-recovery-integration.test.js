// Refuses existing databases and remote destinations; never loads .env.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import mysql from 'mysql2/promise';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { sessionDigest } from '../src/auth/service.js';
import { initializeLegacyAccount } from '../scripts/initialize-legacy-account.js';

if (process.env.TEST_SCOPE !== 'recovery-native-synthetic' || process.env.DB_HOST !== '127.0.0.1' || process.env.DB_PORT !== '43391' || !/^recovery-contract-[a-f0-9]{32}$/.test(process.env.RECOVERY_TEST_RUN ?? '')) throw new Error('Fresh dedicated synthetic MariaDB required');
const root = resolve(import.meta.dirname, '../..');
const password = 'Synthetic original phrase 2026', next = '  Synthetic replacement phrase 2026  ';
let admin, pool, server, origin, hashed, owner, manager, administrator, maintenancePassword;
const key = randomBytes(32).toString('hex');
const messages = [];
async function call(path, body, token, method = 'POST', headers = {}) {
  const response = await fetch(origin + '/api/v1/' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function person(role = 'SALES', active = true, initialized = true) {
  const email = `synthetic-${randomBytes(8).toString('hex')}@example.invalid`;
  const [row] = await admin.execute('INSERT INTO users(email,full_name,password_hash,role_id,branch_id,is_active) VALUES(?,?,?,(SELECT id FROM roles WHERE name=?),1,?)', [email, 'Persona sintética', initialized ? hashed : null, role, active]);
  const token = randomBytes(32).toString('base64url');
  await admin.execute('INSERT INTO auth_sessions(user_id,token_hash,expires_at) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 1 HOUR))', [row.insertId, sessionDigest(token)]);
  return { id: row.insertId, email, token };
}
async function issue(user, actor = owner, body = {}, headers = {}) {
  return call(`admin/staff/${user.id}/password-reset-code`, { current_password: password, identity_confirmed: true, ...body }, actor?.token, 'POST', headers);
}
const complete = (user, code, new_password = next) => call('auth/password-reset', { email: user.email, code, new_password });
const login = (user, value) => call('auth/login', { email: user.email, password: value });
before(async () => {
  const config = JSON.parse((await readFile(resolve(root, 'tmp', process.env.RECOVERY_TEST_RUN, 'native-db.private.json'), 'utf8')).replace(/^\uFEFF/, ''));
  maintenancePassword=config.password;
  admin = await mysql.createConnection({ host: '127.0.0.1', port: 43391, user: 'root', password: config.password, multipleStatements: true, timezone: 'Z' });
  const [[existing]] = await admin.query("SELECT COUNT(*) n FROM information_schema.schemata WHERE schema_name='vivero'");
  assert.equal(Number(existing.n), 0, 'Refuses an existing database');
  await admin.query("SET GLOBAL time_zone='+00:00'; CREATE DATABASE vivero CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE vivero; CREATE USER 'catalog_api'@'%' IDENTIFIED BY 'Synthetic-recovery-database-041';");
  for (const file of ['schema.sql', 'seed.sql', 'grants.sql']) await admin.query(await readFile(resolve(root, 'database/mysql', file), 'utf8'));
  const migrations = (await readdir(resolve(root, 'database/mysql/migrations'))).filter(n => /^\d{3}_.*\.sql$/.test(n)).sort();
  for (const file of migrations.filter(n => n < '041_')) await admin.query(await readFile(resolve(root, 'database/mysql/migrations', file), 'utf8'));
  const tables = ['users','roles','role_permissions','branches','sales','inventory','administration_changes','plant_history'];
  const snapshot = async () => Promise.all(tables.map(async table => (await admin.query(`SELECT * FROM ${table} ORDER BY id`))[0]));
  const prior = await snapshot();
  await admin.query(await readFile(resolve(root, 'database/mysql/migrations/041_password_recovery.sql'), 'utf8'));
  assert.deepEqual(await snapshot(), prior, 'Migration preserves existing data exactly');
  pool = mysql.createPool({ host: '127.0.0.1', port: 43391, database: 'vivero', user: 'catalog_api', password: 'Synthetic-recovery-database-041', timezone: 'Z', connectionLimit: 5 });
  server = createApp({ db: pool, recoveryKey: key, accountMailer: async message => { messages.push(message); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  hashed = await hashPassword(password);
  owner = await person('OWNER'); administrator = await person('ADMIN'); manager = await person('MANAGER');
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (pool) await pool.end();
  if (admin) await admin.end();
});
// Each scenario has independent account/actor budgets, except tests explicitly
// checking durable limits. No real accounts are present in this fresh database.
test('permissions, identity attestation, reauthentication and privileged hierarchy', async () => {
  const user = await person();
  assert.equal((await issue(user, null)).status, 401);
  assert.equal((await issue(user, manager)).status, 403);
  assert.equal((await issue(user, owner, { identity_confirmed: false })).status, 400);
  assert.equal((await issue(user, owner, { current_password: 'Incorrect synthetic phrase' })).status, 403);
  assert.equal((await issue(user, owner, {}, { 'X-Expected-Actor-Id': String(manager.id) })).status, 403);
  assert.equal((await issue(owner, administrator)).status, 403);
  assert.equal((await issue(administrator, administrator)).status, 403);
  assert.equal((await issue(await person('ADMIN'), administrator)).status, 403);
  assert.equal((await issue(await person('SALES', false))).status, 403);
  assert.equal((await issue(await person('SALES', true, false))).status, 403);
  assert.equal((await issue(await person('ADMIN'), await person('OWNER'))).status, 200);
  assert.equal((await issue(user, await person('ADMIN'))).status, 200);
});
test('emission preserves password/sessions; completion revokes every session and preserves business data', async () => {
  const user = await person(), actor = await person('ADMIN');
  const business = ['roles','role_permissions','branches','sales','sale_items','inventory','administration_changes','plant_history'];
  const snapshot = async () => Promise.all(business.map(async name => (await admin.query(`SELECT * FROM ${name} ORDER BY id`))[0]));
  const businessBefore = await snapshot();
  const before = (await admin.execute('SELECT * FROM users WHERE id=?', [user.id]))[0][0];
  const signed = await login(user, password); assert.equal(signed.status, 200);
  const emitted = await issue(user, actor); assert.equal(emitted.status, 200);
  assert.equal(emitted.data.code.length, 12); assert.equal(emitted.data.expires_in, 300);
  assert.equal((await complete(await person(), emitted.data.code)).status, 400, 'A code cannot recover another identity');
  assert.equal((await login(user, emitted.data.code)).status, 401, 'A code is not a login password');
  assert.equal((await admin.execute('SELECT password_hash FROM users WHERE id=?', [user.id]))[0][0].password_hash, before.password_hash);
  assert.equal((await call('auth/me', undefined, user.token, 'GET')).status, 200);
  const [[stored]] = await admin.execute('SELECT * FROM auth_password_reset_codes WHERE user_id=?', [user.id]);
  assert.equal(stored.code_mac.length, 32); assert.ok(!stored.code_mac.equals(Buffer.from(emitted.data.code)));
  assert.equal((await complete(user, emitted.data.code.toLowerCase().replace(/(.{4})/g, '$1-'))).status, 200);
  for (const token of [user.token, signed.data.access_token]) assert.equal((await call('auth/me', undefined, token, 'GET')).status, 401);
  assert.equal((await login(user, password)).status, 401); assert.equal((await login(user, next)).status, 200);
  assert.equal((await complete(user, emitted.data.code)).status, 400);
  const after = (await admin.execute('SELECT * FROM users WHERE id=?', [user.id]))[0][0];
  for (const field of ['id','email','full_name','is_active','role_id','branch_id','created_at']) assert.deepEqual(after[field], before[field]);
  const businessAfter = await snapshot();
  business.forEach((name, index) => {
    if (name === 'administration_changes') assert.deepEqual(businessAfter[index].slice(0, businessBefore[index].length), businessBefore[index]);
    else assert.deepEqual(businessAfter[index], businessBefore[index], `${name} unchanged`);
  });
  const [events] = await admin.execute('SELECT * FROM auth_recovery_events WHERE user_id=?', [user.id]);
  const serialized = JSON.stringify(events);
  for (const secret of [password, next, emitted.data.code, before.password_hash, user.email]) assert.ok(!serialized.includes(secret));
  await assert.rejects(pool.execute('DELETE FROM auth_recovery_events WHERE user_id=?', [user.id]), { code: 'ER_TABLEACCESS_DENIED_ERROR' });
});
test('five failed attempts commit, exhaust a code, and never lock normal login', async () => {
  const user = await person(), actor = await person('ADMIN'), emitted = await issue(user, actor);
  for (let i = 0; i < 5; i++) assert.equal((await complete(user, '222222222222')).status, 400);
  const [[stored]] = await admin.execute('SELECT attempts FROM auth_password_reset_codes WHERE user_id=?', [user.id]);
  assert.equal(stored.attempts, 5);
  assert.equal((await complete(user, emitted.data.code)).status, 400);
  assert.equal((await login(user, password)).status, 200);
  assert.equal((await admin.execute("SELECT COUNT(*) n FROM auth_recovery_events WHERE user_id=? AND event='EXHAUSTED'", [user.id]))[0][0].n, 1);
});
test('expiry, replacement and simultaneous double consumption', async () => {
  const user = await person(), actor = await person('ADMIN');
  const first = await issue(user, actor);
  await admin.execute('UPDATE auth_password_reset_codes SET created_at=DATE_SUB(UTC_TIMESTAMP(6),INTERVAL 10 MINUTE),expires_at=DATE_SUB(UTC_TIMESTAMP(6),INTERVAL 1 SECOND) WHERE user_id=?', [user.id]);
  assert.equal((await complete(user, first.data.code)).status, 400);
  const second = await issue(user, actor), third = await issue(user, actor);
  assert.equal((await complete(user, second.data.code)).status, 400);
  const results = await Promise.all([complete(user, third.data.code), complete(user, third.data.code)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  assert.equal((await issue(user, actor)).status, 429);
});
test('simultaneous issuance leaves only its last code usable', async () => {
  const user = await person(), actor = await person('ADMIN');
  const results = await Promise.all([issue(user, actor), issue(user, actor)]);
  assert.ok(results.every(r => r.status === 200),JSON.stringify(results.map(r=>({status:r.status,error:r.data.error}))));
  const finished = [];
  for (const result of results) finished.push((await complete(user, result.data.code)).status);
  assert.equal(finished.filter(s => s === 200).length, 1);
});
test('password, role, target state and issuer authority changes invalidate codes', async () => {
  for (const scenario of ['target-role','target-active','target-password','issuer-role','issuer-active','issuer-password','issuer-permission']) {
    const user = await person(), actor = await person('ADMIN'), emitted = await issue(user, actor);
    assert.equal(emitted.status, 200);
    if (scenario.endsWith('-role')) await admin.execute("UPDATE users SET role_id=(SELECT id FROM roles WHERE name='MANAGER') WHERE id=?", [scenario.startsWith('target') ? user.id : actor.id]);
    if (scenario.endsWith('-active')) await admin.execute('UPDATE users SET is_active=0 WHERE id=?', [scenario.startsWith('target') ? user.id : actor.id]);
    if (scenario.endsWith('-password')) await admin.execute('UPDATE users SET password_hash=? WHERE id=?', [await hashPassword('Synthetic changed phrase 2026'), scenario.startsWith('target') ? user.id : actor.id]);
    if (scenario === 'issuer-permission') await admin.query("DELETE rp FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE r.name='ADMIN' AND p.name='ASSIGN_ROLES'");
    assert.equal((await complete(user, emitted.data.code)).status, 400);
    if (scenario === 'issuer-permission') await admin.query("INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r,permissions p WHERE r.name='ADMIN' AND p.name='ASSIGN_ROLES'");
  }
});
test('audit failure rolls back credential, consumption and session revocation', async () => {
  const user = await person(), actor = await person('ADMIN'), emitted = await issue(user, actor);
  await admin.query(`CREATE TRIGGER recovery_test_fail BEFORE INSERT ON administration_changes FOR EACH ROW SET NEW.new_value=IF(NEW.user_id=${user.id} AND NEW.action='USER_PASSWORD',NULL,NEW.new_value)`);
  try { assert.equal((await complete(user, emitted.data.code)).status, 503); }
  finally { await admin.query('DROP TRIGGER recovery_test_fail'); }
  const [[stored]] = await admin.execute('SELECT consumed_at FROM auth_password_reset_codes WHERE user_id=?', [user.id]);
  assert.equal(stored.consumed_at, null);
  assert.equal((await call('auth/me', undefined, user.token, 'GET')).status, 200);
  assert.equal((await login(user, password)).status, 200);
  assert.equal((await complete(user, emitted.data.code)).status, 200);
});
test('public limits survive a new app instance and are independent of login; unknown users look identical', async () => {
  const user = await person();
  const unknown = { email: 'unknown-synthetic@example.invalid' };
  const a = await complete(user, '222222222222'), b = await complete(unknown, '222222222222');
  assert.deepEqual(a, b);
  for (let i = 1; i < 10; i++) assert.equal((await complete(user, '222222222222')).status, 400);
  const restarted = createApp({ db: pool, recoveryKey: key });
  await new Promise(resolve => restarted.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${restarted.address().port}/api/v1/auth/password-reset`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email, code: '222222222222', new_password: next }) });
    assert.equal(response.status, 429);
  } finally { await new Promise(resolve => restarted.close(resolve)); }
  assert.equal((await login(user, password)).status, 200);
});
test('legacy reset routes and tokens are rejected, valid invitations still work', async () => {
  const user = await person();
  assert.equal((await call('auth/recovery', { email: user.email })).status, 410);
  assert.equal((await call(`admin/staff/${user.id}/password`, { password: next }, owner.token)).status, 410);
  const old = randomBytes(32).toString('base64url');
  await admin.execute("INSERT INTO account_links(user_id,token_hash,purpose,expires_at) VALUES(?,?,'RESET',DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 30 MINUTE))", [user.id, sessionDigest(old)]);
  assert.equal((await call('auth/password', { token: old, password: next })).status, 400);
  const email = 'new-synthetic-invite@example.invalid';
  assert.equal((await call('admin/staff/invitations', { email, name: 'Invitación sintética' }, owner.token)).status, 200);
  assert.equal((await call('auth/password', { token: messages.at(-1).token, password: next })).status, 200);
  assert.equal((await call('auth/password', { token: messages.at(-1).token, password: next })).status, 400);
  assert.equal((await login({ email }, next)).status, 200);
});

test('failed issuance audit preserves the previous code and never changes credentials', async () => {
  const user = await person(), actor = await person('ADMIN'), first = await issue(user, actor);
  await admin.query(`CREATE TRIGGER recovery_issue_fail BEFORE INSERT ON auth_recovery_events FOR EACH ROW SET NEW.event=IF(NEW.user_id=${user.id} AND NEW.event='REPLACED',NULL,NEW.event)`);
  try { assert.equal((await issue(user, actor)).status, 503); }
  finally { await admin.query('DROP TRIGGER recovery_issue_fail'); }
  assert.equal((await login(user, password)).status, 200);
  assert.equal((await complete(user, first.data.code)).status, 200);
});

test('missing key fails closed without affecting login, HTTP shape and ownership stay bounded', async () => {
  const user = await person(), actor = await person('ADMIN');
  const disabled = createApp({ db: pool });
  await new Promise(resolve => disabled.listen(0, '127.0.0.1', resolve));
  try {
    const request = async (path, body, token) => fetch(`http://127.0.0.1:${disabled.address().port}/api/v1/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    assert.equal((await request('auth/password-reset', { email: user.email, code: 'ABCDEFGHJKMN', new_password: next })).status, 503);
    assert.equal((await request(`admin/staff/${user.id}/password-reset-code`, { current_password: password, identity_confirmed: true }, actor.token)).status, 503);
    assert.equal((await request('auth/login', { email: user.email, password })).status, 200);
  } finally { await new Promise(resolve => disabled.close(resolve)); }
  const endpoint = `admin/staff/${user.id}/password-reset-code`;
  assert.equal((await call(endpoint, undefined, actor.token, 'GET')).status, 404);
  assert.equal((await call(endpoint + '?user_id=1', {}, actor.token)).status, 400);
  assert.equal((await call(endpoint, { current_password: password, identity_confirmed: true, user_id: owner.id }, actor.token)).status, 400);
  assert.equal((await call('auth/password-reset', { email: user.email, code: 'ABCDEFGHJKMN', new_password: next, role_name: 'OWNER' })).status, 400);
  assert.equal((await call('auth/password-reset', { email: user.email, code: 'ABCDEFGHJKMN', new_password: 'short' })).status, 400);
});

const legacyInput = (user, role='SALES') => ({actor_id:owner.id,target_id:user.id,expected_role:role,expected_branch_id:1,
  expected_email:user.email,authorization_ref:'SYNTHETIC-AUTH-001',identity_confirmed:true,current_password:password,
  new_password:next,confirm_password:next});

test('exceptional initialization is review-only by default and preserves identity, sales, payments and inventory', async () => {
  const user=await person('SALES',true,false), input=legacyInput(user);
  const [sale]=await admin.execute("INSERT INTO sales(folio,branch_id,created_by,status,subtotal_cents,total_cents) VALUES(?,1,?,'PAID',100,100)",['LEGACY-'+randomBytes(6).toString('hex'),user.id]);
  await admin.execute("INSERT INTO cashier_payments(sale_id,cashier_id,idempotency_key,method,amount_due_cents,amount_received_cents,change_cents) VALUES(?,?,?,'CASH',100,100,0)",[sale.insertId,user.id,randomBytes(24).toString('hex')]);
  const tables=['roles','role_permissions','branches','products','inventory','inventory_movements','sales','sale_items','cashier_payments'];
  const snapshot=async()=>Promise.all(tables.map(async table=>(await admin.query(`SELECT * FROM ${table}`))[0]));
  const prior=await snapshot();
  const [[identity]]=await admin.execute('SELECT id,role_id,branch_id,is_active,email,full_name FROM users WHERE id=?',[user.id]);
  assert.equal((await initializeLegacyAccount(admin,input)).changed,false);
  assert.equal((await admin.execute('SELECT password_hash FROM users WHERE id=?',[user.id]))[0][0].password_hash,null);
  assert.equal((await initializeLegacyAccount(admin,input,{apply:true})).initialized,true);
  assert.deepEqual(await snapshot(),prior);
  assert.deepEqual((await admin.execute('SELECT id,role_id,branch_id,is_active,email,full_name FROM users WHERE id=?',[user.id]))[0][0],identity);
  assert.equal((await call('auth/me',undefined,user.token,'GET')).status,401);
  assert.equal((await login(user,next)).status,200);
  await assert.rejects(initializeLegacyAccount(admin,input,{apply:true}),{code:'LEGACY_TARGET_CHANGED_OR_INELIGIBLE'});
  const [[audit]]=await admin.execute("SELECT new_value FROM administration_changes WHERE user_id=? AND action='USER_PASSWORD'",[user.id]);
  const value=typeof audit.new_value==='string'?JSON.parse(audit.new_value):audit.new_value;
  assert.equal(value.legacy_initialization,true);assert.equal(value.authorization_ref,input.authorization_ref);
  assert.ok(!JSON.stringify(value).includes(next));assert.ok(!JSON.stringify(value).includes(password));
});

test('exceptional initialization protects OWNER and rejects bad authority, missing identity and stale target', async () => {
  const user=await person('OWNER',true,false), input=legacyInput(user,'OWNER');
  await assert.rejects(initializeLegacyAccount(admin,input,{apply:true}),{code:'LEGACY_OWNER_WITNESS_REQUIRED'});
  const authorized={...input,owner_witness_ref:'SYNTHETIC-WITNESS-002'};
  await assert.rejects(initializeLegacyAccount(admin,{...authorized,identity_confirmed:false},{apply:true}),{code:'LEGACY_HUMAN_APPROVAL_REQUIRED'});
  await assert.rejects(initializeLegacyAccount(admin,{...authorized,actor_id:administrator.id},{apply:true}),{code:'LEGACY_ACTOR_FORBIDDEN'});
  await assert.rejects(initializeLegacyAccount(admin,{...authorized,current_password:'Incorrect synthetic phrase'},{apply:true}),{code:'LEGACY_REAUTHENTICATION_FAILED'});
  await assert.rejects(initializeLegacyAccount(admin,{...authorized,expected_branch_id:99},{apply:true}),{code:'LEGACY_TARGET_CHANGED_OR_INELIGIBLE'});
  await assert.rejects(initializeLegacyAccount(admin,{...authorized,expected_email:'other@example.invalid'},{apply:true}),{code:'LEGACY_TARGET_CHANGED_OR_INELIGIBLE'});
  assert.equal((await initializeLegacyAccount(admin,authorized,{apply:true})).initialized,true);
  assert.equal((await issue(user)).status,403,'Ordinary recovery must still exclude OWNER');
});

test('exceptional initialization rolls back credential, audit and revocation together and serializes retries', async () => {
  const user=await person('SALES',true,false), input=legacyInput(user);
  await admin.query(`CREATE TRIGGER legacy_init_fail BEFORE INSERT ON administration_changes FOR EACH ROW SET NEW.new_value=IF(NEW.user_id=${user.id},NULL,NEW.new_value)`);
  try {await assert.rejects(initializeLegacyAccount(admin,input,{apply:true}));}
  finally {await admin.query('DROP TRIGGER legacy_init_fail');}
  assert.equal((await admin.execute('SELECT password_hash FROM users WHERE id=?',[user.id]))[0][0].password_hash,null);
  assert.equal((await call('auth/me',undefined,user.token,'GET')).status,200);
  assert.equal((await admin.execute('SELECT COUNT(*) n FROM administration_changes WHERE user_id=?',[user.id]))[0][0].n,0);
  const other=await mysql.createConnection({host:'127.0.0.1',port:43391,user:'root',password:maintenancePassword,database:'vivero',timezone:'Z'});
  try {
    const results=await Promise.allSettled([initializeLegacyAccount(admin,input,{apply:true}),initializeLegacyAccount(other,input,{apply:true})]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.find(r=>r.status==='rejected').reason.code,'LEGACY_TARGET_CHANGED_OR_INELIGIBLE');
  } finally {await other.end();}
});

test('invitation expiry, resend, audit rollback and assigned-account protection remain enforced', async () => {
  async function invite() {
    const email = `invite-${randomBytes(8).toString('hex')}@example.invalid`;
    const input = { email, name: 'Invitación sintética' };
    assert.equal((await call('admin/staff/invitations', input, owner.token)).status, 200);
    const [[user]] = await admin.execute('SELECT id FROM users WHERE email=?', [email]);
    return { ...user, input, token: messages.at(-1).token };
  }
  const expired = await invite();
  await admin.execute('UPDATE account_links SET expires_at=DATE_SUB(UTC_TIMESTAMP(6),INTERVAL 1 SECOND) WHERE user_id=?', [expired.id]);
  assert.equal((await call('auth/password', { token: expired.token, password: next })).status, 400);
  assert.equal((await call('admin/staff/invitations', expired.input, owner.token)).status, 200);
  const latest = messages.at(-1).token;
  assert.equal((await call('auth/password', { token: expired.token, password: next })).status, 400);
  await admin.query(`CREATE TRIGGER invitation_audit_fail BEFORE INSERT ON administration_changes FOR EACH ROW SET NEW.new_value=IF(NEW.user_id=${expired.id} AND NEW.action='USER_PASSWORD',NULL,NEW.new_value)`);
  try { assert.equal((await call('auth/password', { token: latest, password: next })).status, 503); }
  finally { await admin.query('DROP TRIGGER invitation_audit_fail'); }
  assert.equal((await admin.execute('SELECT password_hash FROM users WHERE id=?', [expired.id]))[0][0].password_hash, null);
  assert.equal((await call('auth/password', { token: latest, password: next })).status, 200);
  const assigned = await invite();
  await admin.execute("UPDATE users SET role_id=(SELECT id FROM roles WHERE name='ADMIN') WHERE id=?", [assigned.id]);
  assert.equal((await call('auth/password', { token: assigned.token, password: next })).status, 400);
  assert.equal((await admin.execute('SELECT password_hash FROM users WHERE id=?', [assigned.id]))[0][0].password_hash, null);
});
