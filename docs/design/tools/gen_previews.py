import os
P={}
def prev(name, group, height, body, css="", subtitle=""):
    P[name]=(group,height,body,css,subtitle)
W='<style>.pv{padding:16px;display:flex;flex-direction:column;gap:16px}.pv-row{display:flex;flex-wrap:wrap;gap:12px;align-items:center}.pv-cap{margin:0;color:var(--ink-3)}.pv-screen{position:relative;width:411px;max-width:100%;overflow:hidden;background:var(--bg)}@@CSS@@</style>'
prev("Button","Actions",320,"""
var h='<p class="caps pv-cap">Open screen · 56 / 48 px</p>'+EZ.Button({label:'Complete set',variant:'primary',icon:'check',block:true})+
'<div class="pv-row">'+EZ.Button({label:'Skip',variant:'secondary',icon:'skip'})+EZ.Button({label:'Skip warm-ups',variant:'ghost'})+EZ.Button({label:'Delete session',variant:'destructive',icon:'trash'})+EZ.Button({label:'Start',variant:'primary',disabled:true})+'</div>'+
'<p class="caps pv-cap">Cover screen · 72 px</p><div class="pv-row">'+EZ.Button({icon:'check',label:'Done',variant:'primary',size:'cover'})+EZ.Button({icon:'back',label:'Back',variant:'secondary',size:'cover'})+'</div>';
""")
prev("IconButton","Actions",220,"""
var h='<div class="pv-row" style="gap:20px">'+EZ.IconButton({icon:'pause',label:'Pause'})+EZ.IconButton({icon:'plus',label:'+ Set'})+EZ.IconButton({icon:'swap',label:'Swap'})+EZ.IconButton({icon:'skip',label:'Skip'})+EZ.IconButton({icon:'sliders',label:'Settings'})+EZ.IconButton({icon:'play',label:'Resume',active:true})+EZ.IconButton({icon:'close',label:'Delete set',tone:'red'})+'</div>'+
'<div class="pv-row" style="gap:20px">'+EZ.IconButton({icon:'pause',label:'Pause',size:'cover'})+EZ.IconButton({icon:'plus',label:'+ Set',size:'cover'})+'</div>';
""")
prev("Stepper","Inputs",580,"""
var h='<p class="caps pv-cap">Weight · step 5 lb on squat</p>'+EZ.Stepper({kind:'weight',value:'205',unit:'lb',step:5})+
'<p class="caps pv-cap">Reps · step 1</p>'+EZ.Stepper({kind:'reps',value:5,unit:'reps',step:1})+
'<p class="caps pv-cap">AMRAP: at minimum · above · below (missed)</p><div style="display:grid;gap:12px">'+EZ.Stepper({kind:'amrap',value:5,min:5,target:8})+EZ.Stepper({kind:'amrap',value:9,min:5,target:8})+EZ.Stepper({kind:'amrap',value:4,min:5,target:8})+'</div>';
""")
prev("Chip","Inputs",170,"""
var h='<div class="pv-row">'+EZ.Chip({label:'AMRAP',tone:'amrap',icon:'star'})+EZ.Chip({label:'PR',tone:'green'})+EZ.Chip({label:'Missed',tone:'red'})+EZ.Chip({label:'Skipped',tone:'muted'})+EZ.Chip({label:'AUX'})+EZ.Chip({label:'Leader 1 · wk 1'})+'</div>'+
'<p class="caps pv-cap">Slot tabs (tappable, 48 px)</p><div class="pv-row" style="flex-wrap:nowrap;overflow:hidden">'+['Pull','Upper back','Shoulders','Push','Arms'].map(function(t,i){return EZ.Chip({label:t,tap:true,selected:i===1})}).join('')+'</div>';
""")
prev("SetRing","Workout",470,"""
var sq=EZ.sample.squat(6);
var c=EZ.Stepper({kind:'amrap',value:5,min:5,target:8});
var centre='<span class="caps" style="color:var(--amrap)">Work 3 · AMRAP</span><span class="ez-num num-hero">205</span><span class="meta" style="color:var(--ink-2)">lb · 45 · 35 per side</span>';
var mixed=EZ.sample.squat(9); mixed[3].state='skipped'; mixed.push({kind:'aux',group:'AUX',state:'todo',weight:155});
var h='<div class="pv-row" style="align-items:flex-start;gap:24px"><div style="width:360px">'+EZ.SetRing({sets:sq,centre:centre,id:'a',label:'Squat sets'})+'</div>'+
'<div style="width:300px">'+EZ.SetRing({sets:mixed,id:'b',centre:'<span class="caps" style="color:var(--ink-3)">FSL 2 → Face pull 2</span><span class="ez-num num-xl">155</span>'})+'<p class="meta pv-cap">Skipped warm-up 3 (struck), FSL paired with its partner (square), one AUX set (diamond).</p></div></div>';
""",subtitle="Squat, at the AMRAP set")
prev("LiftCard","Workout",640,"""
var sq=EZ.sample.squat(0), mid=EZ.sample.squat(9), done=EZ.sample.squat(17);
var card=function(sets,o){return EZ.LiftCard(Object.assign({name:'Squat',sets:sets,topWeight:205,top:'205 × 5+',topAmrap:true,last:'205 × 8',legend:'Warm-up · Work · FSL + Face pull'},o||{}))};
var h='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px">'+card(sq)+card(mid,{legend:''})+card(done,{done:true,result:'205 × 9',resultTone:'green',legend:''})+EZ.LiftCard({kind:'add'})+'</div>';
""",subtitle="Start · mid-workout · done · Add accessory")
prev("TimerDisplay","Workout",190,"""
var h='<div class="pv-row" style="gap:40px;justify-content:space-around">'+EZ.TimerDisplay({elapsed:'1:10',target:'3:30'})+EZ.TimerDisplay({elapsed:'3:42',target:'3:30',over:'0:12',state:'over'})+EZ.TimerDisplay({elapsed:'4:12',target:'3:30',state:'paused'})+'</div>';
""",subtitle="Resting · past target · paused")
prev("HalfBar","Plates",2800,"""
var c=function(t){return '<p class="caps pv-cap">'+t+'</p>'};
var h=c('Squat Work 2 · 180 · 340 px wide')+EZ.HalfBar({plates:[25,25,15,2.5],fitTo:[25,25,15,10,5],width:340})+
c('Change to Work 3 · 180 → 205 · off 2.5, on 10 then 5')+EZ.HalfBar({plates:[25,25,15,10,5],add:[10,5],remove:[2.5],fitTo:[25,25,15,10,5],width:340})+
c('Empty bar → 155 after skipping warm-ups')+EZ.HalfBar({plates:[25,25,5],add:[25,25,5],fitTo:[25,25,15,10,5],width:340})+
c('Bench Work 3 · 152.5 · six plates, 340 px')+EZ.HalfBar({plates:[25,10,10,5,2.5,1.25],width:340})+
c('Same at 220 px (narrow)')+EZ.HalfBar({plates:[25,10,10,5,2.5,1.25],width:220})+
c('Bench 152.5 → 117.5 · four off, one on')+EZ.HalfBar({plates:[25,10,1.25],add:[1.25],remove:[10,5,2.5,1.25],fitTo:[25,10,10,5,2.5,1.25],width:340})+
c('Same change at 220 px')+EZ.HalfBar({plates:[25,10,1.25],add:[1.25],remove:[10,5,2.5,1.25],fitTo:[25,10,10,5,2.5,1.25],width:220})+
c('Fits a 379×150 budget · squat 180 → 205 (ring screen slot)')+'<div style="outline:1px dashed var(--line-strong);width:379px;height:150px">'+EZ.HalfBar({plates:[25,25,15,10,5],add:[10,5],remove:[2.5],fitTo:[25,25,15,10,5],width:379,height:150,caption:false})+'</div>'+
c('Fits a 379×150 budget · bench 152.5 → 117.5, rows cut back')+'<div style="outline:1px dashed var(--line-strong);width:379px;height:150px">'+EZ.HalfBar({plates:[25,10,1.25],add:[1.25],remove:[10,5,2.5,1.25],fitTo:[25,10,10,5,2.5,1.25],width:379,height:150,caption:false})+'</div>'+
c('Fits a 379×150 budget · bench 152.5 at rest')+'<div style="outline:1px dashed var(--line-strong);width:379px;height:150px">'+EZ.HalfBar({plates:[25,10,10,5,2.5,1.25],width:379,height:150,caption:false})+'</div>'+
c('Deadlift 405 · 45 · 45 · 45 · 35 · 10')+EZ.HalfBar({plates:[45,45,45,35,10],width:340})+
c('Pulley · Face pull 40')+EZ.HalfBar({plates:[10,10],variant:'pulley',width:340});
""",css=".pv{gap:10px}")
prev("PlateList","Plates",210,"""
var h='<div class="pv-row">'+EZ.PlateList({plates:[25,25,15,2.5],caption:'per side',size:'lg'})+'</div>'+
'<div class="pv-row">'+EZ.PlateList({plates:[45,35,25,15,10,5,2.5,1.25]})+'</div>'+
'<div class="pv-row">'+EZ.PlateList({remove:[2.5],add:[10,5],size:'lg'})+'</div>'+
'<div class="pv-row">'+EZ.PlateList({plates:[]})+'</div>';
""",subtitle="Per-side list, full palette, a change, empty bar")
prev("TabBar","Navigation",100,"""
var h='<div style="width:411px;max-width:100%">'+EZ.TabBar({active:'today'})+'</div>';
""")
prev("ListRow","Navigation",300,"""
var res=function(a,b){return '<span class="ez-num num-sm">'+a+'</span><span class="meta" style="color:var(--ink-3)">'+b+'</span>'};
var h='<div class="ez-group" style="max-width:411px">'+EZ.ListRow({title:'Session A · Squat + Bench',meta:'Tue 24 Nov · Leader 1, week 1',trail:res('205 × 9','152.5 × 8')})+
EZ.ListRow({title:'Session B · Deadlift + Press',meta:'Sat 21 Nov · Leader 1, week 1',trail:res('235 × 10','100 × 9')})+
EZ.ListRow({title:'Rest targets',meta:'Squat work 3:30 · FSL 2:00'})+'</div>';
""")
prev("ProposalCard","Today",290,"""
var h='<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px">'+EZ.ProposalCard({kind:'Training max',subject:'Squat TM',from:'240',to:'250',reason:'Anchor AMRAP 205 × 9 beat 8. Next block uses 250.'})+
EZ.ProposalCard({kind:'Rest target',subject:'Squat work rest',from:'3:30',to:'4:00',reason:'You average 4:10 between squat work sets.'})+'</div>';
""")
prev("Timeline","Program",420,"""
var h='<div style="max-width:411px">'+EZ.Timeline({blocks:[
{name:'Leader 1',detail:'5’s PRO + 5×5 FSL · 3 weeks · TM squat 240, bench 180',state:'current',here:'week 1, Session A',weeks:['current','todo','todo'],trail:'240'},
{name:'Leader 2',detail:'5’s PRO + 5×5 FSL · 3 weeks',state:'future',trail:'250'},
{name:'7th-week deload',detail:'1 week',state:'future'},
{name:'Anchor',detail:'5/3/1 with AMRAP at 2 RIR, then FSL · 3 weeks',state:'future'},
{name:'TM test',detail:'1 week',state:'future'}]})+'</div>';
""")
prev("BottomSheet","Overlays",470,"""
var body=EZ.Option({title:'DB rear-delt fly',meta:'Upper back · DB · last 25 × 15'})+EZ.Option({title:'Pulley seated row',meta:'Pull · pulley · last 70 × 12'})+EZ.Option({title:'Chest-supported DB row',meta:'Pull · DB + bench'})+EZ.Option({title:'More…',meta:'All slots, recent first',more:true});
var h='<div class="pv-screen" style="height:450px">'+EZ.BottomSheet({title:'Swap Face pull',meta:'Best 3 for Upper back',body:body})+'</div>';
""",css=".pv{padding:0}")
prev("Dialog","Overlays",330,"""
var h='<div class="pv-screen" style="height:320px">'+EZ.Dialog({title:'Delete this session?',body:'Tue 24 Nov · Session A. Its 25 sets and AMRAP results are removed from History and TM proposals.',confirm:'Delete session',destructive:true,cancel:'Keep session'})+'</div>';
""",css=".pv{padding:0}")
prev("Toast","Overlays",120,"""
var h='<div style="max-width:411px">'+EZ.Toast({text:'AUX set deleted',action:'Undo',left:.62})+'</div>';
""")
prev("CoverBand","Layout",600,"""
var h='<div style="position:relative;width:480px;height:565px;background:var(--bg);box-shadow:0 0 0 1px var(--line);transform-origin:0 0">'+
'<div style="position:absolute;left:12px;top:425px;display:flex;gap:10px">'+EZ.Button({icon:'check',label:'',variant:'primary',size:'cover'})+EZ.Button({icon:'back',label:'',variant:'secondary',size:'cover'})+'</div>'+
'<p class="meta" style="position:absolute;left:16px;top:16px;margin:0;color:var(--ink-3)">Cover 480 × 565 · safe area 480 × 409</p>'+EZ.CoverBand()+'</div>';
""",subtitle="Lens and flash outlines from the device measurement",css=".pv{padding:8px}")
for name,(group,height,body,css,sub) in P.items():
    d=f"../design-system/components/{name}/"; os.makedirs(d,exist_ok=True)
    marker=f'<!-- @dsCard group="{group}" height={height}'+(f' subtitle="{sub}"' if sub else '')+' -->'
    html=f'''{marker}
<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>{name} — preview</title>
{W.replace("@@CSS@@",css)}
</head>
<body>
<div id="root" class="pv"></div>
<script>
(function(){{
{body.strip()}
document.getElementById('root').innerHTML=h;
}})();
</script>
</body>
</html>
'''
    open(d+"preview.html","w").write(html)
print(len(P))
