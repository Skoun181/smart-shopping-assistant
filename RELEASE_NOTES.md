# Smart Shopping Assistant – Version 1.0.8 Stable

- Optionale Passkey-Anmeldung (WebAuthn) mit Gerätebestätigung, mehrere registrierte Schlüssel und Verwaltung in den Einstellungen.
- Sitzungen laufen nach 24 Stunden ab; bestehende Sitzungen werden entsprechend verkürzt.
- Passwort bleibt als Fallback; Passwort-Reset widerruft auch Passkeys.
- Sicherheitsrelevante Proxy-Header werden nur von explizit vertrauenswürdigen Proxy-IP-Adressen akzeptiert.
- Automatische SQLite-Migration; portable ZIP-Backups bleiben kompatibel und enthalten keine Passkeys.

## Update

Vorher externes Backup erstellen. Bei HTTPS-Reverse-Proxy-Installationen **vor** der Container-Neuerstellung `TRUSTED_PROXY_IPS` auf die tatsächliche Proxy-Peer-IP und `PUBLIC_ORIGIN` auf die exakte externe HTTPS-Origin setzen. Ohne vertrauenswürdigen Proxy wird dessen HTTPS-Header nicht akzeptiert. Direkter HTTP-Passwortlogin bleibt verfügbar. Stable und Develop nicht mit derselben Datenbank betreiben; Passkeys separat für die Stable-Origin registrieren. Bestehende Mounts und Ports behalten.

[Netzwerkzugriff und Passkeys](docs/network-access.md)
