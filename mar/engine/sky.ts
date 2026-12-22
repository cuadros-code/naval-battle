import * as THREE from "three";

import { type Mood } from "./mood.ts";

const SIZE = 1024;

const frag = /* glsl */ `
precision highp float;
uniform vec3 uSun,uZen,uHor,uSide,uHalo,uGlow,uLit,uLow,uHigh; uniform float uCover,uDisc,uStars; uniform int uFace; varying vec2 vUv;
float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z); }
const float LO=1300., HI=4200.;
float density(vec3 p, int oct){
  float h=(p.y-LO)/(HI-LO); if(h<0.||h>1.) return 0.;
  vec3 q=p*.00042+vec3(3.1,0.,7.7); float a=.5,s=0.;
  for(int i=0;i<6;i++){ if(i>=oct) break; s+=a*noise(q); q=q*2.03+1.7; a*=.5; }
  float cover=mix(.40,.60,noise(p*.00009+5.))+uCover;
  float shape=smoothstep(0.,.12,h)*smoothstep(1.,.35,h);
  float e=oct>4?noise(p*.0031+s*3.)*.6+noise(p*.0083)*.4:.5;
  return max(0.,s*1.02+(e-.5)*.17-mix(.63,.37,cover*shape*1.25))*shape*3.4;
}
vec3 atmosphere(vec3 d){
  float up=max(d.y,0.), s=max(dot(d,uSun),0.);
  float side=.5+.5*dot(normalize(d.xz+1e-5),normalize(uSun.xz));
  vec3 hor=mix(uHor,uSide,pow(max(side,0.),2.4));
  vec3 c=mix(hor,uZen,1.-exp(-up*4.6));
  c+=uHalo*pow(s,7.)+uGlow*pow(s,70.);
  return c;
}
void main(){
  vec2 p=vUv*2.-1.; vec3 d;
  if(uFace==0) d=vec3(1,-p.y,-p.x); else if(uFace==1) d=vec3(-1,-p.y,p.x);
  else if(uFace==2) d=vec3(p.x,1,p.y); else if(uFace==3) d=vec3(p.x,-1,-p.y);
  else if(uFace==4) d=vec3(p.x,-p.y,1); else d=vec3(-p.x,-p.y,-1);
  d=normalize(d);
  if(d.y<0.){ // bajo el horizonte: mar, para la luz ambiente
    vec3 h=atmosphere(normalize(vec3(d.x,.01,d.z)));
    gl_FragColor=vec4(mix(h,vec3(.012,.03,.042),smoothstep(0.,-.06,d.y)),1.); return;
  }
  vec3 bg=atmosphere(d), col=bg;
  if(uStars>0.){ vec3 a=abs(d); vec2 f=a.x>a.y&&a.x>a.z?d.yz/a.x:a.y>a.z?d.xz/a.y:d.xy/a.z; f*=150.; vec2 id=floor(f); float r=hash(vec3(id,7.)); 
    vec2 o=fract(f)-.5-.3*(vec2(hash(vec3(id,3.)),hash(vec3(id,5.)))-.5); col+=vec3(.75,.85,1.)*uStars*step(.90,r)*smoothstep(.22,.04,length(o))*pow(fract(r*97.),4.)*.55*smoothstep(.02,.25,d.y); }
  float disc=smoothstep(uStars>0.?.99940:.99965,uStars>0.?.99955:.9999,dot(d,uSun));
  float dy=max(d.y,.018), t0=LO/dy, t1=min(HI/dy,t0+16000.);
  const int N=60; float dt=(t1-t0)/float(N), T=1.; vec3 L=vec3(0);
  float mu=dot(d,uSun);
  float ph=mix(.55,1.9*pow(max(mu,0.),6.)+.35,.6)+2.2*pow(max(mu,0.),40.);
  float t=t0+dt*hash(vec3(gl_FragCoord.xy,float(uFace)));
  for(int i=0;i<N;i++){
    vec3 q=d*t; float den=density(q,6);
    if(den>.004){
      float od=0.; for(int j=1;j<=4;j++) od+=density(q+uSun*float(j*j)*85.,4)*float(j)*110.;
      float h=(q.y-LO)/(HI-LO);
      vec3 lit=uLit*(exp(-od*.011)+.18*exp(-od*.0022))*ph+mix(uLow,uHigh,h);
      float a=1.-exp(-den*dt*.011);
      L+=T*a*lit; T*=1.-a; if(T<.02) break;
    }
    t+=dt;
  }
  float haze=smoothstep(.0,.16,d.y);
  vec3 cloudy=col*T+L+mix(vec3(1.,.72,.42),vec3(.9,.95,1.),uStars)*disc*uDisc*smoothstep(.25,.9,T);
  vec3 o=mix(bg,cloudy,haze); if(!(dot(o,o)<1e6)) o=bg; // un valor inválido se extendería a todas las reducciones
  gl_FragColor=vec4(o,1.);
}`;

/** Cielo horneado en un cubo. `paint` lo cambia de ambiente, una cara por fotograma para no congelar el celular. */
export async function createSky(renderer: THREE.WebGLRenderer, first: Mood) {
  const rt = new THREE.WebGLCubeRenderTarget(SIZE, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
  });
  const mat = new THREE.ShaderMaterial({
    uniforms: { uFace: { value: 0 }, uCover: { value: 0 }, uDisc: { value: 0 }, uStars: { value: 0 }, ...Object.fromEntries(["uSun", "uZen", "uHor", "uSide", "uHalo", "uGlow", "uLit", "uLow", "uHigh"].map((k) => [k, { value: new THREE.Vector3() }])) } as Record<string, THREE.IUniform>, fragmentShader: frag,
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }", depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), cam = new THREE.Camera();
  quad.frustumCulled = false;
  const bake = async (m: Mood) => {
    const u = mat.uniforms, put = (k: string, c: number[]) => u[k].value.set(...c);
    put("uSun", m.sun); u.uSun.value.normalize(); put("uZen", m.zenith); put("uHor", m.horizon); put("uSide", m.sunside); put("uHalo", m.halo); put("uGlow", m.glow); put("uLit", m.cloud); put("uLow", m.cloudLow); put("uHigh", m.cloudHigh);
    u.uCover.value = m.cover; u.uDisc.value = m.disc; u.uStars.value = m.stars;
    for (let f = 0; f < 6; f++) {
      u.uFace.value = f;
      renderer.setRenderTarget(rt, f);
      renderer.render(quad, cam);
      renderer.setRenderTarget(null);
      await new Promise((r) => setTimeout(r, 30));
    }
  };
  await bake(first);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    uniforms: { uSky: { value: rt.texture }, uBolt: { value: new THREE.Vector4(1, 0, 0, 0) } }, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: "varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }",
    fragmentShader: /* glsl */ `uniform samplerCube uSky; uniform vec4 uBolt; varying vec3 d; void main(){ vec3 n=normalize(d); n.y=max(n.y,.002);
      vec3 a=normalize(cross(n,vec3(.01,1.,.02))), b=cross(a,n), c=textureCube(uSky,n).rgb*2.; // suaviza el grano del horneado
      for(int i=0;i<6;i++){ float t=float(i)*1.0472; c+=textureCube(uSky,normalize(n+(a*cos(t)+b*sin(t))*.0021)).rgb; }
      c/=8.; float bolt=max(dot(n,uBolt.xyz),0.); c+=(c*2.2+vec3(.05,.06,.08))*uBolt.w*(pow(bolt,5.)+.12); // relámpago dentro de las nubes
      gl_FragColor=vec4(c,1.); }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -10;

  // Luz ambiente a partir del mismo cielo (con el mar bajo el horizonte).
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    uniforms: { uSky: { value: rt.texture } }, side: THREE.BackSide,
    vertexShader: "varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "uniform samplerCube uSky; varying vec3 d; void main(){ gl_FragColor=vec4(min(textureLod(uSky,normalize(d),2.).rgb,vec3(6.)),1.); }",
  })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  let light = pmrem.fromScene(env, 0, 0.1, 100);
  return {
    cube: rt.texture, dome, bolt: dome.material.uniforms.uBolt.value as THREE.Vector4,
    get environment() { return light.texture; },
    /** Cambia de ambiente. `swap` recibe la luz nueva antes de liberar la anterior. */
    async paint(m: Mood, swap: (now: THREE.Texture, old: THREE.Texture) => void) {
      await bake(m);
      const old = light; light = pmrem.fromScene(env, 0, 0.1, 100);
      swap(light.texture, old.texture); old.dispose();
    },
  };
}
