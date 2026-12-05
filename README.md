# Jarvis

Osobisty asystent działający 24/7 w chmurze. Rozmawiasz z nim przez **bota na Telegramie** albo **panel WWW**.

![Panel Jarvisa](docs/panel.png)

## Co jest gotowe (faza 1, 0 zł)

- **Bot Telegram:** zadania, wydatki z automatyczną kategorią, spotkania, przypomnienia i notatki.
- **Polecenia po polsku bez AI** (`shared/parser.js`), np.:
  - `zadanie: kupić domenę`
  - `wydatek 45 zł obiad`, `wydałem 120 na paliwo biznes`
  - `spotkanie jutro 14:30 call z dostawcą`
  - `przypomnij za 20 min zadzwoń do mamy`, `przypomnij w piątek o 9 faktura`
  - `notatka: pomysł na nazwę`
  - komendy: `/dzis` `/zadania` `/zrobione 2` `/wydatki` `/przypomnienia` `/notatki` `/briefing` `/pomoc`
- **Harmonogram:** przypomnienia, powiadomienie 15 min przed spotkaniem, poranny briefing (7:30) i wieczorne podsumowanie (21:00).
- **Dane:** w Upstash Redis na hostingu, lokalnie w pliku `data/state.json`.
- **Panel WWW (PWA):** żywa kula Jarvisa, oś czasu na 7 dni, zadania do odhaczania, wydatki z podziałem na kategorie, notatki i pasek rozmowy. Panel jest chroniony hasłem, a na telefonie dodajesz go do ekranu początkowego jak aplikację.

## Struktura

| Ścieżka | Co robi |
|---|---|
| `server/index.js` | start serwera, API panelu, `/api/health` |
| `server/bot.js` | bot Telegram (grammY) |
| `server/jarvis.js` | logika: obsługa poleceń, briefing, podsumowania |
| `server/scheduler.js` | sprawdzanie co 30 s: przypomnienia, spotkania, briefing |
| `server/store.js` | dane: Upstash Redis albo plik JSON |
| `shared/parser.js` | reguły po polsku (działają bez AI) |
| `web/` | panel WWW: `index.html`, `app.css`, `app.js`, `orb.js` (kula), manifest i service worker |
| `render.yaml` | blueprint Rendera (plan free, Frankfurt) |

## Uruchomienie lokalne

```bash
npm install
cp .env.example .env   # uzupełnij TELEGRAM_BOT_TOKEN i JARVIS_PASSWORD
npm run dev            # http://localhost:3000
npm test
```

## Wdrożenie (Render, za darmo)

1. **Bot:** w Telegramie napisz do @BotFather `/newbot`, a otrzymany token wpisz jako `TELEGRAM_BOT_TOKEN`.
2. **Baza:** na upstash.com załóż bazę Redis (plan Free, region Europa) i z zakładki REST API skopiuj URL i token.
3. **Render:** wybierz New → Blueprint, wskaż to repo, wpisz zmienne i kliknij Apply.
4. Otwórz `https://TWOJ-ADRES.onrender.com/api/health`. Powinno zwrócić `{"ok":true,...}`.
5. Napisz do bota `/start`. Pierwsza osoba zostaje szefem, chyba że ustawisz `TELEGRAM_OWNER_ID`.
6. **UptimeRobot:** dodaj monitor HTTP na `/api/health` co 5 min, żeby darmowy Render nie usypiał serwera.

> Klucze i hasła wpisuj **tylko** w Environment na Renderze albo w lokalnym `.env`. Nigdy w kodzie ani na czacie.

## Plan

1. ✅ Serwer, bot, reguły, harmonogram, baza
2. ✅ Panel PWA (wersja 1); dalej: kalendarz, ustawienia, edycja wpisów
3. Mózg AI (Claude API) i głos (ElevenLabs), notatki głosowe
4. „Jarvis dzwoni” (web push + rozmowa głosowa), skrót Siri, wspólnik
5. Raporty z projektów, agenci, zadania w przeglądarce
