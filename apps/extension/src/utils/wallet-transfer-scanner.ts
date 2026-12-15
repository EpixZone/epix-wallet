import {
  BrowserQRCodeReader,
  HTMLCanvasElementLuminanceSource,
  IScannerControls,
} from "@zxing/browser";
import {
  BinaryBitmap,
  ChecksumException,
  DecodeHintType,
  FormatException,
  HybridBinarizer,
  NotFoundException,
  RGBLuminanceSource,
} from "@zxing/library";

function isDetectionMiss(error: unknown): boolean {
  return (
    error instanceof NotFoundException ||
    error instanceof ChecksumException ||
    error instanceof FormatException
  );
}

// On a straight-on display, many module edges can fall between the same
// camera pixels. Vary the grid on successive misses without moving the
// preview or retrying more than once per frame.
const retrySamples = [
  { scale: 1.25, degrees: 0 },
  { scale: 1, degrees: -3 },
  { scale: 0.75, degrees: 0, centered: true },
  // Small codes may be in focus only from farther away. Magnify the
  // center while keeping the original full-frame attempt on every pass.
  { scale: 2, degrees: 9, centered: true },
  { scale: 1, degrees: 0, centered: true, sharpen: true },
];

// Recover edges softened by focus or display scaling. Read the original
// luminance for every neighbor so sharpening cannot feed back into itself.
function sharpenedBitmap(canvas: HTMLCanvasElement): BinaryBitmap {
  const { width, height } = canvas;
  const gray = new HTMLCanvasElementLuminanceSource(canvas).getMatrix();
  const pixels = gray.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const diagonals =
        gray[i - width - 1] +
        gray[i - width + 1] +
        gray[i + width - 1] +
        gray[i + width + 1];
      pixels[i] = 5 * gray[i] - diagonals;
    }
  }
  return new BinaryBitmap(
    new HybridBinarizer(new RGBLuminanceSource(pixels, width, height))
  );
}

function resizeCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number
) {
  // Shrink first so rotation cannot allocate an oversized intermediate.
  if (canvas.width > width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  if (canvas.width !== width) canvas.width = width;
}

function refreshCaptureSize(frame: HTMLCanvasElement, video: HTMLVideoElement) {
  // ZXing allocates its capture canvas once. Camera startup and rotation
  // can change the intrinsic video size while that same stream stays live.
  const { videoWidth, videoHeight } = video;
  if (
    videoWidth > 0 &&
    videoHeight > 0 &&
    (videoWidth !== frame.width || videoHeight !== frame.height)
  ) {
    resizeCanvas(frame, videoWidth, videoHeight);
    const capture = frame.getContext("2d");
    if (!capture) throw new Error("QR capture canvas unavailable");
    capture.drawImage(video, 0, 0);
  }
}

function fitsRetryCanvas(width: number, height: number): boolean {
  return (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0 &&
    width <= 2560 &&
    height <= 2560 &&
    width * height <= 4_000_000
  );
}

function installSamplingRetry(
  reader: BrowserQRCodeReader,
  video: HTMLVideoElement
): () => void {
  let nextSample = 0;
  const decode = reader.decodeFromCanvas.bind(reader);
  let disposed = false;
  let canvas: HTMLCanvasElement | undefined;
  let context: CanvasRenderingContext2D | undefined;
  reader.decodeFromCanvas = (frame) => {
    if (disposed) throw new NotFoundException();
    refreshCaptureSize(frame, video);
    try {
      return decode(frame);
    } catch (error) {
      if (!isDetectionMiss(error)) throw error;
      const { scale, degrees, centered, sharpen } = retrySamples[nextSample];
      nextSample = (nextSample + 1) % retrySamples.length;
      const drawWidth = Math.round(frame.width * scale);
      const drawHeight = Math.round(frame.height * scale);
      // Keep the sharpener at native resolution and limit pixel work on HD video.
      const side = Math.min(
        frame.width,
        frame.height,
        drawWidth,
        drawHeight,
        sharpen ? 768 : Infinity
      );
      const width = centered ? side : drawWidth;
      const height = centered ? side : drawHeight;
      // Bound the extra allocation without changing the exact retry scale.
      if (!fitsRetryCanvas(width, height)) throw error;
      if (!canvas) canvas = document.createElement("canvas");
      resizeCanvas(canvas, width, height);
      if (!context) {
        context = canvas.getContext("2d") ?? undefined;
        if (!context) throw new Error("QR sampling canvas unavailable");
      }
      context.clearRect(0, 0, width, height);
      // Keep nearest-neighbor sampling for the original enlargement.
      context.imageSmoothingEnabled = degrees !== 0 || scale < 1;
      context.save();
      context.translate(width / 2, height / 2);
      context.rotate((degrees * Math.PI) / 180);
      context.drawImage(
        frame,
        -drawWidth / 2,
        -drawHeight / 2,
        drawWidth,
        drawHeight
      );
      context.restore();
      return sharpen
        ? reader.decodeBitmap(sharpenedBitmap(canvas))
        : decode(canvas);
    }
  };
  return () => {
    if (disposed) return;
    disposed = true;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    canvas = undefined;
    context = undefined;
  };
}

async function preferContinuousFocus(stream: MediaStream): Promise<void> {
  const track = stream.getVideoTracks()[0];
  if (!track) return;
  try {
    const capabilities = track.getCapabilities?.() as
      | (MediaTrackCapabilities & { focusMode?: string[] })
      | undefined;
    if (capabilities?.focusMode?.includes("continuous")) {
      const settings = track.getSettings?.() as
        | (MediaTrackSettings & { focusMode?: string })
        | undefined;
      if (settings?.focusMode === "continuous") return;
      const focus: MediaTrackConstraintSet & { focusMode: string } = {
        focusMode: "continuous",
      };
      // applyConstraints replaces the previous constraints. Keep the rear
      // camera and resolution preferences when enabling focus.
      await track.applyConstraints({
        ...track.getConstraints?.(),
        advanced: [focus],
      });
    }
  } catch {
    // Focus control is optional and unavailable on some Android cameras.
  }
}

// Return cleanup immediately, even while Android's permission dialog is open.
export function startWalletTransferScanner(
  video: HTMLVideoElement,
  onScan: (text: string) => boolean,
  onError: () => void
): () => void {
  let stopped = false;
  let stream: MediaStream | undefined;
  let controls: IScannerControls | undefined;
  let disposeSampling: (() => void) | undefined;
  const stop = () => {
    stopped = true;
    disposeSampling?.();
    disposeSampling = undefined;
    const activeControls = controls;
    controls = undefined;
    activeControls?.stop();
    const activeStream = stream;
    stream = undefined;
    activeStream?.getTracks().forEach((track) => track.stop());
    if (video.srcObject === activeStream) video.srcObject = null;
  };
  const fail = () => {
    if (stopped) return;
    stop();
    onError();
  };

  (async () => {
    const cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    stream = cameraStream;
    if (stopped) {
      stop();
      return;
    }
    await preferContinuousFocus(cameraStream);
    if (stopped) return;
    const reader = new BrowserQRCodeReader(
      new Map([[DecodeHintType.TRY_HARDER, true]]),
      // Retry as focus settles without decoding every camera frame.
      { delayBetweenScanAttempts: 250, delayBetweenScanSuccess: 250 }
    );
    disposeSampling = installSamplingRetry(reader, video);
    // Own the stream lifecycle: decodeFromStream would let late ZXing controls
    // clear a newer scanner's source when this video element is reused.
    video.srcObject = cameraStream;
    controls = await reader.decodeFromVideoElement(video, (result, error) => {
      if (stopped) return;
      if (error) {
        // ZXing retries these ordinary misses itself. Other errors terminate
        // its scan loop, so make that failure visible instead of staying busy.
        if (!isDetectionMiss(error)) fail();
        return;
      }
      if (result && onScan(result.getText())) stop();
    });
    if (stopped) stop();
  })().catch(fail);
  return stop;
}
