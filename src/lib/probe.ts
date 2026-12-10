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
