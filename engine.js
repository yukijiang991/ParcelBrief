/* Shared, dependency-free snapshot engine. Dates are calendar days, not instants. */
'use strict';
const ParcelBrief = (() => {
  const fields = {
    id: ['运单号','快递单号','物流单号','tracking_number','tracking_id'],
    carrier: ['承运商','快递公司','物流公司','carrier'],
    city: ['目的地','目的城市','收件城市','destination'],
    sent: ['发货日期','发货时间','寄件日期','shipped_at'],
    due: ['承诺送达日期','预计送达日期','预计到达日期','due_date'],
    delivered: ['签收日期','实际签收时间','签收时间','delivered_at'],
    last: ['最后更新日期','最新轨迹时间','最后更新时间','updated_at'],
    status: ['状态','物流状态','status']
  };
  const labels = {issue:'运输异常', overdue:'在途逾期', stale:'轨迹停滞', today:'今日到期',
    normal:'正常在途', late:'延迟签收', ontime:'准时签收'};
  const order = Object.keys(labels);
  const actions = {issue:'联系承运商核实异常原因',overdue:'催派并确认新送达时间',
    stale:'核查末次扫描和中转位置',today:'确认今日派送安排',normal:'持续跟踪',
    late:'记录延迟原因',ontime:'已完成'};
  const required = ['id','carrier','sent','due','delivered'];

  function parse(text) {
    text = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    const header = text.split('\n',1)[0].replace(/"(?:[^"]|"")*"/g,'');
    const sep = header.includes('\t') ? '\t' : ',';
    const records = [];
    let row = [], value = '', quoted = false, closed = false, line = 1, start = 1;
    for (let i=0; i<=text.length; i++) {
      const c = i===text.length ? '\n' : text[i];
      if (quoted) {
        if (c==='"') {
          if (text[i+1]==='"') { value+='"'; i++; }
          else { quoted=false; closed=true; }
        } else { if (c==='\n') line++; value+=c; }
      } else if (c===sep || c==='\n') {
        row.push(value.trim()); value=''; closed=false;
        if (c==='\n') {
          if (row.some(Boolean)) records.push({line:start, row});
          row=[]; start=++line;
        }
      } else if (c==='"' && !value && !closed) quoted=true;
      else if (closed || c==='"') throw Error('第 '+line+' 行引号格式错误');
      else value+=c;
    }
    if (quoted) throw Error('第 '+start+' 行引号未闭合');
    if (!records.length) throw Error('文件为空');
    return records;
  }
  function day(s) {
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(s);
    if (!m) return NaN;
    const [y,mo,d] = m.slice(1).map(Number);
    const dt = new Date(Date.UTC(y,mo-1,d));
    return y>=1900 && dt.getUTCMonth()===mo-1 && dt.getUTCDate()===d ? dt.getTime()/86400000 : NaN;
  }
  const iso = n => Number.isFinite(n) ? new Date(n*86400000).toISOString().slice(0,10) : '';
  function encode(rows) {
    const quote = v => {
      let s = String(v ?? '');
      if (/^[\s\u0000-\u001f]*[=@+\-＝＋－＠]/u.test(s)) s="'"+s;
      return '"'+s.replace(/"/g,'""')+'"';
    };
    return '\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n';
  }
  function decode(bytes) {
    try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
    catch { return new TextDecoder('gb18030',{fatal:true}).decode(bytes); }
  }
  const statusMap = new Map();
  for (const [type,words] of Object.entries({
    moving:['','已发货','已揽收','在途','运输中','派送中','in transit','shipped','out for delivery'],
    issue:['异常','运输异常','拒收','退回','退件','派送失败','丢失','破损','exception','returned','failed'],
    done:['已签收','签收','已送达','delivered']
  })) for (const word of words) statusMap.set(word,type);
  const pct = (part,total) => total ? (100*part/total).toFixed(1)+'%' : '—';
  function analyze(text, date, threshold=2) {
    const now=day(date);
    if (!Number.isFinite(now)) throw Error('请选择有效报表日期');
    if (!Number.isInteger(threshold) || threshold<1 || threshold>90) throw Error('停滞阈值须为 1 至 90 天');
    const [header,...data]=parse(text);
    const names=header.row.map(n=>n.toLowerCase());
    const idx={};
    for (const [key,aliases] of Object.entries(fields)) {
      const hits=names.map((n,i)=>aliases.includes(n)?i:-1).filter(i=>i>=0);
      if (hits.length>1) throw Error('字段重复：'+aliases[0]);
      if (!hits.length && required.includes(key)) throw Error('缺少列：'+aliases[0]+'。请参照模板填写');
      idx[key]=hits[0];
    }
    const rows=[],errors=[],seen=new Set();
    for (const {row,line} of data) {
      const get=k=>row[idx[k]]||'';
      const id=get('id'), carrier=get('carrier'), city=get('city'), status=get('status');
      const reject=reason=>errors.push({line,id,reason});
      if (row.length!==names.length) {reject('列数与表头不符');continue;}
      if (!id || !carrier) {reject('运单号或承运商为空');continue;}
      if (seen.has(id)) {reject('重复运单号，已保留首条有效记录');continue;}
      const invalid=['sent','due','delivered','last'].find(k=>
        (get(k)||required.includes(k)&&k!=='delivered') && !Number.isFinite(day(get(k))));
      if (invalid) {reject(fields[invalid][0]+'缺失或无效');continue;}
      const sent=day(get('sent')),due=day(get('due')),delivered=day(get('delivered')),last=day(get('last'));
      const done=Number.isFinite(delivered),kind=statusMap.get(status.toLowerCase());
      if (sent>now || delivered>now || last>now) {reject('发货、签收或更新晚于报表日');continue;}
      if (due<sent || delivered<sent || last<sent) {reject('日期早于发货日');continue;}
      if (!kind || (kind==='done'&&!done) || (done&&status&&kind!=='done')) {
        reject('状态无法识别或与签收日期不符');continue;
      }
      seen.add(id);
      const delay=Math.max(0,(done?delivered:now)-due);
      const idle=Number.isFinite(last)? now-last : null;
      const code=done ? (delay?'late':'ontime') : kind==='issue'?'issue':delay?'overdue':
        idle!==null && idle>=threshold?'stale':due===now?'today':'normal';
      rows.push({id,carrier,city,sent:iso(sent),due:iso(due),delivered:iso(delivered),last:iso(last),
        status,code,delay,idle,done,urgent:['issue','overdue','stale'].includes(code),
        duration:done?delivered-sent:null, action:actions[code]});
    }
    rows.sort((a,b)=>order.indexOf(a.code)-order.indexOf(b.code)||b.delay-a.delay||
      a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
    const counts=Object.fromEntries(order.map(k=>[k,0]));
    const groups=new Map();
    let duration=0, signedToday=0;
    for (const r of rows) {
      counts[r.code]++;
      if (!groups.has(r.carrier)) groups.set(r.carrier,{name:r.carrier,total:0,signed:0,ontime:0,urgent:0});
      const g=groups.get(r.carrier);
      g.total++; g.signed+=Number(r.done); g.ontime+=Number(r.code==='ontime'); g.urgent+=Number(r.urgent);
      duration+=r.duration||0;
      if (r.delivered===iso(now)) signedToday++;
    }
    const carriers=[...groups.values()].sort((a,b)=>b.urgent-a.urgent||b.total-a.total);
    const signed=counts.ontime+counts.late,urgent=counts.issue+counts.overdue+counts.stale;
    return {date:iso(now),threshold,rows,errors,counts,carriers,total:rows.length,signed,signedToday,
      open:rows.length-signed,urgent,rate:pct(counts.ontime,signed),avg:signed?(duration/signed).toFixed(1):'—'};
  }
  function summary(a) {
    const c=a.counts;
    const lines=['物流日报 · '+a.date,
      '有效运单 '+a.total+' 票，已签收 '+a.signed+' 票（今日签收 '+a.signedToday+' 票），未签收 '+a.open+' 票。',
      '已签收准时率 '+a.rate+'，延迟签收 '+c.late+' 票，平均签收时长 '+(a.signed?a.avg+' 天':'暂无数据')+'。',
      '待跟进 '+a.urgent+' 票，其中运输异常 '+c.issue+' 票、在途逾期 '+c.overdue+' 票、轨迹停滞 '+c.stale+' 票。'];
    if (a.urgent) lines.push('优先跟进承运商：'+a.carriers.filter(g=>g.urgent).slice(0,3)
      .map(g=>g.name+'（'+g.urgent+' 票）').join('、')+'。');
    if (c.today) lines.push('另有 '+c.today+' 票今日到期，请确认派送安排。');
    if (a.errors.length) lines.push('已排除 '+a.errors.length+' 条问题记录，需核对源数据。');
    return lines.join('\n');
  }
  function details(rows) {
    return encode([['运单号','承运商','目的地','发货日期','承诺送达日期','签收日期','最后更新日期','状态','分类','延迟天数','建议操作'],
      ...rows.map(r=>[r.id,r.carrier,r.city,r.sent,r.due,r.delivered,r.last,r.status,labels[r.code],r.delay,r.action])]);
  }
  const issues=a=>encode([['源文件行号','运单号','排除原因'],...a.errors.map(e=>[e.line,e.id,e.reason])]);
  const template=()=>encode([Object.values(fields).map(a=>a[0])]);
  return {parse,day,iso,decode,encode,analyze,summary,details,issues,template,pct,labels};
})();
if (typeof module!=='undefined') module.exports=ParcelBrief;
