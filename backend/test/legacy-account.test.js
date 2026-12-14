import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyAccountInput } from '../scripts/initialize-legacy-account.js';

const review={actor_id:1,target_id:9,expected_role:'SALES',expected_branch_id:2,expected_email:'legacy@example.invalid'};
test('legacy initialization separates review from explicit human-authorized apply and never generates a password',()=>{
  assert.deepEqual(legacyAccountInput(review),review);
  assert.throws(()=>legacyAccountInput(review,true),{code:'LEGACY_HUMAN_APPROVAL_REQUIRED'});
  const apply={...review,identity_confirmed:true,authorization_ref:'SYNTHETIC-APPROVAL',current_password:'Synthetic original phrase',new_password:'Synthetic worker chosen phrase',confirm_password:'Synthetic worker chosen phrase'};
  assert.equal(legacyAccountInput(apply,true).new_password,apply.new_password);
  assert.throws(()=>legacyAccountInput({...apply,new_password:'short',confirm_password:'short'},true),{status:400});
  assert.throws(()=>legacyAccountInput({...apply,confirm_password:'Different synthetic phrase'},true),{code:'LEGACY_INPUT_INVALID'});
  for(const field of ['role_id','branch_id','is_active','password_hash'])assert.throws(()=>legacyAccountInput({...apply,[field]:1},true));
  assert.throws(()=>legacyAccountInput({...apply,target_id:apply.actor_id},true));
  assert.throws(()=>legacyAccountInput({...apply,authorization_ref:'PENDING'},true));
  assert.throws(()=>legacyAccountInput({...apply,expected_role:'OWNER'},true),{code:'LEGACY_OWNER_WITNESS_REQUIRED'});
  assert.throws(()=>legacyAccountInput({...apply,expected_role:'OWNER',owner_witness_ref:apply.authorization_ref},true));
  assert.equal(legacyAccountInput({...apply,expected_role:'OWNER',owner_witness_ref:'SYNTHETIC-WITNESS'},true).expected_role,'OWNER');
});
