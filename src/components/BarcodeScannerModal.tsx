import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { DecodeHintType } from '@zxing/library';
import { CameraOff, CheckCircle2, Flashlight, RefreshCw, X } from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  strings: StocktakingStrings['camera'];
  lastScannedFeedback: string | null;
  onScan: (barcode: string) => void;
  onClose: () => void;
}

export function BarcodeScannerModal({
  isOpen,
  strings,
  lastScannedFeedback,
  onScan,
  onClose,
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [isStarting, setIsStarting] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scanPulse, setScanPulse] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      if (controlsRef.current) {
        controlsRef.current.stop();
        controlsRef.current = null;
      }
      setTorchOn(false);
      setTorchSupported(false);
      setErrorMessage(null);
      return;
    }

    let cancelled = false;

    const startScanner = async () => {
      setIsStarting(true);
      setErrorMessage(null);
      setTorchOn(false);
      setTorchSupported(false);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setIsStarting(false);
        setErrorMessage(strings.notSupportedError);
        return;
      }

      try {
        const hints = new Map<DecodeHintType, unknown>();
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 180,
          delayBetweenScanSuccess: 700,
        });

        const videoEl = videoRef.current;
        if (!videoEl || cancelled) return;

        const constraints: MediaStreamConstraints = selectedDeviceId
          ? {
              video: {
                deviceId: { exact: selectedDeviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            }
          : {
              video: {
                facingMode: { ideal: 'environment' },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            };

        const controls = await reader.decodeFromConstraints(
          constraints,
          videoEl,
          (result) => {
            if (!result || cancelled) return;
            const code = result.getText().trim();
            if (!code) return;

            const now = Date.now();
            if (
              lastScanRef.current.code === code &&
              now - lastScanRef.current.time < 1500
            ) {
              return;
            }
            lastScanRef.current = { code, time: now };
            setScanPulse(true);
            window.setTimeout(() => setScanPulse(false), 320);
            onScanRef.current(code);
          }
        );

        if (cancelled) {
          controls.stop();
          return;
        }

        controlsRef.current = controls;
        setIsStarting(false);

        if (controls.streamVideoCapabilitiesGet) {
          try {
            const caps = controls.streamVideoCapabilitiesGet((track) => [track]) as MediaTrackCapabilities & {
              torch?: boolean;
            };
            if (caps && caps.torch) {
              setTorchSupported(true);
            }
          } catch {
            // Torch capabilities unavailable
          }
        }

        try {
          const allDevices = await BrowserMultiFormatReader.listVideoInputDevices();
          if (!cancelled) {
            setDevices(allDevices);
          }
        } catch {
          // Ignore device listing errors
        }
      } catch (err) {
        if (cancelled) return;
        setIsStarting(false);
        const msg = err instanceof Error ? err.name : '';
        if (msg === 'NotAllowedError' || msg === 'PermissionDeniedError') {
          setErrorMessage(strings.permissionError);
        } else {
          setErrorMessage(strings.notSupportedError);
        }
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      if (controlsRef.current) {
        controlsRef.current.stop();
        controlsRef.current = null;
      }
    };
  }, [isOpen, selectedDeviceId, strings.notSupportedError, strings.permissionError]);

  if (!isOpen) return null;

  const handleToggleTorch = async () => {
    const controls = controlsRef.current;
    if (!controls || !controls.switchTorch) return;
    const nextState = !torchOn;
    try {
      await controls.switchTorch(nextState);
      setTorchOn(nextState);
    } catch {
      // Ignore unsupported torch toggle
    }
  };

  const handleSwitchCamera = () => {
    if (devices.length < 2) return;
    const currentIndex = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % devices.length;
    setSelectedDeviceId(devices[nextIndex]?.deviceId);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={strings.modalTitle}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6"
    >
      <div className="w-full max-w-xl bg-neutral-950 text-white border border-neutral-800 rounded-3xl overflow-hidden shadow-2xl flex flex-col">
        {/* Top Controls Bar */}
        <div className="px-4 py-3.5 border-b border-neutral-800 flex items-center justify-between gap-3">
          <h2 className="text-sm sm:text-base font-bold truncate">{strings.modalTitle}</h2>
          <div className="flex items-center gap-2 shrink-0">
            {torchSupported && (
              <button
                type="button"
                onClick={handleToggleTorch}
                aria-label={torchOn ? strings.torchOff : strings.torchOn}
                className={`min-h-[44px] min-w-[44px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                  torchOn
                    ? 'bg-[#F75D08] text-neutral-950 border-[#F75D08]'
                    : 'bg-neutral-900 text-neutral-200 border-neutral-700 hover:border-neutral-500'
                }`}
              >
                <Flashlight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            )}

            {devices.length > 1 && (
              <button
                type="button"
                onClick={handleSwitchCamera}
                aria-label={strings.switchCamera}
                title={strings.switchCamera}
                className="min-h-[44px] min-w-[44px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-neutral-900 text-neutral-200 border border-neutral-700 hover:border-neutral-500 rounded-xl transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label={strings.close}
              className="min-h-[44px] px-3.5 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold bg-neutral-900 text-white border border-neutral-700 hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{strings.close}</span>
            </button>
          </div>
        </div>

        {/* Camera Viewport with Red Center Guide Line */}
        <div className="relative aspect-[4/3] sm:aspect-[16/10] w-full bg-black overflow-hidden">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className="w-full h-full object-cover"
          />

          {/* Viewfinder Overlay + Red Horizontal Laser Guide Line */}
          {!errorMessage && (
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-6">
              <div
                className={`relative w-full max-w-sm h-40 sm:h-48 rounded-2xl border-2 transition-colors duration-150 ${
                  scanPulse ? 'border-emerald-400 bg-emerald-500/10' : 'border-white/50'
                }`}
              >
                {/* Framing Corners */}
                <span className="absolute -top-0.5 -start-0.5 w-6 h-6 border-t-4 border-s-4 border-[#F75D08] rounded-tl-xl" />
                <span className="absolute -top-0.5 -end-0.5 w-6 h-6 border-t-4 border-e-4 border-[#F75D08] rounded-tr-xl" />
                <span className="absolute -bottom-0.5 -start-0.5 w-6 h-6 border-b-4 border-s-4 border-[#F75D08] rounded-bl-xl" />
                <span className="absolute -bottom-0.5 -end-0.5 w-6 h-6 border-b-4 border-e-4 border-[#F75D08] rounded-br-xl" />

                {/* Red Center Laser Guide Line */}
                <div
                  aria-hidden="true"
                  className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-red-600 shadow-[0_0_12px_rgba(220,38,38,0.95)]"
                />
              </div>
            </div>
          )}

          {isStarting && !errorMessage && (
            <div className="absolute inset-0 bg-black/70 flex items-center justify-center p-6 text-center">
              <p className="text-sm font-medium text-neutral-200">{strings.starting}</p>
            </div>
          )}

          {errorMessage && (
            <div className="absolute inset-0 bg-neutral-950 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <CameraOff className="w-10 h-10 text-rose-400" aria-hidden="true" />
              <p className="text-sm text-neutral-200 leading-relaxed max-w-sm">{errorMessage}</p>
            </div>
          )}
        </div>

        {/* Bottom Hint & Live Scanned Confirmation */}
        <div className="px-4 py-3.5 bg-neutral-900/90 border-t border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-xs sm:text-sm text-neutral-300">{strings.guideHint}</p>
          {lastScannedFeedback && (
            <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[260px]">{lastScannedFeedback}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
