// Transport-only adapter for the existing Compose assertions. Never production.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname,'../../..');
const run = process.env.RELEASE_TEST_RUN;
if (process.env.TEST_SCOPE!=='release-native-synthetic' || !/^release-contract-[a-f0-9]{32}$/.test(run ?? '')
    || process.env.DB_HOST!=='127.0.0.1' || process.env.DB_PORT!=='43392'
    || process.env.API_URL!=='http://127.0.0.1:33003' || process.env.DB_NAME!=='vivero') {
  throw new Error('Fresh dedicated loopback-only release test environment required');
}
const marker = JSON.parse(readFileSync(resolve(root,'tmp',run,'native-db.private.json'),'utf8'));
if (marker.scope!=='release-native-synthetic' || marker.run!==run || marker.password!==process.env.DB_PASSWORD) {
  throw new Error('Synthetic run ownership mismatch');
}
const pkg = JSON.parse(readFileSync(resolve(root,'backend/package.json'),'utf8'));
const files = pkg.scripts['test:integration'].split(' ').filter(p=>/^test\/[a-z-]+\.test\.js$/.test(p));
const allowed = new Set(files.map(p=>pathToFileURL(resolve(root,'backend',p)).href));
registerHooks({
  load(url,context,next) {
    const result=next(url,context);
    if(!allowed.has(url))return result;
    const source=typeof result.source==='string'?result.source:Buffer.from(result.source).toString('utf8');
    // Only literal Compose DNS/port coordinates change. No test assertion,
    // business payload, production source or authorization rule is rewritten.
    return {...result,source:source
      .replaceAll("'http://api:3001'","'http://127.0.0.1:33003'")
      .replace(/process\.env\.DB_HOST\s*!==\s*'db'/g,"process.env.DB_HOST !== '127.0.0.1'")
      .replace(/\bhost:\s*'db'/g,"host:'127.0.0.1',port:43392")};
  },
});
