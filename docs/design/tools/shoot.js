const { chromium } = require('playwright'); const fs=require('fs'); const path=require('path');
(async()=>{
  const b=await chromium.launch(); const root=process.argv[2]; const only=process.argv[3];
  const comps=fs.readdirSync(root+'/components').filter(d=>fs.existsSync(`${root}/components/${d}/preview.html`)&&(!only||only.split(',').includes(d)));
  for(const c of comps){
    let html=fs.readFileSync(`${root}/components/${c}/preview.html`,'utf8');
    const m=/height=(\d+)/.exec(html); const hgt=+m[1];
    const inject=`<link rel="stylesheet" href="../../tokens.local.css"><link rel="stylesheet" href="../bundle.css"><script src="../bundle.js"></script>`;
    html=html.replace('<head>','<head>'+inject).replace('<html','<html data-theme="dark"');
    const tmp=`${root}/components/${c}/_t.html`; fs.writeFileSync(tmp,html);
    const p=await b.newPage({viewport:{width:c==='Cover'?960:720,height:hgt}});
    const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
    await p.goto('file://'+path.resolve(tmp)); await p.waitForTimeout(300);
    const sh=await p.evaluate(()=>document.documentElement.scrollHeight);
    await p.screenshot({path:`shots/${c}.png`,fullPage:true});
    console.log(c,'h',hgt,'scroll',sh,errs.join(' | '));
    fs.unlinkSync(tmp); await p.close();
  }
  await b.close();
})();
