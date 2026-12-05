/* StellarVisor · the image editor (R.imgedit). Edit (the reader's Read / Edit switch) turns the image viewer into an
   editor over the picture: marks you draw (pencil, pen, marker, highlighter, shapes, text) stay objects you can select,
   move, resize, recolour and delete; light, colour and effects are parameters of one WebGL2 shader, live on big photos
   (a 2D canvas with the browser's filters when WebGL2 is missing); crop, straighten, rotate and flip are a transform.
   Nothing touches the pixels until you save: the original file is never written; app.js saves "name (edited).png"
   next to it, as it does for PDFs.
   Spaces: the source (the file's pixels, EXIF orientation applied, W × H); G, the picture as you see it before the
   crop (turned, flipped and straightened: the marks and the crop live here, in its pixels); the screen. */
'use strict';
(() => {
const { t, esc } = R;
const svgI = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const MAX_PX = 64e6;        /* the largest picture edited (64 MP) */
const PREV = 4096;          /* the long side of the picture on screen (the export uses every pixel) */
const TILE = 4096;          /* the export is drawn in tiles of at most this size */
const FONT = 'Onest, "Segoe UI", "Microsoft YaHei UI", "Yu Gothic UI", system-ui, sans-serif';
const LUMA = [.2126, .7152, .0722];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- icons ---------- */
const ICO = {
  select: svgI('<path d="M6.5 4.5v13.6l3.4-3.3 2.5 5.4 2.4-1.1-2.5-5.3h4.8z"/>'),
  pencil: svgI('<path d="m15.2 4.8 4 4L8.6 19.4l-4.6.9.9-4.6z"/><path d="m13.2 6.8 4 4M4.9 15.7l3.7 3.7"/>'),
  pen: svgI('<path d="M12 3.5 17.2 9l-1.6 6.8L12 20.5l-3.6-4.7L6.8 9z"/><path d="M12 3.6v7.6"/><circle cx="12" cy="12.8" r="1.4"/>'),
  marker: svgI('<path d="m14.3 4.3 5.4 5.4-7.4 7.4H6.9v-5.4z"/><path d="M6.9 17.1 4.5 19.5H9M10.2 8.4l5.4 5.4"/>'),
  hl: svgI('<path d="m14.8 4.6 4.6 4.6-8.3 8.3-4.6-4.6z"/><path d="m6.5 12.9-2 5.1h4.6l1-1"/><path d="M13.5 20h7"/>'),
  text: svgI('<path d="M5.5 7V5h13v2M12 5v14M9.5 19h5"/>'),
  erase: svgI('<path d="M9.5 19.5h10"/><path d="m4.9 13.9 8.5-8.5a2 2 0 0 1 2.8 0l3 3a2 2 0 0 1 0 2.8l-7.2 7.2a2 2 0 0 1-1.4.6H9.7a2 2 0 0 1-1.4-.6l-3.4-3.4a.8.8 0 0 1 0-1.1z"/><path d="m9.3 9.5 5.2 5.2"/>'),
  rect: svgI('<rect x="4.5" y="6" width="15" height="12" rx=".6"/>'),
  round: svgI('<rect x="4.5" y="6" width="15" height="12" rx="3.6"/>'),
  ellipse: svgI('<ellipse cx="12" cy="12" rx="8" ry="6.2"/>'),
  line: svgI('<path d="M5.5 18.5 18.5 5.5"/>'),
  arrow: svgI('<path d="M5.5 18.5 18 6M11 5.5h7.5V13"/>'),
  star: svgI('<path d="m12 4.2 2.3 4.8 5.2.7-3.8 3.6.9 5.2L12 16l-4.6 2.5.9-5.2-3.8-3.6 5.2-.7z"/>'),
  poly: svgI('<path d="M12 3.8 19.2 8v8L12 20.2 4.8 16V8z"/>'),
  tri: svgI('<path d="M12 4.8 20 18.6H4z"/>'),
  undo: svgI('<path d="M9.5 6.5 5 11l4.5 4.5"/><path d="M5 11h9.5a4.5 4.5 0 0 1 0 9H12"/>'),
  redo: svgI('<path d="M14.5 6.5 19 11l-4.5 4.5"/><path d="M19 11H9.5a4.5 4.5 0 0 0 0 9H12"/>'),
  compare: svgI('<rect x="4" y="4.5" width="16" height="15" rx="2.5"/><path d="M12 2.8v18.4"/><path d="M14.5 8.5h3M14.5 12h3M14.5 15.5h3"/>'),
  panel: svgI('<path d="M4.5 7h9M17.5 7h2M4.5 17h2M10.5 17h9"/><circle cx="15.5" cy="7" r="2"/><circle cx="8.5" cy="17" r="2"/>'),
  rotL: svgI('<path d="M6.6 9.2A7 7 0 1 1 6 14.8"/><path d="M5.6 4.8v4.8h4.8"/>'),
  rotR: svgI('<path d="M17.4 9.2A7 7 0 1 0 18 14.8"/><path d="M18.4 4.8v4.8h-4.8"/>'),
  flipH: svgI('<path d="M12 3.5v17"/><path d="M9 7.5 4 17h5zM15 7.5l5 9.5h-5z"/>'),
  flipV: svgI('<path d="M3.5 12h17"/><path d="M7.5 9 17 4v5zM7.5 15 17 20v-5z"/>'),
  swap: svgI('<rect x="4.5" y="7.5" width="9" height="12" rx="1.5"/><path d="M13.5 4.5h4a2 2 0 0 1 2 2v4"/><path d="m17.5 8.5 2 2 2-2"/>'),
  fill0: svgI('<rect x="5" y="5" width="14" height="14" rx="2.5"/>'),
  fill1: svgI('<rect x="5" y="5" width="14" height="14" rx="2.5"/><path d="M5.5 15.5 15.5 5.5M8.5 18.5 18.5 8.5M5.5 10.5 10.5 5.5M13.5 18.5l5-5"/>'),
  fill2: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor"/></svg>',
  del: svgI('<path d="M7 7l10 10M17 7 7 17"/>'),
  reset: R.ic('refresh'),
  caret: '<svg class="ie-caret" viewBox="0 0 8 8" aria-hidden="true"><path d="M1.5 3 4 5.5 6.5 3"/></svg>',
};

/* ---------- the tools ---------- */
const DRAW = ['pencil', 'pen', 'marker', 'hl'];
const SHAPES = ['rect', 'round', 'ellipse', 'line', 'arrow', 'star', 'poly', 'tri'];
const BOXED = ['rect', 'round', 'ellipse', 'star', 'poly', 'tri'];
const TIP = { select: t('Select and move (V)'), pencil: t('Pencil (P)'), pen: t('Pen (B)'), marker: t('Marker (M)'), hl: t('Highlighter (H)'), shape: t('Shapes (U)'), text: t('Text (T)'), erase: t('Eraser (E)') };
const SHAPE_N = { rect: t('Rectangle'), round: t('Rounded rectangle'), ellipse: t('Ellipse'), line: t('Line'), arrow: t('Arrow'), star: t('Star'), poly: t('Hexagon'), tri: t('Triangle') };
const INK = ['#FFFFFF', '#141A2A', '#E03131', '#F76707', '#FAB005', '#2F9E44', '#1C7ED6', '#9C36B5'];
const HLC = ['#FFE066', '#B2F2BB', '#A5D8FF', '#FCC2D7', '#FFC078'];
const SIZES = { line: [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48], text: [12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128] };
const OPS = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10];
const DEF = { size: { pencil: 3, pen: 8, marker: 12, hl: 24, shape: 4, text: 32 }, op: { pencil: 100, pen: 100, marker: 90, hl: 45, shape: 100, text: 100 } };
const pref = Object.assign({ tool: 'select', shape: 'arrow', ink: '#E03131', hl: HLC[0], fill: 0, tab: 'adjust', panel: true, ratio: 'free' }, R.load('sr.imgEdit', {}));
pref.size = Object.assign({}, DEF.size, pref.size); pref.op = Object.assign({}, DEF.op, pref.op); pref.tool = 'select';
const keepPref = () => R.save('sr.imgEdit', { shape: pref.shape, ink: pref.ink, hl: pref.hl, fill: pref.fill, tab: pref.tab, panel: pref.panel, ratio: pref.ratio, size: pref.size, op: pref.op });
/* a mark's family: the tool that drew it (its size, opacity and colours) */
const fam = type => DRAW.includes(type) ? type : SHAPES.includes(type) ? 'shape' : type;

/* ---------- light, colour, effects and filters: the shader's parameters ---------- */
const KEYS = ['ex', 'br', 'co', 'hi', 'sh', 'sa', 'vi', 'te', 'ti', 'hu', 'shp', 'bl', 'vg', 'gr', 'fa'];
const ADJ = [
  [R.tc('photo', 'Light'), [['ex', t('Exposure')], ['br', t('Brightness')], ['co', t('Contrast')], ['hi', t('Highlights')], ['sh', t('Shadows')]]],
  [t('Color'), [['sa', t('Saturation')], ['vi', t('Vibrance')], ['te', t('Temperature')], ['ti', t('Tint')], ['hu', t('Hue')]]],
  [t('Effects'), [['shp', t('Sharpen'), 0], ['bl', t('Blur'), 0], ['vg', t('Vignette')], ['gr', t('Grain'), 0], ['fa', t('Fade'), 0]]],
];
const FX = [
  ['none', t('Original'), {}],
  ['vivid', t('Vivid'), { sa: .28, vi: .35, co: .16, sh: .08 }],
  ['warm', t('Warm'), { te: .4, ti: .06, sa: .06 }],
  ['cool', t('Cool'), { te: -.4, ti: -.04, br: .04 }],
  ['golden', t('Golden'), { te: .28, ex: .05, sa: .1, vi: .15, th: [1, .78, .42, .5] }],
  ['film', t('Film'), { fa: .22, co: .14, sa: -.1, gr: .25, tn: [.15, .42, .48, .55], th: [1, .8, .58, .45] }],
  ['vintage', t('Vintage'), { te: .22, sa: -.28, fa: .4, co: -.08, vg: .35, gr: .2, tn: [.3, .38, .5, .4], th: [1, .86, .6, .45] }],
  ['fade', t('Fade'), { fa: .55, sa: -.22, co: -.14, br: .06 }],
  ['drama', t('Drama'), { co: .42, sh: .22, hi: -.32, sa: -.18, vg: .38, shp: .3 }],
  ['mono', t('B&W'), { mono: 1, co: .08 }],
  ['noir', t('Noir'), { mono: 1, co: .38, br: -.08, vg: .5, gr: .14, mw: [.55, .38, .07] }],
  ['sepia', t('Sepia'), { mono: 1, fa: .12, co: -.04, tn: [.62, .44, .26, .95], th: [1, .9, .72, .7] }],
];
const FXM = Object.fromEntries(FX.map(f => [f[0], f[2]]));
const RATIOS = [['free', R.tc('ratio', 'Free')], ['orig', t('Original')], ['1:1', '1:1'], ['4:5', '4:5'], ['3:2', '3:2'], ['16:9', '16:9']];
const blank = () => ({ adj: {}, fx: { id: 'none', amt: 100 }, g: { rot: 0, fh: false, fv: false, st: 0, crop: null }, marks: [] });
const BLANK = JSON.stringify(blank());
/* what the shader gets: your sliders plus the filter at its strength (orig: the picture as it is) */
function params(e, orig) {
  const U = new Float32Array(16), o = { U, tn: [.5, .5, .5, 0], th: [.5, .5, .5, 0], mw: LUMA };
  if (orig) return o;
  const fx = FXM[e.fx.id] || {}, a = e.fx.amt / 100;
  KEYS.forEach((k, i) => { U[i] = clamp((e.adj[k] || 0) / 100 + (fx[k] || 0) * a, -1, 1); });
  U[15] = (fx.mono || 0) * a;
  if (fx.tn) o.tn = [fx.tn[0], fx.tn[1], fx.tn[2], fx.tn[3] * a];
  if (fx.th) o.th = [fx.th[0], fx.th[1], fx.th[2], fx.th[3] * a];
  if (fx.mw) o.mw = fx.mw;
  return o;
}

/* ---------- geometry: affine matrices [a, b, c, d, e, f] (x' = a x + c y + e, y' = b x + d y + f) ---------- */
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const inv = m => { const k = m[0] * m[3] - m[1] * m[2]; return [m[3] / k, -m[1] / k, -m[2] / k, m[0] / k, (m[2] * m[5] - m[3] * m[4]) / k, (m[1] * m[4] - m[0] * m[5]) / k]; };
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleM = (k, k2 = k) => [k, 0, 0, k2, 0, 0];
const gSize = (st, e = st.e) => e.g.rot % 2 ? [st.H, st.W] : [st.W, st.H];
const coverK = (w, h, a) => { const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)); return Math.max((w * c + h * s) / w, (w * s + h * c) / h); };
/* the source's pixels to G's: a quarter turn, the flips, then the straightening (turned about the middle, enlarged so no
   corner is empty) */
function srcToG(st, e = st.e) {
  const { W, H } = st, g = e.g, [gw, gh] = gSize(st, e);
  const R4 = [[1, 0, 0, 1, 0, 0], [0, 1, -1, 0, H, 0], [-1, 0, 0, -1, W, H], [0, -1, 1, 0, 0, W]][g.rot];
  let m = R4;
  if (g.fh) m = mul([-1, 0, 0, 1, gw, 0], m);
  if (g.fv) m = mul([1, 0, 0, -1, 0, gh], m);
  if (g.st) {
    const a = g.st * Math.PI / 180, k = coverK(gw, gh, a), c = Math.cos(a) * k, s = Math.sin(a) * k;
    m = mul([c, s, -s, c, gw / 2 - c * gw / 2 + s * gh / 2, gh / 2 - s * gw / 2 - c * gh / 2], m);
  }
  return m;
}
const cropOf = (st, e = st.e) => { const [gw, gh] = gSize(st, e); return e.g.crop || { x: 0, y: 0, w: gw, h: gh }; };

/* ---------- WebGL2: one shader for the whole look ---------- */
const VS = `#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D T;uniform vec2 TS,OS,GS;uniform mat3 M,GM;uniform vec4 CR,TN,TH;uniform vec3 MW;uniform float U[16];uniform float DIM,UN;
out vec4 o;
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float hash(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
void main(){
  vec2 p=vec2(gl_FragCoord.x,OS.y-gl_FragCoord.y);
  vec2 g=(GM*vec3(p,1.)).xy;
  if(g.x<0.||g.y<0.||g.x>GS.x||g.y>GS.y){o=vec4(0.);return;}
  bool outside=g.x<CR.x||g.y<CR.y||g.x>CR.x+CR.z||g.y>CR.y+CR.w;
  if(outside&&DIM<.5){o=vec4(0.);return;}
  vec2 tp=(M*vec3(p,1.)).xy;
  vec4 s=texture(T,tp/TS);vec3 c=s.rgb;
  float ex=U[0],br=U[1],co=U[2],hi=U[3],sh=U[4],sa=U[5],vi=U[6],te=U[7],ti=U[8],hu=U[9],shp=U[10],bl=U[11],vg=U[12],gr=U[13],fa=U[14],mono=U[15];
  if(bl>0.){
    float r=bl*bl*.025*max(TS.x,TS.y)+.5,lod=max(0.,log2(r/2.5));vec3 acc=vec3(0.);
    for(int i=0;i<16;i++){float a=float(i)*2.39996,rr=r*sqrt((float(i)+.5)/16.);acc+=textureLod(T,(tp+vec2(cos(a),sin(a))*rr)/TS,lod).rgb;}
    c=acc/16.;
  }
  if(shp>0.){
    float d=max(length((M*vec3(1.,0.,0.)).xy),1.);
    vec3 n=texture(T,(tp+vec2(d,0.))/TS).rgb+texture(T,(tp-vec2(d,0.))/TS).rgb+texture(T,(tp+vec2(0.,d))/TS).rgb+texture(T,(tp-vec2(0.,d))/TS).rgb;
    c+=(c-n*.25)*shp*1.8;
  }
  c*=exp2(ex*2.);
  c*=vec3(1.+te*.2,1.+te*.02-ti*.16,1.-te*.22)*(1.+ti*.04);
  float L=luma(clamp(c,0.,1.));
  c+=vec3(sh*.3*(1.-smoothstep(0.,.62,L))+hi*.28*smoothstep(.38,1.,L));
  c=pow(max(c,0.),vec3(exp2(-br*.85)));
  c=(c-.5)*(co>=0.?1.+co*1.1:1.+co*.75)+.5;
  L=luma(c);
  c=mix(vec3(L),c,1.+sa);
  float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));
  c=mix(vec3(L),c,1.+vi*(1.-clamp(mx-mn,0.,1.))*1.3);
  if(hu!=0.){
    float a=hu*3.14159265,ca=cos(a),sn=sin(a);
    vec3 y=mat3(.299,.596,.211,.587,-.274,-.523,.114,-.322,.312)*c;
    y.yz=vec2(y.y*ca-y.z*sn,y.y*sn+y.z*ca);
    c=mat3(1.,1.,1.,.956,-.272,-1.106,.621,-.647,1.703)*y;
  }
  c=mix(c,vec3(dot(c,MW)),mono);
  L=luma(clamp(c,0.,1.));
  c+=(TN.rgb-.5)*TN.a*(1.-L)*.7+(TH.rgb-.5)*TH.a*L*.7;
  c=c*(1.-fa*.24)+fa*.12;
  vec2 q=(g-(CR.xy+CR.zw*.5))/(CR.zw*.5);float v=smoothstep(.5,1.45,length(q));
  if(vg>0.)c*=1.-vg*v*.9;else c=mix(c,vec3(1.),-vg*v*.6);
  if(gr>0.){vec2 cell=floor(g/(UN*1.1));float n=hash(cell)+hash(cell+7.31)-1.;c+=n*gr*.16*(1.-.4*L);}
  if(outside)c*=.36;
  o=vec4(clamp(c,0.,1.),s.a);
}`;
function makeGL(cv) {
  let gl = null;
  try { gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false }); } catch { gl = null; }
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; } return s; };
  const drop = () => { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return null; };  /* a context that can't be used is given back */
  const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS); if (!vs || !fs) return drop();
  const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return drop();
  const L = {}; ['T', 'TS', 'OS', 'GS', 'M', 'GM', 'CR', 'TN', 'TH', 'MW', 'U', 'DIM', 'UN'].forEach(k => { L[k] = gl.getUniformLocation(prog, k); });
  const vao = gl.createVertexArray(), tex = gl.createTexture();
  let tw = 0, th = 0, srcObj = null;
  const m3 = m => new Float32Array([m[0], m[1], 0, m[2], m[3], 0, m[4], m[5], 1]);
  return {
    cv, max: gl.getParameter(gl.MAX_TEXTURE_SIZE), maxView: Math.min(...gl.getParameter(gl.MAX_VIEWPORT_DIMS)),
    lost: () => gl.isContextLost(),
    /* the picture as a texture, with its smaller copies (smooth when zoomed out, and the blur) */
    upload(src) {
      if (srcObj === src) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      tw = src.width; th = src.height; srcObj = src;
    },
    /* o: { w, h, P (texture px to output px), GM (output px to G), crop, gs, p (params), dim, unit } */
    draw(o) {
      if (cv.width !== o.w) cv.width = o.w; if (cv.height !== o.h) cv.height = o.h;
      gl.viewport(0, 0, o.w, o.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog); gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(L.T, 0);
      gl.uniform2f(L.TS, tw, th); gl.uniform2f(L.OS, o.w, o.h); gl.uniform2f(L.GS, o.gs[0], o.gs[1]);
      gl.uniformMatrix3fv(L.M, false, m3(inv(o.P))); gl.uniformMatrix3fv(L.GM, false, m3(o.GM));
      gl.uniform4f(L.CR, o.crop.x, o.crop.y, o.crop.w, o.crop.h);
      gl.uniform4fv(L.TN, o.p.tn); gl.uniform4fv(L.TH, o.p.th); gl.uniform3fv(L.MW, o.p.mw); gl.uniform1fv(L.U, o.p.U);
      gl.uniform1f(L.DIM, o.dim ? 1 : 0); gl.uniform1f(L.UN, o.unit);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    free() { gl.deleteTexture(tex); srcObj = null; const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); },
  };
}

/* ---------- the 2D fallback: the browser's filters, then washes for what they lack (warmth, tint, vignette, grain) ---------- */
let noiseCv = null;
function draw2D(ctx, o, src) {
  const { U, tn, th } = o.p, cv = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.save();
  const vc = o.view; /* G to the output */
  const clip = (r, dim) => { ctx.beginPath(); const a = ap(vc, r.x, r.y); ctx.rect(a[0], a[1], r.w * vc[0], r.h * vc[3]); if (!dim) ctx.clip(); };
  clip(o.dim ? { x: 0, y: 0, w: o.gs[0], h: o.gs[1] } : o.crop);
  const [ex, br, co, , sh, sa, vi, , , hu, , bl, , , fa, mono] = U;
  const f = [];
  const lum = Math.pow(2, ex * 2) * (1 + br * .35 + sh * .12);
  if (Math.abs(lum - 1) > .005) f.push(`brightness(${lum.toFixed(3)})`);
  if (co) f.push(`contrast(${(1 + (co > 0 ? co * 1.1 : co * .75)).toFixed(3)})`);
  const sat = Math.max(0, (1 + sa) * (1 + vi * .5));
  if (Math.abs(sat - 1) > .005) f.push(`saturate(${sat.toFixed(3)})`);
  if (mono) f.push(`grayscale(${mono.toFixed(3)})`);
  if (hu) f.push(`hue-rotate(${(hu * 180).toFixed(1)}deg)`);
  if (bl > 0) f.push(`blur(${(bl * bl * .025 * Math.max(o.gs[0], o.gs[1]) * vc[0] * .6).toFixed(2)}px)`);
  ctx.filter = f.join(' ') || 'none';
  ctx.setTransform(...o.P); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, 0, 0);
  ctx.filter = 'none'; ctx.setTransform(1, 0, 0, 1, 0, 0);
  const wash = (color, alpha, mode) => { if (alpha <= .002) return; ctx.globalCompositeOperation = mode; ctx.globalAlpha = Math.min(1, alpha); ctx.fillStyle = color; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1; };
  const rgb = a => `rgb(${a.slice(0, 3).map(v => Math.round(v * 255)).join(',')})`;
  ctx.save(); clip(o.crop);
  wash(U[7] > 0 ? '#FF9A2E' : '#2E8BFF', Math.abs(U[7]) * .32, 'soft-light');
  wash(U[8] > 0 ? '#FF3EA5' : '#3EE07A', Math.abs(U[8]) * .25, 'soft-light');
  wash(rgb(tn), tn[3] * .5, 'soft-light'); wash(rgb(th), th[3] * .35, 'soft-light');
  wash('#808080', fa * .3, 'lighten');
  const vg = U[12];
  if (vg) {
    const a = ap(vc, o.crop.x + o.crop.w / 2, o.crop.y + o.crop.h / 2), r = Math.hypot(o.crop.w, o.crop.h) / 2 * vc[0];
    const gr = ctx.createRadialGradient(a[0], a[1], r * .35, a[0], a[1], r * 1.05);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, vg > 0 ? `rgba(0,0,0,${(vg * .85).toFixed(3)})` : `rgba(255,255,255,${(-vg * .6).toFixed(3)})`);
    ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = gr; ctx.fillRect(0, 0, cv.width, cv.height);
  }
  if (U[13] > 0) {
    if (!noiseCv) { noiseCv = document.createElement('canvas'); noiseCv.width = noiseCv.height = 256; const nc = noiseCv.getContext('2d'), id = nc.createImageData(256, 256); for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; } nc.putImageData(id, 0, 0); }
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = U[13] * .45; ctx.fillStyle = ctx.createPattern(noiseCv, 'repeat'); ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1;
  }
  ctx.restore();
  if (o.dim) { ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(0,0,0,.64)'; const a = ap(vc, o.crop.x, o.crop.y), w = o.crop.w * vc[0], h = o.crop.h * vc[3]; ctx.beginPath(); ctx.rect(0, 0, cv.width, cv.height); ctx.rect(a[0], a[1], w, h); ctx.fill('evenodd'); }
  ctx.restore(); ctx.globalCompositeOperation = 'source-over';
}

/* ---------- the marks: one path description for the screen (SVG) and the saved copy (canvas) ---------- */
const f2 = v => Math.round(v * 100) / 100;
function smoothD(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${f2(pts[0][0])} ${f2(pts[0][1])}l.01 0`;
  let d = `M${f2(pts[0][0])} ${f2(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; d += `Q${f2(a[0])} ${f2(a[1])} ${f2((a[0] + b[0]) / 2)} ${f2((a[1] + b[1]) / 2)}`; }
  const l = pts[pts.length - 1]; return d + `L${f2(l[0])} ${f2(l[1])}`;
}
/* the pen: a filled outline whose width follows the nib's angle (thin along it, full across), the speed or the
   pressure, and narrows at both ends */
function penD(m) {
  const P = m.pts, n = P.length, w0 = m.lw; if (!n) return '';
  if (n < 3) { const [x, y] = P[0], r = w0 * .45; return `M${f2(x - r)} ${f2(y)}a${f2(r)} ${f2(r)} 0 1 0 ${f2(2 * r)} 0a${f2(r)} ${f2(r)} 0 1 0 ${f2(-2 * r)} 0Z`; }
  const nib = -Math.PI / 4, ws = [];
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const across = .28 + .72 * Math.abs(Math.sin(dir - nib)), pr = P[i][2] == null ? .6 : P[i][2];
    const taper = Math.min(1, (i + 1) / 5, (n - i) / 6);
    ws.push(w0 * across * (.45 + .75 * pr) * (.25 + .75 * taper));
  }
  const sm = ws.map((_, i) => { let s = 0, k = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { s += ws[j]; k++; } return s / k; });
  const L = [], Rr = [];
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)]; let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const h = sm[i] / 2; L.push([P[i][0] - dy * h, P[i][1] + dx * h]); Rr.push([P[i][0] + dy * h, P[i][1] - dx * h]);
  }
  const side = (pts, start) => { let d = start ? `M${f2(pts[0][0])} ${f2(pts[0][1])}` : `L${f2(pts[0][0])} ${f2(pts[0][1])}`; for (let i = 1; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; d += `Q${f2(a[0])} ${f2(a[1])} ${f2((a[0] + b[0]) / 2)} ${f2((a[1] + b[1]) / 2)}`; } const l = pts[pts.length - 1]; return d + `L${f2(l[0])} ${f2(l[1])}`; };
  const e = P[n - 1], s0 = P[0], re = sm[n - 1] / 2, rs = sm[0] / 2;
  return side(L, true) + `A${f2(re)} ${f2(re)} 0 0 1 ${f2(Rr[n - 1][0])} ${f2(Rr[n - 1][1])}` + side(Rr.slice().reverse(), false) + `A${f2(rs)} ${f2(rs)} 0 0 1 ${f2(L[0][0])} ${f2(L[0][1])}Z`;
}
const starD = (x, y, w, h, pts = 5, inner = .45) => { let d = ''; for (let i = 0; i < pts * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / pts, r = i % 2 ? inner : 1; d += `${i ? 'L' : 'M'}${f2(x + w / 2 + Math.cos(a) * r * w / 2)} ${f2(y + h / 2 + (Math.sin(a) * r + .1) * h / 2 / 1.1)}`; } return d + 'Z'; };
const polyD = (x, y, w, h, k) => { let d = ''; for (let i = 0; i < k; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / k; d += `${i ? 'L' : 'M'}${f2(x + w / 2 + Math.cos(a) * w / 2)} ${f2(y + h / 2 + Math.sin(a) * h / 2)}`; } return d + 'Z'; };
/* a mark as parts: { d, stroke, fill } in G's pixels */
function parts(m) {
  const lw = m.lw;
  if (m.type === 'pen') return [{ d: penD(m), fill: m.color }];
  if (DRAW.includes(m.type)) return [{ d: smoothD(m.pts), stroke: m.color, lw, cap: m.type === 'hl' ? 'butt' : 'round' }];
  if (m.type === 'line' || m.type === 'arrow') {
    const { x1, y1, x2, y2 } = m;
    if (m.type === 'line') return [{ d: `M${f2(x1)} ${f2(y1)}L${f2(x2)} ${f2(y2)}`, stroke: m.color, lw, cap: 'round' }];
    const a = Math.atan2(y2 - y1, x2 - x1), len = Math.hypot(x2 - x1, y2 - y1), hl = Math.min(len * .6, lw * 3.2 + 8), hw = hl * .62;
    const bx = x2 - Math.cos(a) * hl * .82, by = y2 - Math.sin(a) * hl * .82;
    const p1 = [x2 - Math.cos(a) * hl - Math.sin(a) * hw, y2 - Math.sin(a) * hl + Math.cos(a) * hw], p2 = [x2 - Math.cos(a) * hl + Math.sin(a) * hw, y2 - Math.sin(a) * hl - Math.cos(a) * hw];
    return [{ d: `M${f2(x1)} ${f2(y1)}L${f2(bx)} ${f2(by)}`, stroke: m.color, lw, cap: 'round' },
      { d: `M${f2(x2)} ${f2(y2)}L${f2(p1[0])} ${f2(p1[1])}L${f2(bx)} ${f2(by)}L${f2(p2[0])} ${f2(p2[1])}Z`, fill: m.color, stroke: m.color, lw: Math.max(1, lw * .5), join: 'round' }];
  }
  if (BOXED.includes(m.type)) {
    const { x, y, w, h } = m;
    let d;
    if (m.type === 'rect') d = `M${f2(x)} ${f2(y)}h${f2(w)}v${f2(h)}h${f2(-w)}Z`;
    else if (m.type === 'round') { const r = Math.min(Math.abs(w), Math.abs(h)) * .2; d = `M${f2(x + r)} ${f2(y)}h${f2(w - 2 * r)}a${f2(r)} ${f2(r)} 0 0 1 ${f2(r)} ${f2(r)}v${f2(h - 2 * r)}a${f2(r)} ${f2(r)} 0 0 1 ${f2(-r)} ${f2(r)}h${f2(2 * r - w)}a${f2(r)} ${f2(r)} 0 0 1 ${f2(-r)} ${f2(-r)}v${f2(2 * r - h)}a${f2(r)} ${f2(r)} 0 0 1 ${f2(r)} ${f2(-r)}Z`; }
    else if (m.type === 'ellipse') { const rx = w / 2, ry = h / 2; d = `M${f2(x)} ${f2(y + ry)}a${f2(rx)} ${f2(ry)} 0 1 0 ${f2(w)} 0a${f2(rx)} ${f2(ry)} 0 1 0 ${f2(-w)} 0Z`; }
    else if (m.type === 'star') d = starD(x, y, w, h);
    else if (m.type === 'poly') d = polyD(x, y, w, h, 6);
    else d = `M${f2(x + w / 2)} ${f2(y)}L${f2(x + w)} ${f2(y + h)}L${f2(x)} ${f2(y + h)}Z`;
    return [{ d, stroke: m.color, lw, join: m.type === 'rect' ? 'miter' : 'round', fill: m.fill ? m.color : null, fo: m.fill === 1 ? .28 : 1 }];
  }
  return [];
}
/* text: lines, metrics and the box behind it */
let mctx = null;
const tfont = fs => `600 ${fs}px ${FONT}`;
function textBox(m) {
  if (!mctx) mctx = document.createElement('canvas').getContext('2d');
  mctx.font = tfont(m.fs);
  const lines = String(m.text || '').split('\n'), w = Math.max(m.fs * .4, ...lines.map(l => mctx.measureText(l).width));
  return { lines, w, h: lines.length * m.fs * 1.25 };
}
const contrastOf = c => { const n = parseInt(c.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255; return (.2126 * r + .7152 * g + .0722 * b) / 255 > .55 ? '#141A2A' : '#FFFFFF'; };
const padOf = m => [m.fs * .32, m.fs * .14];
function markSVG(m) {
  const op = m.op < 1 ? ` opacity="${m.op}"` : '', blend = '';
  if (m.type === 'text') {
    if (E && E.text && E.text.m.id === m.id) return '';
    const b = textBox(m), [px, py] = padOf(m);
    const bg = m.fill ? `<rect x="${f2(m.x - px)}" y="${f2(m.y - py)}" width="${f2(b.w + 2 * px)}" height="${f2(b.h + 2 * py)}" rx="${f2(m.fs * .22)}" fill="${contrastOf(m.color)}" fill-opacity="${m.fill === 1 ? .55 : 1}"/>` : '';
    return `<g data-id="${m.id}"${op}>${bg}<text font-family='${FONT}' font-weight="600" font-size="${f2(m.fs)}" fill="${m.color}">${b.lines.map((l, i) => `<tspan x="${f2(m.x)}" y="${f2(m.y + m.fs * (1.25 * i + 1.0))}">${esc(l) || ' '}</tspan>`).join('')}</text></g>`;
  }
  return `<g data-id="${m.id}"${op}${blend}>${parts(m).map(p => `<path d="${p.d}" fill="${p.fill || 'none'}"${p.fo && p.fo < 1 ? ` fill-opacity="${p.fo}"` : ''}${p.stroke ? ` stroke="${p.stroke}" stroke-width="${f2(p.lw)}" stroke-linecap="${p.cap || 'round'}" stroke-linejoin="${p.join || 'round'}"` : ''}/>`).join('')}</g>`;
}
function drawMark(ctx, m) {
  ctx.save(); ctx.globalAlpha = m.op;
  if (m.type === 'text') {
    const b = textBox(m), [px, py] = padOf(m);
    if (m.fill) { ctx.save(); ctx.globalAlpha = m.op * (m.fill === 1 ? .55 : 1); ctx.fillStyle = contrastOf(m.color); ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(m.x - px, m.y - py, b.w + 2 * px, b.h + 2 * py, m.fs * .22); else ctx.rect(m.x - px, m.y - py, b.w + 2 * px, b.h + 2 * py); ctx.fill(); ctx.restore(); }
    ctx.font = tfont(m.fs); ctx.fillStyle = m.color; ctx.textBaseline = 'alphabetic';
    b.lines.forEach((l, i) => ctx.fillText(l, m.x, m.y + m.fs * (1.25 * i + 1.0)));
  } else for (const p of parts(m)) {
    const path = new Path2D(p.d);
    if (p.fill) { ctx.save(); ctx.globalAlpha = m.op * (p.fo || 1); ctx.fillStyle = p.fill; ctx.fill(path); ctx.restore(); }
    if (p.stroke) { ctx.strokeStyle = p.stroke; ctx.lineWidth = p.lw; ctx.lineCap = p.cap || 'round'; ctx.lineJoin = p.join || 'round'; ctx.stroke(path); }
  }
  ctx.restore();
}
/* a mark's box in G */
function bbox(m) {
  if (m.pts) { let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity; for (const p of m.pts) { x1 = Math.min(x1, p[0]); y1 = Math.min(y1, p[1]); x2 = Math.max(x2, p[0]); y2 = Math.max(y2, p[1]); } const r = m.lw / 2; return { x: x1 - r, y: y1 - r, w: x2 - x1 + 2 * r, h: y2 - y1 + 2 * r }; }
  if (m.type === 'line' || m.type === 'arrow') { const r = m.lw; return { x: Math.min(m.x1, m.x2) - r, y: Math.min(m.y1, m.y2) - r, w: Math.abs(m.x2 - m.x1) + 2 * r, h: Math.abs(m.y2 - m.y1) + 2 * r }; }
  if (m.type === 'text') { const b = textBox(m), [px, py] = padOf(m); return { x: m.x - px, y: m.y - py, w: b.w + 2 * px, h: b.h + 2 * py }; }
  return { x: Math.min(m.x, m.x + m.w), y: Math.min(m.y, m.y + m.h), w: Math.abs(m.w), h: Math.abs(m.h) };
}
const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; const k = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0; return Math.hypot(px - ax - k * dx, py - ay - k * dy); };
function hits(m, x, y, tol) {
  if (m.pts) { const r = m.lw / 2 + tol; if (m.pts.length === 1) return Math.hypot(x - m.pts[0][0], y - m.pts[0][1]) <= r; for (let i = 1; i < m.pts.length; i++) if (segDist(x, y, m.pts[i - 1][0], m.pts[i - 1][1], m.pts[i][0], m.pts[i][1]) <= r) return true; return false; }
  if (m.type === 'line' || m.type === 'arrow') return segDist(x, y, m.x1, m.y1, m.x2, m.y2) <= m.lw / 2 + tol * 1.5;
  const b = bbox(m); return x >= b.x - tol && y >= b.y - tol && x <= b.x + b.w + tol && y <= b.y + b.h + tol;
}
/* a mark carried by a map of points (moving, resizing, a quarter turn or a flip of the picture); k scales its line */
function mapMark(m, f, k = 1) {
  const n = JSON.parse(JSON.stringify(m));
  if (m.pts) n.pts = m.pts.map(p => { const q = f(p[0], p[1]); return p.length > 2 ? [q[0], q[1], p[2]] : q; });
  else if (m.type === 'line' || m.type === 'arrow') { [n.x1, n.y1] = f(m.x1, m.y1); [n.x2, n.y2] = f(m.x2, m.y2); }
  else if (m.type === 'text') { const b = bbox(m), a = f(b.x, b.y), c = f(b.x + b.w, b.y + b.h); n.fs = m.fs * k; const [px, py] = padOf(n); n.x = Math.min(a[0], c[0]) + px; n.y = Math.min(a[1], c[1]) + py; }
  else { const a = f(m.x, m.y), c = f(m.x + m.w, m.y + m.h); n.x = Math.min(a[0], c[0]); n.y = Math.min(a[1], c[1]); n.w = Math.abs(c[0] - a[0]); n.h = Math.abs(c[1] - a[1]); }
  if (m.type !== 'text' && k !== 1) n.lw = Math.max(.5, m.lw * k);
  return n;
}

/* ---------- loading: the file's pixels (EXIF orientation applied) and a lighter copy for the screen ---------- */
const SAMPLES = new Map();   /* the preview's painted pictures: data URL -> canvas */
async function decode(d) {
  const smp = SAMPLES.get(d.url);
  if (smp) return smp;
  const blob = await (await fetch(d.url)).blob();
  const svg = /svg/.test(blob.type) || R.ext(d.name) === 'svg';
  if (!svg) { try { return await createImageBitmap(blob, { imageOrientation: 'from-image', premultiplyAlpha: 'none' }); } catch { /* the element below decodes what createImageBitmap does not */ } }
  const img = new Image(); img.src = d.url; await img.decode();
  let w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
  if (svg) { const k = Math.max(1, 2048 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k); }  /* drawings are drawn sharp */
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h); return cv;
}
async function shrink(src, max) {
  const k = max / Math.max(src.width, src.height); if (k >= 1) return src;
  const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
  try { return await createImageBitmap(src, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'none' }); }
  catch { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(src, 0, 0, w, h); return cv; }
}
function load(d) {
  if (d.ie && d.ie.full) return Promise.resolve(d.ie);
  if (d.ieLoading) return d.ieLoading;  /* Edit, Read, Edit in a hurry: one decode, not two (a 64 MP one is 256 MB) */
  return (d.ieLoading = loadNow(d).finally(() => { d.ieLoading = null; }));
}
async function loadNow(d) {
  const full = await decode(d), W = full.width, H = full.height;
  if (W * H > MAX_PX) { if (full.close) full.close(); const e = new Error('too_big'); e.mp = W * H; throw e; }
  const prev = await shrink(full, PREV);
  const st = d.ie || (d.ie = { e: blank(), undo: [], redo: [], saved: BLANK, view: null, viewKey: '' });
  Object.assign(st, { full, prev, W, H, ps: prev.width / W });
  return st;
}

/* ---------- the open editor ---------- */
let E = null;   /* { d, st, h, root, stage, cv, gl, ctx2, svg, ui, panel, z, pan, crop, sel, drag, text, cmp, raf } */
let seq = 0;
const newId = () => `k${Date.now().toString(36)}${(seq++).toString(36)}`;
const snap = () => JSON.stringify(E.st.e);
const markById = id => E && E.st.e.marks.find(m => m.id === id);
const unit = st => Math.max(...gSize(st)) / 1000;     /* the marks' sizes are thousandths of the picture's long side */
const edited = st => !!st && JSON.stringify(st.e) !== BLANK;

R.imgedit = {};
/* the bar's part for images (app.js puts it in the reader's tools; shown while editing, as Word's and the PDF's) */
R.imgedit.bar = () => `<span class="fmt-tools iefmt" data-k="image" id="ieBar">
    <button class="tb ft" data-iet="tool:select" title="${TIP.select}" aria-label="${TIP.select}">${ICO.select}</button>
    <span class="ie-grp">${DRAW.map(k => `<button class="tb ft" data-iet="tool:${k}" title="${TIP[k]}" aria-label="${TIP[k]}">${ICO[k]}</button>`).join('')}</span>
    <button class="tb ft ie-shp" data-iet="tool:shape" title="${TIP.shape}" aria-label="${TIP.shape}"><span class="ie-shp-i">${ICO[pref.shape]}</span>${ICO.caret}</button>
    <button class="tb ft" data-iet="tool:text" title="${TIP.text}" aria-label="${TIP.text}">${ICO.text}</button>
    <button class="tb ft" data-iet="tool:erase" title="${TIP.erase}" aria-label="${TIP.erase}">${ICO.erase}</button>
    <span class="dt-sep ie-sep ie-sty"></span><span class="wcols ie-cols ie-sty"></span>
    <select class="wsel ie-size ie-sty" data-iesel="size" title="${t('Size ([ and ])')}" aria-label="${t('Size')}"></select>
    <select class="wsel ie-op ie-sty" data-iesel="op" title="${t('Opacity')}" aria-label="${t('Opacity')}"></select>
    <button class="tb ft ie-fill ie-sty" data-iet="fill"></button>
    <span class="dt-sep ie-sep"></span>
    <button class="tb ft" data-iet="undo" title="${t('Undo (Ctrl Z)')}" aria-label="${t('Undo')}">${ICO.undo}</button>
    <button class="tb ft" data-iet="redo" title="${t('Redo (Ctrl Shift Z)')}" aria-label="${t('Redo')}">${ICO.redo}</button>
    <button class="tb ft" data-iet="compare" title="${t('Hold to see the original (\\)')}" aria-label="${t('Hold to see the original')}">${ICO.compare}</button>
    <button class="tb ft" data-iet="panel" title="${t('Adjustments panel')}" aria-label="${t('Adjustments panel')}">${ICO.panel}</button></span>`;

function paintBar() {
  const bar = document.getElementById('ieBar'); if (!bar || !E) return;
  const tool = pref.tool, sel = E.sel && markById(E.sel), kind = sel ? fam(sel.type) : tool === 'shape' ? 'shape' : tool;
  bar.querySelectorAll('[data-iet^="tool:"]').forEach(b => { const on = b.dataset.iet === `tool:${tool}`; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  bar.querySelector('.ie-shp-i').innerHTML = ICO[sel && SHAPES.includes(sel.type) ? sel.type : pref.shape];
  const styled = !E.crop && (DRAW.includes(kind) || kind === 'shape' || kind === 'text');
  bar.querySelectorAll('.ie-sty').forEach(el => { el.hidden = !styled; });
  if (!styled) { paintUndo(); return; }
  const hl = kind === 'hl', cur = sel ? sel.color : hl ? pref.hl : pref.ink, list = hl ? HLC : INK;
  bar.querySelector('.ie-cols').innerHTML = list.map(c => `<button class="wcol${c === cur ? ' on' : ''}" data-iet="color:${c}" style="--s:${c}" title="${t('Color {value}', { value: c })}" aria-label="${t('Color {value}', { value: c })}"></button>`).join('')
    + `<label class="wcol ie-cc${list.includes(cur) ? '' : ' on'}" title="${t('Another color')}" style="--s:${cur}"><input type="color" value="${cur}" data-iesel="color" aria-label="${t('Another color')}"></label>`;
  const size = bar.querySelector('.ie-size'), u = unit(E.st);
  const v = sel ? Math.round((sel.type === 'text' ? sel.fs : sel.lw) / u) : pref.size[kind], sizes = SIZES[kind === 'text' ? 'text' : 'line'];
  const opts = sizes.includes(v) ? sizes : [...sizes, v].sort((a, b) => a - b);
  size.innerHTML = opts.map(n => `<option value="${n}"${n === v ? ' selected' : ''}>${R.num(n)}</option>`).join('');
  const op = bar.querySelector('.ie-op'), ov = sel ? Math.round(sel.op * 100) : pref.op[kind], oopts = OPS.includes(ov) ? OPS : [...OPS, ov].sort((a, b) => b - a);
  op.innerHTML = oopts.map(n => `<option value="${n}"${n === ov ? ' selected' : ''}>${R.num(n)} %</option>`).join('');
  const fb = bar.querySelector('.ie-fill'), canFill = kind === 'text' || (kind === 'shape' && (sel ? BOXED.includes(sel.type) : BOXED.includes(pref.shape)));
  fb.hidden = !canFill;
  const fv = sel && sel.fill != null ? sel.fill : pref.fill, fl = [t('No fill'), t('Soft fill'), t('Solid fill')][fv];
  fb.innerHTML = ICO[`fill${fv}`]; fb.title = kind === 'text' ? [t('No background'), t('Soft background'), t('Solid background')][fv] : fl; fb.setAttribute('aria-label', fb.title);
  paintUndo();
}
function paintUndo() {
  const bar = document.getElementById('ieBar'); if (!bar || !E) return;
  /* nothing to undo (or redo): faded, and said so to a screen reader (a press still answers that it is unavailable) */
  for (const [k, n] of [['undo', E.st.undo.length], ['redo', E.st.redo.length]]) { const b = bar.querySelector(`[data-iet=${k}]`); b.classList.toggle('off', !n); b.setAttribute('aria-disabled', String(!n)); }
  { const pb = bar.querySelector('[data-iet=panel]'); pb.classList.toggle('on', pref.panel); pb.setAttribute('aria-pressed', String(pref.panel)); }
}

/* ---------- mounting the editor over the reader ---------- */
function mount(d, st, h) {
  const read = h.read, root = document.createElement('div');
  root.className = 'ie'; root.dataset.tool = pref.tool;
  root.innerHTML = `<div class="ie-stage" tabindex="-1"><div class="ie-bg"></div><canvas class="ie-cv"></canvas><div class="ie-frame"><svg class="ie-svg" xmlns="http://www.w3.org/2000/svg"></svg></div><div class="ie-ui"></div>
      <div class="ie-zoom"><button class="ie-zb" data-iez="fit" title="${t('Fit to window (Ctrl 0)')}"></button></div><div class="ie-cmp">${t('Original')}</div></div>
    <aside class="ie-panel" aria-label="${t('Adjustments')}">${panelHTML()}</aside>`;
  read.appendChild(root);
  const stage = root.querySelector('.ie-stage'), cv = root.querySelector('.ie-cv');
  E = { d, st, h, root, stage, cv, svg: root.querySelector('.ie-svg'), frame: root.querySelector('.ie-frame'), bg: root.querySelector('.ie-bg'), ui: root.querySelector('.ie-ui'), panel: root.querySelector('.ie-panel'),
    z: 1, pan: [0, 0], crop: pref.tab === 'crop', sel: null, drag: null, text: null, cmp: false, raf: 0, gl: null, ctx2: null, hover: null };
  E.gl = R.load('sr.ie2d', false) ? null : makeGL(cv);
  if (E.gl) { try { E.gl.upload(st.prev); } catch { E.gl = null; } }
  if (!E.gl) { const c2 = document.createElement('canvas'); c2.className = 'ie-cv'; cv.replaceWith(c2); E.cv = c2; E.ctx2 = c2.getContext('2d'); }
  else cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!E || E.cv !== cv) return; const c2 = document.createElement('canvas'); c2.className = 'ie-cv'; cv.replaceWith(c2); E.cv = c2; E.gl = null; E.ctx2 = c2.getContext('2d'); paint(); });
  root.classList.toggle('no-panel', !pref.panel);
  document.body.classList.add('ie-on');
  E.ro = new ResizeObserver(() => { layout(); paint(); paintUI(); }); E.ro.observe(stage);
  stage.addEventListener('pointerdown', onDown); stage.addEventListener('pointermove', onMove); stage.addEventListener('pointerup', onUp); stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('pointerleave', () => { if (E && !E.drag) { E.hover = null; paintCursor(); } });
  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('dblclick', onDbl);
  root.querySelector('.ie-panel').addEventListener('input', onPanelInput);
  root.querySelector('.ie-panel').addEventListener('change', onPanelChange);
  root.querySelector('.ie-panel').addEventListener('click', onPanelClick);
  root.querySelector('.ie-panel').addEventListener('dblclick', onPanelDbl);
  root.querySelector('.ie-panel').addEventListener('pointerdown', e => { const r = e.target.closest('input[type=range][data-adj], input[type=range][data-fxamt], input[type=range][data-st]'); if (r && E && !E.slide) { E.slide = snap(); r.addEventListener('pointerup', () => setTimeout(() => { if (E && E.slide && !E.slid) E.slide = null; E && (E.slid = false); }, 0), { once: true }); } });  /* a press that moves nothing leaves no snapshot behind */
  root.querySelector('.ie-zb').addEventListener('click', () => { zoomTo(1); R.sound('focus_move'); });
  layout(); paintPanel(); paint(); paintMarks(); paintUI(); paintBar();
  R.anim(root.querySelector('.ie-panel'), [{ opacity: 0, transform: 'translate3d(14px,0,0)' }, { opacity: 1, transform: 'none' }], { d: 460, e: R.EASE.spring, clear: true });
  R.anim(stage, [{ opacity: 0 }, { opacity: 1 }], { d: 260, e: R.EASE.out, clear: true });
  if (pref.tab === 'filters') thumbsSoon();
}
R.imgedit.unmount = () => {
  if (!E) return;
  /* an arrow nudge still settling counts now: it is a change (the document is told so) and a step to undo */
  finishText(); flushNudge(); closeFly();
  const e = E; E = null;
  if (e.ro) e.ro.disconnect();
  cancelAnimationFrame(e.raf);
  if (e.gl) e.gl.free();
  e.root.remove();
  document.body.classList.remove('ie-on');
  if (thumbR) { thumbR.free(); thumbR = null; }
  if (thumbSrc) { const im = thumbSrc.img; if (im !== thumbSrc.st.prev && im.close) im.close(); thumbSrc = null; }
};
/* Read / Edit (app.js's mode switch). h: { read (the reader's area), body, change(dirty), back() (to reading), redraw() } */
R.imgedit.mode = async (d, edit, h) => {
  if (!edit) {
    const st = d.ie; R.imgedit.unmount();
    if (st && st.full) { await makeView(d); h.redraw(); }
    return;
  }
  if (E && E.d === d) return;
  R.imgedit.unmount();
  /* a picture too large to edit is refused before it is decoded (its size is known from the one on screen) */
  const img = h.body.querySelector('.imgv img');
  if (img && img.naturalWidth * img.naturalHeight > MAX_PX && !(d.ie && d.ie.full)) { tooBig(img.naturalWidth * img.naturalHeight); h.back(); return; }
  h.read.classList.add('ie-wait');
  let st;
  try { st = await load(d); }
  catch (e) { h.read.classList.remove('ie-wait'); if (!h.editing()) return;   /* closed or back to reading meanwhile: nothing to say */
    if (e && e.message === 'too_big') tooBig(e.mp); else R.toast(t("Couldn't open the image for editing"), { sub: String(e && e.message || e), sound: 'error' }); h.back(); return; }
  h.read.classList.remove('ie-wait');
  if (!h.editing() || E) return;   /* back to reading (or another document) while it was decoded */
  mount(d, st, h);
  if (!R.load('sr.imgEditTip', false)) { R.save('sr.imgEditTip', true); R.toast(t('Editing the image'), { sub: t("Draw, write, adjust the light and color, add a filter, crop or rotate. Saving makes a new copy: the original isn't touched."), sound: false }); }
};
const tooBig = px => R.toast(t('This image is too large to edit'), { sub: t('StellarVisor edits images up to 64 megapixels; this one has {n}.', { n: R.num(px / 1e6, 0) }), sound: 'unavailable' });
R.imgedit.edited = d => edited(d && d.ie);
R.imgedit.free = d => { const st = d && d.ie; if (!st) return; if (E && E.st === st) R.imgedit.unmount(); if (st.full && st.full.close) st.full.close(); if (st.prev && st.prev !== st.full && st.prev.close) st.prev.close(); if (st.view) URL.revokeObjectURL(st.view); d.ie = null; };
R.imgedit.saved = d => { if (d.ie) d.ie.saved = JSON.stringify(d.ie.e); if (E && E.d === d) E.h.change(false); };
R.imgedit.view = d => (d.ie && edited(d.ie) && d.ie.view) || null;

/* the edited picture for reading: drawn once when you go back to reading (full size up to 16 MP) */
async function makeView(d) {
  const st = d.ie; if (!st) return;
  const key = JSON.stringify(st.e);
  if (key === BLANK) { if (st.view) URL.revokeObjectURL(st.view); st.view = null; st.viewKey = ''; return; }
  if (st.view && st.viewKey === key) return;
  const c = cropOf(st), k = Math.min(1, Math.sqrt(16e6 / (c.w * c.h)));
  try {
    const cv = await render(st, Math.max(1, Math.round(c.w * k)), Math.max(1, Math.round(c.h * k)), st.prev.width < st.W * k * .98 ? 'full' : 'prev');
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/webp', .94));
    cv.width = cv.height = 0;   /* its pixels (up to 64 MB) let go now, not whenever the collector comes by */
    if (st.view) URL.revokeObjectURL(st.view);
    st.view = URL.createObjectURL(blob); st.viewKey = key;
  } catch (e) { console.warn(e); }
}

/* ---------- the view: fitted to the stage, zoom and pan ---------- */
const focusOn = () => document.body.classList.contains('focus');
function region() { return E.crop ? (() => { const [gw, gh] = gSize(E.st); return { x: 0, y: 0, w: gw, h: gh }; })() : cropOf(E.st); }
function layout() {
  const r = region(), W = E.stage.clientWidth, H = E.stage.clientHeight; if (!W || !H) return;
  const pad = W < 700 ? 18 : 36, fit = Math.min(1, (W - 2 * pad) / r.w, (H - 2 * pad) / r.h);
  const s = fit * E.z;
  E.v = { s, fit, r, W, H, ox: (W - r.w * s) / 2 + E.pan[0] - r.x * s, oy: (H - r.h * s) / 2 + E.pan[1] - r.y * s };
  const box = { left: `${E.v.ox + r.x * s}px`, top: `${E.v.oy + r.y * s}px`, width: `${r.w * s}px`, height: `${r.h * s}px` };
  Object.assign(E.frame.style, box); Object.assign(E.bg.style, box);
  E.svg.setAttribute('viewBox', `${r.x} ${r.y} ${r.w} ${r.h}`);
  E.root.querySelector('.ie-zb').textContent = `${R.num(Math.round(s * 100))} %`;
  E.root.querySelector('.ie-zoom').classList.toggle('zoomed', Math.abs(E.z - 1) > .01);
}
const toG = (cx, cy) => { const b = E.stage.getBoundingClientRect(); return [(cx - b.left - E.v.ox) / E.v.s, (cy - b.top - E.v.oy) / E.v.s]; };
const toS = (x, y) => [E.v.ox + x * E.v.s, E.v.oy + y * E.v.s];
function zoomTo(z, cx, cy) {
  z = clamp(z, .25, 40 / E.v.fit); const v = E.v;
  if (cx == null) { if (z === 1) E.pan = [0, 0]; else { const k = z / E.z; E.pan = [E.pan[0] * k, E.pan[1] * k]; } }
  else {
    /* the point under the pointer stays under it */
    const gx = (cx - v.ox) / v.s, gy = (cy - v.oy) / v.s, s = v.fit * z, r = v.r;
    E.pan = [cx - (v.W - r.w * s) / 2 + r.x * s - gx * s, cy - (v.H - r.h * s) / 2 + r.y * s - gy * s];
  }
  if (Math.abs(z - 1) < .02 && cx != null) { z = 1; E.pan = [0, 0]; }
  E.z = z; layout(); paint(); paintUI();   /* the marks are in G's pixels, under the frame's viewBox: nothing to rewrite */
}
function onWheel(e) {
  if (!E) return; e.preventDefault();
  const b = E.stage.getBoundingClientRect(), dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  if (e.shiftKey && !e.ctrlKey) { E.pan[0] -= dy; layout(); paint(); paintUI(); return; }
  zoomTo(E.z * Math.exp(-dy * (e.ctrlKey ? .01 : .0018)), e.clientX - b.left, e.clientY - b.top);
}

/* ---------- drawing the picture ---------- */
function paint() { if (!E || E.raf) return; E.raf = requestAnimationFrame(() => { if (!E) return; E.raf = 0; paintNow(); }); }
function paintNow() {
  const st = E.st, v = E.v; if (!v) return;
  const dpr = window.devicePixelRatio || 1, w = Math.max(1, Math.round(v.W * dpr)), h = Math.max(1, Math.round(v.H * dpr));
  const view = [v.s * dpr, 0, 0, v.s * dpr, v.ox * dpr, v.oy * dpr];
  const o = { w, h, view, P: mul(view, mul(srcToG(st), scaleM(1 / st.ps))), GM: inv(view), crop: cropOf(st), gs: gSize(st), p: params(st.e, E.cmp), dim: E.crop, unit: unit(st) };
  if (E.gl && !E.gl.lost()) E.gl.draw(o);
  else { if (E.cv.width !== w) E.cv.width = w; if (E.cv.height !== h) E.cv.height = h; draw2D(E.ctx2, o, st.prev); }
  E.root.classList.toggle('cmp', E.cmp);
}
/* the picture (and the marks) at any size, off screen: the saved copy, the view for reading */
async function render(st, outW, outH, srcKind, o = {}) {
  const c = cropOf(st), k = outW / c.w;
  let src = srcKind === 'full' ? st.full : st.prev, sk = srcKind === 'full' ? 1 : st.ps;
  const out = document.createElement('canvas'); out.width = outW; out.height = outH;
  const ctx = out.getContext('2d');
  if (o.white) { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, outW, outH); }
  const p = params(st.e), gs = gSize(st), un = unit(st);
  const tcv = document.createElement('canvas'), gl = R.load('sr.ie2d', false) ? null : makeGL(tcv);
  let own = null;   /* a smaller copy made here for this PC's graphics: closed when done */
  try {
    if (gl && Math.max(src.width, src.height) > gl.max) { const sm = await shrink(src, gl.max); sk *= sm.width / src.width; if (sm !== src) own = sm; src = sm; o.shrunk = true; }
    const T = Math.min(TILE, gl ? gl.maxView : TILE);
    if (gl) gl.upload(src);
    const tmp = gl ? null : document.createElement('canvas'), tctx = tmp && tmp.getContext('2d');
    for (let ty = 0; ty < outH; ty += T) for (let tx = 0; tx < outW; tx += T) {
      const tw = Math.min(T, outW - tx), th = Math.min(T, outH - ty);
      const view = [k, 0, 0, k, -c.x * k - tx, -c.y * k - ty];
      const d = { w: tw, h: th, view, P: mul(view, mul(srcToG(st), scaleM(1 / sk))), GM: inv(view), crop: c, gs, p, dim: false, unit: un };
      if (gl) { gl.draw(d); ctx.drawImage(tcv, 0, 0, tw, th, tx, ty, tw, th); }
      else { tmp.width = tw; tmp.height = th; draw2D(tctx, d, src); ctx.drawImage(tmp, tx, ty); }
    }
    if (tmp) tmp.width = tmp.height = 0;
  } finally { if (gl) gl.free(); tcv.width = tcv.height = 0; if (own && own.close) own.close(); }
  ctx.setTransform(k, 0, 0, k, -c.x * k, -c.y * k);
  for (const m of st.e.marks) drawMark(ctx, m);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}

/* ---------- the marks on screen ---------- */
/* each mark's SVG is written once and kept until the mark changes (a pen stroke of a few hundred points takes
   milliseconds to write): what it is drawn from, its fields and its points (moved or resized marks get new points) */
const svgOf = new WeakMap();
const sigOf = m => `${m.type}|${m.color}|${m.op}|${m.lw}|${m.fill}|${m.x}|${m.y}|${m.w}|${m.h}|${m.x1}|${m.y1}|${m.x2}|${m.y2}|${m.fs}|${m.text}|${m.id}`;
function markSVGc(m) {
  if (m.type === 'text' && E && E.text && E.text.m.id === m.id) return '';   /* the one being typed is not drawn */
  const k = sigOf(m), c = svgOf.get(m);
  if (c && c.k === k && c.pts === m.pts) return c.h;
  const h = markSVG(m); svgOf.set(m, { k, pts: m.pts, h }); return h;
}
function paintMarks() {
  if (!E) return;
  E.svg.innerHTML = E.cmp ? '' : E.st.e.marks.map(markSVGc).join('') + (E.live ? markSVG(E.live) : '');
}
/* one mark drawn again in place (a drag moves one mark: the others stay as they are) */
function paintOne(m) {
  if (!E) return;
  const g = !E.cmp && m && E.svg.querySelector(`[data-id="${m.id}"]`), html = g && markSVGc(m);
  if (!html) { paintMarks(); return; }
  const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'g'); tmp.innerHTML = html; g.replaceWith(tmp.firstChild);
}
function paintLive() {
  if (!E || !E.live) return;
  let g = E.svg.querySelector('[data-id="live"]');
  const html = markSVG(Object.assign({}, E.live, { id: 'live' }));
  if (!g) { E.svg.insertAdjacentHTML('beforeend', html); return; }
  const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'g'); tmp.innerHTML = html; g.replaceWith(tmp.firstChild);
}
/* selection, crop box, cursor: screen-space bits over the picture */
function paintUI() {
  if (!E) return;
  const ui = E.ui, v = E.v; if (!v) return;
  let html = '';
  if (E.crop) {
    const c = cropOf(E.st), [x, y] = toS(c.x, c.y), w = c.w * v.s, h = c.h * v.s;
    const locked = pref.ratio !== 'free';
    html += `<div class="ie-cropbox${E.drag && E.drag.kind === 'crop' ? ' live' : ''}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><i class="g1"></i><i class="g2"></i><i class="g3"></i><i class="g4"></i>
      ${['nw', 'ne', 'sw', 'se', ...(locked ? [] : ['n', 's', 'e', 'w'])].map(k => `<b class="ie-h ${k}" data-ch="${k}"></b>`).join('')}<span class="ie-dim">${R.num(Math.round(c.w))} × ${R.num(Math.round(c.h))}</span></div>`;
  } else if (E.sel && !E.cmp) {
    const m = markById(E.sel);
    if (m && !(E.text && E.text.m.id === m.id)) {
      if (m.type === 'line' || m.type === 'arrow') {
        const a = toS(m.x1, m.y1), b = toS(m.x2, m.y2);
        html += `<b class="ie-h pt" data-h="p1" style="left:${a[0]}px;top:${a[1]}px"></b><b class="ie-h pt" data-h="p2" style="left:${b[0]}px;top:${b[1]}px"></b>`;
        const mx = Math.max(a[0], b[0]), my = Math.min(a[1], b[1]);
        html += `<button class="ie-del" data-iedel style="left:${mx + 14}px;top:${my - 14}px" title="${t('Delete (Del)')}" aria-label="${t('Delete')}">${ICO.del}</button>`;
      } else {
        const b = bbox(m), [x, y] = toS(b.x, b.y), w = b.w * v.s, h = b.h * v.s;
        const hs = m.type === 'text' || m.pts ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'];
        html += `<div class="ie-selbox" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">${hs.map(k => `<b class="ie-h ${k}" data-h="${k}"></b>`).join('')}
          <button class="ie-del" data-iedel title="${t('Delete (Del)')}" aria-label="${t('Delete')}">${ICO.del}</button></div>`;
      }
    }
  }
  /* the text being typed is kept (it has the focus) */
  const keepTx = E.text && E.text.el;
  [...ui.children].forEach(c => { if (c !== keepTx && c !== E.cursorEl) c.remove(); });
  ui.insertAdjacentHTML('afterbegin', html);
  if (keepTx) placeText();
  paintCursor();
}
/* the brush: a ring the size of the line under the pointer */
function paintCursor() {
  if (!E) return;
  const tool = pref.tool, on = E.hover && !E.crop && !E.cmp && (DRAW.includes(tool) || tool === 'erase') && (!E.drag || E.drag.kind === 'stroke' || E.drag.kind === 'erase');
  if (!E.cursorEl) { E.cursorEl = document.createElement('i'); E.cursorEl.className = 'ie-ring'; E.ui.appendChild(E.cursorEl); }
  if (!E.cursorEl.isConnected) E.ui.appendChild(E.cursorEl);
  E.cursorEl.hidden = !on; if (!on) return;
  const d = tool === 'erase' ? 22 : Math.max(4, pref.size[tool] * unit(E.st) * E.v.s);
  Object.assign(E.cursorEl.style, { left: `${E.hover[0]}px`, top: `${E.hover[1]}px`, width: `${d}px`, height: `${d}px` });
  E.cursorEl.classList.toggle('er', tool === 'erase');
}

/* ---------- undo ----------
   Each step keeps the state before it as JSON: at most 120 steps, and about 32 MB of them (a picture covered in long pen
   strokes makes snapshots of a megabyte or more); past either, the oldest steps go first, the last one always stays. */
const UNDO_STEPS = 120, UNDO_CHARS = 32 * 1048576;
function trimUndo(st) {
  let n = 0; for (const s of st.undo) n += s.length;
  while (st.undo.length > 1 && (st.undo.length > UNDO_STEPS || n > UNDO_CHARS)) n -= st.undo.shift().length;
}
function commit(before) {
  const st = E.st, now = snap(); if (before === now) return;   /* the state written once per change, and used twice */
  st.undo.push(before); st.redo.length = 0; trimUndo(st);
  changed(now);
}
/* now: the state as JSON, when the caller has it already */
function changed(now) { if (!E) return; E.h.change((now ?? snap()) !== E.st.saved); paintUndo(); if (pref.tab === 'filters') thumbsSoon(); }
function restore(s) {
  const st = E.st, g0 = JSON.stringify(st.e.g); st.e = JSON.parse(s); E.sel = null;
  if (JSON.stringify(st.e.g) !== g0) { E.z = 1; E.pan = [0, 0]; }
  layout(); paint(); paintMarks(); paintUI(); paintBar(); paintPanel(); changed(s);
}
const flushNudge = () => { if (E && E.nudge) { clearTimeout(E.nudgeT); const b = E.nudge; E.nudge = null; commit(b); } };  /* an arrow nudge still settling counts first */
function undo() { finishText(); flushNudge(); const st = E.st, prev = st.undo.pop(); if (prev == null) { R.sound('unavailable'); return; } st.redo.push(snap()); restore(prev); R.sound('undo'); }
function redo() { finishText(); flushNudge(); const st = E.st, next = st.redo.pop(); if (next == null) { R.sound('unavailable'); return; } st.undo.push(snap()); restore(next); R.sound('undo'); }

/* ---------- tools ---------- */
function setTool(k, quiet) {
  finishText(); closeFly();
  if (E && E.crop) setTab('adjust', true);
  pref.tool = k;
  if (E) { if (k !== 'select' && k !== 'shape' && k !== 'text') E.sel = null; E.root.dataset.tool = k; paintUI(); }
  paintBar(); if (!quiet) R.sound('tab_switch');
}
function setShape(k) { pref.shape = k; keepPref(); setTool('shape', true); R.sound('tab_switch'); }
const curFam = () => { const m = E && E.sel && markById(E.sel); return m ? fam(m.type) : pref.tool; };
function setColor(c) {
  const m = E && E.sel && markById(E.sel);
  if (m) { const before = snap(); m.color = c; if (m.type === 'hl') pref.hl = c; else pref.ink = c; paintMarks(); commit(before); }
  else if (pref.tool === 'hl') pref.hl = c; else pref.ink = c;
  if (E && E.text) { E.text.m.color = c; E.text.el.style.color = c; }
  keepPref(); paintBar();
}
function setSize(n) {
  const m = E && E.sel && markById(E.sel), k = curFam(); if (!pref.size[k] && !m) return;
  if (k in pref.size) pref.size[k] = n;
  if (m) { const before = snap(), u = unit(E.st); if (m.type === 'text') m.fs = n * u; else m.lw = n * u; paintMarks(); paintUI(); commit(before); }
  if (E && E.text) placeText();
  keepPref(); paintBar(); paintCursor();
}
function stepSize(dir) {
  const k = curFam(); if (!(k in pref.size)) return;
  const m = E.sel && markById(E.sel), u = unit(E.st), cur = m ? Math.round((m.type === 'text' ? m.fs : m.lw) / u) : pref.size[k], list = SIZES[k === 'text' ? 'text' : 'line'];
  const i = list.findIndex(v => v >= cur), j = clamp((i < 0 ? list.length : i) + (dir > 0 ? (list[i] === cur ? 1 : 0) : -1), 0, list.length - 1);
  setSize(list[j]); R.sound('focus_move');
}
function setOp(n) {
  const m = E && E.sel && markById(E.sel), k = curFam();
  if (k in pref.op) pref.op[k] = n;
  if (m) { const before = snap(); m.op = n / 100; paintMarks(); commit(before); }
  keepPref(); paintBar();
}
function cycleFill() {
  const m = E && E.sel && markById(E.sel), v = ((m && m.fill != null ? m.fill : pref.fill) + 1) % 3;
  pref.fill = v;
  if (m && (BOXED.includes(m.type) || m.type === 'text')) { const before = snap(); m.fill = v; paintMarks(); paintUI(); commit(before); }
  keepPref(); paintBar(); R.sound('click');
}
function select(id) { if (E.sel === id) return; E.sel = id; paintUI(); paintBar(); }
function remove(id) {
  const st = E.st, i = st.e.marks.findIndex(m => m.id === id); if (i < 0) return;
  const before = snap(); st.e.marks.splice(i, 1); E.sel = null; paintMarks(); paintUI(); paintBar(); commit(before); R.sound('delete');
}
/* the shapes' menu: under the bar's button */
let fly = null;
function openFly(btn) {
  closeFly();
  fly = document.createElement('div'); fly.className = 'ie-fly'; fly.setAttribute('role', 'menu');
  fly.innerHTML = SHAPES.map(k => `<button class="tb ft${k === pref.shape ? ' on' : ''}" data-ieshape="${k}" role="menuitem" title="${SHAPE_N[k]}" aria-label="${SHAPE_N[k]}">${ICO[k]}</button>`).join('');
  document.body.appendChild(fly);
  const b = btn.getBoundingClientRect(), w = fly.offsetWidth;
  fly.style.left = `${clamp(b.left + b.width / 2 - w / 2, 8, innerWidth - w - 8)}px`; fly.style.top = `${b.bottom + 8}px`;
  R.anim(fly, [{ opacity: 0, transform: 'translate3d(0,-6px,0) scale(.96)' }, { opacity: 1, transform: 'none' }], { d: 300, e: R.EASE.spring, clear: true });
  R.sound('dropdown');
}
function closeFly() { if (fly) { fly.remove(); fly = null; } }
addEventListener('resize', closeFly);   /* placed under its button: a window that changes size would leave it adrift */

/* ---------- the pointer on the picture ---------- */
const tolG = () => 7 / E.v.s;
function hitAt(x, y) { const ms = E.st.e.marks; for (let i = ms.length - 1; i >= 0; i--) if (hits(ms[i], x, y, tolG())) return ms[i]; return null; }
function onDown(e) {
  if (!E || E.cmp) return;
  if (e.target.closest('.ie-tx, .ie-zoom')) return;
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
  closeFly();
  const b = E.stage.getBoundingClientRect(), sx = e.clientX - b.left, sy = e.clientY - b.top, [x, y] = toG(e.clientX, e.clientY);
  if (E.text) { finishText(); if (pref.tool === 'text') return; }
  E.stage.setPointerCapture(e.pointerId); e.preventDefault(); E.stage.focus({ preventScroll: true });
  if (e.button === 1 || E.space) { E.drag = { kind: 'pan', sx, sy, pan: E.pan.slice() }; E.root.classList.add('panning'); return; }
  if (E.crop) return cropDown(e, sx, sy, x, y);
  if (e.target.closest('[data-iedel]')) { if (E.sel) remove(E.sel); return; }
  const h = e.target.closest('[data-h]');
  if (h && E.sel) { const m = markById(E.sel); E.drag = { kind: 'resize', h: h.dataset.h, m0: JSON.parse(JSON.stringify(m)), b0: bbox(m), before: snap() }; return; }
  const tool = pref.tool;
  if (tool === 'select' || ((tool === 'shape' || tool === 'text') && E.sel)) {
    const m = hitAt(x, y);
    if (m && (tool === 'select' || m.id === E.sel)) { select(m.id); E.drag = { kind: 'move', x, y, m0: JSON.parse(JSON.stringify(m)), before: snap(), moved: false }; return; }
    if (tool === 'select') { select(null); if (E.z > 1.01) E.drag = { kind: 'pan', sx, sy, pan: E.pan.slice(), soft: true }; return; }
  }
  if (tool === 'erase') { E.drag = { kind: 'erase', before: snap(), n: 0 }; eraseAt(x, y); return; }
  if (tool === 'text') { const m = hitAt(x, y); if (m && m.type === 'text') { select(m.id); editText(m); } else newText(x, y); return; }
  const u = unit(E.st);
  if (DRAW.includes(tool)) {
    E.sel = null; paintUI();
    E.live = { id: 'live', type: tool, color: tool === 'hl' ? pref.hl : pref.ink, op: pref.op[tool] / 100, lw: pref.size[tool] * u, pts: [[x, y, e.pointerType === 'pen' && e.pressure ? e.pressure : .6]] };
    E.drag = { kind: 'stroke', x0: x, y0: y, t: performance.now(), last: [x, y], sp: .6 }; paintLive(); return;
  }
  if (tool === 'shape') {
    E.sel = null; paintUI();
    const s = pref.shape, base = { id: 'live', type: s, color: pref.ink, op: pref.op.shape / 100, lw: pref.size.shape * u };
    E.live = s === 'line' || s === 'arrow' ? Object.assign(base, { x1: x, y1: y, x2: x, y2: y }) : Object.assign(base, { x, y, w: 0, h: 0, fill: pref.fill });
    E.drag = { kind: 'shape', x0: x, y0: y, sx, sy }; paintLive();
  }
}
function onMove(e) {
  if (!E) return;
  const b = E.stage.getBoundingClientRect(), sx = e.clientX - b.left, sy = e.clientY - b.top;
  E.hover = [sx, sy];
  const dr = E.drag; if (!dr) { paintCursor(); return; }
  const [x, y] = toG(e.clientX, e.clientY);
  if (dr.kind === 'pan') { if (dr.soft && Math.hypot(sx - dr.sx, sy - dr.sy) < 3 && !dr.go) return; dr.go = true; E.pan = [dr.pan[0] + sx - dr.sx, dr.pan[1] + sy - dr.sy]; layout(); paint(); paintUI(); return; }
  if (dr.kind === 'crop') return cropMove(e, x, y);
  if (dr.kind === 'stroke') {
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e], L = E.live, min = .9 / E.v.s;
    for (const ev of evs.length ? evs : [e]) {
      let [gx, gy] = toG(ev.clientX, ev.clientY);
      if (e.shiftKey) { /* a straight line from where it started */ L.pts = [L.pts[0]]; }
      const l = L.pts[L.pts.length - 1], dist = Math.hypot(gx - l[0], gy - l[1]); if (dist < min) continue;
      /* a light smoothing of the hand (more for the pencil's thin line) */
      if (!e.shiftKey && L.pts.length > 1) { const k = L.type === 'pen' ? .45 : .35; gx = l[0] + (gx - l[0]) * (1 - k); gy = l[1] + (gy - l[1]) * (1 - k); }
      const now = ev.timeStamp || performance.now(), v = dist * E.v.s / Math.max(1, now - (dr.t || now)); dr.t = now;
      dr.sp = dr.sp * .75 + clamp(1.15 - v * .32, .15, 1) * .25;
      L.pts.push([gx, gy, ev.pointerType === 'pen' && ev.pressure ? ev.pressure : dr.sp]);
    }
    paintLive(); paintCursor(); return;
  }
  if (dr.kind === 'shape') {
    const L = E.live;
    if (L.type === 'line' || L.type === 'arrow') {
      let dx = x - dr.x0, dy = y - dr.y0;
      if (e.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy); dx = Math.cos(a) * l; dy = Math.sin(a) * l; }
      L.x2 = dr.x0 + dx; L.y2 = dr.y0 + dy;
    } else {
      let w = x - dr.x0, h = y - dr.y0;
      if (e.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
      if (e.altKey) { L.x = dr.x0 - w; L.y = dr.y0 - h; L.w = 2 * w; L.h = 2 * h; } else { L.x = dr.x0; L.y = dr.y0; L.w = w; L.h = h; }
    }
    paintLive(); return;
  }
  if (dr.kind === 'erase') { eraseAt(x, y); paintCursor(); return; }
  if (dr.kind === 'move') {
    let dx = x - dr.x, dy = y - dr.y;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    if (!dr.moved && Math.hypot(dx, dy) * E.v.s < 2) return; dr.moved = true;
    const m = markById(E.sel), n = mapMark(dr.m0, (px, py) => [px + dx, py + dy]); Object.assign(m, n);
    paintOne(m); paintUI(); return;
  }
  if (dr.kind === 'resize') {
    const m = markById(E.sel), m0 = dr.m0;
    if (dr.h === 'p1' || dr.h === 'p2') {
      const k = dr.h === 'p1' ? ['x1', 'y1'] : ['x2', 'y2'], o = dr.h === 'p1' ? [m0.x2, m0.y2] : [m0.x1, m0.y1];
      let dx = x - o[0], dy = y - o[1];
      if (e.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy); dx = Math.cos(a) * l; dy = Math.sin(a) * l; }
      m[k[0]] = o[0] + dx; m[k[1]] = o[1] + dy; paintOne(m); paintUI(); return;
    }
    const b = dr.b0, hd = dr.h;
    let x1 = b.x, y1 = b.y, x2 = b.x + b.w, y2 = b.y + b.h;
    if (hd.includes('w')) x1 = Math.min(x, x2 - 2); if (hd.includes('e')) x2 = Math.max(x, x1 + 2);
    if (hd.includes('n')) y1 = Math.min(y, y2 - 2); if (hd.includes('s')) y2 = Math.max(y, y1 + 2);
    let sx2 = (x2 - x1) / b.w, sy2 = (y2 - y1) / b.h;
    const prop = m0.type === 'text' || m0.pts || (e.shiftKey && hd.length === 2);
    if (prop) { const s = hd.length === 2 ? Math.max(sx2, sy2) : (hd === 'n' || hd === 's' ? sy2 : sx2); sx2 = sy2 = s; if (hd.includes('w')) x1 = x2 - b.w * s; else x2 = x1 + b.w * s; if (hd.includes('n')) y1 = y2 - b.h * s; else y2 = y1 + b.h * s; }
    const ax = hd.includes('w') ? b.x + b.w : b.x, ay = hd.includes('n') ? b.y + b.h : b.y, nx = hd.includes('w') ? x2 : x1, ny = hd.includes('n') ? y2 : y1;
    const n = mapMark(m0, (px, py) => [nx + (px - ax) * sx2 * (hd.includes('w') ? 1 : 1), ny + (py - ay) * sy2], prop ? sx2 : 1);
    Object.keys(m).forEach(k => { delete m[k]; }); Object.assign(m, n);
    paintOne(m); paintUI();
  }
}
function onUp(e) {
  if (!E) return;
  const dr = E.drag; if (!dr) return;
  E.drag = null; E.root.classList.remove('panning');
  try { E.stage.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  if (dr.kind === 'pan') return;
  if (dr.kind === 'crop') { cropUp(); return; }
  if (dr.kind === 'stroke') {
    const before = snap(), m = Object.assign({}, E.live, { id: newId() }); E.live = null;
    E.st.e.marks.push(m); paintMarks(); commit(before); return;
  }
  if (dr.kind === 'shape') {
    const before = snap(), m = Object.assign({}, E.live, { id: newId() }); E.live = null;
    /* a click without a drag: a shape of a sensible size where you clicked */
    const small = m.x1 != null ? Math.hypot(m.x2 - m.x1, m.y2 - m.y1) * E.v.s < 6 : Math.max(Math.abs(m.w), Math.abs(m.h)) * E.v.s < 6;
    if (small) {
      const s = Math.min(...gSize(E.st)) * .18;
      if (m.x1 != null) { m.x1 = dr.x0 - s / 2; m.y1 = dr.y0 + s / 4; m.x2 = dr.x0 + s / 2; m.y2 = dr.y0 - s / 4; }
      else { m.x = dr.x0 - s / 2; m.y = dr.y0 - s / 2; m.w = s; m.h = s * (m.type === 'rect' || m.type === 'round' || m.type === 'ellipse' ? .7 : 1); }
    }
    if (m.w != null) { if (m.w < 0) { m.x += m.w; m.w = -m.w; } if (m.h < 0) { m.y += m.h; m.h = -m.h; } }
    E.st.e.marks.push(m); E.sel = m.id; paintMarks(); paintUI(); paintBar(); commit(before); R.sound('toggle_on', { gain: .7 }); return;
  }
  if (dr.kind === 'erase') { if (dr.n) { commit(dr.before); R.sound('delete'); } return; }
  if (dr.kind === 'move' || dr.kind === 'resize') { commit(dr.before); paintBar(); }
}
function onDbl(e) {
  if (!E || E.crop) return;
  const [x, y] = toG(e.clientX, e.clientY), m = hitAt(x, y);
  if (m && m.type === 'text') { select(m.id); editText(m); }
  else if (!m && pref.tool === 'select') { zoomTo(E.z === 1 ? 2 : 1, e.clientX - E.stage.getBoundingClientRect().left, e.clientY - E.stage.getBoundingClientRect().top); R.sound('focus_move'); }
}
function eraseAt(x, y) {
  const ms = E.st.e.marks, tol = 11 / E.v.s; let hit = false;
  for (let i = ms.length - 1; i >= 0; i--) if (hits(ms[i], x, y, tol)) { ms.splice(i, 1); E.drag.n++; hit = true; }
  if (hit) { E.sel = null; paintMarks(); paintUI(); }
}

/* ---------- text: typed on the picture ---------- */
function newText(x, y) {
  const u = unit(E.st), before = snap();
  const m = { id: newId(), type: 'text', x, y: y - pref.size.text * u * .62, text: '', fs: pref.size.text * u, color: pref.ink, op: pref.op.text / 100, fill: pref.fill };
  E.st.e.marks.push(m); E.sel = m.id; editText(m, before); R.sound('click');
}
function editText(m, before = snap()) {
  finishText();
  const el = document.createElement('div'); el.className = 'ie-tx'; el.contentEditable = 'plaintext-only'; el.spellcheck = false; el.textContent = m.text;
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  E.text = { m, el, before }; E.ui.appendChild(el); placeText(); paintMarks(); paintUI();
  el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  el.addEventListener('input', () => { m.text = el.innerText.replace(/\n$/, ''); });
  el.addEventListener('keydown', k => { if (k.key === 'Escape' || (k.key === 'Enter' && (k.ctrlKey || k.metaKey))) { k.preventDefault(); k.stopPropagation(); finishText(); } });
  el.addEventListener('blur', () => setTimeout(() => { if (E && E.text && E.text.el === el && document.activeElement !== el) finishText(); }, 0));
}
function placeText() {
  const x = E.text; if (!x) return;
  const m = x.m, [sx, sy] = toS(m.x, m.y), fs = m.fs * E.v.s, [px, py] = padOf(m);
  Object.assign(x.el.style, { left: `${sx}px`, top: `${sy}px`, fontSize: `${fs}px`, color: m.color, opacity: m.op, font: `600 ${fs}px/1.25 ${FONT}`,
    background: m.fill ? (m.fill === 1 ? `color-mix(in srgb,${contrastOf(m.color)} 55%,transparent)` : contrastOf(m.color)) : '', padding: `${py * E.v.s}px ${px * E.v.s}px`, margin: `${-py * E.v.s}px 0 0 ${-px * E.v.s}px`, borderRadius: `${m.fs * .22 * E.v.s}px` });
}
function finishText() {
  if (!E || !E.text) return;
  const { m, el, before } = E.text; E.text = null;
  m.text = el.innerText.replace(/\n$/, ''); el.remove();
  if (!m.text.trim()) { const i = E.st.e.marks.indexOf(m); if (i >= 0) E.st.e.marks.splice(i, 1); E.sel = null; }
  paintMarks(); paintUI(); paintBar(); commit(before);
}

/* ---------- crop, straighten, turn and flip ---------- */
const ratioOf = k => { if (k === 'free') return null; if (k === 'orig') { const [gw, gh] = gSize(E.st); return gw / gh; } const [a, b] = k.split(':').map(Number); return E.ratioFlip ? b / a : a / b; };
function cropDown(e, sx, sy, x, y) {
  const h = e.target.closest('[data-ch]'), c = cropOf(E.st);
  if (h) { E.drag = { kind: 'crop', h: h.dataset.ch, c0: { ...c }, before: snap() }; }
  else if (x >= c.x && y >= c.y && x <= c.x + c.w && y <= c.y + c.h) E.drag = { kind: 'crop', h: 'move', c0: { ...c }, x, y, before: snap() };
  else return;
  E.root.classList.add('cropping'); paintUI();
}
function cropMove(e, x, y) {
  const dr = E.drag, [gw, gh] = gSize(E.st), c0 = dr.c0, min = 24 / E.v.s, ar = ratioOf(pref.ratio);
  let { x: x1, y: y1 } = c0, x2 = c0.x + c0.w, y2 = c0.y + c0.h;
  if (dr.h === 'move') {
    const dx = clamp(x - dr.x, -x1, gw - x2), dy = clamp(y - dr.y, -y1, gh - y2);
    x1 += dx; x2 += dx; y1 += dy; y2 += dy;
  } else {
    const hd = dr.h;
    if (hd.includes('w')) x1 = clamp(x, 0, x2 - min); if (hd.includes('e')) x2 = clamp(x, x1 + min, gw);
    if (hd.includes('n')) y1 = clamp(y, 0, y2 - min); if (hd.includes('s')) y2 = clamp(y, y1 + min, gh);
    if (ar) {
      /* the ratio kept from the fixed corner, inside the picture */
      const fx = hd.includes('w') ? x2 : x1, fy = hd.includes('n') ? y2 : y1;
      let w = x2 - x1, h = y2 - y1; if (w / h > ar) h = w / ar; else w = h * ar;
      const maxW = hd.includes('w') ? fx : gw - fx, maxH = hd.includes('n') ? fy : gh - fy;
      const k = Math.min(1, maxW / w, maxH / h); w *= k; h *= k;
      x1 = hd.includes('w') ? fx - w : fx; x2 = x1 + w; y1 = hd.includes('n') ? fy - h : fy; y2 = y1 + h;
    }
  }
  E.st.e.g.crop = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  paint(); paintUI();
}
function cropUp() {
  const dr = E.drag || {}; E.root.classList.remove('cropping');
  const c = E.st.e.g.crop, [gw, gh] = gSize(E.st);
  if (c && c.x <= .5 && c.y <= .5 && Math.abs(c.w - gw) < 1 && Math.abs(c.h - gh) < 1) E.st.e.g.crop = null;
  paintUI(); paintPanel(); commit(dr.before || snap());
}
function applyRatio(k) {
  const before = snap(); pref.ratio = k; keepPref();
  const ar = ratioOf(k);
  if (ar) {
    const [gw, gh] = gSize(E.st), c = cropOf(E.st), cx = c.x + c.w / 2, cy = c.y + c.h / 2;
    let w = gw, h = gw / ar; if (h > gh) { h = gh; w = gh * ar; }
    const x = clamp(cx - w / 2, 0, gw - w), y = clamp(cy - h / 2, 0, gh - h);
    E.st.e.g.crop = Math.abs(w - gw) < 1 && Math.abs(h - gh) < 1 ? null : { x, y, w, h };
  }
  paint(); paintUI(); paintPanel(); commit(before); R.sound('tab_switch');
}
/* a quarter turn or a flip carries the crop and the marks with the picture */
function turn(kind) {
  const st = E.st, before = snap(), g = st.e.g, [gw, gh] = gSize(st);
  let f;
  if (kind === 'cw') { f = (x, y) => [gh - y, x]; g.rot = (g.rot + 1) % 4; [g.fh, g.fv] = [g.fv, g.fh]; }
  else if (kind === 'ccw') { f = (x, y) => [y, gw - x]; g.rot = (g.rot + 3) % 4; [g.fh, g.fv] = [g.fv, g.fh]; }
  else if (kind === 'h') { f = (x, y) => [gw - x, y]; g.fh = !g.fh; g.st = -g.st; }
  else { f = (x, y) => [x, gh - y]; g.fv = !g.fv; g.st = -g.st; }
  if (g.crop) { const a = f(g.crop.x, g.crop.y), b = f(g.crop.x + g.crop.w, g.crop.y + g.crop.h); g.crop = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) }; }
  st.e.marks = st.e.marks.map(m => Object.assign(mapMark(m, f), { id: m.id }));
  E.z = 1; E.pan = [0, 0]; E.sel = null;
  layout(); paint(); paintMarks(); paintUI(); paintPanel(); commit(before);
  R.sound('click');
}
function resetGeo() {
  const before = snap(); E.st.e.g = blank().g; pref.ratio = 'free'; keepPref(); E.z = 1; E.pan = [0, 0];
  layout(); paint(); paintMarks(); paintUI(); paintPanel(); commit(before); R.sound('refresh');
}

/* ---------- the panel: Adjust · Filters · Crop and rotate ---------- */
const TRACK = { te: 'linear-gradient(90deg,#3B7BE0,#9AA7B8 50%,#F2B33D)', ti: 'linear-gradient(90deg,#2FA84F,#9AA7B8 50%,#D23DB6)', hu: 'linear-gradient(90deg,#E03131,#FAB005,#2F9E44,#1C7ED6,#9C36B5,#E03131)', sa: 'linear-gradient(90deg,#8A8F99,#E8590C 70%,#E03131)', vi: 'linear-gradient(90deg,#8A8F99,#22B8CF 60%,#BE4BDB)' };
function slider(key, label, min, max, val, step = 1, attr = 'adj', def = 0) {
  const p0 = (def - min) / (max - min) * 100, p = (val - min) / (max - min) * 100;
  return `<div class="ie-sl${TRACK[key] ? ' ie-tr' : ''}" ${TRACK[key] ? `style="--tr:${TRACK[key]}"` : ''} title="${t('Double-click to reset')}"><div class="ie-sl-h"><span>${label}</span><b data-v="${key}">${fmtV(key, val)}</b></div>
    <input type="range" class="ie-rng" data-${attr}="${key}" min="${min}" max="${max}" step="${step}" value="${val}" data-def="${def}" style="--a:${Math.min(p0, p)}%;--b:${Math.max(p0, p)}%" aria-label="${label}"></div>`;
}
const fmtV = (k, v) => k === 'st' ? `${v > 0 ? '+' : ''}${R.num(v, 1)}°` : k === 'fxamt' ? `${R.num(v)} %` : `${v > 0 ? '+' : ''}${R.num(v)}`;
function panelHTML() {
  return `<div class="seg ie-tabs" role="tablist"><i class="ind"></i>${[['adjust', t('Adjust')], ['filters', t('Filters')], ['crop', t('Crop and rotate')]].map(([k, n]) => `<button role="tab" data-ietab="${k}" class="${pref.tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="ie-panes"><div class="ie-pane" data-pane="adjust"></div><div class="ie-pane" data-pane="filters"></div><div class="ie-pane" data-pane="crop"></div></div>
    <div class="ie-foot"><span class="ie-px"></span><button class="btn ghost sm" data-ieact="resetall">${ICO.reset}${t('Reset all')}</button></div>`;
}
function paintPanel() {
  if (!E) return;
  const P = E.panel, e = E.st.e;
  P.querySelectorAll('[data-ietab]').forEach(b => { const on = b.dataset.ietab === pref.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  P.querySelectorAll('.ie-pane').forEach(p => { p.hidden = p.dataset.pane !== pref.tab; });
  requestAnimationFrame(() => placeInd(P.querySelector('.ie-tabs')));
  const pane = P.querySelector(`[data-pane="${pref.tab}"]`);
  if (pref.tab === 'adjust') {
    pane.innerHTML = ADJ.map(([title, list]) => `<section><h6>${title}${list.some(([k]) => e.adj[k]) ? `<button class="lnk" data-ieact="resetgrp" data-keys="${list.map(l => l[0]).join(' ')}">${t('Reset')}</button>` : ''}</h6>${list.map(([k, n, min = -100]) => slider(k, n, min, 100, e.adj[k] || 0)).join('')}</section>`).join('');
  } else if (pref.tab === 'filters') {
    if (!pane.querySelector('.ie-fx')) pane.innerHTML = `<div class="ie-fx">${FX.map(([k, n]) => `<button class="ie-fxt" data-fx="${k}" title="${esc(n)}"><canvas width="${THW}" height="${THH}"></canvas><span>${esc(n)}</span></button>`).join('')}</div><div class="ie-fxa"></div>`;
    pane.querySelectorAll('[data-fx]').forEach(b => { const on = b.dataset.fx === e.fx.id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    pane.querySelector('.ie-fxa').innerHTML = e.fx.id === 'none' ? `<p class="ie-hint">${t('Pick a filter; your adjustments stay on top of it.')}</p>` : slider('fxamt', t('Strength'), 0, 100, e.fx.amt, 1, 'fxamt', 100);
    thumbsSoon();
  } else {
    const g = e.g, c = cropOf(E.st);
    pane.innerHTML = `<section><h6>${t('Aspect ratio')}<button class="tb ft ie-flipr${E.ratioFlip ? ' on' : ''}" data-ieact="ratioflip" title="${t('Portrait or landscape')}" aria-label="${t('Portrait or landscape')}">${ICO.swap}</button></h6>
        <div class="ie-ratios">${RATIOS.map(([k, n]) => `<button class="chip${pref.ratio === k ? ' on' : ''}" data-ratio="${k}" aria-pressed="${pref.ratio === k}">${n}</button>`).join('')}</div></section>
      <section><h6>${t('Rotate and flip')}</h6><div class="ie-turns">
        <button class="btn sec sm" data-turn="ccw" title="${t('Rotate left')}">${ICO.rotL}<span>${t('Left')}</span></button><button class="btn sec sm" data-turn="cw" title="${t('Rotate right')}">${ICO.rotR}<span>${t('Right')}</span></button>
        <button class="btn sec sm" data-turn="h" title="${t('Flip horizontally')}">${ICO.flipH}<span>${t('Mirror')}</span></button><button class="btn sec sm" data-turn="v" title="${t('Flip vertically')}">${ICO.flipV}<span>${t('Upside down')}</span></button></div></section>
      <section><h6>${t('Straighten')}</h6>${slider('st', t('Angle'), -45, 45, g.st, .1, 'st')}</section>
      <p class="ie-hint">${t('Drag the corners of the frame on the picture, or move it from the middle.')} ${R.num(Math.round(c.w))} × ${R.num(Math.round(c.h))} px</p>
      <button class="btn ghost sm ie-rgeo" data-ieact="resetgeo">${ICO.reset}${t('Reset crop and rotation')}</button>`;
  }
  const c = cropOf(E.st);
  P.querySelector('.ie-px').textContent = `${R.num(Math.round(c.w))} × ${R.num(Math.round(c.h))} px`;
}
function placeInd(box) {
  if (!box) return; const ind = box.querySelector(':scope > .ind'), on = box.querySelector(':scope > button.on'); if (!ind || !on || !on.offsetWidth) return;
  ind.style.width = `${on.offsetWidth}px`; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`;
}
function setTab(k, quiet) {
  if (!E) return; finishText();
  pref.tab = k; keepPref();
  const crop = k === 'crop';
  if (crop !== E.crop) { E.crop = crop; E.sel = null; E.z = 1; E.pan = [0, 0]; layout(); paint(); paintMarks(); paintUI(); paintBar(); }
  paintPanel(); if (!quiet) R.sound('tab_switch');
  const pane = E.panel.querySelector(`[data-pane="${k}"]`); if (pane && !quiet) R.anim(pane, [{ opacity: 0, transform: 'translate3d(0,6px,0)' }, { opacity: 1, transform: 'none' }], { d: 300, e: R.EASE.out, clear: true });
}
function onPanelInput(e) {
  const r = e.target; if (!E) return;
  const k = r.dataset.adj || r.dataset.fxamt || r.dataset.st; if (k == null) return;
  if (!E.slide) E.slide = snap();
  E.slid = true;
  const v = +r.value, e0 = E.st.e;
  if (r.dataset.adj) { if (v) e0.adj[k] = v; else delete e0.adj[k]; }
  else if (r.dataset.fxamt) e0.fx.amt = v;
  else { e0.g.st = v; }
  const def = +r.dataset.def, p0 = (def - +r.min) / (+r.max - +r.min) * 100, p = (v - +r.min) / (+r.max - +r.min) * 100;
  r.style.setProperty('--a', `${Math.min(p0, p)}%`); r.style.setProperty('--b', `${Math.max(p0, p)}%`);
  const out = r.closest('.ie-sl').querySelector('[data-v]'); if (out) out.textContent = fmtV(k === 'fxamt' ? 'fxamt' : r.dataset.st != null ? 'st' : k, v);
  paint(); if (r.dataset.st != null) paintUI();
}
function onPanelChange(e) {
  if (!E || !e.target.matches('.ie-rng')) return;
  const before = E.slide; E.slide = null;
  if (before != null) commit(before);
  if (e.target.dataset.adj && pref.tab === 'adjust') { const sec = e.target.closest('section'); const h = sec && sec.querySelector('h6'); if (h && !h.querySelector('.lnk')) paintPanel(); }
}
function resetSlider(r) {
  const before = snap(), def = +r.dataset.def; r.value = def; E.slide = before;
  r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true }));
  R.sound('refresh');
}
function onPanelDbl(e) { const sl = e.target.closest('.ie-sl'); if (sl && E) { const r = sl.querySelector('.ie-rng'); if (+r.value !== +r.dataset.def) resetSlider(r); } }
function onPanelClick(e) {
  if (!E) return;
  const tab = e.target.closest('[data-ietab]'); if (tab) { if (tab.dataset.ietab !== pref.tab) setTab(tab.dataset.ietab); return; }
  const fx = e.target.closest('[data-fx]');
  if (fx) { if (fx.dataset.fx === E.st.e.fx.id) return; const before = snap(); E.st.e.fx = { id: fx.dataset.fx, amt: 100 }; paint(); paintPanel(); commit(before); R.sound('tab_switch'); return; }
  const ra = e.target.closest('[data-ratio]'); if (ra) { applyRatio(ra.dataset.ratio); return; }
  const tu = e.target.closest('[data-turn]'); if (tu) { turn(tu.dataset.turn); return; }
  const a = e.target.closest('[data-ieact]'); if (!a) return;
  const act = a.dataset.ieact;
  if (act === 'resetgrp') { const before = snap(); a.dataset.keys.split(' ').forEach(k => { delete E.st.e.adj[k]; }); paint(); paintPanel(); commit(before); R.sound('refresh'); }
  else if (act === 'resetall') {
    if (!edited(E.st)) { R.sound('unavailable'); return; }
    const before = snap(); E.st.e = blank(); E.sel = null; E.z = 1; E.pan = [0, 0]; pref.ratio = 'free'; keepPref();
    layout(); paint(); paintMarks(); paintUI(); paintBar(); paintPanel(); commit(before); R.sound('refresh');
    R.toast(t('Back to the original'), { sound: false, action: t('Undo'), onAction: () => { if (E) undo(); } });
  }
  else if (act === 'resetgeo') resetGeo();
  else if (act === 'ratioflip') { E.ratioFlip = !E.ratioFlip; if (pref.ratio !== 'free' && pref.ratio !== 'orig' && pref.ratio !== '1:1') applyRatio(pref.ratio); else { paintPanel(); R.sound('click'); } }
}

/* ---------- the filters' thumbnails: the picture itself, live, through each filter ---------- */
const THW = 156, THH = 112;
let thumbR = null, thumbSrc = null, thumbT = 0, thumbMaking = false;
function thumbsSoon() { clearTimeout(thumbT); thumbT = setTimeout(paintThumbs, 90); }
async function paintThumbs() {
  if (!E || pref.tab !== 'filters') return;
  const st = E.st; let cvs = E.panel.querySelectorAll('.ie-fxt canvas'); if (!cvs.length) return;
  if (!thumbSrc || thumbSrc.st !== st) {
    if (thumbMaking) return;   /* already being made: it paints them when it is ready */
    thumbMaking = true;
    let img; try { img = await shrink(st.prev, 480); } finally { thumbMaking = false; }
    /* the editor closed meanwhile: nothing kept (another one opened meanwhile: its own thumbnails, now) */
    if (!E || E.st !== st) { if (img !== st.prev && img.close) img.close(); if (E) thumbsSoon(); return; }
    if (thumbSrc) { const im = thumbSrc.img; if (im !== thumbSrc.st.prev && im.close) im.close(); }
    thumbSrc = { st, img }; if (thumbR) { thumbR.free(); thumbR = null; }
    if (pref.tab !== 'filters') return;
    /* the panel may have been drawn again while it was made: the thumbnails on screen now */
    cvs = E.panel.querySelectorAll('.ie-fxt canvas'); if (!cvs.length) return;
  }
  const src = thumbSrc.img, sk = src.width / st.W, c = cropOf(st), dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(THW * dpr), h = Math.round(THH * dpr);
  const k = Math.max(w / c.w, h / c.h), view = [k, 0, 0, k, w / 2 - (c.x + c.w / 2) * k, h / 2 - (c.y + c.h / 2) * k];
  if (thumbR === null && !R.load('sr.ie2d', false)) { thumbR = makeGL(document.createElement('canvas')) || false; if (thumbR) thumbR.upload(src); }
  const tmp = thumbR ? null : Object.assign(document.createElement('canvas'), { width: w, height: h });
  FX.forEach(([id], i) => {
    const e = Object.assign({}, st.e, { fx: { id, amt: id === st.e.fx.id ? st.e.fx.amt : 100 } });
    const o = { w, h, view, P: mul(view, mul(srcToG(st), scaleM(1 / sk))), GM: inv(view), crop: c, gs: gSize(st), p: params(e), dim: false, unit: unit(st) };
    const cv = cvs[i]; if (!cv) return; if (cv.width !== w) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, w, h);
    if (thumbR) { thumbR.draw(o); ctx.drawImage(thumbR.cv, 0, 0); } else { draw2D(tmp.getContext('2d'), o, src); ctx.drawImage(tmp, 0, 0); }
  });
}

/* ---------- the bar and the keys ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-iet]');
  if (b && E) {
    const a = b.dataset.iet;
    if (a === 'tool:shape' && pref.tool === 'shape' && !E.crop) { if (fly) { closeFly(); return; } openFly(b); return; }
    if (a.startsWith('tool:')) setTool(a.slice(5));
    else if (a.startsWith('color:')) { setColor(a.slice(6)); R.sound('click'); }
    else if (a === 'undo') undo(); else if (a === 'redo') redo();
    else if (a === 'fill') cycleFill();
    else if (a === 'panel') { pref.panel = !pref.panel; keepPref(); E.root.classList.toggle('no-panel', !pref.panel); paintUndo(); R.sound(pref.panel ? 'panel_open' : 'panel_close'); if (pref.panel) R.anim(E.panel, [{ opacity: 0, transform: 'translate3d(14px,0,0)' }, { opacity: 1, transform: 'none' }], { d: 420, e: R.EASE.spring, clear: true }); }
    return;
  }
  const s = e.target.closest('[data-ieshape]'); if (s) { setShape(s.dataset.ieshape); closeFly(); return; }
  if (fly && !e.target.closest('.ie-fly')) closeFly();
});
document.addEventListener('mousedown', e => { if (e.target.closest('#ieBar .tb, #ieBar .wcol:not(.ie-cc), .ie-fly')) e.preventDefault(); });
document.addEventListener('change', e => {
  const s = e.target.closest('[data-iesel]'); if (!s || !E) return;
  if (s.dataset.iesel === 'size') setSize(+s.value); else if (s.dataset.iesel === 'op') setOp(+s.value);
});
document.addEventListener('input', e => { const s = e.target.closest('[data-iesel="color"]'); if (s && E) { const lab = s.closest('.ie-cc'); if (lab) lab.style.setProperty('--s', s.value); if (E.text) { E.text.m.color = s.value; E.text.el.style.color = s.value; } } });
document.addEventListener('change', e => { const s = e.target.closest('[data-iesel="color"]'); if (s && E) setColor(s.value); });
/* hold the compare button (or \) to see the picture as it was */
const cmp = on => { if (!E || E.cmp === on) return; E.cmp = on; finishText(); paint(); paintMarks(); paintUI(); if (on) R.sound('focus_move'); };
document.addEventListener('pointerdown', e => { if (e.target.closest('[data-iet=compare]')) cmp(true); });
['pointerup', 'pointercancel', 'blur'].forEach(ev => addEventListener(ev, () => cmp(false)));
/* Space let go in another window never comes back as a keyup here: the hand would stay on, every press a pan */
addEventListener('blur', () => { if (E && E.space) { E.space = false; E.root.classList.remove('pan-ready'); } });
const KEYTOOL = { v: 'select', p: 'pencil', b: 'pen', m: 'marker', h: 'hl', t: 'text', e: 'erase' };
document.addEventListener('keydown', e => {
  if (!E || !E.root.isConnected) return;
  /* not under a dialog, a menu, the palette or Settings (the music and video players' rule): they keep their keys */
  if (!document.querySelector('#v-md.is-on') || document.querySelector('.overlay.on, .su-ov, .ctx:not([hidden]), #ctx:not([hidden]), .fmenu-o.on, #pal.on') || (R.settingsOpen && R.settingsOpen())) return;
  if (e.target.closest && e.target.closest('input:not([type=range]), textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
  const mod = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase();   /* a synthetic keydown may have no key */
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (mod && k === 'z' && !e.shiftKey) { stop(); undo(); return; }
  if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { stop(); redo(); return; }
  if (mod && (k === '0')) { stop(); zoomTo(1); return; }
  if (mod && (k === '+' || k === '=' || k === '-')) { stop(); zoomTo(E.z * (k === '-' ? 1 / 1.25 : 1.25)); return; }
  if (mod || e.altKey) return;
  if (e.target.matches && e.target.matches('input[type=range]') && /^arrow/.test(k)) return;
  /* a button reached with the keyboard takes its Space (one clicked with the mouse keeps Space for panning) */
  if (e.key === ' ' && e.target.matches && e.target.matches('button:focus-visible, [role=tab]:focus-visible')) return;
  if (e.key === '\\') { stop(); if (!e.repeat) cmp(true); return; }
  if (e.key === ' ') { stop(); if (!E.space) { E.space = true; E.root.classList.add('pan-ready'); } return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && E.sel) { stop(); remove(E.sel); return; }
  /* the panel's tabs: the arrows (and Home, End) go from one to the next, as in a tab list */
  const tab = e.target.closest && e.target.closest('.ie-tabs [role=tab]');
  if (tab && /^(arrowleft|arrowright|home|end)$/.test(k)) {
    stop();
    const tabs = [...E.panel.querySelectorAll('.ie-tabs [role=tab]')], i = tabs.indexOf(tab), j = k === 'home' ? 0 : k === 'end' ? tabs.length - 1 : (i + (k === 'arrowright' ? 1 : -1) + tabs.length) % tabs.length;
    if (tabs[j].dataset.ietab !== pref.tab) setTab(tabs[j].dataset.ietab);
    tabs[j].focus({ preventScroll: true }); return;
  }
  if (e.key === 'Escape') { if (fly) { stop(); closeFly(); return; } if (E.sel || pref.tool !== 'select') { stop(); E.sel = null; setTool('select', true); } return; }
  if (/^arrow/.test(k)) {
    stop();
    if (!E.sel) return;
    const m = markById(E.sel), s = (e.shiftKey ? 10 : 1) / E.v.s, dx = k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0, dy = k === 'arrowup' ? -s : k === 'arrowdown' ? s : 0;
    const before = snap(); Object.assign(m, mapMark(m, (x, y) => [x + dx, y + dy])); paintOne(m); paintUI();
    clearTimeout(E.nudgeT); if (!E.nudge) E.nudge = before; E.nudgeT = setTimeout(() => { if (E && E.nudge) { commit(E.nudge); E.nudge = null; } }, 500);
    return;
  }
  if (e.key === '[' || e.key === ']') { stop(); stepSize(e.key === ']' ? 1 : -1); return; }
  if (k === 'u') { stop(); if (pref.tool === 'shape') setShape(SHAPES[(SHAPES.indexOf(pref.shape) + 1) % SHAPES.length]); else setTool('shape'); return; }
  if (KEYTOOL[k] && !e.shiftKey) { stop(); setTool(KEYTOOL[k]); }
}, true);
document.addEventListener('keyup', e => {
  if (!E) return;
  if (e.key === '\\') cmp(false);
  if (e.key === ' ') { E.space = false; E.root.classList.remove('pan-ready'); }
});

/* ---------- saving (app.js writes the file): the choices, then the picture at full size ---------- */
const FMT = { png: ['image/png', 'PNG'], jpg: ['image/jpeg', 'JPEG'], webp: ['image/webp', 'WebP'] };
const fmtOf = name => { const x = R.ext(name); return x === 'jpg' || x === 'jpeg' ? 'jpg' : x === 'webp' ? 'webp' : 'png'; };
R.imgedit.ask = d => new Promise(done => {
  const st = d.ie; if (!st) return done(null);
  const c = cropOf(st), W = Math.round(c.w), H = Math.round(c.h), base = d.name.replace(/\.[^.]+$/, '');
  let fmt = fmtOf(d.name), q = R.load('sr.imgQ', 92), scale = 1;
  const longs = [3840, 2560, 1920, 1280].filter(l => l < Math.max(W, H) * .95);
  const scales = [[1, t('Full size')], [.75, '75 %'], [.5, '50 %'], [.25, '25 %'], ...longs.map(l => [l / Math.max(W, H), t('{n} px on the long side', { n: R.num(l) })])];
  const dims = k => `${R.num(Math.max(1, Math.round(W * k)))} × ${R.num(Math.max(1, Math.round(H * k)))}`;
  const o = document.createElement('div'); o.className = 'overlay on ie-save';
  const nameOf = () => t('{name} (edited).{ext}', { name: base, ext: fmt });
  o.innerHTML = `<div class="scrim"></div><div class="ie-card" role="dialog" aria-modal="true" aria-label="${t('Save a copy')}">
    <div class="ie-card-h"><b>${t('Save a copy')}</b><span>${t("The original isn't touched.")}</span></div>
    <div class="ie-file"><span class="ie-fic"></span><b class="ie-fname"></b></div>
    <div class="ie-row"><span>${t('Format')}</span><div class="seg ie-fmts"><i class="ind"></i>${Object.entries(FMT).map(([k, [, n]]) => `<button data-fmt="${k}" class="${k === fmt ? 'on' : ''}">${n}</button>`).join('')}</div></div>
    <div class="ie-row ie-qrow"><span>${t('Quality')}</span><div class="ie-qv"><input type="range" class="rng" min="50" max="100" step="1" value="${q}" aria-label="${t('Quality')}"><b></b></div></div>
    <div class="ie-row"><span>${t('Size')}</span><select class="wsel ie-scale" aria-label="${t('Size')}">${scales.map(([k, n], i) => `<option value="${i}">${n} · ${dims(k)}</option>`).join('')}</select></div>
    <p class="ie-note"></p>
    <div class="ie-acts"><button class="btn sec" data-sv="cancel">${t('Cancel')}</button><button class="btn pri" data-sv="ok">${R.ic('save')}${t('Save')}</button></div></div>`;
  document.body.appendChild(o);
  const card = o.querySelector('.ie-card'), rng = o.querySelector('input[type=range]');
  const sync = () => {
    o.querySelector('.ie-fname').textContent = nameOf(); o.querySelector('.ie-fic').innerHTML = R.fic(R.fileIcon(nameOf()));
    o.querySelectorAll('[data-fmt]').forEach(b => { const on = b.dataset.fmt === fmt; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); requestAnimationFrame(() => placeInd(o.querySelector('.ie-fmts')));
    o.querySelector('.ie-qrow').hidden = fmt === 'png';
    o.querySelector('.ie-qv b').textContent = `${R.num(q)} %`; rng.style.setProperty('--p', `${(q - 50) / 50 * 100}%`);
    o.querySelector('.ie-note').textContent = fmt === 'jpg' ? t('JPEG has no transparency: clear areas become white.') : fmt === 'png' ? t('PNG keeps every pixel as it is (a larger file).') : t('WebP: small files that keep transparency.');
  };
  const back = document.activeElement;
  const close = v => { o.remove(); document.removeEventListener('keydown', key, true); R.sound(v ? 'click' : 'panel_close'); if (back && back.isConnected && back.focus) back.focus({ preventScroll: true }); done(v); };
  const ok = () => { R.save('sr.imgQ', q); close({ fmt, q: q / 100, scale }); };
  /* a modal card: Esc cancels, Enter saves, Tab goes round its own controls */
  const key = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
    else if (e.key === 'Enter' && !e.target.matches('select, button')) { e.preventDefault(); e.stopPropagation(); ok(); }
    else if (e.key === 'Tab') {
      const f = [...card.querySelectorAll('button, input, select')].filter(x => !x.disabled && x.getClientRects().length); if (!f.length) return;
      const i = f.indexOf(document.activeElement), j = i < 0 ? 0 : (i + (e.shiftKey ? -1 : 1) + f.length) % f.length;
      e.preventDefault(); e.stopPropagation(); f[j].focus();
    }
  };
  document.addEventListener('keydown', key, true);
  o.addEventListener('click', e => {
    const f = e.target.closest('[data-fmt]'); if (f) { fmt = f.dataset.fmt; sync(); R.sound('tab_switch'); return; }
    const a = e.target.closest('[data-sv]'); if (!a && !e.target.classList.contains('scrim')) return;
    if (a && a.dataset.sv === 'ok') ok(); else close(null);
  });
  rng.addEventListener('input', () => { q = +rng.value; sync(); });
  o.querySelector('.ie-scale').addEventListener('change', e => { scale = scales[+e.target.value][0]; });
  sync();
  R.anim(o.querySelector('.scrim'), [{ opacity: 0 }, { opacity: 1 }], { d: 260, e: R.EASE.out, fill: 'forwards' });
  R.anim(card, [{ opacity: 0, transform: 'translate3d(-50%,-46%,0) scale(.96)' }, { opacity: 1, transform: 'translate3d(-50%,-50%,0)' }], { d: 460, e: R.EASE.spring, clear: true });
  o.querySelector('[data-sv=ok]').focus({ preventScroll: true });
  R.sound('panel_open');
});
/* o: { fmt, q, scale } -> { bytes, ext, mime, label, w, h } */
R.imgedit.export = async (d, o) => {
  const st = d.ie; if (!st || !st.full) throw new Error('no_image');
  if (E && E.d === d) finishText();
  const c = cropOf(st), w = Math.max(1, Math.round(c.w * o.scale)), h = Math.max(1, Math.round(c.h * o.scale));
  const [mime, label] = FMT[o.fmt], opts = { white: o.fmt === 'jpg' };
  const note = w * h > 12e6 ? R.toast(t('Preparing the image'), { sub: `${R.num(w)} × ${R.num(h)}`, sticky: true, sound: false }) : null;
  try {
    await new Promise(r => setTimeout(r, 30));
    const cv = await render(st, w, h, 'full', opts);
    const blob = await new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('encode')), mime, o.fmt === 'png' ? undefined : o.q));
    cv.width = cv.height = 0;
    if (opts.shrunk) R.toast(t('The copy is a little smaller'), { sub: t("This PC's graphics can't draw larger pictures."), sound: 'warning' });
    return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: o.fmt, mime, label: t('{format} image', { format: label }), w, h };
  } finally { if (note) note.close(); }
};

/* ---------- the preview's sample pictures (the app opens your own files): painted once, as a JPEG ---------- */
R.imgedit.sample = name => {
  for (const [url, cv] of SAMPLES) if (cv.dataset.name === name) return url;
  const portrait = /portrait/i.test(name), W = portrait ? 1280 : 1920, H = portrait ? 1600 : 1280;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.dataset.name = name;
  const c = cv.getContext('2d');
  let s = 7; for (const ch of name) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const lin = (y0, y1, stops) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; };
  const glow = (x, y, r, col) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); };
  const n = name.toLowerCase();
  if (/sunset|beach/.test(n)) {
    const hz = H * .6;
    c.fillStyle = lin(0, hz, [[0, '#1E2A55'], [.45, '#7A3E6B'], [.78, '#F07E5E'], [1, '#FFC98F']]); c.fillRect(0, 0, W, hz);
    glow(W * .62, hz - 40, 520, 'rgba(255,190,120,.55)');
    c.fillStyle = '#FFE3B0'; c.beginPath(); c.arc(W * .62, hz - 70, 74, 0, Math.PI * 2); c.fill();
    for (let i = 0; i < 9; i++) { c.fillStyle = `rgba(${120 + rnd() * 60},${60 + rnd() * 40},${110 + rnd() * 40},.45)`; c.beginPath(); c.ellipse(rnd() * W, 80 + rnd() * hz * .5, 180 + rnd() * 260, 16 + rnd() * 22, 0, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = lin(hz, H, [[0, '#2B3E6E'], [.5, '#1B2B4C'], [1, '#0E1A33']]); c.fillRect(0, hz, W, H - hz);
    for (let i = 0; i < 160; i++) { const y = hz + Math.pow(rnd(), 1.6) * (H * .3), w = 30 + rnd() * 180 * (1 - (y - hz) / H); c.fillStyle = `rgba(255,${190 + rnd() * 50},${130 + rnd() * 60},${.18 + rnd() * .4})`; c.fillRect(W * .62 - w / 2 + (rnd() - .5) * (y - hz) * 1.1, y, w, 2 + rnd() * 3); }
    c.fillStyle = lin(H * .86, H, [[0, '#C79A6E'], [1, '#8E6A4E']]); c.beginPath(); c.moveTo(0, H * .9); c.bezierCurveTo(W * .3, H * .84, W * .7, H * .93, W, H * .87); c.lineTo(W, H); c.lineTo(0, H); c.fill();
    c.fillStyle = '#121826'; c.beginPath(); c.moveTo(W * .08, H * .9); c.quadraticCurveTo(W * .1, H * .6, W * .16, H * .42); c.lineTo(W * .165, H * .43); c.quadraticCurveTo(W * .115, H * .62, W * .1, H * .9); c.fill();
    for (let i = 0; i < 7; i++) { c.save(); c.translate(W * .163, H * .425); c.rotate(-2.6 + i * .62); c.fillStyle = '#121826'; c.beginPath(); c.ellipse(70, 0, 80, 12, .25, 0, Math.PI * 2); c.fill(); c.restore(); }
  } else if (/city|night/.test(n)) {
    const hz = H * .66;
    c.fillStyle = lin(0, hz, [[0, '#070B1C'], [.6, '#1A2750'], [1, '#4A3B6A']]); c.fillRect(0, 0, W, hz);
    for (let i = 0; i < 220; i++) { c.fillStyle = `rgba(255,255,255,${rnd() * .7})`; c.fillRect(rnd() * W, rnd() * hz * .7, 1.6, 1.6); }
    glow(W * .8, H * .16, 160, 'rgba(255,240,210,.35)'); c.fillStyle = '#FFF3DA'; c.beginPath(); c.arc(W * .8, H * .16, 46, 0, Math.PI * 2); c.fill();
    let x = -20;
    while (x < W) {
      const bw = 70 + rnd() * 150, bh = 140 + rnd() * 420, top = hz - bh;
      c.fillStyle = `rgb(${14 + rnd() * 14},${18 + rnd() * 16},${36 + rnd() * 24})`; c.fillRect(x, top, bw, bh);
      for (let wy = top + 16; wy < hz - 14; wy += 22) for (let wx = x + 10; wx < x + bw - 14; wx += 18) if (rnd() < .38) { c.fillStyle = `rgba(255,${190 + rnd() * 50},${90 + rnd() * 80},${.55 + rnd() * .45})`; c.fillRect(wx, wy, 9, 12); }
      x += bw + 4 + rnd() * 10;
    }
    c.fillStyle = lin(hz, H, [[0, '#141E3C'], [1, '#060912']]); c.fillRect(0, hz, W, H - hz);
    c.save(); c.globalAlpha = .38; c.translate(0, 2 * hz); c.scale(1, -1); c.drawImage(cv, 0, hz - (H - hz), W, H - hz, 0, hz - (H - hz), W, H - hz); c.restore();
    for (let i = 0; i < 140; i++) { c.fillStyle = `rgba(255,210,140,${rnd() * .25})`; c.fillRect(rnd() * W, hz + rnd() * (H - hz), 20 + rnd() * 90, 2); }
  } else if (/portrait/.test(n)) {
    c.fillStyle = lin(0, H, [[0, '#D9E1EA'], [1, '#93A4B8']]); c.fillRect(0, 0, W, H);
    glow(W * .3, H * .25, 700, 'rgba(255,240,220,.5)');
    c.fillStyle = '#2E4A73'; c.beginPath(); c.ellipse(W / 2, H * 1.05, W * .48, H * .36, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#3B2A22'; c.beginPath(); c.ellipse(W / 2, H * .42, 275, 330, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#D69C80'; c.fillRect(W / 2 - 80, H * .5, 160, 170);
    c.fillStyle = '#E8B396'; c.beginPath(); c.ellipse(W / 2, H * .41, 205, 255, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#3B2A22'; c.beginPath(); c.moveTo(W / 2 - 215, H * .38); c.quadraticCurveTo(W / 2 - 200, H * .2, W / 2, H * .2); c.quadraticCurveTo(W / 2 + 200, H * .2, W / 2 + 215, H * .38); c.quadraticCurveTo(W / 2 + 60, H * .27, W / 2 - 215, H * .38); c.fill();
    c.fillStyle = '#2B2320'; [-80, 80].forEach(dx => { c.beginPath(); c.ellipse(W / 2 + dx, H * .41, 20, 14, 0, 0, Math.PI * 2); c.fill(); });
    c.strokeStyle = '#B56A5A'; c.lineWidth = 9; c.lineCap = 'round'; c.beginPath(); c.arc(W / 2, H * .46, 70, .25 * Math.PI, .75 * Math.PI); c.stroke();
    c.fillStyle = 'rgba(230,120,110,.25)'; [-120, 120].forEach(dx => { c.beginPath(); c.ellipse(W / 2 + dx, H * .47, 50, 30, 0, 0, Math.PI * 2); c.fill(); });
  } else if (/screenshot/.test(n)) {
    c.fillStyle = '#0B1222'; c.fillRect(0, 0, W, H); c.fillStyle = '#18233D'; c.fillRect(0, 0, W, 64); c.fillRect(0, 64, 300, H);
    c.fillStyle = '#9ED6FF'; c.fillRect(24, 22, 140, 20); for (let i = 0; i < 9; i++) { c.fillStyle = i === 2 ? '#FF7A66' : '#2A3A60'; c.fillRect(24, 110 + i * 44, 220, 22); }
    for (let i = 0; i < 6; i++) { c.fillStyle = '#1D2A48'; c.fillRect(350 + (i % 3) * 510, 120 + Math.floor(i / 3) * 420, 470, 380); c.fillStyle = ['#FF7A66', '#9ED6FF', '#6BD49B'][i % 3]; c.fillRect(380 + (i % 3) * 510, 150 + Math.floor(i / 3) * 420, 200, 26); }
  } else if (/nebula|space/.test(n)) {
    c.fillStyle = '#070C1A'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 14; i++) glow(W * (.25 + rnd() * .3), H * (.25 + rnd() * .35), 260 + rnd() * 320, `rgba(${230 + rnd() * 25},${90 + rnd() * 50},${80 + rnd() * 40},${.16 + rnd() * .16})`);
    for (let i = 0; i < 14; i++) glow(W * (.5 + rnd() * .3), H * (.4 + rnd() * .35), 260 + rnd() * 340, `rgba(${110 + rnd() * 50},${170 + rnd() * 50},255,${.14 + rnd() * .16})`);
    for (let i = 0; i < 900; i++) { const r = rnd() < .97 ? .8 + rnd() : 1.8 + rnd() * 2; c.fillStyle = `rgba(255,255,255,${.3 + rnd() * .7})`; c.beginPath(); c.arc(rnd() * W, rnd() * H, r, 0, Math.PI * 2); c.fill(); }
    for (let i = 0; i < 6; i++) { const x = rnd() * W, y = rnd() * H; glow(x, y, 40, 'rgba(255,255,255,.5)'); }
  } else {
    c.fillStyle = lin(0, H * .6, [[0, '#5F8FC9'], [1, '#CFE3F2']]); c.fillRect(0, 0, W, H);
    const ridge = (base, amp, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W; x += 40) c.lineTo(x, base - Math.abs(Math.sin(x / 260 + base)) * amp - rnd() * amp * .25); c.lineTo(W, H); c.fill(); };
    ridge(H * .55, 260, '#7E93AE'); ridge(H * .68, 200, '#46617E'); ridge(H * .8, 140, '#2C4A3E'); ridge(H * .92, 80, '#1C3328');
  }
  /* a little grain, as a camera's */
  const id = c.getImageData(0, 0, W, H), px = id.data; for (let i = 0; i < px.length; i += 4) { const g = (rnd() - .5) * 10; px[i] += g; px[i + 1] += g; px[i + 2] += g; } c.putImageData(id, 0, 0);
  let url = cv.toDataURL('image/jpeg', .9); if (R.privacy) url = R.privacy.sample(name, url, cv);  /* some carry made-up metadata */
  SAMPLES.set(url, cv); return url;
};
})();
