// Real-world GPS + Accelerometer fusion & Alarm/Push Notification utilities

export function playAlarmSiren() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(980, ctx.currentTime + 0.25);
    osc.frequency.linearRampToValueAtTime(660, ctx.currentTime + 0.5);
    osc.frequency.linearRampToValueAtTime(980, ctx.currentTime + 0.75);

    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.9);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.9);
  } catch {
    // AudioContext blocked before user gesture
  }
}

export async function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission();
  }
}

export async function requestAllPermissions() {
  // 1. Notifications
  try {
    await requestNotificationPermission();
  } catch {}

  // 2. iOS DeviceMotion permission
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      await DeviceMotionEvent.requestPermission();
    }
  } catch {}

  // 3. Geolocation prompt
  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      () => {},
      () => {},
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }
}

export function sendOSNotification(title, body) {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(title, {
      body,
      tag: 'real-territory-attack',
      renotify: true,
    });
  }
}

export function createMotionTracker() {
  let sensorAvailable = false;
  const samples = [];
  let isShaking = false;
  let isImpact = false;
  let pendingSteps = 0;
  let lastStepAt = 0;
  let wasAboveThreshold = false;

  const onMotion = (e) => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc) return;
    sensorAvailable = true;
    const mag = Math.sqrt((acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2);
    samples.push(mag);
    if (samples.length > 25) samples.shift();

    // Normal walking in hand/pocket is ~9.8-22 m/s^2.
    // Sustained violent shaking: >= 6 samples above 32 m/s^2. Sharp table/floor impact: > 42 m/s^2.
    isShaking = samples.filter((v) => v > 32).length >= 6;
    isImpact = mag > 42;

    // Rhythmic walking step peak detection (11.6 - 28 m/s^2, min 320ms apart, not shaking)
    const now = Date.now();
    if (!isShaking && !isImpact) {
      if (mag > 11.6 && mag < 28 && !wasAboveThreshold && now - lastStepAt > 320) {
        pendingSteps += 1;
        lastStepAt = now;
        wasAboveThreshold = true;
      } else if (mag < 10.6) {
        wasAboveThreshold = false;
      }
    }
  };

  window.addEventListener('devicemotion', onMotion);

  return {
    getStats() {
      if (!sensorAvailable || samples.length === 0) {
        return { sensorAvailable: false, stepVariance: 0, isShaking: false, isImpact: false, detectedSteps: 0 };
      }
      const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
      const variance = samples.reduce((a, b) => a + (b - mean) ** 2, 0) / samples.length;
      const detectedSteps = pendingSteps;
      pendingSteps = 0;
      return { sensorAvailable: true, stepVariance: variance, isShaking, isImpact, detectedSteps };
    },
    destroy() {
      window.removeEventListener('devicemotion', onMotion);
    },
  };
}
