'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const p=require('../engine');
const {demoCSV,demoDate}=require('../demo');
const analyze=(s,n)=>p.analyze(p.template()+s,demoDate,n);
const record='001,A,苏州,2026-06-15,2026-06-18,,2026-06-16,在途';
test('demo snapshot metrics and priorities',()=>{
  const a=p.analyze(demoCSV,demoDate);
  assert.deepEqual([a.total,a.signed,a.signedToday,a.rate,a.avg,a.urgent,a.open,a.errors.length],
    [24,16,8,'87.5%','1.9',4,8,0]);
  assert.deepEqual(a.rows.slice(0,4).map(r=>r.code),['issue','overdue','overdue','stale']);
  assert.equal(a.carriers[0].urgent,2);
  assert.match(p.summary(a),/今日到期/);
});
test('leap day, month boundaries and invalid dates',()=>{
  assert.equal(p.day('2024/3/1 05:20')-p.day('2024-02-28'),2);
  for(const d of ['2026-02-29','2026/04/31','2026-13-01','2026-01-01 24:00']) assert.ok(Number.isNaN(p.day(d)));
});
test('idle threshold is inclusive, today is not late',()=>{
  assert.equal(analyze(record).counts.stale,1);
  assert.equal(analyze(record,3).counts.today,1);
  assert.equal(analyze(record.replace('2026-06-16','')).counts.today,1);
  assert.equal(analyze(record).rate,'—');
});
test('only the first valid row per tracking ID counts',()=>{
  const a=analyze([record.replace('06-15','06-35'),record,record].join('\n'));
  assert.equal(a.total,1); assert.equal(a.rows[0].id,'001');
  assert.deepEqual(a.errors.map(r=>r.line),[2,4]);
});
test('invalid chronology and inconsistent status are reported',()=>{
  const rows=[record.replace('在途','签收'),record.replace('06-15','06-19'),record.replace('06-18','06-14'),
    record.replace('在途','未知'),record.replace(',,',',2026-06-16,'),record.replace('06-16','06-19'),record+','];
  const a=analyze(rows.join('\n'));
  assert.equal(a.errors.length,rows.length); assert.equal(a.total,0);
  assert.equal(p.parse(p.issues(a)).length,rows.length+1);
});
test('quoted fields and embedded newlines survive CSV round trip',()=>{
  const fields=['x,y','a"b','two\nlines',''];
  assert.deepEqual(p.parse(p.encode([fields]))[0].row,fields);
  assert.throws(()=>p.parse('"unfinished'),/未闭合/);
  assert.throws(()=>p.parse('xx"'),/引号/);
});
test('English TSV with blank optional status and delivery at deadline',()=>{
  const a=p.analyze('tracking_id\tcarrier\tshipped_at\tdue_date\tdelivered_at\n0002\tB\t2026/6/15\t2026/6/18\t2026/6/18',demoDate);
  assert.equal(a.rate,'100.0%');assert.equal(a.avg,'3.0');
});
test('spreadsheet formula prefixes are escaped in exported data',()=>{
  for(const x of ['=1+1','@demo',' +A','-12','\t=3','＝2']) assert.ok(p.parse(p.encode([[x,'safe']]))[0].row[0].startsWith("'"));
});
test('missing and ambiguous fields fail clearly',()=>{
  assert.throws(()=>p.analyze('运单号,承运商',demoDate),/缺少列/);
  assert.throws(()=>p.analyze('运单号,tracking_id',demoDate),/字段重复/);
  assert.throws(()=>analyze(record,0),/阈值/);
});
test('detail export can be analyzed again',()=>{
  const a=p.analyze(demoCSV,demoDate);
  const b=p.analyze(p.details(a.rows),demoDate);
  assert.deepEqual(a.counts,b.counts);
});
test('UTF-8 and GB18030 decode',()=>{
  assert.equal(p.decode(Buffer.from('物流')),'物流');
  assert.equal(p.decode(Buffer.from([0xce,0xef,0xc1,0xf7])),'物流');
});
