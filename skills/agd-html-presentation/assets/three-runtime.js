import * as THREE from 'three';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, Number(x) || 0));
const easeQuint = x => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };

/**
 * Launches a complete Three.js interactive presentation with:
 * - Real beat-duration state accumulation (dur/delay/hold) + smooth 3.5x click fast-forward
 * - Decoupled continuous envTime + single-layer exponential camera damping
 * - Hover cursor + transient interactive micro-pill + mobile swipe navigation
 * - Hidden on-demand presenter suite (O overview, N notes, P dual-screen notes, A autoplay, . black screen, ? help, #hash)
 */
export function startThreePresentation({
  canvas,
  worlds,
  cinema,
  audio = null,
  initialInput = {},
  transitionDuration = 1.6,
  onReady = null,
}) {
  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const loaderEl = document.getElementById('loader');
  const loadBar = document.getElementById('load-bar');
  const captionEl = document.getElementById('caption');
  const headlineEl = document.getElementById('headline');
  const sublineEl = document.getElementById('subline');
  const progressLine = document.getElementById('progress-line');
  const progressBadge = document.getElementById('progress-badge');
  const microPill = document.getElementById('micro-pill');

  // Flatten all beats across scenes into global beat indices
  const flatBeats = [];
  const sceneStates = worlds.map((w, sIdx) => {
    const beats = w.beats?.length ? w.beats : [{ dur: 2.5, hold: 3, title: w.title || '', line: '' }];
    beats.forEach((b, bIdx) => flatBeats.push({ scene: sIdx, beat: bIdx, def: b }));
    return {
      t: 0, dt: 0, beat: 0, p: new Array(beats.length).fill(0), since: new Array(beats.length).fill(0),
      envTime: 0, enter: 1, exit: 0, hoverKey: null,
      pointer: { x: 0, y: 0 }, input: initialInput,
    };
  });

  const inputState = {
    ...initialInput,
    pointer: { x: 0, y: 0 },
    view: { yaw: 0, pitch: 0, distance: 1 },
  };
  const viewTarget = { yaw: 0, pitch: 0, distance: 1 };
  const pointerTarget = { x: 0, y: 0 };
  sceneStates.forEach(s => { s.input = inputState; s.pointer = inputState.pointer; });

  let ready = false, error = null, warmed = false, envTime = 0, frames = 0, lastNow = performance.now(), maxFrameGap = 0;
  let globalBeat = 0, targetGlobalBeat = 0, motion = null, motionSerial = 0, blackCurain = false, blackAlpha = 0;
  let autoPlay = false, audioError = null, hoverKey = null, pillHideAt = 0, cameraOwner = 'scene', paramOwner = 'scene';
  let startClock = null;

  const listeners = {};
  const emit = (ev, data) => (listeners[ev] || []).forEach(fn => fn(data));
  const on = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmpVec = new THREE.Vector3();

  function setLoader(pct, msg) {
    if (loadBar) loadBar.style.width = `${Math.round(pct)}%`;
    const msgEl = loaderEl?.querySelector('p');
    if (msg && msgEl) msgEl.textContent = msg;
  }

  function resetSceneState(sIdx, beatIdx, snapDone = false) {
    const s = sceneStates[sIdx], beats = worlds[sIdx].beats;
    s.beat = beatIdx; s.t = 0; s.enter = 1; s.exit = 0;
    for (let i = 0; i < beats.length; i++) {
      const done = snapDone ? i <= beatIdx : i < beatIdx;
      s.p[i] = done ? 1 : 0;
      s.since[i] = done ? 30 : 0;
    }
  }

  function syncCaption(gIdx, forceImmediate = false) {
    const info = flatBeats[clamp(gIdx, 0, flatBeats.length - 1)];
    const w = worlds[info.scene], b = info.def;
    if (headlineEl) headlineEl.textContent = b.title ?? w.title ?? '';
    if (sublineEl) sublineEl.textContent = b.line ?? '';
    if (captionEl) {
      captionEl.classList.toggle('compact', info.beat > 0);
      if (forceImmediate) captionEl.style.opacity = '1';
    }
    if (progressLine) progressLine.style.width = `${((gIdx + 1) / flatBeats.length) * 100}%`;
    if (progressBadge) progressBadge.textContent = `${String(info.scene + 1).padStart(2, '0')} / ${String(worlds.length).padStart(2, '0')} · ${info.beat + 1}`;
  }

  function stepSceneBeats(sIdx, dt, speedMul = 1) {
    const s = sceneStates[sIdx], beats = worlds[sIdx].beats;
    s.dt = dt; s.t += dt; s.envTime = envTime; s.hoverKey = hoverKey;
    for (let i = 0; i < beats.length; i++) {
      const dur = Math.max(0.1, beats[i].dur || 2.5);
      const delay = beats[i].delay || 0;
      if (i <= s.beat) {
        s.since[i] += dt * speedMul;
        if (s.since[i] >= delay) {
          const mul = i < s.beat ? Math.max(3, speedMul) : speedMul;
          s.p[i] = reducedMotion ? 1 : Math.min(1, s.p[i] + (dt * mul) / dur);
        }
      } else {
        s.since[i] = 0;
        s.p[i] = reducedMotion ? 0 : Math.max(0, s.p[i] - (dt * 2.4 * speedMul) / dur);
      }
    }
  }

  function goTo(index, options = {}) {
    if (!ready) return getState();
    index = clamp(Math.round(Number(index) || 0), 0, flatBeats.length - 1);
    targetGlobalBeat = index;
    canvas?.focus({ preventScroll: true });

    const cur = flatBeats[globalBeat], dest = flatBeats[index];
    if (options.immediate || reducedMotion) {
      motion = null;
      globalBeat = index;
      resetSceneState(dest.scene, dest.beat, true);
      if (cur.scene !== dest.scene) { viewTarget.yaw = viewTarget.pitch = 0; viewTarget.distance = 1; }
      syncCaption(globalBeat, true);
      renderFrame(0);
      emit('move', getInfo());
      return getState();
    }

    if (motion) {
      if (motion.target === index) { motion.speed = 3.5; return getState(); }
      if (motion.fromScene === dest.scene && motion.toScene === dest.scene) {
        // Re-target smoothly within the same scene
        motion = null;
      } else {
        motion.speed = 3.5;
        return getState();
      }
    }

    if (index === globalBeat) return getState();

    const cross = cur.scene !== dest.scene;
    if (cross) {
      resetSceneState(dest.scene, dest.beat, false);
      viewTarget.yaw = viewTarget.pitch = 0; viewTarget.distance = 1;
      cameraOwner = 'scene';
      motion = {
        id: ++motionSerial, from: globalBeat, target: index,
        fromScene: cur.scene, toScene: dest.scene,
        reverse: index < globalBeat, elapsed: 0,
        dur: Math.max(0.3, (worlds[dest.scene].transitionDuration ?? transitionDuration) * (index < globalBeat ? 0.65 : 1)),
        speed: 1, progress: 0, cross: true,
      };
    } else {
      sceneStates[cur.scene].beat = dest.beat;
      motion = {
        id: ++motionSerial, from: globalBeat, target: index,
        fromScene: cur.scene, toScene: cur.scene,
        reverse: index < globalBeat, elapsed: 0,
        dur: Math.max(0.25, (dest.def.delay || 0) + (dest.def.dur || 2.0)),
        speed: 1, progress: 0, cross: false,
      };
      syncCaption(index, false);
    }
    emit('move', getInfo());
    return getState();
  }

  function next() {
    if (motion) { motion.speed = 3.5; return getState(); }
    return goTo(globalBeat >= flatBeats.length - 1 ? 0 : globalBeat + 1);
  }
  function previous() {
    if (motion) { motion.speed = 3.5; return getState(); }
    return goTo(Math.max(0, globalBeat - 1));
  }
  function jump(sceneOrId, step = 0) {
    const sIdx = typeof sceneOrId === 'number' ? clamp(sceneOrId, 0, worlds.length - 1) : worlds.findIndex(w => w.id === sceneOrId);
    if (sIdx < 0) return getState();
    const target = flatBeats.findIndex(b => b.scene === sIdx && b.beat === clamp(step, 0, worlds[sIdx].beats.length - 1));
    return target >= 0 ? goTo(target) : getState();
  }

  function pick(clientX, clientY) {
    if (!ready || motion?.cross) return null;
    const sIdx = flatBeats[globalBeat].scene, w = worlds[sIdx];
    if (!w.interaction?.objects?.length) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2);
    raycaster.setFromCamera(ndc, w.camera);
    return raycaster.intersectObjects(w.interaction.objects, true).length ? w.interaction : null;
  }

  function showMicroPill(label, val, x, y) {
    if (!microPill) return;
    microPill.textContent = `${label} · ${Math.round(val * 100)}%`;
    microPill.style.left = `${clamp(x + 16, 16, window.innerWidth - 150)}px`;
    microPill.style.top = `${clamp(y - 28, 16, window.innerHeight - 48)}px`;
    microPill.hidden = false;
    microPill.style.opacity = '1';
    pillHideAt = performance.now() + 1100;
  }

  function renderFrame(dt) {
    let curInfo = flatBeats[globalBeat];
    if (motion) {
      motion.elapsed += dt * motion.speed;
      motion.progress = clamp(motion.elapsed / motion.dur);
      const q = easeQuint(motion.progress);
      if (motion.cross) {
        if (motion.progress >= 0.48) syncCaption(motion.target);
        if (captionEl) captionEl.style.opacity = String(Math.pow(Math.abs(2 * motion.progress - 1), 1.35));
        stepSceneBeats(motion.fromScene, dt, motion.speed);
        stepSceneBeats(motion.toScene, dt, motion.speed);
        sceneStates[motion.fromScene].exit = q;
        sceneStates[motion.toScene].enter = q;
      } else {
        stepSceneBeats(motion.fromScene, dt, motion.speed);
      }
      if (motion.progress >= 1) {
        globalBeat = motion.target;
        curInfo = flatBeats[globalBeat];
        motion = null;
        if (captionEl) captionEl.style.opacity = '1';
        syncCaption(globalBeat, true);
        if (targetGlobalBeat !== globalBeat) goTo(targetGlobalBeat);
      }
    } else {
      stepSceneBeats(curInfo.scene, dt, 1);
      if (autoPlay && !reducedMotion) {
        const s = sceneStates[curInfo.scene], b = curInfo.def;
        const holdGoal = (b.delay || 0) + (b.dur || 2.5) + (b.hold ?? 3.5);
        if (s.since[curInfo.beat] >= holdGoal) {
          if (globalBeat >= flatBeats.length - 1) setAuto(false);
          else next();
        }
      }
    }

    const activeScene = motion?.cross ? motion.fromScene : curInfo.scene;
    const frameStart = performance.now();
    cinema.render(worlds, {
      index: activeScene,
      worldState: sceneStates[activeScene],
      next: motion?.cross ? motion.toScene : null,
      nextState: motion?.cross ? sceneStates[motion.toScene] : null,
      transitionProgress: motion?.cross ? easeQuint(motion.progress) : 0,
      time: envTime,
    }, inputState);
    if (dt > 0) cinema.stepQuality?.(performance.now() - frameStart, !!motion?.cross);

    audio?.update({
      scene: worlds[activeScene].id,
      nextScene: motion?.cross ? worlds[motion.toScene].id : null,
      blend: motion?.cross ? easeQuint(motion.progress) : 0,
      targetScene: worlds[flatBeats[motion ? motion.target : globalBeat].scene].id,
      beat: curInfo.beat,
      motionId: motion?.id ?? motionSerial,
      motionProgress: motion ? motion.progress : 1,
      motionDuration: motion ? motion.dur : 1.2,
      crossScene: !!motion?.cross,
      reverse: !!motion?.reverse,
      environmentTime: envTime,
      input: inputState,
    });
  }

  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden) { lastNow = now; return; }
    const rawMs = now - lastNow;
    lastNow = now;
    if (frames > 0) maxFrameGap = Math.max(maxFrameGap, rawMs);
    const dt = clamp(rawMs / 1000, 0, 0.05);
    envTime += reducedMotion ? 0 : dt;

    const k = 1 - Math.exp(-dt * 9);
    for (const key of ['yaw', 'pitch', 'distance']) inputState.view[key] += (viewTarget[key] - inputState.view[key]) * k;
    for (const key of ['x', 'y']) inputState.pointer[key] += (pointerTarget[key] - inputState.pointer[key]) * k;
    blackAlpha += ((blackCurain ? 1 : 0) - blackAlpha) * (1 - Math.exp(-dt * 12));

    if (microPill && !microPill.hidden && now > pillHideAt && !gesture) {
      microPill.style.opacity = '0';
      if (now > pillHideAt + 240) microPill.hidden = true;
    }

    renderFrame(dt);

    if (blackAlpha > 0.005) {
      let veil = document.getElementById('black-veil');
      if (!veil) {
        veil = document.createElement('div');
        veil.id = 'black-veil';
        veil.style.cssText = 'position:fixed;inset:0;background:#000;pointer-events:none;z-index:20;';
        document.body.appendChild(veil);
      }
      veil.style.opacity = String(blackAlpha);
    } else {
      document.getElementById('black-veil')?.remove();
    }
    frames++;
  }

  function unlockAudio() {
    if (!audio) return Promise.resolve(false);
    return audio.unlock().catch(err => { audioError = String(err?.message || err); return false; });
  }

  function setAuto(flag) { autoPlay = !!flag; emit('auto', autoPlay); }
  function getInfo() {
    const cur = flatBeats[motion ? motion.target : globalBeat];
    const w = worlds[cur.scene];
    return {
      scene: w.id, index: cur.scene, beat: cur.beat, globalBeat: motion ? motion.target : globalBeat,
      title: cur.def.title ?? w.title, notes: cur.def.notes ?? w.notes?.[cur.beat] ?? '',
      beatCount: w.beats.length,
    };
  }

  function getState() {
    const cur = flatBeats[globalBeat], w = worlds[cur.scene];
    let interaction = null;
    if (w.interaction?.anchor) {
      w.interaction.anchor.getWorldPosition(tmpVec);
      tmpVec.project(w.camera);
      const r = canvas.getBoundingClientRect();
      interaction = {
        key: w.interaction.key, label: w.interaction.label || w.interaction.key,
        x: r.left + (tmpVec.x * 0.5 + 0.5) * r.width,
        y: r.top + (-tmpVec.y * 0.5 + 0.5) * r.height,
        visible: tmpVec.z < 1 && tmpVec.z > -1,
      };
    }
    return {
      ready, warmed, error, beat: globalBeat, targetBeat: targetGlobalBeat, beatCount: flatBeats.length,
      chapter: cur.scene, scene: w.id, moving: !!motion, transition: motion ? motion.progress : 1,
      crossScene: !!motion?.cross, environmentTime: envTime, orbit: { ...inputState.view },
      input: JSON.parse(JSON.stringify(inputState)), cameraOwner, paramOwner, hoverKey,
      pointerActive: !!gesture, interaction, contentTargets: interaction ? { primary: interaction } : {},
      frames, maxFrameGap, reducedMotion,
      audio: audio?.getState() ?? null, audioError,
      ...(cinema.getState ? cinema.getState() : {}),
    };
  }

  // Pointer & Mobile Swipe Separation
  let gesture = null, wheelAt = -Infinity, wheelSum = 0;
  canvas.addEventListener('pointerdown', e => {
    if (!ready || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const hit = pick(e.clientX, e.clientY);
    gesture = {
      hit, key: hit?.key ?? null, val: hit ? inputState[hit.key] : null,
      id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY,
      moved: false, time: performance.now(),
    };
    if (hit) paramOwner = 'user'; else cameraOwner = 'user';
  });

  canvas.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    pointerTarget.x = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
    pointerTarget.y = clamp(1 - ((e.clientY - r.top) / r.height) * 2, -1, 1);

    if (gesture && gesture.id === e.pointerId) {
      const g = gesture, wasMoved = g.moved;
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.moved = true;
      if (g.moved && !wasMoved) {
        canvas.style.cursor = g.key ? 'ew-resize' : 'grabbing';
        audio?.trigger(g.key ? 'glass' : 'air', { gain: 0.08, pan: pointerTarget.x });
      }
      if (g.moved && g.key) {
        inputState[g.key] = clamp(g.val + (e.clientX - g.x) / 240);
        showMicroPill(g.hit.label || g.key, inputState[g.key], e.clientX, e.clientY);
      } else if (g.moved) {
        viewTarget.yaw = clamp(viewTarget.yaw - (e.clientX - g.lastX) * 0.005, -1.5, 1.5);
        viewTarget.pitch = clamp(viewTarget.pitch - (e.clientY - g.lastY) * 0.003, -0.55, 0.55);
      }
      g.lastX = e.clientX; g.lastY = e.clientY;
    } else {
      const hit = pick(e.clientX, e.clientY);
      hoverKey = hit?.key ?? null;
      canvas.style.cursor = hit ? 'ew-resize' : 'grab';
      if (hit) showMicroPill(hit.label || hit.key, inputState[hit.key], e.clientX, e.clientY);
    }
  });

  const endGesture = e => {
    if (!gesture || gesture.id !== e.pointerId) return;
    const g = gesture; gesture = null;
    canvas.style.cursor = hoverKey ? 'ew-resize' : 'grab';
    if (e.type !== 'pointerup') return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y, elapsed = performance.now() - g.time;
    // Touch horizontal swipe advances or steps back cleanly without conflicting with desktop mouse orbit drags
    if (!g.key && e.pointerType === 'touch' && elapsed < 420 && Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      dx < 0 ? next() : previous();
      return;
    }
    if (!g.moved && elapsed < 600) {
      if (g.key) {
        inputState[g.key] = inputState[g.key] > 0.55 ? 0.22 : 0.88;
        audio?.trigger('pulse', { gain: 0.09, pan: pointerTarget.x });
        showMicroPill(g.hit.label || g.key, inputState[g.key], e.clientX, e.clientY);
      } else next();
    }
  };
  canvas.addEventListener('pointerup', endGesture);
  canvas.addEventListener('pointercancel', endGesture);
  canvas.addEventListener('lostpointercapture', () => { gesture = null; });
  canvas.addEventListener('pointerleave', () => { pointerTarget.x = pointerTarget.y = 0; hoverKey = null; });
  canvas.addEventListener('contextmenu', e => { e.preventDefault(); previous(); });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.ctrlKey) { viewTarget.distance = clamp(viewTarget.distance + e.deltaY * 0.002, 0.65, 1.65); return; }
    const now = performance.now();
    if (now - wheelAt < 500) return;
    wheelSum += e.deltaY;
    if (Math.abs(wheelSum) > 40) { wheelSum > 0 ? next() : previous(); wheelAt = now; wheelSum = 0; }
  }, { passive: false });

  // Hidden On-Demand Presenter & Operational Suite (0 DOM clutter in default view)
  let notesEl = null, overEl = null, helpEl = null, presenterWin = null;
  const toast = txt => {
    const t = document.createElement('div');
    t.className = 'agd-toast'; t.textContent = txt;
    document.body.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; }, 1300);
    setTimeout(() => t.remove(), 1750);
  };
  const elapsedLabel = () => {
    if (!startClock) return '0:00';
    const sec = Math.floor((performance.now() - startClock) / 1000);
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  };
  function refreshPresenter() {
    const info = getInfo();
    const meta = `${elapsedLabel()} · ${info.index + 1}/${worlds.length} · 拍 ${info.beat + 1}/${info.beatCount}`;
    if (notesEl) {
      notesEl.querySelector('p').textContent = info.notes || info.title;
      notesEl.querySelector('.meta').textContent = meta;
    }
    if (presenterWin && !presenterWin.closed) {
      const d = presenterWin.document;
      const n = d.getElementById('n'), m = d.getElementById('m'), s = d.getElementById('s');
      if (s) s.textContent = info.title;
      if (n) n.textContent = info.notes || '—';
      if (m) m.textContent = meta;
    }
  }
  function syncHash() {
    const info = getInfo();
    try { history.replaceState(null, '', `#${info.scene}${info.beat ? '-' + (info.beat + 1) : ''}`); } catch {}
  }
  on('move', () => { if (!startClock) startClock = performance.now(); refreshPresenter(); syncHash(); });
  setInterval(refreshPresenter, 1000);

  const toggleNotes = () => { if (notesEl) { notesEl.remove(); notesEl = null; } else { notesEl = document.createElement('div'); notesEl.className = 'agd-notes'; notesEl.innerHTML = '<p></p><div class="meta"></div>'; document.body.appendChild(notesEl); refreshPresenter(); } };
  const toggleOverview = () => {
    if (overEl) { overEl.remove(); overEl = null; return; }
    overEl = document.createElement('div'); overEl.className = 'agd-over';
    worlds.forEach((w, i) => {
      const btn = document.createElement('button');
      btn.textContent = `${String(i + 1).padStart(2, '0')} · ${w.title || w.id}`;
      btn.setAttribute('aria-current', String(getInfo().index === i));
      btn.onclick = () => { toggleOverview(); jump(w.id, 0); };
      overEl.appendChild(btn);
    });
    document.body.appendChild(overEl);
    overEl.querySelector('[aria-current="true"]')?.focus();
  };
  const toggleHelp = () => {
    if (helpEl) { helpEl.remove(); helpEl = null; return; }
    helpEl = document.createElement('div'); helpEl.className = 'agd-help';
    helpEl.innerHTML = [['下一拍', '→ / 空格 / 点击 / 左滑'], ['上一拍', '← / 右键 / 右滑'], ['章节总览', 'O'], ['演讲备注 / 双屏', 'N / P'], ['自动播放', 'A'], ['静音 / 重置视角', 'M / R'], ['黑屏控场', '. / B'], ['全屏', 'F']]
      .map(([a, b]) => `<b>${a}</b><span>${b}</span>`).join('');
    document.body.appendChild(helpEl);
  };
  const openPresenterWin = () => {
    try {
      presenterWin = window.open('', 'agd-presenter', 'width=860,height=560');
      if (!presenterWin) throw 0;
      presenterWin.document.title = '演讲者备注';
      presenterWin.document.body.innerHTML = '<style>body{margin:0;background:#101319;color:#f3f5f8;font:26px/1.6 system-ui,sans-serif;padding:36px;display:grid;gap:20px}#n{white-space:pre-line}#s,#m{color:#9aa3b2;font-size:18px}</style><div id="s"></div><div id="n"></div><div id="m"></div>';
      presenterWin.document.onkeydown = handleKey;
      refreshPresenter();
    } catch { if (!notesEl) toggleNotes(); }
  };

  function handleKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key, lower = k.toLowerCase();
    if (k === 'Escape') {
      if (overEl || helpEl) { overEl?.remove(); overEl = null; helpEl?.remove(); helpEl = null; canvas?.focus({ preventScroll: true }); }
      return;
    }
    if (overEl && lower === 'o') { toggleOverview(); canvas?.focus({ preventScroll: true }); return; }
    if (e.target?.closest?.('button,a,input,textarea')) return;
    unlockAudio();
    if (overEl) return;
    if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(k)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); previous(); }
    else if (k === 'Home') goTo(0);
    else if (k === 'End') goTo(flatBeats.length - 1);
    else if (lower === 'm') { audio?.setMuted(!audio.getState().muted); toast(audio?.getState().muted ? '已静音' : '已开启声音'); }
    else if (lower === 'r') { viewTarget.yaw = viewTarget.pitch = 0; viewTarget.distance = 1; }
    else if (lower === 'o') toggleOverview();
    else if (lower === 'n') toggleNotes();
    else if (lower === 'p') openPresenterWin();
    else if (lower === 'a') { setAuto(!autoPlay); toast(autoPlay ? '自动推进已开启' : '手动模式'); }
    else if (lower === 'f') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); }
    else if (k === '.' || lower === 'b') { blackCurain = !blackCurain; }
    else if (k === '?' || lower === 'h') toggleHelp();
  }

  document.addEventListener('keydown', handleKey);
  document.addEventListener('pointerdown', unlockAudio, { capture: true });
  document.addEventListener('visibilitychange', () => audio?.setActive(!document.hidden));
  window.addEventListener('pagehide', () => audio?.setActive(false));
  window.addEventListener('pageshow', () => audio?.setActive(!document.hidden));
  window.addEventListener('hashchange', () => {
    const m = /^#([a-z0-9_-]+)(?:-(\d+))?$/i.exec(location.hash);
    if (m) jump(m[1], m[2] ? Number(m[2]) - 1 : 0);
  });

  // Idle cursor / subtle badge fade after 2.4s inactivity
  let idleTimer = null;
  const wakeUi = () => { document.body.classList.remove('idle'); clearTimeout(idleTimer); idleTimer = setTimeout(() => document.body.classList.add('idle'), 2400); };
  addEventListener('pointermove', wakeUi); addEventListener('keydown', wakeUi); wakeUi();

  const onResize = () => { const r = canvas.getBoundingClientRect(); cinema.resize(r.width, r.height); };
  window.addEventListener('resize', onResize);

  const api = {
    get ready() { return ready; },
    next, previous, goTo, jump, getState, getInfo, on, setAuto,
    unlockAudio,
    setMuted(v) { audio?.setMuted(v); },
    renderAudioOffline(spec) { return audio?.renderOffline(spec); },
    setParameter(k, v) { if (k in inputState && k !== 'pointer' && k !== 'view') inputState[k] = clamp(v); },
  };
  window.__presentation = api;
  window.__deck = api;

  (async () => {
    try {
      setLoader(20, '正在构建空间与光影');
      onResize();
      // Warm hero & adjacent scene first for stutter-free opening
      const firstBatch = worlds.length > 1 ? [0, 1] : [0];
      await cinema.warmWorlds(worlds, p => setLoader(20 + p * 65), firstBatch);
      const hashMatch = /^#([a-z0-9_-]+)(?:-(\d+))?$/i.exec(location.hash || '');
      let startBeat = 0;
      if (hashMatch) {
        const sIdx = worlds.findIndex(w => w.id === hashMatch[1]);
        if (sIdx >= 0) {
          const b = clamp((Number(hashMatch[2]) || 1) - 1, 0, worlds[sIdx].beats.length - 1);
          const idx = flatBeats.findIndex(x => x.scene === sIdx && x.beat === b);
          if (idx >= 0) startBeat = idx;
        }
      }
      globalBeat = targetGlobalBeat = startBeat;
      resetSceneState(flatBeats[startBeat].scene, flatBeats[startBeat].beat, true);
      audio?.setActive(!document.hidden);
      ready = true; window.ready = true;
      syncCaption(globalBeat, true);
      loaderEl?.remove();
      document.body.classList.add('ready');
      requestAnimationFrame(tick);
      onReady?.(api);
      // Warm remaining scenes in background idle slices
      const rest = worlds.map((_, i) => i).filter(i => !firstBatch.includes(i));
      if (rest.length) {
        setTimeout(() => cinema.warmWorlds(worlds, null, rest).then(() => { warmed = true; }).catch(() => {}), 250);
      } else { warmed = true; }
    } catch (err) {
      error = String(err?.message || err);
      ready = false;
      const errSec = document.getElementById('error');
      const errMsg = document.getElementById('error-message');
      if (errMsg) errMsg.textContent = '画面未能打开：' + error;
      if (errSec) {
        if (!errSec.querySelector('#retry')) {
          const btn = document.createElement('button');
          btn.id = 'retry'; btn.textContent = '重试'; btn.onclick = () => location.reload();
          errSec.appendChild(btn);
        }
        errSec.hidden = false;
      }
      loaderEl?.remove();
      console.error(err);
    }
  })();

  return api;
}
