// Run with @electric-sql/pglite 0.6.3 in an isolated in-memory database.
const {PGlite}=require(process.env.PGLITE||'@electric-sql/pglite');
const {readFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite();
 await db.exec('create table stash_corrections(item_name text,feature_version int, feature_data text,feature_hash text, source text); create table stash_templates(item_name text, feature_version int,feature_data text,active boolean)');
 await db.exec(readFileSync('scripts/correction_quality.sql','utf8').replace(/^\uFEFF/,''));
 const bytes=Buffer.alloc(3208);
 bytes.set([84,66,3,1,1,0,32,0]);bytes.fill(255,3080);
 const save=async(name,b)=>{
   const data=b.toString('base64');
   const hash=createHash('sha256').update(data).digest('hex');
   return db.query("insert into stash_corrections values ($1,1,$2,$3,'github-pages-stash-full32')",[name,data,hash]);
 };
 await save('Acorn',bytes);
 await assert.rejects(save('',bytes),{code:'23514'});
 await assert.rejects(save('Acorn',bytes.subarray(0,200)),{code:'23514'});
 bytes.fill(0,3080);
 await assert.rejects(save('Acorn',bytes),{code:'23514'});
 await db.exec(readFileSync('scripts/supabase_report.sql','utf8').replace(/^\uFEFF/,''));
 assert.equal((await db.query('select * from stash_corrections')).rows.length,1);
 await db.close();
 console.log('SQL report and four data-quality cases passed');
})().catch(err=>{console.error(err.message);process.exitCode=1});
