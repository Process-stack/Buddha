// The terrain, sky and cloud of Nepal as shaders. 1 unit = 1 km, x = east, z = south.
// Elevation is Copernicus data; the surface, sky occlusion and mountain shadows are worked out from it (blender/mountain_detail.py).
import * as THREE from 'three';
import { BORDER } from '../data/border';
import { resolve, url } from '../lib/assets';
import { clamp } from '../lib/maths';
import { CURVE } from '../lib/seat';
import { VIEWS, Views } from './views';

export const LON0 = 85.36, LAT0 = 27.7, KX = 98.29, KZ = 110.85;
export const wx = (lon: number) => (lon - LON0) * KX;
export const wz = (lat: number) => (LAT0 - lat) * KZ;

export type Box = [number, number, number, number]; // west, south, east, north
interface Grid { w: number; h: number; min: number; step: number; bbox: Box }

async function unpack(name: string, t: Grid) {
  const res = await fetch(resolve(url(`/terrain/${name}.bin`)));
  // some servers unzip .bin files on the way; check for the gzip mark before unzipping
  const raw = new Uint8Array(await res.arrayBuffer());
  const buf = raw[0] === 0x1f && raw[1] === 0x8b ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : raw;
  const { w, h, min, step } = t, n = w * h, out = new Float32Array(n), row = new Int32Array(w);
  for (let j = 0, i = 0; j < h; j++) {
    let run = 0;
    for (let x = 0; x < w; x++, i++) { const z = buf[i] | (buf[i + n] << 8); run += (z >>> 1) ^ -(z & 1); row[x] += run; out[i] = (row[x] * step + min) / 1000; }
  }
  return out;
}

const breathe = () => new Promise<void>((ok) => setTimeout(ok, 0));
// height, slope east, slope south, openness -> half-float texture with mipmaps
async function heightTexture(h: Float32Array, t: Grid, soft = false) { // soft: pause now and then so the page stays smooth
  const { w, h: H, bbox } = t, n = w * H;
  const dx = (bbox[2] - bbox[0]) * KX / w, dz = (bbox[3] - bbox[1]) * KZ / H;
  const blur = new Float32Array(n), tmp = new Float32Array(n), R = Math.max(2, Math.round(2.2 / dx));
  for (let j = 0; j < H; j++) { if (soft && j % 120 === 0) await breathe(); let s = 0; const o = j * w; for (let x = -R; x < w; x++) { s += h[o + Math.min(w - 1, x + R)]; if (x - R - 1 >= -R) s -= h[o + Math.max(0, x - R - 1)]; if (x >= 0) tmp[o + x] = s / Math.min(2 * R + 1, x + R + 1); } }
  for (let x = 0; x < w; x++) { if (soft && x % 240 === 0) await breathe(); let s = 0; for (let j = -R; j < H; j++) { s += tmp[Math.min(H - 1, j + R) * w + x]; if (j - R - 1 >= -R) s -= tmp[Math.max(0, j - R - 1) * w + x]; if (j >= 0) blur[j * w + x] = s / Math.min(2 * R + 1, j + R + 1); } }
  const d = new Uint16Array(n * 4), hf = THREE.DataUtils.toHalfFloat;
  for (let j = 0, i = 0; j < H; j++) { if (soft && j % 40 === 0) await breathe(); for (let x = 0; x < w; x++, i++) {
    const l = h[x ? i - 1 : i], r = h[x < w - 1 ? i + 1 : i], u = h[j ? i - w : i], b = h[j < H - 1 ? i + w : i];
    d[i * 4] = hf(h[i]); d[i * 4 + 1] = hf((r - l) / (2 * dx)); d[i * 4 + 2] = hf((b - u) / (2 * dz));
    d[i * 4 + 3] = hf(Math.min(1, Math.max(0, 0.62 + (h[i] - blur[i]) * 0.75)));
  } }
  const tex = new THREE.DataTexture(d, w, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
  return tex;
}

function noiseTexture(n = 512) { // tiling value noise: R broad, G medium, B fine, A billow
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const oct = (p: number) => {
    const g = Float32Array.from({ length: p * p }, rnd), o = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const fx = x / n * p, fy = y / n * p, ix = fx | 0, iy = fy | 0; let a = fx - ix, b = fy - iy;
      a = a * a * a * (a * (a * 6 - 15) + 10); b = b * b * b * (b * (b * 6 - 15) + 10);
      const X = (ix + 1) % p, Y = (iy + 1) % p;
      o[y * n + x] = (g[iy * p + ix] * (1 - a) + g[iy * p + X] * a) * (1 - b) + (g[Y * p + ix] * (1 - a) + g[Y * p + X] * a) * b;
    }
    return o;
  };
  const o = [4, 8, 16, 32, 64, 128].map(oct), d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const r = o[0][i] * 0.5 + o[1][i] * 0.27 + o[2][i] * 0.13 + o[3][i] * 0.07 + o[4][i] * 0.03;
    const g = o[2][i] * 0.5 + o[3][i] * 0.27 + o[4][i] * 0.15 + o[5][i] * 0.08;
    const b = o[4][i] * 0.6 + o[5][i] * 0.4;
    const q = (k: number, v: number) => k * (1 - Math.abs(2 * v - 1));
    const a = q(0.5, o[1][i]) + q(0.27, o[2][i]) + q(0.15, o[3][i]) + q(0.08, o[4][i]);
    d[i * 4] = r * 255; d[i * 4 + 1] = g * 255; d[i * 4 + 2] = b * 255; d[i * 4 + 3] = a * 255;
  }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

function borderTexture(bbox: Box) {
  const W = 2048, H = Math.round(W * (bbox[3] - bbox[1]) * KZ / ((bbox[2] - bbox[0]) * KX)), k = document.createElement('canvas');
  k.width = W; k.height = H; const c = k.getContext('2d')!;
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.beginPath();
  BORDER.forEach(([lo, la], i) => { const x = (lo - bbox[0]) / (bbox[2] - bbox[0]) * W, y = (bbox[3] - la) / (bbox[3] - bbox[1]) * H; i ? c.lineTo(x, y) : c.moveTo(x, y); });
  c.closePath(); c.fillStyle = '#f00'; c.fill(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = '#0f0'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
  const t = new THREE.CanvasTexture(k); t.flipY = false; t.anisotropy = 8; return t;
}

export const SAMPLE = /* glsl */`
  uniform sampler2D tN, tF; uniform vec4 bN, bF; // bounds: xmin, zmin, xmax, zmax
  vec2 uvIn(vec4 b, vec2 p){ return (p-b.xy)/(b.zw-b.xy); }
  float inF(vec2 p){ vec2 u=uvIn(bF,p); vec2 e=min(u,1.-u)*(bF.zw-bF.xy); return smoothstep(0.,4.,min(e.x,e.y)); }
  vec4 land(vec2 p){ vec4 a=texture2D(tN,uvIn(bN,p)); float m=inF(p); return m>0.?mix(a,texture2D(tF,uvIn(bF,p)),m):a; }
`;
export const AIR = /* glsl */`
  uniform vec3 uSunDir,uSunCol,uZenith,uHorizon,uFog,uGlow,uMid; uniform float uFogD,uFogH,uEx,uDisc;
  vec3 skyCol(vec3 d){
    float y=max(d.y,0.); vec3 c=mix(uHorizon,uHorizon*.22+uMid,smoothstep(0.,.13,y)); c=mix(c,uZenith,1.-exp(-max(y-.035,0.)*5.5));
    float s=max(dot(d,uSunDir),0.); float low=exp(-y*11.);
    c+=uGlow*(pow(s,4.)*.35*low+pow(s,28.)*.45+uDisc*(pow(s,700.)*1.1+smoothstep(.99982,.99992,s)*26.));
    return mix(c,uFog+uGlow*pow(s,4.)*.3,smoothstep(.02,-.06,d.y)*.9);
  }
  vec3 air(vec3 col,vec3 pos,vec3 cam){
    vec3 v=pos-cam; float d=length(v); v/=d; float H=uFogH*uEx;
    float a=max(cam.y,0.)/H,b=max(pos.y,0.)/H; float k=abs(a-b)<1e-3?exp(-a):(exp(-min(a,b))-exp(-max(a,b)))/abs(a-b);
    float f=1.-exp(-d*uFogD*(k+.06)); float s=pow(max(dot(v,uSunDir),0.),4.);
    return mix(col,uFog+uGlow*s*.35,clamp(f,0.,1.));
  }
`;

/** The flight past the peaks. The Blender views in public/views were rendered along the same curve (scripts/everest_path.mjs). */
export const EVEREST_EX = 1.28;
export const everestPath = () => new THREE.CatmullRomCurve3([[86.12, 27.64, 6.4], [86.55, 27.60, 6.7], [86.93, 27.66, 7.0]].map(([lo, la, h]) => new THREE.Vector3(wx(lo), h, wz(la))));

export type World = Awaited<ReturnType<typeof buildWorld>>;
export type Range = 'annapurna' | 'everest' | 'range';
interface Fine { t: THREE.Texture; b: THREE.Vector4; c: THREE.Texture; f: THREE.Texture }

export async function buildWorld({ low = false } = {}) {
  const T = (await (await fetch(resolve(url('/terrain/meta.json')))).json()) as Record<'nepal' | Range, Grid>;
  const [hN, hA, hE] = await Promise.all((['nepal', 'annapurna', 'everest'] as const).map((n) => unpack(n, T[n])));
  const tex = (p: string) => new Promise<THREE.Texture>((ok, no) => new THREE.TextureLoader().load(url(p), ok, undefined, no));
  const z = low ? '_s' : ''; // the light version uses half-size pictures
  const [ground, colA, formA, colE, formE] = await Promise.all(['ground', `annapurna_colour${z}`, `annapurna_form${z}`, `everest_colour${z}`, `everest_form${z}`].map((n) => tex(`/terrain/${n}.webp`)));
  for (const t of [colA, formA, colE, formE]) { t.flipY = false; t.anisotropy = 16; t.needsUpdate = true; } colA.colorSpace = colE.colorSpace = THREE.SRGBColorSpace;
  const box = (b: Box) => new THREE.Vector4(wx(b[0]), wz(b[3]), wx(b[2]), wz(b[1]));
  const bN = box(T.nepal.bbox), noise = noiseTexture();
  const fine: Partial<Record<Range, Fine>> & Record<'annapurna' | 'everest', Fine> = { annapurna: { t: await heightTexture(hA, T.annapurna), b: box(T.annapurna.bbox), c: colA, f: formA }, everest: { t: await heightTexture(hE, T.everest), b: box(T.everest.bbox), c: colE, f: formE } };
  ground.colorSpace = THREE.SRGBColorSpace; ground.flipY = false; ground.anisotropy = 8; ground.needsUpdate = true;

  const U = {
    tN: { value: await heightTexture(hN, T.nepal) }, tF: { value: fine.annapurna.t }, bN: { value: bN }, bF: { value: fine.annapurna.b }, tC: { value: fine.annapurna.c }, tS: { value: fine.annapurna.f },
    tG: { value: ground }, tB: { value: borderTexture(T.nepal.bbox) }, tZ: { value: noise },
    uSunDir: { value: new THREE.Vector3(1, 0.3, 0.4).normalize() }, uSunCol: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
    uFog: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uNight: { value: 0 }, /** 0 when cloud hides the sun */ uDisc: { value: 1 }, uPic: { value: new THREE.Vector4(1.2, 1.2, 1.2, 1) },
    uFogD: { value: 0.01 }, uFogH: { value: 1.6 }, uEx: { value: 1.6 }, uShade: { value: new THREE.Vector2(0, 1) }, uMap: { value: 0 }, uT: { value: 0 }, uCloud: { value: 1 }, uHole: { value: 0 }, uWind: { value: new THREE.Vector2() },
  };
  const views = low ? null : new Views(everestPath(), EVEREST_EX), pics = views ? VIEWS : ''; if (views) Object.assign(U, views.U); // the light version keeps the live mountains
  const scene = new THREE.Scene();

  // sky
  const skyMat = new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position*100.,1.);}',
    fragmentShader: `varying vec3 d;${AIR}${pics} uniform float uNight,uT;
      vec3 h3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
      float stars(vec3 v,float n,float few){ vec3 c=floor(v*n-.5); float s=0.; // one possible star in each small cell of space
        for(int i=0;i<8;i++){ vec3 k=c+vec3(i&1,(i>>1)&1,(i>>2)&1), h=h3(k); if(h.z<few) continue; vec3 q=normalize(k+.25+.5*h)-v; float r=length(q)*n; float m=pow((h.z-few)/(1.-few),5.); s+=(.16+1.1*m)*(1.-smoothstep(.02,.05+.05*m,r))*(.86+.14*sin(uT*(1.+3.*h.x)+h.y*40.)); }
        return s; }
      void main(){vec3 v=normalize(d), col=skyCol(v); if(uNight>.01&&v.y>0.) col+=vec3(.84,.92,1.)*.36*uNight*uDisc*smoothstep(.0,.16,v.y)*(stars(v,95.,.55)+.5*stars(v,170.,.5));
      ${views ? 'if(uV.x+uV.y+uV.z>0.){ float m; vec4 k=seen(cameraPosition+normalize(d)*42.,true,m); col=mix(col,k.rgb,k.a*m); }' : ''}
      gl_FragColor=vec4(col,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), skyMat); sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

  // land
  const landMat = (hole: boolean, fan = false) => new THREE.ShaderMaterial({
    uniforms: U, defines: (hole ? { HOLE: 1 } : fan ? { FAN: 1 } : {}) as Record<string, number>,
    vertexShader: `varying vec3 vP; varying vec4 vL; ${SAMPLE} uniform float uEx,uHole;
      void main(){ vec4 w=modelMatrix*vec4(position,1.); vL=land(w.xz); w.y=vL.x*uEx; vP=w.xyz;
        #ifdef HOLE
          // the wide mesh carries on under the detailed block for a few km, sinking as it goes, so no crack can open between the two
          { vec2 q=uvIn(bF,w.xz), e=min(q,1.-q)*(bF.zw-bF.xy); w.y-=uHole*smoothstep(0.,4.,min(e.x,e.y))*.5*uEx; }
        #endif
        #ifdef FAN
          { vec2 q=w.xz-cameraPosition.xz; w.y-=dot(q,q)/${CURVE.toFixed(1)}*uEx; } // far enough to see the curve of the Earth
        #endif
        gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `varying vec3 vP; varying vec4 vL; ${SAMPLE} ${AIR} ${pics}
      uniform sampler2D tG,tB,tZ,tC,tS; uniform vec3 uAmb; uniform vec2 uShade; uniform float uMap,uHole,uNight;
      float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      void main(){
        #ifdef HOLE
          if(uHole>.5){ vec2 q=uvIn(bF,vP.xz), i=min(q,1.-q)*(bF.zw-bF.xy); if(min(i.x,i.y)>5.) discard; }
        #endif
        vec4 L=land(vP.xz); float mf=inF(vP.xz)*(1.-uMap); vec2 uf=uvIn(bF,vP.xz); vec3 form=mf>0.?texture2D(tS,uf).rgb:vec3(.5,.5,1.);
        { vec2 e=form.rg*2.-1.; vec2 fs=sign(e)*e*e*4.; L.yz=mix(L.yz,fs,mf); } vec2 uvn=uvIn(bN,vP.xz); float dist=length(vP-cameraPosition);
        vec4 z1=texture2D(tZ,vP.xz*.043), z2=texture2D(tZ,vP.xz*.31), z3=texture2D(tZ,vP.xz*1.7);
        float near=exp(-dist*.013), slope=length(L.yz);
        // break up the sampled slopes with fine ridging where the ground is steep
        vec2 dn=(vec2(z2.g-.5,z2.r-.5)*.55+vec2(z3.g-.5,z3.b-.5)*.6*near)*min(slope+.12,1.1)*(1.-uMap*.75)*1.75; vec4 z4=texture2D(tZ,vP.xz*.83+.37); dn+=(vec2(z4.b,z4.g)-.5)*.42*near*(1.-uMap)*min(slope+.1,.9); dn*=1.-mf*.72;
        vec2 sl=(L.yz+dn)*uEx; vec3 N=normalize(vec3(-sl.x,1.,-sl.y));
        vec3 g=texture2D(tG,uvn).rgb; float lum=dot(g,vec3(.3,.6,.1));
        g=mix(vec3(lum),g,mix(1.05,.8,uMap))*mix(1.6,1.5,uMap)+vec3(.008,.012,.007);
        vec3 forest=mix(vec3(.016,.031,.022),vec3(.050,.064,.038),z1.g*.7+z2.g*.5);
        float mid=smoothstep(.25,.7,L.x)*(1.-smoothstep(3.3,4.3,L.x));
        vec3 alb=mix(g,forest*1.25+g*.35,mid*.6);
        vec3 rock=mix(vec3(.075,.068,.07),vec3(.215,.19,.175),z2.r*.7+z3.g*.4);
        float rk=smoothstep(3.6,4.7,L.x+(z1.r-.5)*.9)*smoothstep(.12,.55,slope+z2.g*.25);
        { // terraces and clearings among the trees
          float open=smoothstep(.52,.66,z4.g*.55+z2.r*.45)*mid*(1.-smoothstep(1.9,2.6,L.x)); alb=mix(alb,vec3(.115,.105,.058),open*.6*(1.-uMap*.6));
          alb*=mix(1.,.48+1.04*(z4.b*.5+z3.g*.5),mid*(1.-uMap*.8)*(.35+.65*near)); }
        rock*=mix(.6,1.3,z4.b*.6+z3.b*.4);
        alb=mix(alb,rock,rk);
        float dry=smoothstep(12.,60.,(-111.+.346*vP.x)-vP.z); // north of the crest it hardly snows
        float line=mix(5.05,5.85,dry)+(z1.g-.5)*.8;
        float sn=smoothstep(line,line+.75,L.x+(z2.g-.5)*.7-max(slope-.75,0.)*.95);
        sn*=1.-smoothstep(.95,1.7,slope+(z3.g-.5)*.8*near+(z2.b-.5)*.5)*.75;
        alb=mix(alb,vec3(.80,.85,.93),sn);
        float ndl=max(dot(N,uSunDir),0.);
        float reach=smoothstep(uShade.x,uShade.y,vP.y/uEx+(z1.r-.5)*.6);
        float ao=mix(.42,1.18,L.w), shade=1.;
        if(mf>0.){ // surface, sun and sky worked out offline from the survey (blender/mountain_detail.py)
          vec3 ph=texture2D(tC,uf).rgb; // sharper than the picture itself: break rock and snow apart again along the grain of each face
          vec3 w3=vec3(vP.x,vP.y/uEx,vP.z); float ax=smoothstep(.3,.7,abs(L.y)/(abs(L.y)+abs(L.z)+1e-3)), steep=smoothstep(.40,.95,slope);
          vec4 c0=mix(texture2D(tZ,w3.xy*vec2(.34,.17)),texture2D(tZ,w3.zy*vec2(.34,.17)),ax), c1=mix(texture2D(tZ,w3.xy*vec2(1.1,.5)),texture2D(tZ,w3.zy*vec2(1.1,.5)),ax), c2=mix(texture2D(tZ,w3.xy*vec2(3.9,1.9)),texture2D(tZ,w3.zy*vec2(3.9,1.9)),ax);
          float face=c0.g*.42+c1.g*.34+c2.g*.24, flat_=z2.g*.3+z3.g*.4+z4.b*.3, det=mix(flat_,face,steep)-.5;
          float l=dot(ph,vec3(.3,.6,.1)), high=smoothstep(3.7,4.5,L.x), s0=smoothstep(.09,.60,l); float s1=smoothstep(.40,.60,s0+det*1.5);
          vec3 stone=mix(ph,vec3(.088,.085,.084),smoothstep(.10,.30,l))*clamp(1.+det*4.6,.30,2.2); vec3 firn=mix(ph,vec3(.78,.82,.88),.6)*(1.+det*.16);
          ph=mix(ph*clamp(1.+det*mix(2.1,1.2,steep),.4,1.7),mix(stone,firn,s1),high);
          vec2 kick=vec2(c1.g-.5,c0.g-.5)*steep*(1.-s1*.6)*high*1.1; L.yz+=kick*(.6+.4*near); alb=mix(alb,ph,mf); ao=mix(ao,1.,mf); shade=mix(1.,form.b,mf); }
        vec3 lit=uSunCol*ndl*reach*shade*mix(1.,ao,.35)+uAmb*(.55+.45*N.y)*ao+uSunCol*.045*reach;
        vec3 col=alb*lit;
        // map view: Nepal in colour, neighbours pale
        vec3 b=texture2D(tB,uvn).rgb; float inside=smoothstep(.35,.65,b.r);
        vec3 pale=mix(vec3(dot(col,vec3(.33))),uFog,.8);
        col=mix(col,mix(pale,col*1.12,inside),uMap);
        col=mix(col,vec3(1.),b.g*uMap*.85);
        if(uNight>.01&&uMap<.5&&L.x<2.1){ // villages and towns: small warm lights on gentle ground, more of them low in the valleys
          float flat1=(1.-smoothstep(.10,.42,slope))*(1.-smoothstep(1.3,2.1,L.x)), crowd=smoothstep(.50,.78,z1.g*.6+z2.r*.4)*flat1; vec2 g1=vP.xz/.11, c1=floor(g1); float r1=h21(c1), px=dist*.0009/.11; vec2 at=vec2(h21(c1+7.3),h21(c1+3.9))*.6+.2;
          float dot1=step(1.-.55*crowd-.012*flat1,r1)*(1.-smoothstep(.05+px*.4,.10+px*1.3,length(fract(g1)-at)))/(1.+px*px*14.); col+=vec3(1.,.66,.32)*uNight*(dot1*.62+crowd*.012); }
        col=air(col,vP,cameraPosition);
        vec2 e=min(uvn,1.-uvn)*(bN.zw-bN.xy); float edge=smoothstep(0.,60.,min(e.x,e.y));
        col=mix(uFog,col,edge);
        ${views ? 'if(uV.x+uV.y+uV.z>0.){ float m; vec4 k=seen(vP,false,m); float on=max(uV.x,uV.y); col*=mix(vec3(1.),vec3(.60,.61,.66),on*mf); k.a=max(k.a,smoothstep(55.,75.,dist)*(1.-uV.z)); if(m>0.) col=mix(col,mix(skyCol(normalize(vP-cameraPosition)),k.rgb,k.a),m); }' : ''}
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  /** Cuts a grid of points into tiles that are skipped when they are out of view. `box` gives a tile's [centre, radius]. Within a tile the triangles run in narrow bands, so neighbours reuse each other's corners. */
  const tiles = (pos: THREE.BufferAttribute, nx: number, nz: number, cols: number, rows: number, mat: THREE.Material, lift: [number, number], flip = false) => { // flip: rows run away from the viewer, so triangles turn the other way
    const all = new THREE.Group(), BAND = 14, box = new THREE.Box3(), p = new THREE.Vector3();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x0 = Math.round(c * nx / cols), x1 = Math.round((c + 1) * nx / cols), z0 = Math.round(r * nz / rows), z1 = Math.round((r + 1) * nz / rows), idx = new Uint32Array((x1 - x0) * (z1 - z0) * 6); let k = 0;
      for (let s = x0; s < x1; s += BAND) for (let j = z0; j < z1; j++) for (let i = s; i < Math.min(x1, s + BAND); i++) { const a = j * (nx + 1) + i, b = a + nx + 1; const d = flip ? b : a + 1, e = flip ? a + 1 : b; idx[k++] = a; idx[k++] = e; idx[k++] = d; idx[k++] = e; idx[k++] = b + 1; idx[k++] = d; }
      box.makeEmpty(); for (let j = z0; j <= z1; j += Math.max(1, (z1 - z0) >> 2)) for (let i = x0; i <= x1; i += Math.max(1, (x1 - x0) >> 2)) for (const y of lift) box.expandByPoint(p.set(pos.getX(j * (nx + 1) + i), y, pos.getZ(j * (nx + 1) + i))); for (const i of [x0, x1]) for (const y of lift) box.expandByPoint(p.set(pos.getX(z1 * (nx + 1) + i), y, pos.getZ(z1 * (nx + 1) + i)));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius *= 1.06; all.add(new THREE.Mesh(g, mat));
    }
    scene.add(all); return all;
  };
  const dress = (g: THREE.Group, m: THREE.Material) => { for (const c of g.children) (c as THREE.Mesh).material = m; };
  /** focus: [x, z] in 0-1 where the mesh is packed tighter, so skylines stay sharp where the camera looks. */
  const patch = (b: THREE.Vector4, nx: number, nz: number, mat: THREE.Material, focus?: [number, number]) => {
    const g = new THREE.PlaneGeometry(b.z - b.x, b.w - b.y, nx, nz); g.rotateX(-Math.PI / 2); g.translate((b.x + b.z) / 2, 0, (b.y + b.w) / 2);
    if (focus) { // squeeze rows and columns towards the focus
      const pull = (u: number, c: number) => { const k = 0.62, d = u < c ? c : 1 - c, t = (u - c) / d; return c + d * t * (1 - k + k * t * t); }, p = g.attributes.position as THREE.BufferAttribute, w = b.z - b.x, h = b.w - b.y;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, b.x + w * pull((p.getX(i) - b.x) / w, focus[0]), 0, b.y + h * pull((p.getZ(i) - b.y) / h, focus[1]));
    }
    return tiles(g.attributes.position as THREE.BufferAttribute, nx, nz, Math.round(nx / 90), Math.round(nz / 90), mat, [-3, 16]);
  };
  const open = landMat(true), wide = patch(bN, low ? 580 : 870, low ? 306 : 460, open);
  const coarse = patch(bN, 420, 222, open);
  const solid = landMat(false);
  const near = { annapurna: patch(fine.annapurna.b, low ? 490 : 1050, low ? 304 : 650, solid, [0.46, 0.42]), everest: patch(fine.everest.b, low ? 535 : 1120, low ? 304 : 636, solid, [0.70, 0.42]) };

  // distance to the ground, for deciding what each rendered view can and cannot see
  const probe = (m: THREE.ShaderMaterial) => new THREE.ShaderMaterial({ uniforms: U, defines: m.defines, vertexShader: m.vertexShader, fragmentShader: `varying vec3 vP; ${SAMPLE} uniform float uHole; void main(){
        #ifdef HOLE
          vec2 q=uvIn(bF,vP.xz), i=min(q,1.-q)*(bF.zw-bF.xy); if(min(i.x,i.y)>5.) discard;
        #endif
        gl_FragColor=vec4(length(vP-cameraPosition)); }` });
  const probes = views ? [probe(open), probe(solid)] : [], grey = new THREE.Color();
  const depth = (gl: THREE.WebGLRenderer, cam: THREE.Camera, to: THREE.WebGLRenderTarget) => {
    const keep = { t: gl.getRenderTarget(), c: gl.getClearColor(grey).clone(), a: gl.getClearAlpha(), auto: gl.autoClear }, show = scene.children.map((o) => o.visible); scene.children.forEach((o) => { o.visible = o === coarse || o === near.everest; }); U.uHole.value = 1;
    dress(coarse, probes[0]); dress(near.everest, probes[1]); gl.setRenderTarget(to); gl.setClearColor(0xffffff, 1); gl.setClearColor(new THREE.Color(400, 400, 400), 1); gl.autoClear = true; gl.render(scene, cam);
    dress(coarse, open); dress(near.everest, solid); scene.children.forEach((o, i) => { o.visible = show[i]; }); gl.setRenderTarget(keep.t); gl.setClearColor(keep.c, keep.a); gl.autoClear = keep.auto;
  };

  // cloud lying in the valleys: stacked sheets that thin out with height and stop at the hillsides
  const N = low ? 8 : 14, clouds = new THREE.Group(), cg = new THREE.PlaneGeometry(420, 420, 1, 1); cg.rotateX(-Math.PI / 2);
  for (let i = 0; i < N; i++) {
    const k = i / (N - 1);
    const m = new THREE.Mesh(cg, new THREE.ShaderMaterial({
      uniforms: { ...U, uK: { value: k }, uY: { value: 2.0 + k * 1.35 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `varying vec3 vP; uniform float uEx,uY; void main(){ vec4 w=modelMatrix*vec4(position,1.); w.y=uY*uEx; vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `varying vec3 vP; ${SAMPLE} ${AIR} uniform sampler2D tZ; uniform float uK,uY,uT,uCloud; uniform vec2 uWind; uniform vec3 uAmb;
        float den(vec2 p){ vec2 q=p+uWind; return texture2D(tZ,q*.0105,2.2).r*.6+texture2D(tZ,q*.019+.3,2.2).a*.24+texture2D(tZ,q*.041+.6,1.6).r*.16; }
        void main(){
          float n=den(vP.xz), h=land(vP.xz).x; float th=mix(.40,.655,pow(uK,.8));
          float a=smoothstep(th,th+.1,n)*smoothstep(-.02,.55,uY-h);
          float d=length(vP-cameraPosition); a*=smoothstep(.012,.08,abs(vP.y-cameraPosition.y)/d); a*=smoothstep(.5,5.,d)*(1.-smoothstep(130.,205.,d))*uCloud;
          if(a<.004) discard;
          float l=clamp((n-den(vP.xz+uSunDir.xz*2.2))*5.+.5,0.,1.);
          vec3 c=mix(uAmb*.95,uAmb*1.05+uSunCol*.3,clamp(l*.55+uK*.62-.12,0.,1.));
          c=air(c,vP,cameraPosition);
          gl_FragColor=vec4(c,a*mix(.5,.3,uK));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    m.frustumCulled = false; m.renderOrder = 1 + i; clouds.add(m);
  }
  scene.add(clouds);

  const pick = (h: Float32Array, t: Grid, lon: number, lat: number) => {
    const x = clamp(Math.round((lon - t.bbox[0]) / (t.bbox[2] - t.bbox[0]) * t.w), 0, t.w - 1), y = clamp(Math.round((t.bbox[3] - lat) / (t.bbox[3] - t.bbox[1]) * t.h), 0, t.h - 1); return h[y * t.w + x];
  };
  const inside = (b: Box, lon: number, lat: number) => lon > b[0] && lon < b[2] && lat > b[1] && lat < b[3];
  /** Ground height in km at a place. */
  const heightAt = (lon: number, lat: number) => (inside(T.annapurna.bbox, lon, lat) ? pick(hA, T.annapurna, lon, lat) : inside(T.everest.bbox, lon, lat) ? pick(hE, T.everest, lon, lat) : pick(hN, T.nepal, lon, lat));
  /** The highest sample close to a peak's listed position: [lon, lat, km]. */
  const summit = (lon: number, lat: number) => { let best = [lon, lat, -1]; for (let a = -0.02; a <= 0.02; a += 0.0014) for (let b = -0.02; b <= 0.02; b += 0.0014) { const h = heightAt(lon + a, lat + b); if (h > best[2]) best = [lon + a, lat + b, h]; } return best; };

  // The whole range, Dhaulagiri to Kanchenjunga, for looking out from any scheduled flight. It loads once the page is up.
  // Its mesh is a fan opening from the aircraft, so distant ridges get as many points across the picture as near ones.
  let fan: THREE.Group | undefined, hR: Float32Array | undefined, asked: Promise<void> | undefined, lost = false; const fanMat = landMat(false, true);
  const fanMesh = () => {
    const nx = low ? 520 : 1180, rows: number[] = []; for (let i = 0, n = low ? 50 : 110; i < n; i++) rows.push(1.2 * Math.pow(28 / 1.2, i / n)); for (let r = 28, d = low ? 0.42 : 0.19; r < 135; r += d) rows.push(r); for (let i = 0, n = low ? 40 : 90; i <= n; i++) rows.push(135 * Math.pow(260 / 135, i / n));
    const nz = rows.length, pos = new Float32Array((nx + 1) * nz * 3), half = 72 * Math.PI / 180;
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i <= nx; i++) { const a = (i / nx * 2 - 1) * half; pos[k++] = Math.sin(a) * rows[j]; pos[k++] = 0; pos[k++] = -Math.cos(a) * rows[j]; }
    const m = tiles(new THREE.BufferAttribute(pos, 3), nx, nz - 1, 14, 5, fanMat, [-9, 16], true); m.visible = false; return m;
  };
  const loadRange = (gl: THREE.WebGLRenderer, done: () => void) => asked ??= (async () => {
    const t = T.range, [h, c, f] = await Promise.all([unpack('range', t), tex(`/terrain/range_colour${z}.webp`), tex(`/terrain/range_form${z}.webp`)]); hR = h; let g = h, q = t;
    if (low) { const w = t.w >> 1, H = t.h >> 1; g = new Float32Array(w * H); for (let j = 0; j < H; j++) for (let i = 0; i < w; i++) g[j * w + i] = Math.max(h[2 * j * t.w + 2 * i], h[2 * j * t.w + 2 * i + 1], h[(2 * j + 1) * t.w + 2 * i], h[(2 * j + 1) * t.w + 2 * i + 1]); q = { ...t, w, h: H }; }
    for (const p of [c, f]) { p.flipY = false; p.anisotropy = 16; p.needsUpdate = true; } c.colorSpace = THREE.SRGBColorSpace;
    const made = await heightTexture(g, q, true); for (const p of [made, c, f]) { gl.initTexture(p); await breathe(); } fan = fanMesh(); fine.range = { t: made, b: box(t.bbox), c, f }; done();
  })().catch((e) => { console.warn('The full range did not load', e); lost = true; }); // the seat view then falls back to the plain map of Nepal
  const groundAt = (lon: number, lat: number) => (hR && inside(T.range.bbox, lon, lat) ? pick(hR, T.range, lon, lat) : heightAt(lon, lat));

  let active: Range = 'annapurna';
  return {
    scene, U, sky, clouds, heightAt, groundAt, summit, views, depth, loadRange,
    get ranged() { return !!fine.range; }, get settled() { return lost || !!fine.range; },
    /** Opens the fan of mountains from this spot, facing `yaw` (0 = north, turning right). It stays put while the aircraft drifts, so ridges do not shimmer. */
    spread(x: number, z: number, yaw: number, now: boolean) { if (fan && (now || Math.hypot(fan.position.x - x, fan.position.z - z) > 14)) { fan.position.set(x, 0, z); fan.rotation.y = -yaw; } },
    /** Which detailed block of mountains is in play. */
    use(r: Range) { const q = fine[r]; if (r === active || !q) return; active = r; U.tF.value = q.t; U.bF.value = q.b; U.tC.value = q.c; U.tS.value = q.f; },
    view(isMap: boolean, cam: THREE.Vector3) {
      const far = active === 'range' && !!fan; if (fan) fan.visible = far; wide.visible = isMap; coarse.visible = !isMap && !far; U.uHole.value = isMap ? 0 : 1; near.annapurna.visible = !isMap && active === 'annapurna'; near.everest.visible = !isMap && active === 'everest';
      clouds.visible = U.uCloud.value > 0.01; clouds.position.set(cam.x, 0, cam.z);
      const y = cam.y / U.uEx.value; // draw the sheets back to front from either side
      for (const m of clouds.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]) m.renderOrder = 20 - Math.abs(m.material.uniforms.uY.value - y) * 4;
    },
    dispose() {
      views?.dispose(); probes.forEach((m) => m.dispose());
      scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); ([] as THREE.Material[]).concat(m.material).forEach((q) => q.dispose()); } });
      for (const u of Object.values(U)) if ((u.value as THREE.Texture)?.isTexture) (u.value as THREE.Texture).dispose();
      fanMat.dispose(); for (const f of Object.values(fine)) { f.t.dispose(); f.c.dispose(); f.f.dispose(); }
    },
  };
}
