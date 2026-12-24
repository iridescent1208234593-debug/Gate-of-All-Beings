// Snow Valley | exterior works. Metres, north is -Y. All structural boxes are axis aligned.
window.snowWorld = function (api) {
  'use strict';
  const { box, site, tube } = api, sides = [-1, 1];
  const night = 0x15212d, iron = 0x283948, slate = 0x465d6e, zinc = 0x6a8190;
  const concrete = 0x758994, ice = 0xb8cfdc, drift = 0xd9e6ed, ink = 0x233746;
  const glass = 0x345669, light = 0xffe0a2, amber = 0xd39145, red = 0xd0563f;
  const road = 0x516474, apron = 0x889fab, stripe = 0x9ab1bd;
  const block = (x,y,z,w,d,h,c) => box(x,y,z+h/2,w,d,h,c,0,true);
  const bed = (x,y,w,d) => box(x,y,0.037,w,d,0.074,apron);

  // Three cut-corner ring roads. Deliberately stagger the road surfaces at junctions.
  function line(x,y,u,v,w,c,z) {
    box((x+u)/2,(y+v)/2,z/2,Math.hypot(u-x,v-y),w,z,c,Math.atan2(v-y,u-x));
  }
  function ring(r,w,z) {
    const a = r*0.43, p = [[r,a],[a,r],[-a,r],[-r,a],[-r,-a],[-a,-r],[a,-r],[r,-a]];
    for (let i=0;i<8;i++) {
      const [x,y]=p[i], [u,v]=p[(i+1)%8];
      line(x,y,u,v,w+6,zinc,z);
      line(x,y,u,v,w,road,z+0.025);
      line(x,y,u,v,0.65,stripe,z+0.05);
    }
  }
  ring(245,18,0.095); ring(540,24,0.11); ring(925,31,0.125);
  for (const s of sides) {
    const end = s<0 ? -3030 : 1290;
    line(36*s,0,end,0,45,zinc,0.145);
    line(36*s,0,end,0,36,road,0.165);
    line(0,36*s,0,1260*s,29,road,0.15);
    for (const e of sides) {
      line(36*s,e*15,end,e*15,0.54,stripe,0.205);
      line(e*12,36*s,e*12,1260*s,0.5,stripe,0.202);
      line(148*s,148*e,865*s,865*e,17,road,0.13);
    }
    for(let y=62;y<1250;y+=48) box(0,s*y,0.187,0.48,17,0.056,stripe);
  }
  for (let x=-2988;x<1280;x+=46) if (Math.abs(x)>51) box(x,0,0.202,19,0.6,0.066,stripe);

  // A local frontage frame keeps even the north/south halls destructible without rotated hitboxes.
  function frontage(x,y,swap,side) {
    return (u,v,z,w,d,h,c,solid=false) => {
      const px = x + (swap ? v : side*u), py = y + (swap ? side*u : v);
      box(px,py,z,swap ? d : w,swap ? w : d,h,c,0,solid);
    };
  }

  // Blast doors, service shoulder, strip clerestories and snow-loaded roof ribs.
  function hall(x,y,w,d,h,swap,kind) {
    const b = frontage(x,y,swap,(swap ? y : x)>0 ? -1 : 1);
    const a=w/2, r=d/2, door=h*0.62;
    bed(x,y,(swap ? d : w)+20,(swap ? w : d)+20);
    b(0,0,h/2,w,d,h,slate,true);
    b(0,0,h+0.52,w+2,d+2,1.04,iron);
    b(0,0,h+1.36,w+1.5,d+1.5,0.64,ice);
    b(a+0.45,0,door/2,1,d*0.65,door,night);
    b(a+1.05,0,door*0.48,0.47,d*0.59,door*0.95,iron);
    b(a+1.38,0,door*0.48,0.32,0.54,door*0.95,zinc);
    b(a+1.8,0,door+0.9,4.1,d*0.71,1.8,concrete);
    b(a+2.4,0,door-0.24,1.2,d*0.52,0.42,light);
    b(a+0.25,0,h*0.84,0.72,d*0.92,h*0.093,night);
    for (const s of sides) {
      b(a+1.12,s*d*0.344,door/2,2.52,2.8,door,concrete);
      b(a+2.43,s*d*0.344,door*0.28,0.24,2.9,1.9,amber);
      b(0,s*(r+0.16),h*0.79,w,0.55,h*0.132,ink);
      b(0,s*(r+0.52),h*0.75,w,0.4,0.63,glass);
      b(0,s*(r+0.64),h*0.885,w+2,1.84,0.85,zinc);
      for(let j=-2;j<=2;j++) b(j*w*0.232,s*(r+0.8),h/2,2.4,2.04,h,concrete);
      b(0,s*d*0.36,h+2.04,w+1,1.56,0.76,drift);
    }
    b(-w*0.32,0,h+3.24,w*0.17,d*0.74,3.12,zinc);
    b(-w*0.32,0,h+4.96,w*0.18,d*0.75,0.39,drift);
    if (kind) site(x,y,h+1.68,kind);
  }

  // Heavy stepped observation towers, with recessed floors and a separate equipment penthouse.
  function watch(x,y,h,kind) {
    const high=h>94, w=high ? 52 : 34, a=w/2, plinth=h*0.23;
    bed(x,y,w+32,w+38);
    block(x,y,0,w+21,w+24,plinth,concrete);
    box(x,y,plinth+0.24,w+22,w+25,0.48,ice);
    block(x,y,plinth,w,w,h-plinth,slate);
    for (const s of sides) {
      box(x+s*(a-3),y,h*0.595,6,w+3,h*0.81,zinc);
      box(x,y+s*(a+0.54),h*0.57,w*0.38,1.15,h*0.63,ink);
      box(x+s*(a+0.28),y,h*0.59,0.76,w*0.51,h*0.69,iron);
      box(x+s*(a+0.73),y-a*0.31,h*0.59,0.45,0.78,h*0.69,zinc);
    }
    for (const k of [0.37,0.54,0.71]) {
      box(x,y,h*k,w+2,w+2,2.45,night);
      box(x,y,h*k+1.46,w+3,w+3,0.53,concrete);
    }
    box(x,y,h-10,w+9,w+9,6.4,iron);
    box(x,y,h-5,w+5,w+5,4,glass);
    for (const s of sides) {
      box(x+s*(a+2.65),y,h-5.52,0.42,w*0.45,0.7,light);
      for (const t of sides) box(x+s*(a+2),y+t*(a+2),h-5,2.6,2.6,5.2,zinc);
    }
    box(x,y,h-1.7,w+11,w+11,2.65,slate);
    box(x,y,h-0.09,w+11.4,w+11.4,0.6,drift);
    if (kind) site(x,y,h+0.21,kind);
    else {
      block(x+5,y,h,14,19,6,iron);
      box(x+5,y,h+6.21,15,20,0.52,ice);
      tube(x+5,y,h+18,1.4,24,zinc);
      box(x+5,y,h+26,2,13,1.6,slate);
      box(x+5,y,h+30.45,1.64,1.64,1.1,red);
    }
  }

  // The weapons themselves are owned by the live simulation, not the scenery.
  function pad(x,y,h,kind) {
    const w = kind==='nova' ? 59 : kind==='missile' ? 43 : 32;
    bed(x,y,w+18,w+18);
    block(x,y,0,w,w,h,slate);
    box(x,y,h-1.1,w+1,w+1,1.65,iron);
    box(x,y,h+0.11,w+1.26,w+1.26,0.53,ice);
    for (const s of sides) {
      box(x+s*(w/2-1),y,h+0.48,1,w*0.84,0.26,zinc);
      box(x+s*(w/2-1),y-w*0.31,h+0.66,1.06,w*0.16,0.18,amber);
    }
    site(x,y,h+0.375,kind);
  }
  function tanks(x,y) {
    bed(x,y,137,90);
    block(x,y,0,122,73,4,iron);
    for (let i=-1;i<=1;i++) {
      const px=x+38*i, height=38+(i+1)*4;
      block(px,y,4,21,21,height,iron);
      tube(px,y,4+height/2,31,height,zinc);
      tube(px,y,height+0.4,31.8,3.8,slate);
      tube(px,y,height+4.6,32,1.3,drift);
      tube(px,y,height+6.1,9,1.7,iron);
      box(px-15.6,y,4+height/2,1.1,2.2,height,iron);
    }
    for (const s of sides) {
      box(x,y+s*23,9.6,118,2.6,2.6,concrete);
      for(const e of sides) box(x+e*57,y+s*23,6.8,2.6,2.6,6,slate);
    }
  }
  function flood(x,y,h) {
    block(x,y,0,3.4,3.4,5,slate);
    tube(x,y,h/2,1.19,h,iron);
    box(x,y,h,1.66,6.7,2.54,iron);
    box(x-0.9,y,h,0.25,5.9,1.8,light);
    box(x,y,h+1.38,2.15,7.04,0.32,ice);
  }

  // Central quarter; the command building and all its access points stay in separate geometry.
  for (const s of sides) {
    for (const t of sides) {
      watch(s*99,t*93, s<0 ? (t<0 ? 101 : 82) : (t<0 ? 134 : 119), s<0 ? 'beam' : null);
      pad(s*181,t*64,10,s<0 ? 'shell' : 'missile');
      pad(s*67,t*182,13,s>0 ? 'nova' : 'gun');
      hall(s*350,t*84,123,78,34+4*s+3*t,false,'gun');
      hall(s*86,t*355,132,82,38-5*t,true,s>0 ? 'beam' : 'shell');
      watch(s*303,t*210,73+10*s+7*t,null);
      pad(s*450,t*199,12,'missile');
      pad(s*178,t*448,8,'shell');
      // Outer works. The diagonals between the large stores remain open for low passes.
      hall(s*714,t*109,173,116,49+3*s-5*t,false,s<0 ? 'missile' : null);
      hall(s*106,t*708,162,112,47-6*s+3*t,true,s>0 ? 'gun' : null);
      watch(s*506,t*394,88+9*t+4*s,'beam');
      tanks(s*697,t*312);
      pad(s*328,t*681,10,'missile');
      pad(s*843,t*201,7,'gun');
      pad(s*217,t*844,9,'shell');
      // Separate outlying gatehouses, looking back into the basin.
      hall(s*143,t*1100,109,75,29,true,null);
      pad(s*70,t*1197,8,'missile');
      hall(s*1115,t*156,115,88,35,false,null);
      pad(s*1052,t*74,7,'gun');
    }
    for (const x of [-881,-571,-219,216,568,885]) flood(x,28*s, x===-219 ? 38 : 25);
  }

  // Successive forward aprons are offset from one another, leaving a straight low-level approach.
  const front = [
    [-2710,-1,108,25,'gun','shell'],
    [-2270, 1,130,36,'gun','missile'],
    [-1830,-1,158,42,'shell','missile'],
    [-1410, 1,143,48,'gun','beam']
  ];
  for (const [x,s,w,h,near,far] of front) {
    const y=s*(102+h);
    line(x-107,s*18,x-107,s*326,15,road,0.11);
    line(x-107,s*273,x+156,s*273,16,road,0.117);
    hall(x,y,w,82,h,false,null);
    watch(x+125,s*86,h+31,null);
    pad(x-139,s*80,8,near);
    pad(x+46,s*316,7,far);
    pad(x+62,-s*(99+h*2),9,'gun');
    for (const q of sides) flood(x+q*94,s*29,23);
  }
  // Splayed concrete abutments along the perimeter. Each gap is a separate vehicle gate.
  function wall(x,y,length,swap) {
    const b = frontage(x,y,swap,1);
    b(0,0,3.2,length,5,6.4,concrete,true);
    b(0,0,5.78,length+0.1,5.25,0.72,slate);
    b(0,0,6.57,length+0.54,5.5,0.52,ice);
    for (const p of [-0.48,-0.24,0,0.24,0.48]) b(p*length,0,3.3,3.4,7.8,6.6,zinc);
    for (const p of sides) b(p*length*0.48,0,5.22,3.56,7.96,0.85,amber);
  }

  // Low maintenance buildings occupy the spaces between taller blocks. Vents, service
  // access and warm window strips are grouped on the side facing the vehicle court.
  function station(x,y,swap,h) {
    const b = frontage(x,y,swap,(swap ? y : x)>0 ? -1 : 1);
    bed(x,y,swap ? 63 : 98,swap ? 98 : 63);
    b(-9,0,h/2,55,42,h,concrete,true);
    b(-9,0,h-1,56,43,2,ink);
    b(-9,0,h+0.3,57,44,0.65,drift);
    b(28,0,h*0.31,19,36,h*0.62,slate,true);
    b(28,0,h*0.62+0.27,20,37,0.6,ice);
    b(37.8,0,4.5,0.7,18,9,ink);
    b(38.8,0,9.1,3.1,20,0.84,iron);
    b(39.1,0,8.52,1.1,16,0.47,light);
    for(const s of sides) {
      b(-9,s*21.25,h*0.68,54,0.63,3.8,night);
      b(-9,s*21.57,h*0.73,47,0.29,0.92,glass);
      b(-9,s*21.65,h*0.78,54,1.48,0.55,zinc);
      b(-20,s*9,h+2.12,11,13,3.1,zinc);
      b(-20,s*9,h+3.69,9,11,0.16,iron);
      for (let i=-1;i<=1;i++) b(-20+i*2.44,s*9,h+3.86,0.8,11,0.3,slate);
    }
  }

  for (const s of sides) {
    for (const t of sides) {
      wall(s*132,t*970,183,false);
      wall(s*337,t*970,175,false);
      wall(s*970,t*132,183,true);
      wall(s*970,t*337,175,true);
      wall(s*196,t*565,192,false);
      wall(s*565,t*196,192,true);
      wall(s*211,t*95,54,true);
      station(s*291,t*377,false,23+s*4+t*2);
      station(s*344,t*578,true,26+t*5);
      station(s*489,t*645,false,33+s*4);
      line(s*245,t*151,s*540,t*151,11,road,0.083);
      line(s*141,t*245,s*141,t*540,11,road,0.081);
      line(s*607,t*32,s*607,t*353,15,road,0.086);
      line(s*607,t*230,s*920,t*230,12,road,0.085);
      line(s*41,t*511,s*259,t*511,12,road,0.084);
      // Painted stopping line by the open checkpoints.
      for(const gate of [205,566,970]) {
        for (let i=0;i<5;i++) box(s*(gate+12),t*(2.2+i*2.85),0.22,5.3,1.52,0.061,ice);
      }
    }
  }
  for (const [x,s,w,h] of front) {
    wall(x+8,s*229,186,false);
    wall(x+6,-s*(166+h*2),164,false);
    station(x-65,-s*(86+h),false,19);
    line(x+6,-s*18,x+6,-s*(115+h),12,road,0.085);
    for (const q of sides) {
      box(x+q*(w/2+5),s*(102+h),0.13,1.21,76,0.05,stripe);
      for (let i=0;i<5;i++) box(x+q*(30+i*9),s*50,0.13,0.62,12,0.05,ice);
    }
  }
};
