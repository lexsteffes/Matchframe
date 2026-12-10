# Matchframe

Videoanalyse für Fußball: Aktionen taggen, Szenen nach Tags filtern, in Szenen zeichnen,
Clips trimmen und einzeln oder als Zusammenschnitt exportieren. Videos und Projekte liegen in Dropbox.

**Live:** https://lexsteffes.github.io/matchframe/

## Stand

**Meilenstein 0 – Technik-Test:** prüft in Safari, ob
1. Dropbox-Login (OAuth/PKCE) funktioniert,
2. Videos aus Dropbox gestreamt werden können,
3. ein Pfeil über das Video gezeichnet werden kann,
4. ein Clip mit eingebrannter Zeichnung (inkl. Ton) exportiert und zurück in Dropbox gespeichert werden kann.

## Entwicklung

```bash
npm install
npm run dev      # http://localhost:5173/matchframe/
npm run build    # Produktions-Build nach dist/
```

Jeder Push auf `main` wird automatisch über GitHub Actions auf GitHub Pages veröffentlicht.

## Dropbox-App einrichten

Auf https://www.dropbox.com/developers/apps → *Create app*:
- *Scoped access*, *App folder*, Name z. B. `Matchframe`
- Tab **Permissions:** `files.metadata.read`, `files.content.read`, `files.content.write` aktivieren → *Submit*
- Tab **Settings → OAuth 2 → Redirect URIs:** `https://lexsteffes.github.io/matchframe/` (und für lokale Entwicklung `http://localhost:5173/matchframe/`)
- Den **App key** in der App eingeben (er ist öffentlich, kein Geheimnis; das App-Secret wird nicht gebraucht).
