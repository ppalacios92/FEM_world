const canvas  = document.getElementById('c');
const ctx     = canvas.getContext('2d');
const hudEl   = document.getElementById('hud');
const flashEl = document.getElementById('flash');
const fadeEl  = document.getElementById('fade');

let W, H;
function resize(){ W=canvas.width=window.innerWidth; H=canvas.height=window.innerHeight; }
resize(); window.addEventListener('resize',resize);

// ─── Helpers ──────────────────────────────────────────────────────────────────
function sr(seed){ return Math.abs((Math.sin(seed*127.1+311.7)*43758.5453123)%1); }
function hexDark(hex,f=0.55){
  const r=parseInt(hex.slice(1,3),16),g=parseInt(hex.slice(3,5),16),b=parseInt(hex.slice(5,7),16);
  return `rgb(${Math.round(r*f)},${Math.round(g*f)},${Math.round(b*f)})`;
}

// ─── Palette ──────────────────────────────────────────────────────────────────
const PAL = [
  {top:'#e8b090',left:'#a87050',right:'#704828',edge:'#381808'},
  {top:'#90cce0',left:'#4888a8',right:'#285878',edge:'#103040'},
  {top:'#c090e0',left:'#8048a8',right:'#582878',edge:'#281040'},
  {top:'#90d898',left:'#409858',right:'#286038',edge:'#103020'},
  {top:'#90b8e8',left:'#4878a8',right:'#285078',edge:'#102840'},
  {top:'#e890c0',left:'#a84880',right:'#703058',edge:'#381028'},
];
const ELEM_NAMES=['CST · 3 nodes','QUAD4 · 4 nodes','LST · 6 nodes','QUAD9 · 9 nodes','BRICK · 8 nodes','LADRUNO · 7 nodes'];

// ─── World constants ──────────────────────────────────────────────────────────
const SCROLL=105, GYR=0.73;
const GY=()=>H*GYR, EX=()=>W*0.23;
const S=0.88, HEIT=1.5;
const SL=S*1.5, HL=HEIT*1.4;
const JUMP_H=95*1.5;
const PLAYER_JUMP_D=0.8, K_JUMP_D=0.58;
const PLAYER_JUMP_MOVE_MULT=1.35;
const K_POSITIONS=[420,900,1380,1860,2340];
const K_BLOCK_RISE=126, K_BLOCK_BOB=6, K_BLOCK_SIZE=22;
const K_HIT_COOLDOWN=0.24, K_REWARD_CHANCE=0.68;
const PIPE_STEP=480, PIPE_START=220;
const PIPE_W=30, PIPE_CAP_H=10, PIPE_CAP_W=42, PIPE_CAP_HALF=PIPE_CAP_W*0.5;
const PIPE_SIDE_PAD=14, PIPE_LAND_TOL=7, PIPE_COLLISION_EPS=0.4;
const PIPE_EDGE_LAND_RATIO=0.72, PIPE_LEAVE_GRACE=2;
const MAX_BACK_SNAP=12;

// ─── Iso ──────────────────────────────────────────────────────────────────────
let CX=0,CY=0;
const BASE=()=>Math.min(W,H);
const TW=()=>BASE()*0.038, TH=()=>TW()*0.52, TZ=()=>TW()*0.95;
function iso(wx,wy,wz=0){ return {x:CX+(wx-wy)*TW(), y:CY+(wx+wy)*TH()-wz*TZ()}; }

// ─── Draw helpers ─────────────────────────────────────────────────────────────
function fp(pts,c){ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.closePath();ctx.fillStyle=c;ctx.fill();}
function ep(pts,c,lw=1.05){ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.closePath();ctx.strokeStyle=c;ctx.lineWidth=lw;ctx.stroke();}
function ln(a,b,c,lw=0.8){ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.strokeStyle=c;ctx.lineWidth=lw;ctx.stroke();}
function nd(p,r,bg,s){ctx.beginPath();ctx.arc(p.x,p.y,Math.max(0.1,r),0,Math.PI*2);ctx.fillStyle=bg;ctx.fill();ctx.strokeStyle=s;ctx.lineWidth=r*.5;ctx.stroke();}
function dot(x,y,r,c){if(r<=0)return;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=c;ctx.fill();}

// ─── World math ───────────────────────────────────────────────────────────────
const midV =(a,b)=>a.map((v,i)=>(v+b[i])/2);
const lerpV=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const cenV =ns=>ns[0].map((_,i)=>ns.reduce((s,n)=>s+n[i],0)/ns.length);
const toC  =(ns,t)=>{const c=cenV(ns);return ns.map(n=>lerpV(n,c,t));};
const frC  =(ns,t)=>{const c=cenV(ns);return ns.map(n=>lerpV(c,n,t));};
const eOut =t=>1-(1-t)**3;
const eIn  =t=>t*t*t;
const nodeHalfX = ns => {
  let minX=Infinity,maxX=-Infinity;
  for(const [x,y] of ns){
    const px=x-y;
    if(px<minX) minX=px;
    if(px>maxX) maxX=px;
  }
  return (maxX-minX)*0.5;
};
const scaleNodes = (ns,f)=> ns.map(([x,y,z])=>[x*f,y*f,z*f]);
const TARGET_HALF_X=2*S;
const SIZE_MULT_BY_LEVEL=[0.9,0.9,0.9,0.9,0.8,0.8];

// ─── Node definitions ─────────────────────────────────────────────────────────
const gNRawFns=[
  ()=>[[0,-S,0],[S,S*.6,0],[-S,S*.6,0]],
  ()=>[[-S,-S,0],[S,-S,0],[S,S,0],[-S,S,0]],
  ()=>{const c=[[0,-S,0],[S,S*.6,0],[-S,S*.6,0]];return [...c,midV(c[0],c[1]),midV(c[1],c[2]),midV(c[2],c[0])];},
  ()=>{const q=[[-S,-S,0],[S,-S,0],[S,S,0],[-S,S,0]];return [...q,midV(q[0],q[1]),midV(q[1],q[2]),midV(q[2],q[3]),midV(q[3],q[0]),[0,0,0]];},
  ()=>[[-S,-S,0],[S,-S,0],[S,S,0],[-S,S,0],[-S,-S,HEIT],[S,-S,HEIT],[S,S,HEIT],[-S,S,HEIT]],
  ()=>[[-SL,-SL,0],[SL,-SL,0],[SL,SL,0],[-SL,SL,0],[0,-SL,HL],[SL,SL,HL],[-SL,SL,HL]],
];
const gN=lv=>gNRawFns.map((fn,i)=>()=>{
  const raw=fn();
  const hx=nodeHalfX(raw);
  if(hx<=0) return raw;
  const m=SIZE_MULT_BY_LEVEL[i] ?? 1;
  return scaleNodes(raw,(TARGET_HALF_X/hx)*m);
})[lv]();

// ─── Element renderer ─────────────────────────────────────────────────────────
function drawElem(lv,ns,alpha,P,scale=1){
  ctx.save(); ctx.globalAlpha=Math.max(0,alpha);
  if(scale!==1){ctx.translate(CX,CY);ctx.scale(scale,scale);ctx.translate(-CX,-CY);}
  const NR=BASE()*0.0065*(lv===5?1.35:1), NRS=NR*.62, LW=1.05;

  if(lv===0){ // CST
    const ps=ns.map(n=>iso(...n));
    fp(ps,P.top);ep(ps,P.edge,LW);
    const m01={x:(ps[0].x+ps[1].x)/2,y:(ps[0].y+ps[1].y)/2};
    const m12={x:(ps[1].x+ps[2].x)/2,y:(ps[1].y+ps[2].y)/2};
    const m20={x:(ps[2].x+ps[0].x)/2,y:(ps[2].y+ps[0].y)/2};
    ln(ps[2],m01,P.edge,LW*.7);ln(ps[0],m12,P.edge,LW*.7);ln(ps[1],m20,P.edge,LW*.7);
    ps.forEach(p=>nd(p,NR,P.edge,P.top));

  } else if(lv===1){ // QUAD4
    const ps=ns.map(n=>iso(...n));fp(ps,P.top);ep(ps,P.edge,LW);
    const mT={x:(ps[0].x+ps[1].x)/2,y:(ps[0].y+ps[1].y)/2};
    const mB={x:(ps[2].x+ps[3].x)/2,y:(ps[2].y+ps[3].y)/2};
    const mR={x:(ps[1].x+ps[2].x)/2,y:(ps[1].y+ps[2].y)/2};
    const mL={x:(ps[3].x+ps[0].x)/2,y:(ps[3].y+ps[0].y)/2};
    ln(mT,mB,P.edge,LW*.7);ln(mR,mL,P.edge,LW*.7);
    ps.forEach(p=>nd(p,NR,P.edge,P.top));

  } else if(lv===2){ // LST
    const ps=ns.map(n=>iso(...n));
    fp([ps[0],ps[3],ps[1],ps[4],ps[2],ps[5]],P.top);ep([ps[0],ps[3],ps[1],ps[4],ps[2],ps[5]],P.edge,LW);
    [[0,4],[1,5],[2,3]].forEach(([a,b])=>ln(ps[a],ps[b],P.edge,LW*.65));
    ps.slice(0,3).forEach(p=>nd(p,NR,P.edge,P.top));
    ps.slice(3).forEach(p=>nd(p,NRS,P.edge,P.left));

  } else if(lv===3){ // QUAD9
    const ps=ns.map(n=>iso(...n));
    fp([ps[0],ps[4],ps[1],ps[5],ps[2],ps[6],ps[3],ps[7]],P.top);
    ep([ps[0],ps[4],ps[1],ps[5],ps[2],ps[6],ps[3],ps[7]],P.edge,LW);
    ln(ps[4],ps[6],P.edge,LW*.65);ln(ps[5],ps[7],P.edge,LW*.65);
    ps.slice(0,4).forEach(p=>nd(p,NR,P.edge,P.top));
    ps.slice(4,8).forEach(p=>nd(p,NRS,P.edge,P.left));
    nd(ps[8],NRS,P.edge,P.left);

  } else if(lv===4){ // BRICK — all 5 visible faces
    const ps=ns.map(n=>iso(...n));
    const [b0,b1,b2,b3,t0,t1,t2,t3]=ps;
    // back faces first (partially visible, darker)
    fp([b3,b2,t2,t3],hexDark(P.left,0.5));  ep([b3,b2,t2,t3],P.edge,LW*.7);
    fp([b0,b3,t3,t0],hexDark(P.right,0.5)); ep([b0,b3,t3,t0],P.edge,LW*.7);
    // front faces
    fp([b0,b1,t1,t0],P.left);  ep([b0,b1,t1,t0],P.edge,LW);
    fp([b1,b2,t2,t1],P.right); ep([b1,b2,t2,t1],P.edge,LW);
    fp([t0,t1,t2,t3],P.top);   ep([t0,t1,t2,t3],P.edge,LW);
    [[b0,t0],[b1,t1],[b2,t2],[b3,t3]].forEach(([a,b])=>ln(a,b,P.edge,LW*.75));
    [b0,b1,b2,b3,t0,t1,t2,t3].forEach(p=>nd(p,NR,P.edge,P.top));

  } else { // LADRUNO 1.5x — all faces
    const ps=ns.map(n=>iso(...n));
    const [b0,b1,b2,b3,t0,t1,t2]=ps;
    // back faces first
    fp([b3,b2,t2],hexDark(P.top,0.5));    ep([b3,b2,t2],P.edge,LW*.7);
    fp([b3,b2,t1,t2],hexDark(P.left,0.5));ep([b3,b2,t1,t2],P.edge,LW*.7);
    fp([b0,b3,t2,t0],hexDark(P.right,0.5));ep([b0,b3,t2,t0],P.edge,LW*.7);
    // front faces
    fp([b0,b1,t0],P.left);    ep([b0,b1,t0],P.edge,LW);
    fp([b1,b2,t1,t0],P.right);ep([b1,b2,t1,t0],P.edge,LW);
    fp([t0,t1,t2],P.top);     ep([t0,t1,t2],P.edge,LW);
    [[b0,t0],[b1,t0],[b2,t1],[b3,t2]].forEach(([a,b])=>ln(a,b,P.edge,.8));
    ln(b2,b3,P.edge,.7);ln(b3,b0,P.edge,.7);ln(t0,t2,P.edge,.7);
    [b0,b1,b2,b3,t0,t1,t2].forEach(p=>nd(p,NR,P.edge,P.top));
  }
  ctx.restore();
}

// ─── Background layers ────────────────────────────────────────────────────────
function drawSky(){
  const g=ctx.createLinearGradient(0,0,0,GY()*.9);
  g.addColorStop(0,'#07070f');g.addColorStop(1,'#0f0f22');
  ctx.fillStyle=g;ctx.fillRect(0,0,W,GY());
}
function drawStars(elapsed){
  for(let i=0;i<90;i++){
    const sx=sr(i*7+1)*W,sy=sr(i*7+2)*GY()*.82;
    const tw=Math.sin(elapsed*1.8+i*2.3)*.5+.5;
    dot(sx,sy,Math.max(0.1,sr(i*7+3)*1.2+.4),`rgba(180,170,210,${(.06+tw*.14).toFixed(2)})`);
  }
}
function drawMountains(wo){
  const off=wo*.15; // slow parallax
  for(let i=0;i<7;i++){
    const mx=((i*260-off%260+260)%260)*3.8;
    const mh=55+sr(i)*55,mw=80+sr(i+1)*70;
    ctx.fillStyle='#111128';
    ctx.beginPath();ctx.moveTo(mx-mw,GY()*.74);ctx.lineTo(mx,GY()*.74-mh);ctx.lineTo(mx+mw,GY()*.74);
    ctx.closePath();ctx.fill();
  }
}
function drawClouds(wo,elapsed){
  const off=wo*.3;
  for(let i=0;i<6;i++){
    const cx2=((i*310-off%310+310)%310)*3.2+20;
    const cy2=GY()*.16+sr(i*5)*GY()*.26;
    const bob=Math.sin(elapsed*.6+i*1.8)*5;
    [0,-14,20,-18].forEach((ox,j)=>{
      ctx.beginPath();ctx.arc(cx2+ox,cy2+bob,[22,15,14,13][j],0,Math.PI*2);
      ctx.fillStyle='rgba(18,18,34,0.5)';ctx.fill();
    });
  }
}
function drawGround(wo){
  const gy=GY(),DS=13,DR=1.7,off=wo%DS;
  const g=ctx.createLinearGradient(0,gy,0,H);
  g.addColorStop(0,'#191208');g.addColorStop(1,'#0c0904');
  ctx.fillStyle=g;ctx.fillRect(0,gy,W,H-gy);
  for(let sx=-DS+(DS-off%DS);sx<=W+DS;sx+=DS){
    dot(sx,gy,DR*1.4,'rgba(60,48,30,0.65)');
    for(let sy=gy+DS*.5;sy<=H;sy+=DS){
      const depth=(sy-gy)/(H-gy);
      const wave=Math.sin((sx+wo)*.05+sy*.07)*.5+.5;
      const a=Math.min(.78,.28+depth*.36+wave*.1);
      const b=Math.round(35+depth*8+wave*4);
      dot(sx,sy,DR,`rgba(${b+3},${b},${Math.round(b*.8)},${a.toFixed(2)})`);
    }
  }
}

// ─── World objects ────────────────────────────────────────────────────────────
const TREE_COL='#5a9a5a',PIPE_COL='#4a8a4a',PIPE_HI='#6aaa6a';

function drawTree(sx,h,big,gy,wx){
  const cr=(big?22:15)+h*.22,trH=h*.42;
  for(let ty=gy;ty>gy-trH;ty-=5) dot(sx,ty,big?4.5:3,'#5c3e1e');
  const fy=gy-trH-cr*.55;
  for(let a=0;a<18;a++){
    const ang=a/18*Math.PI*2,rr=cr*(.5+sr(a*3+Math.round(wx))*.5); // stable: world x
    dot(sx+Math.cos(ang)*rr,fy+Math.sin(ang)*rr*.72,big?4:3.2,TREE_COL);
  }
  dot(sx,fy,cr*.42,'#4a8a4a');
}
function drawPipe(sx,h,gy){
  ctx.fillStyle=PIPE_COL;ctx.fillRect(sx-PIPE_W/2,gy-h,PIPE_W,h-PIPE_CAP_H);
  ctx.fillStyle=PIPE_HI;ctx.fillRect(sx-PIPE_W/2,gy-h,PIPE_W*.2,h-PIPE_CAP_H);
  ctx.fillStyle=PIPE_COL;ctx.fillRect(sx-PIPE_W/2-4,gy-h-PIPE_CAP_H,PIPE_CAP_W,PIPE_CAP_H);
  ctx.fillStyle=PIPE_HI;ctx.fillRect(sx-PIPE_W/2-4,gy-h-PIPE_CAP_H,PIPE_CAP_W*.2,PIPE_CAP_H);
}

function pipeHeight(wx){ return 50+sr(wx+7)*.3*30+15; }
function pipeTopY(wx,gy){ return gy-pipeHeight(wx)-PIPE_CAP_H; }
function elemHalfWidthPx(lv=elemLevel){
  return nodeHalfX(gN(lv))*TW();
}
function eachPipeInRange(start,end,fn){
  for(let wx=Math.ceil((start-PIPE_START)/PIPE_STEP)*PIPE_STEP+PIPE_START;wx<=end;wx+=PIPE_STEP) fn(wx);
}
function pipeAtWorldX(worldX,gy,half=PIPE_CAP_HALF){
  const i0=Math.floor((worldX-PIPE_START)/PIPE_STEP);
  let best=null;
  for(let i=i0-1;i<=i0+1;i++){
    const wx=i*PIPE_STEP+PIPE_START;
    if(wx<PIPE_START) continue;
    const dx=Math.abs(worldX-wx);
    if(dx>half) continue;
    const cand={wx,dx,topY:pipeTopY(wx,gy)};
    if(!best||cand.dx<best.dx) best=cand;
  }
  return best;
}
function landingPipeAtWorld(gy){
  const halfElem=elemHalfWidthPx();
  const elemLeft=worldOff-halfElem;
  const elemRight=worldOff+halfElem;
  let best=null;
  eachPipeInRange(elemLeft-PIPE_CAP_HALF-40,elemRight+PIPE_CAP_HALF+40,wx=>{
    const left=wx-PIPE_CAP_HALF;
    const right=wx+PIPE_CAP_HALF;
    const overlap=Math.min(elemRight,right)-Math.max(elemLeft,left);
    if(overlap<=Math.max(4,halfElem*0.2)) return;
    const cand={wx,dx:Math.abs(worldOff-wx),topY:pipeTopY(wx,gy)};
    if(!best||cand.dx<best.dx) best=cand;
  });
  return best;
}
function drawMonster(sx,gy,elapsed,idx,stomped,stompT){
  let my=gy-14+Math.sin(elapsed*5+idx)*3,sc=1,a=1;
  if(stomped){sc=1-stompT*2;a=1-stompT*1.8;if(sc<=0)return;}
  ctx.save();ctx.globalAlpha=Math.max(0,a);
  ctx.translate(sx,my);ctx.scale(sc,sc);ctx.translate(-sx,-my);
  for(let da=0;da<12;da++){const ang=da/12*Math.PI*2;dot(sx+Math.cos(ang)*9,my+Math.sin(ang)*8,3.5,'#c07898');}
  dot(sx,my,10,'#c07090');
  dot(sx-4,my-3,2.5,'#fff');dot(sx+4,my-3,2.5,'#fff');
  dot(sx-4,my-3,1.2,'#301028');dot(sx+4,my-3,1.2,'#301028');
  dot(sx-5,gy-3,4,'#a05878');dot(sx+5,gy-3,4,'#a05878');
  ctx.restore();
}
function drawKBlock(sx,gy,elapsed,done){
  if(done)return;
  const by=gy,bs=K_BLOCK_SIZE;
  const g=ctx.createRadialGradient(sx,by,0,sx,by,bs*1.8);
  g.addColorStop(0,'rgba(240,224,60,0.14)');g.addColorStop(1,'rgba(240,224,60,0)');
  ctx.fillStyle=g;ctx.fillRect(sx-bs*2,by-bs*2,bs*4,bs*4);
  ctx.fillStyle='#f0e060';ctx.fillRect(sx-bs/2,by-bs/2,bs,bs);
  ctx.strokeStyle='#c0a010';ctx.lineWidth=1;ctx.strokeRect(sx-bs/2,by-bs/2,bs,bs);
  ctx.fillStyle='rgba(255,255,200,0.35)';ctx.fillRect(sx-bs/2+2,by-bs/2+2,bs-4,6);
  ctx.fillStyle='#302010';ctx.font=`bold ${Math.round(bs*.54)}px 'DM Mono',monospace`;
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('xi',sx,by+1);
}

// ─── Flash helper ─────────────────────────────────────────────────────────────
function showFlash(text,color,dur=900){
  flashEl.style.color=color;flashEl.textContent=text;
  flashEl.style.transition='none';flashEl.style.opacity='1';
  setTimeout(()=>{flashEl.style.transition=`opacity ${dur*.5}ms`;flashEl.style.opacity='0';},dur);
}

// ─── State ────────────────────────────────────────────────────────────────────
let worldOff=0,elemLevel=0;
let state='walk',stateT=0; // walk|playerJump|kJump|powerPulse|collapse|expand|finalJump|fadeOut
let moveLeft=false,moveRight=false;
const MOVE_SPEED=185;
let onPipeWx=null;
let jumpBaseY=0;
let prevJumpFootY=null;
let prevJumpHeadY=null;
let airJumpsUsed=0;
const kHitAt=new Map();
const kCooldownUntil=new Map();

function elemFootOffset(lv=elemLevel){
  const ns=gN(lv);
  let maxY=-Infinity;
  for(const [x,y,z] of ns){
    const py=(x+y)*TH()-z*TZ();
    if(py>maxY) maxY=py;
  }
  return maxY+10;
}
function elemHeadOffset(lv=elemLevel){
  const ns=gN(lv);
  let minY=Infinity;
  for(const [x,y,z] of ns){
    const py=(x+y)*TH()-z*TZ();
    if(py<minY) minY=py;
  }
  return minY;
}
function centerYForSupport(topY,lv=elemLevel){ return topY-elemFootOffset(lv); }
function footYFromCenter(cy,lv=elemLevel){ return cy+elemFootOffset(lv); }
function syncPipeSupport(){
  if(onPipeWx===null) return;
  const halfElem=elemHalfWidthPx();
  const left=onPipeWx-PIPE_CAP_HALF-PIPE_SIDE_PAD;
  const right=onPipeWx+PIPE_CAP_HALF+PIPE_SIDE_PAD;
  const elemLeft=worldOff-halfElem;
  const elemRight=worldOff+halfElem;
  if(elemRight<=left-PIPE_LEAVE_GRACE||elemLeft>=right+PIPE_LEAVE_GRACE) onPipeWx=null;
}
function currentSupportTopY(gy){ return onPipeWx===null?gy:pipeTopY(onPipeWx,gy); }
function clampWorldMove(nextWorldOff,footY,gy,skipWx=null){
  if(nextWorldOff===worldOff) return nextWorldOff;
  const dir=Math.sign(nextWorldOff-worldOff);
  const halfElem=elemHalfWidthPx();
  let resolved=nextWorldOff;
  const prevLeft=worldOff-halfElem;
  const prevRight=worldOff+halfElem;
  let blocked=false;
  eachPipeInRange(Math.min(worldOff,nextWorldOff)-80,Math.max(worldOff,nextWorldOff)+80,wx=>{
    if(skipWx!==null&&wx===skipWx) return;
    const topY=pipeTopY(wx,gy);
    const canClearTop=footY<=topY+PIPE_LAND_TOL;
    if(canClearTop) return;
    const left=wx-PIPE_CAP_HALF-PIPE_SIDE_PAD;
    const right=wx+PIPE_CAP_HALF+PIPE_SIDE_PAD;
    const nextLeft=resolved-halfElem;
    const nextRight=resolved+halfElem;
    const overlaps=nextRight>left&&nextLeft<right;
    if(!overlaps) return;
    blocked=true;
    if(dir>0&&prevRight<=left) resolved=Math.min(resolved,left-halfElem-PIPE_COLLISION_EPS);
    else if(dir<0&&prevLeft>=right) resolved=Math.max(resolved,right+halfElem+PIPE_COLLISION_EPS);
    else if(dir>0) resolved=Math.min(resolved,left-halfElem-PIPE_COLLISION_EPS);
    else if(dir<0) resolved=Math.max(resolved,right+halfElem+PIPE_COLLISION_EPS);
  });
  resolved=Math.max(0,resolved);
  if(blocked){
    if(dir>0&&resolved<=worldOff+0.2) return worldOff;
    if(dir<0&&resolved>=worldOff-0.2) return worldOff;
  }
  return resolved;
}
function tryLandOnPipe(gy,footY,prevFootY){
  const hit=landingPipeAtWorld(gy);
  if(!hit) return false;
  const crossedDown=prevFootY===null?footY>=hit.topY-1:(prevFootY<hit.topY-1&&footY>=hit.topY-1);
  if(!crossedDown||footY>hit.topY+PIPE_LAND_TOL) return false;
  onPipeWx=hit.wx;
  return true;
}
function resolveGroundPipeOverlap(gy,prevWorldOff=worldOff,preferredDir=0){
  // Deterministic depenetration after landing.
  // Keeps collisions always solid without ignore heuristics.
  const halfElem=elemHalfWidthPx();
  const footY=gy;
  const prevLeft=prevWorldOff-halfElem;
  const prevRight=prevWorldOff+halfElem;
  eachPipeInRange(worldOff-PIPE_STEP,worldOff+PIPE_STEP,wx=>{
    const topY=pipeTopY(wx,gy);
    if(footY<=topY+PIPE_LAND_TOL) return;
    const left=wx-PIPE_CAP_HALF-PIPE_SIDE_PAD;
    const right=wx+PIPE_CAP_HALF+PIPE_SIDE_PAD;
    const elemLeft=worldOff-halfElem;
    const elemRight=worldOff+halfElem;
    if(elemRight>left && elemLeft<right){
      const snapLeft=left-halfElem-PIPE_COLLISION_EPS;
      const snapRight=right+halfElem+PIPE_COLLISION_EPS;
      if(prevRight<=left) worldOff=snapLeft;
      else if(prevLeft>=right) worldOff=snapRight;
      else if(preferredDir>0){
        const back=worldOff-snapLeft;
        const fwd=snapRight-worldOff;
        worldOff=(back>MAX_BACK_SNAP&&fwd<PIPE_STEP*0.75)?snapRight:snapLeft;
      } else if(preferredDir<0){
        const back=snapRight-worldOff;
        const fwd=worldOff-snapLeft;
        worldOff=(back>MAX_BACK_SNAP&&fwd<PIPE_STEP*0.75)?snapLeft:snapRight;
      } else {
        worldOff=Math.abs(worldOff-snapLeft)<Math.abs(worldOff-snapRight)?snapLeft:snapRight;
      }
    }
  });
  worldOff=Math.max(0,worldOff);
}
function tryHitKBlock(kwx,idx,sx,gy,headY,prevHeadY,now){
  if(idx!==elemLevel || state!=='playerJump') return false;
  const cooldownUntil=kCooldownUntil.get(kwx) || 0;
  if(now<cooldownUntil) return false;
  const by=gy-K_BLOCK_RISE+Math.sin(now*2.2+sx*.008)*K_BLOCK_BOB;
  const underside=by+K_BLOCK_SIZE*0.5;
  const hitX=Math.abs(sx-EX())<K_BLOCK_SIZE*0.8;
  const crossedUp=prevHeadY!==null && prevHeadY>underside && headY<=underside;
  if(!hitX || !crossedUp) return false;
  kCooldownUntil.set(kwx,now+K_HIT_COOLDOWN);
  kHitAt.set(kwx,now);
  const rewarded=Math.random()<K_REWARD_CHANCE;
  if(rewarded){
    collected.add(kwx);
    pendingLevel=elemLevel+1;
    state='kJump';stateT=0;
    for(const m of monsters){
      if(!m.stomped&&Math.abs((m.wx-worldOff+EX())-EX())<100){m.stomped=true;m.stompT=0;}
    }
    showFlash('k · STIFFNESS MATRIX',PAL[pendingLevel].top,1000);
    for(let i=0;i<24;i++) sparkles.push({x:EX(),y:by,vx:(Math.random()-.5)*180,vy:-Math.random()*140-20,life:1});
  } else {
    showFlash('xi · no k yet', '#e0c060', 650);
    for(let i=0;i<10;i++) sparkles.push({x:EX(),y:by,vx:(Math.random()-.5)*120,vy:-Math.random()*90-10,life:0.65});
  }
  return true;
}
function beginPlayerJump(){
  const gy=GY();
  jumpBaseY=centerYForSupport(currentSupportTopY(gy));
  prevJumpFootY=footYFromCenter(jumpBaseY);
  prevJumpHeadY=jumpBaseY+elemHeadOffset();
  airJumpsUsed=0;
  onPipeWx=null;
  state='playerJump';
  stateT=0;
}
function triggerAirJump(){
  if(state!=='playerJump' || airJumpsUsed>=1) return false;
  jumpBaseY=CY;
  prevJumpFootY=footYFromCenter(jumpBaseY);
  prevJumpHeadY=jumpBaseY+elemHeadOffset();
  airJumpsUsed+=1;
  onPipeWx=null;
  stateT=0;
  return true;
}
function currentElemHeadY(){
  if(state==='playerJump') return CY+elemHeadOffset();
  return centerYForSupport(currentSupportTopY(GY()))+elemHeadOffset();
}

window.addEventListener('keydown',e=>{
  if(e.code==='Space'){
    e.preventDefault();
    if(e.repeat) return;
    if(state==='walk') beginPlayerJump();
    else if(state==='playerJump') triggerAirJump();
    return;
  }
  if(e.code==='ArrowLeft'){ e.preventDefault(); moveLeft=true; }
  if(e.code==='ArrowRight'){ e.preventDefault(); moveRight=true; }
},{passive:false});

window.addEventListener('keyup',e=>{
  if(e.code==='Space') e.preventDefault();
  if(e.code==='ArrowLeft'){ e.preventDefault(); moveLeft=false; }
  if(e.code==='ArrowRight'){ e.preventDefault(); moveRight=false; }
},{passive:false});
let pendingLevel=0;
let monsters=[],sparkles=[];
const collected=new Set();
let ladrunoWalkDist=0; // distance walked as LADRUNO before final jump

function initMonsters(){
  monsters=[];
  for(let wx=-400;wx<3000;wx+=340){
    if(K_POSITIONS.some(k=>Math.abs(k-wx)<130))continue;
    monsters.push({wx,stomped:false,stompT:0});
  }
}
initMonsters();

function elemBaseY(){
  return centerYForSupport(GY());
}
function getElemY(st,sT){
  const base=elemBaseY();
  if(st==='walk') return base+Math.sin(Date.now()*.008)*3.5;
  if(st==='playerJump'){const p=sT/PLAYER_JUMP_D;return base-JUMP_H*4*p*(1-p);}
  if(st==='kJump'){const p=sT/K_JUMP_D;return base-JUMP_H*4*p*(1-p);}
  if(st==='finalJump'){const p=sT/1.2;return base-160*4*p*(1-p);}
  return base;
}

// ─── Main loop ────────────────────────────────────────────────────────────────
let lastT=null;
const t0=performance.now();

function frame(now){
  const elapsed=(now-t0)/1000;
  const dt=lastT?Math.min(.05,(now-lastT)/1000):.016;
  lastT=now;

  ctx.fillStyle='#07070f';ctx.fillRect(0,0,W,H);
  drawSky();drawStars(elapsed);drawMountains(worldOff);drawClouds(worldOff,elapsed);
  drawGround(worldOff);

  const gy=GY(),ex=EX();

  // ── Trees (slow parallax: 0.72x world speed) ──────────────────────────────
  const treeOff=worldOff*0.72;
  const viewS=treeOff-100,viewE=treeOff+W+100;
  for(let wx=Math.floor(viewS/150)*150;wx<=viewE;wx+=150){
    const sx=(wx-treeOff)+ex;
    if(sx<-80||sx>W+80)continue;
    drawTree(sx,38+sr(wx)*.3*28+6,sr(wx)>.65,gy,wx);
  }

  // ── Pipes (world speed) ───────────────────────────────────────────────────
  const pViewS=worldOff-100,pViewE=worldOff+W+100;
  for(let wx=Math.floor((pViewS-PIPE_START)/PIPE_STEP)*PIPE_STEP+PIPE_START;wx<=pViewE;wx+=PIPE_STEP){
    const sx=wx-worldOff+ex;
    if(sx<-80||sx>W+80)continue;
    drawPipe(sx,pipeHeight(wx),gy);
  }

  // ── [K] blocks ────────────────────────────────────────────────────────────
  for(const kwx of K_POSITIONS){
    const kIdx=K_POSITIONS.indexOf(kwx);
    if(collected.has(kwx)&&elemLevel>kIdx)continue;
    const sx=kwx-worldOff+ex;
    if(sx<-100||sx>W+100)continue;
    const lastHit=kHitAt.get(kwx) || -99;
    const bump=Math.max(0,1-(elapsed-lastHit)/0.14);
    const by=gy-K_BLOCK_RISE+Math.sin(elapsed*2.2+sx*.008)*K_BLOCK_BOB+bump*8;
    drawKBlock(sx,by,elapsed,collected.has(kwx));
  }

  // ── Monsters ──────────────────────────────────────────────────────────────
  for(const m of monsters){
    const sx=m.wx-worldOff+ex;
    if(sx<-60||sx>W+80)continue;
    if(m.stomped)m.stompT+=dt;
    drawMonster(sx,gy,elapsed,Math.round(m.wx),m.stomped,m.stompT);
  }

  // ── Shadow ────────────────────────────────────────────────────────────────
  const shadowY=(state==='walk'&&onPipeWx!==null)?pipeTopY(onPipeWx,gy):gy;
  const g2=ctx.createRadialGradient(ex,shadowY,2,ex,shadowY,24);
  g2.addColorStop(0,'rgba(0,0,0,0.3)');g2.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=g2;ctx.fillRect(ex-26,shadowY-8,52,20);

  // ── Element state machine ─────────────────────────────────────────────────
  const pal=PAL[elemLevel];

  if(state==='walk'){
    syncPipeSupport();
    const prevWorldOff=worldOff;
    const moveDir=(moveRight?1:0)-(moveLeft?1:0);
    const supportTopY=currentSupportTopY(gy);
    worldOff=clampWorldMove(worldOff+moveDir*MOVE_SPEED*dt,supportTopY,gy,onPipeWx);
    if(onPipeWx===null) resolveGroundPipeOverlap(gy,prevWorldOff,moveDir);
    syncPipeSupport();
    CX=ex;CY=centerYForSupport(currentSupportTopY(gy))+Math.sin(Date.now()*.008)*3.5;
    drawElem(elemLevel,gN(elemLevel),1,pal,1);

  } else if(state==='playerJump'){
    const prevWorldOff=worldOff;
    const moveDir=(moveRight?1:0)-(moveLeft?1:0);
    stateT+=dt;
    const p=Math.min(1,stateT/PLAYER_JUMP_D);
    const arc=JUMP_H*4*p*(1-p);
    const jumpCY=jumpBaseY-arc;
    const jumpFootY=footYFromCenter(jumpCY);
    const jumpHeadY=jumpCY+elemHeadOffset();
    worldOff=clampWorldMove(worldOff+moveDir*MOVE_SPEED*dt*PLAYER_JUMP_MOVE_MULT,jumpFootY,gy,onPipeWx);
    for(const kwx of K_POSITIONS){
      if(collected.has(kwx)) continue;
      const kIdx=K_POSITIONS.indexOf(kwx);
      const sx=kwx-worldOff+ex;
      if(sx<-140||sx>W+140) continue;
      if(tryHitKBlock(kwx,kIdx,sx,gy,jumpHeadY,prevJumpHeadY,elapsed)) break;
    }
    CX=ex;CY=jumpCY;
    drawElem(elemLevel,gN(elemLevel),1,pal,1);
    if(p>0.5&&tryLandOnPipe(gy,jumpFootY,prevJumpFootY)){
      state='walk';stateT=0;
      airJumpsUsed=0;
    } else if(stateT>=PLAYER_JUMP_D){
      state='walk';stateT=0;
      resolveGroundPipeOverlap(gy,prevWorldOff,moveDir);
      airJumpsUsed=0;
    }
    prevJumpFootY=jumpFootY;
    prevJumpHeadY=jumpHeadY;

  } else if(state==='kJump'){
    worldOff+=SCROLL*dt*.5;stateT+=dt;
    CX=ex;CY=getElemY('kJump',stateT);
    drawElem(elemLevel,gN(elemLevel),1,pal,1);
    if(stateT>=K_JUMP_D){state='powerPulse';stateT=0;}

  } else if(state==='powerPulse'){
    worldOff+=SCROLL*dt*.1;stateT+=dt;
    const pd=0.52,pt=stateT/pd;
    const sc=pt<0.4?1+(pt/0.4)*0.55:1.55-(pt-0.4)/0.6*0.55;
    CX=ex;CY=elemBaseY();
    drawElem(elemLevel,gN(elemLevel),1,pal,Math.max(0.01,sc));
    if(stateT>=pd){state='collapse';stateT=0;}

  } else if(state==='collapse'){
    worldOff+=SCROLL*dt*.15;stateT+=dt;
    const t=eIn(Math.min(1,stateT/.34));
    CX=ex;CY=elemBaseY();
    drawElem(elemLevel,toC(gN(elemLevel),t),1-t*.35,pal,1);
    if(stateT>=.34){elemLevel=pendingLevel;state='expand';stateT=0;}

  } else if(state==='expand'){
    worldOff+=SCROLL*dt*.15;stateT+=dt;
    const t=eOut(Math.min(1,stateT/.55));
    CX=ex;CY=elemBaseY();
    drawElem(elemLevel,frC(gN(elemLevel),t),.15+t*.85,PAL[elemLevel],1);
    if(stateT>=.55){
      state='walk';stateT=0;
      if(elemLevel===5){
        showFlash('EPIC LADRUNO UNLOCKED',PAL[5].top,2200);
        for(let i=0;i<30;i++) sparkles.push({x:ex,y:elemBaseY(),vx:(Math.random()-.5)*220,vy:-Math.random()*160-30,life:1.2});
      }
    }

  } else if(state==='finalJump'){
    worldOff+=SCROLL*dt*.4;stateT+=dt;
    CX=ex;CY=getElemY('finalJump',stateT);
    drawElem(5,gN(5),1,PAL[5],1);
    // Sparkle trail during jump
    if(Math.random()<0.4) sparkles.push({x:ex+(Math.random()-.5)*10,y:CY+20,vx:(Math.random()-.5)*30,vy:20+Math.random()*30,life:.6});
    if(stateT>=1.2){state='fadeOut';stateT=0;}

  } else if(state==='fadeOut'){
    stateT+=dt;
    CX=ex;CY=elemBaseY();
    drawElem(5,gN(5),Math.max(0,1-stateT/1.2),PAL[5],1);
    fadeEl.style.opacity=Math.min(1,stateT/1.2);
    if(stateT>=1.3){
      // Reset
      worldOff=0;elemLevel=0;state='walk';stateT=0;
      ladrunoWalkDist=0;collected.clear();kHitAt.clear();kCooldownUntil.clear();initMonsters();sparkles=[];
      fadeEl.style.transition='opacity 0.6s';
      fadeEl.style.opacity=0;
    }
  }

  if(state!=='playerJump'){
    const headLv=(state==='finalJump'||state==='fadeOut')?5:elemLevel;
    prevJumpHeadY=CY+elemHeadOffset(headLv);
  }

  // ── Sparkles ──────────────────────────────────────────────────────────────
  sparkles=sparkles.filter(s=>s.life>0);
  for(const s of sparkles){
    s.x+=s.vx*dt;s.y+=s.vy*dt;s.vy+=190*dt;s.life-=dt*1.6;
    if(s.life<=0)continue;
    dot(s.x,s.y,Math.max(0.1,2.8*s.life),`rgba(240,220,70,${(s.life*.85).toFixed(2)})`);
  }

  hudEl.textContent=ELEM_NAMES[elemLevel];
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
