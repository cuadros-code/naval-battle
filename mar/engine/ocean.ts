import * as THREE from "three";
import { MOODS, SUN, SUN_COLOR } from "./mood.ts";

/** dirección, amplitud (m) y longitud de onda (m) */
const WAVES = [
  [0.8, 0.6, 1.5, 190], [0.95, 0.3, 1.05, 121], [0.45, 0.9, 0.7, 78], [0.99, -0.12, 0.46, 49],
  [0.6, 0.8, 0.3, 31], [0.2, 0.98, 0.19, 19], [0.9, 0.44, 0.12, 12],
].map(([x, z, a, l]) => { const k = (2 * Math.PI) / l, n = Math.hypot(x, z); return { x: x / n, z: z / n, a, k, w: Math.sqrt(9.81 * k) }; });

/** Altura del oleaje, igual en el agua dibujada y en la flotación de los buques. */
export const SWELL = { value: 1 };
export function waveHeight(x: number, z: number, t: number, count = 4) {
  let h = 0;
  for (let i = 0; i < count; i++) { const w = WAVES[i]; h += w.a * Math.sin(w.k * (w.x * x + w.z * z) - w.w * t); }
  return h * SWELL.value;
}

export const MAX_SHIPS = 5, MAX_SPLASH = 10;
const waveArray = `const vec4 W[7]=vec4[7](${WAVES.map((w) => `vec4(${[w.x, w.z, w.a, w.k].map((v) => v.toFixed(6)).join(",")})`).join(",")});`;

const vert = /* glsl */ `
${waveArray}
uniform float uTime,uSwell; uniform vec2 uCenter; varying vec3 vW; varying vec2 vP;
void main(){
  float r=length(position.xz), gap=max(.3,r*.036);
  vec2 p=position.xz+uCenter; vP=p; vec3 o=vec3(p.x,0.,p.y);
  for(int i=0;i<7;i++){ vec4 w=W[i]; float l=6.2832/w.w;
    float f=smoothstep(gap*2.,gap*5.,l), a=w.w*dot(w.xy,p)-sqrt(9.81*w.w)*uTime;
    o.y+=w.z*uSwell*sin(a)*f; o.xz+=w.xy*w.z*uSwell*.75*cos(a)*f; }
  vW=o; gl_Position=projectionMatrix*viewMatrix*vec4(o,1.);
}`;

const frag = /* glsl */ `
precision highp float;
${waveArray}
uniform float uTime,uFog,uGrid,uClose,uFar,uSpin,uSwell,uBody,uRain,uBolt; uniform vec4 uShock; uniform vec3 uSun,uSunColor,uFlash,uFlashPos,uDeep,uTac; uniform samplerCube uSky; uniform sampler2D uSea,uNoise,uCells;
uniform vec4 uShipA[${MAX_SHIPS}],uShipB[${MAX_SHIPS}],uSplash[${MAX_SPLASH}]; uniform vec2 uBoard; uniform vec4 uAim; uniform vec3 uPair;
varying vec3 vW; varying vec2 vP;

vec3 sea(vec2 p,float s,vec2 v){ vec4 t=texture2D(uSea,p/s+v*uTime/s); return vec3((t.rg*2.-1.)*3.5,t.b); }
float box(vec3 o,vec3 d,vec3 b,float h){ // rayo contra la silueta del buque
  vec3 inv=1./(d+sign(d)*1e-5+1e-6), a=(vec3(-b.x,-4.,-b.z)-o)*inv, c=(vec3(b.x,h,b.z)-o)*inv;
  vec3 mn=min(a,c), mx=max(a,c); float n=max(max(mn.x,mn.y),mn.z), f=min(min(mx.x,mx.y),mx.z);
  return smoothstep(0.,3.,f-max(n,0.));
}
float ships(vec3 p,vec3 d){
  float m=0.;
  for(int i=0;i<${MAX_SHIPS};i++){ vec4 A=uShipA[i],B=uShipB[i]; if(B.x<1.) continue;
    vec2 q=p.xz-A.xy; vec3 o=vec3(q.x*A.z-q.y*A.w,p.y,q.x*A.w+q.y*A.z), r=vec3(d.x*A.z-d.z*A.w,d.y,d.x*A.w+d.z*A.z);
    m=max(m,box(o,r,vec3(B.x*.94,0.,B.y*.8),B.z)); m=max(m,box(o,r,vec3(B.x*.24,0.,B.y*.55),B.w)*.92); }
  return m;
}
void main(){
  vec3 toEye=cameraPosition-vW; float dist=length(toEye); vec3 V=toEye/dist;
  float px=length(fwidth(vP))*.7;
  // Olas grandes: normal analítica por píxel
  vec2 slope=vec2(0); float crest=0.;
  for(int i=0;i<7;i++){ vec4 w=W[i]; float f=smoothstep(6.2832/w.w*.5,6.2832/w.w*.12,px), a=w.w*dot(w.xy,vP)-sqrt(9.81*w.w)*uTime;
    slope+=w.xy*w.z*w.w*uSwell*cos(a)*f; crest+=w.z*w.w*uSwell*sin(a)*f; }
  // Olas finas en capas que no se repiten a la vista
  vec4 big=texture2D(uNoise,vP/2600.+uTime*.0006);
  mat2 r1=mat2(.8,.6,-.6,.8), r2=mat2(.28,.96,-.96,.28);
  vec3 s1=sea(vP,263.,vec2(3.2,2.1)), s2=sea(r1*vP,83.,vec2(1.9,-.7)), s3=sea(r2*vP,27.,vec2(1.1,.8)), s4=sea(r1*vP,7.7,vec2(.7,.5));
  float gust=mix(.65,1.35,big.r)*mix(1.,1.25,uRain);
  slope+=(s1.xy*.075+(s2.xy*r1)*.075+(s3.xy*r2)*.06*smoothstep(3500.,300.,dist)+(s4.xy*r1)*.05*smoothstep(500.,40.,dist))*gust;
  if(uRain>.0&&dist<160.){ // anillos de las gotas
    vec2 rp=vP*1.1, ri=floor(rp), rf=fract(rp)-.5; vec4 rh=texture2D(uNoise,ri*.137+.01); float rt=fract(uTime*1.7+rh.r*9.+rh.g*5.), rd=length(rf-(rh.ba-.5)*.5);
    slope+=(rf/max(rd,.02))*sin((rd-rt*.45)*42.)*smoothstep(.10,0.,abs(rd-rt*.45))*(1.-rt)*.5*uRain*smoothstep(160.,20.,dist); }
  vec3 N=normalize(vec3(-slope.x,1.,-slope.y));
  float nv=max(dot(N,V),.02);
  float rough=clamp(.05+px*.02+dist*.000035,.05,.34);
  float F=.02+.98*pow(max(1.-nv,0.),5.)/(1.+rough*9.);
  vec3 R=reflect(-V,N); R.y=abs(R.y)+.015;
  vec3 refl=min(textureLod(uSky,R,rough*13.).rgb,vec3(7.));
  float occl=0., shade=0.;
  if(uClose>.01){ vec3 P=vec3(vW.x,max(vW.y,0.),vW.z); occl=ships(P,normalize(R))*uClose; shade=ships(P,uSun)*uClose; }
  refl=mix(refl,vec3(.030,.036,.042),occl*.93);
  // Color del agua y luz que atraviesa las crestas
  vec3 deep=uDeep*mix(1.,1.75,big.g);
  float sss=pow(max(dot(V,-normalize(uSun+N*.35)),0.),3.)*max(vW.y+.9,0.)*.10+max(crest,0.)*.05;
  vec3 body=deep*(1.+.8*max(dot(N,uSun),0.))+vec3(.010,.105,.095)*uBody*sss*(1.-shade*.8);
  // Destellos del sol
  vec3 H=normalize(uSun+V); float a=rough*rough+.0035, nh=max(dot(N,H),0.), dd=nh*nh*(a*a-1.)+1.;
  float spec=a*a/(3.1416*dd*dd)*(.02+.98*pow(clamp(1.-dot(H,V),0.,1.),5.))*max(dot(N,uSun),0.)*2.2;
  vec3 col=mix(body,refl,F)+uSunColor*min(spec,60.)*2.1*(1.-shade)*(1.-.9*uFar);
  col+=refl*uBolt*.9;
  // Espuma: crestas, cascos e impactos
  float n1=texture2D(uNoise,vP/23.+uTime*vec2(.012,.008)).g, n2=texture2D(uNoise,vP/7.1-uTime*vec2(.02,.011)).b, n3=texture2D(uNoise,vP/71.).r;
  float fine=mix(n1,n2,.45);
  float caps=smoothstep(.50,.86,s1.z*.55+s2.z*.5+crest*.9+(big.r-.5)*.55);
  float n4=texture2D(uNoise,vP/2.9+uTime*.02).a; fine=mix(fine,n4,.28*smoothstep(400.,60.,dist));
  float foam=caps*smoothstep(.42,.60,fine)*.85*mix(1.,.6,smoothstep(300.,3000.,dist));
  foam+=smoothstep(.60,.80,n3*.55+s1.z*.45)*smoothstep(.55,.72,fine)*.22;
  foam*=mix(1.,1.35,uRain)*(1.-uFar);
  // Combustible y restos ardiendo donde hubo un impacto
  float oil=0., ember=0.; vec2 gb=(vP-uBoard)/60.+5.;
  if(uFar<.5&&all(greaterThanEqual(gb,vec2(0)))&&all(lessThan(gb,vec2(10)))){
    if(floor(texture2D(uCells,(floor(gb)+.5)/10.).r*255./40.+.5)==2.){ float d=length(fract(gb)-.5)+(n3-.5)*.30+(n1-.5)*.10;
      oil=smoothstep(.47,.33,d); ember=smoothstep(.34,.10,d)*smoothstep(.50,.66,texture2D(uNoise,vP/19.+vec2(uTime*.02,-uTime*.05)).b); } }
  foam*=1.-oil*.85;
  float halo=0.;
  for(int i=0;i<${MAX_SHIPS};i++){ vec4 A=uShipA[i],B=uShipB[i]; if(B.x<1.) continue;
    vec2 q=vP-A.xy; q=vec2(q.x*A.z-q.y*A.w,q.x*A.w+q.y*A.z); float u=clamp(q.x/B.x,-1.,1.);
    float half_=B.y*(1.-pow(max(u-.1,0.)/.9,1.8))*.92, e=max(abs(q.y)-half_,(abs(q.x)-B.x));
    foam+=smoothstep(7.,0.,e+n1*7.)*.75*step(-6.,e)*mix(1.,.35,uFar);
    // Bigote de proa y estela en V
    float along=-q.x/B.x, bowd=clamp((q.x/B.x-.15)/.8,0.,1.), wide=B.y*.35+(B.x-q.x)*.20;
    float vee=smoothstep(9.,0.,abs(abs(q.y)-wide)+n1*6.)*smoothstep(-1.9,.6,q.x/B.x)*step(q.x,B.x)*step(half_-2.,abs(q.y));
    float back=q.x+B.x, wash=smoothstep(B.y*.75-back*.10,B.y*.2,abs(q.y)+n1*9.)*step(back,6.)*exp(back/(B.x*mix(1.1,.35,uFar)));
    foam+=(vee*(.25+.5*bowd)*smoothstep(.35,.6,fine+.12)+wash*.8*smoothstep(.3,.6,fine+.15))*mix(1.,.5,uFar);
    halo=max(halo,smoothstep(16.,2.,e)*step(0.,e)); }
  for(int i=0;i<${MAX_SPLASH};i++){ vec4 s=uSplash[i]; if(s.z<=0.) continue; float d=length(vP-s.xy), age=s.w, rad=s.z*(1.-exp(-age*1.6));
    float ring=smoothstep(rad*.28+3.,0.,abs(d-rad))*exp(-age*.75), fill=smoothstep(rad,rad*.2,d)*exp(-age*.16);
    foam+=(ring*1.4+fill*.75)*smoothstep(.15,.6,fine+.25*exp(-age)); }
  if(uShock.w>.001){ float d=length(vP-uShock.xy), rr=uShock.z; foam+=smoothstep(9.+rr*.05,0.,abs(d-rr))*uShock.w; }
  foam=clamp(foam,0.,1.)*mix(1.,.6,uFar);
  col=mix(col,col*.30+vec3(.012,.010,.013)*(.6+.8*sin(vec3(0.,2.1,4.2)+n3*16.+nv*5.)),oil*.85);
  vec3 amb=textureLod(uSky,vec3(0,1,0),7.).rgb;
  vec3 foamCol=vec3(.78,.82,.84)*(amb*1.5+uSunColor*(.35+.65*max(dot(N,uSun),0.))*.85*(1.-shade*.85));
  if(uFar>.5){ // vista táctica: agua clara y limpia bajo el tablero, más oscura alrededor
    vec2 b=abs((vP-uBoard)/60.)-5.; float in2=smoothstep(3.2,-.6,max(b.x,b.y));
    float lit=.5+.5*dot(N,normalize(vec3(-.55,.55,-.6))), swirl=mix(big.r,s1.z,.5);
    vec3 tac=uTac*(.42+.95*lit)*(.80+.45*swirl); col=mix(col,tac,.86)*mix(.34,1.,in2);
    col+=uTac*halo*1.5; }
  col=mix(col,foamCol,foam*.9);
  col+=vec3(1.,.26,.035)*ember*(1.6+.6*sin(uTime*7.+n1*20.));
  // Fogonazos y explosiones iluminan el agua
  vec3 fl=uFlashPos-vW; float fd=dot(fl,fl); vec3 fn=fl/sqrt(fd);
  col+=uFlash*(max(dot(N,fn),0.)*.02+pow(max(dot(R,fn),0.),24.)*.5+foam*.25)*1800./(fd+900.);
  // Cuadrícula táctica proyectada sobre el agua
  if(uGrid>.001){
    vec2 g=(vP-uBoard)/60.+5., f=abs(fract(g-.5)-.5), w=fwidth(g); vec2 id=floor(g);
    bool in_=all(greaterThanEqual(g,vec2(0)))&&all(lessThan(g,vec2(10)));
    vec2 ln=1.-smoothstep(w*.6,w*1.7,f); float line=max(ln.x,ln.y);
    vec2 out2=max(abs(g-5.)-5.,0.); float edge=1.-smoothstep(w.x*1.2,w.x*2.6,abs(max(abs(g.x-5.),abs(g.y-5.))-5.));
    vec3 ui=vec3(0); float ua=0.;
    if(in_){
      ui=vec3(.80,.93,.97); ua=line*.26;
      vec4 c=texture2D(uCells,(id+.5)/10.); vec2 q=fract(g)-.5; float st=floor(c.r*255./40.+.5);
      if(st==1.){ float d=length(q); float k=1.-smoothstep(w.x,w.x*2.2,abs(d-.2)-.022); float k2=smoothstep(.40,.20,d)*smoothstep(.42,.66,fine+.1*sin(d*30.))*.30; ui=mix(ui,vec3(1.,1.05,1.1),max(k,k2)); ua=max(ua,max(k*.95,k2)); }
      if(st==2.){ float k=1.-smoothstep(w.x,w.x*2.2,min(abs(q.x-q.y),abs(q.x+q.y))*.707-.035); k*=step(max(abs(q.x),abs(q.y)),.3); float d=length(q), hot=smoothstep(.52,.05,d+(n1-.5)*.35), em=smoothstep(.46,.70,texture2D(uNoise,vP/34.+vec2(uTime*.012,-uTime*.03)).g+hot*.16)*hot;
        ui=mix(vec3(.05,.03,.025),vec3(2.2,.55,.10),em); ui=mix(ui,vec3(2.6,1.15,.42),k); ua=max(max(ua,hot*.72),k); }
      if(st==3.){ ui=vec3(.62,.80,.90); ua=max(ua,.10); }
      if(st==5.){ ui=vec3(.30,1.25,.78); ua=max(ua,.26); }
      if(st==4.){ ui=vec3(1.,.16,.05); ua=max(ua,.42); }
    }
    float rim=max(abs(g.x-5.),abs(g.y-5.))-5., soft=exp(-abs(rim)*7.);
    ui=mix(ui,vec3(1.05,1.18,1.22),edge); ua=max(ua,edge*.9);
    col+=uTac*soft*1.3*uGrid;
    col=mix(col,ui*.62,ua*uGrid);
    // Mira óptica de tiro: uAim = centro (xy), opacidad (z) y cierre sobre el blanco (w). uPair = tamaño extra en casillas (xy) y bomba nuclear (z)
    if(uAim.z>.004){
      vec2 a=g-uAim.xy-.5; float d=length(a), p=w.x, s=mix(2.7,1.,uAim.w), R=mix(.74,1.42,uPair.z)*s, th=atan(a.y,a.x);
      #define LINE(x,h) (1.-smoothstep((h),(h)+p*1.3,(x)))
      float seg=abs(fract((th+uSpin)/1.5708)-.5)*1.5708*d;                       // cuatro arcos que giran
      float k=LINE(abs(d-R),.018)*smoothstep(.13*s,.13*s+p,seg);
      float tick=abs(fract(th/.17453-.5)-.5)*.17453*d;                             // escala graduada fija
      k=max(k,LINE(tick,.004)*LINE(abs(d-R*.80),.035*s)*.75);
      float ax=min(abs(a.x),abs(a.y)), al=max(abs(a.x),abs(a.y));
      k=max(k,LINE(ax,.010)*smoothstep(.15,.15+p,al)*(1.-smoothstep(.40*s,.40*s+p,al)));  // retículo interior
      if(in_) k=max(k,LINE(ax,.006)*smoothstep(R*1.12,R*1.12+p,al)*mix(.75,.22,smoothstep(1.,5.,al)));  // líneas de puntería
      k=max(k,LINE(d,.045+.015*sin(uSpin*9.)));
      if(uPair.z>.01){ vec2 b=abs(a)-(vec2(.46)+uPair.xy*.5)*mix(1.5,1.,uAim.w); float e=max(b.x,b.y); // recuadro de las dos casillas
        k=max(k*(1.-.7*uPair.z*step(e,0.)),(LINE(abs(e),.03)+.20*step(e,0.))*uPair.z); }
      col*=1.-.42*uAim.z*uGrid*(1.-smoothstep(R*.9,R,d));
      col=mix(col,mix(vec3(.34,1.25,.66),vec3(1.7,.95,.12),uPair.z),k*uAim.z*uGrid);
    }
  }
  vec3 hz=textureLod(uSky,normalize(vec3(-V.x,.012,-V.z)),3.).rgb;
  col=mix(hz,col,exp(-dist*uFog));
  gl_FragColor=vec4(col,1.);
}`;

export function createOcean(sky: THREE.Texture, sea: THREE.Texture, noise: THREE.Texture) {
  const rings = 230, seg = 256, pos = new Float32Array((rings + 1) * seg * 3), idx: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j < seg; j++) {
    const r = 16000 * (Math.exp((i / rings) * 7.6) - 1) / (Math.exp(7.6) - 1), a = (j / seg) * Math.PI * 2, p = (i * seg + j) * 3;
    pos[p] = Math.cos(a) * r; pos[p + 2] = Math.sin(a) * r;
    if (i < rings) { const k = (j + 1) % seg, A = i * seg + j, B = i * seg + k; idx.push(A, B, A + seg, B, B + seg, A + seg); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const cells = new Uint8Array(400);
  const cellTex = new THREE.DataTexture(cells, 10, 10, THREE.RGBAFormat);
  const v4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
  const u = {
    uTime: { value: 0 }, uCenter: { value: new THREE.Vector2() }, uFog: { value: MOODS[0].fog }, uSwell: SWELL, uBody: { value: 1 }, uRain: { value: 0 }, uBolt: { value: 0 }, uShock: { value: new THREE.Vector4() }, uDeep: { value: new THREE.Vector3() }, uTac: { value: new THREE.Vector3() }, uGrid: { value: 0 }, uClose: { value: 1 }, uSpin: { value: 0 }, uFar: { value: 0 },
    uSun: { value: SUN }, uSunColor: { value: SUN_COLOR }, uSky: { value: sky }, uSea: { value: sea }, uNoise: { value: noise }, uCells: { value: cellTex },
    uShipA: { value: v4(MAX_SHIPS) }, uShipB: { value: v4(MAX_SHIPS) }, uSplash: { value: v4(MAX_SPLASH) }, uBoard: { value: new THREE.Vector2() },
    uAim: { value: new THREE.Vector4() }, uPair: { value: new THREE.Vector3() }, uFlash: { value: new THREE.Color(0) }, uFlashPos: { value: new THREE.Vector3() },
  };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  let next = 0;
  return {
    mesh, u,
    /** Estado por casilla: 1 agua, 2 impacto, 3 barco propio, 4 posición inválida, 5 barco que se puede mover. */
    setCells(f: (x: number, y: number) => number) {
      for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) cells[(y * 10 + x) * 4] = f(x, y) * 40;
      cellTex.needsUpdate = true;
    },
    splash(x: number, z: number, radius: number) { u.uSplash.value[next++ % MAX_SPLASH].set(x, z, radius, 0); },
    update(t: number, dt: number) { u.uTime.value = t; for (const s of u.uSplash.value) { s.w += dt; if (s.w > 26) s.z = 0; } },
  };
}
