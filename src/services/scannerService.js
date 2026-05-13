const FAST_SCAN_INTERVAL_MS = 90;
const CAMERA_CONSTRAINTS = {
  video: {
    facingMode: { ideal: 'environment' },
    width: { ideal: 960, max: 1280 },
    height: { ideal: 540, max: 720 },
    frameRate: { ideal: 24, max: 30 }
  },
  audio: false
};

const NATIVE_FORMATS = ['code_128', 'code_39', 'qr_code'];
const BACK_CAMERA_HINTS = ['back', 'rear', 'environment', 'خلف'];

function isFunction(value) {
  return typeof value === 'function';
}

function safeCall(fn, ...args) {
  if (isFunction(fn)) {
    fn(...args);
  }
}

function stopMediaStreamOnVideo(videoElement) {
  const stream = videoElement?.srcObject;
  if (!stream || typeof stream.getTracks !== 'function') {
    return;
  }

  for (const track of stream.getTracks()) {
    track.stop();
  }

  if (videoElement) {
    videoElement.srcObject = null;
  }
}

async function attachStream(videoElement, stream) {
  if (!videoElement) {
    throw new Error('VIDEO_NOT_READY');
  }

  videoElement.srcObject = stream;
  videoElement.muted = true;
  videoElement.playsInline = true;
  videoElement.setAttribute('playsinline', 'true');
  await videoElement.play();
}

function createNativeScannerController({
  stream,
  detector,
  videoElement,
  onCodeDetected,
  onStatus
}) {
  let closed = false;
  let inDetect = false;
  let timerId = null;

  const run = async () => {
    if (closed) {
      return;
    }

    if (!inDetect) {
      inDetect = true;
      try {
        const detections = await detector.detect(videoElement);
        if (Array.isArray(detections) && detections.length > 0) {
          const firstValue = String(detections[0]?.rawValue || '').trim();
          if (firstValue) {
            safeCall(onCodeDetected, firstValue);
          }
        }
      } catch (_error) {
        // Ignore intermittent native detect errors during focus/warmup.
      } finally {
        inDetect = false;
      }
    }

    timerId = window.setTimeout(run, FAST_SCAN_INTERVAL_MS);
  };

  safeCall(onStatus, 'تم تفعيل المسح السريع عبر BarcodeDetector.');
  run();

  return {
    stop() {
      if (closed) {
        return;
      }

      closed = true;
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = null;
      }

      if (stream && typeof stream.getTracks === 'function') {
        for (const track of stream.getTracks()) {
          track.stop();
        }
      }

      if (videoElement) {
        videoElement.srcObject = null;
      }
    }
  };
}

async function createNativeScanner(options) {
  if (!('BarcodeDetector' in window)) {
    throw new Error('NATIVE_SCANNER_NOT_SUPPORTED');
  }

  const stream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
  await attachStream(options.videoElement, stream);
  const detector = new window.BarcodeDetector({ formats: NATIVE_FORMATS });

  return createNativeScannerController({
    ...options,
    stream,
    detector
  });
}

async function pickBackCameraDeviceId() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return null;
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const cameras = devices.filter((item) => item.kind === 'videoinput');
  if (cameras.length === 0) {
    return null;
  }

  const backCamera = cameras.find((camera) => {
    const label = String(camera.label || '').trim().toLowerCase();
    return BACK_CAMERA_HINTS.some((hint) => label.includes(hint));
  });

  return (backCamera || cameras[0])?.deviceId || null;
}

async function createZxingScanner({
  videoElement,
  onCodeDetected,
  onStatus
}) {
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library')
  ]);

  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.QR_CODE
  ]);
  hints.set(DecodeHintType.TRY_HARDER, false);

  const reader = new BrowserMultiFormatReader(hints);
  const deviceId = await pickBackCameraDeviceId();
  const controls = await reader.decodeFromVideoDevice(deviceId, videoElement, (result) => {
    const raw = String(result?.getText?.() || '').trim();
    if (raw) {
      safeCall(onCodeDetected, raw);
    }
  });

  safeCall(onStatus, 'تم تفعيل المسح الاحتياطي عبر ZXing.');

  return {
    stop() {
      if (controls && isFunction(controls.stop)) {
        controls.stop();
      }
      stopMediaStreamOnVideo(videoElement);
    }
  };
}

export async function startScanner({
  videoElement,
  onCodeDetected,
  onStatus,
  onError
}) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('CAMERA_NOT_SUPPORTED');
  }

  try {
    return await createNativeScanner({
      videoElement,
      onCodeDetected,
      onStatus
    });
  } catch (_nativeError) {
    try {
      return await createZxingScanner({
        videoElement,
        onCodeDetected,
        onStatus
      });
    } catch (fallbackError) {
      safeCall(onError, fallbackError);
      throw fallbackError;
    }
  }
}
