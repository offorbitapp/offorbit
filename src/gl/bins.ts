// Liquidity drawn as columns of small lit cells. One shader, two layouts: a flat curve, and the same
// curve wrapped around the planet's edge (see horizon.ts, which shares CELLS below).

/** GLSL: the light of one cell. `u` runs along the price axis 0..1, `d` is the distance off the base. */
export const CELLS = `
uniform sampler2D uBins;uniform float uCount;uniform float uReach;uniform float uPitch;uniform float uSub;uniform float uAt;uniform float uCut;uniform float uTime2;
float chash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 warm(float t){vec3 c=mix(vec3(1.,.93,.93),vec3(.97,.56,.42),smoothstep(0.,.16,t));c=mix(c,vec3(.86,.25,.18),smoothstep(.14,.45,t));return mix(c,vec3(.5,.06,.08),smoothstep(.45,1.,t));}
vec3 cool(float t){vec3 c=mix(vec3(.98,.93,1.),vec3(.84,.6,.95),smoothstep(0.,.16,t));c=mix(c,vec3(.62,.25,.82),smoothstep(.14,.5,t));return mix(c,vec3(.3,.09,.45),smoothstep(.5,1.,t));}
// aa: how much of a column and of a row one screen pixel covers.
vec3 cells(float u,float d,vec2 aa){
  if(u<0.||u>1.||d<0.)return vec3(0.);
  float k=floor(u*uCount);
  float f=fract(u*uCount);
  vec4 b=texture2D(uBins,vec2((k+.5)/uCount,.5));
  float h=b.r*uReach;
  float row=floor(d/uPitch);
  float g=fract(d/uPitch);
  // A column is uSub cells wide with a wider gap between columns than between its cells.
  float pad=.09;
  float inner=(f-pad)/(1.-2.*pad);
  float s=clamp(floor(inner*uSub),0.,uSub-1.);
  float fs=fract(clamp(inner,0.,.9999)*uSub);
  float ax=aa.x*uSub/(1.-2.*pad);
  float gap=.11;
  float mask=smoothstep(gap-ax,gap+ax,fs)*smoothstep(gap-ax,gap+ax,1.-fs)*step(0.,inner)*step(inner,1.);
  mask*=smoothstep(.13-aa.y,.13+aa.y,g)*smoothstep(.13-aa.y,.13+aa.y,1.-g);
  float seed=chash(vec2(k*3.+s,row));
  // Whole cells only: the top row fills one cell at a time.
  float filled=h/uPitch*uSub;
  float lit=step(row*uSub+s+.5,filled);
  float t=clamp(d/max(h,uPitch),0.,1.);
  float side=step(uAt,k+.001);
  float active=1.-step(.5,abs(k-floor(uAt)));
  side=mix(side,step(uCut,t),active);
  vec3 c=mix(warm(t*.9+.1),cool(t*.9+.1),side);
  float flow=.62+.38*sin(row*.55-uTime2*2.1+k*.33+seed*2.4);
  float glint=smoothstep(.985,1.,sin(uTime2*(.5+seed)+seed*90.));
  vec3 on=c*(.5+.42*flow+b.g*.95+active*.45)+vec3(1.,.9,.96)*(glint*.5+b.g*.16);
  // Above the top the light breaks up into scattered cells.
  float over=max(d-h,0.);
  float rare=exp(-over/(uReach*.13))*.42;
  float twk=.5+.5*sin(uTime2*(1.+seed*2.)+seed*40.);
  vec3 dust=mix(vec3(.72,.2,.17),vec3(.5,.22,.68),side)*step(1.-rare*(.35+b.r),chash(vec2(k*3.+s+91.,row+7.)))*twk*(.55+b.g);
  return mix(dust,on,lit)*mask*step(.0005,b.r);
}`

const VERT = `attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`
const FRAG = `
precision highp float;
uniform vec2 uRes;uniform vec4 uBox;
${CELLS}
void main(){
  vec2 p=gl_FragCoord.xy;
  float u=(p.x-uBox.x)/uBox.z;
  float d=(p.y-uBox.y)/uBox.w;
  vec3 col=cells(u,d,vec2(uCount/uBox.z,1./(uBox.w*uPitch)));
  // The haze behind the columns, taken from the neighbours' height.
  float k=clamp(u,0.,1.);
  float h=0.;float g=0.;
  for(int i=-3;i<=3;i++){vec4 q=texture2D(uBins,vec2(clamp(k+float(i)/uCount*1.3,.5/uCount,1.-.5/uCount),.5));h+=q.r;g+=q.g;}
  h=h/7.*uReach;g/=7.;
  float edge=smoothstep(-.03,.06,u)*smoothstep(-.03,.06,1.-u);
  float haze=smoothstep(h*1.5+.12,0.,d)*step(0.,d)*edge;
  float side=smoothstep(uAt/uCount-.015,uAt/uCount+.015,u);
  col+=mix(vec3(.55,.09,.08),vec3(.34,.11,.5),side)*haze*haze*(.36+g*.7);
  // The floor mirrors the lowest rows.
  if(d<0.){vec3 m=cells(u,-d*1.6,vec2(uCount/uBox.z,1.6/(uBox.w*uPitch)));col+=m*.3*smoothstep(-.16,0.,d);}
  // The price: a beam, with light spilling sideways.
  float dx=abs(p.x-(uBox.x+uAt/uCount*uBox.z))/uRes.y;
  float beam=exp(-dx*uRes.y*.9)*.95+exp(-dx*34.)*.34+exp(-dx*9.)*.12;
  col+=vec3(1.,.86,.96)*beam*smoothstep(1.08,.25,d)*smoothstep(-.12,0.,d);
  col+=(chash(p+floor(uTime2*10.)*17.)-.5)*.03;
  float a=clamp(max(col.r,max(col.g,col.b))*1.15,0.,1.);
  gl_FragColor=vec4(col,a);
}`

export function program(gl: WebGLRenderingContext, vert: string, frag: string): WebGLProgram | null {
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(s))
    return s
  }
  const prog = gl.createProgram()!
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, vert))
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, frag))
  gl.bindAttribLocation(prog, 0, 'a')
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
  gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  return prog
}

/** Column heights that move like springs, plus the light travelling through them. */
export class Field {
  readonly count: number
  private now: Float32Array
  private speed: Float32Array
  private goal: Float32Array
  private wait: Float32Array
  private data: Uint8Array
  private ripples: { x: number; age: number; force: number }[] = []
  /** The column under the pointer, or -1. */
  hot = -1
  constructor(count: number) {
    this.count = count
    this.now = new Float32Array(count)
    this.speed = new Float32Array(count)
    this.goal = new Float32Array(count)
    this.wait = new Float32Array(count)
    this.data = new Uint8Array(count * 4)
  }
  /** New heights, 0 to 1. The change spreads outward from column `from`. */
  aim(heights: ArrayLike<number>, from: number) {
    for (let i = 0; i < this.count; i++) {
      const h = Math.min(1, Math.max(0, heights[i] ?? 0))
      if (Math.abs(h - this.goal[i]) > 1e-4) this.wait[i] = Math.abs(i - from) * 0.011
      this.goal[i] = h
    }
  }
  settle() {
    this.now.set(this.goal)
    this.speed.fill(0)
    this.wait.fill(0)
  }
  ripple(x: number, force = 1) {
    this.ripples.push({ x, age: 0, force })
    if (this.ripples.length > 6) this.ripples.shift()
  }
  step(dt: number): Uint8Array {
    for (const r of this.ripples) r.age += dt
    this.ripples = this.ripples.filter((r) => r.age < 2.4)
    for (let i = 0; i < this.count; i++) {
      if (this.wait[i] > 0) this.wait[i] -= dt
      else {
        this.speed[i] += ((this.goal[i] - this.now[i]) * 120 - this.speed[i] * 17) * dt
        this.now[i] += this.speed[i] * dt
      }
      let light = 0
      for (const r of this.ripples) {
        const off = (Math.abs(i + 0.5 - r.x) - r.age * this.count * 0.42) / 1.5
        light += Math.exp(-off * off) * Math.exp(-r.age * 2.1) * r.force
      }
      if (this.hot >= 0) light += Math.exp(-((i - this.hot) ** 2) / 3) * 0.6
      const tall = this.goal[i] > 0 ? this.now[i] * (1 + light * 0.1) : this.now[i]
      this.data[i * 4] = Math.min(255, Math.max(0, tall * 255))
      this.data[i * 4 + 1] = Math.min(255, light * 200)
      this.data[i * 4 + 3] = 255
    }
    return this.data
  }
}

export function binTexture(gl: WebGLRenderingContext) {
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  return (count: number, data: Uint8Array) => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, count, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
}

export const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Runs `draw` every frame while the canvas is on screen, and asks for less detail if frames are late. */
export function loop(canvas: HTMLCanvasElement, draw: (now: number, dt: number) => void, coarser: () => void): () => void {
  let raf = 0
  let last = performance.now()
  let seen = true
  let late = 0
  let frames = 0
  const io = new IntersectionObserver(([e]) => (seen = e.isIntersecting))
  io.observe(canvas)
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    const gap = now - last
    last = now
    if (!seen || document.hidden) return
    if (gap < 200) {
      frames++
      if (gap > 24) late++
      if (frames === 90) {
        if (late > 45) coarser()
        frames = late = 0
      }
    }
    draw(now, Math.min(gap / 1000, 0.034))
  }
  raf = requestAnimationFrame(tick)
  return () => { cancelAnimationFrame(raf); io.disconnect() }
}

export type BinStage = {
  /** Heights 0 to 1, one per column. */
  setHeights: (h: ArrayLike<number>) => void
  /** Send a small wave out from a column. */
  ripple: (at: number) => void
  stop: () => void
}

/**
 * The flat curve. `price` is asked every frame for where the price stands, in columns; `onCross` fires
 * when it enters another column.
 */
export function mountBins(canvas: HTMLCanvasElement, count: number, price: (now: number, dt: number) => number, onCross: (column: number, share: number) => void): BinStage {
  const none = { setHeights: () => {}, ripple: () => {}, stop: () => {} }
  const gl = canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' })
  if (!gl) return none
  const prog = program(gl, VERT, FRAG)
  if (!prog) return none
  const u = Object.fromEntries(['uRes', 'uBox', 'uBins', 'uCount', 'uReach', 'uPitch', 'uSub', 'uAt', 'uCut', 'uTime2'].map((n) => [n, gl.getUniformLocation(prog, n)]))
  const upload = binTexture(gl)
  const field = new Field(count)
  const calm = calmMotion()
  let scale = Math.min(devicePixelRatio || 1, 2)
  let column = -1
  const start = performance.now()

  const size = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth * scale))
    const h = Math.max(1, Math.round(canvas.clientHeight * scale))
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  }
  const draw = (now: number, dt: number) => {
    const at = Math.min(count - 0.001, Math.max(0, price(now, dt)))
    const k = Math.floor(at)
    if (k !== column) {
      if (column >= 0 && !calm) field.ripple(at, 0.8)
      column = k
    }
    onCross(k, at - k)
    if (calm) field.settle()
    upload(count, field.step(dt))
    const { width: w, height: h } = canvas
    const floor = h * 0.13
    const tall = h - floor - h * 0.05
    gl.viewport(0, 0, w, h)
    gl.uniform2f(u.uRes, w, h)
    gl.uniform4f(u.uBox, 0, floor, w, tall)
    gl.uniform1i(u.uBins, 0)
    gl.uniform1f(u.uCount, count)
    gl.uniform1f(u.uReach, 0.9)
    gl.uniform1f(u.uPitch, (8.5 * scale) / tall)
    gl.uniform1f(u.uSub, Math.max(1, Math.round(w / scale / count / 9)))
    gl.uniform1f(u.uAt, at)
    gl.uniform1f(u.uCut, at - k)
    gl.uniform1f(u.uTime2, calm ? 4 : (now - start) / 1000)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  const ro = new ResizeObserver(size)
  ro.observe(canvas)
  size()
  const stopLoop = loop(canvas, draw, () => { if (scale > 1) { scale = 1; size() } })
  return {
    setHeights: (h) => field.aim(h, Math.max(column, 0)),
    ripple: (at) => { if (!calm) field.ripple(at, 0.35) },
    stop: () => { stopLoop(); ro.disconnect(); gl.getExtension('WEBGL_lose_context')?.loseContext() },
  }
}
