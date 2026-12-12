// Web Worker: kopiert eine Videodatei in den lokalen Speicher von Matchframe (OPFS).
// Synchrones Schreiben ist in Safari nur in Workern verfügbar – daher dieser Worker.

interface SyncHandle {
  write(buffer: ArrayBuffer | ArrayBufferView, options?: { at?: number }): number
  truncate(size: number): void
  flush(): void
  close(): void
}

interface ImportRequest {
  /** Quelle: Datei vom Mac … */
  file?: File
  /** … oder Download-Link (Dropbox) */
  url?: string
  size?: number
  fileName: string
}

const CHUNK = 16 * 1024 * 1024

self.onmessage = async (e: MessageEvent<ImportRequest>) => {
  const { file, url, size, fileName } = e.data
  let handle: SyncHandle | null = null
  try {
    const root = await navigator.storage.getDirectory()
    const dir = await root.getDirectoryHandle('videos', { create: true })
    const fh = await dir.getFileHandle(fileName, { create: true })
    handle = await (fh as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle()
    handle.truncate(0)
    let offset = 0
    if (file) {
      while (offset < file.size) {
        const buf = await file.slice(offset, offset + CHUNK).arrayBuffer()
        handle.write(buf, { at: offset })
        offset += buf.byteLength
        self.postMessage({ type: 'progress', value: offset / file.size })
      }
    } else if (url) {
      const res = await fetch(url)
      if (!res.ok || !res.body) throw new Error('Download aus Dropbox fehlgeschlagen: HTTP ' + res.status)
      const total = size || Number(res.headers.get('content-length')) || 0
      const reader = res.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        handle.write(value, { at: offset })
        offset += value.byteLength
        if (total) self.postMessage({ type: 'progress', value: offset / total })
      }
    }
    handle.flush()
    handle.close()
    handle = null
    self.postMessage({ type: 'done' })
  } catch (err) {
    try {
      handle?.close()
    } catch {
      /* bereits geschlossen */
    }
    const msg = (err as Error).name === 'QuotaExceededError' ? 'Nicht genug Speicherplatz auf dem Mac.' : (err as Error).message
    self.postMessage({ type: 'error', message: msg })
  }
}
