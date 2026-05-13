let audioContext = null;
let isPrimed = false;
const MASTER_GAIN = 1.45;

function getAudioContext() {
  if (typeof window === 'undefined') {
    return null;
  }

  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) {
    return null;
  }

  if (!audioContext) {
    audioContext = new Context();
  }

  return audioContext;
}

function now(ctx) {
  return ctx.currentTime;
}

function playTone({
  frequency = 440,
  frequencyEnd = null,
  duration = 0.12,
  type = 'sine',
  volume = 0.03,
  delay = 0,
  attack = 0.012
}) {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  const oscillator = ctx.createOscillator();
  const gainNode = ctx.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now(ctx) + delay);
  if (typeof frequencyEnd === 'number') {
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(1, frequencyEnd),
      now(ctx) + delay + duration
    );
  }

  const startAt = now(ctx) + delay;
  const endAt = startAt + duration;

  gainNode.gain.setValueAtTime(0.0001, startAt);
  gainNode.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume * MASTER_GAIN), startAt + attack);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, endAt);

  oscillator.connect(gainNode);
  gainNode.connect(ctx.destination);

  oscillator.start(startAt);
  oscillator.stop(endAt + 0.02);
}

function playPopSound({ volume = 0.05, delay = 0, pitch = 880 }) {
  // Sharp click + short pitch drop gives a pleasant balloon-pop feel.
  playTone({
    frequency: pitch,
    frequencyEnd: pitch * 0.52,
    duration: 0.055,
    type: 'triangle',
    volume,
    delay,
    attack: 0.005
  });

  playTone({
    frequency: pitch * 1.24,
    frequencyEnd: pitch * 0.78,
    duration: 0.04,
    type: 'square',
    volume: volume * 0.5,
    delay: delay + 0.008,
    attack: 0.004
  });
}

export function primeSound() {
  if (isPrimed) {
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  // Silent short tone to unlock audio on first user gesture in some browsers.
  playTone({ frequency: 220, duration: 0.01, volume: 0.0001, type: 'sine' });
  isPrimed = true;
}

export function playConfirmSound() {
  playPopSound({ volume: 0.052, pitch: 760 });
}

export function playSuccessSound() {
  playPopSound({ volume: 0.055, pitch: 820 });
  playTone({ frequency: 980, duration: 0.085, type: 'sine', volume: 0.038, delay: 0.07, attack: 0.01 });
}

export function playCancelSound() {
  playPopSound({ volume: 0.05, pitch: 640 });
  playTone({ frequency: 430, frequencyEnd: 290, duration: 0.1, type: 'triangle', volume: 0.036, delay: 0.06, attack: 0.01 });
}

export function playLogoutSound() {
  playPopSound({ volume: 0.056, pitch: 620 });
  playTone({ frequency: 520, frequencyEnd: 330, duration: 0.115, type: 'triangle', volume: 0.045, delay: 0.025, attack: 0.006 });
  playTone({ frequency: 300, frequencyEnd: 170, duration: 0.13, type: 'sine', volume: 0.04, delay: 0.11, attack: 0.007 });
}

export function playNavigationSound() {
  playPopSound({ volume: 0.04, pitch: 700 });
}

export function playSidebarToggleSound() {
  playTone({ frequency: 760, frequencyEnd: 690, duration: 0.06, type: 'sine', volume: 0.028, attack: 0.006 });
  playTone({ frequency: 980, frequencyEnd: 900, duration: 0.05, type: 'triangle', volume: 0.018, delay: 0.018, attack: 0.004 });
}

export function playSelectionSound() {
  playTone({ frequency: 820, frequencyEnd: 940, duration: 0.055, type: 'sine', volume: 0.026, attack: 0.004 });
  playTone({ frequency: 1060, frequencyEnd: 1120, duration: 0.045, type: 'triangle', volume: 0.016, delay: 0.016, attack: 0.004 });
}

export function playDeselectionSound() {
  playTone({ frequency: 760, frequencyEnd: 620, duration: 0.06, type: 'triangle', volume: 0.024, attack: 0.005 });
  playTone({ frequency: 560, frequencyEnd: 460, duration: 0.05, type: 'sine', volume: 0.014, delay: 0.02, attack: 0.004 });
}

export function playErrorSound() {
  playTone({ frequency: 330, frequencyEnd: 210, duration: 0.09, type: 'square', volume: 0.042, attack: 0.006 });
  playTone({ frequency: 250, frequencyEnd: 170, duration: 0.105, type: 'square', volume: 0.038, delay: 0.085, attack: 0.006 });
}

export function playWelcomeSound() {
  playPopSound({ volume: 0.05, pitch: 900 });
  playTone({ frequency: 1120, duration: 0.1, type: 'sine', volume: 0.036, delay: 0.07, attack: 0.01 });
}
