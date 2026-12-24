// Observed elevations from the August campus walk. Proportions and
// elements outside the reference frame are estimates. Local +z faces out.
function stageShading({face}) {
  for (const s of [-1,1]) for (const z of [1.55,3.83]) {
    const front=(top,fromInner)=>{
      const inner=top ? 4.63 : 5.045;
      return [s*(inner+fromInner),top?3.8:0,
        z+(top ? .31 : .19)+.005];
    };
    const reveal=(top,fromFront)=>[
      s*((top?4.63:5.045)-.005),top?3.8:0,
      z+(top ? .31 : .19)-fromFront
    ];
    face(0x989585,front(false,0),front(false,.078),
      front(true,.115),front(true,0));
    face(0x9d9d94,reveal(false,0),reveal(true,0),
      reveal(true,.14),reveal(false,.082));
    face(0xcec9bb,reveal(false,.082),reveal(true,.14),
      reveal(true,.62),reveal(false,.38));
  }
}

function noticeFrame({box}) {
  const x=-4.55,y=1.30,w=3.05,h=1.43,t=.055;
  const edge=0x704a32,field=0x193d2d;
  box(0x173327,x,y,.015,w,h,.028);
  box(field,x,y,.033,w-2*t,h-2*t,.014);
  for(const s of [-1,1]){
    box(edge,x+s*(w-t)/2,y,.036,t,h,.028);
    box(s>0?0x3b5846:edge,x,y+s*(h-t)/2,.036,w-2*t,t,.028);
  }
}

function pierCourses({face}) {
  const lo=.065, hi=7.595, n=34, step=(hi-lo)/n, z=.312;
  const mortar=[0xb4957e,0xbda18a,0xac8e78];
  for(const x of [-8.09,-4.95,4.95,8.09]){
    const joint=(l,r,a,b,c)=>face(c,
      [x+l,a,z],[x+r,a,z],[x+r,b,z],[x+l,b,z]);
    for(let i=0;i<n;i++){
      const y=lo+i*step, next=y+step;
      if(i) joint(-.221,.221,y-.007,y+.007,mortar[i%3]);
      const offset=i%2?.105:-.105;
      joint(offset-.007,offset+.007,y+.007,next-.007,
        mortar[(i+1)%3]);
    }
  }
}

function rampTrim({face}) {
  const L=-2.64,R=-1.46,F=-.35,K=-3.82,B=-4.42;
  const y=z=>.42*Math.min(1,Math.max(0,(F-z)/(F-K)));
  const strip=(c,a,b,f,k,h)=>face(c,
    [a,y(f)+h,f],[b,y(f)+h,f],[b,y(k)+h,k],[a,y(k)+h,k]);
  for (const [a,b] of [[L,L+.055],[R-.055,R]]) {
    strip(0xb3aa96,a,b,F,K,.008);
    strip(0xc1b9a8,a,b,K,B,.008);
  }
  strip(0xc7beaa,L+.055,R-.055,F,F-.09,.009);
  strip(0x959081,L+.055,R-.055,K,K-.025,.009);
  strip(0xb8af9d,L+.055,R-.055,B+.085,B,.009);
}

function atiTrim({box,beam}) {
  for (const x of [-4.26,4.26]) {
    const y=1.24, rim=0xc1c4ba, dark=0x303b36;
    box(dark,x,y,.521,1.07,.74,.008);
    for (const s of [-1,1]) {
      box(rim,x,y+s*.356,.535,1.07,.028,.020);
      box(rim,x+s*.521,y,.535,.028,.684,.020);
    }
    box(rim,x+.012,y,.535,.026,.684,.020);
    for(let j=-4;j<=4;j++)
      box(0x929e94,x+.268,y+j*.067,.536,.454,.016,.016);
    const p=a=>[x-.253+.213*Math.cos(a),y+.213*Math.sin(a),.532];
    for(let i=0;i<12;i++)
      beam(0x89958b,p(i*Math.PI/6),p((i+1)*Math.PI/6),.017);
    for(let j=-3;j<=3;j++)
      box(0xa6b0a6,x-.253,y+j*.058,.538,
          2*Math.sqrt(.199**2-(j*.058)**2),.010,.014);
    box(0xa6b0a6,x-.253,y,.538,.010,.398,.014);
  }
}

export function stageFront({box,beam,face}){
  stageShading({face});
  const white=0xf2f0e7, shade=0xd9dcd5, zinc=0xb8c3bd, green=0x193c2c;
  box(white,0,3.94,0,12.70,.28,9.80);
  box(0xf8f7ef,0,3.98,4.92,12.70,.085,.20);
  box(shade,0,3.79,4.72,12.65,.075,.28);
  box(white,0,4.28,-.24,12.18,.40,8.63);
  box(0xf7f6ee,0,4.62,-.49,11.53,.28,7.76);
  box(white,0,4.791,-.54,11.63,.063,7.85);
  for(const s of [-1,1])for(const z of [3.83,1.55]){
    const ring=(x,y,w,d)=>[[-1,-1],[1,-1],[1,1],[-1,1]]
      .map(([a,b])=>[x+a*w/2,y,z+b*d/2]);
    const A=ring(s*5.20,0,.31,.38), B=ring(s*5.24,3.80,1.22,.62);
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      face(i===0?shade:white,A[i],A[j],B[j]);
      face(i===0?shade:white,A[i],B[j],B[i]);
    }
  }
  // Long folded chevrons on both sides of the center doors.
  for(const side of [-1,1]){
    for(let i=0;i<=4;i++)box(green,side*(.94+i*1.025),1.87,-3,.071,3.62,.135);
    for(let j=0;j<10;j++)for(let i=0;i<4;i++){
      const point=k=>[side*(.94+k*1.025),.09+.337*j+(k%2)*.34,-2.97];
      beam(j%3?0x417b5c:0x53816d,point(i),point(i+1),.113);
    }
  }
  for(const s of [-1,1]){
    const x=s*5.63;
    for(const z of [-1.60,.55,2.49,4.35])box(zinc,x,.51,z,.065,1.02,.065);
    for(const y of [.51,1.02])beam(zinc,[x,y,-1.61],[x,y,4.37],.052);
  }
}

export function nstpFront({box,face}){
  const sand=0xdcc083,green=0x856938,trim=0x3b5240,edge=0x162c24;
  const b=(c,x,y,z,w,h,d)=>box(c,x,y,z,w,h,d);
  b(sand,0,2.05,.014,13.2,2.40,.028);
  noticeFrame({box});
  b(green,0,3.16,.154,13.2,.18,.308);
  b(trim,0,3.197,.29,13.2,.045,.105);
  const X=.24,W=1.37,H=2.71,frame=0x413027,dark=0x211d1b;
  b(frame,X,H/2,.062,W,H,.114);
  b(dark,X,1.34,.125,W-.21,2.64,.018);
  for(const s of [-1,1]){
    const L=X+s*.306;
    b(0x50352c,L,1.127,.141,.597,2.172,.035);
    for(let i=0;i<5;i++) {
      b([0x6c4739,0x634032,0x5e3c31][(i+(s>0?1:0))%3],
        L+(i-2)*.109,1.125,.169,.102,2.115,.025);
    }
    b(0x8b7151,X+s*.12,1.05,.216,.032,.145,.054);
  }
  b(frame,X,2.236,.145,W-.14,.11,.072);
  for(let i=0;i<5;i++)b(0xb48b56,X,2.312+i*.066,.151,W-.25,.038,.043);
  const ay=1.975,Wj=1.22,Hj=1.29;
  for(const x of [-2.37,-1.07,2.34]){
    b(edge,x,ay,.071,Wj,Hj,.117);
    b(0x6d7f68,x,ay,.128,Wj-.15,Hj-.15,.028);
    for(let j=0;j<8;j++){
      const y=ay-.48+j*.132,a=x-Wj/2+.09,d=x+Wj/2-.09;
      face(j%2?0xc5c7b0:0xd2d3bd,[a,y+.056,.154],[d,y+.056,.154],[d,y-.048,.203],[a,y-.048,.203]);
      b(0x8b9480,x,y-.058,.199,Wj-.18,.020,.019);
    }
    b(trim,x,ay,.181,.04,Hj-.13,.048);
    b(trim,x,ay-Hj/2+.005,.176,Wj+.07,.11,.21);
  }
  const left=3.58,right=6.43,low=.88,dy=.248;
  const stones=[0xc7b792,0xd0c2a0,0xbcae8e,0xd9caa7,0xc1b8a3];
  b(0x8d8772,(left+right)/2,1.928,.062,right-left,2.096,.107);
  const noise=n=>.5+.5*Math.sin(n*12.9898+1.7);
  for(let j=0;j<8;j++){
    const y=low+.039+j*dy;
    const cut=[left+.032];
    for(let i=1;i<5;i++)cut.push(left+(right-left)*i/5+(noise(j*11+i)-.5)*.30);
    cut.push(right-.028);
    for(let i=0;i<5;i++){
      const x=cut[i]+.006,u=cut[i+1]-.009;
      const z=.123+.028*noise(j*7+i),q=.04+.06*noise(j*19+i);
      const C=stones[(i*2+j*3)%stones.length];
      face(C,[x,y+.015,z],[u,y,z],[u-q,y+.201,z],[x+.042,y+.217,z]);
      face(0xa69a7d,[x,y+.015,.114],[u,y,.114],[u,y,z],[x,y+.015,z]);
    }
  }
}

export function climateFront({box,face}) {
  pierCourses({face});
  const cream=0xe1d6b5, white=0xf1efe4, mortar=0xe7cd98;
  const b=(c,x,y,z,w,h,d)=>box(c,x,y,z,w,h,d);
  const q=(c,l,r,a,h,z)=>face(c,[l,a,z],[r,a,z],[r,h,z],[l,h,z]);
  b(cream,0,3.85,.035,16.4,7.70,.07);
  for(const s of [-1,1]){
    const mid=s*4.95;
    for(const y of [.70,4.13]){
      b(mortar,mid,y,.082,6.42,1.12,.033);
      for(let i=0;i<6;i++){
        const yy=y-.49+i*.175, w=6.32/15;
        for(let j=-1;j<15;j++){
          const a=Math.max(0,(j+(i%2)*.5)*w+.014);
          const d=Math.min(6.32,(j+1+(i%2)*.5)*w-.014);
          if(d>a)q([0xe8d5a7,0xe6d1a3,0xe5cd9d][(j+3+i*2)%3],
            mid-3.16+a,mid-3.16+d,yy-.072,yy+.072,.116);
        }
      }
    }
    for(const y of [2.37,5.78]){
      b(white,mid,y,.088,6.4,1.92,.072);
      for(let j=0;j<12;j++){
        const x=mid+(j-5.5)*.525;
        b(j%4===1?0x53796c:0x4a7065,x,y,.145,.486,1.78,.026);
        b(white,x,y+.63,.168,.486,.036,.017);
      }
      b(cream,mid,y-.99,.154,6.44,.10,.22);
    }
    for(const x of [s*8.09,s*4.95]){
      b(0x975e48,x,3.83,.20,.45,7.53,.22);
    }
  }
  for(const y of [3.47,7.58]) b(cream,0,y,.126,16.4,.20,.16);
  for(const s of [-1,1]) b(cream,s*4.98,.10,.126,6.44,.20,.16);
}

export function rampBay({box,beam,face}){
  rampTrim({face});
  const W=2.9,D=4.6, back=-4.49;
  const cream=0xe5d9bf,tan=0xb78c55,wood=0x98673b;
  const b=(c,x0,x1,y0,y1,z,d)=>box(c,(x0+x1)/2,(y0+y1)/2,z,x1-x0,y1-y0,d);
  const z0=.06;
  const roof=z=>2.86-.052*z;
  for(const x of [-2.79,2.79]){
    box(0xece2cc,x,1.40,-.18,.22,2.80,.24);
    box(0xcdb991,x,.13,-.18,.22,.26,.255);
  }
  box(0xbfa26d,0,2.77,-.18,5.78,.12,.18);
  box(tan,-2.845,1.42,-2.38,.11,2.84,4.22);
  for(const x of [-2.59,-1.55,-.52,.52,1.55,2.59])
    beam(wood,[x,roof(z0)-.10,z0],[x,roof(-D)-.10,-D],.09);
  for(const z of [-.32,-1.48,-2.67,-3.86])
    beam(wood,[-2.79,roof(z)-.14,z],[2.79,roof(z)-.14,z],.085);
  for(let i=0;i<48;i++){
    const x=-W+i*5.8/48,u=x+5.8/48;
    const a=i%2?.024:0,h=i%2?0:.024;
    face(i%2?0x9b8d72:0xb4a48b,[x,roof(z0)+a,z0],[u,roof(z0)+h,z0],
      [u,roof(-D)+h,-D],[x,roof(-D)+a,-D]);
  }
  const l=-.66,r=.93,lo=1.22,hi=2.13;
  b(cream,-W,l,2.47,2.86,back,.14);
  for(let i=0;i<9;i++)box(0xdad8cd,-2.49+i*.19,1.45,back,.027,2.05,.02);
  box(0x4b5b4d,-1.8,1.23,back-.07,2.12,2.5,.06);
  box(tan,0,3.09,-2.3,5.85,.41,4.61);
  box(tan,-2.855,1.5,-.12,.14,3,.29);
  b(cream,r,W,0,2.86,back,.14);
  b(cream,l,r,0,lo,back,.14);
  b(cream,l,r,hi,2.86,back,.14);
  b(0x465251,l,r,lo,hi,back-.072,.012);
  const fz=back+.103;
  for(const x of [l+.028,r-.028])
    box(0x817f73,x,(hi+lo)/2,fz,.056,hi-lo,.048);
  for(const y of [lo+.026,hi-.026])
    box(0x817f73,(l+r)/2,y,fz,r-l,.052,.048);
  for(let j=0;j<8;j++){
    const y=lo+.08+j*.106;
    face(j%2?0x9ca2a0:0xb3b9b1,[l+.06,y,fz-.015],[r-.06,y,fz-.015],
        [r-.06,y+.063,fz+.022],[l+.06,y+.063,fz+.022]);
  }
  for(const [x,y] of [[1.43,1.74],[1.85,1.74]]){
    box(0xc8bb9b,x,y,back+.078,.327,.424,.013);
    box(0xf3f0e5,x,y,back+.089,.296,.391,.009);
  }
  const L=-2.64,R=-1.46,S=-.35,T=-3.82,U=back+.07,H=.42;
  const c=0xa9926a;
  face(c,[L,0,S],[R,0,S],[R,H,T],[L,H,T]);
  face(c,[L,H,T],[R,H,T],[R,H,U],[L,H,U]);
  for(const x of [L,R]){
    face(0x917c5b,[x,0,S],[x,0,T],[x,H,T]);
    face(0x917c5b,[x,0,T],[x,0,U],[x,H,U],[x,H,T]);
  }
}

export function atiFront({box,face,beam}) {
  atiTrim({box,beam});
  const wall=0xb6b5a0, green=0x748470, stone=0x494c45,
    trim=0xe7e7d9, blue=0x537d99, black=0x26332f, glass=0x506b67;
  const D=(c,x,y,w,h,z=.06,d=.10)=>box(c,x,y,z,w,h,d);
  D(green,0,1.94,16,2.8,.014,.024);
  for(const s of [-1,1]){
    D(stone,s*4.71,.28,6.58,.56,.05,.085);
    for(let j=0;j<3;j++)for(let i=0;i<8;i++){
      const w=6.58/8,x=s*(1.42+(i+.5)*w);
      D([0x53594f,0x464b46,0x626558][(i*2+j)%3],x,.098+.18*j,w-.019,.157,.096,.028);
    }
    for(const x of [s*3.08,s*4.93]){
      D(black,x,1.8,1.30,2.02);
      for(let k=0;k<10;k++){
        const y=.90+.192*k;
        face(k%2?0x424c45:0x556057,[x-.73,y,.127],[x+.73,y,.127],
          [x+.73,y+.045,.156],[x-.73,y+.045,.156]);
      }
      for(const a of [-.78,.78])D(wall,x+a,1.87,.06,1.38,.134,.079);
    }
    const x=s*6.88,y=.74,w=.33,h=.28;
    for(let j=0;j<=6;j++)D(wall,x,y+j*h,1.72,.055,.17,.19);
    for(let j=0;j<6;j++)for(let i=0;i<=5;i++)
      D(wall,x+(i-2.5)*w,y+(j+.5)*h,.055,h,.17,.19);
    for(let i=0;i<5;i++)for(let j=0;j<6;j++){
      const a=x+(i-2)*w,b=y+(j+.5)*h;
      face(wall,[a-.13,b-.025,.271],[a-.025,b-.12,.271],
        [a+.13,b+.025,.271],[a+.025,b+.12,.271]);
    }
  }
  D(black,0,1.58,2.84,2.42,.077,.12);
  for(const s of [-1,1])D(glass,s*.675,1.61,1.28,2.15,.154,.035);
  D(black,0,1.60,.055,2.21,.185,.04);
  for(const s of [-1,1]){
    D(0xbca776,s*.36,1.61,.61,2.06,.185,.016);
    D(black,s*.70,1.61,.056,2.12,.21,.04);
    for(let j=1;j<=4;j++)D(black,s*.68,.53+j*.427,1.32,.053,.205,.032);
  }
  for(let i=0;i<3;i++){
    const h=.14*(i+1),d=.34*(3-i);
    box(i===2?0xbec3bf:0xacb2ae,0,h/2,d/2,3.56,h,d);
  }
  D(trim,0,3.29,16,.30,.101,.24);
  D(blue,0,3.48,16,.065,.21,.34); }

export function apartFront({box,beam,face,sheet,cyl}){
  const mint=0xa0c8b4,white=0xe8e8df,green=0xb7cf96,roof=0x345c83;
  const wood=0x634231,e=3.06,r=4.62,W=5.775,F=.48,B=-11.02;
  for(const x of [-4.62,0,4.62]){
    box(mint,x,1.53,0,.26,3.06,.32);
    box(white,x,.22,0,.36,.44,.41);
    box(white,x,.46,0,.40,.055,.445);
  }
  box(mint,0,2.94,-.02,9.52,.24,.35);
  for(const s of [-1,1]){
    const x=s*W;
    sheet(roof,[0,r,F],[x,e,F],[x,e,B],[0,r,B]);
    face(white,[0,r-.115,F],[0,r-.115,B],[x,e-.115,B],[x,e-.115,F]);
    face(white,[0,r,F],[0,r-.115,F],[x,e-.115,F],[x,e,F]);
    box(white,x-s*.06,e-.053,(F+B)/2,.10,.11,F-B);
  }
  face(green,[-5.38,e,-.16],[5.38,e,-.16],[0,r-.16,-.16]);
  for(let j=1;j<=7;j++){
    const y=e+j*.18,span=5.38*(r-.16-y)/(r-.16-e);
    beam(j%2?0xafc58f:0xb9cf9a,[-span,y,-.15],[span,y,-.15],.012);
  }
  const C=[0,3.81,-.105],pt=(a,q,z)=>[q*Math.cos(a),C[1]+q*Math.sin(a),z];
  for(let j=0;j<24;j++){
    const a=j*Math.PI/12,d=a+Math.PI/12;
    face(0xf0eee2,C,pt(a,.34,C[2]),pt(d,.34,C[2]));
    face(0xfaf8f0,pt(a,.38,-.112),pt(d,.38,-.112),pt(d,.34,C[2]),pt(a,.34,C[2]));
  }
  const back=0x85ac95;
  box(back,-2.85,1.50,-4.29,3.54,3,.18);
  box(back,2.43,1.50,-4.29,4.38,3,.18);
  box(back,-.42,2.70,-4.29,1.32,.60,.18);
  for(const x of [-1.055,.215])box(wood,x,1.20,-4.16,.089,2.40,.08);
  box(wood,-.42,2.38,-4.16,1.32,.085,.08);
  box(wood,-3.02,.45,-3.06,1.55,.90,.58);
  box(0x8b6247,-3.02,.925,-3.06,1.67,.05,.66);
  for(let k=0;k<2;k++){
    const x=2.32+k*.74,z=-2.14-k*.18;
    for(const s of [-1,1]){
      box(wood,x+s*.33,.9,z,.05,1.72,.055);
      box(wood,x,.9+s*.83,z,.69,.045,.050);
    }
    for(let j=0;j<7;j++)box(wood,x,.26+j*.21,z,.61,.10,.038);
  }
  for(const [x,z,h] of [[-4.38,-.53,.42],[4.38,-.50,.54],[3.75,-2.93,.35]]){
    cyl(z< -2?0x86654a:0x426a70,x,.13,z,.16,.26);
    for(let i=0;i<7;i++){
      const a=i*2.39996,dx=Math.cos(a),dz=Math.sin(a);
      face(i%2?0x456c38:0x608346,[x-dz*.055,.27,z+dx*.055],
        [x+dz*.055,.27,z-dx*.055],[x+dx*.19,.27+h*(.7+i*.05),z+dz*.19]);
    }
  }
}

export function balconies({box,beam,face}) {
  const W=43.2,X=W/2,D=1.68,Z=1.54,n=9,bay=W/n;
  const mint=0x9ebba5,green=0x638773,white=0xe9e7d7,
    wood=0x665242,pane=0x344f4d,deck=0xada69a;
  box(deck,0,-.08,D/2,W,.16,D);
  box(white,0,-.09,D-.005,W,.18,.05);
  box(mint,0,2.825,1.72,W,.14,.09);
  const h=z=>3.27-.40*z/1.76;
  face(0xc7d0c4,[-X,h(0),0],[-X,h(1.76),1.76],
       [X,h(1.76),1.76],[X,h(0),0]);
  const edge=i=>Math.max(-X+.085,Math.min(X-.085,-X+bay*i));
  for(let i=0;i<=n;i++){
    const x=edge(i);
    box(white,x,.09,Z,.17,.18,.17);
    const H=h(Z)-.18;
    box(mint,x,.18+H/2,Z,.13,H,.13);
    beam(green,[x,3.16,.10],[x,h(Z)-.04,Z],.06);
  }
  for(const y of [.28,.61,1.02]){
    beam(y===1.02?white:mint,[edge(0),y,Z],[edge(n),y,Z],.065);
    for(const x of [edge(0),edge(n)])
      beam(mint,[x,y,.05],[x,y,Z],.06);
  }
  for(let i=0;i<n;i++){
    for(let j=1;j<3;j++){
      const x=-X+bay*(i+j/3);
      box(green,x,.51,Z,.048,1.02,.048);
    }
    const x=-X+bay*(i+.5),w=i%3===1?1.95:2.22;
    box(0x4d4135,x,1.57,.018,w,1.37,.036);
    box(0x95816a,x,.867,.10,w+.20,.09,.20);
    for(const side of [-1,1]){
      const u=x+side*(w-.08)/2;
      box(wood,u,1.57,.064,.08,1.37,.094);
      const p=x+side*(w-.18)/4;
      face(pane,[p-(w-.22)/4,1.22,.045],[p+(w-.22)/4,1.22,.045],
         [p+(w-.22)/4,2.15,.045],[p-(w-.22)/4,2.15,.045]);
      for(let j=0;j<3;j++)
        box(wood,p,1.006+j*.061,.067,(w-.19)/2,.026,.05);
    }
    for(const y of [.925,1.213,2.215])
      box(wood,x,y,.073,w,.06,.098);
    box(wood,x,1.57,.072,.075,1.37,.103);
  }
}

export function theaterGarden({face}) {
  const greens = [
    [0x28503b,0x407345], [0x346544,0x54804b],
    [0x3c6940,0x63904e], [0x416d40,0x739951]
  ];
  for (let i=0; i<15; i++) {
    const x=(i-7)*.38, z=4.94+.5*Math.cos(.44*x);
    const root=[x,-.42,z];
    for (let j=0; j<7; j++) {
      const a=j*2.399963+i*1.18;
      const dx=Math.cos(a), dz=Math.sin(a);
      const spread=j<2 ? .16+.07*j : .32+.031*((i+2*j)%5);
      const h=j===0 ? .56 : .23+.045*((3*i+2*j)%6);
      const w=.081+.012*((i+j)%5);
      const p=(r,s,y)=>[x+r*dx-s*dz,-.42+y,z+r*dz+s*dx];
      const left=p(.52*spread,w,.53*h);
      const right=p(.61*spread,-.84*w,.49*h);
      const fold=p(.58*spread,0,.72*h+.028);
      const tip=p(spread,0,h);
      const [shade,light]=greens[(i+3*j)%greens.length];
      face(shade,root,left,fold);
      face(shade,left,tip,fold);
      face(light,root,fold,right);
      face(light,fold,tip,right);
    }
  }
}

export function directorySign({box,face}) {
  const green=0x244a38,edge=0x183326,white=0xf3efe2;
  const L=-1.18,R=-.57,B=.18,C=2.13,T=2.39,F=.062;
  const P=(x,y,z)=>[x,y,z];
  box(0xf3b337,-.875,.11,0,.75,.22,.31);
  for(const z of [-F,F]){
    face(green,P(L,B,z),P(R,B,z),P(R,C,z),P(L,C,z));
    face(green,P(L,C,z),P(R,C,z),P(R,T,z),P(L+.19,T,z));
  }
  const rim=[[L,B],[R,B],[R,T],[L+.19,T],[L,C]];
  for(let i=0;i<rim.length;i++){
    const a=rim[i],b=rim[(i+1)%rim.length];
    face(edge,P(...a,-F),P(...b,-F),P(...b,F),P(...a,F));
  }
  for(const x of [.02,1.14])box(white,x,1.2,0,.075,2.4,.16);
  for(const y of [.23,.46,1.80,2.15,2.36])box(white,.58,y,0,1.105,.047,.08);
  for(const x of [.32,.81])box(white,x,1.08,0,.028,2.14,.036);
  for(let i=0;i<8;i++){
    const x=i<3?.58:i%2?.30:.87,y=i<3?2.01-.136*i:1.48-(i-3)*.117;
    const w=i<3?.65:.51;
    box(white,x,y,.079,w,.136,.043);
    box(green,x,y,.105,w-.032,.112,.016);
    box(white,x,y,.117,w*.61,.011,.008);
  }
}

export function climateGarden({face}) {
  const palettes=[
    [0x3f6328,0x71903a,0x9bb84d,0xc0cf73],
    [0x284d2b,0x3d7137,0x649149,0x88a959]
  ];
  for(const side of [-1,1]) for(let i=0;i<7;i++){
    const x=side*(2.02+(i+.5)*4.96/7), p=palettes[i%2];
    const r=(j,y,w,d)=>{
      const a=j*Math.PI/4;
      return [x+w*Math.cos(a),y,d*Math.sin(a)];
    };
    const crown=[x+side*.025,.54+.058*Math.sin(3.7*i),-.025];
    for(let j=0;j<8;j++){
      const k=j+1, y=.407+.016*Math.sin(i+j*2.1);
      const z=.407+.016*Math.sin(i+k*2.1);
      const a=r(j,0,.364,.33), b=r(k,0,.364,.33);
      const c=r(j,y,.36,.39), d=r(k,z,.36,.39);
      face(j%2?p[0]:p[1],a,b,d,c);
      face(j%3?p[2]:p[1],c,d,crown);
    }
    for(let j=0;j<12;j++){
      const a=i*.91+j*2.39, u=Math.cos(a),v=Math.sin(a);
      const A=[x+.14*u-.045*v,.435,.13*v+.045*u];
      const B=[x+.14*u+.045*v,.435,.13*v-.045*u];
      const C=[x+.27*u,.459,.28*v];
      const D=[x+.20*u,.497,.20*v];
      face(j===0?p[3]:p[2],A,D,C);
      face(p[1],D,B,C);
    }
  }
}

export function streetPortico({box,face}) {
  const white=0xf6f4eb, stone=0xd7d2c4, shadow=0xe2ded2;
  box(white,0,4.53,.14,8.4,.10,.28);
  box(0xebe8dd,0,4.14,.105,8.4,.15,.21);
  box(0x302e2a,0,1.295,.045,2.23,2.59,.09);
  for (const s of [-1,1]) {
    box(0x45423c,s*.527,1.293,.102,1.02,2.46,.028);
    box(0x3a3833,s*.527,1.33,.123,.80,2.17,.014);
    box(0x928676,s*.15,1.14,.158,.028,.19,.043);
    const x=s*2.64, lo=x-.93, hi=x+.93, a=.51, b=3.05;
    face(shadow,[lo,a,.012],[hi,a,.012],[hi,b,.012],[lo,b,.012]);
    for (const X of [lo,hi]) box(white,X,(a+b)/2,.056,.086,b-a+.086,.105);
    for (const Y of [a,b]) box(white,x,Y,.056,hi-lo-.086,.086,.105);
    box(0x252624,s*1.49,2.15,.058,.083,.36,.104);
    box(0x161915,s*1.49,2.15,.122,.045,.29,.059);
  }
  box(stone,0,2.648,.113,2.43,.115,.213);
  box(0xe5dfd0,0,2.741,.138,2.59,.071,.259);
  box(0xf0ebe0,0,2.802,.161,2.70,.051,.304); }

export function atiEntry({box,face}){
  for(const X of [-4.8,4.8]){
    box(0x4e5149,X,.055,0,3.8,.11,1.15);
    box(0x64645b,X,.24,0,3.76,.28,1.12);
    box(0xa49e8a,X,.414,0,3.8,.068,1.15);
    box(0x514639,X,.454,0,3.58,.012,.93);
    const stone=[0x827c6c,0x767569,0x99927f,0x69695f];
    for(let j=0;j<3;j++)for(let i=0;i<11;i++){
      const l=Math.max(-1.86,-1.86+(i-(j%2)*.5)*.372+.01);
      const r=Math.min(1.86,-1.86+(i+1-(j%2)*.5)*.372-.01);
      if(r<=l)continue;
      const y=.119+j*.084;
      for(const s of [-1,1]){
        const z=s*.571;
        face(stone[(i+2*j)%4],[X+l,y,z],[X+r,y+.008,z],
          [X+r-.018,y+.074,z],[X+l+.016,y+.069,z]);
      }
    }
    for(let i=0;i<7;i++){
      const x=X+(i-3)*.48,z=i%2?.16:-.13;
      for(let j=0;j<6;j++){
        const a=j*1.0472+i*.83,u=Math.cos(a),v=Math.sin(a);
        const h=.27+.105*(.5+.5*Math.cos(i*4+j*2));
        const p=(d,w,y)=>[x+d*u-w*v,y,z+d*v+w*u];
        const A=p(0,-.034,.46),B=p(0,.034,.46);
        const M=p(.105,.026,.46+h*.69),N=p(.105,-.027,.46+h*.69);
        const T=p(.27,0,.46+h);
        face(0x536d32,A,B,M,N);
        face(0x7a8d3c,N,M,T);
        face(0xc5b952,M,p(.106,.012,.46+h*.695),T);
      }
    }
  }
}

export function roadSign({box,face}){
  const green=0x234e38,dark=0x183e2c,yellow=0xd6af49,white=0xf5f1dd;
  for(const x of [-1.13,1.13]) box(dark,x,.49,-.112,.13,.98,.13);
  box(green,0,1.275,0,3,1.25,.15);
  const f=(c,...p)=>face(c,...p.map(([x,y])=>[x,y,.079]));
  f(yellow,[-1.43,.72],[1.43,.72],[0,1.275]);
  f(yellow,[-1.43,1.83],[0,1.275],[1.43,1.83]);
  for(const s of [-1,1]) {
    face(white,[-1.43,1.275-s*.49-.04,.085],
      [1.43,1.275+s*.49-.04,.085],
      [1.43,1.275+s*.49+.04,.085],
      [-1.43,1.275-s*.49+.04,.085]);
  }
  box(dark,0,1.275,.095,1.77,.48,.026); }

export function pottedPlants({beam,face}){
  const pots=[
    [-1.01,.012,.100,.19,.42],[-.74,-.064,.125,.22,.65],
    [-.41,.055,.117,.17,.51],[-.12,-.045,.14,.26,1.15],
    [.24,.059,.103,.15,.40],[.56,-.045,.135,.24,.88],
    [.96,.018,.116,.20,.57]
  ];
  const clay=[0xa65e45,0xb66d49,0xa78459],leaf=[0x7c936e,0x63805d,0x9ea97a];
  pots.forEach(([x,z,r,h,H],k)=>{
    const p=(a,d,y)=>[x+d*Math.cos(a),y,z+d*Math.sin(a)];
    for(let i=0;i<9;i++){
      const a=i*2*Math.PI/9,b=(i+1)*2*Math.PI/9;
      const A=p(a,r,h),B=p(b,r,h),C=p(b,r*.66,0),D=p(a,r*.66,0);
      const E=p(a,r*.82,h),F=p(b,r*.82,h),G=p(b,r*.78,h-.035),J=p(a,r*.78,h-.035);
      face(clay[(i+k)%3],D,C,B,A);
      face(0xc1835e,A,B,F,E); face(0x784735,E,F,G,J);
      face(0x544736,J,G,[x,h-.035,z]);
    }
    for(let i=0;i<5+k%3;i++){
      const a=i*2.39996+k*.93,u=Math.cos(a),v=Math.sin(a);
      const L=Math.min(.24,1.16-Math.abs(x))*(.77+.13*Math.sin(i*3+k));
      const w=.038+.014*((i+k)%3), top=H-(H-h)*(.12+(i%3)*.17);
      const P=(d,s,y)=>[x+u*d-v*s,y,z+v*d*.68+u*s*.66];
      const A=P(.03,0,h+(top-h)*.42), B=P(L*.55,0,top),
        C=P(L,0,top-(top-h)*.25), D=P(L*.53,w,top-.04),
        E=P(L*.53,-w,top-.04);
      beam(0x647654,[x,h-.033,z],A,.011);
      face(leaf[(i+k)%3],A,D,B);face(0x566e50,A,B,E);
      face(i===4&&k%2?0xb2a462:0x9aa578,B,D,C);face(0x758965,B,C,E);
    }
  });
}
