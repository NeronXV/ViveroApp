// Offline preflight. Never prints values or contacts a provider/database.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { browserOrigin } from '../src/browser-origin.js';
import { createAccountMailer } from '../src/auth/mail.js';

export function checkDeliveryConfiguration(env) {
  const blockers=[];
  const recoveryKeyValid=typeof env.PASSWORD_RECOVERY_KEY==='string'&&/^[a-f0-9]{64}$/.test(env.PASSWORD_RECOVERY_KEY);
  if(!recoveryKeyValid)blockers.push('PASSWORD_RECOVERY_KEY_REQUIRED_64_LOWER_HEX');
  let origin=null;
  try {origin=browserOrigin(env.WEB_ORIGIN,false);}catch { /* Report only a code, never input. */ }
  if(!origin)blockers.push('WEB_ORIGIN_HTTPS_REQUIRED');
  let mailConfigured=false;
  try {mailConfigured=Boolean(createAccountMailer({apiKey:env.RESEND_API_KEY,from:env.ACCOUNT_MAIL_FROM,origin}));}
  catch { /* Provider/placeholder/header details must not escape. */ }
  if(!mailConfigured)blockers.push('INVITATION_MAIL_CONFIGURATION_REQUIRED');
  return {ready:blockers.length===0,recovery_key_format_valid:recoveryKeyValid,https_origin_valid:Boolean(origin),
    invitation_mail_configured:mailConfigured,provider_contacted:false,blockers};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const result=checkDeliveryConfiguration(process.env);console.log(JSON.stringify(result));
  if(!result.ready)process.exitCode=1;
}
