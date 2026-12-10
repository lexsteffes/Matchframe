// Clip-Export im Browser: Video + Zeichnungen werden auf ein Canvas gezeichnet
// und mit MediaRecorder (inkl. Ton) als Videodatei aufgenommen.
// Läuft in Echtzeit: ein 10-s-Clip braucht ca. 10 s.

import { drawShapes, type Shape } from './overlay'

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]

export function pickMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null
}

export interface Capabilities {
  browser: string
  mediaRecorder: boolean
  mimeType: string | null
  canvasCaptureStream: boolean
  webCodecs: boolean
  videoFrameCallback: boolean
}

export function detectCapabilities(): Capabilities {
  return {
    browser: navigator.userAgent,
    mediaRecorder: typeof MediaRecorder !== 'undefined',
    mimeType: pickMimeType(),
    canvasCaptureStream: typeof HTMLCanvasElement.prototype.captureStream === 'function',
    webCodecs: typeof (window as unknown as { VideoEncoder?: unknown }).VideoEncoder !== 'undefined',
    videoFrameCallback: 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
  }
}

export interface ExportOptions {
  src: string
  /** true, wenn src von einem anderen Server kommt (Dropbox) */
  crossOrigin: boolean
  start: number
  end: number
  shapes: Shape[]
  maxHeight?: number
  onProgress?: (fraction: number) => void
}

export interface ExportResult {
  blob: Blob
  mimeType: string
  width: number
  height: number
  seconds: number
}

function once(target: EventTarget, ok: string, timeoutMs = 20000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => cleanup(new Error(`Zeitüberschreitung beim Warten auf "${ok}"`)), timeoutMs)
    const onOk = () => cleanup()
    const onErr = () => cleanup(new Error('Video konnte nicht geladen werden (Netzwerk/CORS).'))
    function cleanup(err?: Error) {
      clearTimeout(timer)
      target.removeEventListener(ok, onOk)
      target.removeEventListener('error', onErr)
      if (err) reject(err)
      else resolve()
    }
    target.addEventListener(ok, onOk)
    target.addEventListener('error', onErr)
  })
}

export async function exportClip(opts: ExportOptions): Promise<ExportResult> {
  const mimeType = pickMimeType()
  if (!mimeType) throw new Error('Dieser Browser kann keine Videos aufnehmen (MediaRecorder fehlt).')

  const video = document.createElement('video')
  if (opts.crossOrigin) video.crossOrigin = 'anonymous'
  video.playsInline = true
  video.preload = 'auto'
  // Safari drosselt Videos, die nicht im Dokument sind – daher unsichtbar einhängen.
  Object.assign(video.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' })
  document.body.appendChild(video)
  video.src = opts.src

  const audioCtx = new AudioContext()
  try {
    await once(video, 'loadedmetadata')
    const scale = Math.min(1, (opts.maxHeight ?? 1080) / video.videoHeight)
    const width = Math.round((video.videoWidth * scale) / 2) * 2
    const height = Math.round((video.videoHeight * scale) / 2) * 2

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!

    video.currentTime = opts.start
    await once(video, 'seeked')
    ctx.drawImage(video, 0, 0, width, height)
    try {
      ctx.getImageData(0, 0, 1, 1)
    } catch {
      throw new Error(
        'Der Browser sperrt das Video für die Weiterverarbeitung (fehlende CORS-Freigabe der Quelle). Export aus dieser Quelle nicht möglich.',
      )
    }

    // Ton: Video -> WebAudio -> Aufnahme (und weiter auf die Lautsprecher)
    const source = audioCtx.createMediaElementSource(video)
    const dest = audioCtx.createMediaStreamDestination()
    source.connect(dest)
    source.connect(audioCtx.destination)
    await audioCtx.resume()

    const stream = canvas.captureStream(30)
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t))
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const stopped = new Promise<void>((r) => (recorder.onstop = () => r()))

    const duration = opts.end - opts.start
    let done = false
    const renderFrame = () => {
      ctx.drawImage(video, 0, 0, width, height)
      drawShapes(ctx, width, height, opts.shapes)
      opts.onProgress?.(Math.min(1, (video.currentTime - opts.start) / duration))
      if (!done && (video.currentTime >= opts.end || video.ended)) {
        done = true
        video.pause()
        recorder.stop()
      }
    }
    const loop = () => {
      renderFrame()
      if (!done) requestAnimationFrame(loop)
    }

    recorder.start(1000)
    await video.play()
    requestAnimationFrame(loop)
    await stopped
    opts.onProgress?.(1)

    return {
      blob: new Blob(chunks, { type: mimeType.split(';')[0] }),
      mimeType,
      width,
      height,
      seconds: duration,
    }
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
    audioCtx.close()
  }
}
