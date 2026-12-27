// The planet's edge: a grainy atmospheric limb drawn in one fragment shader. Given real pool depth, the
// light above the edge becomes that depth, one beam of cells per slice of price.
import { CELLS, Field, binTexture, calmMotion, loop, program } from './bins.ts'

const VERT = `attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`

const FRAG = `
precision highp float;
uniform vec2 uRes;uniform float uTime;uniform vec2 uLean;uniform vec3 uDisc;uniform vec2 uSpread;uniform float uGain;uniform vec2 uArc;uniform float uRise;
${CELLS}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
const vec3 INK=vec3(.063,.024,.027);
const vec3 MAROON=vec3(.525,.059,.075);
const vec3 RED=vec3(.698,.165,.149);
const vec3 EMBER=vec3(.93,.45,.36);
const vec3 LILAC=vec3(.914,.792,.937);
const vec3 VIOLET=vec3(.616,.243,.804);
void main(){
  vec2 p=gl_FragCoord.xy/uRes.y;
  vec2 c=uDisc.xy+uLean;
  vec2 v=p-c;
  float d=length(v)-uDisc.z;
  float ang=atan(v.y,v.x);
  float wave=noise(vec2(ang*2.6+uTime*.035,uTime*.05))*.6+noise(vec2(ang*7.-uTime*.05,3.))*.4;
  float g1=hash(gl_FragCoord.xy+floor(uTime*10.)*17.);
  float g2=noise(gl_FragCoord.xy*.42);
  float grit=(g1-.5)*.17+(g2-.5)*.12;
  float o=d/(uSpread.x*(.78+.44*wave)*mix(1.,.56,uRise));
  o+=grit*smoothstep(0.,.35,o);
  vec3 sky=mix(vec3(1.,.95,.98),LILAC,smoothstep(0.,.05,o));
  sky=mix(sky,EMBER,smoothstep(.03,.2,o));
  sky=mix(sky,RED,smoothstep(.16,.42,o));
  sky=mix(sky,MAROON,smoothstep(.38,.72,o));
  sky=mix(sky,INK,smoothstep(.6,1.18,o));
  float i=-d/uSpread.y+grit*.7;
  vec3 disc=mix(LILAC,VIOLET,smoothstep(-.04,.16,i));
  disc=mix(disc,VIOLET*.55,smoothstep(.25,.6,i));
  disc=mix(disc,INK,smoothstep(.45,1.05,i));
  vec3 col=mix(disc,sky,smoothstep(-.006,.008,d));
  if(uRise>.001&&d>0.){
    float u=(uArc.x-ang)/uArc.y*.5+.5;
    float px=1./uRes.y;
    vec3 beams=cells(u,d-.006,vec2(px/(length(v)*2.*uArc.y)*uCount,px/uPitch));
    float keep=1.-smoothstep(.55,1.1,dot(col,vec3(.4,.5,.1)));
    col=mix(col,col*.72,smoothstep(.02,.1,d)*uRise)+beams*uRise*(.35+.65*keep);
    // Where the price is: a ray off the edge.
    float off=abs(ang-(uArc.x+uArc.y-uAt/uCount*2.*uArc.y))*length(v);
    float ray=exp(-off*uRes.y*.55)+exp(-off*42.)*.4+exp(-off*11.)*.13;
    col+=vec3(1.,.87,.97)*ray*uRise*smoothstep(uReach*1.25,uReach*.2,d);
  }
  vec2 cell=floor(gl_FragCoord.xy/3.);
  float s=hash(cell*1.7);
  float tw=.6+.4*sin(uTime*1.3+s*400.);
  float lum=dot(col,vec3(.3,.6,.1));
  col+=step(.9983,s)*tw*mix(vec3(.75,.9,1.),vec3(1.,.8,.75),hash(cell+9.))*(1.-smoothstep(.1,.45,lum))*.75;
  col+=(g1-.5)*(.035+lum*.13);
  gl_FragColor=vec4(mix(INK,col,uGain),1.);
}`

export type View = {
  disc: [number, number, number]; spread: [number, number]; gain: number
  /** Where the beams sit: middle angle and half width in radians, and how far the tallest one reaches. */
  arc?: [number, number]; reach?: number
}

/** Where the limb sits for a given aspect ratio. Units are canvas heights, origin bottom left. */
export function heroView(aspect: number): View {
  if (aspect < 0.85) return { disc: [aspect * 1.0, -0.375, 0.66], spread: [0.42, 0.14], gain: 1, arc: [1.86, 0.44], reach: 0.2 }
  return { disc: [aspect * 0.8, -0.74, 1.22], spread: [0.6, 0.19], gain: 1, arc: [1.625, 0.35], reach: 0.39 }
}

/** A shallow arc along the foot of a page header. */
export function bandView(aspect: number): View {
  const r = aspect * 1.35
  return { disc: [aspect * 0.86, 0.3 - r, r], spread: [0.95, 0.24], gain: 0.92 }
}

export type HorizonStage = {
  /** Beam heights 0 to 1 along the price axis, and where the price stands among them. */
  setBins: (heights: ArrayLike<number>, at: number) => void
  stop: () => void
}

export function mountHorizon(canvas: HTMLCanvasElement, view: (aspect: number) => View, still: boolean, count = 72, onHover: (beam: number | null) => void = () => {}): HorizonStage {
  const none = { setBins: () => {}, stop: () => {} }
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: still })
  if (!gl) return none
  const prog = program(gl, VERT, FRAG)
  if (!prog) return none
  const u = Object.fromEntries(['uRes', 'uTime', 'uLean', 'uDisc', 'uSpread', 'uGain', 'uArc', 'uRise', 'uBins', 'uCount', 'uReach', 'uPitch', 'uSub', 'uAt', 'uCut', 'uTime2'].map((n) => [n, gl.getUniformLocation(prog, n)]))
  const upload = binTexture(gl)
  const field = new Field(count)
  const calm = still || calmMotion()
  const start = performance.now()
  // Drawn below device resolution on purpose: the grain is part of the picture.
  let scale = Math.min(devicePixelRatio || 1, 1.5)
  let lean = [0, 0]
  let goal = [0, 0]
  let at = count / 2
  let on = false
  let rise = 0
  let beat = 0
  let hover: number | null = null
  let dawn = calm ? 1 : 0

  const draw = (now: number, dt: number) => {
    lean = [lean[0] + (goal[0] - lean[0]) * 0.05, lean[1] + (goal[1] - lean[1]) * 0.05]
    const aspect = canvas.width / canvas.height
    const v = view(aspect)
    // The planet comes up lit from behind once the opening curtain lifts.
    if (dawn < 1 && !document.documentElement.classList.contains('opening')) dawn = Math.min(1, dawn + dt / 1.7)
    const up = 1 - (1 - dawn) ** 4
    if (on && dawn > 0.45) rise = calm ? 1 : Math.min(1, rise + dt / 1.1)
    if (on && !calm && (beat -= dt) < 0) { field.ripple(at, 0.75); beat = 3.4 }
    if (calm) field.settle()
    upload(count, field.step(dt))
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(u.uRes, canvas.width, canvas.height)
    gl.uniform1f(u.uTime, calm ? 8 : 8 + (now - start) / 1000)
    gl.uniform1f(u.uTime2, calm ? 8 : (now - start) / 1000)
    gl.uniform2f(u.uLean, lean[0], lean[1])
    gl.uniform3f(u.uDisc, v.disc[0], v.disc[1] - (1 - up) * 0.42, v.disc[2])
    gl.uniform2f(u.uSpread, v.spread[0] * (0.25 + 0.75 * up), v.spread[1])
    gl.uniform1f(u.uGain, v.gain * Math.min(1, up * 1.4))
    gl.uniform2f(u.uArc, ...(v.arc ?? [1.57, 0.5]))
    gl.uniform1f(u.uRise, v.arc ? rise * rise * (3 - 2 * rise) : 0)
    gl.uniform1i(u.uBins, 0)
    gl.uniform1f(u.uCount, count)
    gl.uniform1f(u.uReach, v.reach ?? 0.4)
    gl.uniform1f(u.uPitch, (7.5 * scale) / canvas.height)
    gl.uniform1f(u.uSub, 1)
    gl.uniform1f(u.uAt, at)
    gl.uniform1f(u.uCut, at % 1)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  const size = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth * scale))
    const h = Math.max(1, Math.round(canvas.clientHeight * scale))
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    draw(performance.now(), 0)
  }
  const ro = new ResizeObserver(size)
  ro.observe(canvas)

  const tell = (beam: number | null) => {
    if (beam === hover) return
    hover = beam
    field.hot = beam ?? -1
    onHover(beam)
    if (calm) draw(performance.now(), 0)
  }
  const move = (e: PointerEvent) => {
    if (!calm) goal = [(e.clientX / innerWidth - 0.5) * -0.035, (e.clientY / innerHeight - 0.5) * 0.03]
    const box = canvas.getBoundingClientRect()
    const v = view(box.width / box.height)
    if (!on || !v.arc || e.clientY > box.bottom || e.clientY < box.top || (e.target instanceof Element && e.target.closest('a, button'))) return tell(null)
    const x = (e.clientX - box.left) / box.height - v.disc[0] - lean[0]
    const y = (box.bottom - e.clientY) / box.height - v.disc[1] - lean[1]
    const d = Math.hypot(x, y) - v.disc[2]
    const k = Math.floor(((v.arc[0] - Math.atan2(y, x)) / v.arc[1] * 0.5 + 0.5) * count)
    tell(d > -0.05 && d < (v.reach ?? 0.4) * 1.1 && k >= 0 && k < count ? k : null)
  }
  if (!still) addEventListener('pointermove', move, { passive: true })
  const stopLoop = calm ? () => {} : loop(canvas, draw, () => { if (scale > 1) { scale = 1; size() } })
  return {
    setBins: (heights, where) => {
      at = where
      field.aim(heights, where)
      on = true
      if (calm) draw(performance.now(), 0)
    },
    stop: () => {
      stopLoop()
      ro.disconnect()
      removeEventListener('pointermove', move)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
