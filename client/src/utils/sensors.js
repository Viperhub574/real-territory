// Real-world Accelerometer + Gyroscope + GPS sensor fusion & Alarm/Push utilities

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
  try {
    await requestNotificationPermission();
  } catch {}

  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      await DeviceMotionEvent.requestPermission();
    }
  } catch {}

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

/**
 * Accelerometer + Gyroscope fusion tracker.
 * Rejects shaking, up/down pumping, table vibration, sitting wrist-flicks, and jumping.
 * Never fabricates or estimates steps on unsupported devices.
 */
export function createMotionTracker(onStepCallback) {
  let sensorAvailable = false;
  const accSamples = [];
  const gyroSamples = [];
  let isShaking = false;
  let isImpact = false;
  let isJumping = false;
  let pendingSteps = 0;
  let lastStepAt = 0;
  let wasAboveThreshold = false;
  let packetSeq = 0;

  const onMotion = (e) => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc || (acc.x == null && acc.y == null && acc.z == null)) return;
    sensorAvailable = true;

    const mag = Math.sqrt((acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2);
    accSamples.push(mag);
    if (accSamples.length > 30) accSamples.shift();

    const rot = e.rotationRate;
    const gyroMag = rot
      ? Math.sqrt((rot.alpha || 0) ** 2 + (rot.beta || 0) ** 2 + (rot.gamma || 0) ** 2)
      : 0;
    gyroSamples.push(gyroMag);
    if (gyroSamples.length > 30) gyroSamples.shift();

    // Anti-cheat classifications:
    // 1. Shaking / rapid up-down pumping: >= 5 samples > 29 m/s^2 OR rapid gyro flicking > 260 deg/s
    const highAccCount = accSamples.filter((v) => v > 29).length;
    const highGyroCount = gyroSamples.filter((v) => v > 260).length;
    isShaking = highAccCount >= 5 || highGyroCount >= 5;

    // 2. Table/floor slam impact
    isImpact = mag > 40;

    // 3. Jump detection: high vertical spike (> 26 m/s^2) combined with free-fall (< 6.2 m/s^2)
    const hasFreeFall = accSamples.some((v) => v < 6.2);
    const hasJumpPeak = accSamples.some((v) => v > 26);
    isJumping = hasFreeFall && hasJumpPeak;

    // 4. Genuine walking step cadence (340ms - 1200ms between steps, 11.4 - 25 m/s^2, low-moderate gyro)
    const now = Date.now();
    if (!isShaking && !isImpact && !isJumping && gyroMag < 240) {
      if (mag > 11.4 && mag < 25 && !wasAboveThreshold && now - lastStepAt > 340) {
        pendingSteps += 1;
        lastStepAt = now;
        wasAboveThreshold = true;
        if (onStepCallback) onStepCallback();
      } else if (mag < 10.5) {
        wasAboveThreshold = false;
      }
    }
  };

  window.addEventListener('devicemotion', onMotion);

  return {
    getStats() {
      packetSeq += 1;
      if (!sensorAvailable || accSamples.length === 0) {
        return {
          sensorAvailable: false,
          stepVariance: 0,
          gyroAvg: 0,
          isShaking: false,
          isImpact: false,
          isJumping: false,
          detectedSteps: 0,
          seq: packetSeq,
        };
      }
      const mean = accSamples.reduce((a, b) => a + b, 0) / accSamples.length;
      const variance = accSamples.reduce((a, b) => a + (b - mean) ** 2, 0) / accSamples.length;
      const gyroAvg = gyroSamples.reduce((a, b) => a + b, 0) / Math.max(1, gyroSamples.length);
      const detectedSteps = pendingSteps;
      pendingSteps = 0;
      return {
        sensorAvailable: true,
        stepVariance: variance,
        gyroAvg,
        isShaking,
        isImpact,
        isJumping,
        detectedSteps,
        seq: packetSeq,
      };
    },
    isSupported() {
      return sensorAvailable;
    },
    destroy() {
      window.removeEventListener('devicemotion', onMotion);
    },
  };
}
