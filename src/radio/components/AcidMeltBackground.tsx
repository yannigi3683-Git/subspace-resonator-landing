import { useEffect, useRef, useState } from 'react';

// The "Acid melt" scene from Subspace Audio, ported to WebGL1 as one pass with the Blacklight
// palette. Time only, like PsyViz: no AudioContext, nothing reads the stream (the June 2026 jitter
// that removed MilkDrop came from exactly that).
const TARGET_MS = 1000 / 24;

// Phones get half-size drawing: a quarter of a 412px-wide screen is ~100px stretched across the
// whole floor, which read as mush. The pixel count then roughly matches a desktop at quarter size.
export function backingSize(clientW: number, clientH: number): [number, number] {
  const scale = clientW < 768 ? 2 : 4;
  return [Math.max(1, Math.round(clientW / scale)), Math.max(1, Math.round(clientH / scale))];
}

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

// highp where available: phone GPUs honour mediump as real half precision, and the noise hash
// below then collapses to ~0 (9 distinct values in a 16x16 grid instead of 229), leaving a flat
// dark smear. Desktop GPUs silently run mediump at full precision, which is why only phones broke.
export const FRAG = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes; uniform float uT, uKick, uBeat;
vec3 pal(float t){return vec3(.45,.15,.6)+vec3(.45,.3,.4)*cos(6.2831853*(vec3(1.,1.,.5)*t+vec3(.8,.2,.5)));}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*noise(p);p=rot(.5)*p*2.03+7.;a*=.5;}return s;}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*uRes)/uRes.y; uv.x=abs(uv.x);
  vec2 p=uv*1.6; float t=uT*.6;
  vec2 q=vec2(fbm(p+t*.1),fbm(p+vec2(5.2,1.3)-t*.12));
  vec2 r=vec2(fbm(p+4.*q+vec2(1.7,9.2)+.15*t),fbm(p+4.*q+vec2(8.3,2.8)+.126*t));
  float f=fbm(p+4.*r);
  vec3 col=pal(f*2.+length(q)+uT*.04)*(.25+1.3*f*f+.6*length(r));
  col*=.55+.45*sin(f*34.+uBeat*3.14159);
  col+=pal(f+.5)*pow(f,5.)*6.*uKick;
  col=1.-exp(-max(col,0.));
  gl_FragColor=vec4(col,1.);
}`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
}

function link(gl: WebGLRenderingContext): WebGLProgram | null {
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
}

export function AcidMeltBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
  );

  useEffect(() => {
    if (reduced) return;
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl') as WebGLRenderingContext | null | undefined;
    if (!canvas || !gl) return;
    const prog = link(gl);
    if (!prog) return;

    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, 'uRes');
    const uT = gl.getUniformLocation(prog, 'uT');
    const uBeat = gl.getUniformLocation(prog, 'uBeat');
    gl.uniform1f(gl.getUniformLocation(prog, 'uKick'), 0);

    const t0 = performance.now();
    let raf = 0;
    let last = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < TARGET_MS) return;
      last = now;
      const [w, h] = backingSize(canvas.clientWidth, canvas.clientHeight);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      const t = (now - t0) / 1000;
      gl.uniform2f(uRes, w, h);
      gl.uniform1f(uT, t);
      gl.uniform1f(uBeat, t * 2.4);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [reduced]);

  if (reduced) return null;

  return (
    <>
      <canvas
        ref={canvasRef}
        // 0.5 on phones, 0.2 from tablet up: on a desktop GPU and a large screen 0.5 drowned the
        // stage (owner, real-device test 2026-11-29). Sideways phones (under 501px tall) keep 0.5.
        className="absolute inset-0 w-full h-full pointer-events-none opacity-50 [@media(min-width:768px)_and_(min-height:501px)]:opacity-20"
        style={{ filter: 'blur(1.5px) saturate(1.2)' }}
        aria-hidden="true"
        data-testid="acid-melt"
      />
      {/* Keeps names and the neon box readable over the shader. */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 75% 65% at 50% 55%, transparent 35%, rgba(5,6,15,0.7) 100%),' +
            'linear-gradient(to bottom, rgba(5,6,15,0.75), transparent 28%, transparent 72%, rgba(5,6,15,0.75))',
        }}
        aria-hidden="true"
      />
    </>
  );
}
