# MOZO – motyw Shopify dla MOZO STORE

Własny motyw Shopify (Online Store 2.0) z intro „wejście do sklepu” w WebGL, ciemnym designem streetwear,
koszykiem AJAX, filtrami, kontami klientów, zgodami cookies i stopką ze wszystkimi dokumentami prawnymi.

## 1. Jak wgrać (5 minut)

1. Pobierz `mozo-theme.zip`.
2. Panel Shopify → **Sklep online → Motywy → Dodaj motyw → Prześlij plik ZIP**.
3. Motyw pojawi się jako **nieopublikowany** – obecny sklep działa bez zmian.
4. Kliknij **Dostosuj**, aby edytować teksty i zdjęcia, albo **… → Podgląd**, aby zobaczyć sklep z intro.
5. Gdy wszystko sprawdzisz (lista w punkcie 6) → **Opublikuj**.

Przy testach dopisz `?nointro` do adresu, żeby pominąć intro.

## 2. Podział pracy: co robi Shopify, a co motyw

Twój „master prompt” zakładał własny backend. W Shopify **backend, baza danych, panel admina,
płatności, zamówienia, magazyn, rabaty, maile i bezpieczeństwo kasy dostarcza Shopify** – są już
działające, utrzymywane i zgodne z PCI DSS. Budowanie ich od nowa byłoby droższe i mniej bezpieczne.

| Wymaganie z promptu | Kto to robi | Gdzie |
|---|---|---|
| Produkty, warianty, zdjęcia, stany magazynowe | Shopify | Produkty |
| Zamówienia, statusy, historia transakcji, zwroty | Shopify | Zamówienia |
| Klienci, konta, uprawnienia adminów, logi | Shopify | Klienci / Ustawienia → Użytkownicy |
| Kody rabatowe, przeliczanie koszyka po stronie serwera | Shopify | Rabaty (koszyk liczy serwer) |
| Ochrona przed podwójną płatnością/zamówieniem | Shopify Checkout | – |
| Powiadomienia e-mail | Shopify | Ustawienia → Powiadomienia |
| Dashboard ze statystykami | Shopify | Analityka |
| Intro WebGL, strona główna, drop, lookbook | **motyw** | sekcje |
| Katalog, filtry, sortowanie, wyszukiwarka z podpowiedziami | **motyw** + Search & Discovery | kolekcje |
| Strona produktu, warianty, „powiadom o dostępności”, polecane | **motyw** | produkt |
| Koszyk boczny + strona koszyka (AJAX) | **motyw** | – |
| Logowanie, rejestracja, historia zamówień, adresy | **motyw** (klasyczne konta) | patrz uwaga niżej |
| Kontakt, FAQ, odstąpienie, reklamacje | **motyw** | strony |
| Newsletter ze zgodą marketingową | **motyw** → Klienci Shopify | tag `newsletter` |
| Baner cookies z odrzuceniem i zmianą zgody | **motyw** (Customer Privacy API) | – |
| SEO, Schema.org (Organization, WebSite, Product, Breadcrumb, FAQ) | **motyw** | – |

**Konta klientów:** nowe sklepy mają domyślnie „nowe konta klientów” (logowanie kodem e-mail,
strony hostowane przez Shopify). Szablony w `templates/customers/` działają przy **klasycznych kontach**
(Ustawienia → Konta klientów). Obie opcje są w porządku – historia zamówień i statusy działają w każdej.

## 3. Płatności i dostawy – co skonfigurować

Integracje płatności i dostaw w Shopify instaluje się w panelu (aplikacje), **nie w kodzie motywu**.
Motyw nie symuluje płatności ani nadawania paczek.

| Usługa | Jak podłączyć w Shopify | Status |
|---|---|---|
| Karty, Apple Pay, Google Pay | Ustawienia → Płatności → Shopify Payments (jeśli dostępne dla Twojego konta) | do sprawdzenia w panelu |
| BLIK | przez operatora płatności (Shopify Payments lub Przelewy24/PayU) | do sprawdzenia |
| Przelewy24 | Ustawienia → Płatności → dostawcy zewnętrzni → Przelewy24 (umowa z P24) | wymaga umowy i kluczy |
| PayU | Ustawienia → Płatności → PayU (umowa z PayU) | wymaga umowy i kluczy |
| Stripe | Shopify nie podłącza Stripe jako osobnej bramki – jego rolę pełni Shopify Payments | nie dotyczy |
| InPost (Paczkomaty, kurier) | aplikacja InPost z Shopify App Store + umowa z InPost (ShipX) | wymaga umowy |
| DPD, DHL, Orlen Paczka | aplikacja multi-przewoźnik (np. Furgonetka, Apaczka) z App Store | wymaga konta |
| Webhooki, statusy płatności i przesyłek | obsługują je Shopify i aplikacje przewoźników | – |

Żadna z tych integracji **nie była testowana z prawdziwymi danymi** – zrób zamówienie testowe po podłączeniu.

## 4. Brakujące dane (uzupełnij przed startem)

- [ ] **Dane firmy:** nazwa, adres, NIP, REGON, CEIDG/KRS → Ustawienia motywu → Dane firmy **oraz** Ustawienia → Zasady.
- [ ] **Dokumenty prawne** – szkice w `docs/legal/` (regulamin, prywatność, zwroty, wysyłka, cookies, odstąpienie, reklamacje). Uzupełnij `[UZUPEŁNIJ]` i **daj do sprawdzenia prawnikowi**.
- [ ] **Usuń obecny zapis „no refund policy”** – jest niezgodny z prawem konsumenckim (14 dni na odstąpienie).
- [ ] Strony w Sklep online → Strony (uchwyt → szablon):
      `faq` → `page.faq`, `kontakt` → `page.contact`, `odstapienie-od-umowy` → `page.odstapienie`,
      `reklamacje` → `page.reklamacja`, `polityka-cookies` → `page`, `tabela-rozmiarow` → `page`.
      Same pojawią się w stopce.
- [ ] **Menu:** Nawigacja → `main-menu` (np. Nowy drop, Bluzy, Longsleeve, Spodnie, FAQ).
- [ ] **Zdjęcia w wysokiej rozdzielczości** (min. 2000 px) – obecne z Instagrama mają 512 px i są tymczasowe.
- [ ] Opisy produktów, skład, wymiary, tabela rozmiarów (metapole `custom.size_chart` lub strona `tabela-rozmiarow`).
- [ ] **Omnibus:** przy przecenie wpisz najniższą cenę z 30 dni w metapolu `custom.omnibus_lowest_price` (Ustawienia → Dane niestandardowe → Warianty lub Produkty → dodaj definicję, typ „liczba dziesiętna”).
- [ ] Data następnego dropu w sekcji „Odliczanie do dropu” (format `2026-12-20T20:00:00+01:00`).
- [ ] Próg darmowej dostawy – w Ustawieniach motywu **i** w Ustawienia → Wysyłka (muszą się zgadzać).
- [ ] Cookies: używaj **jednego** banera – motywu albo wbudowanego w Shopify (Ustawienia → Prywatność klientów).
- [ ] Opinie: motyw nie pokazuje żadnych opinii. Gdy będą prawdziwe – aplikacja z weryfikacją zakupu (np. Judge.me) i informacja, jak je weryfikujesz (wymóg UOKiK).
- [ ] Domena mozostore.pl – już podpięta.

## 5. Intro

- WebGL bez bibliotek (~10 KB), renderowane w niższej rozdzielczości, więc działa płynnie na telefonach.
- Sekwencja: przelot przez mgłę i korytarz świateł → logo MN wyłania się ze światła → MOZO STORE + cytat → ENTER → kamera przelatuje „przez” logo do sklepu.
- Domyślnie **raz na wizytę i tylko na stronie głównej** (klient z reklamy prosto na produkt nie czeka). Zmienisz w Ustawienia motywu → Intro.
- Zawsze jest przycisk „Pomiń intro” i klawisz Esc. Przy „ograniczonym ruchu” w systemie pokazuje się statyczna plansza. Bez WebGL – animacja CSS.
- Masz render 3D (jak w filmie Dust & Dawn)? Wgraj MP4 w sekcji **Intro / wejście → Wideo** – zastąpi scenę WebGL.

## 6. Testy

Wykonane:
- `shopify theme check` – **65 plików, 0 błędów**.
- Intro i strona główna w Chromium (komputer 1280 px i iPhone 13): sekwencja, przycisk ENTER, pominięcie, brak błędów JS.

Do zrobienia po wgraniu na Shopify (nie da się tego przetestować bez sklepu):
- [ ] Dodanie do koszyka, zmiana ilości, usuwanie (koszyk boczny i /cart).
- [ ] Warianty na stronie produktu, produkt wyprzedany → formularz „powiadom”.
- [ ] Zamówienie testowe (Ustawienia → Płatności → tryb testowy / Bogus Gateway).
- [ ] Rejestracja, logowanie, historia zamówień, adresy.
- [ ] Filtry i sortowanie (włącz filtry w aplikacji Search & Discovery).
- [ ] Formularze: kontakt, newsletter, odstąpienie, reklamacja – czy maile dochodzą.
- [ ] Baner cookies: akceptacja, odrzucenie, zmiana w stopce.
- [ ] Wszystkie linki w stopce.
- [ ] PageSpeed Insights strony głównej i produktu.

## 7. SEO – frazy (do opisów kategorii, produktów i bloga)

streetwear polska, polska marka streetwear, polski streetwear sklep, longsleeve oversize, longsleeve z nadrukiem,
longsleeve moro, longsleeve camo męski, koszulka z długim rękawem oversize, bluza oversize czarna,
bluza z kapturem oversize, dresy oversize, spodnie dresowe szerokie, spodnie dresowe flare, komplet dresowy bluza i spodnie,
ubrania limitowane, limitowana kolekcja ubrań, drop ubrań, nowy drop streetwear, ubrania z cytatem biblijnym,
odzież chrześcijańska streetwear, koszulka Izajasz 60:22, christian streetwear polska, bawełna 300 gsm bluza,
bluza heavyweight, oversize fit, ubrania premium streetwear, mozo store, mozo streetwear, mozo bluza, mozo longsleeve

Zasady: jedna główna fraza na stronę, naturalnie w tytule (H1), meta opisie i pierwszym akapicie.
Tytuły i meta opisy ustawiasz w Shopify przy każdym produkcie/kolekcji („Wyszukiwarka – podgląd”).

## 8. Struktura

```
layout/      theme.liquid (head, SEO, Schema.org, intro), password.liquid
sections/    mozo-intro, header, footer, cart-drawer, hero, marquee, featured-collection,
             drop-countdown, image-with-text, usp, faq, newsletter, main-* (produkt, kolekcja,
             koszyk, wyszukiwarka, strony, blog, 404, hasło), legal-form, predictive-search
snippets/    mozo-mark (logo SVG), icon (Material Icons), product-card, price (Omnibus),
             cart-lines, free-shipping-bar, facets, cookie-banner, meta-tags, address-form
templates/   JSON (OS 2.0) + customers/*.liquid + gift_card.liquid
assets/      mozo.css, mozo.js, mozo-intro.js, mozo-mark.svg, zdjęcia tymczasowe
locales/     pl.default.json
```

Ikony: Google Material Icons (Apache 2.0) jako wbudowany SVG – bez ładowania czegokolwiek z serwerów Google (RODO).
Fonty: z biblioteki Shopify (serwowane z CDN Shopify).
