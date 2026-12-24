// Optical layer only. The caller supplies viewport CSS units and contact times.
// Its transform (including the device pixel ratio) is preserved.
(() => {
  'use strict';
  const tau = Math.PI * 2;
  const clamp = n => Math.max(0,Math.min(1,n));
  let film;
  const strongest = new Array(8);
  const weights = new Float32Array(8);

  // Bake only the smooth, static depth falloff, once. The transparent centre
  // contains no colour wash; oblique edges pick up a little more green.
  function surface() {
    if (film) return film;
    film = document.createElement('canvas');
    film.width = film.height = 448;
    const g = film.getContext('2d');
    const tint = g.createRadialGradient(224,224,0,224,224,318);
    tint.addColorStop(0,'rgba(32,114,115,0)');
    tint.addColorStop(.39,'rgba(32,114,115,0)');
    tint.addColorStop(.56,'rgba(31,137,137,.035)');
    tint.addColorStop(.64,'rgba(20,83,96,.105)');
    tint.addColorStop(.69,'rgba(67,207,184,.13)');
    tint.addColorStop(.74,'rgba(35,136,130,.15)');
    tint.addColorStop(1,'rgba(4,44,57,.32)');
    g.fillStyle=tint;
    g.fillRect(0,0,448,448);
    return film;
  }

  // A reflected line on a gently displaced spheroid. Taper its ends by
  // drawing the return path on a second, slightly shifted curve.
  function glint(g,cx,cy,rx,ry,a,span,width,phase,color,n) {
    g.beginPath();
    for(let side=0;side<2;side++) {
      for(let j=0;j<=n;j++) {
        const u=side ? 1-j/n : j/n;
        const theta=a+u*span;
        const ripple=.014*Math.sin(phase+theta*5)+.006*Math.sin(phase*1.7-theta*12);
        const bow=side*width*Math.sin(Math.PI*u)*(.72+.28*Math.sin(phase+u*9));
        const x=cx+Math.cos(theta)*(rx*(1+ripple)+bow);
        const y=cy+Math.sin(theta)*(ry*(1+ripple)+bow);
        if(!side && !j)g.moveTo(x,y);
        else g.lineTo(x,y);
      }
    }
    g.closePath();
    g.fillStyle=color;
    g.fill();
  }

  // Draw a refracted impulse in the contact's own tangent plane. Larger
  // obliquity compresses the radial axis but leaves the tangent axis free.
  function impulse(g,hit,cx,cy,unit,alpha,time) {
    const {x,y,age}=hit;
    const radialX=(x-cx)/cx, radialY=(y-cy)/cy;
    const angle=Math.atan2(y-cy,x-cx);
    const q=age/.9, p=clamp(hit.power);
    const propagation=1-(1-q)**2.55;
    const radius=unit*(.09+.17*p)*(.075+propagation);
    const envelope=alpha*(.4+.6*p)*(1-q)**1.65;
    const phase=time*2.2+p*5;
    const squeeze=1-.47*clamp(radialX*radialX+radialY*radialY);
    g.save();
    g.translate(x,y);
    g.rotate(angle);
    g.scale(squeeze,1);
    g.globalAlpha=envelope;
    const light=g.createRadialGradient(0,0,0,0,0,radius*1.3);
    const spike=.75*Math.exp(-age*21);
    light.addColorStop(0,'rgba(235,255,240,'+spike+')');
    light.addColorStop(.28,'rgba(83,234,205,.06)');
    light.addColorStop(.42,'rgba(13,91,105,.24)');
    light.addColorStop(.49,'rgba(122,255,209,.25)');
    light.addColorStop(.59,'rgba(9,94,108,.06)');
    light.addColorStop(.73,'rgba(19,65,81,.34)');
    light.addColorStop(.77,'rgba(183,255,229,.52)');
    light.addColorStop(.86,'rgba(67,239,204,.18)');
    light.addColorStop(1,'rgba(41,181,161,0)');
    g.fillStyle=light;
    g.fillRect(-1.31*radius,-1.31*radius,2.62*radius,2.62*radius);
    const crest=Math.max(1.4,unit*.009*(1-q));
    glint(g,0,0,radius,radius,phase,.58*tau,crest,phase,'#d5fff2',30);
    glint(g,0,0,radius*.65,radius*.65,-phase,.42*tau,crest*.62,-phase,'#83f6da',22);
    if(p>.52 && q<.65) {
      g.globalAlpha=envelope*(1-q/.65);
      glint(g,0,0,radius*1.22,radius*1.22,phase+3.7,1.25,crest*.63,phase+.9,'#8dfce8',14);
    }
    g.restore();
  }

  window.snowGlass=function snowGlass(ctx,w,h,t,open,hits) {
    if(!(open>0 && w>0 && h>0))return;
    const strength=clamp(open),cx=w*.5,cy=h*.5;
    const unit=Math.min(w,h,1050);
    const limit=unit<=560?5:8;
    // A barrage cannot flood the centre with overlapping white impulses.
    // Only this optical pass is bounded. The caller's hit list is untouched.
    let count=0,pressure=0;
    for(let i=0;i<(hits?.length||0);i++) {
      const hit=hits[i];
      if(!hit || !(hit.age>=0 && hit.age<.9) || !Number.isFinite(hit.x) ||
         !Number.isFinite(hit.y) || !Number.isFinite(hit.power))continue;
      const weight=(.38+.62*clamp(hit.power))*(1-hit.age/.9)**2;
      pressure+=weight;
      if(count===limit && weight<=weights[limit-1])continue;
      let j=Math.min(count,limit-1);
      while(j>0 && weights[j-1]<weight) {
        weights[j]=weights[j-1];
        strongest[j]=strongest[j-1];
        j--;
      }
      weights[j]=weight;
      strongest[j]=hit;
      count=Math.min(limit,count+1);
    }
    const load=1-Math.exp(-pressure*.62);
    const alpha=ctx.globalAlpha*strength;
    ctx.save();
    ctx.globalCompositeOperation='source-over';
    ctx.shadowBlur=0;
    ctx.shadowColor='transparent';
    ctx.globalAlpha=alpha*(.72+.21*load+.045*Math.sin(t*2.1));
    ctx.drawImage(surface(),0,0,w,h);

    // A travelling double reflection just inside the rim. Wind along one
    // side of the sphere opposes the reflection on the opposite side.
    const drift=t*.29;
    const breath=.962+.015*Math.sin(drift*4.7)-.015*load;
    for(let i=0;i<6;i++) {
      const a=i*tau/6+(i%2?drift:-drift*.71);
      const size=breath+.027*Math.sin(1.78*i+drift*3);
      const span=.88+.24*Math.cos(i*2.3+drift);
      const phase=t*.91+1.3*i;
      ctx.globalAlpha=alpha*(.14+.12*load+.05*Math.cos(phase));
      glint(ctx,cx,cy,cx*size,cy*size,a,span,unit*.035,phase,'#23877f',24);
      ctx.globalAlpha=alpha*(.28+.18*load+.12*Math.sin(phase));
      glint(ctx,cx,cy,cx*size,cy*size,a+.04,span*.77,unit*.0055,phase,'#d1fff1',20);
      ctx.globalAlpha=alpha*(.12+.11*load);
      glint(ctx,cx,cy,cx*(size-.051),cy*(size-.051),a+.18,span*.55,unit*.008,phase-.64,'#6ef5d2',16);
    }

    // Follow the supplied blend, so releasing midway reverses the wave.
    if(strength<.999) {
      const f=1-(1-strength)**1.55;
      const rx=cx*f,ry=cy*f;
      ctx.globalAlpha=alpha*Math.sin(strength*Math.PI)*.36;
      for(let j=0;j<3;j++)
        glint(ctx,cx,cy,rx,ry,drift+j*tau/3,2.26,unit*.039,drift*2,'#71f4cb',30);
      ctx.globalAlpha=alpha*Math.sin(strength*Math.PI)*.77;
      glint(ctx,cx,cy,rx,ry,drift,tau,unit*.009,drift*2,'#dcfff8',60);
    }
    const gain=alpha/Math.sqrt(1+.21*Math.max(0,Math.min(pressure,limit)-1));
    for(let i=count-1;i>=0;i--) {
      impulse(ctx,strongest[i],cx,cy,unit,gain,t);
      strongest[i]=null;
    }
    ctx.restore();
  };
})();
