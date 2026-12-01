import * as THREE from 'three';
import {
  createProceduralEnvironment,
  createGPUFlowInstances,
  cameraTrack,
} from './three-cinema.js';

/**
 * Minimal Three.js reference worlds demonstrating:
 * - Procedural PMREM IBL environment lighting (crisp metal & glass without external HDRIs)
 * - GPU vertex-shader instancing (zero per-frame JS matrix math)
 * - Real beat progression (s.p[beat]) decoupled from continuous envTime
 * - Direct raycast handle manipulation + hover feedback
 */
export function createStarterWorlds(renderer) {
  const envTarget = createProceduralEnvironment(renderer, {
    skyColor: '#1b3552',
    horizonColor: '#d9b58f',
    groundColor: '#0e151d',
  });

  // World 0: Lattice / 秩序与尺度 (GPU-animated flow array + interactive density control)
  function createLatticeWorld() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1520');
    scene.fog = new THREE.FogExp2('#0c1520', 0.015);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.95;

    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 300);
    const lookTarget = new THREE.Vector3(0, 1.2, 0);
    scene.add(new THREE.HemisphereLight('#a8c8e8', '#1c242e', 0.55));
    const sun = new THREE.DirectionalLight('#ffe4c4', 2.6);
    sun.position.set(10, 18, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
    scene.add(sun);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({ color: '#111922', roughness: 0.42, metalness: 0.32 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const core = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 1.5, 1.7),
      new THREE.MeshPhysicalMaterial({ color: '#d7a169', roughness: 0.36, metalness: 0.25, clearcoat: 0.45 })
    );
    core.position.set(0, 0.78, 0);
    core.castShadow = core.receiveShadow = true;
    scene.add(core);

    const ringMat = new THREE.MeshStandardMaterial({ color: '#ff5244', emissive: '#ff4234', emissiveIntensity: 2.2, roughness: 0.3 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.03, 10, 64), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.9;
    scene.add(ring);

    // 180 GPU-driven instanced blocks — zero CPU matrix math in update()
    const stream = createGPUFlowInstances(
      new THREE.BoxGeometry(0.65, 0.42, 0.5),
      new THREE.MeshStandardMaterial({ color: '#6b8aa6', roughness: 0.38, metalness: 0.55 }),
      180,
      {
        paramsAt: i => {
          const ringId = Math.floor(i / 36);
          const angle = ((i % 36) / 36) * Math.PI * 2;
          return [angle, 5.5 + ringId * 2.4, ((i * 0.37) % 1), ringId];
        },
        vertexChunk: `
          float ang = aParams.x + uEnvTime * (0.06 + uFlow * 0.22) * (1.0 - aParams.w * 0.1);
          float rad = mix(aParams.y * 1.35, aParams.y, uFlow);
          float reveal = smoothstep(aParams.z * 0.65, aParams.z * 0.65 + 0.35, uReveal);
          float c = cos(ang), s = sin(ang);
          vec3 local = transformed * (0.3 + 0.7 * reveal);
          vec3 rotPos = vec3(local.x * c - local.z * s, local.y, local.x * s + local.z * c);
          transformed = rotPos + vec3(c * rad, 0.22 * reveal + sin(uEnvTime * 1.4 + aParams.x * 3.0) * 0.08, s * rad);
        `,
      }
    );
    stream.mesh.castShadow = true;
    stream.mesh.receiveShadow = true;
    scene.add(stream.mesh);

    const camKeys = [
      { time: 0, position: [4.2, 3.2, 5.6], target: [0, 0.9, 0], fov: 40 },
      { time: 1, position: [8.8, 6.2, 11.5], target: [0, 0.8, 0], fov: 44 },
      { time: 2, position: [14.5, 11.0, 17.5], target: [0, 0.5, 0], fov: 47 },
    ];

    return {
      id: 'lattice',
      title: '秩序与尺度',
      exposure: 1.04,
      bloom: 0.35,
      aperture: 0.0028,
      primary: core,
      bridgeAnchor: core,
      interaction: { key: 'density', label: '聚拢密度', objects: [core, ring], anchor: core },
      beats: [
        { dur: 2.6, hold: 3.5, title: '__TOPIC_TEXT__', line: '从单点出发，先看见局部材料与结构。', notes: '开场：停留观察主体材质与环境反光，鼠标可自由拖拽旋转视角。' },
        { dur: 3.0, hold: 4.0, title: '群体进入秩序', line: '上百单元围绕同源规则组织成环形网络。', notes: '第二拍：镜头自然拉升，由 GPU 驱动的 180 个节点按规则展开。' },
        { dur: 2.8, hold: 3.5, title: '条件改变整体节拍', line: '中心结构与外环响应同一规则，密度与流速实时联动。', notes: '第三拍：引导观众直接拖动中心体或环带改变 density 参数。' },
      ],
      scene, camera, lookTarget,
      update(s, input) {
        const density = input.density ?? 0.65;
        const p1 = s.p[1], p2 = s.p[2];
        const hoverGlow = s.hoverKey === 'density' ? 1.15 : 0;
        stream.update(s.envTime, density, Math.max(0.18, p1));
        ring.scale.setScalar(0.95 + Math.sin(s.envTime * 1.6) * 0.03 + p2 * 0.25);
        ringMat.emissiveIntensity = 1.6 + density * 2.2 + hoverGlow;
        core.rotation.y = s.envTime * 0.14;
        cameraTrack(this, p1 + p2, camKeys, input.pointer, 0.24);
      },
      dispose() {
        stream.dispose();
        floor.geometry.dispose(); floor.material.dispose();
        core.geometry.dispose(); core.material.dispose();
        ring.geometry.dispose(); ringMat.dispose();
      },
    };
  }

  // World 1: Relay / 汇流与接力 (curved glowing channels + GPU stream particles)
  function createRelayWorld() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#09131d');
    scene.fog = new THREE.FogExp2('#09131d', 0.012);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 300);
    const lookTarget = new THREE.Vector3(0, 1.5, 0);
    scene.add(new THREE.HemisphereLight('#92cbe6', '#16202a', 0.6));
    const key = new THREE.DirectionalLight('#d8eeff', 2.4);
    key.position.set(-8, 16, 10);
    scene.add(key);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100),
      new THREE.MeshStandardMaterial({ color: '#0c1824', roughness: 0.35, metalness: 0.45 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const prismMat = new THREE.MeshPhysicalMaterial({ color: '#7ad8e6', roughness: 0.16, metalness: 0.35, clearcoat: 0.8 });
    const prism = new THREE.Mesh(new THREE.OctahedronGeometry(1.45, 0), prismMat);
    prism.position.set(0, 1.8, 0);
    scene.add(prism);

    const curves = [-1, 0, 1].map(dir => new THREE.CatmullRomCurve3([
      new THREE.Vector3(dir * 9, 0.3, 9),
      new THREE.Vector3(dir * 4, 1.4, 3),
      new THREE.Vector3(0, 1.8, 0),
      new THREE.Vector3(-dir * 5, 2.2, -5),
      new THREE.Vector3(-dir * 10, 3.4, -12),
    ]));
    const tubeMat = new THREE.MeshStandardMaterial({ color: '#58d0df', emissive: '#58d0df', emissiveIntensity: 1.8, transparent: true, opacity: 0.65 });
    const tubes = curves.map(c => {
      const m = new THREE.Mesh(new THREE.TubeGeometry(c, 64, 0.035, 8, false), tubeMat);
      scene.add(m);
      return m;
    });

    const motes = createGPUFlowInstances(
      new THREE.SphereGeometry(0.11, 8, 6),
      new THREE.MeshStandardMaterial({ color: '#e6fbff', emissive: '#7be8f6', emissiveIntensity: 3.4 }),
      120,
      {
        paramsAt: i => [(i % 3) - 1, (i / 120), 0.7 + (i % 5) * 0.15, (i * 1.7) % 6.28],
        vertexChunk: `
          float lane = aParams.x;
          float u = fract(aParams.y + uEnvTime * (0.04 + uFlow * 0.08));
          float spread = (1.0 - sin(u * 3.14159)) * 9.0 * lane;
          vec3 center = vec3(spread, 0.3 + u * 3.1 + sin(u * 6.283) * 0.45, mix(9.5, -12.5, u));
          transformed = transformed * (aParams.z * (0.5 + 0.7 * uFlow)) + center;
        `,
      }
    );
    scene.add(motes.mesh);

    const camKeys = [
      { time: 0, position: [5.5, 3.8, 9.5], target: [0, 1.7, 0], fov: 42 },
      { time: 1, position: [9.5, 6.4, 13.5], target: [0, 1.8, -2], fov: 45 },
      { time: 2, position: [3.2, 8.8, 15.0], target: [0, 1.9, -4], fov: 48 },
    ];

    return {
      id: 'relay',
      title: '汇流与接力',
      exposure: 1.0,
      bloom: 0.45,
      aperture: 0.0022,
      transitionDuration: 1.8,
      primary: prism,
      bridgeAnchor: prism,
      interaction: { key: 'clarity', label: '通道通透度', objects: [prism, ...tubes], anchor: prism },
      beats: [
        { dur: 2.8, hold: 3.5, title: '多路径汇入节点', line: '不同方向的脉冲经过中心棱镜重新分配。', notes: '进入第二场景：观察空间转场后的连续粒子流与折射焦点。' },
        { dur: 3.0, hold: 4.0, title: '状态随运动同步更新', line: '经过棱镜的每一路脉冲，实时改变整体通道的通透程度。', notes: '最后一拍：验证返回上一场（方向与过渡均应顺畅反向）。' },
      ],
      scene, camera, lookTarget,
      update(s, input) {
        const clarity = input.clarity ?? 0.78;
        const hoverBoost = s.hoverKey === 'clarity' ? 1.1 : 0;
        motes.update(s.envTime, clarity, 0.4 + 0.6 * s.p[0]);
        prism.rotation.y = s.envTime * 0.32;
        prism.position.y = 1.8 + Math.sin(s.envTime * 1.4) * 0.14;
        tubeMat.emissiveIntensity = 0.8 + clarity * 2.2 + hoverBoost;
        tubeMat.opacity = 0.25 + clarity * 0.65;
        cameraTrack(this, s.p[0] + s.p[1], camKeys, input.pointer, 0.25);
      },
      dispose() {
        motes.dispose();
        floor.geometry.dispose(); floor.material.dispose();
        prism.geometry.dispose(); prismMat.dispose();
        tubes.forEach(t => t.geometry.dispose()); tubeMat.dispose();
      },
    };
  }

  const worlds = [createLatticeWorld(), createRelayWorld()];
  return {
    worlds,
    dispose() { worlds.forEach(w => w.dispose()); envTarget.dispose(); },
  };
}
