// Real-world Accelerometer + Gyroscope + Orientation live visualizer & step engine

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
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      await DeviceOrientationEvent.requestPermission();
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
 * Live Phone Motion + Steady-Walking Step Detector.
 * - Counts steps when phone is held steady while walking.
 * - Rejects steps whenever violent/shaking phone movement appears in the live UI.
 */
export function createMotionTracker(onStepCallback, onLiveMotionCallback) {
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
  let wasAboveShakePeak = false;
  let packetSeq = 0;

  let tiltX = 0; // front-back pitch (-35..35 deg clamped)
  let tiltY = 0; // left-right roll (-35..35 deg clamped)
  let lastUiUpdateAt = 0;

  const onOrientation = (e) => {
    if (e.beta == null && e.gamma == null) return;
    sensorAvailable = true;
    tiltX = Math.max(-35, Math.min(35, (e.beta || 0) - 45));
    tiltY = Math.max(-35, Math.min(35, e.gamma || 0));
  };

  const onMotion = (e) => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc || (acc.x == null && acc.y == null && acc.z == null)) return;
    sensorAvailable = true;

    const now = Date.now();
    const mag = Math.sqrt((acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2);

    gravityBaseline = gravityBaseline * 0.9 + mag * 0.1;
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
    const highDynCount = dynSamples.filter((v) => v > 10.5).length;

    if (smoothDyn > 1.8 && !wasAboveShakePeak) {
      wasAboveShakePeak = true;
      peakTimestamps.push(now);
      while (peakTimestamps.length > 0 && now - peakTimestamps[0] > 1000) {
        peakTimestamps.shift();
      }
    } else if (smoothDyn < 0.2) {
      wasAboveShakePeak = false;
    }

    isImpact = Math.abs(dyn) > 22;
    const freeFallSamples = accSamples.filter((v) => v < 5.5).length;
    const reboundSamples = accSamples.filter((v) => v > 21).length;
    isJumping = freeFallSamples >= 2 && reboundSamples >= 1;

    // Violent phone movement / shaking in hand (high gyro rotation or sharp linear spikes or >=4 oscillations/s)
    const rapidShake = peakTimestamps.length >= 4;
    const sustainedShake = highDynCount >= 3 || gyroAvg > 65 || gyroMag > 95;

    if (rapidShake || sustainedShake || isImpact || isJumping) {
      isShaking = true;
      pendingSteps = 0;
      shakeCooldownUntil = now + 1500;
    } else if (now > shakeCooldownUntil) {
      isShaking = false;
    }

    const violentNow = isShaking || now <= shakeCooldownUntil;

    // Count steps ONLY when phone is steady (!violentNow) and walking cadence matches
    if (!violentNow && !isImpact && !isJumping) {
      if (smoothDyn > 0.75 && smoothDyn < 8.5 && !inStride && now - lastStepAt >= 380) {
        inStride = true;
        pendingSteps += 1;
        lastStepAt = now;
        if (onStepCallback) onStepCallback();
      } else if (smoothDyn < -0.25) {
        inStride = false;
      }
    } else if (smoothDyn < -0.25) {
      inStride = false;
    }

    // Emit live phone motion telemetry to UI at ~15fps
    if (onLiveMotionCallback && now - lastUiUpdateAt >= 65) {
      lastUiUpdateAt = now;
      const intensity = Math.min(100, Math.round((Math.abs(smoothDyn) * 8) + (gyroMag * 0.45)));
      const state = violentNow
        ? 'VIOLENT'
        : now - lastStepAt < 1400
        ? 'STEADY_WALK'
        : 'IDLE';
      onLiveMotionCallback({
        tiltX: tiltX || Math.max(-25, Math.min(25, (acc.y || 0) * 2)),
        tiltY: tiltY || Math.max(-25, Math.min(25, (acc.x || 0) * 2)),
        bounceY: Math.max(-10, Math.min(10, smoothDyn * 2.5)),
        intensity,
        gyro: Math.round(gyroMag),
        state,
      });
    }
  };

  window.addEventListener('deviceorientation', onOrientation);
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
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('devicemotion', onMotion);
    },
  };
}
