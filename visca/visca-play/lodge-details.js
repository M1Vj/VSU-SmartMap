export function sunGate({box,beam,cyl}) {
  const red=0x823e33, dark=0x63342e, edge=0xa15948;
  const panel=(P,w,n,frame)=>{
    for(const y of [.15,1.39]) beam(frame,P(0,y),P(w,y),.045);
    for(const u of [0,w]) beam(frame,P(u,.15),P(u,1.39),.045);
    const cy=.92, r=.087, step=w/n;
    for(let i=1;i<n;i++){
      const u=i*step;
      beam(red,P(u,.15),P(u,cy-r),.019);
      beam(red,P(u,cy+r),P(u,1.39),.019);
      for(let j=0;j<12;j++){
        const a=j*Math.PI/6,b=(j+1)*Math.PI/6;
        beam(j<6?edge:red,P(u+r*Math.cos(a),cy+r*Math.sin(a)),
          P(u+r*Math.cos(b),cy+r*Math.sin(b)),.016);
      }
    }
  };
  for(const s of [-1,1]){
    const x=s*1.47;
    for(const ix of [1.47,3.68]){
      box(dark,s*ix,.706,0,.08,1.412,.08);
      box(edge,s*ix,1.428,0,.09,.044,.09);
    }
    panel((u,y)=>[s*(1.51+u),y,0],2.15,10,red);
    const L=(u,y)=>[x+s*.14*u,y,-.99015*u-.048];
    panel(L,1.39,7,dark);
    for(const y of [.32,1.19]) cyl(edge,x,y,-.047,.027,.10);
    beam(dark,L(1.39,.76),L(1.39,.89),.034);
  }
}

export function lodgeLamp({box,beam,face,cyl}) {
  box(0xb18b3e,0,.105,0,.38,.21,.38);
  box(0xc6a453,0,.229,0,.33,.038,.33);
  box(0x567b87,0,.405,0,.175,.36,.175);
  box(0x608893,0,1.9075,0,.116,2.805,.116);
  box(0x7397a0,0,2.145,.059,.030,2.18,.003);
  beam(0x547985,[0,3.29,0],[0,3.48,.236],.108);
  const ring=(width,y,z,tilt)=>[
    [-width,y-width*tilt,z-width],[width,y-width*tilt,z-width],
    [width,y+width*tilt,z+width],[-width,y+width*tilt,z+width]
  ];
  const a=ring(.127,3.515,.252,-.16);
  const b=ring(.164,3.633,.236,-.16);
  const c=ring(.171,3.646,.236,-.16);
  const d=ring(.107,3.700,.236,0);
  const glass=[0xd6ceb0,0xe0d7b9,0xf2e9ce,0xc8c0a6];
  for(let j=0;j<4;j++){
    const k=(j+1)%4;
    face(glass[j],a[j],a[k],b[k]); face(glass[j],a[j],b[k],b[j]);
    face(0x476773,b[j],b[k],c[k]); face(0x476773,b[j],c[k],c[j]);
    face(0x648994,c[j],c[k],d[k]); face(0x648994,c[j],d[k],d[j]);
    beam(0x5b7780,a[j],b[j],.014);
  }
  face(0xc2b797,...a);
  face(0x77969b,...d);
}

export function walingPath({box,face}) {
  const slabs=[0xc9c4b6,0xc4bfb1,0xcdc7b9];
  const stone=[0x69685d,0x827f70,0x777468,0x938f80];
  const r=n=>{const x=Math.sin(41.73*n+1.1)*43758.5453;return x-Math.floor(x);};
  box(0x8c877a,0,-.041,4,1.6,.07,8);
  for(let i=0;i<8;i++){
    const a=i+(i?.007:0),b=i+1-(i<7?.007:0);
    face(slabs[(5*i+(i>>1))%3],[-.8,0,a],[.8,0,a],[.8,0,b],[-.8,0,b]);
  }
  for(const s of [-1,1]){
    for(let i=0;i<30;i++){
      const n=i+(s>0?41:0),z=(i+.5)*8/30+(r(n)-.5)*.023;
      const x=.862+.018*r(n+14),h=.021+.029*r(n+91);
      const p=Array.from({length:5},(_,j)=>{
        const a=(j+.19*r(n*7+j))*Math.PI*2/5;
        return [s*(x+(.044+.012*r(n+j))*Math.cos(a)),.004,
          z+(.074+.03*r(n*4+j))*Math.sin(a)];
      });
      const c=[s*x,h,z];
      for(let j=0;j<5;j++)face(stone[(i+j+(s>0?1:0))%4],p[j],p[(j+1)%5],c);
    }
    for(let i=0;i<10;i++){
      const z=.37+.8*i+.12*r(i+18*s),x=.96+.05*r(i+29*s);
      for(let j=0;j<5;j++){
        const a=2.4*j+.43*r(i+j),dx=Math.cos(a),dz=Math.sin(a);
        const l=.08+.05*r(71*i+j),h=.055+.09*r(33*i+j);
        const A=[s*x,0,z],T=[s*(x+dx*l),h,z+dz*l];
        const M=[s*(x+dx*l*.52),h*.77,z+dz*l*.52];
        const E=k=>[s*(x+dx*l*.47-k*dz*.024),h*.5,z+dz*l*.47+k*dx*.024];
        face(0x526d38,A,E(-1),M);face(0x526d38,M,E(-1),T);
        face(0x76934d,A,M,E(1));face(0x76934d,M,T,E(1));
      }
    }
  }
}

export function hostelWindow({box,beam,face,cyl}) {
  const white=0xefece1, inner=0xd9ddd3, shade=0xc2c9c1;
  const y=1.62,w=2,h=1.42,r=.064;
  box(0x737d75,0,y,.022,w,h,.040);
  for(const s of [-1,1]){
    box(white,s*(w-r)/2,y,.051,r,h,.061);
    box(s>0?white:shade,0,y+s*(h-r)/2,.055,w-2*r,r,.069);
  }
  box(white,0,y,.059,.066,h-2*r,.067);
  for(const s of [-1,1]){
    const c=s*.484;
    box(inner,c,y,.046,.862,1.23,.048);
    box(0x202e31,c,y,.073,.772,1.14,.022);
    for(const d of [-1,1])
      box(shade,c+d*.129,y,.090,.025,1.14,.027);
    box(0x9aa39a,s*.112,1.53,.099,.026,.102,.022);
  }
}

export function planterBed({box,beam,face,cyl}) {
  const centers=[[-.60,-.13],[-.53,.17],[-.40,-.195],[-.32,.06],
    [-.235,.185],[-.12,-.16],[-.03,.041],[.12,.185],[.19,-.18],
    [.32,.022],[.44,.165],[.52,-.175],[.60,.057]];
  const shades=[[0x365a31,0x648542],[0x445f2c,0x80994a],
    [0x2f4c2d,0x58753e],[0x5b7033,0x95a451]];
  const rnd=n=>((n*73+31)*(n*41+29)%997)/997;
  for(let i=0;i<centers.length;i++){
    const [x,z]=centers[i],scale=.78+.22*rnd(i+78);
    for(let j=0;j<7;j++){
      const k=i*7+j,a=j*2.399963+i*.81+.36*rnd(k+19);
      const c=Math.cos(a),s=Math.sin(a);
      const h=(.19+.20*rnd(k+211))*scale;
      const l=.048+.082*rnd(k+53),w=.011+.012*rnd(k+96);
      const p=(u,v,y)=>[x+u*c-v*s,y,z+u*s+v*c];
      const B=p(.013,0,0),L=p(l*.47,-w,h*.63);
      const R=p(l*.47,w,h*.61),M=p(l*.45,0,h*.68+.012);
      const T=p(l,0,h*(j%3===0?.88:1));
      const [dark,light]=shades[(i+j+Math.floor(3*rnd(k+42)))%4];
      face(dark,B,L,M);
      face(light,B,M,R);
      face(dark,M,L,T);
      face(light,M,T,R);
    }
  }
}

export function lodgeRail({box,beam,face,cyl}) {
  const white=0xf1eee3, mortar=0x797969;
  box(mortar,0,-.085,-.04,2.84,1.33,.32);
  box(0xd5cdb8,0,.578,-.034,2.84,.044,.37);
  const palette=[0x68685d,0x929080,0xa49b86,0x585c55,0x7f8071,0x8a8071];
  for(let row=0;row<6;row++){
    const n=8+row%2,w=2.82/n;
    for(let j=0;j<n;j++){
      const i=row*11+j,x=-1.41+(j+.5)*w+.022*Math.sin(i*8.7);
      const y=-.645+row*.216+.014*Math.cos(i*6.15);
      const z=.123+.009*(1+Math.sin(i*4.37)),p=[];
      for(let k=0;k<8;k++){
        const a=(k+.15*Math.sin(i+k*2))*Math.PI/4;
        const s=.87+.12*Math.cos(i*1.37+k*3.26);
        p.push([x+w*.425*s*Math.cos(a),y+.091*s*Math.sin(a),z]);
      }
      const c=[x+.018*Math.cos(i),y,z+.023],tone=palette[(i*7+row)%6];
      for(let k=0;k<8;k++)
        face(k<3?tone+0x090908:tone,p[k],p[(k+1)%8],c);
    }
  }
  for(const x of [-1.369,0,1.369])
    box(white,x,.825,-.027,.10,.45,.115);
  for(const x of [-.6845,.6845]){
    box(white,x,.762,-.027,1.286,.074,.095);
    box(0xf8f5eb,x,1.013,-.025,1.286,.074,.112);
  }
}

export function hedgeRun({box,beam,face,cyl}) {
  const greens=[0x263c2b,0x324e31,0x405e38,0x4b673b,0x557043];
  for(let i=0;i<6;i++){
    const x=(i-2.5)*.5,z=.014*Math.sin(i*2.4);
    const rx=i===0||i===5?.25:.273;
    const r=(j,k)=>{
      const a=j*Math.PI/4,u=Math.cos(a),v=Math.sin(a);
      const w=[.76,1,.85][k],d=[.78,1,.80][k];
      return [x+rx*w*u,[0,.23,.441][k]+
        (k===0?0:.018*Math.sin(i*2.3+j*1.17)),z+.222*d*v];
    };
    const top=[x+.021*Math.sin(i*1.3),.55,z-.022];
    for(let j=0;j<8;j++){
      for(let k=0;k<2;k++){
        const a=r(j,k),b=r(j+1,k),c=r(j+1,k+1),d=r(j,k+1);
        face(greens[(j+i)%2+k],a,b,c);
        face(greens[(j+i+1)%2+k],a,c,d);
      }
      face(greens[2+(i+j)%3],r(j,2),r(j+1,2),top);
    }
    for(let j=0;j<4;j++){
      const X=x+(j-1.5)*.11,Z=z+.191+.021*Math.sin(i+j*2.1);
      const Y=.396+.042*(.5+.5*Math.sin(i*4+j*2));
      const c=[0x9b5864,0xbd7580,0x8e4658][(i+j)%3];
      const P=[X,Y,Z];
      for(let k=0;k<5;k++){
        const a=(k+.5)*2*Math.PI/5,b=a+.47,d=a-.47;
        face(c,P,[X+.025*Math.cos(b),Y+.025*Math.sin(b),Z+.019],
          [X+.025*Math.cos(d),Y+.025*Math.sin(d),Z+.020]);
      }
      face(0xd5ab78,P,[X-.009,Y-.004,Z+.021],[X+.005,Y+.008,Z+.022]);
    }
  }
}

export function sunRoom({box,beam,face,cyl}) {
  const a=.84,h=2.26;
  const z=[0,-.21,-.80,-1.76,-3];
  const left=[0xf2e5c6,0xffecbf,0xffeab7,0xffe7ae];
  const right=[0xeee0be,0xf8e3b9,0xffecbe,0xffe7aa];
  const head=[0xc3bca3,0xbab49c,0xb0ab94,0xa19e89];
  for(let i=0;i<4;i++){
    const f=z[i],b=z[i+1];
    face(left[i],[-a,0,f],[-a,0,b],[-a,h,b],[-a,h,f]);
    face(right[i],[a,0,b],[a,0,f],[a,h,f],[a,h,b]);
    face(head[i],[-a,h,f],[-a,h,b],[a,h,b],[a,h,f]);
  }
  face(0x51724a,[-a,0,-3],[a,0,-3],[a,h,-3],[-a,h,-3]);
}

export function sunChairs({box,beam,face,cyl}) {
  const frame=0xc1c6b4, seat=0xe9e7d4, rim=0xb9bba8;
  for(const x of [-.26,.26]){
    box(rim,x,.421,-2.801,.365,.050,.270);
    box(seat,x,.452,-2.794,.348,.016,.254);
    for(const s of [-1,1]){
      beam(frame,[x+s*.167,.019,-2.677],[x+s*.147,.407,-2.698],.022);
      beam(frame,[x+s*.167,.019,-2.926],[x+s*.147,.407,-2.906],.022);
      beam(frame,[x+s*.147,.43,-2.906],[x+s*.146,.816,-2.929],.026);
    }
    box(rim,x,.765,-2.922,.342,.150,.032);
    box(0xf1eedb,x,.771,-2.900,.319,.123,.014);
  }
  box(0xb49756,0,1.26,-2.971,.48,.26,.022);
  box(0xf8ebbd,0,1.26,-2.955,.443,.221,.014);
}

export function sunEmblem({box,beam,face,cyl}) {
  const ink=0x23201d,Y=2.603,Z=.118,N=28;
  const p=(r,a)=>[r*Math.cos(a),Y+r*Math.sin(a),Z];
  for(let j=0;j<N;j++){
    const a=j*Math.PI/N,b=(j+1)*Math.PI/N;
    face(ink,p(.55,a),p(.55,b),p(.537,b),p(.537,a));
  }
  face(ink,[-.725,2.420,Z],[.725,2.420,Z],
    [.725,2.431,Z],[-.725,2.431,Z]);
  const O=[0,Y,Z];
  for(let j=0;j<12;j++)
    face(ink,O,p(.098,j*Math.PI/12),p(.098,(j+1)*Math.PI/12));
  for(let j=0;j<9;j++){
    const a=(j+.5)*Math.PI/9,R=j%2===0?.145:.125;
    face(ink,p(.113,a-.056),p(R,a),p(.113,a+.056));
  }
  face(ink,[-.145,Y-.012,Z],[.145,Y-.012,Z],
    [.145,Y,Z],[-.145,Y,Z]);
}

export function porchStone({box,beam,face,cyl}) {
  const colors=[0x5b5e59,0x6e716b,0x7b7d75,0x555b57,0x8a887d];
  const rnd=n=>{const x=Math.sin(n*19.79+3.57)*43758.5453;return x-Math.floor(x);};
  box(0x928d80,0,-.47,-.09,1.92,1.26,.18);
  box(0xb8b4a5,0,.19,-.073,1.92,.06,.212);
  for(let row=0;row<6;row++){
    const n=7+row%2,w=1.90/n;
    for(let i=0;i<n;i++){
      const k=row*11+i,x=-.95+(i+.5)*w+(rnd(k+5)-.5)*.026;
      const y=-.995+row*.21+(rnd(k+17)-.5)*.022;
      const z=.018+.015*rnd(k+29),rim=[],inset=[];
      for(let j=0;j<7;j++){
        const a=(j+.32*(rnd(k*13+j)-.5))*2*Math.PI/7;
        const u=w*(.36+.07*rnd(k+j+55))*Math.cos(a);
        const v=(.070+.022*rnd(k*5+j))*Math.sin(a);
        rim.push([x+u,y+v,.0008]);
        inset.push([x+.86*u,y+.84*v,z]);
      }
      const hub=[x+.013*(rnd(k+83)-.5),y+.009,z+.008];
      const tone=colors[Math.floor(rnd(k+101)*colors.length)];
      for(let j=0;j<7;j++){
        const b=(j+1)%7,edge=j<3?0x555954:0x74766c;
        face(edge,rim[j],rim[b],inset[b]);
        face(edge,rim[j],inset[b],inset[j]);
        face(j<3?tone+0x060606:tone,inset[j],inset[b],hub);
      }
    }
  }
}

export function shadeBush({box,beam,face,cyl}) {
  const G=[0x28452c,0x355437,0x456540,0x56774a,0x648354];
  const B=[[-.28,.64,.02,.34,.29,.29],[.29,.76,-.06,.33,.34,.30],
    [-.11,1.06,.13,.37,.33,.23],[.15,1.27,-.11,.35,.31,.24],
    [-.16,1.48,-.04,.30,.34,.25],[.25,1.08,.13,.27,.29,.22]];
  B.forEach(([x,y,z,w,h,d],i)=>{
    const n=9,P=[x-.047,y+h,z-.035],Q=[x+.046,y-h,z+.016];
    beam(0x514735,[.055,.02,0],Q,.033);
    const ring=(j,k)=>{
      const a=j*2*Math.PI/n+.44*i;
      const r=(k?.72:1)*(.93+.07*Math.sin(3*a+i));
      return [x+w*r*Math.cos(a),y+h*(k?.56:-.17)+.052*Math.sin(4*a+i),
        z+d*r*Math.sin(a)];
    };
    for(let j=0;j<n;j++){
      const a=ring(j,0),b=ring(j+1,0),c=ring(j+1,1),e=ring(j,1);
      face(G[j%2],Q,b,a);
      face(G[1+(i+j)%3],a,b,e);
      face(G[2+(i+j)%2],b,c,e);
      face(G[3+(i+j)%2],e,c,P);
      const m=a.map((v,k)=>(v+e[k])*.5);
      const t=[a[0],a[1]+.09,a[2]];
      const u=[m[0],m[1]+.02,m[2]+.019];
      face(G[2+j%3],m,b,u);
      face(G[1+j%3],b,t,u);
    }
  });
  for(const [x,y,z] of [[-.31,1.55,.13],[-.25,1.15,.341],[.26,1.37,.275],[.09,1.18,.348]]){
    for(let j=0;j<5;j++){
      const a=j*2.4,X=x+.046*Math.cos(a),Y=y+.039*Math.sin(a);
      const m=[X,Y,z+.005],l=[X-.016,Y,z],r=[X+.016,Y,z];
      face(0xe6dfba,l,[X,Y+.018,z+.002],r,m);
      face(0xf7edcf,l,m,r,[X,Y-.014,z+.002]);
    }
  }
}

export function walingShade({box,beam,face,cyl}) {
  const L=.27,R=2.50,M=(L+R)/2;
  const z=[.01,-.51,-1.22,-2.02,-2.80];
  const green=[
    [0x566a55,0x4e634f,0x61715b],
    [0x475b49,0x405344,0x4e6150],
    [0x394d40,0x33463b,0x415348],
    [0x2e4035,0x293a31,0x35463a]
  ];
  for(let k=0;k<4;k++){
    const a=z[k],b=z[k+1],p=green[k];
    const q=(c,x,u,y)=>face(c,[x,y,a],[u,y,a],[u,y,b],[x,y,b]);
    q(p[1],L,R,2.745);
    for(let i=0;i<10;i++){
      const x=L+.018+i*.22;
      q(p[(i*2+k)%3],x,x+.191,2.724);
      face(p[1],[x+.191,2.724,a],[x+.191,2.724,b],
        [x+.191,2.745,b],[x+.191,2.745,a]);
    }
    for(const x of [L+.024,R-.024]){
      box(p[1],x,2.691,(a+b)/2,.048,.124,a-b-.004);
    }
  }
  for(const d of [.01,-.51,-1.22,-2.02,-2.80]){
    const t=.040,c=Math.min(-.010,Math.max(-2.780,d));
    box(d>-.9?0x405245:0x2c3c32,M,2.684,c,2.134,.063,t);
  }
}

export function walingStone({box,beam,face,cyl}) {
  const w=.65,g=.009;
  const tones=[0x99774c,0xa88454,0x9e7b4e,0xb08c5d,0x967247,0xa58050];
  box(0x796044,0,1.6,-.078,1.3,3.2,.156);
  for(let j=0;j<16;j++){
    const y=j*.20+g,h=(j+1)*.20-g;
    const shift=(j%2)*.1625;
    for(let i=-1;i<4;i++){
      const l=Math.max(-w,-w+i*.325+shift)+g;
      const r=Math.min(w,-w+(i+1)*.325+shift)-g;
      if(r-l<.045)continue;
      const k=(j*11+(i+1)*7)%tones.length;
      const z=.006+(k%3)*.002;
      face(tones[k],[l,y,z],[r,y,z],[r,h,z],[l,h,z]);
      face(0xbc9b68,[l,h,z],[r,h,z],[r,h+.004,.001],[l,h+.004,.001]);
      if((j+i+1)%3===0){
        const x=l+(r-l)*.69;
        face(k%2?0x8e6344:0x946d4a,
          [x-.015,h-.009,z+.002],[x+.012,h-.009,z+.002],
          [x+.005,y+.026,z+.002],[x-.007,y+.051,z+.002]);
      }
    }
  }
}

export function hostelAwning({box,beam,face,cyl}) {
  const L=-3.8,R=3.8,N=24,M=7;
  const z=t=>.44+1.89*t;
  const y=t=>4.15-1.19*(1.74*t-.74*t*t);
  const p=(x,t,d=0)=>[x*(.612+.388*t),y(t)+d,z(t)];
  // Folded edge with a light rolled return, continuous around both ends.
  beam(0x174965,p(L,1,-.062),p(R,1,-.062),.146);
  beam(0x4486ab,p(L,1.035,-.102),p(R,1.035,-.102),.038);
  for(const x of [L,R])for(let j=0;j<M;j++){
    beam(0x195474,p(x,j/M,-.052),p(x,(j+1)/M,-.052),.135);
    beam(0x5696ad,p(x,j/M,.016),p(x,(j+1)/M,.016),.044);
  }
  const rib=[0,.24,.42,.67,1],rel=[-.014,-.014,0,0,-.014];
  const paint=[0x1e6488,0x287c9f,0x4399b7,0x236e92];
  for(let i=0;i<N;i++){
    const x=L+i*(R-L)/N,w=(R-L)/N;
    for(let k=0;k<4;k++){
      const a=x+w*rib[k],b=x+w*rib[k+1],da=rel[k],db=rel[k+1];
      for(let j=0;j<M;j++){
        const f=j/M,t=(j+1)/M;
        face(paint[k],p(a,f,da),p(a,t,da),p(b,t,db),p(b,f,db));
      }
      face(0x19465e,p(a,1,da),p(b,1,db),p(b,1,-.093),p(a,1,-.093));
    }
  }
  for(let j=0;j<M;j++){
    const a=j/M,b=(j+1)/M;
    face(j<4?0x304d56:0x25424c,p(L,a,-.093),p(R,a,-.093),
      p(R,b,-.093),p(L,b,-.093));
    for(const x of [L,R]){
      face(0x173c51,p(x,a,-.014),p(x,b,-.014),
        p(x,b,-.093),p(x,a,-.093));
    }
  }
}

export function walingLobby({box,beam,face,cyl}) {
  const cream=0xe1d6b8, shade=0xb6ab90, iron=0x45534a;
  const top=z=>2.94-.07*z;
  const p=(x,z,h=0)=>[x,top(z)+h,z];
  const Z=-1,F=1.65;
  for(let i=0;i<28;i++){
    const a=-3.08+i*.22,b=a+.22,u=a+.084,v=a+.13;
    const q=(c,x,X,h,H)=>face(c,p(x,Z,h),p(X,Z,H),p(X,F,H),p(x,F,h));
    q(0x496d54,a,u,0,.026);
    q(i%4===0?0x64866a:0x55775d,u,v,.026,.026);
    q(0x395740,v,b,.026,0);
  }
  face(0x355746,p(-3.08,F,.008),p(3.08,F,.008),p(3.08,F,-.092),p(-3.08,F,-.092));
  for(const x of [-3.08,3.08])
    face(0x45624b,p(x,Z,0),p(x,F,0),p(x,F,-.06),p(x,Z,-.06));
  for(const z of [-.76,.57,1.48])
    beam(0x6b8062,p(-3,z,-.035),p(3,z,-.035),.055);
  for(const x of [-3,.21,2.58,3])
    box(cream,x,1.45,-.045,.14,2.90,.18);
  box(shade,0,2.83,-.05,6.16,.13,.19);
  for(const [a,b,n] of [[-2.93,.14,17],[2.66,2.93,1]]){
    for(const y of [.16,1.08,2.63]) box(iron,(a+b)/2,y,-.022,b-a,.038,.043);
    for(let i=1;i<=n;i++) box(iron,a+(b-a)*i/(n+1),1.395,-.022,.026,2.47,.04);
  }
  box(0x315443,0,2.877,1.63,6.24,.33,.075);
  for(let j=-36;j<=36;j++)box(0x416953,j*.085,2.867,1.675,.031,.29,.013);
  box(0x223d30,0,2.704,1.625,6.25,.055,.16);
  box(0x382b38,-1.46,1.88,.031,2.14,.64,.048);
  box(0x62465b,-1.46,1.88,.058,2.07,.57,.012);
  for(const x of [-2.96,2.96]) box(shade,x,1.39,-1.42,.14,2.78,2.64);
  box(0x47463e,0,1.41,-2.89,6.02,2.82,.15);
  box(0x80765f,1.37,1.105,-2.807,1.49,2.21,.016);
  for(const x of [1.01,1.73]) {
    box(0x363934,x,1.062,-2.788,.685,2.10,.022);
    box(0xa19883,x+(x<1.4?.17:-.17),1.02,-2.762,.025,.12,.021);
  }
}

export function sunEntry({box,beam,face,cyl}) {
  const W=6.04,D=.84,e=3.2,h=4.15,C=0xeee3cc;
  const rect=(c,l,r,a,b,z)=>face(c,[l,a,z],[r,a,z],[r,b,z],[l,b,z]);
  for(const s of [-1,1])
    box(C,s*(W+D)/2,1.13,-.09,W-D,2.26,.18);
  box(C,0,(2.26+e)/2,-.09,2*W,e-2.26,.18);
  for(let i=0;i<16;i++){
    const a=i*.20+.013,b=(i+1)*.20;
    if(a<2.26){
      rect(i%2?0xe8dbc2:C,-W,-D,a,b,.011);
      rect(i%2?0xe8dbc2:C,D,W,a,b,.011);
      if(b>2.26)rect(C,-D,D,2.26,b,.011);
    }else rect(i%2?0xe8dbc2:C,-W,W,a,b,.011);
  }
  const g=y=>W*(h-y)/(h-e);
  for(let i=0;i<5;i++){
    const a=e+i*.19,b=Math.min(h,a+.19);
    face(0xd4c4aa,[-g(a),a,0],[g(a),a,0],[g(b),b,0],
      ...(i===4?[]:[[-g(b),b,0]]));
    const y=a+.013;
    face(i%2?0xe8dbc2:C,[-g(y),y,.011],[g(y),y,.011],[g(b),b,.011],
      ...(i===4?[]:[[-g(b),b,.011]]));
  }
  for(const x of [-3.4,3.6]){
    box(0xb8ae98,x,1.55,.038,1.91,1.24,.052);
    box(0x263637,x,1.55,.071,1.76,1.10,.022);
    for(let j=-4;j<=4;j++)box(0x53564c,x+j*.177,1.55,.095,.029,1.1,.021);
    box(0x53564c,x,1.55,.104,1.76,.035,.018);
  }
  box(0x24488d,1.78,1.58,.041,1.12,.80,.060);
  box(0x3e61a3,1.78,1.58,.078,1.03,.70,.022);
  for(const s of [-1,1])box(0xd7ccb3,s*.873,1.13,.045,.065,2.26,.09);
  box(0xd7ccb3,0,2.29,.045,1.81,.06,.09);
  box(0xf2eee2,0,2.50,.058,1.45,.13,.105);
  const p=(a,r,z)=>[r*Math.cos(a),2.565+r*Math.sin(a),z];
  for(let j=0;j<12;j++){
    const a=j*Math.PI/12,b=(j+1)*Math.PI/12;
    face(j%2?0xf7f4e9:0xdcd6c7,[0,2.565,.099],p(a,.57,.099),p(b,.57,.099));
    if(j%2===0)face(0xffffff,p(a,.13,.103),p(b,.53,.103),p((a+b)/2,.53,.103));
  }
  for(const s of [-1,1]){
    beam(0xd9d6ca,[s*(W-.035),e,.14],[0,h,.14],.133);
    beam(0xf6f4ee,[s*(W-.035),e+.047,.229],[0,h+.047,.229],.081);
  }
}

export function travelerPalm({box,beam,face,cyl}) {
  const bark=[0x665a40,0x756748,0x81744d,0x635c3e,0x584b36,0x695f43];
  const trunk=[[0,.225],[.28,.192],[.89,.137],[1.24,.113]];
  const q=(i,[h,r])=>[r*Math.cos(i*Math.PI/3),h,r*Math.sin(i*Math.PI/3)];
  for(let j=0;j<3;j++) for(let i=0;i<6;i++)
    face(bark[(i+j)%6],q(i,trunk[j]),q(i+1,trunk[j]),
      q(i+1,trunk[j+1]),q(i,trunk[j+1]));
  const tips=[[-1.97,2.56],[-1.8,3.09],[-1.47,3.67],[-1.04,4.14],
    [-.54,4.49],[.02,4.7],[.56,4.54],[1.03,4.18],
    [1.46,3.69],[1.78,3.18],[1.95,2.71]];
  const t=[0,.17,.35,.43,.65,.74,1];
  for(let i=0;i<tips.length;i++){
    const [x,y]=tips[i],a=i-5,bx=a*.026,by=1.05+.027*(5-Math.abs(a));
    const dz=.17*Math.sin(i*2.39),m=Math.hypot(x-bx,y-by);
    const nx=(y-by)/m,ny=-(x-bx)/m,S=.43+.043*(i%3);
    const p=(g,w=0,z=0)=>[Math.max(-2,Math.min(2,bx+(x-bx)*g+nx*w)),
      by+(y-by)*g+ny*w,dz*g+.14*Math.sin(Math.PI*g)+z];
    const shell=(g,r)=>[p(g,r,-r*.45),p(g,-r,-r*.45),p(g,0,r*.75)];
    const A=shell(0,.042),B=shell(S*.53,.027),C=shell(S,.012);
    for(const [l,r] of [[A,B],[B,C]]) for(let k=0;k<3;k++){
      const n=(k+1)%3;
      face(k===0?0x9e9b60:0x66713d,l[k],l[n],r[n],r[k]);
    }
    const left=[0,.38,.95,.52,.94,.61,0],right=[0,.48,.59,1,.54,.67,0];
    for(const side of [-1,1]){
      const widths=side<0?left:right;
      const mid=j=>p(S+(1-S)*t[j]);
      const edge=j=>p(S+(1-S)*t[j],side*(.245+.016*(i%4))*widths[j],
        -.071*widths[j]);
      for(let j=0;j<6;j++){
        const c=side<0?(i%3===1?0x4a7439:0x366333):
          (i%3===0?0x82a154:0x6d9347);
        if(j!==0)face(c,mid(j),edge(j),edge(j+1));
        if(j!==5)face(j%2?c:c-0x070705,mid(j),edge(j+1),mid(j+1));
      }
    }
  }
}

export function hostelPortico({box,beam,face,sheet,cyl}) {
  const blue=0x2185ae,dark=0x146386,white=0xede9d9;
  const a=-4.9,b=.85,y=x=>5.46-.545*Math.abs(x);
  const p=(x,z,h=0)=>[x,y(x)+h,z];
  for(const s of [-1,1]){
    const e=4*s;
    sheet(blue,p(0,a),p(e,a),p(e,b),p(0,b));
    sheet(0x547d83,p(0,b,-.075),p(e,b,-.075),p(e,a,-.075),p(0,a,-.075));
    for(const z of [a,b])
      face(dark,p(0,z),p(e,z),p(e,z,-.075),p(0,z,-.075));
    face(dark,p(e,a),p(e,b),p(e,b,-.075),p(e,a,-.075));
    for(let i=1;i<=15;i++){
      const x=s*i*.249,u=x+.021,v=x-.021;
      face(i%3===0?0x4aa6c2:0x176d95,
        p(u,a,.010),p(v,a,.010),p(v,b,.010),p(u,b,.010));
    }
    cyl(white,s*2.9,1.59,-.14,.148,3.18);
    cyl(0xe6e1d1,s*2.9,3.176,-.14,.186,.105);
  }
  box(0xe4e9d9,0,4.38,.817,1.08,.72,.062);
  box(0x21676a,0,4.38,.848,.92,.55,.047);
  for(let i=0;i<5;i++)box(0x42928e,0,4.17+i*.104,.88,.86,.034,.021);
}

export function walingGallery({box,beam,face,cyl}) {
  const tan=0xbaa280, slab=0x938878, dark=0x4d4338;
  const maroon=0x653838, gray=0x717974, rust=0x8a5038;
  // Open frontage with a separate inner wall. A pair of screen banks sit
  // well behind the bars, visible in parallax from the approach.
  box(0x997f61,0,3.08,-1.46,5.92,5.92,.076);
  for(const y of [.28,3.075,6.15])box(0x827761,0,y,-.755,5.8,.115,1.48);
  for(const x of [-2.92,2.92])box(0x806947,x,3.08,-.775,.14,6.16,1.50);
  for(const y of [1.62,4.61])for(const x of [-1.8,0,1.8]){
    box(dark,x,y,-1.395,1.43,1.57,.05);
    for(let i=-2;i<=2;i++)box(0xa69574,x+i*.27,y,-1.36,.043,1.57,.04);
    box(0xb4a381,x,y,-1.35,1.5,.049,.042);
  }
  for(const x of [-2.89,2.89]) box(tan,x,3.12,-.026,.22,6.24,.30);
  box(0x8e745a,0,.16,-.024,5.56,.32,.31);
  box(tan,0,3.11,-.027,6,.25,.46);
  box(slab,0,3.006,.207,6,.066,.078);
  box(tan,0,6.13,-.09,6,.26,.29);
  box(0x545955,0,6.265,.028,6,.079,.78);
  box(0x919590,0,6.386,.025,6,.228,.78);
  box(0x646966,0,6.365,.417,6,.122,.046);
  for(const x of [-1.86,0,1.86]) {
    box(0x806048,x,1.59,-.13,.11,2.56,.27);
    box(tan,x,4.74,-.18,.105,2.91,.24);
  }
  for(let i=0;i<37;i++){
    const x=-2.70+i*.15;
    box(i%4===0?0x955045:maroon,x,1.62,.056,.029,2.60,.023);
  }
  for(const y of [.37,2.84]) box(0x4c2c2d,0,y,.029,5.48,.052,.068);
  for(const y of [3.267,3.72,4.24]) box(gray,0,y,.10,5.54,.045,.069);
  for(let i=0;i<21;i++){
    const x=-2.73+i*.273;
    box(i%5===0?0x59635d:gray,x,3.754,.098,
      i%5===0?.058:.027,1.012,.053);
  }
  const X=-1.5, a=X-.221, b=X+.221;
  for(const x of [a,b]) box(rust,x,3.24,.184,.045,6.08,.047);
  for(let i=0;i<21;i++) box(0x9b6146,X,.34+i*.279,.200,.441,.032,.046);
  for(const y of [.54,1.88,3.25,4.58,5.94])
    for(const x of [a,b]) box(0x744735,x,y,.098,.048,.055,.176);
  const hoop=(y,i)=>{
    const t=i*Math.PI/8;
    return [X-.244*Math.cos(t),y,.201+.36*Math.sin(t)];
  };
  for(let j=0;j<6;j++){
    const y=2.28+j*.73;
    for(let i=0;i<8;i++) beam(rust,hoop(y,i),hoop(y,i+1),.027);
  }
  for(const i of [1,4,7]) beam(0x9b6349,hoop(2.28,i),hoop(5.93,i),.024);
}

export function hostelCrest({box,beam,face,cyl}) {
  const N=20,Y=1.7,stone=0x414541;
  const arc=(i,w,h,z)=>{
    const t=Math.PI*i/N;
    return [w*Math.cos(t),Y+h*Math.sin(t),z];
  };
  box(stone,0,1.025,-.175,2.48,1.35,.35);
  for(const x of [-1.29,1.29]){
    box(0x777369,x,.85,-.14,.52,1.7,.42);
    box(0xa39a87,x,.077,-.121,.52,.154,.43);
  }
  for(let i=0;i<N;i++){
    const j=i+1;
    const a=arc(i,1.49,.60,.032),b=arc(j,1.49,.60,.032);
    const c=arc(i,1.43,.55,.122),d=arc(j,1.43,.55,.122);
    const e=arc(i,1.24,.438,.122),f=arc(j,1.24,.438,.122);
    const g=arc(i,1.18,.392,0),h=arc(j,1.18,.392,0);
    const q=(col,A,B,C,D)=>{face(col,A,B,C);face(col,A,C,D);};
    q(0xbbb29e,a,b,d,c);
    q(0xe4dac3,c,d,f,e);
    q(0xb6ac99,e,f,h,g);
    const u=arc(i,1.49,.60,-.35),v=arc(j,1.49,.60,-.35);
    q(0x867f71,a,u,v,b);
    face(0x575951,[0,Y,-.35],v,u);
    face(stone,[0,Y,0],g,h);
  }
  const noise=n=>.5+.5*Math.sin(n*2.399963+.8);
  // Stagger dark river gravel across the infill as well as the columns.
  // Stay behind the applied lettering and inside the inner arch.
  const gravel=[0x6b6557,0x514e46,0x777465,0x554f40,0x746956,0x504d47];
  for(let row=0;row<22;row++)for(let i=-13;i<=13;i++){
    const n=row*29+i,x=.076*i+.032*(row%2)+.011*noise(n*19);
    const y=.403+.077*row+.012*noise(n*31);
    if(y>1.65+.386*Math.sqrt(1-(x/1.18)**2))continue;
    const r=.027+.011*noise(n*41);
    const a=[x-r,y,.005],b=[x-.009,y+r,.011],c=[x+r,y+.004,.005],d=[x+.007,y-r,.007];
    face(gravel[(n+18)%6],a,b,c);
    face(gravel[(n+19)%6],a,c,d);
  }
  const shades=[0x888178,0xa29a88,0x625f56,0xb1a996,0x79746a];
  for(const s of [-1,1])for(let i=0;i<48;i++){
    const x=s*1.29+(noise(i*11+2*s)-.5)*.383;
    const y=.19+(i+.72*noise(i+s))*1.45/48;
    const rx=.018+.030*noise(i*9+7),ry=.012+.017*noise(i*7+s);
    const A=[x-rx,y,.071],B=[x,y+.8*ry,.071];
    const C=[x+rx,y+.1*ry,.071],D=[x-.2*rx,y-ry,.071];
    const M=[x,y,.077+.007*noise(i*3)];
    const p=[A,B,C,D];
    for(let j=0;j<4;j++)face(shades[(i+j*2)%5],p[j],p[(j+1)%4],M);
  }
  box(0x6d6454,0,.055,.275,3.02,.11,.35);
  box(0x534539,0,.111,.274,2.90,.013,.272);
  for(let i=0;i<19;i++){
    const x=(i-9)*.151,z=.267+.048*Math.sin(i*2.4);
    const y=.171+.041*noise(i*5);
    const A=[x,.118,z],T=[x+.022,y,z+.008];
    face(0x557441,A,[x-.048,.147,z+.018],T);
    face(0x3d6039,A,T,[x+.051,.156,z-.027]);
    if(i%3!==1)face(i%2?0xd59b62:0xb76570,
      [T[0]-.017,y-.004,T[2]],
      [T[0]+.016,y+.004,T[2]-.008],
      [T[0],y+.024,T[2]+.012]);
  }
}
