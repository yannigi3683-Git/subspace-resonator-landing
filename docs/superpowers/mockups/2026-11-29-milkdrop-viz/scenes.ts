// Ports of Subspace Audio scenes (app/shaders.js) with every audio uniform replaced by a
// constant or time. Feedback (the MilkDrop trail) via two ping-pong framebuffers.
const PRE = `#version 300 es
precision highp float;
out vec4 O;
uniform sampler2D uPrev; uniform vec2 uRes; uniform float uT;
#define uClock uT
#define uBeat (uT*.3)
const float uKick=0., uBass=.35, uMid=.35, uHigh=.3, uWild=0., uSym=3., uTwist=.5;
const vec3 uPa=vec3(.45,.15,.6), uPb=vec3(.45,.3,.4), uPc=vec3(1,1,.5), uPd=vec3(.8,.2,.5);
#define PI 3.14159265
#define TAU 6.2831853
vec3 pal(float t){ return uPa + uPb*cos(TAU*(uPc*t+uPd)); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=rot(.5)*p*2.03+7.; a*=.5; } return s; }
`;
const FOOT = `
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*uRes)/uRes.y;
  vec3 col=1.-exp(-max(scene(uv),0.));
  vec2 q=uv*rot(FB.y*(.5+uWild))*(1.-FB.x*(.4+uKick*uWild));
  vec3 prev=texture(uPrev,q*vec2(uRes.y/uRes.x,1.)+.5).rgb;
  O=vec4(max(col,prev*FB.z-.004),1.);
}`;

export const SCENES = {
  temple: `
const vec3 FB=vec3(.012,0.,.72);
float trap;
float map(vec3 p){
  p.xy*=rot(p.z*.08*(uTwist-.5));
  float d=-1e9, s=1., w=1.; trap=1e9;
  for(int i=0;i<5;i++){
    vec3 a=mod(p*s,2.)-1.; s*=3.;
    vec3 r=abs(1.-3.*abs(a)); trap=min(trap,dot(a,a));
    d=max(d,(min(max(r.x,r.y),min(max(r.y,r.z),max(r.z,r.x)))-w)/s);
  }
  return d;
}
vec3 scene(vec2 uv){
  vec3 ro=vec3(.12*sin(uT*.21),.12*cos(uT*.17),uT*.3);
  vec3 rd=normalize(vec3(uv*(1.2+.25*uBass*uWild),1.));
  rd.xy*=rot(uT*.05+.4*sin(uT*.13));
  rd.xz*=rot(.5*sin(uT*.11)); rd.yz*=rot(.35*sin(uT*.09));
  float t=.01, glow=0., d=1.; int i;
  for(i=0;i<90;i++){
    d=map(ro+rd*t); glow+=exp(-d*60.)*.01;
    if(d<.0008*t||t>14.) break;
    t+=d*.85;
  }
  vec3 p=ro+rd*t; float tr=trap;
  vec2 e=vec2(.0006*t+.0003,-.0006*t-.0003);
  vec3 n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
  float ao=1.-float(i)/90., fog=exp(-t*.28), diff=max(dot(n,-rd),0.);
  float ring=pow(.5+.5*sin(p.z*3.-uBeat*PI),10.);
  vec3 col=pal(sqrt(tr)*.7+p.z*.05+uT*.02)*(.2+diff)*ao*fog*1.8;
  col+=pal(sqrt(tr)+.5+uT*.03)*pow(1.-diff,3.)*fog*(.3+1.2*uHigh);
  col+=pal(p.z*.06+.4)*ring*fog*(.3+2.*uKick);
  col+=pal(uT*.03+.6)*glow*(.3+uMid);
  col+=pal(.2+uT*.012)*(1.-fog)*.18*(.4+uBass);
  return col;
}`,
  eye: `
const vec3 FB=vec3(.02,.008,.84);
vec3 scene(vec2 uv){
  float r=length(uv)+1e-4, a=atan(uv.y,uv.x);
  float pupil=.07+.05*uKick+.02*uBass, iris=.27+.03*uBass;
  vec2 p=uv*rot(3.*log(r+.02)-uT*.15);
  float g=fbm(p*3.+uT*.05), g2=fbm(p*7.-uT*.08);
  vec3 col=pal(g*1.2+r*.5-uT*.03)*g*g*1.8*smoothstep(1.5,.2,r);
  col+=pal(g2+.5)*pow(g2,4.)*.9;
  vec2 sp=p*30.; col+=step(.985,h21(floor(sp)))*exp(-length(fract(sp)-.5)*8.)*(.4+2.5*uHigh);
  float ca=a/TAU*180., i0=floor(ca);
  float fib=mix(h11(mod(i0,180.)),h11(mod(i0+1.,180.)),smoothstep(0.,1.,fract(ca)));
  float cb=a/TAU*36., j0=floor(cb);
  fib=.6*fib+.4*mix(h11(mod(j0,36.)+7.),h11(mod(j0+1.,36.)+7.),smoothstep(0.,1.,fract(cb)));
  float rn=(r-pupil)/(iris-pupil);
  vec3 ic=pal(rn*.6+fib*.35+uT*.04+.2)*(.3+1.1*fib)*(1.3-.6*rn);
  ic+=pal(.85)*exp(-abs(rn-.12)*14.)*.6;
  col=mix(col,ic*1.5,smoothstep(iris,iris-.03,r));
  col+=pal(uT*.05)*exp(-abs(r-iris)*45.)*(.5+1.6*uKick);
  col*=smoothstep(pupil-.02,pupil,r);
  col+=pal(uT*.07+.5)*exp(-r*r*900.)*(.3+uHigh);
  float ph=fract(uBeat), cs=a/TAU*72., ci=floor(cs), rs=h11(mod(ci,72.)+3.);
  float rr=iris+ph*(.35+.9*rs);
  col+=pal(rs+uT*.05)*step(.35,rs)*exp(-length(vec2(r-rr,(fract(cs)-.5)/72.*TAU*r))*(140.-90.*ph))*(1.-ph)*2.5*(.3+uWild);
  return col;
}`,
  zoom: `
const vec3 FB=vec3(.03,0.,.7);
float truchet(vec2 p,float per,out float cell){
  vec2 id=floor(p), f=fract(p)-.5; cell=h21(vec2(id.x,mod(id.y,per)));
  if(cell<.5) f.x=-f.x;
  return min(abs(length(f-.5)-.5),abs(length(f+.5)-.5));
}
vec3 scene(vec2 uv){
  uv*=rot(uT*.04);
  float r=length(uv)+1e-4, a=atan(uv.y,uv.x)/TAU, per=2.*floor(uSym), lr=log(r)*per/TAU;
  vec2 p=vec2(lr-uT*.5,a*per+lr*floor(1.+uTwist*3.));
  float c1,c2, d1=truchet(p,per,c1), d2=truchet(p*3.+.5,per*3.,c2);
  float w=.07+.1*uKick*uWild;
  vec3 col=pal(p.x*.13+uT*.03)*(smoothstep(w,w-.05,d1)+.6*exp(-d1*9.));
  col+=pal(p.x*.1+.5)*exp(-d2*16.)*(.25+1.6*uHigh);
  col+=pal(c1+uT*.05)*smoothstep(.2,.0,length(fract(p)-.5))*uBass*1.2;
  col+=pal(.3)*pow(.5+.5*sin(lr*3.-uBeat*PI),14.)*.35;
  col*=smoothstep(0.,.12,r);
  col+=pal(uT*.1)*exp(-r*10.)*(.5+2.5*uKick);
  return col;
}`,
};

const VS = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;
const BLIT = `#version 300 es
precision highp float; out vec4 O; uniform sampler2D uTex; uniform vec2 uRes;
void main(){ O=texture(uTex,gl_FragCoord.xy/uRes); }`;

function prog(gl: WebGL2RenderingContext, fs: string) {
  const p = gl.createProgram()!;
  for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]] as const) {
    const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'compile');
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  return p;
}

export function startScene(canvas: HTMLCanvasElement, name: keyof typeof SCENES, scale = 2) {
  const gl = canvas.getContext('webgl2', { antialias: false })!;
  const sp = prog(gl, PRE + SCENES[name] + FOOT);
  const bp = prog(gl, BLIT);
  const w = Math.max(1, Math.round(canvas.clientWidth / scale));
  const h = Math.max(1, Math.round(canvas.clientHeight / scale));
  canvas.width = w; canvas.height = h;
  const mk = () => {
    const tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb };
  };
  let a = mk(), b = mk();
  gl.viewport(0, 0, w, h);
  const t0 = performance.now() - 20000;
  let raf = 0, last = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (now - last < 1000 / 24) return;
    last = now;
    gl.useProgram(sp);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.uniform1i(gl.getUniformLocation(sp, 'uPrev'), 0);
    gl.uniform2f(gl.getUniformLocation(sp, 'uRes'), w, h);
    gl.uniform1f(gl.getUniformLocation(sp, 'uT'), (now - t0) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(bp);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.uniform2f(gl.getUniformLocation(bp, 'uRes'), w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    [a, b] = [b, a];
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
