import { useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { url } from '../lib/assets';

export const GROUND = -2.56; // metres below the aircraft's datum; the wheels rest here

/** Soft contact shadow, ray traced in Blender from the parked aircraft. BuddhaScene keeps it under the wheels, and it thins out as they leave the ground. */
export const contact = { uContact: { value: null as THREE.Texture | null }, uAt: { value: new THREE.Vector2() }, uYaw: { value: 0 }, uOn: { value: 1 } };

/** Concrete apron that turns to grass and then fades into the valley. Lives in the aircraft's scene, in metres. */
export function Tarmac() {
  const [map, normalMap, roughnessMap, soft] = useTexture([url('/textures/apron_color.webp'), url('/textures/apron_normal.webp'), url('/textures/apron_orm.webp'), url('/textures/contact.webp')]);
  const material = useMemo(() => {
    for (const t of [map, normalMap, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; t.needsUpdate = true; }
    map.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, metalness: 0, transparent: true, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.6 }); contact.uContact.value = soft;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, contact);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvG = position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vG; uniform sampler2D uContact; uniform vec2 uAt; uniform float uYaw,uOn;
        float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y); }
        float line(float d,float w,float aa){ return 1.-smoothstep(w-aa,w+aa,abs(d)); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        float R=length(vG), px=max(fwidth(vG.x),fwidth(vG.y));
        float macro=vn(vG*.045)*.6+vn(vG*.17+9.)*.4;
        diffuseColor.rgb*=mix(.74,1.12,macro);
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
        float edge=min(smoothstep(80.,92.,max(abs(vG.x)*.8,abs(vG.y))+ragged),max(strip,smoothstep(1500.,1520.,abs(vG.x))));
        float runway=smoothstep(95.,112.,abs(vG.x)*.8+ragged)*(1.-strip); diffuseColor.rgb*=mix(vec3(1.),vec3(.62,.63,.66),runway);
        float dash=line(vG.y,.45,.03+px)*step(fract(vG.x/50.),.6)*runway, side=line(abs(vG.y)-21.,.45,.03+px)*runway; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.70,.70,.68),max(dash,side)*mix(.6,.95,wear));
        vec3 grass=mix(vec3(.050,.066,.022),vec3(.135,.130,.050),vn(vG*.02)*.6+vn(vG*.31)*.4);
        diffuseColor.rgb=mix(diffuseColor.rgb,grass,edge);
        diffuseColor.a*=1.-smoothstep(900.,2600.,R);`)
        .replace('#include <aomap_fragment>', `
        vec2 cq=vG-uAt; float cc=cos(uYaw),cs=sin(uYaw); cq=vec2(cc*cq.x-cs*cq.y,cs*cq.x+cc*cq.y); vec2 cu=vec2((cq.x+1.)/44.+.5,.5-cq.y/36.);
        float sky=all(greaterThan(cu,vec2(0.)))&&all(lessThan(cu,vec2(1.)))?texture2D(uContact,cu).r:1.; sky=mix(1.,sky*sky,uOn);
        reflectedLight.indirectDiffuse*=sky; reflectedLight.indirectSpecular*=sky; reflectedLight.directDiffuse*=mix(1.,sky,.45);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor*mix(.82,1.08,macro),1.,edge);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(mix(normal,nonPerturbedNormal,smoothstep(20.,120.,R)));');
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
