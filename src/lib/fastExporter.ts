// Neuer Export (WebCodecs über Mediabunny):
// - lädt aus Dropbox nur die benötigten Bytes (HTTP-Range-Anfragen),
// - dekodiert Bild für Bild, zeichnet die Overlays darauf und kodiert neu (H.264),
// - übernimmt den Ton (wenn möglich ohne Neukodierung),
// - ist unabhängig von Wiedergabe, Puffern und Fenster-Sichtbarkeit.

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  UrlSource,
} from 'mediabunny'
import { drawShapes, type Shape } from './overlay'

export interface FastExportOptions {
  /** Dropbox-Link (string) oder lokale Datei */
  source: string | File
  start: number
  end: number
  shapes: Shape[]
  maxHeight?: number
  onProgress?: (fraction: number) => void
  onInfo?: (msg: string) => void
}

export interface FastExportResult {
  blob: Blob
  width: number
  height: number
  seconds: number
  bytesFetched: number | null
}

export function fastExportSupported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined'
}

export async function fastExportClip(opts: FastExportOptions): Promise<FastExportResult> {
  if (!fastExportSupported()) throw new Error('WebCodecs wird von diesem Browser nicht unterstützt.')

  // Bei Dropbox mitzählen, wie viele Bytes wirklich geladen werden
  let bytesFetched = 0
  const countingFetch: typeof fetch = async (input, init) => {
    const res = await fetch(input, init)
    const len = Number(res.headers.get('content-length'))
    if (len) bytesFetched += len
    return res
  }

  const input = new Input({
    formats: ALL_FORMATS,
    source:
      typeof opts.source === 'string'
        ? new UrlSource(opts.source, { fetchFn: countingFetch })
        : new BlobSource(opts.source),
  })

  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('Keine Videospur gefunden.')
    const srcW = track.displayWidth
    const srcH = track.displayHeight
    const scale = Math.min(1, (opts.maxHeight ?? 1080) / srcH)
    const width = Math.round((srcW * scale) / 2) * 2
    const height = Math.round((srcH * scale) / 2) * 2
    const firstTs = await track.getFirstTimestamp()
    opts.onInfo?.(
      `Quelle: ${srcW}×${srcH}, Codec ${track.codec ?? 'unbekannt'}, erster Zeitstempel ${firstTs.toFixed(3)} s, Ausschnitt ${opts.start.toFixed(2)}–${opts.end.toFixed(2)} s`,
    )

    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')!

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })

    const conversion = await Conversion.init({
      input,
      output,
      trim: { start: opts.start, end: opts.end },
      video: {
        codec: 'avc',
        bitrate: QUALITY_HIGH,
        forceTranscode: true,
        processedWidth: width,
        processedHeight: height,
        process: (sample) => {
          sample.draw(ctx, 0, 0, width, height)
          drawShapes(ctx, width, height, opts.shapes)
          return canvas
        },
      },
      audio: {},
    })

    for (const d of conversion.discardedTracks) {
      opts.onInfo?.(`Spur verworfen (${d.track.type}): ${d.reason}`)
    }
    if (!conversion.isValid) throw new Error('Export mit diesem Video nicht möglich (siehe verworfene Spuren).')

    conversion.onProgress = (p) => opts.onProgress?.(p)
    await conversion.execute()

    const buffer = (output.target as BufferTarget).buffer
    if (!buffer) throw new Error('Leeres Ergebnis.')
    return {
      blob: new Blob([buffer], { type: 'video/mp4' }),
      width,
      height,
      seconds: opts.end - opts.start,
      bytesFetched: typeof opts.source === 'string' ? bytesFetched : null,
    }
  } finally {
    input.dispose?.()
  }
}
