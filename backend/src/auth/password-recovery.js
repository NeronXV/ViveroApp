import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { ApiError, positiveId } from '../catalog.js';
import { hashPassword, normalizeEmail, validateCredentials, verifyPassword } from './password.js';
import { transaction } from './service.js';

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const generateRecoveryCode = () => Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('');
export const normalizeRecoveryCode = value => value.toUpperCase().replace(/[ -]/g, '');
const required = ['MANAGE_USERS', 'ASSIGN_ROLES'];
const options = { administration: true, readCommitted: true };
const invalid = () => new ApiError(400, 'RECOVERY_INVALID');
function exact(input, keys) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).sort().join(',') !== [...keys].sort().join(',')) throw new ApiError(400, 'INVALID_INPUT');
}
export function recoveryInput(input) {
  exact(input, ['email', 'code', 'new_password']);
  const email = normalizeEmail(input.email);
  if (typeof input.code !== 'string' || input.code.length < 1 || input.code.length > 32) throw invalid();
  const password = validateCredentials({ email, password: input.new_password }, true).password;
  if (password.startsWith('replace-with-')) throw new ApiError(400, 'INVALID_INPUT');
  return { email, code: normalizeRecoveryCode(input.code), password };
}
export function recoveryIssueInput(input) {
  exact(input, ['current_password', 'identity_confirmed']);
  if (input.identity_confirmed !== true) throw new ApiError(400, 'IDENTITY_CONFIRMATION_REQUIRED');
  return validateCredentials({ email: 'validation@example.invalid', password: input.current_password }).password;
}
export function canRecover(actor, target) {
  return actor && target && Boolean(target.is_active) && Boolean(target.password_hash) &&
    actor.id !== target.id && ['ADMIN', 'OWNER'].includes(actor.role_name) && target.role_name !== 'OWNER' &&
    (target.role_name !== 'ADMIN' || actor.role_name === 'OWNER');
}

export function createPasswordRecovery(db, auth, key) {
  const secret = typeof key === 'string' && /^[a-f0-9]{64}$/.test(key) ? Buffer.from(key, 'hex') : null;
  let working = 0;
  const configured = () => { if (!secret) throw new ApiError(503, 'RECOVERY_UNAVAILABLE'); };
  const mac = value => createHmac('sha256', secret).update(value).digest();
  const codeMac = (id, code) => mac(`password-reset:v1:${id}:${code}`);
  async function event(connection, name, actor = null, user = null, identity = null) {
    await connection.execute('INSERT INTO auth_recovery_events(actor_id,user_id,event,identity_mac) VALUES(?,?,?,?)', [actor, user, name, identity]);
  }
  // Same durable counter storage as login, with independent keyed namespaces.
  async function budget(connection, entries) {
    for (const [name, limit] of entries) {
      const digest = mac(`recovery-budget:v1:${name}`);
      await connection.execute(`INSERT INTO auth_login_limits(key_hash,attempts,reset_at)
        VALUES(?,1,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 15 MINUTE)) ON DUPLICATE KEY UPDATE
        attempts=IF(reset_at<=UTC_TIMESTAMP(6),1,LEAST(attempts+1,65535)),
        reset_at=IF(reset_at<=UTC_TIMESTAMP(6),DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 15 MINUTE),reset_at)`, [digest]);
      const [[row]] = await connection.execute('SELECT attempts FROM auth_login_limits WHERE key_hash=?', [digest]);
      if (row.attempts > limit) return true;
    }
    return false;
  }
  async function target(connection, id, email = false) {
    const [[row]] = await connection.execute(`SELECT u.id,u.is_active,u.password_hash,r.name AS role_name
      FROM users u LEFT JOIN roles r ON r.id=u.role_id WHERE u.${email ? 'email' : 'id'}=? FOR UPDATE`, [id]);
    return row;
  }
  async function issuerAllowed(connection, code, user) {
    const actor = await target(connection, code.issued_by);
    if (!actor?.is_active || !canRecover(actor, user)) return false;
    const [permissions] = await connection.execute(`SELECT p.name FROM users u JOIN role_permissions rp ON rp.role_id=u.role_id
      JOIN permissions p ON p.id=rp.permission_id WHERE u.id=? LOCK IN SHARE MODE`, [actor.id]);
    return required.every(name => permissions.some(p => p.name === name));
  }
  return {
    async issue(request, rawId, input, address) {
      const password = recoveryIssueInput(input), id = positiveId(rawId);
      // Authenticate before checking private configuration or spending any KDF work.
      const actorId = await auth.withAccess(request, required, (_connection, context) => {
        if (!['ADMIN', 'OWNER'].includes(context.role?.name)) throw new ApiError(403, 'RECOVERY_FORBIDDEN');
        return context.user.id;
      }, options);
      configured();
      const limited = await transaction(db, async connection => {
        const limited = await budget(connection, [[`issue-peer:${address}`, 60], [`issue-actor:${actorId}`, 10], [`issue-user:${id}`, 3]]);
        if (limited) await event(connection, 'RATE_LIMITED', actorId);
        return limited;
      });
      if (limited || working >= 2) throw new ApiError(429, 'RECOVERY_RATE_LIMITED');
      working++;
      try {
        const result = await auth.withAccess(request, required, async (connection, context) => {
          const expected = request.headers['x-expected-actor-id'];
          if (context.user.id !== actorId || (expected !== undefined && positiveId(expected) !== actorId)) throw new ApiError(403, 'IDENTITY_CHANGED');
          const actor = await target(connection, actorId), user = await target(connection, id);
          if (!canRecover(actor, user)) { await event(connection, 'ISSUE_DENIED', actorId, user?.id ?? null); return { denied: true }; }
          if (!await verifyPassword(password, actor.password_hash)) { await event(connection, 'ISSUE_DENIED', actorId, id); return { incorrect: true }; }
          const code = generateRecoveryCode();
          const [[previous]] = await connection.execute('SELECT id FROM auth_password_reset_codes WHERE user_id=? FOR UPDATE', [id]);
          await connection.execute(`INSERT INTO auth_password_reset_codes(user_id,issued_by,code_mac,expires_at)
            VALUES(?,?,?,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 5 MINUTE)) ON DUPLICATE KEY UPDATE
            issued_by=VALUES(issued_by),code_mac=VALUES(code_mac),attempts=0,created_at=UTC_TIMESTAMP(6),
            expires_at=VALUES(expires_at),consumed_at=NULL,revoked_at=NULL`, [id, actorId, codeMac(id, code)]);
          await event(connection, previous ? 'REPLACED' : 'ISSUED', actorId, id);
          const [[dates]] = await connection.execute("SELECT DATE_FORMAT(expires_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS expires_at FROM auth_password_reset_codes WHERE user_id=?", [id]);
          return { schema_version: 1, code, expires_at: dates.expires_at, expires_in: 300 };
        }, options);
        if (result.denied) throw new ApiError(403, 'RECOVERY_FORBIDDEN');
        if (result.incorrect) throw new ApiError(403, 'CURRENT_PASSWORD_INCORRECT');
        return result;
      } finally { working--; }
    },
    async complete(input, address) {
      const value = recoveryInput(input);
      configured();
      const identity = mac(`recovery-identity:v1:${value.email}`);
      const limited = await transaction(db, async connection => {
        const limited = await budget(connection, [[`complete-peer:${address}`, 60], [`complete-user:${value.email}`, 10]]);
        if (limited) await event(connection, 'RATE_LIMITED', null, null, identity);
        return limited;
      });
      if (limited || working >= 2) throw new ApiError(429, 'RECOVERY_RATE_LIMITED');
      working++;
      try {
        // All administration takes this lock before user locks. Failed attempts
        // return an outcome so their counter/audit COMMIT before the HTTP error.
        const success = await transaction(db, async connection => {
          const user = await target(connection, value.email, true);
          const [[code]] = await connection.execute(`SELECT *,expires_at>UTC_TIMESTAMP(6) AS live
            FROM auth_password_reset_codes WHERE user_id=? FOR UPDATE`, [user?.id ?? 0]);
          const supplied = codeMac(user?.id ?? 0, value.code);
          const equal = timingSafeEqual(supplied, code?.code_mac ?? Buffer.alloc(32));
          const live = code && code.live && !code.revoked_at && !code.consumed_at && code.attempts < 5;
          // Do not expose a pending code through extra issuer lookups unless
          // the caller already proves possession of that code.
          const allowed = live && equal && await issuerAllowed(connection, code, user);
          if (!live || !equal || !allowed) {
            await connection.execute('UPDATE auth_password_reset_codes SET attempts=attempts+1 WHERE id=? AND attempts<5', [live ? code.id : 0]);
            await event(connection, live && code.attempts === 4 ? 'EXHAUSTED' : 'REJECTED', null, user?.id ?? null, identity);
            return false;
          }
          const passwordHash = await hashPassword(value.password);
          // Recheck expiration after expensive hashing; no password write on expiry.
          const [consumed] = await connection.execute(`UPDATE auth_password_reset_codes SET consumed_at=UTC_TIMESTAMP(6)
            WHERE id=? AND expires_at>UTC_TIMESTAMP(6) AND revoked_at IS NULL AND consumed_at IS NULL AND attempts<5`, [code.id]);
          if (consumed.affectedRows !== 1) { await event(connection, 'REJECTED', null, user.id, identity); return false; }
          await connection.execute('UPDATE users SET password_hash=?,updated_at=UTC_TIMESTAMP(6) WHERE id=?', [passwordHash, user.id]);
          await connection.execute("INSERT INTO administration_changes(actor_id,user_id,action,new_value) VALUES(?,?,'USER_PASSWORD',?)",
            [user.id, user.id, JSON.stringify({ recovery: 'in_person', issued_by: code.issued_by, sessions_revoked: true })]);
          await event(connection, 'COMPLETED', user.id, user.id);
          return true;
        }, options);
        if (!success) throw invalid();
        return { schema_version: 1, password_changed: true, sessions_revoked: true };
      } finally { working--; }
    },
  };
}
