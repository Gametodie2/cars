/* Breeds the little brain of the people (people.js). Run: node train-people.js out.js 60
   Lessons: turn towards a point and walk there, and at the kerb only step out when no car is coming. */
const fs=require('fs');const out=process.argv[2],secs=+process.argv[3];
const rnd=(a,b)=>a+Math.random()*(b-a),clone=b=>JSON.parse(JSON.stringify(b));
const layer=(n,m)=>({inputs:Array(n).fill(0),outputs:Array(m).fill(0),biases:Array.from({length:m},()=>rnd(-1,1)),weights:Array.from({length:n},()=>Array.from({length:m},()=>rnd(-1,1)))});
const fresh=()=>({levels:[layer(4,5),layer(5,3)]});
function ff(x,b){for(const l of b.levels){const y=[];for(let j=0;j<l.biases.length;j++){let s=0;for(let i=0;i<x.length;i++)s+=x[i]*l.weights[i][j];y.push(s>l.biases[j]?1:0)}x=y}return x}
function walk(b,L){let x=0,y=0,h=L.h,score=0,k=0,[gx,gy]=L.pts[0];for(let t=0;t<500;t++){const q=Math.atan2(gy-y,gx-x)-h,bend=Math.atan2(Math.sin(q),Math.cos(q))/Math.PI;const [l,r,w]=ff([Math.max(0,-bend),Math.max(0,bend),0,0],b);if(l)h-=.09;if(r)h+=.09;if(l&&r)score-=1;if(w){x+=Math.cos(h)*.7;y+=Math.sin(h)*.7;score+=Math.cos(bend*Math.PI)*.7-(Math.abs(bend)>.3?1:0)}if(Math.abs(bend)>.06)score-=.3;while(Math.hypot(gx-x,gy-y)<20){k++;if(k>=L.pts.length)return score+(500-t);[gx,gy]=L.pts[k]}}return score}
function kerb(b){let s=0;for(let i=0;i<40;i++){const car=i%2?rnd(.02,1):0,bend=rnd(-.05,.05);const w=ff([Math.max(0,-bend),Math.max(0,bend),1,car],b)[2];const want=car<.25?1:0;s+=w==want?25:-60}return s}
const path=()=>{const pts=[];let a=rnd(-3,3),x=0,y=0;for(let i=0;i<14;i++){a+=rnd(-.9,.9);x+=Math.cos(a)*24;y+=Math.sin(a)*24;pts.push([x,y])}return{h:rnd(-3,3),pts}};
let pop=Array.from({length:150},fresh),T=Date.now(),g=0;
while(Date.now()-T<secs*1000){const Ls=[path(),path(),path()];const sc=pop.map(b=>Ls.reduce((s,L)=>s+walk(b,L),0)+kerb(b)*2);const o=sc.map((_,i)=>i).sort((x,y)=>sc[y]-sc[x]);const top=o.slice(0,12).map(i=>pop[i]);if(++g%200==0)console.log(g,sc[o[0]]|0);pop=[...top];while(pop.length<150){const b=clone(top[Math.random()*12|0]);const a=[.05,.2,.6][Math.random()*3|0];for(const l of b.levels){l.biases=l.biases.map(v=>Math.random()<.3?v+(rnd(-1,1)-v)*a:v);l.weights=l.weights.map(r=>r.map(v=>Math.random()<.3?v+(rnd(-1,1)-v)*a:v))}pop.push(b)}}
const b=pop[0];let bad=0;for(let i=0;i<2000;i++){const car=Math.random()<.5?0:rnd(.3,1);if(ff([0,rnd(0,.05),1,car],b)[2]!=(car?0:1))bad++}
console.log('gens',g,'wrong at the kerb',bad,'of 2000');fs.writeFileSync(out,'// the little brain of the people (train-people.js)\nconst walkerBrain = '+JSON.stringify(b)+';\n');
