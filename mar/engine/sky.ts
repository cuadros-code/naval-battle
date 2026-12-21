import * as THREE from "three";

export const SUN = new THREE.Vector3(-0.72, 0.2, -0.66).normalize();
export const SUN_COLOR = new THREE.Color(1, 0.73, 0.5);
export const FOG = 0.00011;
const SIZE = 1024;

const frag = /* glsl */ `
precision highp float;
uniform vec3 uSun; uniform int uFace; varying vec2 vUv;
float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z); }
const float LO=1300., HI=4200.;
float density(vec3 p, int oct){
  float h=(p.y-LO)/(HI-LO); if(h<0.||h>1.) return 0.;
  vec3 q=p*.00042+vec3(3.1,0.,7.7); float a=.5,s=0.;
  for(int i=0;i<6;i++){ if(i>=oct) break; s+=a*noise(q); q=q*2.03+1.7; a*=.5; }
  float cover=mix(.40,.60,noise(p*.00009+5.));
  float shape=smoothstep(0.,.12,h)*smoothstep(1.,.35,h);
  float e=oct>4?noise(p*.0031+s*3.)*.6+noise(p*.0083)*.4:.5;
  return max(0.,s*1.02+(e-.5)*.17-mix(.63,.37,cover*shape*1.25))*shape*3.4;
}
vec3 atmosphere(vec3 d){
  float up=max(d.y,0.), s=max(dot(d,uSun),0.);
  float side=.5+.5*dot(normalize(d.xz+1e-5),normalize(uSun.xz));
  vec3 zen=vec3(.030,.070,.140), hor=mix(vec3(.115,.160,.205),vec3(.56,.33,.18),pow(side,2.4));
  vec3 c=mix(hor,zen,1.-exp(-up*4.6));
  c+=vec3(1.,.5,.2)*pow(s,7.)*.32+vec3(1.,.62,.3)*pow(s,70.)*1.1;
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
  float disc=smoothstep(.99965,.9999,dot(d,uSun));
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
      vec3 lit=vec3(1.75,.96,.50)*(exp(-od*.011)+.18*exp(-od*.0022))*ph+mix(vec3(.040,.056,.080),vec3(.115,.150,.200),h);
      float a=1.-exp(-den*dt*.011);
      L+=T*a*lit; T*=1.-a; if(T<.02) break;
    }
    t+=dt;
  }
  float haze=smoothstep(.0,.16,d.y);
  vec3 cloudy=col*T+L+vec3(1.,.72,.42)*disc*60.*smoothstep(.25,.9,T);
  gl_FragColor=vec4(mix(bg,cloudy,haze),1.);
}`;

/** Hornea el cielo una sola vez, una cara por fotograma para no congelar el celular. */
export async function bakeSky(renderer: THREE.WebGLRenderer) {
  const rt = new THREE.WebGLCubeRenderTarget(SIZE, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
  });
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSun: { value: SUN }, uFace: { value: 0 } }, fragmentShader: frag,
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }", depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), cam = new THREE.Camera();
  quad.frustumCulled = false;
  for (let f = 0; f < 6; f++) {
    mat.uniforms.uFace.value = f;
    renderer.setRenderTarget(rt, f);
    renderer.render(quad, cam);
    renderer.setRenderTarget(null);
    await new Promise((r) => setTimeout(r, 30));
  }
  mat.dispose();

  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    uniforms: { uSky: { value: rt.texture } }, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: "varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }",
    fragmentShader: /* glsl */ `uniform samplerCube uSky; varying vec3 d; void main(){ vec3 n=normalize(d); n.y=max(n.y,.002);
      vec3 a=normalize(cross(n,vec3(.01,1.,.02))), b=cross(a,n), c=textureCube(uSky,n).rgb*2.; // suaviza el grano del horneado
      for(int i=0;i<6;i++){ float t=float(i)*1.0472; c+=textureCube(uSky,normalize(n+(a*cos(t)+b*sin(t))*.0021)).rgb; }
      gl_FragColor=vec4(c/8.,1.); }`,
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
  const environment = pmrem.fromScene(env, 0, 0.1, 100).texture;
  pmrem.dispose();
  return { cube: rt.texture, dome, environment };
}
