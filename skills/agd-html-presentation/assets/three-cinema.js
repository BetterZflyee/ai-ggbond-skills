import * as THREE from 'three';

const FULLSCREEN_VERT = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';

const NOISE_GLSL = `
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=mat2(1.6,-1.2,1.2,1.6)*p+1.7;a*=.5;}return s;}
float ss(float a,float b,float x){return smoothstep(a,b,x);}
`;

const TRANSITION_FRAG = `precision highp float;varying vec2 vUv;
uniform sampler2D tA,tB;uniform float p,time,aspect;uniform vec2 bridgeA,bridgeB;uniform int mode;${NOISE_GLSL}
vec3 A(vec2 u){return texture2D(tA,clamp(u,0.,1.)).rgb;}
vec3 B(vec2 u){return texture2D(tB,clamp(u,0.,1.)).rgb;}
void main(){vec2 u=vUv;vec3 c;
 if(p<=.00001){gl_FragColor=vec4(A(u),1.);return;}
 if(p>=.99999){gl_FragColor=vec4(B(u),1.);return;}
 if(mode==0){
   // Portal iris anchored to projected focal bridge
   vec2 d=(u-mix(bridgeA,bridgeB,p))*vec2(aspect,1.);
   float r=length(d)+.025*fbm(u*6.+time*.2);
   float rad=mix(.0,length(vec2(aspect,1.))*1.15,ss(.0,.95,p));
   float mask=1.-ss(rad-.04,rad+.04,r);
   vec2 warp=normalize(d+1e-4)*exp(-abs(r-rad)*26.)*.02*sin(p*3.14159);
   c=mix(A(u+warp),B(u-warp),mask);
   c+=vec3(.75,.9,.98)*exp(-abs(r-rad)*90.)*.35*sin(p*3.14159);
 } else if(mode==1){
   // Optical refraction wash
   float front=p*1.6-.3;float wave=.08*sin(u.y*9.+time*.6)+.05*(fbm(u*4.5+p)-.5);
   float d=u.x-front+wave;float h=exp(-d*d*55.)*(.6+.4*fbm(u*11.-p));
   float dx=(fbm(u*11.+vec2(.01,0.)-p)-fbm(u*11.-vec2(.01,0.)-p))*.26;
   vec2 warp=vec2(dx,sin(u.x*18.+p*6.)*.025)*h;
   c=mix(A(u+warp),B(u-warp),1.-ss(-.07,.07,d));
   c=mix(c,vec3(.78,.86,.94),clamp(h*.45,0.,.65));
 } else if(mode==2){
   // Radial depth pull toward focal anchor
   vec2 hub=mix(bridgeA,bridgeB,p);float m=sin(p*3.14159265);
   vec2 au=hub+(u-hub)*(1.+.12*m),bu=hub+(u-hub)/(1.+.08*m);
   c=mix(A(au),B(bu),ss(.1,.9,p));
 } else {
   // Smooth luminance dissolve with subtle optical softness
   float q=ss(.05,.95,p);
   c=mix(A(u),B(u),q);
 }
 gl_FragColor=vec4(max(c,0.),1.);
}`;

const FOCUS_FRAG = `precision highp float;varying vec2 vUv;
uniform sampler2D image,depth;uniform float nearZ,farZ,focusDistance,aperture,aspect;
float viewDistance(float d){float z=d*2.-1.;return 2.*nearZ*farZ/(farZ+nearZ-z*(farZ-nearZ));}
void main(){
 float z=viewDistance(texture2D(depth,vUv).x);
 float coc=min(.01,max(0.,abs(z-focusDistance)/max(z,.1)-.18)*aperture);
 if(coc<.0004){gl_FragColor=vec4(texture2D(image,vUv).rgb,1.);return;}
 vec2 scale=vec2(1./aspect,1.)*coc;
 vec3 c=texture2D(image,vUv).rgb*.25;
 for(int i=0;i<9;i++){
   float a=float(i)*2.399963;float r=sqrt((float(i)+.5)/9.);
   c+=texture2D(image,clamp(vUv+vec2(cos(a),sin(a))*r*scale,0.,1.)).rgb*(.75/9.);
 }
 gl_FragColor=vec4(c,1.);
}`;

const BLUR_FRAG = `precision highp float;varying vec2 vUv;
uniform sampler2D image;uniform vec2 pixel,direction;uniform float first;
void main(){vec3 c=vec3(0.);
 float w[5];w[0]=.227027;w[1]=.194595;w[2]=.121622;w[3]=.054054;w[4]=.016216;
 for(int i=-4;i<=4;i++){
   vec3 s=texture2D(image,clamp(vUv+direction*pixel*float(i),0.,1.)).rgb;
   if(first>.5){
     float l=max(s.r,max(s.g,s.b));
     float k=clamp(l-1.05,0.,.5);
     s*=max(l-1.25,k*k)/max(l,.0001);
     s=s/(1.+s*.25);
   }
   c+=s*w[i<0?-i:i];
 }
 gl_FragColor=vec4(c,1.);
}`;

const FINAL_FRAG = `precision highp float;varying vec2 vUv;
uniform sampler2D image,bloom0,bloom1;uniform float time,exposure,bloom,debug;${NOISE_GLSL}
vec3 aces(vec3 x){return clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec2 u=vUv,d=u-.5;vec3 c=texture2D(image,u).rgb;
 if(debug>.5){gl_FragColor=vec4(pow(max(c,0.),vec3(1./2.2)),1.);return;}
 vec3 b=texture2D(bloom0,u).rgb*.55+texture2D(bloom1,u).rgb*.45;
 c+=b*bloom;
 c=aces(max(c,0.)*exposure);
 c=pow(c,vec3(1./2.2));
 c*=1.-.22*smoothstep(.25,.9,length(d*vec2(1.,.9)));
 float grain=hash(gl_FragCoord.xy+fract(time*.79)*171.);
 c+=(grain-.5)*.013*(1.-abs(dot(c,vec3(.2126,.7152,.0722))-.5));
 gl_FragColor=vec4(clamp(c,0.,1.),1.);
}`;

/**
 * Generates a lightweight procedural studio + sky PMREM environment map so PBR
 * metallic, clearcoat, and glass surfaces have crisp reflections without external HDRIs.
 */
export function createProceduralEnvironment(renderer, {
  skyColor = '#3a5d80',
  horizonColor = '#d8b794',
  groundColor = '#141c24',
  keyColor = '#fff0d8',
  rimColor = '#66b8e8',
  size = 128,
} = {}) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(groundColor);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 14),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(skyColor) },
        horizon: { value: new THREE.Color(horizonColor) },
        bottom: { value: new THREE.Color(groundColor) },
      },
      vertexShader: 'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec3 vDir;uniform vec3 top,horizon,bottom;void main(){float h=normalize(vDir).y;vec3 c=mix(bottom,horizon,smoothstep(-.25,.05,h));c=mix(c,top,smoothstep(.05,.75,h));gl_FragColor=vec4(c,1.);}',
    })
  );
  envScene.add(dome);
  const keyPanel = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), new THREE.MeshBasicMaterial({ color: keyColor, side: THREE.DoubleSide }));
  keyPanel.position.set(7, 9, 6); keyPanel.lookAt(0, 0, 0);
  const rimPanel = new THREE.Mesh(new THREE.PlaneGeometry(9, 4), new THREE.MeshBasicMaterial({ color: rimColor, side: THREE.DoubleSide }));
  rimPanel.position.set(-9, 5, -7); rimPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel, rimPanel);
  const target = pmrem.fromScene(envScene, 0.04, 0.1, 60, { size });
  dome.geometry.dispose(); dome.material.dispose();
  keyPanel.geometry.dispose(); keyPanel.material.dispose();
  rimPanel.geometry.dispose(); rimPanel.material.dispose();
  pmrem.dispose();
  return target;
}

/**
 * Creates a GPU-animated InstancedMesh where per-instance animation runs inside the
 * vertex shader from static attributes (aParams, aColor) and frame uniforms (uEnvTime, uFlow),
 * eliminating per-frame CPU matrix math and instanceMatrix bufferSubData uploads.
 */
export function createGPUFlowInstances(geometry, baseMaterial, count, {
  paramsAt,
  vertexChunk,
  uniforms = {},
} = {}) {
  const params = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const v = paramsAt ? paramsAt(i, count) : [i / count, 0, 1, (i * 0.6180339) % 1];
    params.set(v, i * 4);
  }
  const geo = geometry.clone();
  geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 4));

  const sharedUniforms = {
    uEnvTime: { value: 0 },
    uFlow: { value: 0.65 },
    uReveal: { value: 1.0 },
    ...Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])),
  };

  const mat = baseMaterial.clone();
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, sharedUniforms);
    shader.vertexShader = `
      attribute vec4 aParams;
      uniform float uEnvTime;
      uniform float uFlow;
      uniform float uReveal;
      ${Object.keys(uniforms).map(k => `uniform float ${k};`).join('\n')}
    \n` + shader.vertexShader;
    if (vertexChunk) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n${vertexChunk}`
      );
    }
  };
  mat.customProgramCacheKey = () => `gpu_flow_${vertexChunk?.length || 0}`;

  const inst = new THREE.InstancedMesh(geo, mat, count);
  const identity = new THREE.Matrix4();
  for (let i = 0; i < count; i++) inst.setMatrixAt(i, identity);
  inst.instanceMatrix.needsUpdate = true;
  inst.frustumCulled = false;

  return {
    mesh: inst,
    uniforms: sharedUniforms,
    update(envTime, flow = 0.65, reveal = 1.0) {
      sharedUniforms.uEnvTime.value = envTime;
      sharedUniforms.uFlow.value = flow;
      sharedUniforms.uReveal.value = reveal;
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}

function trackVal(keys, i, prop, comp) {
  const v = keys[i][prop];
  return comp === undefined ? (v ?? 42) : v[comp];
}
function trackTan(keys, i, prop, comp) {
  if (keys[i].stop || i === 0 || i === keys.length - 1) return 0;
  return 0.82 * (trackVal(keys, i + 1, prop, comp) - trackVal(keys, i - 1, prop, comp)) /
    Math.max(1e-4, keys[i + 1].time - keys[i - 1].time);
}
function hermiteAt(keys, i, u, prop, comp) {
  const a = trackVal(keys, i, prop, comp), b = trackVal(keys, i + 1, prop, comp);
  const dt = Math.max(1e-4, keys[i + 1].time - keys[i].time);
  const m0 = trackTan(keys, i, prop, comp) * dt, m1 = trackTan(keys, i + 1, prop, comp) * dt;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b + (u3 - u2) * m1;
}

/**
 * Single-layer C1 Hermite camera track with raw segment progress (no stacked smoothstep).
 */
export function cameraTrack(world, t, keys, pointer = {}, pointerAmount = 0.18) {
  let idx = keys.length - 2;
  for (let i = 0; i < keys.length - 1; i++) {
    if (t <= keys[i + 1].time) { idx = i; break; }
  }
  const span = Math.max(1e-4, keys[idx + 1].time - keys[idx].time);
  const u = Math.max(0, Math.min(1, (t - keys[idx].time) / span));
  const px = Math.max(-1, Math.min(1, pointer?.x || 0));
  const py = Math.max(-1, Math.min(1, pointer?.y || 0));
  world.camera.position.set(
    hermiteAt(keys, idx, u, 'position', 0) + px * pointerAmount,
    hermiteAt(keys, idx, u, 'position', 1) + py * pointerAmount * 0.55,
    hermiteAt(keys, idx, u, 'position', 2)
  );
  world.lookTarget.set(
    hermiteAt(keys, idx, u, 'target', 0),
    hermiteAt(keys, idx, u, 'target', 1),
    hermiteAt(keys, idx, u, 'target', 2)
  );
  world.camera.fov = hermiteAt(keys, idx, u, 'fov');
  world.camera.lookAt(world.lookTarget);
  world.camera.updateProjectionMatrix();
}

/**
 * High-performance Three.js cinema renderer featuring:
 * - Conditional preserveDrawingBuffer (headless/automation only)
 * - WebGL2 MSAA offscreen targets (samples: 4)
 * - Idle-frame transition & DOF bypass
 * - Adaptive resolution scaling (EMA frame budget)
 * - Staged multi-state shader warmup
 */
export function createThreeCinemaRenderer(canvas, options = {}) {
  const isHeadless = options.headless ?? (
    (typeof location !== 'undefined' && new URLSearchParams(location.search).has('headless')) ||
    (typeof navigator !== 'undefined' && !!navigator.webdriver)
  );
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: isHeadless,
  });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = options.shadows !== false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;

  const gl = renderer.getContext();
  const maxSamples = gl.getParameter(gl.MAX_SAMPLES) || 0;
  const msaaSamples = renderer.capabilities.isWebGL2 ? Math.min(4, maxSamples) : 0;

  const makeTarget = (scale = 1, withMsaa = false, withDepth = false) => {
    const t = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: withDepth,
      samples: withMsaa ? msaaSamples : 0,
    });
    if (withDepth) t.depthTexture = new THREE.DepthTexture(16, 16, THREE.UnsignedIntType);
    t.userData = { scale, parked: false };
    return t;
  };

  const targetA = makeTarget(1, true, true);
  const targetB = makeTarget(1, true, true);
  const focusedA = makeTarget(1, false, false);
  const focusedB = makeTarget(1, false, false);
  const mixed = makeTarget(1, false, false);
  const bloomLevels = [0.5, 0.25].map(s => ({ a: makeTarget(s), b: makeTarget(s) }));
  const allTargets = [targetA, targetB, focusedA, focusedB, mixed, ...bloomLevels.flatMap(l => [l.a, l.b])];

  const screenScene = new THREE.Scene();
  const screenCamera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial());
  quad.frustumCulled = false;
  screenScene.add(quad);

  const bridgeA = new THREE.Vector2(0.5, 0.5), bridgeB = new THREE.Vector2(0.5, 0.5);
  const focusPoint = new THREE.Vector3(), orbitOffset = new THREE.Vector3(), orbitSpherical = new THREE.Spherical();
  const normalMat = new THREE.MeshNormalMaterial();

  const transitionMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, fragmentShader: TRANSITION_FRAG, depthTest: false, depthWrite: false,
    uniforms: { tA: { value: focusedA.texture }, tB: { value: focusedB.texture }, p: { value: 0 }, time: { value: 0 }, aspect: { value: 16 / 9 }, mode: { value: 0 }, bridgeA: { value: bridgeA }, bridgeB: { value: bridgeB } },
  });
  const focusMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, fragmentShader: FOCUS_FRAG, depthTest: false, depthWrite: false,
    uniforms: { image: { value: null }, depth: { value: null }, nearZ: { value: 0.1 }, farZ: { value: 1000 }, focusDistance: { value: 8 }, aperture: { value: 0.004 }, aspect: { value: 16 / 9 } },
  });
  const blurMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false,
    uniforms: { image: { value: null }, pixel: { value: new THREE.Vector2() }, direction: { value: new THREE.Vector2() }, first: { value: 0 } },
  });
  const finalMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, fragmentShader: FINAL_FRAG, depthTest: false, depthWrite: false,
    uniforms: { image: { value: mixed.texture }, bloom0: { value: bloomLevels[0].b.texture }, bloom1: { value: bloomLevels[1].b.texture }, time: { value: 0 }, exposure: { value: 1 }, bloom: { value: 0.36 }, debug: { value: 0 } },
  });

  let width = 1280, height = 720, cssW = 1280, cssH = 720, quality = 1, renderCount = 0, debug = false;
  let sceneTransition = { active: false };
  const qualityLadder = [1, 0.84, 0.7, 0.58];
  const downgradeHits = [0, 0, 0, 0];
  let emaMs = 16.6, highBudgetTime = 0, stableTime = 0;

  function pass(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(screenScene, screenCamera);
  }

  function applySizes() {
    const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 1 ? 1.25 : 1;
    width = Math.max(320, Math.round(Math.min(1600, cssW * dpr) * quality));
    height = Math.max(180, Math.round(width * cssH / Math.max(1, cssW)));
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    for (const t of allTargets) {
      if (t.userData.parked) continue;
      t.setSize(Math.max(8, Math.round(width * t.userData.scale)), Math.max(8, Math.round(height * t.userData.scale)));
    }
    transitionMat.uniforms.aspect.value = width / height;
    focusMat.uniforms.aspect.value = width / height;
  }

  function resize(w, h) {
    cssW = Math.max(1, w); cssH = Math.max(1, h);
    applySizes();
  }

  function stepQuality(frameMs, transitioning = false) {
    if (isHeadless || !Number.isFinite(frameMs) || frameMs > 200) return;
    emaMs = emaMs * 0.92 + frameMs * 0.08;
    highBudgetTime += frameMs;
    stableTime = frameMs < 18.5 ? stableTime + frameMs : Math.max(0, stableTime - frameMs * 10);
    const idx = qualityLadder.indexOf(quality);
    if (idx < 0) return;
    if (emaMs > 21.5 && highBudgetTime > 1200 && idx < qualityLadder.length - 1) {
      downgradeHits[idx]++;
      quality = qualityLadder[idx + 1];
      highBudgetTime = stableTime = 0;
      emaMs = 15;
      applySizes();
    } else if (!transitioning && idx > 0 && stableTime > 5000 && highBudgetTime > 6000 && downgradeHits[idx - 1] < 3) {
      quality = qualityLadder[idx - 1];
      highBudgetTime = stableTime = 0;
      applySizes();
    }
  }

  function prepareWorld(world, state, input) {
    world.camera.aspect = width / height;
    world.camera.updateProjectionMatrix();
    world.update(state, input);
    if (input?.view) {
      orbitOffset.copy(world.camera.position).sub(world.lookTarget);
      orbitSpherical.setFromVector3(orbitOffset);
      orbitSpherical.theta += input.view.yaw || 0;
      orbitSpherical.phi = THREE.MathUtils.clamp(orbitSpherical.phi + (input.view.pitch || 0), 0.18, Math.PI * 0.49);
      orbitSpherical.radius *= input.view.distance || 1;
      orbitOffset.setFromSpherical(orbitSpherical);
      world.camera.position.copy(world.lookTarget).add(orbitOffset);
      world.camera.lookAt(world.lookTarget);
      world.camera.updateProjectionMatrix();
    }
    world.scene.updateMatrixWorld(true);
    world.camera.updateMatrixWorld(true);
  }

  function drawWorld(world, target) {
    world.scene.overrideMaterial = debug ? normalMat : null;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(world.scene, world.camera);
    world.scene.overrideMaterial = null;
  }

  function applyFocus(world, srcTarget, dstTarget) {
    const aperture = debug ? 0 : (world.aperture ?? 0);
    if (aperture <= 0) return srcTarget;
    const subject = world.primary || world.bridgeAnchor;
    if (subject) subject.getWorldPosition(focusPoint);
    focusMat.uniforms.image.value = srcTarget.texture;
    focusMat.uniforms.depth.value = srcTarget.depthTexture;
    focusMat.uniforms.nearZ.value = world.camera.near;
    focusMat.uniforms.farZ.value = world.camera.far;
    focusMat.uniforms.focusDistance.value = subject ? world.camera.position.distanceTo(focusPoint) : 12;
    focusMat.uniforms.aperture.value = aperture;
    pass(focusMat, dstTarget);
    return dstTarget;
  }

  function projectAnchor(world, out) {
    const subj = world.bridgeAnchor || world.primary;
    if (subj?.isObject3D) subj.getWorldPosition(focusPoint);
    else if (subj?.isVector3) focusPoint.copy(subj);
    else focusPoint.copy(world.lookTarget);
    focusPoint.project(world.camera);
    out.set(THREE.MathUtils.clamp(focusPoint.x * 0.5 + 0.5, 0.16, 0.84), THREE.MathUtils.clamp(focusPoint.y * 0.5 + 0.5, 0.16, 0.84));
  }

  function render(worlds, frameState, input) {
    const { index, worldState, next, nextState, transitionProgress, time } = frameState;
    renderer.info.reset();
    const worldA = worlds[index];
    prepareWorld(worldA, worldState, input);
    drawWorld(worldA, targetA);
    const outA = applyFocus(worldA, targetA, focusedA);

    let mainOut = outA;
    if (next !== null && transitionProgress > 0 && transitionProgress < 1) {
      const worldB = worlds[next];
      prepareWorld(worldB, nextState, input);
      drawWorld(worldB, targetB);
      const outB = applyFocus(worldB, targetB, focusedB);

      const reverse = next < index && !(index === worlds.length - 1 && next === 0);
      const mode = frameState.transitionMode ?? (Math.abs(next - index) % 4);
      projectAnchor(worldA, bridgeA);
      projectAnchor(worldB, bridgeB);
      transitionMat.uniforms.tA.value = reverse ? outB.texture : outA.texture;
      transitionMat.uniforms.tB.value = reverse ? outA.texture : outB.texture;
      if (reverse) {
        const ax = bridgeA.x, ay = bridgeA.y;
        bridgeA.copy(bridgeB); bridgeB.set(ax, ay);
      }
      transitionMat.uniforms.p.value = reverse ? 1 - transitionProgress : transitionProgress;
      transitionMat.uniforms.mode.value = mode;
      transitionMat.uniforms.time.value = time;
      pass(transitionMat, mixed);
      mainOut = mixed;
      sceneTransition = { active: true, from: worldA.id, to: worldB.id, mode, reverse, progress: transitionProgress };
    } else {
      sceneTransition = { active: false };
    }

    let bloomSrc = mainOut;
    for (let i = 0; i < bloomLevels.length; i++) {
      const l = bloomLevels[i];
      blurMat.uniforms.image.value = bloomSrc.texture;
      blurMat.uniforms.pixel.value.set(1 / bloomSrc.width, 1 / bloomSrc.height);
      blurMat.uniforms.direction.value.set(1, 0);
      blurMat.uniforms.first.value = i === 0 ? 1 : 0;
      pass(blurMat, l.a);
      blurMat.uniforms.image.value = l.a.texture;
      blurMat.uniforms.pixel.value.set(1 / l.a.width, 1 / l.a.height);
      blurMat.uniforms.direction.value.set(0, 1);
      blurMat.uniforms.first.value = 0;
      pass(blurMat, l.b);
      bloomSrc = l.b;
    }

    const expA = worldA.exposure ?? 1.02;
    const expB = next !== null ? (worlds[next].exposure ?? expA) : expA;
    const blmA = worldA.bloom ?? 0.34;
    const blmB = next !== null ? (worlds[next].bloom ?? blmA) : blmA;
    finalMat.uniforms.image.value = mainOut.texture;
    finalMat.uniforms.time.value = time;
    finalMat.uniforms.exposure.value = THREE.MathUtils.lerp(expA, expB, next !== null ? transitionProgress : 0);
    finalMat.uniforms.bloom.value = THREE.MathUtils.lerp(blmA, blmB, next !== null ? transitionProgress : 0);
    finalMat.uniforms.debug.value = debug ? 1 : 0;
    pass(finalMat, null);
    renderCount++;
  }

  async function warmWorlds(worlds, onProgress, indices = null) {
    const list = indices ?? worlds.map((_, i) => i);
    for (let k = 0; k < list.length; k++) {
      const i = list[k], w = worlds[i];
      const n = Math.max(1, w.beats?.length || 1);
      const dummyState = { t: 0, dt: 0, beat: 0, p: new Array(n).fill(0), envTime: 0, pointer: { x: 0, y: 0 }, input: {} };
      prepareWorld(w, dummyState, { view: { yaw: 0, pitch: 0, distance: 1 } });
      await renderer.compileAsync(w.scene, w.camera);
      drawWorld(w, targetA);
      onProgress?.((k + 1) / list.length);
      await new Promise(r => setTimeout(r, 0));
    }
    if (worlds.length > 1) {
      transitionMat.uniforms.tA.value = targetA.texture;
      transitionMat.uniforms.tB.value = targetA.texture;
      for (const mode of [0, 1, 2, 3]) {
        transitionMat.uniforms.mode.value = mode;
        transitionMat.uniforms.p.value = 0.5;
        pass(transitionMat, mixed);
      }
    }
  }

  return {
    renderer,
    render,
    resize,
    stepQuality,
    warmWorlds,
    setQuality(v) { quality = Math.max(0.45, Math.min(1.5, Number(v) || 1)); applySizes(); },
    setDebug(v) { debug = !!v; },
    get debug() { return debug; },
    getState() {
      return {
        width, height, quality, msaaSamples, headless: isHeadless, renderCount,
        calls: renderer.info.render.calls,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        sceneTransition,
        glError: gl.getError(),
      };
    },
    dispose() {
      allTargets.forEach(t => t.dispose());
      transitionMat.dispose(); focusMat.dispose(); blurMat.dispose(); finalMat.dispose(); normalMat.dispose();
      quad.geometry.dispose(); renderer.dispose();
    },
  };
}
