// Starts only fresh synthetic MariaDB instances and a loopback API. No .env.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { createApp } from '../src/app.js';
import { createImageStore } from '../src/images.js';
import { hashPassword } from '../src/auth/password.js';
import { migrationAndRestore } from '../test/helpers/release-rehearsal.js';

const root=resolve(import.meta.dirname,'../..');
const args=process.argv.slice(2);
const migrationOnly=args[2]==='--migration-only';
if(args.length!==(migrationOnly?3:2)||args[0]!=='--mariadb-bin')throw new Error('Use --mariadb-bin with the existing MariaDB 11.4 binaries');
const bin=resolve(args[1]);
const run='release-contract-'+randomUUID().replaceAll('-','');
const directory=resolve(root,'tmp',run);
const password='Synthetic-'+randomBytes(24).toString('hex');
const runtimePassword='Synthetic-'+randomBytes(24).toString('hex');
const recoveryKey=randomBytes(32).toString('hex');
const summary={scope:'release-native-synthetic',run,remote_operations:false,suites:[]};
const processes=[];let admin,pool,server;
async function free(port){
  const probe=createServer();await new Promise((ok,no)=>probe.once('error',no).listen(port,'127.0.0.1',ok));
  await new Promise(ok=>probe.close(ok));
}
async function command(file,args,{env={},input,output,stdoutOnly=false,cwd=resolve(root,'backend')}={}){
  return new Promise((ok,no)=>{
    const p=spawn(file,args,{cwd,env:{...process.env,...env},windowsHide:true,stdio:['pipe','pipe','pipe']});
    let stdout='',stderr='';p.stdout.on('data',b=>stdout+=b);p.stderr.on('data',b=>stderr+=b);
    p.on('error',no);p.stdin.on('error',()=>{});p.stdin.end(input);
    p.on('close',async code=>{
      try {if(output)await writeFile(output,stdout+(stdoutOnly?'':stderr),{mode:0o600});ok({code,stdout,stderr});}catch(e){no(e);}
    });
  });
}
async function database(port,name){
  await free(port);
  const dir=join(directory,name);await mkdir(dir);
  const init=await command(join(bin,'mysql_install_db.exe'),['--datadir='+join(dir,'data'),'--password='+password,'--port='+port],{output:join(dir,'initialization.private.log')});
  if(init.code!==0)throw new Error('SYNTHETIC_DATABASE_INITIALIZATION_FAILED');
  const process=spawn(join(bin,'mariadbd.exe'),['--no-defaults','--datadir='+join(dir,'data'),'--port='+port,'--bind-address=127.0.0.1','--skip-name-resolve','--log-error='+join(dir,'database.private.log')],{windowsHide:true,stdio:'ignore'});
  processes.push({process,port});
  for(let n=0;n<80;n++){
    if(process.exitCode!==null)throw new Error('SYNTHETIC_DATABASE_EXITED');
    try {return await mysql.createConnection({host:'127.0.0.1',port,user:'root',password,multipleStatements:true,timezone:'Z'});}
    catch {await new Promise(ok=>setTimeout(ok,250));}
  }
  throw new Error('SYNTHETIC_DATABASE_START_TIMEOUT');
}
async function initialize(connection,production=false,through='999'){
  summary.phase='initialize-empty-schema';
  const [[row]]=await connection.query("SELECT COUNT(*) n FROM information_schema.schemata WHERE schema_name='vivero'");
  if(Number(row.n)!==0)throw new Error('REFUSE_EXISTING_DATABASE');
  await connection.query("SET GLOBAL time_zone='+00:00'; CREATE DATABASE vivero CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE vivero;");
  summary.phase='create-runtime-user';
  await connection.query("CREATE USER 'catalog_api'@'%' IDENTIFIED BY ?",[runtimePassword]);
  for(const file of ['schema.sql',production?'seed-production.sql':'seed.sql','grants.sql']){summary.phase=file;await connection.query(await readFile(join(root,'database/mysql',file),'utf8'));}
  for(const file of (await readdir(join(root,'database/mysql/migrations'))).filter(f=>/^\d{3}_.*\.sql$/.test(f)&&f.slice(0,3)<=through).sort()){
    summary.phase=file;await connection.query(await readFile(join(root,'database/mysql/migrations',file),'utf8'));
  }
}
async function suite(name,files,env={}){
  const result=await command(process.execPath,files,{env,output:join(directory,name+'.private.log')});
  const count=key=>Number(result.stdout.match(new RegExp('^# '+key+' (\\d+)','m'))?.[1]??0);
  const item={name,exit:result.code,tests:count('tests'),passed:count('pass'),failed:count('fail'),skipped:count('skipped'),
    failures:[...result.stdout.matchAll(/^not ok \d+ - (.+)$/gm)].map(m=>m[1])};
  summary.suites.push(item);console.log(JSON.stringify(item));
  return result;
}
try {
  for(const port of [43392,43393,43394,43395,33003])await free(port);
  const version=await command(join(bin,'mariadbd.exe'),['--version']);
  if(version.code!==0||!version.stdout.includes('11.4.'))throw new Error('MARIADB_114_REQUIRED');
  await mkdir(directory,{mode:0o700});
  await writeFile(join(directory,'native-db.private.json'),JSON.stringify({scope:summary.scope,run,password,runtimePassword,recoveryKey}),{flag:'wx',mode:0o600});
  if(!migrationOnly){
  admin=await database(43392,'source');await initialize(admin);
  const imageDirectory=join(directory,'images');await mkdir(imageDirectory);
  pool=mysql.createPool({host:'127.0.0.1',port:43392,user:'catalog_api',password:runtimePassword,database:'vivero',timezone:'Z',supportBigNumbers:true,bigNumberStrings:true,connectionLimit:5});
  server=createApp({db:pool,imageStore:createImageStore(imageDirectory),recoveryKey});
  await new Promise(ok=>server.listen(33003,'127.0.0.1',ok));
  const pkg=JSON.parse(await readFile(join(root,'backend/package.json'),'utf8'));
  const files=pkg.scripts['test:integration'].split(' ').filter(p=>/^test\/[a-z-]+\.test\.js$/.test(p));
  summary.source_tests=await Promise.all(files.map(async file=>({file,sha256:createHash('sha256').update(await readFile(join(root,'backend',file))).digest('hex')})));
  const env={TEST_SCOPE:summary.scope,RELEASE_TEST_RUN:run,DB_HOST:'127.0.0.1',DB_PORT:'43392',DB_NAME:'vivero',DB_USER:'root',DB_PASSWORD:password,
    CATALOG_DB_PASSWORD:runtimePassword,API_URL:'http://127.0.0.1:33003',RESEND_API_KEY:'',ACCOUNT_MAIL_FROM:''};
  await suite('integration',['--import',pathToFileURL(join(root,'backend/test/helpers/native-integration-transport.js')).href,'--test','--test-concurrency=1','--test-timeout=120000','--test-force-exit','--test-reporter=tap',...files],env);
  summary.phase='web-http-fixture';
  const [branch]=await admin.query("INSERT INTO branches(code,name) VALUES('SYNTHETIC-WEB-HTTP','Sucursal sintética HTTP')");
  const webPassword='Synthetic Web HTTP chosen phrase 2026';
  const [person]=await admin.execute("INSERT INTO users(email,full_name,password_hash,role_id,branch_id,is_active) VALUES('web-http@example.invalid','Persona sintética HTTP',?,(SELECT id FROM roles WHERE name='OWNER'),?,1)",[await hashPassword(webPassword),branch.insertId]);
  await admin.execute('UPDATE branches SET inventory_enabled=1,inventory_activated_at=UTC_TIMESTAMP(6),inventory_activated_by=? WHERE id=?',[person.insertId,branch.insertId]);
  const code=('SYNTHETIC-WEB-'+run.slice(-8)).toUpperCase();
  const [product]=await admin.execute("INSERT INTO products(internal_code,common_name,category_id,price_cents,preparation_mode) VALUES(?,'Planta sintética HTTP',1,500,'LEGACY')",[code]);
  await admin.execute('INSERT INTO inventory(branch_id,product_id,quantity) VALUES(?,?,0)',[branch.insertId,product.insertId]);
  await admin.execute("INSERT INTO inventory_movements(branch_id,product_id,movement_type,quantity,created_by,idempotency_hash) VALUES(?,?,'RECEPTION',20,?,?)",[branch.insertId,product.insertId,person.insertId,randomBytes(32)]);
  const webFixture=join(directory,'web-http.private.json'),webReport=join(directory,'web-http-results.private.json');
  await writeFile(webFixture,JSON.stringify({email:'web-http@example.invalid',password:webPassword,userId:person.insertId,branchId:branch.insertId,productId:product.insertId,code}),{flag:'wx',mode:0o600});
  const webRoot=resolve(root,'../ViveroWeb');
  const web=await command(process.execPath,[join(webRoot,'node_modules/vitest/vitest.mjs'),'run','tests/backend-workflow-http.test.ts','--exclude','**/artifacts/**','--reporter=json','--outputFile='+webReport],
    {cwd:webRoot,env:{VIVERO_WEB_HTTP_FIXTURE:webFixture,VIVERO_WEB_HTTP_ORIGIN:'http://127.0.0.1:33003'},output:join(directory,'web-http.private.log')});
  const report=JSON.parse(await readFile(webReport,'utf8'));
  summary.suites.push({name:'web-http-real-api',exit:web.code,tests:report.numTotalTests,passed:report.numPassedTests,failed:report.numFailedTests,skipped:report.numPendingTests});
  console.log(JSON.stringify(summary.suites.at(-1)));
  await new Promise(ok=>server.close(ok));server=null;await pool.end();pool=null;await admin.end();admin=null;
  }
  summary.phase='synthetic-upgrade-and-real-restore';
  await migrationAndRestore({root,directory,bin,database,initialize,command,password,runtimePassword,summary});
  summary.environment_ready=true;
} catch(error) {
  summary.failure=/^[A-Z0-9_]+$/.test(error?.message??'')?error.message:'LOCAL_REHEARSAL_FAILED';
  if(/^[A-Z0-9_]+$/.test(error?.code??''))summary.error_code=error.code;
  summary.constraint=error?.sqlMessage?.match(/CONSTRAINT `([a-z0-9_]+)`/)?.[1];
  if(error?.code==='ERR_ASSERTION')summary.assertion={message:error.message.split('\n')[0],location:error.stack?.split('\n').find(line=>line.includes('release-rehearsal.js:'))?.trim()};
  console.error(JSON.stringify({failure:summary.failure,phase:summary.phase,error_code:summary.error_code,constraint:summary.constraint,assertion:summary.assertion}));process.exitCode=1;
} finally {
  if(server)await new Promise(ok=>server.close(ok));
  if(pool)await pool.end();if(admin)await admin.end();
  for(const item of processes.reverse()){
    await command(join(bin,'mariadb-admin.exe'),['--no-defaults','--host=127.0.0.1','--port='+item.port,'--user=root','shutdown'],{env:{MYSQL_PWD:password}}).catch(()=>{});
    if(item.process.exitCode===null){item.process.kill();await new Promise(ok=>item.process.once('close',ok));}
  }
  summary.servers_stopped=true;
  if(summary.suites.some(s=>s.exit!==0))process.exitCode=1;
  await mkdir(directory,{recursive:true});await writeFile(join(directory,'results.json'),JSON.stringify(summary,null,2));
  console.log('Synthetic run retained: '+directory+'; owned servers stopped.');
}
