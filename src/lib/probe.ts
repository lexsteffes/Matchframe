/**
 * Prüft, ob eine fremde Video-URL CORS-Freigaben sendet (nötig für den Export).
 * Ein erfolgreicher fetch im cors-Modus bedeutet: freigegeben.
 * Lädt nur die Antwort-Header und bricht danach sofort ab.
 */
export async function probeCors(url: string): Promise<{ ok: boolean; detail: string }> {
  const ctrl = new AbortController()
  try {
    const res = await fetch(url, { mode: 'cors', signal: ctrl.signal })
    ctrl.abort()
    return { ok: res.ok, detail: `HTTP ${res.status}, ${res.headers.get('content-type') ?? 'unbekannter Typ'}` }
  } catch (e) {
    return { ok: false, detail: 'Anfrage blockiert: ' + (e as Error).message }
  }
}

function browserName(): string {
  const ua = navigator.userAgent
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? (navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac') : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : 'anderes System'
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const v = ua.match(/(?:Edg|Firefox|Chrome|Version)\/(\d+)/)?.[1]
  return `${b}${v ? ' ' + v : ''} auf ${os}`
}

/**
 * Warum lässt sich ein Video nicht abspielen? Liest Container und Codec aus und
 * gibt eine verständliche Erklärung (z. B. H.265/HEVC auf einem Windows-PC).
 * `detail` = Fehlermeldung des Browsers.
 */
export async function diagnoseVideo(url: string, detail?: string): Promise<string> {
  const tech = (codecStr?: string | null) => ` [Technik: ${[codecStr, detail, browserName()].filter(Boolean).join(' · ')}]`
  const { ALL_FORMATS, Input, UrlSource, VideoSampleSink } = await import('mediabunny')
  const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(url) })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) return 'In der Datei wurde keine Videospur gefunden.' + tech()
    const codec = track.codec
    const codecStr = await track.getCodecParameterString().catch(() => null)
    const dims = `${track.displayWidth}×${track.displayHeight}`
    const decodable = await track.canDecode().catch(() => false)
    if (codec === 'hevc')
      return (
        `Das Video ist im Format H.265/HEVC (${dims}) gespeichert – typisch für iPhone und viele neuere Kameras. ` +
        'Der Mac kann das, dieser Browser auf diesem Rechner aber nicht. ' +
        'Lösung unter Windows: im Microsoft Store die „HEVC-Videoerweiterungen“ installieren und Matchframe in Microsoft Edge öffnen – ' +
        'oder das Video einmal in H.264 umwandeln (z. B. mit dem kostenlosen Programm HandBrake, Voreinstellung „Fast 1080p30“).' +
        tech(codecStr)
      )
    if (!decodable)
      return `Das Videoformat (${codec ?? 'unbekannt'}, ${dims}) wird von diesem Browser nicht unterstützt. Am sichersten ist MP4 mit H.264 – z. B. mit HandBrake umwandeln.` + tech(codecStr)
    // Lässt sich das erste Bild entschlüsseln? Dann sind Datei und Format in Ordnung.
    let frameOk = false
    try {
      const s = await new VideoSampleSink(track).getSample(await track.getFirstTimestamp())
      frameOk = !!s
      s?.close()
    } catch {
      frameOk = false
    }
    return (
      (frameOk
        ? `Format (${codec}, ${dims}) und Datei sind in Ordnung, aber der Videoplayer dieses Browsers verweigert die Wiedergabe.` +
          (/Firefox\//.test(navigator.userAgent)
            ? ' Firefox spielt sehr große Spielvideos oft nicht ab – bitte Matchframe in Microsoft Edge oder Google Chrome öffnen.'
            : ' Bitte Matchframe einmal in einem anderen Browser (Edge, Chrome oder Safari) versuchen.')
        : `Das Format (${codec}, ${dims}) passt, aber die Bilder lassen sich nicht lesen – vermutlich ist die Datei beschädigt oder unvollständig.`) + tech(codecStr)
    )
  } catch {
    return 'Die Datei konnte nicht gelesen werden – evtl. ist sie beschädigt oder kein Video.' + tech()
  } finally {
    input.dispose?.()
  }
}
