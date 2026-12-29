'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {demoCSV}=require('./demo');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
let html=read('index.html').replace('<link rel="stylesheet" href="style.css">',()=>'<style>\n'+read('style.css')+'\n</style>');
for (const f of ['engine.js','demo.js','app.js']) {
  html=html.replace('<script src="'+f+'"></script>',()=>'<script>\n'+read(f)+'\n</script>');
}
fs.writeFileSync(path.join(__dirname,'examples','shipments.csv'),'\uFEFF'+demoCSV.replace(/\r?\n/g,'\r\n')+'\r\n');
fs.writeFileSync(process.argv[2]||'ParcelBrief.html',html+'\n<!--\n'+read('LICENSE')+'\n-->\n');
