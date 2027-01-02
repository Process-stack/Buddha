import { useEffect, useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { url } from '../lib/assets';

export const GROUND = -2.56; // metres below the aircraft's datum; the wheels rest here

/** Soft contact shadow, ray traced in Blender from the parked aircraft. BuddhaScene keeps it under the wheels, and it thins out as they leave the ground. */
export const contact = { uContact: { value: null as THREE.Texture | null }, uAt: { value: new THREE.Vector2() }, uYaw: { value: 0 }, uOn: { value: 1 }, /** how low and warm the sun is */ uLow: { value: 1 }, /** how much rain is falling */ uRain: { value: 0 }, /** 1 when cloud hides a daytime sun */ uDull: { value: 0 } };

/** Night lights on the ground: white along the runway edges, green where it begins, and a lamp mast by the stand. */
export function NightLights({ on }: { on: { value: number } }) {
  const kit = useMemo(() => {
    const at: number[] = [], col: number[] = [], put = (x: number, z: number, c: [number, number, number]) => { at.push(x, GROUND + 0.35, z); col.push(...c); };
    for (let x = 130; x <= 1730; x += 60) for (const z of [-22.4, 22.4]) for (const e of [1, -1]) put(x * e, z, x > 1400 ? [1, 0.62, 0.18] : [1, 0.86, 0.62]); for (let z = -19; z <= 19; z += 3.8) put(118, z, [0.1, 1, 0.35]);
    for (let x = -96; x <= 96; x += 16) put(x, 26, [0.16, 0.34, 1]); // blue along the taxiway
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.ShaderMaterial({ uniforms: { uOn: on, uH: { value: 800 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      vertexShader: 'varying vec3 c; uniform float uH; void main(){ c=color; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=clamp(uH*projectionMatrix[1][1]*1.5/-p.z,4.5,60.); }',
      fragmentShader: 'varying vec3 c; uniform float uOn; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=exp(-r*r*16.)*3.2+exp(-r*3.4)*.34*(1.-smoothstep(.6,1.,r)); gl_FragColor=vec4(c*a*uOn,1.); }' });
    return { g, m };
  }, [on]);
  useEffect(() => () => { kit.g.dispose(); kit.m.dispose(); }, [kit]);
  return <points geometry={kit.g} material={kit.m} frustumCulled={false} renderOrder={5} onBeforeRender={(gl) => { kit.m.uniforms.uH.value = gl.getDrawingBufferSize(VP).y / 2; }} />;
}
const VP = new THREE.Vector2();

/** Smoke streaming from the main wheels as they touch. Driven by the scroll, so it also plays backwards. */
export const puff = { uAge: { value: 1 }, uWay: { value: 1 }, uLit: { value: new THREE.Color(1, 1, 1) } };
export function TyreSmoke({ at }: { at: number }) {
  const kit = useMemo(() => {
    const n = 260, p = new Float32Array(n * 3), s = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const r = (k: number) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); }; p.set([(i / n) * 96 + r(1) * 1.5, GROUND + 0.2, (i % 2 ? 2.05 : -2.05) + (r(2) - 0.5) * 0.7], i * 3); s.set([r(3), r(4), r(5)], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('seed', new THREE.BufferAttribute(s, 3));
    const m = new THREE.ShaderMaterial({ uniforms: { ...puff, uH: { value: 800 }, uAt: { value: at } }, transparent: true, depthWrite: false,
      vertexShader: 'attribute vec3 seed; varying float vA; uniform float uAge,uWay,uH,uAt; void main(){ float born=position.x*.0035, t=clamp((uAge-born)/.55,0.,1.), g=sqrt(t); vec3 q=vec3(uWay*(position.x-uAt+g*(3.+seed.x*9.)), position.y+g*(.5+seed.y*3.2), position.z+sign(position.z)*g*(1.+seed.z*4.)); vA=(1.-t)*(1.-t)*smoothstep(0.,.05,t)*(1.-position.x/125.); vec4 p=modelViewMatrix*vec4(q,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(uH*projectionMatrix[1][1]*(.9+g*(4.6+seed.x*4.2))/-p.z,420.); }',
      fragmentShader: 'varying float vA; uniform vec3 uLit; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(uLit,vA*.30*pow(max(0.,1.-r*r),2.)); }' });
    return { g, m };
  }, [at]);
  useEffect(() => () => { kit.g.dispose(); kit.m.dispose(); }, [kit]);
  return <points geometry={kit.g} material={kit.m} frustumCulled={false} renderOrder={6} onBeforeRender={(gl) => { kit.m.uniforms.uH.value = gl.getDrawingBufferSize(VP).y / 2; }} />;
}

/** Concrete apron that turns to grass and then fades into the valley. Lives in the aircraft's scene, in metres. */
export function Tarmac() {
  const [map, normalMap, roughnessMap, soft] = useTexture([url('/textures/apron_color.webp'), url('/textures/apron_normal.webp'), url('/textures/apron_orm.webp'), url('/textures/contact.webp')]);
  const material = useMemo(() => {
    for (const t of [map, normalMap, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; t.needsUpdate = true; }
    map.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, metalness: 0, transparent: true, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.85 }); contact.uContact.value = soft;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, contact);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvG = position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vG; uniform sampler2D uContact; uniform vec2 uAt; uniform float uYaw,uOn,uLow,uRain,uDull;
        float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y); }
        float line(float d,float w,float aa){ return 1.-smoothstep(w-aa,w+aa,abs(d)); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        float R=length(vG), px=max(fwidth(vG.x),fwidth(vG.y));
        float macro=vn(vG*.045)*.6+vn(vG*.17+9.)*.4;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.125,.123,.118),smoothstep(.03,.14,px)); // no tiling pattern from the air
        diffuseColor.rgb*=mix(.74,1.12,macro);
        // after rain: dark slate, with shallow water standing in the low spots
        float low=vn(vG*.085+3.)*.55+vn(vG*.23+11.)*.3+vn(vG*.9)*.15, wet=smoothstep(.34,.78,low)*(1.-smoothstep(60.,240.,R)*.5); wet=mix(wet,1.,uRain*.72);
        diffuseColor.rgb*=mix(vec3(.50,.53,.62),vec3(.26,.28,.35),wet);
        // taxi line: yellow on a worn dark edge
        float bend=vG.y;
        float wear=smoothstep(.25,.6,vn(vG*2.3)*.6+vn(vG*9.)*.4);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045),line(bend,.24,.02+px)*.75);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.50,.045),line(bend,.09,.012+px)*mix(.55,.95,wear)*(1.-smoothstep(100.,125.,abs(vG.x))));
        float stop=line(vG.x-10.05,.13,.012+px)*step(abs(vG.y),1.6);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72,.70,.66),stop*.85*mix(.6,1.,wear));
        // rubber where the main wheels roll in
        float tyre=(line(abs(vG.y)-2.05,.42,.25))*smoothstep(-1.,-14.,vG.x)*smoothstep(-90.,-20.,vG.x);
        diffuseColor.rgb*=1.-.38*tyre*(.5+.5*vn(vec2(vG.x*.3,vG.y*7.)));
        // grass past the edge of the concrete, then haze
        float ragged=vn(vG*.12)*9., strip=smoothstep(22.5,23.5,abs(vG.y)+ragged*.08);
        float edge=min(smoothstep(80.,92.,max(abs(vG.x)*.8,abs(vG.y))+ragged*.12),max(strip,smoothstep(1500.,1520.,abs(vG.x))));
        float runway=smoothstep(95.,112.,abs(vG.x)*.8+ragged)*(1.-strip); diffuseColor.rgb*=mix(vec3(1.),vec3(.62,.63,.66),runway);
        float dash=line(vG.y,.45,.03+px)*step(fract(vG.x/50.),.6)*runway, side=line(abs(vG.y)-21.,.45,.03+px)*runway; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.70,.70,.68),max(dash,side)*mix(.6,.95,wear));
        vec3 grass=mix(vec3(.050,.066,.022),vec3(.135,.130,.050),vn(vG*.02)*.6+vn(vG*.31)*.4);
        // the patchwork of small fields around Pokhara, with hedges and tin roofs
        vec2 fr=mat2(.92,-.39,.39,.92)*vG+vec2(vn(vG*.006),vn(vG*.006+7.))*60.; vec2 fc=floor(fr/vec2(27.,17.)), ff=fract(fr/vec2(27.,17.)); float kind=h2(fc+3.1);
        vec3 field=kind<.4?vec3(.066,.082,.030):kind<.65?vec3(.115,.108,.048):kind<.85?vec3(.082,.092,.036):vec3(.098,.082,.048); field*=.75+.5*vn(vG*.35);
        vec2 hd=min(ff,1.-ff)*vec2(27.,17.); field=mix(vec3(.020,.032,.014),field,smoothstep(.8,2.6+px,min(hd.x,hd.y)+vn(vG*.2)*2.));
        float town=smoothstep(.52,.70,vn(vG*.0032+4.)); vec2 hc=floor(fr/9.), hf=fract(fr/9.); float roof=step(.46,h2(hc+9.7))*step(.16,hf.x)*step(hf.x,.80)*step(.2,hf.y)*step(hf.y,.78);
        vec3 tin=mix(vec3(.34,.33,.33),mix(vec3(.24,.085,.055),vec3(.11,.19,.30),step(.6,h2(hc+2.2))),step(.45,h2(hc+5.5))); field=mix(field,tin*.55,roof*town*.8);
        grass=mix(grass,field,smoothstep(150.,260.,max(abs(vG.x)*.12,abs(vG.y))));
        diffuseColor.rgb=mix(diffuseColor.rgb,grass,edge);
        diffuseColor.a*=1.-smoothstep(900.,2600.,R);`)
        .replace('#include <aomap_fragment>', `
        vec2 cq=vG-uAt; float cc=cos(uYaw),cs=sin(uYaw); cq=vec2(cc*cq.x-cs*cq.y,cs*cq.x+cc*cq.y); vec2 cu=vec2((cq.x+1.)/44.+.5,.5-cq.y/36.);
        float sky=all(greaterThan(cu,vec2(0.)))&&all(lessThan(cu,vec2(1.)))?texture2D(uContact,cu).r:1.; sky=mix(1.,sky*sky,uOn);
        reflectedLight.indirectDiffuse*=sky; reflectedLight.indirectSpecular*=sky*mix(mix(vec3(1.),vec3(1.36,.96,.94),uLow),vec3(1.),edge)*(1.-max(uRain*.5,uDull*.6)); reflectedLight.directSpecular*=1.-.85*uDull; // the low sun in the wet ground
        reflectedLight.directDiffuse*=mix(1.,sky,.45);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(mix(roughnessFactor*mix(.66,.84,macro),mix(.30,.44,uRain),wet*.85),1.,edge);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(mix(normal,nonPerturbedNormal,max(wet*.55,smoothstep(20.,120.,R))));');
    };
    return m;
  }, [map, normalMap, roughnessMap, soft]);
  const geometry = useMemo(() => {
    const g = new THREE.CircleGeometry(2600, 128).rotateX(-Math.PI / 2), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 12, -p.getZ(i) / 12);
    return g;
  }, []);
  return <mesh geometry={geometry} material={material} position-y={GROUND} receiveShadow renderOrder={-2} />;
}
