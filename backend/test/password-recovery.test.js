import test from 'node:test';
import assert from 'node:assert/strict';
import { canRecover, generateRecoveryCode, normalizeRecoveryCode, recoveryInput, recoveryIssueInput } from '../src/auth/password-recovery.js';

test('recovery uses 60-bit cryptographic codes and strict bounded inputs', () => {
  const codes = Array.from({ length: 1000 }, generateRecoveryCode);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.every(code => /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/.test(code)));
  assert.equal(normalizeRecoveryCode('abcd-efgh jkmn'), 'ABCDEFGHJKMN');
  const input = { email: ' DEMO@example.invalid ', code: codes[0], new_password: '  Synthetic new password 2026  ' };
  assert.equal(recoveryInput(input).password, input.new_password);
  assert.equal(recoveryInput(input).email, 'demo@example.invalid');
  for (const change of [{ user_id: 1 }, { new_password: 'short' }, { code: 'x'.repeat(33) }, { code: null }, { new_password: 'x'.repeat(129) }]) assert.throws(() => recoveryInput({ ...input, ...change }));
  assert.throws(() => recoveryIssueInput({ current_password: 'test', identity_confirmed: false }));
  assert.equal(recoveryIssueInput({ current_password: ' test ', identity_confirmed: true }), ' test ');
});

test('recovery hierarchy protects owners, peers, self, and inactive/uninitialized users', () => {
  const actor = { id: 1, role_name: 'ADMIN' }, user = { id: 2, role_name: 'SALES', is_active: 1, password_hash: 'synthetic' };
  assert.ok(canRecover(actor, user));
  for (const change of [{ id: 1 }, { role_name: 'OWNER' }, { role_name: 'ADMIN' }, { is_active: 0 }, { password_hash: null }]) assert.ok(!canRecover(actor, { ...user, ...change }));
  assert.ok(canRecover({ ...actor, role_name: 'OWNER' }, { ...user, role_name: 'ADMIN' }));
  assert.ok(!canRecover({ ...actor, role_name: 'MANAGER' }, user));
});
