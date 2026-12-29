'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const core=require('../engine');
const demo=path.resolve(__dirname,'../examples/shipments.csv');
const cli=path.resolve(__dirname,'../cli.js');
function run(t) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'parcelbrief-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const out=path.join(base,'report');
  const read=f=>fs.readFileSync(path.join(out,f),'utf8');
  const exec=(input=demo)=>spawnSync(process.execPath,[cli,input,'2026-06-18',out],{encoding:'utf8'}).status;
  return {base,read,exec};
}
test('read the sample file, create all four outputs and refuse overwrite',t=>{
  const {read,exec}=run(t);
  assert.equal(exec(),0);
  assert.equal(core.parse(read('follow-up.csv')).length,5);
  assert.equal(core.parse(read('shipments.csv')).length,25);
  assert.equal(core.parse(read('rejected.csv')).length,1);
  assert.match(read('report.txt'),/87\.5%/);
  assert.equal(exec(),1);
});
test('one bad record returns 2 with a usable report and rejection reason',t=>{
  const {base,read,exec}=run(t);
  const file=path.join(base,'bad.csv');
  fs.writeFileSync(file,fs.readFileSync(demo,'utf8')+'\nBAD,A,杭州,2026-02-30,2026-03-01,,,在途');
  assert.equal(exec(file),2);
  assert.match(read('rejected.csv'),/发货日期/);
  assert.match(read('report.txt'),/有效运单 24/);
});
