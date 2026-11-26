const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const S=process.argv[2];const log=[];
const ctx=await b.newContext({viewport:{width:411,height:964},hasTouch:true,isMobile:true});
const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('file://'+S+'/dist/workout-session.html?at=cards');await p.waitForTimeout(300);
const tap=async sel=>{await p.click(sel);await p.waitForTimeout(350)};
const screen=async()=>p.evaluate(()=>{const d=document.getElementById('drawer');document.getElementById('tab').click();const t=d.querySelector('dd').textContent;document.getElementById('tab').click();return t});
const dlg=async()=>p.evaluate(()=>document.querySelector('.ez-dialog .heading')?.textContent||'none');
// touch swipe via CDP
const cdp=await ctx.newCDPSession(p);
async function swipe(x1,x2,y){await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x1,y}]});for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x1+(x2-x1)*i/8,y}]});await p.waitForTimeout(16)}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(450)}
await swipe(330,80,280); log.push('touch swipe left -> '+await screen());
await swipe(80,330,280); log.push('touch swipe right -> '+await screen());
await tap('[data-a="open"]'); await tap('[data-a="complete"]'); await tap('[data-a="complete"]');
await p.goBack(); await p.waitForTimeout(300); log.push('back in ring -> dialog: '+await dlg());
await tap('[data-a="leaveRing"]'); log.push('confirm -> '+await screen());
await p.goBack(); await p.waitForTimeout(300); log.push('back on cards -> dialog: '+await dlg());
await tap('[data-a="goHome"]'); log.push('confirm -> '+await screen());
await p.goBack(); await p.waitForTimeout(300); log.push('back on Today -> dialog: '+await dlg());
await tap('.ez-dialog [data-a="closeDialog"]'); log.push('stay -> '+await screen()+' url '+p.url().slice(-20));
await tap('[data-a="resumeWorkout"]');
// stepper skip on lateral raise (PowerBlock)
await p.evaluate(()=>{});
for(let i=0;i<2;i++) await tap('[data-a="next"]');
await tap('[data-a="open"]');
const w=async()=>p.evaluate(()=>document.querySelector('[data-a="weight"] .ez-num').textContent);
const ws=[await w()]; for(let i=0;i<4;i++){await p.click('[data-a="weight"] .ez-step__btn:last-child');await p.waitForTimeout(120);ws.push(await w());}
log.push('PowerBlock steps: '+ws.join(' → '));
console.log(log.join('\n')+'\nerrors: '+(errs.join(' | ')||'none'));
// screenshots of each card variant at mid-workout, open + cover
for (const [vw,vh,tag] of [[411,964,'o'],[480,565,'c']]) for (const v of ['ring','rail','next','bars']) {
  const q=await b.newPage({viewport:{width:vw,height:vh}}); await q.goto('file://'+S+'/dist/workout-session.html?at=cards&card='+v); await q.waitForTimeout(250);
  await q.evaluate(()=>{document.getElementById('tab').click(); document.querySelector('#drawer button[data-w="1"]').click(); for(const i of [0,1,2]) document.querySelector('#drawer button[data-st="'+i+'"]').click(); document.getElementById('tab').click();});
  await q.waitForTimeout(400); await q.screenshot({path:`${S}/shots/${tag}-${v}.png`}); await q.close();
}
await b.close();})();
