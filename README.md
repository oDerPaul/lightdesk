# LightDesk

Musikgesteuerte Lichtsteuerung für Clubs und Veranstaltungen. Läuft lokal unter Windows und Linux, gibt Art-Net aus und wird per Touchscreen bedient. Der DJ wählt Programme, Farben und Effekte, kann aber nichts verstellen: Alles, was die Anlage verändert, liegt hinter einer PIN oder einem Muster.

*Open-source, music-driven lighting control for clubs. Art-Net output at 40 Hz, touch UI, beat detection, Windows and Linux. The interface is in German.*

> **Vorabversion:** Die Software ist automatisch getestet, aber noch nicht an einer echten Anlage erprobt. Vor dem ersten Einsatz bitte einen Probelauf machen.

![DJ-Oberfläche](docs/desk.png)

## Starten

**Fertiges Paket** (von der Release-Seite): entpacken, dann `start.bat` (Windows) oder `./start.sh` (Linux) ausführen. Node.js ist enthalten, installiert wird nichts.

**Aus dem Quellcode:** [Node.js](https://nodejs.org) ab Version 22 installieren, dann dieselben Startskripte verwenden. Beim ersten Start laden sie einmalig die Abhängigkeiten.

Danach im Browser `http://localhost:8090` öffnen. Die PIN zum Bearbeiten ist anfangs **1234**, bitte gleich unter *Bearbeiten → System* ändern.

Unter Windows fragt die Firewall beim ersten Start nach. Für den Zugriff vom DJ-PC muss das private Netzwerk erlaubt sein.

## Vor dem ersten Einsatz

Die mitgelieferte Show passt zu einem Beispiel-Rigg. Eure Geräte haben fast sicher andere Kanäle und Adressen. In dieser Reihenfolge anpassen:

1. **System:** Art-Net-Ziel eintragen (siehe unten).
2. **Geräteprofile:** Kanalbelegung mit der Anleitung der Geräte vergleichen. Wichtig ist der Grundwert des Strobe- bzw. Shutter-Kanals: Bei vielen Geräten bedeutet 0 „zu“.
3. **Raum & Patch:** Adressen und Positionen setzen. Aus den Positionen ergeben sich Reihen und Bahnen für die Lauflichter.
4. **Bewegungsgrenzen:** jeden Moving Head einmessen. Die Beispielwerte sind nur ein vorsichtiger Bereich um die Mitte. Ob dabei jemand geblendet wird, zeigt erst der Test im Raum.
5. **Specials → Discokugel:** Heads auf die Kugel richten.
6. **Showfiles → Speichern unter …**

## Aufbau im Club

```
DJ-PC (Browser) ──LAN──┐
Handy, Tablet ──WLAN───┼── Lichtrechner (LightDesk) ── Art-Net, UDP 6454 ── Node oder USB-Dongle ── DMX
FOH-Touchscreen ───────┘
```

Der Lichtrechner bekommt eine feste IP, z. B. `192.168.1.10`. Alle Stationen zeigen denselben Stand.

| Ausgabe | Art-Net-Ziel |
| --- | --- |
| Netzwerk-Node | IP des Nodes, z. B. `192.168.1.50` (empfohlen) |
| USB-Dongle mit Art-Net-Software auf demselben PC | `127.0.0.1` |
| Broadcast | `255.255.255.255` oder `192.168.1.255` |

Bei mehreren Netzwerkkarten unter *System* die eigene IP der richtigen Karte eintragen. Universen zählen ab 0, manche Nodes ab 1. USB-DMX-Interfaces ohne Art-Net werden nicht direkt unterstützt.

### DJ-PC im Kiosk-Modus

```
scripts\windows\kiosk.bat http://192.168.1.10:8090
scripts/linux/kiosk.sh http://192.168.1.10:8090
```

Das Skript öffnet Chrome, Chromium oder Edge im Vollbild und erlaubt den Audio-Eingang. Ohne das Skript geben Browser Audio nur über `localhost` oder HTTPS frei. Kiosk beenden: `Alt+F4`.

### Musik anschließen

Line-In oder USB-Audio am DJ-PC anschließen, dort *Bearbeiten → Musik & Ruhephasen* öffnen, Eingang wählen und die Analyse starten. Die Station merkt sich das und startet die Analyse künftig selbst.

- **Auto-Sync** folgt der erkannten BPM. Tippen auf TAP oder ±1 übernimmt von Hand.
- **Ruhephase:** Bleiben Bass und Beat einige Sekunden aus, werden Bewegungen langsam und das Licht ruhig. Mit dem Drop geht es weiter.
- **Signalausfall:** Bei gezogenem Kabel läuft die Show mit der letzten BPM weiter.

Ohne Browser geht es mit dem Audio-Helper (benötigt [ffmpeg](https://ffmpeg.org)):

```
node tools/audio-helper.js --list
node tools/audio-helper.js --url ws://192.168.1.10:8090/ws --device "Line In (USB Audio)"
```

### Handy und Tablet

`http://192.168.1.10:8090/mobile` öffnen. Die Freigabe ist anfangs aus und wird unter *Bearbeiten → Mobilgeräte* eingeschaltet, getrennt für Club- und Szenenbedienung. Internet ist nicht nötig.

> **Wenn Gäste im selben WLAN sind:** Trage den DJ-PC als *feste Station* ein oder setze einen *Zugangscode*. Ohne eines von beiden kann jedes Gerät im Netz die normale DJ-Oberfläche öffnen. Besser ist ein eigenes Netz für die Technik, denn Art-Net selbst kennt keinen Schutz und die Verbindung ist unverschlüsselt.

### Autostart

- Windows: `powershell -ExecutionPolicy Bypass -File scripts\windows\autostart.ps1` (entfernen mit `-Remove`)
- Linux: `sudo scripts/linux/install-service.sh` (entfernen mit `--remove`)

## Bedienung

| Bereich | Verhalten |
| --- | --- |
| Programme | Wechsel mit Überblendung. *Auto-Mix* wechselt nach einer einstellbaren Zahl von Beats selbst. |
| Farben | Färben die Washer um, das Muster des Programms läuft weiter. |
| Specials | Strobe und Blinder wirken sofort und nur solange gehalten. Discokugel und Blackouts schalten um. |
| Grundlicht | Parkt den Floor in ruhigem Licht. Die Bühne bleibt frei. Noch einmal tippen oder ein Programm wählen gibt ihn zurück. |
| Szenen / Show | Szenen für Bühne oder Fasching mit *Zurück* und *Weiter*. |
| Bühne | Eigener Dimmer. *Läuft mit Floor* oder *Unabhängig*. |

Farben und Specials können nach einer eingestellten Zeit von selbst enden, der Balken im Button zeigt den Rest. Lässt eine Station die Verbindung fallen, endet ein gehaltener Strobe von selbst.

**Was gewinnt?** Von unten nach oben: Programm mit Farbe → Grundlicht → Szene → Discokugel → Standlicht → Strobe/Blinder (nicht auf Standlicht) → Blackout (außer Lampen mit „Bei Blackout anlassen“). Außerhalb der Betriebszeit ersetzt Putzlicht oder Standby alles.

**Zeitplan:** Öffnet und schließt den Floor zu festen Zeiten, anfangs ausgeschaltet. Vor dem Schließen läuft ein Countdown. Verlängern geht nur mit PIN oder Muster.

**MIDI:** Gerät am Lichtrechner einstecken, dann unter *Bearbeiten → MIDI* auf *Learn* tippen und den Regler oder die Taste bedienen. Fader greifen erst, wenn sie den aktuellen Wert erreichen.

## Daten und Showfiles

Alles liegt im Ordner `data/`. Den ganzen LightDesk-Ordner auf einen anderen PC oder USB-Stick kopieren genügt, auch zwischen Windows und Linux. Nur kopieren, wenn LightDesk beendet ist.

| Datei | Inhalt |
| --- | --- |
| `data/shows/*.ldshow.json` | Showfiles: Geräte, Patch, Raum, Grenzen, Programme, Farben, Specials, Szenen, Stand- und Grundlicht |
| `data/show.json` | Arbeitskopie. Jede Änderung landet sofort hier, im Showfile erst mit *Speichern* |
| `data/backups/` | die letzten fünf Stände je Show |
| `data/system.json` | Art-Net, PIN (als Hash), Zeitplan, Mobilfreigabe, Musik |
| `data/lineup.txt`, `data/midi-map.json`, `data/state.json` | Lineup, MIDI-Belegung, letzter Bedienzustand |

Für einen Stick, der auch auf PCs ohne Node.js läuft: `npm run portable` lädt Node.js für Windows und Linux nach `runtime/`. Manche Linux-Systeme hängen Sticks mit `noexec` ein, dann den Ordner auf die Festplatte kopieren.

PIN vergessen: LightDesk beenden, `npm run reset-pin` ausführen. Danach gilt wieder 1234.

## Sicherheit im Betrieb

- Strobe-Licht kann epileptische Anfälle auslösen. Gäste am Eingang darauf hinweisen und die örtlichen Vorschriften beachten.
- LightDesk ist keine Sicherheitstechnik. Notbeleuchtung und Fluchtwege dürfen nicht davon abhängen, auch nicht über das Standlicht.
- Beim Beenden sendet LightDesk ein letztes Bild ohne Strobe und Nebel. Was Lampen ohne Signal tun, bestimmt der Node.

## Einstellungen beim Start

| Umgebungsvariable | Standard | Zweck |
| --- | --- | --- |
| `LIGHTDESK_PORT` | `8090` | Port der Weboberfläche |
| `LIGHTDESK_HOST` | `0.0.0.0` | `127.0.0.1` sperrt den Zugriff aus dem Netz |
| `LIGHTDESK_DATA` | `./data` | anderer Datenordner |
| `LIGHTDESK_ARTNET=off`, `LIGHTDESK_MIDI=off` | an | zum Ausprobieren ohne Anlage |
| `LIGHTDESK_TIMER_SLACK_MS` | Windows `16`, Linux `1.5` | Windows-Timer sind ungenau, deshalb wartet LightDesk dort aktiv und belegt dafür knapp die Hälfte eines CPU-Kerns. Kleinere Werte sparen Leistung, der Takt schwankt dann. |

HTTPS: Zertifikat als `data/tls/cert.pem` und `data/tls/key.pem` ablegen. `/api/health` liefert den Zustand für eine Überwachung.

## Entwicklung

```
server/   Engine, Art-Net, WebSocket, Speicherung   (Node.js, einzige Pflicht-Abhängigkeit: ws)
shared/   Beat-Erkennung, läuft im Browser und im Audio-Helper
public/   Oberfläche ohne Framework und ohne Build-Schritt
presets/  Beispielshow und Geräteprofile
tests/    npm test
```

Neue Geräteprofile in `presets/fixtures.json` sind als Beitrag willkommen. Bitte vor einem Pull Request `npm test` ausführen.

## Lizenz

[MIT](LICENSE)
