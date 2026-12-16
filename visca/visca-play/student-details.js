// Street-facing detail pieces. Coordinates are metres except for the normalized zinc sheets.
export function rustPatch({face},seed) {
  let s=(seed|0)^0x51ed270b;
  const rnd=()=>{
    s=(Math.imul(s,1664525)+1013904223)|0;
    return (s>>>0)/4294967296;
  };
  const rim=[0xc7887d,0xb47369,0xd09b90,0xa9695c,0xbc8171];
  const core=[0x75382d,0x963f32,0x883c31,0xab5242,0x68352d];
  const pick=a=>a[Math.floor(rnd()*a.length)];
  const jitter=()=>.054*(rnd()-.5);
  for(const [X,Z,W,L] of [[.22,.25,.055,.147],
    [.70,.48,.089,.186],[.35,.79,.049,.122]]) {
    const x=X+jitter(),z=Z+jitter(),angle=(rnd()-.5)*.57;
    const c=Math.cos(angle),t=Math.sin(angle),o=[],m=[];
    for(let i=0;i<12;i++){
      const a=(i+.34*(rnd()-.5))*Math.PI/6;
      const v=Math.sin(a),r=.72+.28*rnd();
      const u=W*Math.cos(a)*r*(.77-.22*v),w=L*v*r;
      const px=c*u-t*w,pz=t*u+c*w,f=.48+.30*rnd();
      o.push([x+px,.0175+.0008*rnd(),z+pz]);
      m.push([x+f*px,.0186+.0005*rnd(),z+f*pz]);
    }
    const hub=[x,.0196,z];
    for(let i=0;i<12;i++){
      const j=(i+1)%12;
      face(pick(rim),o[i],o[j],m[j]);
      face(pick(rim),o[i],m[j],m[i]);
      face(pick(core),m[i],m[j],hub);
    }
  }
  for(const [X,Z] of [[.53,.21],[.13,.55],[.79,.82]]){
    const x=X+jitter(),z=Z+jitter(),w=.008+.009*rnd(),l=.012+.023*rnd();
    const a=[x-w,.0177,z-.004],b=[x+w,.0178,z];
    const c=[x+w*.34,.0179,z+l],d=[x-w*.41,.0176,z+l*.53];
    const p=[x,.0191,z+l*.31];
    face(pick(rim),a,b,p);
    face(pick(core),b,c,p);
    face(pick(rim),c,d,p);
  }
}

export function canopyReturn({box,beam,face}) {
  const y=z=>2.9-.88*z/3.9;
  const p=(x,z,h)=>[x,y(z)+h,z];
  const panel=(c,a,b,s,t,h)=>face(c,p(a,s,h),p(b,s,h),p(b,t,h),p(a,t,h));
  const zinc=[0xa0a39d,0x989e99,0xa9aca5,0x9da29c,0x939a95];
  for(let i=0;i<20;i++){
    const a=-2.30+i*.23,b=a+.23,d=b-.015;
    for(let j=0;j<3;j++){
      const s=-1.30*j-.075,t=Math.max(-3.9,s-1.30);
      panel(zinc[(7*i+3*j+(i>>2))%5],a,d,s,t,.205);
      panel(0x777f7c,d,b,s,t,.219);
      face(0x828a85,p(d,s,.205),p(d,t,.205),p(d,t,.219),p(d,s,.219));
      face(0x858c86,p(b,t,.205),p(b,s,.205),p(b,s,.219),p(b,t,.219));
    }
  }
  panel(0x404944,-2.30,2.30,-.024,-.075,.172);
  box(0x7c837c,0,2.965,-.017,4.7,.13,.034);
  box(0xa6aaa0,0,3.022,-.012,4.66,.016,.023);
  for(const x of [-2.315,2.315]){
    beam(0x596460,p(x,-.05,.045),p(x,-3.85,.045),.048);
    beam(0x68716a,p(x,-.05,.191),p(x,-3.85,.191),.036);
    for(let j=0;j<8;j++){
      const a=-.06-j*.47,b=a-.47,h=.052+(j%2)*.125;
      beam(0x69736a,p(x,a,h),p(x,b,.229-h),.027);
    }
  }
}

export function campusShrub({face},seed) {
  let n=seed|0;
  const rnd=()=>((n=(Math.imul(n,1664525)+1013904223)|0)>>>0)/4294967296;
  const tones=[[0x4b2526,0x853738],[0x752e38,0xaa5146],
    [0x657338,0xa4aa4e],[0x7c8037,0xc8ad51],[0x345a37,0x60864a]];
  const p=(r,a,y)=>[r*Math.cos(a),y,r*Math.sin(a)];
  function twig(A,B,r,s,a){
    for(let j=0;j<3;j++){
      const t=a+j*Math.PI*2/3,u=t+Math.PI*2/3;
      const v=(P,d,k)=>[P[0]+d*Math.cos(k),P[1],P[2]+d*Math.sin(k)];
      face(0x66513b,v(A,r,t),v(A,r,u),v(B,s,u),v(B,s,t));
    }
  }
  for(let i=0;i<12;i++){
    const a=i*2.399963+.24*rnd(),t=i%3;
    const A=p(.014+.02*rnd(),a,0),B=p(.10+.06*rnd(),a,.24+.09*t);
    const C=p(.25+.12*rnd(),a+.12,.50+.13*t+.07*rnd());
    twig(A,B,.015,.009,a); twig(B,C,.009,.004,a);
    for(let j=0;j<6;j++){
      const f=.32+.132*j,O=B.map((v,k)=>v+(C[k]-v)*f);
      const b=a+(j%2?1:-1)*(.39+.55*rnd());
      const L=.144+.077*rnd(),W=.039+.022*rnd(),h=.042+.055*rnd();
      const q=(u,v,y)=>[O[0]+u*Math.cos(b)-v*Math.sin(b),O[1]+y,
        O[2]+u*Math.sin(b)+v*Math.cos(b)];
      const R=q(.027,0,.014),T=q(L,0,h-.035),M=q(L*.5,0,h+.02);
      const S=q(L*.45,-W,h),E=q(L*.51,W,h-.012);
      const c=tones[(i+Math.floor(j/2)+(rnd()<.2?1:0))%tones.length];
      face(0x7b6042,q(0,-.004,0),q(0,.004,0),R);
      face(c[0],R,S,M); face(c[0],M,S,T);
      face(c[1],R,M,E); face(c[1],M,T,E);
    }
  }
}

export function fieldstone({face},seed=0) {
  let s=seed>>>0;
  const r=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const P=(p,z)=>[p[0],p[1],z];
  const grid=Array.from({length:5},(_,j)=>Array.from({length:7},(_,i)=>{
    const dx=i&&i<6?(r()-.5)*.11+(j%2 ? .03:-.03):0;
    const dy=j&&j<4?(r()-.5)*.045:0;
    return [-1+i/3+dx,j*.175+dy];
  }));
  const colors=[0x424a44,0x50514a,0x464c4c,0x575650,0x3e4545];
  face(0xb4ad9e,[-1,0,0],[1,0,0],[1,.7,0],[-1,.7,0]);
  for(let j=0;j<4;j++)for(let i=0;i<6;i++){
    const q=[grid[j][i],grid[j][i+1],grid[j+1][i+1],grid[j+1][i]];
    const c=[0,1].map(k=>q.reduce((a,p)=>a+p[k],0)/4);
    const outline=q.flatMap((p,k)=>[q[(k+3)%4],q[(k+1)%4]]
      .map(v=>mix(mix(p,v,.10+.16*r()),c,.06+.04*r())));
    const col=colors[Math.floor(r()*colors.length)];
    const z=.018+.018*r(),mid=P(mix(c,q[0],.14*r()),z+.007);
    const bevel=outline.map(p=>P(mix(p,c,.08),z));
    for(let k=0;k<8;k++){
      const n=(k+1)%8,a=P(outline[k],.001),b=P(outline[n],.001);
      const shade=k<3?0x343c38:0x606259;
      face(shade,a,b,bevel[n]);
      face(shade,a,bevel[n],bevel[k]);
      face(k===4||k===5?col+0x090909:col,bevel[k],bevel[n],mid);
    }
  }
}

export function hospitalityPier({box,face}) {
  const h=5.95, r=.263;
  const shade=[-2,3,1,-4];
  const tone=v=>(v<<16)|((v-2)<<8)|(v-6);
  const noise=n=>{
    const v=Math.sin(n*41.73+8.129)*43758.5453;
    return v-Math.floor(v);
  };
  box(0x41403c,0,h/2,0,2*r,h,2*r);
  for(let s=0;s<4;s++){
    const p=(u,y,d)=>s===0?[u,y,d]:s===1?[d,y,-u]:
      s===2?[-u,y,-d]:[-d,y,u];
    for(let j=0;j<14;j++){
      const b=j*h/14,t=(j+1)*h/14, n=s*31+j;
      const u=(noise(n+900)-.5)*.22;
      const a=p(-r,b,.2638),d=p(r,b,.2638),
        e=p(r,t,.2638),f=p(-r,t,.2638),m=p(u,(b+t)/2,.2638);
      const rim=[a,d,e,f];
      for(let k=0;k<4;k++)
        face(tone(64+shade[s]+Math.floor(9*noise(n*7+k))),
          rim[k],rim[(k+1)%4],m);
    }
    for(let j=0;j<91;j++){
      const n=500+137*s+j,u=(noise(n)*2-1)*.231;
      const y=.04+(j+noise(n+83))*(h-.09)/91;
      const w=.006+.013*noise(n+32),a=noise(n+67)*6.2831853;
      const q=(k,R)=>p(u+Math.cos(a+k*2.094395)*R,
        y+Math.sin(a+k*2.094395)*R*.84,.265);
      const v=58+shade[s]+Math.floor(29*noise(n+21));
      face(tone(v),q(0,w),q(1,w*.81),q(2,w*.96));
    }
  }
}

export function officeShade({box,beam,face}) {
  const W=5,D=1.88,N=25;
  const roof=(x,z)=>[x,3.465-.128*z,z];
  const soffit=(x,z)=>[x,3.382-.122*z,z];
  face(0xbbc4c5,roof(-W,0),roof(W,0),roof(W,D),roof(-W,D));
  for(let i=0;i<N;i++){
    const x=-W+i*.4;
    const a=x+(i===0?0:.006),b=x+.394+(i===N-1 ? .006:0);
    face(i%3===1?0xe0e0d9:0xebebe4,
      soffit(a,0),soffit(a,D),soffit(b,D),soffit(b,0));
    if(i>0)beam(0x969e9e,roof(x,.035),roof(x,1.83),.019);
  }
  for(const x of [-W,W])
    face(0xa4adad,roof(x,0),roof(x,D),soffit(x,D),soffit(x,0));
  box(0x3c4849,0,3.085,1.818,10,.090,.112);
  box(0xb9c3c4,0,3.192,1.837,10,.074,.086);
  for(const z of [.48,1.47]){
    beam(0x5b6668,[-4.95,3.125,z],[4.95,3.125,z],.043);
    for(let i=0;i<10;i++){
      const x=-4.9+i*.98;
      beam(0x717c7e,[x,3.125,z],[x+.49,3.347-.122*z,z],.025);
      beam(0x717c7e,[x+.49,3.347-.122*z,z],[x+.98,3.125,z],.025);
    }
  }
}

export function rampParapet({beam,face}) {
  const grade=z=>.98*(1-z/4.8);
  const a=-1.825,b=-1.635,L=4.8,h=.92;
  const p=(x,z,up=0)=>[x,grade(z)+up,z];
  face(0x47968d,p(a,0),p(a,L),p(a,L,h),p(a,0,h));
  face(0x65ad9f,p(b,0),p(b,0,h),p(b,L,h),p(b,L));
  face(0x83c6b5,p(a,0,h),p(a,L,h),p(b,L,h),p(b,0,h));
  for(const z of [0,L])
    face(0x5ca697,p(a,z),p(b,z),p(b,z,h),p(a,z,h));
  for(const x of [a-.001,b+.001]){
    for(const z of [.65,1.55,2.45,3.35,4.25])
      face(0x428d83,p(x,z-.009,.025),p(x,z+.009,.025),
        p(x,z+.225,.895),p(x,z+.207,.895));
  }
  const x=-.08,t=.89;
  beam(0xa5adad,p(x,.03,t-.02),p(x,4.77,t-.02),.04);
  for(const z of [.09,1.25,2.4,3.55,4.71])
    beam(0x747e80,p(x,z,.02),p(x,z,t-.02),.032);
}

export function nursingBoard({box,beam,face}) {
  const w=.94,l=-w/2,r=w/2,b=.26,d=.065;
  const front=[[l,b,d],[r,b,d],[r,2.27,d],[l,2.5,d]];
  const back=front.map(([x,y])=>[x,y,-d]);
  face(0x235447,...front);
  face(0x1a453a,...back);
  for(let i=0;i<4;i++){
    const j=(i+1)%4;
    face(i===2?0x397060:0x204a3e,front[i],front[j],back[j],back[i]);
  }
  box(0xb78a27,0,.13,0,w,.26,.18);
  box(0xd8ae49,0,.271,0,w,.022,.18);
  for(let i=0;i<7;i++){
    const y=1.98-.236*i, x=-.315, z=.079;
    box(0xa7b8a0,0,y,.067,.79,.183,.004);
    box(i===0?0x174638:0x184135,0,y,.072,.768,.161,.006);
    const p=(j,rad)=>[x+rad*Math.cos(j*Math.PI/4),y+rad*Math.sin(j*Math.PI/4),z];
    for(let j=0;j<8;j++){
      face(0xc9d3b6,p(j,.048),p(j+1,.048),p(j+1,.038),p(j,.038));
    }
    face(0xc9d3b6,[x-.019,y-.013,z],[x+.015,y-.013,z],[x,y+.017,z]);
  }
}

export function corrugation({face}, seed) {
  const u = [0, .14, .40, .60, .86, 1];
  const y = [0, .001, .016, .016, .001, 0];
  const silver = [0x949b9a, 0xaeb5b4, 0xc3c8c5, 0xa0a8a7, 0x909898];
  const shade = [0xa37b67, 0x9b6452, 0x875644];
  let state = (seed | 0) ^ 0x9e3779b9;
  function sample() {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  }
  for (let i = 0; i < 7; i++) {
    const worn = sample() < .68;
    const stripe = sample() < .54 ? 1 : 3;
    const start = .055 + .42 * sample();
    const end = start + .20 + .28 * sample();
    const rust = shade[Math.floor(sample() * shade.length)];
    const delta = (Math.floor(11 * sample()) - 5) * 0x010101;
    for (let j = 0; j < 5; j++) {
      const a = (i + u[j]) / 7, b = (i + u[j + 1]) / 7;
      const q = (color, lo, hi) => face(color,
        [a, y[j], lo], [a, y[j], hi],
        [b, y[j+1], hi], [b, y[j+1], lo]);
      const metal = silver[j] + delta;
      if (worn && j === stripe) {
        q(metal, 0, start);
        q(rust, start, end);
        q(metal, end, 1);
      } else {
        q(metal, 0, 1);
      }
    }
  }
}

export function pebbleWalk({face}) {
  const earth=[0x51493d,0x615242,0x756451,0x8a7760,0x65594b,0x99876c];
  const rnd=n=>((n*73+41)*(n*37+19)%997)/997;
  for(let j=0;j<5;j++) for(let i=0;i<2;i++){
    const X=(i-.5)*1.9,Z=(j+.5)*1.9,k=j*2+i;
    const p=(x,y,z)=>[X+x,y,Z+z];
    const tile=(c,r,y)=>face(c,p(-r,y,-r),p(-r,y,r),p(r,y,r),p(r,y,-r));
    tile(0x3e372e,.945,.010);
    tile(k%2?0x554b40:0x50463b,.903,.011);
    const circle=(r,a,y)=>p(r*Math.cos(a),y,r*Math.sin(a));
    for(let n=0;n<14;n++){
      const a=(n+k*.13)*Math.PI/7,b=a+Math.PI/7;
      face(0x463c32,p(0,.012,0),circle(.663,b,.012),circle(.663,a,.012));
    }
    let id=k*43;
    const stone=(x,z,r,a,light)=>{
      const n=++id,h=.0165+.0014*rnd(n+7);
      const corners=Array.from({length:4},(_,m)=>{
        const b=a+m*Math.PI/2,rr=r*(.82+.18*rnd(n+m*17));
        return p(x+rr*Math.cos(b),.0125,z+rr*Math.sin(b));
      });
      const peak=p(x+r*.12*Math.cos(a),h,z+r*.12*Math.sin(a));
      const u=light?2+Math.floor(rnd(n)*4):Math.floor(rnd(n)*4);
      for(let m=0;m<4;m++)
        face(earth[m===2?Math.max(0,u-1):u],corners[(m+1)%4],corners[m],peak);
    };
    for(const [count,r,size,offset] of [[14,.523,.104,0],[7,.265,.113,.31]]){
      for(let n=0;n<count;n++){
        const a=2*Math.PI*n/count+offset+k*.09;
        stone(r*Math.cos(a),r*Math.sin(a),size,a+.42,r>.4);
      }
    }
    stone(0,0,.12,k*.37,true);
    for(let s=0;s<4;s++) for(let n=-1;n<=1;n++){
      const a=s*Math.PI/2,t=n*.49+(rnd(id+1)-.5)*.062;
      const r=.77+(rnd(id+13)-.5)*.033;
      stone(r*Math.cos(a)-t*Math.sin(a),r*Math.sin(a)+t*Math.cos(a),.102,a+.26,false);
    }
  }
}

export function usscFront({box,beam,face}) {
  const aluminum=0x202a2a,trim=0x354343,base=0x304844;
  function glazed(x,y,w,h,door) {
    const rail=.055,inside=w-2*rail,middle=door ? .044:.038;
    const leaf=(inside-middle)/2;
    box(aluminum,x,y,.031,w,h,.062);
    for(const s of [-1,1]){
      box(s<0?0x2a4c50:0x254448,x+s*(leaf+middle)/2,
        y,.067,leaf,h-2*rail,.012);
      box(trim,x+s*(w-rail)/2,y,.069,rail,h,.018);
      box(trim,x,y+s*(h-rail)/2,.069,inside,rail,.018);
      if(door)box(0x788583,x+s*.112,1.12,.092,.025,.25,.035);
    }
    box(trim,x,y,.075,middle,h-2*rail,.018);
    if(!door)box(0x1b292a,x,y-h/2+.031,.079,inside,.025,.028);
  }
  for(const s of [-1,1]){
    box(base,s*2.9875,.08,.014,4.025,.16,.028);
    glazed(s*2.42,1.795,1.64,1.29,false);
  }
  box(0x676e68,0,.02,.044,1.95,.04,.088);
  glazed(0,1.17,1.95,2.26,true);
  box(0x20312e,0,2.57,.036,2.55,.40,.061);
  box(0x243b34,0,2.57,.071,2.49,.34,.014);
}

export function tourOffice({box,face}) {
  const wall=0x60ada6, cream=0xf2e6c8, white=0xeeeae0;
  const panel=(c,x,y,w,h,z=.035,d=.07)=>box(c,x,y,z,w,h,d);
  const left=-3.76,right=-1.84,head=2.21;
  panel(wall,(-5+left)/2,1.49,left+5,2.98,-.07,.14);
  panel(wall,(right+5)/2,1.49,5-right,2.98,-.07,.14);
  panel(wall,-2.8,(2.98+head)/2,right-left,2.98-head,-.07,.14);
  for(const x of [left+.033,right-.033]) panel(0xc9bda3,x,head/2,.066,head);
  panel(0xc9bda3,-2.8,head-.035,1.92,.07);
  for(const s of [-1,1]){
    const x=-2.8+s*.446;
    panel(cream,x,1.075,.872,2.15,.019,.044);
    panel(0xd2c8ad,x,.53,.69,.76,.043,.009);
    panel(0x6d6250,-2.8+s*.115,1.025,.035,.18,.064,.032);
  }
  panel(0x6c293e,-2.8,2.59,1.85,.4);
  panel(0x674631,0,1.58,2.16,1.12,.052,.104);
  panel(0xa57d51,0,1.58,2,0.96,.111,.012);
   const x=2.95,y=1.53,w=2.44,h=1.18,f=.072;
  panel(0x668d8e,x,y,w-2*f,h-2*f,.286,.024);
  for(const s of [-1,1]){
    panel(white,x+s*(w-f)/2,y,f,h,.16,.32);
    panel(white,x,y+s*(h-f)/2,w-2*f,f,.16,.32);
  }
  panel(white,x,y,f,h-2*f,.30,.04);
  face(0x8bb0ae,[2.05,1.2,.300],[2.14,1.2,.300],
    [2.75,1.91,.300],[2.66,1.91,.300]);
  panel(0x796f62,x,.021,2.76,.042,.29,.58);
  const peb=[0x9d9688,0x766c60,0xb4aa97,0x8c8273];
  for(let i=0;i<24;i++){
    const px=1.68+(i%12)*.225+((i*17)%7)*.012;
    const z=.13+.25*Math.floor(i/12)+((i*11)%5)*.021;
    panel(peb[i%4],px,.046,.088+(i%3)*.021,.013,z,.064+(i%4)*.01);
  }
}

export function tropicalBed({face,box}) {
  box(0x584737,0,.021,0,4,.042,.85);
  const colors=[
    [0x417b38,0x73a34e],[0x778a27,0xb1bf48],[0x813f34,0xb96445],
    [0x3b703e,0x639653],[0x9d5141,0xc2764d]
  ];
  for(let i=0;i<7;i++){
    const x=(i-3)*.525,z=i%2 ? .058:-.058;
    const h=.195+(i*3%5)*.017,r=.13+(i%3)*.012,y=.042;
    const p=(a,R,Y)=>[x+Math.cos(a)*R,Y,z+Math.sin(a)*R];
    const terr=i%3===0?0x8f7354:0xa66649;
    for(let j=0;j<10;j++){
      const a=j*Math.PI/5,b=(j+1)*Math.PI/5;
      face(terr,p(a,r*.68,y),p(b,r*.68,y),p(b,r,y+h),p(a,r,y+h));
      face(0xb58260,p(a,r,y+h),p(b,r,y+h),p(b,r*.86,y+h+.013),p(a,r*.86,y+h+.013));
      face(0x423326,[x,y+h+.001,z],p(a,r*.89,y+h+.001),p(b,r*.89,y+h+.001));
    }
    for(let k=0;k<8;k++){
      const a=2.399963*k+i*.73,c=Math.cos(a),s=Math.sin(a);
      const tier=k<4?0:1,L=.24+.037*((i+k)%3)-tier*.035;
      const C=colors[(i+Math.floor(k/3))%colors.length];
      const q=(u,v,Y)=>[x+c*u-s*v,Y,z+s*u+c*v];
      const root=y+h+.004,F=root+.16+tier*.14+k*.008;
      const A=q(.045,0,F-.050),T=q(L,0,F-.042);
      const M=q(L*.49,0,F+.027),w=.042+.006*((i+k)%3);
      const S=q(L*.49,-w,F),E=q(L*.49,w,F-.008);
      face(0x526a31,q(0,-.012,root),q(0,.012,root),A);
      face(C[0],A,S,M); face(C[0],M,S,T);
      face(C[1],A,M,E); face(C[1],M,T,E);
    }
  }
}

export function causeway({face}) {
  const ring=[[-.72,-1],[.72,-1],[1,-.72],[1,.72],
    [.72,1],[-.72,1],[-1,.72],[-1,-.72]];
  const post=[0x8f8c82,0xaaa79b,0xb9b5a9,0xbab6a8,
    0xa9a597,0x949087,0x79796f,0x7e7c73];
  const stone=[0x817d73,0xc8c1b3,0xa09c90,0x918a7e];
  for(let k=-2;k<=2;k++){
    const x=k*1.9;
    const p=(i,h)=>{
      const [a,b]=ring[i%8],r=.23-.065*h/1.1;
      return [x+r*a,h,r*b];
    };
    for(let i=0;i<8;i++){
      face(0x77746a,p(i,0),p(i+1,0),p(i+1,.035),p(i,.035));
      face(post[i],p(i,.035),p(i+1,.035),p(i+1,1.1),p(i,1.1));
      face(0xc3bfb2,[x,1.1,0],p(i,1.1),p(i+1,1.1));
      for(let n=0;n<8;n++){
        const j=(k+2)*64+i*8+n;
        const u=.15+.70*((j*23+7)%97)/97;
        const h=.09+.93*((j*37+11)%101)/101;
        const a=p(i,h),b=p(i+1,h);
        const dx=b[0]-a[0],dz=b[2]-a[2],m=Math.hypot(dx,dz);
        const X=a[0]+u*dx+.002*dz/m,Z=a[2]+u*dz-.002*dx/m;
        const s=.009+.010*((j*19+13)%29)/29;
        face(stone[j%4],[X-s*dx/m,h-.006,Z-s*dz/m],
          [X+s*dx/m,h-.004,Z+s*dz/m],[X,h+s,Z]);
      }
    }
  }
  const rail=[0xc1bcb0,0xd0c9bb,0xc4beb1,0xada79b,0x948f85,
    0x7b776e,0x77736a,0x868277,0xa19c91,0xb3ada1];
  const dark=[0xa9a499,0xb8b2a5,0xaca69a,0x958f84,0x7e796f,
    0x67635c,0x635f57,0x726e64,0x898479,0x9b958b];
  const cuts=[-4.75];
  for(let k=-2;k<=2;k++)cuts.push(k*1.9-.24,k*1.9+.24);
  cuts.push(4.75);
  for(const y of [.43,.92]){
    const p=(x,i)=>{
      const a=(i%10)*Math.PI/5;
      return [x,y+.074*Math.sin(a),.081*Math.cos(a)];
    };
    for(let i=0;i<10;i++){
      for(let j=0;j<cuts.length-1;j++){
        const a=cuts[j],b=cuts[j+1];
        face((j%2?dark:rail)[i],p(a,i),p(b,i),p(b,i+1),p(a,i+1));
      }
    }
  }
}

export function graduate({box,beam,face}) {
  const cream=0xdfd4b7, black=0x222829, glass=0x34484a;
  box(cream,0,3.25,.007,15.4,6.5,.014);
  for(const x of [-5.6,-2.8,0,2.8,5.6]) {
    box(black,x,5.43,.067,2.20,1.48,.106);
    for(const s of [-1,1]){
      const c=x+s*.54;
      box(0x303a3a,c,5.43,.126,1.02,1.36,.027);
      for(let j=0;j<9;j++){
        const y=4.86+.14*j;
        face(j%2?0x3f4847:0x343d3c,
          [c-.48,y,.203],[c+.48,y,.203],
          [c+.48,y+.08,.145],[c-.48,y+.08,.145]);
      }
    }
    box(black,x,5.43,.155,.061,1.41,.083);
    box(0xb8af99,x,4.67,.107,2.27,.06,.184);
  }
  for(const x of [-4.85,0,4.85]){
    box(black,x,1.64,.053,2.87,1.74,.074);
    box(glass,x,1.64,.095,2.73,1.60,.024);
    const rail=0x272d2d;
    for(let i=-6;i<=6;i++)
      box(rail,x+i*.212,1.64,.131,.024,1.60,.033);
    for(const y of [.91,1.64,2.37])
      box(rail,x,y,.145,2.73,.029,.028);
  }
  box(0xb8ae96,0,3.04,.85,15.4,.26,1.70);
  box(0xd2c6ab,0,3.14,.85,15.4,.06,1.70);
  box(0x258c93,0,3.52,1.679,14,.88,.041);
  box(0x328f97,0,3.935,1.699,14,.05,.030);
}

export function hospitality({box,beam,face}) {
  const aggregate=0x464541, edge=0x5c5952, recess=0x242624;
  const rect=(c,a,b,l,h,z)=>face(c,[a,l,z],[b,l,z],[b,h,z],[a,h,z]);
  const wall=(c,a,b,l,h,d)=>box(c,(a+b)/2,(l+h)/2,d/2,b-a,h-l,d);
  wall(aggregate,-5,5,3.54,6.10,.095);
  wall(aggregate,-5,-3.61,0,3.07,.18);
  wall(aggregate,-1.19,.10,0,3.07,.18);
  wall(0x56534d,.10,5,0,.75,.15);
  wall(0x4a4944,.10,5,1.77,3.37,.24);
  rect(0x222e30,.10,5,.75,1.77,.041);
  for(let i=0;i<6;i++){
    const x=.51+i*.812;
    rect(i%3?0x334143:0x3b4746,x-.375,x+.375,.803,1.716,.044);
    box(0x262a29,x-.399,1.26,.062,.046,1.02,.039);
  }
  box(edge,2.55,.754,.114,4.9,.050,.227);
  for(const x of [-4.82,.31,2.56,4.82]){
    const a=x-.17,b=x+.17;
    wall(aggregate,a,b,.085,6.03,.35);
    rect(edge,a+.013,a+.037,.10,6.01,.352);
    for(let i=0;i<18;i++){
      const y=.19+i*.313,u=a+.059+((i*13)%17)*.012;
      const e=.011+(i%4)*.004;
      face([0x5b5750,0x363733,0x6a6458][i%3],
        [u,y,.353],[u+e,y+.006,.353],[u-e*.22,y+e,.353]);
    }
  }
  rect(recess,-3.61,-1.19,0,2.93,.012);
  box(0x171c1c,-2.4,1.15,.036,1.98,2.27,.044);
  for(const s of [-1,1]){
    box(s<0?0x333d3b:0x2e3837,-2.4+s*.462,1.15,.071,.875,2.12,.016);
    box(0x8a8880,-2.4+s*.116,1.09,.093,.022,.18,.028);
  }
  box(0x4d4b44,-2.4,.041,.076,2.04,.082,.152);
  box(0x3d3c37,-2.4,3.10,.95,4,.43,1.90);
  rect(0x514e46,-4.40,-.40,2.94,3.22,1.9005);
}

export function prayerEntry({box,beam,face}) {
  const cream=0xe6dcc3, mint=0x94bcb0, white=0xf2eee1;
  const b=(c,x,y,z,w,h,d)=>box(c,x,y,z,w,h,d);
  for(const s of [-1,1]){
    b(mint,s*1.706,1.57,.20,.238,3.14,.4);
    b(0xb2c8b8,s*1.763,1.57,.414,.114,3.14,.028);
  }
  b(cream,0,3.275,1.30,3.65,.17,2.60);
  b(0x9fa9a8,0,3.171,1.30,3.59,.038,2.52);
  for(let j=-15;j<=15;j++){
    b(j%3===0?0xb8c1be:0xa8b3af,
      j*.114,3.137,1.30,.043,.030,2.49);
  }
  for(const x of [-.87,.87]){
    b(0x808b86,x,3.112,1.39,.13,.046,1.59);
    b(0xf7f4e5,x,3.083,1.39,.095,.016,1.48);
  }
  b(0x253b39,0,1.265,.035,2.19,2.53,.052);
  for(const x of [-1.075,1.075])
    b(white,x,1.265,.08,.052,2.53,.042);
  for(const y of [.031,2.181,2.504])
    b(white,0,y,.081,2.11,.050,.044);
  b(0x48625f,0,2.343,.067,2.08,.263,.012);
  b(white,0,1.09,.085,.042,2.133,.038);
  for(const s of [-1,1]){
    b(s<0?0x344e4b:0x3b5754,s*.526,1.096,.067,
      1.005,2.067,.015);
    b(0xc3c8bd,s*.09,1.11,.113,.023,.216,.044);
  }
  b(0x3e5b55,0,2.72,.052,1.26,.225,.081);
  b(0x54726a,0,2.72,.097,1.212,.177,.010);
}

export function stairFlight({box,beam,face}) {
  const front=1.20, inside=.995, back=-1.20, n=18;
  const pitch=x=>Math.min(3,(4-x)*3/5.6);
  const underside=x=>Math.max(0,pitch(x)-.28);
  const p=(x,y,z)=>[x,y,z];
  const flat=(c,l,r,y0,y1,z0,z1)=>face(c,
    p(l,y0,z0),p(r,y1,z0),p(r,y1,z1),p(l,y0,z1));
  function span(l,r,t) {
    const a=underside(l), b=underside(r);
    flat(0xa5a49b,l,r,t,t,back,front);
    flat(0x777c76,l,r,a,b,back,front);
    for(const z of [back,front])
      face(z>0?0x92998f:0x858b82,
        p(l,a,z),p(r,b,z),p(r,t,z),p(l,t,z));
    const L=pitch(l)+1,R=pitch(r)+1;
    for(const z of [inside,front])
      face(z===front?0x58887d:0x71948b,
        p(l,t,z),p(r,t,z),p(r,R,z),p(l,L,z));
    flat(0x83a69b,l,r,L,R,inside,front);
  }
  for(let i=0;i<n;i++){
    const r=4-5.6*i/n,l=4-5.6*(i+1)/n,t=3*(i+1)/n;
    span(l,r,t);
    face(0x8a9086,p(r,3*i/n,back),p(r,3*i/n,front),
      p(r,t,front),p(r,t,back));
    if(i===0) face(0x668f83,p(r,t,inside),p(r,t,front),
      p(r,1,front),p(r,1,inside));
  }
  span(-4,-1.6,3);
  face(0x858b82,p(-4,2.72,back),p(-4,2.72,front),
    p(-4,3,front),p(-4,3,back));
  face(0x668f83,p(-4,3,inside),p(-4,3,front),
    p(-4,4,front),p(-4,4,inside));
}
