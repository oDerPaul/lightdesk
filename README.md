# LightDesk

[🇩🇪 Deutsch](#deutsch) | [🇬🇧 English](#english)

![LightDesk](docs/desk.png)

---

## Deutsch

LightDesk steuert das Licht in Clubs und auf Veranstaltungen passend zur Musik. Es läuft lokal unter Windows und Linux, gibt Art-Net aus und wird per Touchscreen bedient. Der DJ wählt Programme und Farben, alles andere liegt hinter einer PIN oder einem Muster.

> **Vorabversion:** automatisch getestet, aber noch nicht an einer echten Anlage erprobt. Bitte vor dem ersten Einsatz einen Probelauf machen.

### Funktionen

- **Musik:** erkennt Beat, Tempo, Ruhephasen und Drops, auf Wunsch auch das Genre, mit automatischer Aussteuerung
- **Show:** Programme, Farb-Pool, Strobe, Blinder und Blackout, Washer und Moving Heads getrennt steuerbar
- **Bühne:** Szenen, Grundlicht und Standlicht unabhängig vom Floor
- **Zwei PCs:** FOH-PC als Master, DJ-PC als Slave, dazu Handy und Tablet im Browser
- **DMX-Tester:** Lampen direkt über ihre Kanäle prüfen, auch ohne Patch
- **Geräteprofile:** Kanäle live an der Lampe testen und Wertebereiche speichern
- **Betrieb:** Zeitplan mit Putzlicht, MIDI-Controller, gesperrter Vollbildmodus
- **Portabel:** keine Installation, alle Daten liegen im Ordner `data/` neben dem Programm

### Schnellstart

1. Datei von der [Release-Seite](https://github.com/oDerPaul/lightdesk/releases) laden und in einen eigenen, beschreibbaren Ordner legen.

   | System | Datei | Start |
   | --- | --- | --- |
   | Windows 10/11 | `LightDesk-Portable.exe` | Doppelklick |
   | Linux (x86_64) | `LightDesk-x86_64.AppImage` | `chmod +x LightDesk-x86_64.AppImage`, dann `./LightDesk-x86_64.AppImage` |

2. Rolle wählen: **Master** am Lichtrechner (auch bei nur einem PC), **Slave** am DJ-PC.
3. Auf *Bearbeiten* tippen. Die PIN ist anfangs **1234**, bitte gleich unter *System* ändern.
4. Unter *DMX / Art-Net* den Ausgang wählen: Art-Net, USB-DMX oder beides.
5. Geräteprofile, Patch und Bewegungsgrenzen an die eigenen Lampen anpassen. Die mitgelieferte Show ist nur ein Beispiel.

Windows warnt beim ersten Start, weil die Datei nicht signiert ist: *Weitere Informationen → Trotzdem ausführen*. Die Firewall für private Netzwerke freigeben.

### Netzwerk

```
DJ-PC (Slave) ─────────LAN──┐
                            ├── FOH-PC (Master) ── Art-Net ── Node ── DMX
Handy, Tablet (Browser) ────┘
```

Die Adressen sind ein Beispiel und frei wählbar. Wichtig: feste Adressen, gleiche Subnetzmaske, jede Adresse nur einmal.

| Gerät | IP-Adresse | Subnetzmaske |
| --- | --- | --- |
| FOH-PC (Master) | `192.168.200.10` | `255.255.255.0` |
| DJ-PC (Slave) | `192.168.200.11` | `255.255.255.0` |
| Art-Net-Node | `192.168.200.20` | `255.255.255.0` |

Handy und Tablet öffnen `http://192.168.200.10:8090/mobile`. Vorher unter *Bearbeiten → Mobilgeräte* freigeben. Sind Gäste im selben WLAN, dort auch feste Stationen oder einen Zugangscode einrichten.

### Bedienung

| Eingabe | Wirkung |
| --- | --- |
| Kachel antippen | Programm, Farbe oder Special wählen |
| Strobe, Blinder halten | wirkt nur, solange der Finger darauf liegt |
| Fader ziehen | ändert relativ, beim Antippen springt nichts |
| TAP im Takt tippen | Tempo von Hand, *Auto-Sync* folgt wieder der Musik |
| `F11` | Vollbild ein und aus. Gesperrt geht es nur mit PIN oder Muster hinaus |
| `Tab`, Pfeiltasten | Fader auswählen und verstellen |

### DMX-Tester

![DMX-Tester](docs/dmx-tester.png)

*Bearbeiten → DMX-Tester* schickt Werte direkt auf beliebige Kanäle (1–512), auch vom DJ-PC aus.

1. Startkanal und Anzahl der Fader wählen, oder eine Lampe aus dem Patch.
2. *Test starten* und Dimmer, Farbe, Pan und Tilt einstellen.
3. *Test beenden / Alle Testwerte zurücksetzen*. Auch das Verlassen der Seite, Sperren oder eine getrennte Verbindung beenden den Test.

> **Vorsicht:** Testwerte umgehen Dimmer, Blackout und Bewegungsgrenzen.

### Eigene Geräteprofile

1. Unter *Bearbeiten → Geräteprofile* ein Profil anlegen und die Kanäle in der Reihenfolge der Geräteanleitung eintragen.
2. *Test-Startadresse* der Lampe eintragen, z. B. `100`. Jeder Regler wirkt sofort an der Lampe.
3. Passt ein Wert, *Wert speichern* und benennen: `40–49` = Rot, `0–5` = Strobe aus, `10–19` = Gobo 1.

Die Show nutzt diese Bereiche. „Gobo offen“ oder „Strobe aus“ treffen so bei jedem Gerät den richtigen Wert.

### Mehr

- **[Handbuch](docs/HANDBUCH.md):** Master und Slave, Musik anschließen, Genres, Showfiles, Autostart, PIN vergessen, Start aus dem Quellcode, Entwicklung
- **Sicherheit:** Strobe-Licht kann epileptische Anfälle auslösen, bitte Gäste darauf hinweisen. Notbeleuchtung und Fluchtwege dürfen nicht von LightDesk abhängen.
- **Mitmachen:** Geräteprofile für `presets/fixtures.json` sind willkommen. Vor einem Pull Request bitte `npm test` ausführen.
- **Lizenz:** [MIT](LICENSE)

---

## English

LightDesk runs the lights in clubs and at events in time with the music. It works locally on Windows and Linux, outputs Art-Net and is operated by touchscreen. The DJ picks programs and colours, everything else is locked behind a PIN or pattern.

The interface is in German. Menu names below are given as they appear on screen, with a translation.

> **Pre-release:** covered by automated tests, but not yet proven on a real rig. Please do a test run before your first event.

### Features

- **Music:** detects beat, tempo, breakdowns and drops, and optionally the genre, with automatic gain
- **Show:** programs, colour pool, strobe, blinder and blackout, with separate control of washers and moving heads
- **Stage:** scenes, mood light and static light, independent of the dance floor
- **Two PCs:** FOH PC as master, DJ PC as slave, plus phones and tablets in the browser
- **DMX tester:** check lamps directly by channel, even if they are not patched
- **Fixture profiles:** test channels live on the lamp and save value ranges
- **Operation:** opening hours with cleaning light, MIDI controllers, lockable full screen
- **Portable:** nothing to install, all data stays in the `data/` folder next to the program

### Quick start

1. Download the file from the [releases page](https://github.com/oDerPaul/lightdesk/releases) and put it in a writable folder of its own.

   | System | File | Start |
   | --- | --- | --- |
   | Windows 10/11 | `LightDesk-Portable.exe` | double-click |
   | Linux (x86_64) | `LightDesk-x86_64.AppImage` | `chmod +x LightDesk-x86_64.AppImage`, then `./LightDesk-x86_64.AppImage` |

2. Choose the role: **Master** on the lighting PC (also if you only have one PC), **Slave** on the DJ PC.
3. Tap *Bearbeiten* (edit). The initial PIN is **1234**, please change it under *System* right away.
4. Choose the output under *DMX / Art-Net*: Art-Net, USB-DMX or both.
5. Adapt the fixture profiles (*Geräteprofile*), patch (*Raum & Patch*) and movement limits (*Bewegungsgrenzen*) to your lamps. The included show is only an example.

Windows shows a warning on first start because the file is not signed: choose *More info → Run anyway*. Allow access for private networks in the firewall.

### Network

```
DJ PC (slave) ─────────LAN──┐
                            ├── FOH PC (master) ── Art-Net ── node ── DMX
Phone, tablet (browser) ────┘
```

The addresses are an example, use any range you like. What matters: fixed addresses, the same subnet mask, and every address used only once.

| Device | IP address | Subnet mask |
| --- | --- | --- |
| FOH PC (master) | `192.168.200.10` | `255.255.255.0` |
| DJ PC (slave) | `192.168.200.11` | `255.255.255.0` |
| Art-Net node | `192.168.200.20` | `255.255.255.0` |

Phones and tablets open `http://192.168.200.10:8090/mobile`. Enable them first under *Bearbeiten → Mobilgeräte* (mobile devices). If guests share the Wi-Fi, also set up fixed stations or an access code there.

### Controls

| Input | Effect |
| --- | --- |
| Tap a tile | selects a program, colour or special |
| Hold strobe or blinder | active only while your finger is on it |
| Drag a fader | relative change, touching it never makes the light jump |
| Tap TAP to the beat | sets the tempo by hand, *Auto-Sync* follows the music again |
| `F11` | full screen on and off. When locked, leaving it needs the PIN or pattern |
| `Tab`, arrow keys | select and move faders |

### DMX tester

*Bearbeiten → DMX-Tester* sends values straight to any channels (1–512), from the DJ PC too.

1. Choose the start channel (*Startkanal*) and number of faders (*Anzahl Fader*), or a patched lamp.
2. Tap *Test starten* (start test) and set dimmer, colour, pan and tilt.
3. Tap *Test beenden / Alle Testwerte zurücksetzen* (end test and reset all values). Leaving the page, locking or losing the connection also ends the test.

> **Careful:** test values bypass dimmers, blackout and movement limits.

### Your own fixture profiles

1. Create a profile under *Bearbeiten → Geräteprofile* and enter the channels in the order given in the lamp's manual.
2. Enter the lamp's address as *Test-Startadresse*, e.g. `100`. Every slider now acts on the lamp at once.
3. When a value fits, tap *Wert speichern* (save value) and name it: `40–49` = red, `0–5` = strobe off, `10–19` = gobo 1.

The show uses these ranges, so "gobo open" or "strobe off" hits the right value on every fixture.

### More

- **[Manual](docs/HANDBUCH.md) (German):** master and slave, connecting music, genres, show files, autostart, forgotten PIN, running from source, development
- **Safety:** strobe light can trigger epileptic seizures, please warn your guests. Emergency lighting and escape routes must not depend on LightDesk.
- **Contributing:** fixture profiles for `presets/fixtures.json` are welcome. Please run `npm test` before opening a pull request.
- **License:** [MIT](LICENSE)
