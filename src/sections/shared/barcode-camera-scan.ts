import {
  canRequestPosCamera,
  requestPosCameraStream,
} from 'src/sections/pos/pos-camera-access';

// ----------------------------------------------------------------------

type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorInstance;

type AttachBarcodeCameraScanOptions = {
  isPaused: () => boolean;
  onCode: (code: string) => void;
  onIdle: () => void;
  onError: (error: unknown) => void;
};

const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];

export function attachBarcodeCameraScan(
  videoEl: HTMLVideoElement,
  { isPaused, onCode, onIdle, onError }: AttachBarcodeCameraScanOptions
): () => void {
  let cancelled = false;
  let intervalId: number | null = null;
  let zxingControls: { stop: () => void } | null = null;

  const stopTracks = () => {
    const media = videoEl.srcObject as MediaStream | null;
    media?.getTracks().forEach((track) => track.stop());
    videoEl.srcObject = null;
  };

  const cleanup = () => {
    cancelled = true;
    if (intervalId !== null) window.clearInterval(intervalId);
    zxingControls?.stop();
    stopTracks();
  };

  async function start() {
    try {
      if (
        !canRequestPosCamera({
          isSecureContext: window.isSecureContext,
          mediaDevices: navigator.mediaDevices,
        })
      ) {
        onError(Object.assign(new Error('insecure'), { name: 'SecurityError' }));
        return;
      }

      const stream = await requestPosCameraStream();
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      videoEl.srcObject = stream;
      await videoEl.play().catch(() => {});
      if (cancelled) return;

      if ('BarcodeDetector' in window) {
        const Detector = (window as unknown as { BarcodeDetector: BarcodeDetectorCtor })
          .BarcodeDetector;
        const detector = new Detector({ formats: BARCODE_FORMATS });

        intervalId = window.setInterval(async () => {
          if (isPaused() || videoEl.readyState < 2) return;
          const codes = await detector.detect(videoEl);
          const raw = codes[0]?.rawValue?.trim();
          if (raw) onCode(raw);
          else onIdle();
        }, 250);
        return;
      }

      const { BrowserMultiFormatReader } = await import('@zxing/browser');
      if (cancelled) return;

      const reader = new BrowserMultiFormatReader();
      zxingControls = await reader.decodeFromStream(stream, videoEl, (result) => {
        if (isPaused()) return;
        const text = result?.getText()?.trim();
        if (text) onCode(text);
        else onIdle();
      });

      if (cancelled) {
        zxingControls?.stop();
        stopTracks();
        zxingControls = null;
      }
    } catch (error) {
      if (!cancelled) onError(error);
    }
  }

  start();
  return cleanup;
}
