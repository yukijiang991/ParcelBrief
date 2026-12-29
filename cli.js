#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const core=require('./engine');
function run([source,date,output,threshold='2']) {
  if (!source||!date||!output) throw Error('用法：node cli.js 运单.csv YYYY-MM-DD 新目录 [停滞天数]');
  const a=core.analyze(core.decode(fs.readFileSync(source)), date, Number(threshold));
  if (!a.total&&!a.errors.length) throw Error('文件只有表头，请补充运单');
  // A new directory prevents a scheduled run from overwriting a previous snapshot.
  fs.mkdirSync(output);
  const write=(name,value)=>fs.writeFileSync(path.join(output,name),value,{flag:'wx'});
  write('report.txt','\uFEFF'+core.summary(a)+'\n');
  write('shipments.csv',core.details(a.rows));
  write('follow-up.csv',core.details(a.rows.filter(r=>r.urgent)));
  write('rejected.csv',core.issues(a));
  console.log(core.summary(a));
  if (a.errors.length) process.exitCode=2;
}
try {run(process.argv.slice(2));}
catch(e) {console.error(e.message);process.exitCode=1;}
