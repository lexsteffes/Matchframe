// Export von Szenen (M5) über WebCodecs/Mediabunny:
// - eine oder mehrere Szenen hintereinander in eine MP4-Datei,
// - wahlweise mit Zeichnungen (Standbilder werden für ihre Dauer gehalten) und Kommentar,
// - Ton wird neu kodiert (AAC); während eines Standbilds ist Stille.

import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  UrlSource,
  VideoSampleSink,
  canEncodeAudio,
} from 'mediabunny'
import { drawCaption, drawShapes, type CaptionPos, type Freeze } from './drawing'

export interface ExportClip {
  /** Dropbox-Link oder lokale Datei */
  source: string | File
  start: number
  end: number
  freezes?: Freeze[]
  caption?: string
  captionPos?: CaptionPos
}

export interface ExportOptions {
  /** Zeichnungen, Standbilder und Kommentar einbrennen */
  draw: boolean
  maxHeight?: number
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

export interface ExportResult {
  blob: Blob
  /** true, wenn der Ton weggelassen werden musste */
  noAudio: boolean
}

export class ExportCancelled extends Error {
  constructor() {
    super('Abgebrochen')
  }
}

/** Abstand der wiederholten Bilder während eines Standbilds */
const HOLD_STEP = 0.1

const openInput = (source: string | File) =>
  new Input({ formats: ALL_FORMATS, source: typeof source === 'string' ? new UrlSource(source) : new BlobSource(source) })

/** Freezes, die beim Export wirklich gezeigt werden (wie im Player: innerhalb der Szene) */
function activeFreezes(c: ExportClip, draw: boolean): Freeze[] {
  if (!draw) return []
  return (c.freezes ?? []).filter((f) => f.time >= c.start - 0.05 && f.time < c.end).sort((a, b) => a.time - b.time)
}

export async function exportVideo(clips: ExportClip[], opts: ExportOptions): Promise<ExportResult> {
  if (!clips.length) throw new Error('Keine Szene ausgewählt.')
  const check = () => {
    if (opts.signal?.aborted) throw new ExportCancelled()
  }

  // Ausgabegröße nach der ersten Szene
  const first = openInput(clips[0].source)
  const firstTrack = await first.getPrimaryVideoTrack()
  if (!firstTrack) throw new Error('Keine Videospur gefunden.')
  const scale = Math.min(1, (opts.maxHeight ?? 1080) / firstTrack.displayHeight)
  const W = Math.round((firstTrack.displayWidth * scale) / 2) * 2
  const H = Math.round((firstTrack.displayHeight * scale) / 2) * 2
  const firstAudio = await first.getPrimaryAudioTrack().catch(() => null)
  const audioFmt: { sampleRate: number; channels: number } | null = firstAudio
    ? { sampleRate: firstAudio.sampleRate, channels: firstAudio.numberOfChannels }
    : null
  first.dispose?.()

  const canvas = new OffscreenCanvas(W, H)
  const ctx = canvas.getContext('2d')!

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate: QUALITY_HIGH })
  output.addVideoTrack(video)
  const withAudio = !!audioFmt && (await canEncodeAudio('aac', { numberOfChannels: audioFmt.channels, sampleRate: audioFmt.sampleRate }).catch(() => false))
  const audio = withAudio ? new AudioSampleSource({ codec: 'aac', bitrate: 160_000 }) : null
  if (audio) output.addAudioTrack(audio)
  await output.start()

  const total = clips.reduce((s, c) => s + (c.end - c.start) + activeFreezes(c, opts.draw).reduce((a, f) => a + f.duration, 0), 0)
  let offset = 0 // Startzeit der aktuellen Szene im Ausgabevideo
  let audioCursor = 0
  let anyAudio = false

  const silence = async (from: number, to: number) => {
    if (!audio || !audioFmt || to - from < 0.001) return
    let t = from
    while (t < to - 0.0005) {
      const len = Math.min(1, to - t)
      const frames = Math.max(1, Math.round(len * audioFmt.sampleRate))
      const s = new AudioSample({
        data: new Float32Array(frames * audioFmt.channels),
        format: 'f32-planar',
        numberOfChannels: audioFmt.channels,
        sampleRate: audioFmt.sampleRate,
        timestamp: t,
      })
      await audio.add(s)
      s.close()
      t += frames / audioFmt.sampleRate
    }
    audioCursor = t
  }

  try {
    for (const clip of clips) {
      check()
      const input = openInput(clip.source)
      try {
        const track = await input.getPrimaryVideoTrack()
        if (!track) throw new Error('Keine Videospur gefunden.')
        // Bild einpassen (falls eine Szene aus einem anderen Spiel eine andere Größe hat)
        const k = Math.min(W / track.displayWidth, H / track.displayHeight)
        const dw = track.displayWidth * k
        const dh = track.displayHeight * k
        const dx = (W - dw) / 2
        const dy = (H - dh) / 2
        const freezes = activeFreezes(clip, opts.draw)
        const caption = opts.draw ? clip.caption?.trim() : ''

        const paint = (sample: { draw: (c: OffscreenCanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void }, f?: Freeze) => {
          ctx.fillStyle = '#000'
          ctx.fillRect(0, 0, W, H)
          sample.draw(ctx, dx, dy, dw, dh)
          if (f || caption) {
            ctx.save()
            ctx.translate(dx, dy)
            if (f) drawShapes(ctx, dw, dh, f.shapes)
            if (caption) drawCaption(ctx, dw, dh, caption, clip.captionPos ?? 'left')
            ctx.restore()
          }
        }

        // Bild
        let shift = 0 // Summe der bisher gehaltenen Standbilder in dieser Szene
        let fi = 0
        const sink = new VideoSampleSink(track)
        for await (const s of sink.samples(clip.start, clip.end)) {
          try {
            check()
            const a = Math.max(s.timestamp, clip.start)
            const b = Math.min(s.timestamp + (s.duration || 1 / 25), clip.end)
            if (b <= a) continue
            const ts = offset + (a - clip.start) + shift
            paint(s)
            await video.add(ts, b - a)
            // Standbild(er), die in dieses Bild fallen
            while (fi < freezes.length && freezes[fi].time < b) {
              const f = freezes[fi++]
              paint(s, f)
              const holdStart = offset + (b - clip.start) + shift
              for (let t = 0; t < f.duration - 1e-6; t += HOLD_STEP) {
                await video.add(holdStart + t, Math.min(HOLD_STEP, f.duration - t))
              }
              shift += f.duration
            }
            opts.onProgress?.(Math.min(0.999, (ts + (b - a)) / total))
          } finally {
            s.close()
          }
        }
        const clipLen = clip.end - clip.start + freezes.reduce((x, f) => x + f.duration, 0)

        // Ton
        if (audio) {
          const at = await input.getPrimaryAudioTrack().catch(() => null)
          if (at) {
            const asink = new AudioSampleSink(at)
            let ashift = 0
            let afi = 0
            for await (const s of asink.samples(clip.start, clip.end)) {
              try {
                check()
                if (s.timestamp < clip.start - 0.001 || s.sampleRate !== audioFmt!.sampleRate || s.numberOfChannels !== audioFmt!.channels) continue
                while (afi < freezes.length && freezes[afi].time <= s.timestamp) ashift += freezes[afi++].duration
                const ts = offset + (s.timestamp - clip.start) + ashift
                if (ts + s.duration > offset + clipLen + 0.001) break
                if (ts < audioCursor - 0.002) continue // Überlappung
                await silence(audioCursor, ts) // Lücke (z. B. Standbild) mit Stille füllen
                s.setTimestamp(ts)
                await audio.add(s)
                anyAudio = true
                audioCursor = ts + s.duration
              } finally {
                s.close()
              }
            }
          }
          await silence(audioCursor, offset + clipLen)
        }
        offset += clipLen
      } finally {
        input.dispose?.()
      }
    }
    await output.finalize()
  } catch (e) {
    await output.cancel().catch(() => {})
    throw e
  }
  const buffer = (output.target as BufferTarget).buffer
  if (!buffer) throw new Error('Leeres Ergebnis.')
  opts.onProgress?.(1)
  return { blob: new Blob([buffer], { type: 'video/mp4' }), noAudio: !anyAudio }
}
