# LightDesk: Handbuch

[← Zur Übersicht / back to the README](../README.md)

Musikgesteuerte Lichtsteuerung für Clubs und Veranstaltungen. Läuft lokal unter Windows und Linux, gibt Art-Net aus und wird per Touchscreen bedient. Der DJ wählt Programme, Farben und Effekte, kann aber nichts verstellen: Alles, was die Anlage verändert, liegt hinter einer PIN oder einem Muster.

> **Vorabversion:** Die Software ist automatisch getestet, aber noch nicht an einer echten Anlage erprobt. Vor dem ersten Einsatz bitte einen Probelauf machen.

![DJ-Oberfläche](desk.png)

## Starten

Auf der [Release-Seite](https://github.com/oDerPaul/lightdesk/releases) die passende Datei laden, in einen eigenen Ordner legen und starten. Es wird nichts installiert.

| System | Datei | Start |
| --- | --- | --- |
| Windows 10/11 | `LightDesk-Portable.exe` | Doppelklick |
| Linux (x86_64) | `LightDesk-x86_64.AppImage` | `chmod +x LightDesk-x86_64.AppImage`, dann `./LightDesk-x86_64.AppImage` |

LightDesk öffnet sich in einem normalen Fenster. Beim ersten Start fragt es nach der Rolle: **Master** für den Lichtrechner (auch wenn es nur einen PC gibt), **Slave** für den DJ-PC. Vorher geht kein Signal an die Lampen. Der Master nimmt DJ-PC, Tablet und Handy auf Port 8090 an. Neben der Datei entsteht der Ordner `data/` mit allen Shows und Einstellungen. Der Ordner muss also beschreibbar sein.

- **PIN zum Bearbeiten:** anfangs **1234**, bitte gleich unter *Bearbeiten → System* ändern.
- **Vollbild:** Knopf oben rechts oder `F11`. Solange die Oberfläche gesperrt ist, führt nur PIN oder Muster wieder hinaus: Knopf, `F11`, `Esc` und `Alt+F4` sind dann blockiert. `Strg+Alt+Entf`, die Windows-Taste und den Task-Manager kann LightDesk nicht sperren.
- **Beenden:** Fenster schließen oder *Bearbeiten → System → LightDesk beenden*.
- **Windows warnt beim ersten Start** („Der Computer wurde durch Windows geschützt“), weil die Datei nicht signiert ist: *Weitere Informationen → Trotzdem ausführen*.
- **Firewall:** Beim ersten Start den Zugriff für private Netzwerke erlauben, sonst erreichen DJ-PC und Handy den Server nicht.

**Aus dem Quellcode oder ohne Bildschirm** (z. B. Mini-PC als reiner Server): Repository klonen, [Node.js](https://nodejs.org) ab Version 22 installieren und `start.bat` oder `./start.sh` ausführen. Die Oberfläche liegt dann unter `http://localhost:8090`. Ohne Bildschirm lässt sich die Rolle aus der Ferne mit PIN wählen.

## Vor dem ersten Einsatz

Die mitgelieferte Show passt zu einem Beispiel-Rigg. Eure Geräte haben fast sicher andere Kanäle und Adressen. In dieser Reihenfolge anpassen:

1. **DMX / Art-Net:** Ausgang und Ziel eintragen (siehe unten).
2. **Geräteprofile:** Kanalbelegung mit der Anleitung der Geräte vergleichen und live an der Lampe prüfen (siehe [Geräteprofile](#geräteprofile-und-wertebereiche)). Wichtig ist der Strobe- bzw. Shutter-Kanal: Bei vielen Geräten bedeutet 0 „zu“. Dann einen Bereich *Strobe aus / Shutter offen* anlegen.
3. **Raum & Patch:** Adressen und Positionen setzen. Aus den Positionen ergeben sich Reihen und Bahnen für die Lauflichter.
4. **Bewegungsgrenzen:** jeden Moving Head einmessen. Die Beispielwerte sind nur ein vorsichtiger Bereich um die Mitte. Ob dabei jemand geblendet wird, zeigt erst der Test im Raum.
5. **Specials → Discokugel:** Heads auf die Kugel richten.
6. **Showfiles → Speichern unter …**

## Aufbau im Club

```
DJ-PC (LightDesk, Slave) ──LAN──┐
                                ├── FOH-PC (LightDesk, Master) ── Art-Net, UDP 6454 (oder USB) ── Node oder Interface ── DMX
Handy, Tablet (Browser) ──WLAN──┘
```

### Netzwerk und IP-Adressen

LightDesk schreibt keinen Adressbereich vor. **Alle Adressen in dieser Anleitung sind Beispiele und frei an das eigene Netz anpassbar**, etwa `192.168.200.x` mit Subnetzmaske `255.255.255.0` oder die bei Lichtnetzen üblichen Bereiche `2.x.x.x` und `10.x.x.x` mit `255.0.0.0`. Wichtig ist nur: feste Adressen, gleiche Subnetzmaske, jede Adresse einmal.

Beispiel für ein Club-Netz:

| Gerät | Adresse |
| --- | --- |
| FOH-PC (Master, LightDesk) | `192.168.200.10` |
| DJ-PC (Slave, LightDesk) | `192.168.200.11` |
| Art-Net-Node, falls genutzt | `192.168.200.20` |
| Broadcast, falls kein festes Ziel | `192.168.200.255` |

Unter *Bearbeiten → DMX / Art-Net* einstellen. Die Seite zeigt auch, ob gerade gesendet wird, und welche Universen die Show benutzt.

- **Ausgabe über:** Art-Net, USB-DMX oder beides parallel.
- **Netzwerkkarte:** die Karte im Lichtnetz wählen. Das ist wichtig, sobald der PC mehrere hat, z. B. WLAN und Licht-LAN.
- **Ziel:** am besten die feste IP des Nodes. *Broadcast* berechnet LightDesk selbst aus der gewählten Karte. Für einen USB-Dongle mit Art-Net-Software am selben PC *Dongle an diesem PC* wählen.

Universen zählen ab 0, manche Nodes ab 1.

**USB-DMX direkt:** Unterstützt werden Interfaces nach dem Protokoll des Enttec DMX USB Pro, auch von DMXking. Anschluss wählen (Windows `COM3`, Linux `/dev/ttyUSB0`), dazu das Universum. Ein Interface gibt ein Universum aus. Nach dem Abziehen verbindet sich LightDesk selbst wieder. Unter Linux muss der Benutzer in der Gruppe `dialout` sein. Einfache Kabel ohne eigenen Prozessor („Open DMX“) werden nicht unterstützt. Diese Ausgabe ist bisher nur mit nachgebildeten Anschlüssen getestet, vor dem Einsatz also bitte am eigenen Interface prüfen.

### Master und Slave

Auf beiden PCs läuft dasselbe Programm. Die Rolle steht unter *Bearbeiten → Rolle*. Beide PCs brauchen dieselbe Version.

| | Master (FOH-PC) | Slave (DJ-PC) |
| --- | --- | --- |
| Licht (Art-Net) | gibt aus, als einziger im Netz | gibt nie etwas aus |
| Show, Zeitplan, Speichern, MIDI | hier | zeigt und bedient den Stand des Masters |
| Bearbeiten | mit PIN oder Muster | genauso, mit derselben PIN |
| Musik | eigener Eingang möglich | eigener Eingang, Analyse läuft am DJ-PC |
| Handy und Tablet | verbinden sich hier | nicht erreichbar |

**Einrichten:** Am DJ-PC *Slave* wählen und die feste IP des Masters eintragen. Ist am Master eine Liste fester Stationen oder ein Zugangscode gesetzt, muss die IP des DJ-PCs dort stehen oder der Code einmal eingegeben werden.

**Bearbeiten an beiden PCs:** Jede Änderung geht an den Master, wird dort gespeichert und erscheint sofort überall. Haben beide gleichzeitig dasselbe geändert, wird die spätere Änderung mit einem Hinweis abgelehnt, statt die erste zu überschreiben. Nur Rolle, Audio-Eingang und Vollbild gelten für den einzelnen PC.

**Verbindung weg:** Das Licht läuft am Master weiter. Der DJ-PC meldet die Trennung und sperrt Bedienung und Bearbeiten, es wird nichts zum Nachreichen gemerkt. Danach holt er sich selbst den aktuellen Stand.

**Master defekt:** Der DJ-PC legt laufend eine Kopie der Show als `Kopie_vom_Master` ab. Zum Einspringen am DJ-PC die Rolle auf *Master* stellen, unter *Showfiles* die Kopie laden und unter *DMX / Art-Net* das Ziel eintragen. Den alten Master erst wieder starten, wenn einer der beiden Slave ist, sonst senden beide.

### Musik anschließen

Unter *Bearbeiten → Musik & Ruhephasen* den Eingang wählen und die Analyse starten. Der Pegel daneben zeigt sofort, ob Ton ankommt. Die Station merkt sich die Wahl und startet die Analyse künftig selbst.

- **Line-In oder USB-Audio,** z. B. vom Mischpult.
- **Desktop-Audio:** alles, was dieser PC gerade abspielt. Klappt mit dem fertigen Programm unter Windows und Linux (PulseAudio oder PipeWire) ohne Kabel. Chrome und Edge unter Windows fragen dafür nach jedem Neuladen nach der Bildschirmfreigabe, dort „Systemaudio“ einschalten. Browser unter Linux liefern kein Desktop-Audio.

Als *Taktgeber* gilt der DJ-PC oder der FOH-PC. Läuft die Analyse auf beiden, springt nach etwa zwei Sekunden der andere ein, wenn der gewählte ausfällt.

**Audio-Gain:** Steht auf *Auto* und gleicht laute und leise Quellen selbst aus. Der Regler in der DJ-Ansicht geht von −24 bis +24 dB und braucht keine PIN. Wer ihn bewegt, übernimmt von Hand, *Auto* schaltet zurück. Die Streifen im Regler zeigen Bass und Energie, gut sind etwa 50 bis 70 %. Steht unter *Musik & Ruhephasen* „Übersteuert“, ist das Signal schon vor LightDesk zu laut: dort hilft nur, den Eingang am PC oder Mischpult leiser zu stellen.

So verhält sich die Show:

- **Auto-Sync** folgt der erkannten BPM. Tippen auf TAP oder ±1 übernimmt von Hand.
- **Ruhephase:** Bleiben Bass und Beat einige Sekunden aus, bleiben ein schwaches Grundlicht und drei Beams, die langsam durch den Raum wandern und sich abwechseln. In langen Pausen wird es fast dunkel, nur beim DJ bleiben zwei. Anzahl, Tempo und Farbe stehen unter *Musik & Ruhephasen*.
- **Drop:** Mit dem Beat geht sofort die ganze Fläche an und fällt nach einigen Beats ins Muster zurück.
- **Phrasen:** Farben und Muster wechseln alle 16 oder 32 Beats oder beim Drop, nicht auf jedem Schlag.
- **BPM-Kurve** oben: Tempo und Energie der letzten 20 Minuten, Ruhephasen blau.
- **Signalausfall:** Liefert keine Quelle mehr Ton, läuft die Show mit der letzten BPM weiter.

Ohne Browser geht es mit dem Audio-Helper (benötigt [ffmpeg](https://ffmpeg.org)):

```
node tools/audio-helper.js --list
node tools/audio-helper.js --url ws://192.168.200.10:8090/ws --device "Line In (USB Audio)"
# Desktop-Audio unter Linux ohne LightDesk-Programm
parec -d @DEFAULT_MONITOR@ --format=s16le --channels=1 --rate=44100 | node tools/audio-helper.js --stdin --url ws://192.168.200.10:8090/ws
```

### Handy und Tablet

`http://192.168.200.10:8090/mobile` öffnen. Die Freigabe ist anfangs aus und wird unter *Bearbeiten → Mobilgeräte* eingeschaltet, getrennt für Club- und Szenenbedienung. Internet ist nicht nötig.

> **Wenn Gäste im selben WLAN sind:** Trage die IP des DJ-PCs als *feste Station* ein oder setze einen *Zugangscode*. Ohne eines von beiden kann jedes Gerät im Netz die normale DJ-Oberfläche öffnen. Besser ist ein eigenes Netz für die Technik, denn Art-Net selbst kennt keinen Schutz und die Verbindung ist unverschlüsselt.

### Autostart

Für die fertigen Programme genügt eine Verknüpfung im Autostart des Systems. Für den Betrieb aus dem Quellcode:

- Windows: `powershell -ExecutionPolicy Bypass -File scripts\windows\autostart.ps1` (entfernen mit `-Remove`)
- Linux: `sudo scripts/linux/install-service.sh` (entfernen mit `--remove`)

## Bedienung

| Bereich | Verhalten |
| --- | --- |
| Genre | Passt Tempo, Überblendung, Strobe und Ruhephasen an die Musik an (siehe unten). *Auto* erkennt den Stil selbst. |
| PEAK | Für 20 Sekunden mehr Licht und Bewegung. Noch einmal tippen beendet es. |
| Programme | Alle auf einen Blick oder in fünf Gruppen, Wechsel mit Überblendung. *Auto-Mix* wechselt nach einer einstellbaren Zahl von Beats selbst und achtet darauf, dass sich Washer, Beams, Muster und Farben abwechseln. |
| Auswahl gilt für | Programme und Farben für alles, nur für Washer oder nur für Heads. So laufen zwei Programme gleichzeitig. |
| Farb-Pool | Mehrere Farben gleichzeitig wählen. Programme mit dem Schild *Pool* nutzen sie, alle anderen behalten ihre festen Farben. |
| Override | Färbt alles in einer Farbe, bis die Zeit abläuft. Das Muster läuft weiter. |
| Washer, Heads | Eigener Dimmer je Gruppe. Pause friert die Gruppe ein, auch der Auto-Mix lässt sie dann in Ruhe. |
| Specials | Strobe und Blinder wirken sofort und nur solange gehalten. Headlight, Discokugel und Blackouts schalten um. *Headlight* macht alle Floor-Heads hell und offen und dimmt den Rest, nach 20 Sekunden endet es von selbst. Bitte die Richtung unter *Specials* so einstellen, dass niemand geblendet wird. |
| Audio-Gain | Empfindlichkeit der Beat-Erkennung, *Auto* regelt selbst. |
| Einstellungen, DJ-Ansicht, Sperren | Nach der PIN bleibt die Station offen, auch beim Wechsel zurück zur DJ-Ansicht. Gesperrt wird mit *Sperren* oder nach 60 Minuten ohne Bedienung (unter *System* änderbar, 0 = nie). |
| Grundlicht | Parkt den Floor in ruhigem Licht. Die Bühne bleibt frei. Noch einmal tippen oder ein Programm wählen gibt ihn zurück. |
| Szenen / Show | Szenen für Bühne oder Fasching mit *Zurück* und *Weiter*. |
| Bühne | Eigener Dimmer. *Läuft mit Floor* oder *Unabhängig*. |

Override und Specials können nach einer eingestellten Zeit von selbst enden, der Balken im Button zeigt den Rest. Lässt eine Station die Verbindung fallen, endet ein gehaltener Strobe von selbst.

**Was gewinnt?** Von unten nach oben: Programm → Override → Grundlicht → Szene → Discokugel oder Headlight → Standlicht → Strobe/Blinder (nicht auf Standlicht) → Blackout (außer Lampen mit „Bei Blackout anlassen“). Außerhalb der Betriebszeit ersetzt Putzlicht oder Standby alles.

### Genres

| Profil | Verhalten | *Auto* wählt es bei |
| --- | --- | --- |
| MIX | die allgemeinen Einstellungen, alle Programme | allem, was sonst nicht passt |
| HOUSE / TECHNO | Lauflichter und Pulse auf jedem Beat, weiche Übergänge, Farbpaare, kein Strobe von selbst | 118–136 BPM |
| DISCO | Retro-Party: hell und bunt, volle Looks im Wechsel mit Einzeleffekten, höchstens drei Farben je Look | 100–117 BPM |
| DnB CHILL | halbes Tempo, schwebende Flächen, Strobe halb so stark | 160–185 BPM, gebrochener Beat, wenig Bass |
| DnB NEURO | harte Beam-Schnitte, kurzer Strobe beim Drop | 160–185 BPM, gebrochener Beat, viel Bass |
| HARDTEKK | schnelle Chaser, vor allem in Rot, Strobe beim Drop und bei viel Bass | 145–200 BPM, gerader Beat |

- *Beat-Puls ruhiger Muster* (unter *Genres*) lässt auch Flächen und Wellen auf jedem Beat atmen. Bei MIX und HOUSE ist er an.
- **Dichte und Helligkeit:** Im Normalbetrieb leuchtet höchstens die Hälfte der Washer und Heads, Washer mit höchstens 45 %, Heads mit 60 %, Weiß noch dunkler. Welche Lampen mitspielen, wechselt mit jeder Phrase: eine Bahn, zwei Spots, eine Diagonale und so weiter. Alle Lampen mit voller Kraft gibt es bei Peak, Drop, Strobe, Blinder und Headlight. Die drei Regler stehen unter *Bearbeiten → System*, jedes Genre kann eigene Werte haben. Beim Überblenden sind kurz altes und neues Bild zusammen zu sehen.
- *Welche Lampen* legt je Programm eine feste Aufteilung fest. *Alle Lampen* nimmt das Programm von der Mengenbegrenzung aus.
- Mischt ein Programm Weiß mit Farben, leuchten höchstens zwei Heads weiß. Mehr gibt es nur in den Programmen unter *Weiß*.
- *Auto* braucht etwa eine halbe Minute Musik und bleibt mindestens 45 Sekunden bei einem Profil. Halb oder doppelt gemessenes Tempo rechnet es um. Ein Tipp auf ein Genre schaltet *Auto* ab.
- Ein Tipp auf ein Genre startet auch ein passendes Programm. *Auto* wechselt Programme nur, wenn der Auto-Mix läuft.
- Alles ist unter *Bearbeiten → Genres* einstellbar. Bei laufender Musik stehen dort die Messwerte. Die Grenzen sind an künstlichen Signalen abgestimmt und müssen vermutlich an echte Musik angepasst werden.
- Automatische Strobe-Akzente dauern höchstens eine Sekunde, haben mindestens 16 Beats Abstand und kommen nie in Ruhephasen. Ganz abschalten: *Bearbeiten → System → Strobe*.

**Zeitplan:** Öffnet und schließt den Floor zu festen Zeiten, anfangs ausgeschaltet. Vor dem Schließen läuft ein Countdown. Verlängern geht nur mit PIN oder Muster.

**MIDI:** Gerät am Lichtrechner einstecken, dann unter *Bearbeiten → MIDI* auf *Learn* tippen und den Regler oder die Taste bedienen. Fader greifen erst, wenn sie den aktuellen Wert erreichen.

## DMX-Tester

![DMX-Tester](dmx-tester.png)

*Bearbeiten → DMX-Tester* schickt Werte direkt auf einzelne DMX-Kanäle, egal ob dort eine Lampe gepatcht ist. Das geht auch vom DJ-PC aus, gesendet wird immer über den Master.

1. Universum, Startkanal und Anzahl der Fader wählen, oder eine Lampe aus dem Patch. Weitere Kanäle mit *+ Kanal*, die Nummer über jedem Fader ist frei änderbar.
2. *Test starten*. Ab jetzt folgen diese Kanäle nur noch den Fadern, alle anderen laufen in der Show weiter. *Ganzes Universum übernehmen* setzt die anderen auf 0.
3. *Test beenden / Alle Testwerte zurücksetzen* gibt die Kanäle an die Show zurück. Ungepatchte Kanäle gehen auf 0.

Der Test endet auch von selbst: beim Verlassen der Seite, beim Sperren (auch automatisch) und wenn die Verbindung abreißt. Solange er läuft, steht auf allen Stationen oben *DMX-Test läuft*.

> **Vorsicht:** Testwerte umgehen Dimmer, Blackout und Bewegungsgrenzen. Ein Head kann ins Publikum leuchten, eine Nebelmaschine läuft ohne Zeitbegrenzung, und Reset-Kanäle lösen sofort aus.

## Geräteprofile und Wertebereiche

Unter *Bearbeiten → Geräteprofile* bekommt jeder Kanal eine Funktion, einen Grundwert und beliebig viele Bereiche (von, bis, Name, Art).

**Live testen:** *Test-Startadresse* der Lampe eintragen, z. B. 100. Dann hat jeder Kanal einen Regler. Sobald sich ein Wert ändert, geht er an Startadresse + Kanal, die übrigen Kanäle der Lampe stehen auf ihrem Ruhewert, Pan und Tilt in der Mitte. *Licht an* öffnet Dimmer und Farben.

**Übernehmen:** *Wert speichern* legt aus dem aktuellen Wert einen Bereich an, *von = Testwert* und *bis = Testwert* setzen seine Grenzen. *Zeigen* fährt einen Bereich an.

| Kanal | Beispiel |
| --- | --- |
| Strobe | 0–5 *Strobe aus*, 6–255 *Strobe*, langsam → schnell |
| Farbrad | 0–9 *Offen / Weiß*, 40–49 *Farbe* Rot |
| Gobo | 0–9 *Offen*, 10–19 *Gobo* 1, 100–109 *Gobo-Shake* 1 |
| Gobo-Rotation | 0–9 *Stillstand*, 10–120 *links*, 130–255 *rechts* |

So nutzt die Show die Bereiche:

- Ohne Effekt gilt der Bereich *aus*, *offen* oder *Stillstand*. Fehlt er, gilt der Grundwert.
- Innerhalb eines Bereichs wird der Grundwert gesendet, wenn er darin liegt, sonst die Mitte.
- Das Farbrad nimmt die ähnlichste Farbe. Gobos und Shakes sind in Programmen und Szenen über ihren Namen wählbar, die Gobo-Rotation mit Richtung und Tempo.
- Strobe-Effekte blitzen über den Dimmer. Der Strobe-Kanal bleibt dabei auf *aus*, damit Tempo und Dauer begrenzt bleiben.

Ältere Profile mit einzelnen Farb- und Gobo-Werten werden beim Laden umgewandelt und senden dieselben Werte wie vorher.

## Daten und Showfiles

Alles liegt im Ordner `data/` neben dem Programm, nichts in der Registry, in `%APPDATA%` oder `~/.config`. Zum Umziehen Programm und `data/` zusammen auf einen anderen PC oder USB-Stick kopieren. Beide Programme können denselben Ordner nutzen: `.exe` und `.AppImage` nebeneinander legen. Nur kopieren, wenn LightDesk beendet ist.

**Nach einem Update:** Eine vorhandene Show behält ihre Programme. Die neuen kommen mit der Beispielshow unter *Showfiles*. Die eigene Show vorher speichern.

| Datei | Inhalt |
| --- | --- |
| `data/shows/*.ldshow.json` | Showfiles: Geräte, Patch, Raum, Grenzen, Programme, Genres, Farben, Specials, Szenen, Stand- und Grundlicht |
| `data/show.json` | Arbeitskopie. Jede Änderung landet sofort hier, im Showfile erst mit *Speichern* |
| `data/backups/` | die letzten fünf Stände je Show |
| `data/system.json` | Rolle, Art-Net, PIN (als Hash), Zeitplan, Mobilfreigabe, Musik |
| `data/app/`, `data/lightdesk.log` | Fensterdaten und Protokoll des Programms, können gelöscht werden |
| `data/lineup.txt`, `data/midi-map.json`, `data/state.json` | Lineup, MIDI-Belegung, letzter Bedienzustand |

Beim Start entpacken sich beide Programme vorübergehend in den Temp-Ordner des Systems. Manche Linux-Systeme hängen Sticks mit `noexec` ein, dann den Ordner auf die Festplatte kopieren.

PIN vergessen: LightDesk beenden, in `data/system.json` den ganzen Block `"auth": { … },` löschen und neu starten. Danach gilt wieder 1234. Aus dem Quellcode geht auch `npm run reset-pin`.

## Sicherheit im Betrieb

- Strobe-Licht kann epileptische Anfälle auslösen. Gäste am Eingang darauf hinweisen und die örtlichen Vorschriften beachten. Die Genres DnB NEURO und HARDTEKK sowie PEAK bei HOUSE / TECHNO lösen kurze Strobes selbst aus.
- LightDesk ist keine Sicherheitstechnik. Notbeleuchtung und Fluchtwege dürfen nicht davon abhängen, auch nicht über das Standlicht.
- Beim Beenden sendet LightDesk ein letztes Bild ohne Strobe und Nebel. Was Lampen ohne Signal tun, bestimmt der Node.

## Einstellungen beim Start

| Umgebungsvariable | Standard | Zweck |
| --- | --- | --- |
| `LIGHTDESK_PORT` | `8090` | Port der Weboberfläche |
| `LIGHTDESK_HOST` | `0.0.0.0` | `127.0.0.1` sperrt den Zugriff aus dem Netz. Ein Slave ist immer nur am eigenen PC erreichbar. |
| `LIGHTDESK_DATA` | `data/` neben dem Programm | anderer Datenordner |
| `LIGHTDESK_KIOSK=1` | aus | startet gleich im Vollbild, z. B. für den Autostart |
| `LIGHTDESK_ROLE`, `LIGHTDESK_MASTER` | aus `data/system.json` | Rolle fest vorgeben: `master` oder `slave`, dazu z. B. `192.168.200.10:8090` |
| `LIGHTDESK_ARTNET=off`, `LIGHTDESK_MIDI=off` | an | zum Ausprobieren ohne Anlage |
| `LIGHTDESK_TIMER_SLACK_MS` | Windows `16`, Linux `1.5` | Windows-Timer sind ungenau, deshalb wartet LightDesk dort aktiv und belegt dafür knapp die Hälfte eines CPU-Kerns. Kleinere Werte sparen Leistung, der Takt schwankt dann. |

HTTPS: Zertifikat als `data/tls/cert.pem` und `data/tls/key.pem` ablegen. Ein Slave kann sich mit einem HTTPS-Master noch nicht verbinden. `/api/health` liefert den Zustand für eine Überwachung.

## Entwicklung

```
desktop/  Programmhülle (Electron), startet den Server als eigenen Prozess
server/   Engine, Art-Net, WebSocket, Speicherung   (Node.js, einzige Pflicht-Abhängigkeit: ws)
shared/   Beat-Erkennung, läuft im Browser und im Audio-Helper
public/   Oberfläche ohne Framework und ohne Build-Schritt
presets/  Beispielshow und Geräteprofile
tests/    npm test
```

Die Programme baut `npm ci && npm run build` nach `dist/`, jeweils für das eigene System. Ein Tag `v…` baut über GitHub Actions beide und hängt sie an ein Release.

Neue Geräteprofile in `presets/fixtures.json` sind als Beitrag willkommen. Bitte vor einem Pull Request `npm test` ausführen.

## Lizenz

[MIT](../LICENSE)
