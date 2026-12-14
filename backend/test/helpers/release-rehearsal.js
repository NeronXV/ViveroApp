// Real native SQL dump/import and tar files, with the official backup/restore
// guards. Docker command transport is replaced, never the SQL or assertions.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import mysql from 'mysql2/promise';
import sharp from 'sharp';
import { backup, verifyBackup } from '../../../infra/docker/backup.mjs';
import { restore } from '../../../infra/docker/restore.mjs';
import { hashPassword } from '../../src/auth/password.js';
import { sessionDigest } from '../../src/auth/service.js';
import { createApp } from '../../src/app.js';
import { createImageStore } from '../../src/images.js';

const hash=value=>createHash('sha256').update(value).digest('hex');
async function snapshot(db,definition){
  if(!definition){
    const [tables]=await db.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema='vivero' AND table_type='BASE TABLE' ORDER BY table_name");
    definition={};
    for(const {name} of tables){
      const [columns]=await db.execute("SELECT column_name AS name,column_key AS key_type FROM information_schema.columns WHERE table_schema='vivero' AND table_name=? ORDER BY ordinal_position",[name]);
      definition[name]={columns:columns.map(c=>c.name),order:columns.filter(c=>c.key_type==='PRI').map(c=>c.name)};
    }
  }
  const result={};
  for(const [table,shape] of Object.entries(definition)){
    const [rows]=await db.query(`SELECT ${shape.columns.map(c=>'`'+c+'`').join(',')} FROM \`${table}\` ORDER BY ${shape.order.length?shape.order.map(c=>'`'+c+'`').join(','):'1'}`);
    result[table]={...shape,rows:rows.length,sha256:hash(JSON.stringify(rows))};
  }
  return result;
}
async function grants(db){
  const [tables]=await db.query("SELECT table_name,privilege_type FROM information_schema.table_privileges WHERE table_schema='vivero' AND grantee LIKE '%catalog_api%' ORDER BY table_name,privilege_type");
  const [columns]=await db.query("SELECT table_name,column_name,privilege_type FROM information_schema.column_privileges WHERE table_schema='vivero' AND grantee LIKE '%catalog_api%' ORDER BY table_name,column_name,privilege_type");
  const [triggers]=await db.query("SELECT trigger_name,action_timing,event_manipulation,action_statement,definer FROM information_schema.triggers WHERE trigger_schema='vivero' ORDER BY trigger_name");
  return {grants_sha256:hash(JSON.stringify({tables,columns})),triggers_sha256:hash(JSON.stringify(triggers))};
}

export async function migrationAndRestore({root,directory,bin,database,initialize,command,password,runtimePassword,summary}){
  let source,target,fresh,runtime,api;
  const evidence={synthetic:true,transport:'native MariaDB/tar, official backup and restore functions',checks:[]};
  const sourceImages=join(directory,'migration-images'),restoredImages=join(directory,'restored-images'),finalImages=join(directory,'restored-042-images');
  const envFile=join(directory,'backup-adapter.env');
  const nextPassword='Synthetic worker chosen restore phrase 2026';
  const originalPassword='Synthetic original restore phrase 2026';
  try {
    source=await database(43393,'migration-source');await initialize(source,true,'040');
    for(const p of [sourceImages,restoredImages,finalImages])await mkdir(p);
    await writeFile(envFile,'# Synthetic native test adapter. No real credentials.\n',{flag:'wx',mode:0o600});
    await source.query("INSERT INTO branches(id,code,name) VALUES(1,'SYNTHETIC-ONE','Sucursal sintética uno'),(2,'SYNTHETIC-TWO','Sucursal sintética dos')");
    const credential=await hashPassword(originalPassword);
    for(const [id,role,initialized] of [[1,'OWNER',true],[2,'OWNER',false],[3,'SALES',false],[5,'SALES',false],[6,'OWNER',false],[7,'ADMIN',true]]){
      await source.execute('INSERT INTO users(id,email,full_name,password_hash,role_id,branch_id,is_active) VALUES(?,?,?,?,(SELECT id FROM roles WHERE name=?),?,1)',
        [id,`restore-${id}@example.invalid`,'Persona sintética',initialized?credential:null,role,id===7?2:1]);
    }
    await source.query('UPDATE branches SET inventory_enabled=1,inventory_activated_at=UTC_TIMESTAMP(6),inventory_activated_by=1 WHERE id=1');
    await source.query("INSERT INTO categories(id,name) VALUES(1,'Categoría sintética'); INSERT INTO products(id,internal_code,common_name,category_id,price_cents,preparation_mode) VALUES(1,'SYNTHETIC-RESTORE','Planta de ensayo',1,500,'LEGACY')");
    await source.query("INSERT INTO inventory(branch_id,product_id,quantity) VALUES(1,1,0),(2,1,0)");
    await source.execute("INSERT INTO inventory_movements(branch_id,product_id,movement_type,quantity,created_by,idempotency_hash) VALUES(1,1,'RECEPTION',12,1,?),(2,1,'RECEPTION',7,7,?)",[randomBytes(32),randomBytes(32)]);
    await source.query("INSERT INTO sales(id,folio,branch_id,created_by,status,subtotal_cents,total_cents) VALUES(1,'SYNTHETIC-PAID',1,3,'PAID',1000,1000),(2,'SYNTHETIC-OPEN',2,7,'SENT_TO_CASHIER',500,500); INSERT INTO sale_items(sale_id,product_id,product_name,quantity,unit_price_cents,line_total_cents) VALUES(1,1,'Planta sintética',2,500,1000),(2,1,'Planta sintética',1,500,500); INSERT INTO cashier_payments(sale_id,cashier_id,idempotency_key,method,amount_due_cents,amount_received_cents,change_cents) VALUES(1,2,'synthetic-migration-payment','CASH',1000,1200,200)");
    await source.query("INSERT INTO suppliers(id,code,name) VALUES(1,'SYNTHETIC','Proveedor sintético')");
    await source.execute("INSERT INTO supplier_purchase_documents(supplier_id,branch_id,document_date,external_reference,payment_terms,expected_total_cents,source_items,idempotency_hash,request_hash,created_by) VALUES(1,2,'2026-10-22','SYNTHETIC-OPEN','CASH',500,'[]',?,?,7)",[randomBytes(32),randomBytes(32)]);
    await source.query("INSERT INTO supplier_purchase_items(purchase_id,line_number,raw_description,supplier_container_code,quantity,unit_cost_cents,line_total_cents) VALUES(1,1,'Planta de ensayo B2','B2',1,500,500); INSERT INTO cataloging_drafts(original_name,fields,created_by,updated_by) VALUES('Borrador sintético','{}',7,7); INSERT INTO plant_history(product_id,branch_id,actor_id,action,reason,before_values,after_values) VALUES(1,1,1,'EDIT','Evidencia sintética','{}','{}')");
    const photo=await sharp({create:{width:8,height:8,channels:3,background:'#245b39'}}).webp().toBuffer();
    const photoName=hash(photo)+'.webp';await writeFile(join(sourceImages,photoName),photo,{flag:'wx'});
    await source.execute('INSERT INTO product_images(product_id,storage_key,width,height,byte_size,is_primary) VALUES(1,?,8,8,?,1)',[photoName,photo.length]);
    const session=randomBytes(32).toString('base64url');await source.execute('INSERT INTO auth_sessions(user_id,token_hash,expires_at) VALUES(1,?,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 1 HOUR))',[sessionDigest(session)]);
    await source.query("INSERT INTO users(id,email,full_name,is_active) VALUES(8,'invite-restore@example.invalid','Invitación sintética',1)");
    const invite=randomBytes(32).toString('base64url'),oldReset=randomBytes(32).toString('base64url');
    await source.execute("INSERT INTO account_links(user_id,token_hash,purpose,expires_at) VALUES(8,?,'INVITE',DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 30 MINUTE)),(1,?,'RESET',DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 30 MINUTE))",[sessionDigest(invite),sessionDigest(oldReset)]);
    const before=await snapshot(source),beforeObjects=await grants(source);

    const adapter=(db,port,images)=>async(args,output,input)=>{
      if(args[0]==='context')return JSON.stringify('npipe:////./pipe/synthetic-native-adapter');
      const operation=args[args.indexOf('-p')+2];
      if(operation==='config')return '';
      if(operation==='ps'){await db.ping();return 'db';}
      if(operation==='exec'){
        if(output){
          const r=await command(join(bin,'mariadb-dump.exe'),['--no-defaults','--host=127.0.0.1','--port='+port,'--user=root','--single-transaction','--routines','--triggers','--events','--hex-blob','--databases','vivero'],{env:{MYSQL_PWD:password},output,stdoutOnly:true});
          assert.equal(r.code,0,'Real synthetic SQL dump');return '';
        }
        if(input){
          const r=await command(join(bin,'mariadb.exe'),['--no-defaults','--host=127.0.0.1','--port='+port,'--user=root','--binary-mode'],{env:{MYSQL_PWD:password},input:await readFile(input,'utf8')});
          if(r.code!==0){
            await writeFile(join(directory,'restore-error.private.log'),r.stderr,{mode:0o600});
            evidence.import_error=r.stderr.split(/\r?\n/).filter(line=>/^ERROR [0-9]+/.test(line)).map(line=>line.slice(0,300));
            console.log(JSON.stringify({synthetic_import_error:evidence.import_error}));
          }
          assert.equal(r.code,0,'Real synthetic SQL import');return '';
        }
        const [rows]=await db.query(args.at(-1));return rows.map(row=>Object.values(row)[0]).join('\n');
      }
      if(operation==='run'){
        if(args.includes('sh')){assert.equal((await readdir(images)).length,0,'Empty image restore destination');return '';}
        let tarArgs;
        if(args.includes('-czf'))tarArgs=['-C',images,'-czf',output,'.'];
        else if(args.includes('-tzf'))tarArgs=['-tzf',input];
        else if(args.includes('-tvzf'))tarArgs=['-tvzf',input];
        else if(args.includes('-xzf'))tarArgs=['--no-same-owner','--no-same-permissions','-C',images,'-xzf',input];
        else throw new Error('UNEXPECTED_NATIVE_ARCHIVE_OPERATION');
        const result=await command('tar.exe',tarArgs);assert.equal(result.code,0,'Real synthetic tar operation');return result.stdout;
      }
      throw new Error('UNEXPECTED_NATIVE_BACKUP_OPERATION');
    };
    const options={envFile,project:'synthetic-release-rehearsal',output:join(directory,'backups'),overlays:[],downtime:true};
    const backup040=await backup(options,adapter(source,43393,sourceImages));await verifyBackup(backup040);
    target=await database(43394,'restore-040');await initialize(target,true,'040');
    await restore({...options,directory:backup040,acknowledged:true},adapter(target,43394,restoredImages));
    assert.deepEqual(await snapshot(target,before),before);assert.deepEqual(await grants(target),beforeObjects);
    assert.equal(hash(await readFile(join(restoredImages,photoName))),hash(photo));
    evidence.checks.push('040 SQL/photo dump and real restore: every table row digest, grants and triggers preserved');
    for(const file of ['041_password_recovery.sql','042_plant_commercial_details.sql'])await target.query(await readFile(join(root,'database/mysql/migrations',file),'utf8'));
    const {schema_migrations:oldMarkers,...historical}=before;
    assert.deepEqual(await snapshot(target,historical),historical);
    const [[versions]]=await target.query("SELECT COUNT(*) n FROM schema_migrations WHERE version IN ('041_password_recovery','042_plant_commercial_details')");assert.equal(Number(versions.n),2);
    evidence.checks.push('040 -> 041 -> 042: historical columns, identities, financial references, sessions, links and inventory unchanged');
    const backup042=await backup({...options,output:join(directory,'backups-042')},adapter(target,43394,restoredImages));
    fresh=await database(43395,'restore-042');await initialize(fresh,true,'042');
    const after=await snapshot(target),objects=await grants(target);
    await restore({...options,directory:backup042,acknowledged:true},adapter(fresh,43395,finalImages));
    assert.deepEqual(await snapshot(fresh,after),after);assert.deepEqual(await grants(fresh),objects);
    assert.equal(hash(await readFile(join(finalImages,photoName))),hash(photo));
    evidence.checks.push('042 SQL/photo backup restores to a pristine 042 target including the exact presentation seed');
    runtime=mysql.createPool({host:'127.0.0.1',port:43395,user:'catalog_api',password:runtimePassword,database:'vivero',timezone:'Z',supportBigNumbers:true,bigNumberStrings:true,connectionLimit:5});
    api=createApp({db:runtime,imageStore:createImageStore(finalImages),recoveryKey:randomBytes(32).toString('hex')});
    await new Promise(ok=>api.listen(0,'127.0.0.1',ok));const origin=`http://127.0.0.1:${api.address().port}`;
    const call=async(path,input)=>{const response=await fetch(origin+path,input===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});return {status:response.status,data:await response.json()};};
    assert.equal((await call('/health')).status,200);
    assert.equal((await call('/api/v1/auth/login',{email:'restore-1@example.invalid',password:originalPassword})).status,200);
    assert.equal((await call('/api/v1/plants/details?ids=1')).status,200);
    const images=(await fresh.query('SELECT id FROM product_images WHERE product_id=1'))[0];
    const response=await fetch(origin+'/api/v1/images/'+images[0].id);assert.equal(response.status,200);assert.equal(hash(Buffer.from(await response.arrayBuffer())),hash(photo));
    assert.equal((await call('/api/v1/auth/password',{token:oldReset,password:nextPassword})).status,400);
    assert.equal((await call('/api/v1/auth/password',{token:invite,password:nextPassword})).status,200);
    assert.equal((await call('/api/v1/auth/password',{token:invite,password:nextPassword})).status,400);
    const sessionResponse=await fetch(origin+'/api/v1/auth/me',{headers:{Authorization:`Bearer ${session}`}});assert.equal(sessionResponse.status,200);
    await fresh.beginTransaction();
    try{
      const [[balance]]=await fresh.query('SELECT quantity FROM inventory WHERE branch_id=1 AND product_id=1');
      await fresh.execute("INSERT INTO inventory_movements(branch_id,product_id,movement_type,quantity,created_by,idempotency_hash) VALUES(1,1,'RECEPTION',1,1,?)",[randomBytes(32)]);
      const [[changed]]=await fresh.query('SELECT quantity FROM inventory WHERE branch_id=1 AND product_id=1');assert.equal(Number(changed.quantity),Number(balance.quantity)+1);
      await assert.rejects(fresh.query("INSERT INTO products(internal_code,common_name,category_id,price_cents) VALUES('INVALID-FK','Ensayo inválido',4294967295,1)"),{code:'ER_NO_REFERENCED_ROW_2'});
    }finally{await fresh.rollback();}
    evidence.checks.push('Restored API: login, preserved session, image bytes, new details, valid INVITE, rejected RESET/replay, FK and balance trigger');
    evidence.before_040=before;evidence.after_042=after;evidence.object_hashes=objects;evidence.photo_sha256=hash(photo);
    evidence.backup_040=backup040;evidence.backup_042=backup042;evidence.result='passed';summary.migration_restore=evidence;
    console.log(JSON.stringify({migration_restore:'passed',checks:evidence.checks.length,tables_040:Object.keys(before).length,tables_042:Object.keys(after).length}));
  }finally{
    if(api)await new Promise(ok=>api.close(ok));if(runtime)await runtime.end();
    for(const db of [source,target,fresh])if(db)await db.end();
  }
}
