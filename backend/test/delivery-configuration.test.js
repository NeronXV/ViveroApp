import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { checkDeliveryConfiguration } from '../scripts/check-delivery-configuration.js';

test('delivery preflight validates requirements offline and never returns a secret',()=>{
  const env={PASSWORD_RECOVERY_KEY:randomBytes(32).toString('hex'),WEB_ORIGIN:'https://example.invalid',
    RESEND_API_KEY:'synthetic-provider-key-never-real',ACCOUNT_MAIL_FROM:'Ensayo <synthetic@example.invalid>'};
  assert.equal(checkDeliveryConfiguration(env).ready,true);
  for(const secret of [env.PASSWORD_RECOVERY_KEY,env.RESEND_API_KEY])assert.ok(!JSON.stringify(checkDeliveryConfiguration(env)).includes(secret));
  for(const [key,value] of [['PASSWORD_RECOVERY_KEY','missing'],['WEB_ORIGIN','http://127.0.0.1:3000'],['RESEND_API_KEY',''],
    ['RESEND_API_KEY','replace-with-a-provider-key'],['ACCOUNT_MAIL_FROM','bad\r\nheader']]){
    const result=checkDeliveryConfiguration({...env,[key]:value});assert.equal(result.ready,false);assert.equal(result.provider_contacted,false);
  }
  assert.equal(checkDeliveryConfiguration({}).ready,false);
});
