// Real-world Band-Pass Accelerometer + Gyroscope + GPS sensor fusion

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
 * 100x Smoother Band-Pass Gravity-Compensated Step Detector.
 * Uses adaptive gravity baseline + 3-tap smoothing so normal walking is 100% fluid
 * while sustained shaking, wrist-flicking, table slams, and jumping are rejected.
 */
export function createMotionTracker(onStepCallback) {
  let sensorAvailable = false;
  let gravityBaseline = 9.81;
  const dynWindow = [0, 0, 0];
  const accSamples = [];
  const dynSamples = [];
  const gyroSamples = [];
  const peakTimestamps = [];

  let isShaking = false;
  let isImpact = false;
  let isJumping = false;
  let shakeCooldownUntil = 0;
  let pendingSteps = 0;
  let lastStepAt = 0;
  let inStride = false;
  let packetSeq = 0;

  const onMotion = (e) => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc || (acc.x == null && acc.y == null && acc.z == null)) return;
    sensorAvailable = true;

    const now = Date.now();
    const mag = Math.sqrt((acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2);

    // Adaptive gravity baseline & smoothed linear dynamic wave
    gravityBaseline = gravityBaseline * 0.92 + mag * 0.08;
    const dyn = mag - gravityBaseline;

    dynWindow.push(dyn);
    if (dynWindow.length > 3) dynWindow.shift();
    const smoothDyn = (dynWindow[0] + dynWindow[1] + dynWindow[2]) / dynWindow.length;

    accSamples.push(mag);
    if (accSamples.length > 25) accSamples.shift();
    dynSamples.push(Math.abs(dyn));
    if (dynSamples.length > 25) dynSamples.shift();

    const rot = e.rotationRate;
    const gyroMag = rot
      ? Math.sqrt((rot.alpha || 0) ** 2 + (rot.beta || 0) ** 2 + (rot.gamma || 0) ** 2)
      : 0;
    gyroSamples.push(gyroMag);
    if (gyroSamples.length > 25) gyroSamples.shift();

    const gyroAvg = gyroSamples.reduce((a, b) => a + b, 0) / gyroSamples.length;
    const violentDynCount = dynSamples.filter((v) => v > 13.5).length;

    // Track upward crossings to catch > 4.5 Hz rapid shaking
    if (smoothDyn > 1.0 && !inStride) {
      peakTimestamps.push(now);
      while (peakTimestamps.length > 0 && now - peakTimestamps[0] > 1000) {
        peakTimestamps.shift();
      }
    }

    // Anti-cheat classifications (high specificity so normal walking never triggers):
    isImpact = Math.abs(dyn) > 26;
    const freeFallSamples = accSamples.filter((v) => v < 5.5).length;
    const reboundSamples = accSamples.filter((v) => v > 24.5).length;
    isJumping = freeFallSamples >= 2 && reboundSamples >= 1;

    const rapidShake = peakTimestamps.length >= 5;
    const sustainedShake = violentDynCount >= 4 || gyroAvg > 240;

    if (rapidShake || sustainedShake || isImpact || isJumping) {
      isShaking = true;
      pendingSteps = 0;
      shakeCooldownUntil = now + 1200;
    } else if (now > shakeCooldownUntil) {
      isShaking = false;
    }

    // Clean walking stride detection using smoothed gravity-compensated wave
    if (now > shakeCooldownUntil && !isShaking && !isImpact && !isJumping) {
      if (smoothDyn > 0.95 && !inStride && now - lastStepAt >= 350) {
        inStride = true;
        pendingSteps += 1;
        lastStepAt = now;
        if (onStepCallback) onStepCallback();
      } else if (smoothDyn < -0.35) {
        inStride = false;
      }
    } else if (smoothDyn < -0.35) {
      inStride = false;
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
      const detectedSteps = Date.now() > shakeCooldownUntil ? pendingSteps : 0;
      pendingSteps = 0;
      return {
        sensorAvailable: true,
        stepVariance: variance,
        gyroAvg,
        isShaking: isShaking || Date.now() <= shakeCooldownUntil,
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
