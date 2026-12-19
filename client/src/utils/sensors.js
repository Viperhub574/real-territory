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
 * Strict Accelerometer + Gyroscope walking detector.
 * Rejects shaking, rapid reversals, up/down pumping, table impact, sitting wrist-flicks, and jumping.
 * Never fabricates or estimates steps on unsupported devices.
 */
export function createMotionTracker(onStepCallback) {
  let sensorAvailable = false;
  const accSamples = [];
  const gyroSamples = [];
  const peakTimestamps = [];
  let prevMag = null;
  let isShaking = false;
  let isImpact = false;
  let isJumping = false;
  let shakeCooldownUntil = 0;
  let pendingSteps = 0;
  let lastStepAt = 0;
  let wasAboveThreshold = false;
  let packetSeq = 0;

  const onMotion = (e) => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc || (acc.x == null && acc.y == null && acc.z == null)) return;
    sensorAvailable = true;

    const now = Date.now();
    const mag = Math.sqrt((acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2);
    const jerk = prevMag != null ? Math.abs(mag - prevMag) : 0;
    prevMag = mag;

    accSamples.push(mag);
    if (accSamples.length > 30) accSamples.shift();

    const rot = e.rotationRate;
    const gyroMag = rot
      ? Math.sqrt((rot.alpha || 0) ** 2 + (rot.beta || 0) ** 2 + (rot.gamma || 0) ** 2)
      : 0;
    gyroSamples.push(gyroMag);
    if (gyroSamples.length > 30) gyroSamples.shift();

    // Track upward crossings to catch rapid shaking (> 3 oscillations/sec)
    if (mag > 11.4 && !wasAboveThreshold) {
      peakTimestamps.push(now);
      while (peakTimestamps.length > 0 && now - peakTimestamps[0] > 1000) {
        peakTimestamps.shift();
      }
    }

    // Anti-cheat classifications:
    // 1. Impact (table/floor slam)
    isImpact = mag > 32;

    // 2. Jump (free fall + high rebound)
    const hasFreeFall = accSamples.some((v) => v < 6.4);
    const hasJumpPeak = accSamples.some((v) => v > 23);
    isJumping = hasFreeFall && hasJumpPeak;

    // 3. Shaking / up-down pumping / wrist flicking:
    //    - sharp jerk (> 6.5 m/s^2 between samples)
    //    - rapid oscillation (>= 3 peaks inside 1 second)
    //    - high acceleration (> 21.5 m/s^2) or deep downstroke (< 7.2 m/s^2)
    //    - high wrist rotation (gyro > 110 deg/s)
    const rapidOscillation = peakTimestamps.length >= 3;
    const highAccOrDrop = mag > 21.5 || mag < 7.2;
    const highGyro = gyroMag > 110;
    const highJerk = jerk > 6.5;

    if (rapidOscillation || highAccOrDrop || highGyro || highJerk || isImpact || isJumping) {
      isShaking = true;
      pendingSteps = 0; // discard any unsubmitted buffered shake steps
      shakeCooldownUntil = now + 2200;
    } else if (now > shakeCooldownUntil) {
      isShaking = false;
    }

    // 4. Genuine steady walking step band (11.3 - 18.5 m/s^2, min 430ms apart)
    if (now > shakeCooldownUntil && !isShaking && !isImpact && !isJumping) {
      if (mag > 11.3 && mag < 18.5 && !wasAboveThreshold && now - lastStepAt > 430) {
        pendingSteps += 1;
        lastStepAt = now;
        wasAboveThreshold = true;
        if (onStepCallback) onStepCallback();
      } else if (mag < 10.4) {
        wasAboveThreshold = false;
      }
    } else if (mag < 10.4) {
      wasAboveThreshold = false;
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
