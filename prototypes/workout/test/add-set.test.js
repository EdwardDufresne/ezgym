// "+ Set" adds an AUX set at the end of the section on screen. Reads the drawer's Ring line. Run: node test/add-set.test.js "$PWD"
const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const S=process.argv[2];const bad=[];
const eq=(got,want,msg)=>{ if(got!==want) bad.push(msg+'\n    got:  '+got+'\n    want: '+want); };
for (const [w,h,tag] of [[411,964,'o'],[480,565,'c']]){
const p=await b.newPage({viewport:{width:w,height:h},hasTouch:true});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('file://'+S+'/dist/workout-session.html?at=cards');await p.waitForTimeout(300);
// drawer: the Ring line is the current lift's sets in order, current one in [brackets]
const ringLine=async()=>p.evaluate(()=>{const d=document.getElementById('drawer'),t=document.getElementById('tab');const was=!d.hidden;if(!was)t.click();const dt=[...d.querySelectorAll('dt')].filter(x=>x.textContent==='Ring')[0];const r=dt.nextElementSibling.textContent;if(!was)t.click();return r;});
const walk=async(name,step)=>{await p.evaluate(([n,s])=>{const d=document.getElementById('drawer'),t=document.getElementById('tab');if(d.hidden)t.click();
  if(s===null){[...d.querySelectorAll('button[data-w]')].filter(x=>x.textContent===n)[0].click();}else d.querySelector('button[data-st="'+s+'"]').click();
  t.click();},[name,step]);await p.waitForTimeout(250);};
const text=()=>p.evaluate(()=>document.getElementById('app')?document.getElementById('app').innerText:document.body.innerText);
const W='+ Set at section end';
await walk(W,null); await walk(W,0); // Open Squat
await walk(W,1);                      // + Set in warm-up
let r=(await ringLine()).split(', ');
eq(r.slice(0,6).join(','),'Empty bar,Warm-up 1,Warm-up 2,Warm-up 3,[AUX 1],Work 1',tag+': warm-up AUX sits after Warm-up 3, before Work 1, and is current');
if(tag==='o'&&!/AUX 1/.test(await text())) bad.push(tag+': AUX 1 not shown on screen');
await p.screenshot({path:`${S}/shots/addset-${tag}-warmup.png`});
await walk(W,2);                      // log to FSL 1: the AUX is mid-lift, next open set must follow in order
r=(await ringLine()).split(', ');
eq(String(r.indexOf('[FSL 1]')),'8',tag+': after logging through the AUX the next open set is FSL 1 (index 8)');
await walk(W,3); await walk(W,4);     // tap FSL 5, + Set
r=(await ringLine()).split(', ');
eq(r.slice(15).join(','),'One-arm row 4,FSL 5,One-arm row 5,[AUX 2]',tag+': FSL AUX lands after the last FSL / One-arm row pair');
eq(String(r.length),'19',tag+': 19 sets (17 + AUX 1 + AUX 2)');
await p.screenshot({path:`${S}/shots/addset-${tag}-fsl.png`});
await walk(W,5); await walk(W,6);     // tap One-arm row 5, + Set on the partner
r=(await ringLine()).split(', ');
eq(r.slice(15).join(','),'One-arm row 4,FSL 5,One-arm row 5,AUX 2,[AUX 3]',tag+': partner + Set lands after AUX 2');
if(tag==='o'&&!/AUX 3/.test(await text())) bad.push(tag+': AUX 3 not on screen');
await p.screenshot({path:`${S}/shots/addset-${tag}-partner.png`});
console.log(tag+' ring: '+r.join(', ')+'\n  errors: '+(errs.join(' | ')||'none')); await p.close();}
await b.close();
console.log(bad.length?'FAILURES:\n  '+bad.join('\n  '):'assertions: all ok');
if(bad.length) process.exit(1);})();
