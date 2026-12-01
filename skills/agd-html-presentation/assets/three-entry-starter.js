import { createThreeCinemaRenderer } from './three-cinema.js';
import { startThreePresentation } from './three-runtime.js';
import { createStarterWorlds } from './worlds.js';

const canvas = document.getElementById('stage');
const cinema = createThreeCinemaRenderer(canvas);
const pack = createStarterWorlds(cinema.renderer);

const audio = globalThis.AGDInteractiveAudio?.create({
  scenes: [
    { id: 'lattice', tones: [110, 165, 220], noiseGain: 0.04, cutoff: 2400, beatSound: 'paper', transitionSound: 'air' },
    { id: 'relay', tones: [98, 146.83, 220], noiseGain: 0.032, cutoff: 2800, beatSound: 'glass', transitionSound: 'air' },
  ],
  controls: [
    { scene: 'lattice', input: 'density', target: 'cutoff', min: 800, max: 4600 },
    { scene: 'relay', input: 'clarity', target: 'cutoff', min: 900, max: 5200 },
  ],
}) ?? null;

startThreePresentation({
  canvas,
  worlds: pack.worlds,
  cinema,
  audio,
  initialInput: { density: 0.65, clarity: 0.78 },
});
