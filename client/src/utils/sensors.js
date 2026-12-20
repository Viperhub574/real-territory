// Real-world Accelerometer + Gyroscope + Orientation: Accidental vs Deliberate Motion Classifier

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
 * Accidental vs Deliberate Motion Classifier:
 * - Single brief tilt/bump while walking = ACCIDENTAL -> ignored without locking out walking!
 * - Repeated back-and-forth tilting, high-frequency oscillation, or sustained gyro spin
 *   (>= 3 suspicious events in 2.5s) = DELIBERATE -> blocks step counting!
 */
export function createMotionTracker(onStepCallback, onLiveMotionCallback) {
  let sensorAvailable = false;
  let gravityBaseline = 9.81;
  const dynWindow = [0, 0, 0];
  const accSamples = [];
  const dynSamples = [];
  const gyroSamples = [];
  const peakTimestamps = [];
  const suspiciousEvents = []; // timestamps of anomalous tilts/spins in last 2.5s

  let isDeliberate = false;
  let isImpact = false;
  let isJumping = false;
  let deliberateCooldownUntil = 0;
  let accidentalUntil = 0;
  let lastSuspiciousAt = 0;

  let pendingSteps = 0;
  let lastStepAt = 0;
  let inStride = false;
  let wasAboveShakePeak = false;
  let packetSeq = 0;

  let tiltX = 0;
  let tiltY = 0;
  let baseTiltX = null;
  let baseTiltY = null;
  let prevBetaSign = 0;
  let lastUiUpdateAt = 0;

  const recordSuspicious = (now) => {
    // Debounce single physical gesture to 350ms so 1 accidental hand adjustment only logs 1 event
    if (now - lastSuspiciousAt < 350) return;
    lastSuspiciousAt = now;
    accidentalUntil = now + 700;
    suspiciousEvents.push(now);
    while (suspiciousEvents.length > 0 && now - suspiciousEvents[0] > 2500) {
      suspiciousEvents.shift();
    }
    // >= 3 separate anomalous tilts/shakes inside 2.5 seconds = DELIBERATE cheating
    if (suspiciousEvents.length >= 3) {
      isDeliberate = true;
      pendingSteps = 0;
      deliberateCooldownUntil = now + 2000;
    }
  };

  const onOrientation = (e) => {
    if (e.beta == null && e.gamma == null) return;
    sensorAvailable = true;
    const now = Date.now();
    const rawX = e.beta || 0;
    const rawY = e.gamma || 0;
    tiltX = Math.max(-35, Math.min(35, rawX - 45));
    tiltY = Math.max(-35, Math.min(35, rawY));

    if (baseTiltX === null) {
      baseTiltX = rawX;
      baseTiltY = rawY;
    } else {
      const diffX = rawX - baseTiltX;
      const diffY = rawY - baseTiltY;
      const deltaTilt = Math.max(Math.abs(diffX), Math.abs(diffY));
      baseTiltX = baseTiltX * 0.92 + rawX * 0.08;
      baseTiltY = baseTiltY * 0.92 + rawY * 0.08;

      const sign = Math.abs(diffX) > 7 ? Math.sign(diffX) : prevBetaSign;
      // Back-and-forth tilt reversal or large intentional flip (> 14 deg)
      if ((sign !== 0 && prevBetaSign !== 0 && sign !== prevBetaSign && deltaTilt > 9) || deltaTilt > 18) {
        recordSuspicious(now);
      }
      if (Math.abs(diffX) > 7) prevBetaSign = sign;
    }
  };

  const onMotion = (e) => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc || (acc.x == null && acc.y == null && acc.z == null)) return;
    sensorAvailable = true;

    const now = Date.now();
    const mag = Math.sqrt((acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2);

    gravityBaseline = gravityBaseline * 0.94 + mag * 0.06;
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
    const highDynCount = dynSamples.filter((v) => v > 11.0).length;

    if (smoothDyn > 2.0 && !wasAboveShakePeak) {
      wasAboveShakePeak = true;
      peakTimestamps.push(now);
      while (peakTimestamps.length > 0 && now - peakTimestamps[0] > 1000) {
        peakTimestamps.shift();
      }
    } else if (smoothDyn < 0.2) {
      wasAboveShakePeak = false;
    }

    isImpact = Math.abs(dyn) > 24;
    const freeFallSamples = accSamples.filter((v) => v < 5.2).length;
    const reboundSamples = accSamples.filter((v) => v > 23).length;
    isJumping = freeFallSamples >= 2 && reboundSamples >= 1;

    // Single brief gyro twist (> 85 deg/s) logs 1 suspicious event (accidental = no lockout);
    // Repeated twists / rapid shaking (>= 4 peaks/sec) / sustained high force = DELIBERATE!
    if (gyroMag > 85) {
      recordSuspicious(now);
    }

    const rapidShake = peakTimestamps.length >= 5;
    const violentBurst = highDynCount >= 5 || gyroAvg > 75;

    if (rapidShake || violentBurst || isImpact || isJumping) {
      isDeliberate = true;
      pendingSteps = 0;
      deliberateCooldownUntil = now + 2000;
    } else if (now > deliberateCooldownUntil) {
      isDeliberate = false;
    }

    const blockedByCheat = isDeliberate || now <= deliberateCooldownUntil;

    // Walking step detection: accidental single movement does NOT block walking!
    if (!blockedByCheat && !isImpact && !isJumping) {
      // Ignore the single exact sample if a sharp gyro spike (> 115) is occurring right at this millisecond
      if (gyroMag <= 115 && smoothDyn > 0.55 && smoothDyn < 10.5 && !inStride && now - lastStepAt >= 290) {
        inStride = true;
        pendingSteps += 1;
        lastStepAt = now;
        if (onStepCallback) onStepCallback();
      } else if (smoothDyn < 0.05) {
        inStride = false;
      }
    } else if (smoothDyn < 0.05) {
      inStride = false;
    }

    // Emit live telemetry to UI at ~15fps
    if (onLiveMotionCallback && now - lastUiUpdateAt >= 65) {
      lastUiUpdateAt = now;
      const intensity = Math.min(100, Math.round((Math.abs(smoothDyn) * 8) + (gyroMag * 0.5)));
      const state = blockedByCheat
        ? 'DELIBERATE'
        : now <= accidentalUntil
        ? 'ACCIDENTAL'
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
      const detectedSteps = Date.now() > deliberateCooldownUntil ? pendingSteps : 0;
      pendingSteps = 0;
      return {
        sensorAvailable: true,
        stepVariance: variance,
        gyroAvg,
        isShaking: isDeliberate || Date.now() <= deliberateCooldownUntil,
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
