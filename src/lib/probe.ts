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

/**
 * Warum lässt sich ein Video nicht abspielen? Liest Container und Codec aus und
 * gibt eine verständliche Erklärung (z. B. H.265/HEVC auf einem Windows-PC).
 */
export async function diagnoseVideo(url: string): Promise<string> {
  const { ALL_FORMATS, Input, UrlSource } = await import('mediabunny')
  const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(url) })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) return 'In der Datei wurde keine Videospur gefunden.'
    const codec = track.codec
    const dims = `${track.displayWidth}×${track.displayHeight}`
    const decodable = await track.canDecode().catch(() => false)
    if (codec === 'hevc')
      return (
        `Das Video ist im Format H.265/HEVC (${dims}) gespeichert – typisch für iPhone und viele neuere Kameras. ` +
        'Der Mac kann das, dieser Browser auf diesem Rechner aber nicht. ' +
        'Lösung unter Windows: im Microsoft Store die „HEVC-Videoerweiterungen“ installieren und Matchframe in Microsoft Edge öffnen – ' +
        'oder das Video einmal in H.264 umwandeln (z. B. mit dem kostenlosen Programm HandBrake, Voreinstellung „Fast 1080p30“).'
      )
    if (!decodable)
      return `Das Videoformat (${codec ?? 'unbekannt'}, ${dims}) wird von diesem Browser nicht unterstützt. Am sichersten ist MP4 mit H.264 – z. B. mit HandBrake umwandeln.`
    return `Das Video (${codec}, ${dims}) sollte abspielbar sein – evtl. ist die Datei beschädigt oder unvollständig heruntergeladen. Bitte erneut versuchen.`
  } catch {
    return 'Die Datei konnte nicht gelesen werden – evtl. ist sie beschädigt oder kein Video.'
  } finally {
    input.dispose?.()
  }
}
