// Dropbox-Anbindung im Browser (OAuth 2 mit PKCE, ohne Server und ohne App-Secret).
// Die App bekommt nur Zugriff auf ihren eigenen Ordner: Dropbox/Apps/<App-Name>/

const KEY_STORAGE = 'mf.dropbox.appKey'
const TOKEN_STORAGE = 'mf.dropbox.token'
const VERIFIER_STORAGE = 'mf.dropbox.pkceVerifier'

/** Fest eingebauter App-Key. Leer lassen, dann wird er in der App eingegeben. */
export const BUILT_IN_APP_KEY = 'kmukunv4bsqmw16'

interface StoredToken {
  accessToken: string
  refreshToken?: string
  expiresAt: number // ms seit Epoch
}

export interface DropboxEntry {
  '.tag': 'file' | 'folder' | 'deleted'
  name: string
  path_lower: string
  path_display: string
  size?: number
  content_hash?: string
}

/** Keine Internetverbindung (oder Dropbox nicht erreichbar). */
export class OfflineError extends Error {
  constructor() {
    super('Keine Internetverbindung – Dropbox ist gerade nicht erreichbar.')
  }
}

async function netFetch(input: string, init?: RequestInit): Promise<Response> {
  if (!navigator.onLine) throw new OfflineError()
  try {
    return await fetch(input, init)
  } catch (e) {
    if (e instanceof TypeError) throw new OfflineError()
    throw e
  }
}

export function redirectUri(): string {
  return window.location.origin + import.meta.env.BASE_URL
}

export function getAppKey(): string {
  return BUILT_IN_APP_KEY || localStorage.getItem(KEY_STORAGE) || ''
}

export function setAppKey(key: string) {
  localStorage.setItem(KEY_STORAGE, key.trim())
}

function readToken(): StoredToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE)
    return raw ? (JSON.parse(raw) as StoredToken) : null
  } catch {
    return null
  }
}

function writeToken(t: StoredToken) {
  localStorage.setItem(TOKEN_STORAGE, JSON.stringify(t))
}

export function isConnected(): boolean {
  return readToken() !== null
}

export function disconnect() {
  localStorage.removeItem(TOKEN_STORAGE)
}

function base64Url(bytes: Uint8Array): string {
  let s = ''
  bytes.forEach((b) => (s += String.fromCharCode(b)))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Startet den Dropbox-Login (Weiterleitung zu dropbox.com). */
export async function startLogin() {
  const appKey = getAppKey()
  if (!appKey) throw new Error('Kein Dropbox App-Key hinterlegt.')
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)))
  const challenge = base64Url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  )
  sessionStorage.setItem(VERIFIER_STORAGE, verifier)
  const params = new URLSearchParams({
    client_id: appKey,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    redirect_uri: redirectUri(),
    token_access_type: 'offline',
  })
  window.location.assign('https://www.dropbox.com/oauth2/authorize?' + params.toString())
}

/**
 * Anmeldung per Code (ohne Weiterleitung) – für die Dock-App, falls Safari
 * den Dropbox-Login im normalen Browserfenster öffnet.
 * Schritt 1: Dropbox-Seite öffnen; dort wird nach dem Erlauben ein Code angezeigt.
 */
export async function startCodeLogin() {
  const appKey = getAppKey()
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)))
  const challenge = base64Url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  )
  localStorage.setItem(VERIFIER_STORAGE, verifier)
  const params = new URLSearchParams({
    client_id: appKey,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    token_access_type: 'offline',
  })
  window.open('https://www.dropbox.com/oauth2/authorize?' + params.toString(), '_blank')
}

/** Schritt 2: den angezeigten Code eintauschen. */
export async function completeCodeLogin(code: string) {
  const verifier = localStorage.getItem(VERIFIER_STORAGE)
  if (!verifier) throw new Error('Bitte zuerst „Dropbox-Seite öffnen“ klicken.')
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({
      code: code.trim(),
      grant_type: 'authorization_code',
      code_verifier: verifier,
      client_id: getAppKey(),
    }),
  })
  if (!res.ok) throw new Error('Der Code ist ungültig oder abgelaufen. Bitte erneut versuchen.')
  localStorage.removeItem(VERIFIER_STORAGE)
  const data = await res.json()
  writeToken({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  })
}

/**
 * Nach der Rückkehr von Dropbox: Code gegen Token tauschen.
 * Gibt true zurück, wenn ein Login abgeschlossen wurde.
 */
export async function completeLoginFromUrl(): Promise<boolean> {
  const url = new URL(window.location.href)
  const code = url.searchParams.get('code')
  const error = url.searchParams.get('error_description') || url.searchParams.get('error')
  if (!code && !error) return false
  // URL aufräumen, damit der Code nicht in der Adresszeile bleibt
  window.history.replaceState({}, '', redirectUri())
  if (error) throw new Error('Dropbox-Login abgebrochen: ' + error)
  const verifier = sessionStorage.getItem(VERIFIER_STORAGE)
  if (!verifier) throw new Error('Login-Sitzung abgelaufen. Bitte erneut verbinden.')
  sessionStorage.removeItem(VERIFIER_STORAGE)
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({
      code: code!,
      grant_type: 'authorization_code',
      code_verifier: verifier,
      client_id: getAppKey(),
      redirect_uri: redirectUri(),
    }),
  })
  if (!res.ok) throw new Error('Token-Abruf fehlgeschlagen: ' + (await res.text()))
  const data = await res.json()
  writeToken({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  })
  return true
}

async function accessToken(): Promise<string> {
  const t = readToken()
  if (!t) throw new Error('Nicht mit Dropbox verbunden.')
  if (Date.now() < t.expiresAt) return t.accessToken
  if (!t.refreshToken) throw new Error('Dropbox-Sitzung abgelaufen. Bitte neu verbinden.')
  const res = await netFetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: t.refreshToken,
      client_id: getAppKey(),
    }),
  })
  if (!res.ok) {
    disconnect()
    throw new Error('Dropbox-Sitzung abgelaufen. Bitte neu verbinden.')
  }
  const data = await res.json()
  const next = { ...t, accessToken: data.access_token, expiresAt: Date.now() + (data.expires_in - 60) * 1000 }
  writeToken(next)
  return next.accessToken
}

async function rpc<T>(endpoint: string, body: unknown): Promise<T> {
  const res = await netFetch('https://api.dropboxapi.com/2/' + endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + (await accessToken()), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`Dropbox ${endpoint}: ${res.status} ${await res.text()}`)
  return res.json() as Promise<T>
}

/** Dropbox verlangt im API-Arg-Header reines ASCII (Umlaute als \\uXXXX). */
function headerSafeJson(value: unknown): string {
  return JSON.stringify(value).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}

export async function accountName(): Promise<string> {
  const acc = await rpc<{ name: { display_name: string } }>('users/get_current_account', null)
  return acc.name.display_name
}

export async function listFolder(path = ''): Promise<DropboxEntry[]> {
  const entries: DropboxEntry[] = []
  let page = await rpc<{ entries: DropboxEntry[]; cursor: string; has_more: boolean }>('files/list_folder', {
    path,
    recursive: true,
    limit: 2000,
  })
  entries.push(...page.entries)
  while (page.has_more) {
    page = await rpc('files/list_folder/continue', { cursor: page.cursor })
    entries.push(...page.entries)
  }
  return entries
}

/** Kurzlebiger (4 h) direkter Link zum Streamen einer Datei. */
export async function temporaryLink(path: string): Promise<string> {
  const r = await rpc<{ link: string }>('files/get_temporary_link', { path })
  return r.link
}

/** Lädt eine Datei hoch (bis 150 MB in einem Stück). */
export async function upload(path: string, data: Blob): Promise<DropboxEntry> {
  const res = await netFetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + (await accessToken()),
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': headerSafeJson({ path, mode: 'add', autorename: true, mute: true }),
    },
    body: data,
  })
  if (!res.ok) throw new Error('Upload fehlgeschlagen: ' + res.status + ' ' + (await res.text()))
  return res.json()
}

/** Lädt eine Datei als Text herunter. Gibt null zurück, wenn sie nicht existiert. */
export async function downloadText(path: string): Promise<string | null> {
  const res = await netFetch('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + (await accessToken()),
      'Dropbox-API-Arg': headerSafeJson({ path }),
    },
  })
  if (res.status === 409) return null // path/not_found
  if (!res.ok) throw new Error(`Download fehlgeschlagen (${path}): ${res.status}`)
  return res.text()
}

/** Speichert Text/JSON und überschreibt eine vorhandene Datei. */
export async function writeFile(path: string, data: Blob | string): Promise<DropboxEntry> {
  const res = await netFetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + (await accessToken()),
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': headerSafeJson({ path, mode: 'overwrite', mute: true }),
    },
    body: data,
  })
  if (!res.ok) throw new Error('Speichern fehlgeschlagen: ' + res.status + ' ' + (await res.text()))
  return res.json()
}

export async function deletePath(path: string): Promise<void> {
  await rpc('files/delete_v2', { path })
}

/**
 * Lädt große Dateien (z. B. ganze Spiele) in Stücken hoch.
 * Dropbox erlaubt so Dateien bis 350 GB.
 */
export async function uploadLarge(
  path: string,
  file: Blob,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<DropboxEntry> {
  const CHUNK = 16 * 1024 * 1024
  const content = async (endpoint: string, arg: unknown, body: Blob) => {
    const res = await netFetch('https://content.dropboxapi.com/2/' + endpoint, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + (await accessToken()),
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': headerSafeJson(arg),
      },
      body,
      signal,
    })
    if (!res.ok) throw new Error(`Upload fehlgeschlagen (${endpoint}): ${res.status} ${await res.text()}`)
    return res.json()
  }

  if (file.size <= CHUNK) {
    const r = await content('files/upload', { path, mode: 'add', autorename: true, mute: true }, file)
    onProgress?.(1)
    return r
  }
  const { session_id } = await content('files/upload_session/start', { close: false }, file.slice(0, CHUNK))
  let offset = CHUNK
  onProgress?.(offset / file.size)
  while (file.size - offset > CHUNK) {
    await content('files/upload_session/append_v2', { cursor: { session_id, offset }, close: false }, file.slice(offset, offset + CHUNK))
    offset += CHUNK
    onProgress?.(offset / file.size)
  }
  const r = await content(
    'files/upload_session/finish',
    { cursor: { session_id, offset }, commit: { path, mode: 'add', autorename: true, mute: true } },
    file.slice(offset),
  )
  onProgress?.(1)
  return r
}
