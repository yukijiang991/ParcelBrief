'use strict';
(() => {
  const $=id=>document.getElementById(id), core=ParcelBrief;
  const el=(tag,text,cls)=>{
    const n=document.createElement(tag);
    if (text!==undefined) n.textContent=text;
    if (cls) n.className=cls;
    return n;
  };
  let input, result, page, active, matches, timer;
  const perPage=10;
  const filters={all:['全部',()=>true],urgent:['待跟进',r=>r.urgent],
    open:['未签收',r=>!r.done],signed:['已签收',r=>r.done]};
  function download(filename,content) {
    const a=el('a');
    const url=URL.createObjectURL(new Blob([content],{type:filename.endsWith('.csv')?'text/csv;charset=utf-8':'text/plain;charset=utf-8'}));
    a.href=url; a.download=filename; a.click(); setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function toast(text) {
    clearTimeout(timer); $('toast').textContent=text; $('toast').hidden=false;
    timer=setTimeout(()=>$('toast').hidden=true,3000);
  }
  function renderSummary() {
    const a=result;
    $('kpis').replaceChildren();
    const cards=[
      ['有效运单',a.total,'覆盖 '+a.carriers.length+' 家承运商','#507a9d'],
      ['已签收',a.signed,'今日签收 '+a.signedToday+' 票','#009675'],
      ['签收准时率',a.rate,a.signed?'平均签收时长 '+a.avg+' 天':'暂无签收记录','#138989'],
      ['待跟进',a.urgent,'未签收共 '+a.open+' 票','#e26937']
    ];
    for (const [title,value,note,color] of cards) {
      const item=el('article',undefined,'kpi');
      item.style.setProperty('--dot',color);
      item.append(el('span',title),el('b',value),el('small',note)); $('kpis').append(item);
    }
    $('summary').textContent=core.summary(a).split('\n').slice(1).join('\n');
    $('errors').hidden=!a.errors.length;
    $('errorText').textContent='已排除 '+a.errors.length+' 条记录。首个问题在第 '+a.errors[0]?.line+' 行，'+a.errors[0]?.reason+'。';
    const head=el('div',undefined,'perf');
    head.append(...['承运商','票数','签收准时率','待跟进'].map(s=>el('span',s)));
    $('performance').replaceChildren(head);
    $('carrier').replaceChildren(new Option('全部承运商',''));
    for (const g of a.carriers) {
      const line=el('div',undefined,'perf'), rate=el('div',core.pct(g.ontime,g.signed));
      const bar=el('div',undefined,'track'), fill=el('i');
      fill.style.width=g.signed?core.pct(g.ontime,g.signed):'0%'; bar.append(fill); rate.append(bar);
      line.append(el('span',g.name),el('span',g.total),rate,el('b',g.urgent,g.urgent?'warn':''));
      $('performance').append(line); $('carrier').add(new Option(g.name,g.name));
    }
    $('tabs').replaceChildren();
    for (const [key,[label]] of Object.entries(filters)) {
      const b=el('button',label+' '+(key==='all'?a.total:a[key]));
      b.dataset.key=key; b.onclick=()=>{active=key;filter();}; $('tabs').append(b);
    }
  }
  function filter() {
    for (const b of $('tabs').children) b.setAttribute('aria-pressed',String(b.dataset.key===active));
    const target=$('carrier').value, q=$('search').value.toLowerCase().trim();
    matches=result.rows.filter(r=>filters[active][1](r)&&(!target||target===r.carrier)&&
      (!q||r.id.toLowerCase().includes(q)||r.city.toLowerCase().includes(q)));
    page=0; renderTable();
  }
  function renderTable() {
    const from=page*perPage, n=matches.length;
    $('records').replaceChildren();
    for (const r of matches.slice(from,from+perPage)) {
      const tr=el('tr');
      for (const value of [r.id,r.carrier,r.city||'—',r.due,r.last||'—']) {
        const td=el('td',value); td.title=value; tr.append(td);
      }
      const tag=el('td');
      const extra=r.delay?' +'+r.delay+'天':r.code==='stale'?' '+r.idle+'天':'';
      tag.append(el('span',core.labels[r.code]+extra,'tag '+r.code));
      tr.append(tag,el('td',r.action+(r.code==='issue'?' · '+r.status:r.done?' · '+r.delivered:'')));
      $('records').append(tr);
    }
    if (!n) {
      const tr=el('tr'), td=el('td','没有符合条件的运单'); td.colSpan=7; tr.append(td); $('records').append(tr);
    }
    $('prev').disabled=!page; $('next').disabled=from+perPage>=n; $('export').disabled=!n;
    $('range').textContent=n?(from+1)+'–'+Math.min(from+perPage,n)+' / '+n+' 票':'0 票';
  }
  function today() {
    const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  }
  function fail(e) {
    $('alert').hidden=false;
    $('alert').textContent=e.message+'。未切换数据，当前仍显示上次成功的结果。';
    $('date').value=result.date; $('threshold').value=result.threshold;
  }
  function load(source,date,threshold) {
    const a=core.analyze(source.csv,date,threshold);
    if (!a.total&&!a.errors.length) throw Error('文件只有表头，请补充运单');
    input=source; result=a;
    $('alert').hidden=true; $('date').value=a.date; $('threshold').value=threshold;
    $('source').textContent=source.name; $('source').className=source.demo?'':'real';
    $('origin').textContent=source.demo?'虚构运单 · 导入文件即可替换':'本地文件 · '+(a.total+a.errors.length)+' 行数据';
    active='all'; $('search').value='';
    renderSummary(); filter();
  }
  const reset=()=>load({name:'示例数据',csv:demoCSV,demo:true},demoDate,2);
  $('import').onclick=()=>$('file').click();
  $('file').onchange=async()=>{
    const f=$('file').files[0]; if (!f) return;
    $('import').disabled=true;
    try {
      if (f.size>10*1024*1024) throw Error('文件超过 10 MB，请分批处理');
      const csv=core.decode(await f.arrayBuffer());
      load({name:f.name,csv},input.demo?today():result.date,result.threshold);
    } catch(e) {fail(e);}
    finally { $('file').value=''; $('import').disabled=false; }
  };
  $('date').onchange=$('threshold').onchange=()=>{
    try {load(input,$('date').value,Number($('threshold').value));} catch(e) {fail(e);}
  };
  $('prev').onclick=()=>{page--;renderTable();};
  $('next').onclick=()=>{page++;renderTable();};
  $('carrier').onchange=filter; $('search').oninput=filter;
  $('reset').onclick=reset;
  $('copy').onclick=async()=>{
    try {await navigator.clipboard.writeText(core.summary(result));toast('已复制完整日报');}
    catch {toast('浏览器未允许复制，请下载 TXT');}
  };
  $('template').onclick=()=>download('运单模板.csv',core.template());
  $('save').onclick=()=>download('物流日报-'+result.date+'.txt','\uFEFF'+core.summary(result));
  $('export').onclick=()=>download('运单明细-'+result.date+'.csv',core.details(matches));
  $('rejects').onclick=()=>download('问题清单-'+result.date+'.csv',core.issues(result));
  $('help').onclick=()=>$('guide').showModal(); $('close').onclick=()=>$('guide').close();
  reset();
})();
