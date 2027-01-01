// Real volume clouds. Each pixel walks a ray through a 3D noise field, gathering light as it goes.
// They are drawn small, off screen, then laid over the mountains.
import * as THREE from 'three';
import { resolve, url } from '../lib/assets';
import { quality } from '../lib/quality';
import { AIR, SAMPLE, type World } from './world';

const N = 96, M = 32;
const volume = (d: Uint8Array<ArrayBuffer>, n: number) => { const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t; };

export async function buildClouds(world: World) {
  const raw = new Uint8Array(await (await fetch(resolve(url('/terrain/cloud.bin')))).arrayBuffer());
  const buf = raw[0] === 0x1f && raw[1] === 0x8b ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : raw;
  const steps = quality.low ? 24 : 42, scale = quality.low ? 0.4 : 0.5, most = quality.low ? 0.10e6 : 0.30e6; // soft things need few pixels: never march more rays than this
  const own = { nB: { value: volume(buf.slice(0, N ** 3), N) }, nD: { value: volume(buf.slice(N ** 3, N ** 3 + M ** 3), M) }, uAmount: { value: 0 }, uCover: { value: 0.5 }, uBand: { value: new THREE.Vector2(2.2, 3.7) }, uInv: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uSeed: { value: 0 } };
  const march = new THREE.ShaderMaterial({
    uniforms: { ...world.U, ...own }, depthTest: false, depthWrite: false, defines: { STEPS: steps },
    vertexShader: 'varying vec2 q; void main(){ q=position.xy; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `precision highp sampler3D; varying vec2 q; ${SAMPLE} ${AIR}
      uniform sampler3D nB,nD; uniform mat4 uInv; uniform vec3 uEye,uAmb; uniform vec2 uBand,uWind; uniform float uAmount,uCover,uSeed;
      float dens(vec3 p,bool fine){ // p.y in true km
        float h=(p.y-uBand.x)/(uBand.y-uBand.x); if(h<=0.||h>=1.) return 0.;
        vec3 w=vec3(p.x+uWind.x*6.,p.y*1.15,p.z+uWind.y*6.);
        float big=texture(nB,w*.031+vec3(.2,.0,.6)).r;                       // where the towers stand
        float n=texture(nB,w*.105).r;
        float shape=smoothstep(0.,.16,h)*(1.-smoothstep(mix(.25,.92,big),1.,h));
        float d=(n*.62+big*.5)*shape-(1.-uCover)*.74; if(d<=0.) return 0.;
        if(fine) d-=(1.-texture(nD,w*.62).r)*.17*(1.-smoothstep(0.,.45,d))+(1.-texture(nB,w*.41).r)*.10;
        return clamp(d*3.1,0.,1.);
      }
      float hg(float c,float g){ float k=1.+g*g-2.*g*c; return (1.-g*g)/(4.*3.14159*pow(k,1.5)); }
      void main(){
        vec4 f=uInv*vec4(q,1.,1.); vec3 rd=normalize(f.xyz/f.w-uEye), ro=uEye; float lo=uBand.x*uEx, hi=uBand.y*uEx;
        float a=(lo-ro.y)/rd.y,b=(hi-ro.y)/rd.y; float t0=max(min(a,b),0.),t1=max(a,b); if(abs(rd.y)<1e-4){ t0=0.; t1=ro.y>lo&&ro.y<hi?120.:-1.; }
        t1=min(t1,150.); if(t1<=t0||uAmount<=0.){ gl_FragColor=vec4(0.); return; }
        float mu=dot(rd,uSunDir), ph=mix(hg(mu,.66),hg(mu,-.18),.42)*3.2+.32;
        float j=fract(52.9829189*fract(dot(gl_FragCoord.xy+uSeed*5.588,vec2(.06711056,.00583715))));
        // steps grow with distance so near billows stay crisp
        float span=t1-t0, T=1., depth=0., wsum=0.; vec3 L=vec3(0.); vec3 sunC=uSunCol*1.55, skyC=uAmb*1.05+uFog*.18;
        for(int i=0;i<STEPS;i++){
          float u=(float(i)+j)/float(STEPS), s=t0+span*u*u*.75+span*u*.25, ds=span*(1.5*u+.25)/float(STEPS); vec3 p=ro+rd*s; vec3 k=vec3(p.x,p.y/uEx,p.z);
          if(k.y<5.2&&land(k.xz).x>k.y) break;
          float d=dens(k,s<34.); if(d<=.003) continue; d*=1.-smoothstep(95.,150.,s);
          float od=0.; for(int m=1;m<=3;m++){ float r=float(m)*float(m)*.13; od+=dens(k+vec3(uSunDir.x,uSunDir.y/uEx,uSunDir.z)*r,false)*r*1.5; }
          float beer=exp(-od*4.6)+.28*exp(-od*1.1), powder=1.-.72*exp(-d*5.5);
          float hgt=clamp((k.y-uBand.x)/(uBand.y-uBand.x),0.,1.);
          vec3 c=sunC*beer*ph*powder+skyC*mix(.42,1.12,hgt);
          float al=1.-exp(-d*ds*7.5); L+=T*al*c; depth+=s*T*al; wsum+=T*al; T*=1.-al; if(T<.015){ T=0.; break; }
        }
        float A=(1.-T); if(A<=.001){ gl_FragColor=vec4(0.); return; }
        vec3 far=air(L/max(A,1e-3),ro+rd*(depth/max(wsum,1e-3)),ro); gl_FragColor=vec4(far*A,A)*uAmount;
      }`,
  });
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const small = new THREE.Scene(), eye = new THREE.Camera(), full = new THREE.Mesh(tri, march); full.frustumCulled = false; small.add(full);
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const lay = new THREE.Mesh(tri, new THREE.ShaderMaterial({
    uniforms: { t: { value: rt.texture }, px: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true,
    vertexShader: 'varying vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }',
    // a small tent blur hides the dither left by the ray march
    fragmentShader: 'varying vec2 u; uniform sampler2D t; uniform vec2 px; void main(){ vec4 c=texture2D(t,u)*.25; c+=(texture2D(t,u+px*vec2(1.,0.))+texture2D(t,u-px*vec2(1.,0.))+texture2D(t,u+px*vec2(0.,1.))+texture2D(t,u-px*vec2(0.,1.)))*.125; c+=(texture2D(t,u+px)+texture2D(t,u-px)+texture2D(t,u+px*vec2(1.,-1.))+texture2D(t,u-px*vec2(1.,-1.)))*.0625; gl_FragColor=c;\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  })); lay.frustumCulled = false; lay.renderOrder = 60; world.scene.add(lay);
  const m = new THREE.Matrix4(); let frame = 0;
  return {
    /** amount 0 to 1; cover is how much of the sky they fill; band is base and top in km. */
    draw(gl: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera, amount: number, cover: number, band: [number, number]) {
      lay.visible = amount > 0.004; if (!lay.visible) return; const s = gl.getDrawingBufferSize(new THREE.Vector2()), f = Math.min(scale, Math.sqrt(most / (s.x * s.y))), w = Math.max(2, Math.round(s.x * f)), h = Math.max(2, Math.round(s.y * f)); if (rt.width !== w || rt.height !== h) { rt.setSize(w, h); lay.material.uniforms.px.value.set(1 / w, 1 / h); }
      own.uAmount.value = amount; own.uCover.value = cover; own.uBand.value.set(...band); own.uEye.value.copy(cam.position); own.uInv.value.copy(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)).invert(); own.uSeed.value = quality.still ? 0 : (frame = (frame + 1) % 16);
      const old = gl.getRenderTarget(), auto = gl.autoClear, tone = gl.toneMapping; gl.toneMapping = THREE.NoToneMapping; gl.setRenderTarget(rt); gl.setClearColor(0, 0); gl.clear(); gl.render(small, eye); gl.setRenderTarget(old); gl.autoClear = auto; gl.toneMapping = tone;
    },
    dispose() { rt.dispose(); march.dispose(); lay.material.dispose(); tri.dispose(); own.nB.value.dispose(); own.nD.value.dispose(); world.scene.remove(lay); },
  };
}
export type Clouds = Awaited<ReturnType<typeof buildClouds>>;
