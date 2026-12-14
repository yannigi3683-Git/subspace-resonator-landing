import { useEffect, useRef, useState } from 'react';
import { PsyViz } from './PsyViz';
import { msUntilNextScene, rotationAt, type StageScene } from '../stageVizRotation';

// The Stage circle: PsyViz alternating with two MilkDrop-style feedback scenes from Subspace Audio
// (app/shaders.js, Blacklight palette). Time only, like PsyViz and AcidMeltBackground: no
// AudioContext, nothing reads the stream, no beat link (the June 2026 jitter that removed
// MilkDrop came from reading the stream). Opacities are written to the DOM, never React state, so
// the room does not re-render per frame; the WebGL loop runs only while a scene is visible.
const TARGET_MS = 1000 / 24;
const RES = 0.75;
// Owner's desktop test of Acid Melt: big screens need less. Same breakpoint as its 0.2 step.
const LARGE_QUERY = '(min-width: 768px) and (min-height: 501px)';

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

const HEAD = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uPrev; uniform vec2 uRes; uniform float uT;
#define PI 3.14159265
#define TAU 6.2831853
vec3 pal(float t){return vec3(.45,.15,.6)+vec3(.45,.3,.4)*cos(TAU*(vec3(1.,1.,.5)*t+vec3(.8,.2,.5)));}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*noise(p);p=rot(.5)*p*2.03+7.;a*=.5;}return s;}
`;

// The MilkDrop trail: last frame, zoomed and spun a little, faded (FB = zoom, spin, trail length).
const FOOT = `
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*uRes)/uRes.y;
  vec3 col=1.-exp(-max(scene(uv),0.));
  vec2 q=uv*rot(FB.y*.5)*(1.-FB.x*.4);
  vec3 prev=texture2D(uPrev,q*vec2(uRes.y/uRes.x,1.)+.5).rgb;
  gl_FragColor=vec4(max(col,prev*FB.z-.004),1.);
}`;

// EYE_SCALE < 1 enlarges the eye: at 1 its iris was about 60% the width of PsyViz (owner, 2026-11-29).
// Cosmic eye. Audio inputs fixed (kick 0, bass .35, high .3); the kick-burst sparks fire per ray instead (below), since
// a timed burst would be a fake beat. The outer ring leans violet and +25% so it reads against
// Acid Melt's magenta (design-critic, 2026-11-29). Its motion came from the music, so on a real
// phone it read as frozen (owner, 2026-11-29): the iris turns, the galaxy swirls, the trail
// flows outward, the pupil breathes, and the sparks stream out again, each ray on its own phase
// (staggered by its hash) so they never fire together like a beat.
const EYE = `
#define EYE_SCALE .75
const vec3 FB=vec3(.06,.03,.86);
vec3 scene(vec2 uv){
  uv*=EYE_SCALE;
  float r=length(uv)+1e-4, a=atan(uv.y,uv.x);
  float pupil=.077+.014*sin(uT*.7), iris=.2805+.012*sin(uT*.45+1.);
  vec2 p=uv*rot(3.*log(r+.02)-uT*1.6);
  float g=fbm(p*3.+uT*.05), g2=fbm(p*7.-uT*.08);
  vec3 col=pal(g*1.2+r*.5-uT*.03)*g*g*1.8*smoothstep(1.5,.2,r);
  col+=pal(g2+.5)*pow(g2,4.)*.9;
  vec2 sp=p*30.; col+=step(.985,h21(floor(sp)))*exp(-length(fract(sp)-.5)*8.)*1.15;
  float ca=fract((a+uT*1.1)/TAU)*180., i0=floor(ca);
  float fib=mix(h11(mod(i0,180.)),h11(mod(i0+1.,180.)),smoothstep(0.,1.,fract(ca)));
  float cb=fract((a-uT*.7)/TAU)*36., j0=floor(cb);
  fib=.6*fib+.4*mix(h11(mod(j0,36.)+7.),h11(mod(j0+1.,36.)+7.),smoothstep(0.,1.,fract(cb)));
  float rn=(r-pupil)/(iris-pupil);
  vec3 ic=pal(rn*.6+fib*.35+uT*.04+.2)*(.3+1.1*fib)*(1.3-.6*rn);
  ic+=pal(.85)*exp(-abs(rn-.12)*14.)*.6;
  col=mix(col,ic*1.5,smoothstep(iris,iris-.03,r));
  col+=mix(pal(uT*.05),vec3(.6,.3,1.),.35)*exp(-abs(r-iris)*45.)*.625;
  col*=smoothstep(pupil-.02,pupil,r);
  col+=pal(uT*.07+.5)*exp(-r*r*900.)*.6;
  float cs=a/TAU*72., ci=floor(cs), rs=h11(mod(ci,72.)+3.), ph=fract(uT*.45+rs*7.);
  float rr=iris+ph*(.35+.9*rs);
  col+=pal(rs+uT*.05)*step(.35,rs)*exp(-length(vec2(r-rr,(fract(cs)-.5)/72.*TAU*r))*(140.-90.*ph))*(1.-ph)*1.6;
  return col;
}`;

// Endless zoom. Audio inputs fixed (bass .35, high .3, sym 3, twist .5); its rings travel at a
// slow steady drift instead of the beat.
const ZOOM = `
const vec3 FB=vec3(.03,0.,.7);
float truchet(vec2 p,float per,out float cell){
  vec2 id=floor(p), f=fract(p)-.5; cell=h21(vec2(id.x,mod(id.y,per)));
  if(cell<.5) f.x=-f.x;
  return min(abs(length(f-.5)-.5),abs(length(f+.5)-.5));
}
vec3 scene(vec2 uv){
  uv*=rot(uT*.04);
  float r=length(uv)+1e-4, a=atan(uv.y,uv.x)/TAU, per=6., lr=log(r)*per/TAU;
  vec2 p=vec2(lr-uT*.5,a*per+lr*2.);
  float c1,c2, d1=truchet(p,per,c1), d2=truchet(p*3.+.5,per*3.,c2);
  vec3 col=pal(p.x*.13+uT*.03)*(smoothstep(.07,.02,d1)+.6*exp(-d1*9.));
  col+=pal(p.x*.1+.5)*exp(-d2*16.)*.73;
  col+=pal(c1+uT*.05)*smoothstep(.2,.0,length(fract(p)-.5))*.42;
  col+=pal(.3)*pow(.5+.5*sin(lr*3.-uT*.3*PI),14.)*.35;
  col*=smoothstep(0.,.12,r);
  col+=pal(uT*.1)*exp(-r*10.)*.5;
  return col;
}`;

const BLIT = `precision mediump float;
uniform sampler2D uTex; uniform vec2 uRes;
void main(){gl_FragColor=texture2D(uTex,gl_FragCoord.xy/uRes);}`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
}

function link(gl: WebGLRenderingContext, frag: string): WebGLProgram | null {
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, frag);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, 'p');
  gl.linkProgram(prog);
  return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
}

interface Target { tex: WebGLTexture; fb: WebGLFramebuffer }

function makeTarget(gl: WebGLRenderingContext, w: number, h: number): Target | null {
  const tex = gl.createTexture();
  const fb = gl.createFramebuffer();
  if (!tex || !fb) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { tex, fb };
}

export function StageViz() {
  const psyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
  );

  useEffect(() => {
    if (reduced) return;
    const canvas = canvasRef.current;
    const psy = psyRef.current;
    const gl = canvas?.getContext('webgl', { antialias: false, alpha: false }) as WebGLRenderingContext | null | undefined;
    if (!canvas || !psy || !gl) return;
    const progs: Record<StageScene, WebGLProgram | null> = { eye: link(gl, HEAD + EYE + FOOT), zoom: link(gl, HEAD + ZOOM + FOOT) };
    const blit = link(gl, BLIT);
    if (!progs.eye || !progs.zoom || !blit) return;

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const maxOpacity = window.matchMedia?.(LARGE_QUERY).matches ? 0.85 : 0.9;
    const t0 = performance.now();
    let targets: [Target, Target] | null = null;
    let drawn: StageScene | null = null;
    let raf = 0;
    let timer = 0;
    let last = 0;

    const clearTargets = () => {
      for (const tg of targets ?? []) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fb);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    };

    const resize = () => {
      const k = RES * Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(canvas.clientWidth * k));
      const h = Math.max(1, Math.round(canvas.clientHeight * k));
      if (targets && canvas.width === w && canvas.height === h) return true;
      for (const tg of targets ?? []) { gl.deleteTexture(tg.tex); gl.deleteFramebuffer(tg.fb); }
      canvas.width = w;
      canvas.height = h;
      const a = makeTarget(gl, w, h);
      const b = makeTarget(gl, w, h);
      targets = a && b ? [a, b] : null;
      return targets !== null;
    };

    const draw = (scene: StageScene, now: number) => {
      if (!resize() || !targets) return;
      if (scene !== drawn) { clearTargets(); drawn = scene; }
      const [src, dst] = targets;
      const w = canvas.width;
      const h = canvas.height;
      gl.viewport(0, 0, w, h);
      const prog = progs[scene]!;
      gl.useProgram(prog);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(gl.getUniformLocation(prog, 'uPrev'), 0);
      gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), w, h);
      gl.uniform1f(gl.getUniformLocation(prog, 'uT'), (now - t0) / 1000);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.useProgram(blit);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, dst.tex);
      gl.uniform1i(gl.getUniformLocation(blit, 'uTex'), 0);
      gl.uniform2f(gl.getUniformLocation(blit, 'uRes'), w, h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      targets = [dst, src];
    };

    const apply = (psyOpacity: number, sceneOpacity: number) => {
      psy.style.opacity = psyOpacity >= 1 ? '' : String(psyOpacity);
      canvas.style.opacity = String(sceneOpacity * maxOpacity);
    };

    const tick = (now: number) => {
      const r = rotationAt(now - t0);
      if (!r.scene) {
        apply(1, 0);
        raf = 0;
        timer = window.setTimeout(wake, msUntilNextScene(now - t0));
        return;
      }
      raf = requestAnimationFrame(tick);
      if (now - last < TARGET_MS) return;
      last = now;
      draw(r.scene, now);
      apply(r.psyOpacity, r.sceneOpacity);
    };

    const wake = () => {
      timer = 0;
      raf = requestAnimationFrame(tick);
    };

    timer = window.setTimeout(wake, msUntilNextScene(0));
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      apply(1, 0);
    };
  }, [reduced]);

  return (
    <>
      <div ref={psyRef} className="absolute inset-0" data-testid="stage-psy">
        <PsyViz />
      </div>
      {!reduced && (
        <canvas
          ref={canvasRef}
          className="absolute pointer-events-none"
          style={{
            left: '14%',
            top: '14%',
            width: '72%',
            height: '72%',
            opacity: 0,
            borderRadius: '50%',
            WebkitMaskImage: 'radial-gradient(closest-side, #000 62%, transparent 96%)',
            maskImage: 'radial-gradient(closest-side, #000 62%, transparent 96%)',
          }}
          aria-hidden="true"
          data-testid="stage-scene"
        />
      )}
    </>
  );
}
