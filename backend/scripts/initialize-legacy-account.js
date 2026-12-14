// Exceptional maintenance procedure, never imported by the HTTP application.
// Default is read-only review. Passwords enter only through a private input file.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openAdminDb } from './admin-db.js';
import { ApiError, positiveId } from '../src/catalog.js';
import { normalizeEmail, validateCredentials, hashPassword, verifyPassword } from '../src/auth/password.js';

const deny = code => { throw new ApiError(409, code); };
const roles = ['OWNER', 'ADMIN', 'MANAGER', 'INVENTORY', 'SALES', 'CASHIER'];
const reference = value => typeof value === 'string' && /^[A-Z0-9][A-Z0-9._/-]{2,79}$/.test(value);
export function legacyAccountInput(value, apply = false) {
  const required = ['actor_id','target_id','expected_role','expected_branch_id','expected_email'];
  const optional = ['authorization_ref','identity_confirmed','owner_witness_ref','current_password','new_password','confirm_password'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || required.some(k => !Object.hasOwn(value,k))
      || Object.keys(value).some(k => ![...required,...optional].includes(k))) deny('LEGACY_INPUT_INVALID');
  const input = { ...value, actor_id:positiveId(value.actor_id), target_id:positiveId(value.target_id),
    expected_branch_id:positiveId(value.expected_branch_id), expected_email:normalizeEmail(value.expected_email) };
  if (!roles.includes(input.expected_role) || input.actor_id === input.target_id) deny('LEGACY_INPUT_INVALID');
  if (input.owner_witness_ref !== undefined && !reference(input.owner_witness_ref)) deny('LEGACY_INPUT_INVALID');
  if (apply) {
    if (input.identity_confirmed !== true || !reference(input.authorization_ref) || input.authorization_ref === 'PENDING') deny('LEGACY_HUMAN_APPROVAL_REQUIRED');
    validateCredentials({email:input.expected_email,password:input.current_password});
    validateCredentials({email:input.expected_email,password:input.new_password},true);
    if (input.new_password !== input.confirm_password || input.new_password.startsWith('replace-with-')) deny('LEGACY_INPUT_INVALID');
    if (input.expected_role === 'OWNER' && (!input.owner_witness_ref || input.owner_witness_ref === input.authorization_ref)) deny('LEGACY_OWNER_WITNESS_REQUIRED');
  }
  return input;
}

export async function initializeLegacyAccount(connection, value, { apply = false } = {}) {
  const input = legacyAccountInput(value,apply);
  const [[lock]] = await connection.execute("SELECT GET_LOCK('vivero_staff_branch_admin',5) AS acquired");
  if (lock.acquired !== 1) deny('ADMINISTRATION_BUSY');
  try {
    await connection.beginTransaction();
    const read = async id => (await connection.execute(`SELECT u.id,u.email,u.is_active,u.password_hash,u.branch_id,
      r.name AS role_name,b.is_active AS branch_active FROM users u
      LEFT JOIN roles r ON r.id=u.role_id LEFT JOIN branches b ON b.id=u.branch_id WHERE u.id=? FOR UPDATE`,[id]))[0][0];
    const actor = await read(input.actor_id), target = await read(input.target_id);
    if (!actor?.is_active || !actor.branch_active || actor.role_name !== 'OWNER' || !actor.password_hash) deny('LEGACY_ACTOR_FORBIDDEN');
    const [permissions] = await connection.execute(`SELECT p.name FROM users u JOIN role_permissions rp ON rp.role_id=u.role_id
      JOIN permissions p ON p.id=rp.permission_id WHERE u.id=? LOCK IN SHARE MODE`,[actor.id]);
    if (!['MANAGE_USERS','ASSIGN_ROLES'].every(name => permissions.some(p => p.name===name))) deny('LEGACY_ACTOR_FORBIDDEN');
    if (!target?.is_active || !target.branch_active || target.password_hash !== null || !target.role_name
        || target.role_name !== input.expected_role || target.branch_id !== input.expected_branch_id || target.email !== input.expected_email) deny('LEGACY_TARGET_CHANGED_OR_INELIGIBLE');
    if (!apply) {
      await connection.rollback();
      return {mode:'review',user_id:target.id,eligible:true,owner_witness_required:target.role_name==='OWNER',changed:false};
    }
    if (!await verifyPassword(input.current_password,actor.password_hash)) deny('LEGACY_REAUTHENTICATION_FAILED');
    const passwordHash = await hashPassword(input.new_password);
    const [updated] = await connection.execute('UPDATE users SET password_hash=?,updated_at=UTC_TIMESTAMP(6) WHERE id=? AND password_hash IS NULL',[passwordHash,target.id]);
    if (updated.affectedRows !== 1) deny('LEGACY_TARGET_CHANGED_OR_INELIGIBLE');
    await connection.execute("INSERT INTO administration_changes(actor_id,user_id,action,new_value) VALUES(?,?,'USER_PASSWORD',?)",
      [actor.id,target.id,JSON.stringify({legacy_initialization:true,authorization_ref:input.authorization_ref,identity_confirmed:true,
        ...(target.role_name==='OWNER'?{owner_witness_ref:input.owner_witness_ref}:{}),sessions_revoked:true})]);
    await connection.commit();
    return {mode:'apply',user_id:target.id,initialized:true,sessions_revoked:true};
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.execute("SELECT RELEASE_LOCK('vivero_staff_branch_admin')");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let connection;
  try {
    const args = process.argv.slice(2), apply = args.includes('--apply');
    const remaining = args.filter(arg => arg !== '--apply');
    if (args.filter(arg=>arg==='--apply').length>1 || remaining.length!==2 || remaining[0]!=='--input-file') deny('LEGACY_ARGUMENTS_INVALID');
    const input = JSON.parse((await readFile(resolve(remaining[1]),'utf8')).replace(/^\uFEFF/,''));
    legacyAccountInput(input,apply);
    connection = await openAdminDb();
    console.log(JSON.stringify(await initializeLegacyAccount(connection,input,{apply})));
  } catch (error) {
    console.error(/^LEGACY_[A-Z_]+$|^ADMINISTRATION_BUSY$/.test(error?.code ?? '') ? error.code : 'LEGACY_INITIALIZATION_FAILED');
    process.exitCode=1;
  } finally { await connection?.end(); }
}
