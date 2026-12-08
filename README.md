# Over the Wire

Ett grand strategy-spel om andra världskriget för webbläsare och mobil, med multiplayer och HoI2-inspirerat tempo.
Arbetsnamn. Hobbyprojekt.

## Struktur

```
packages/
  sim/       Ren, deterministisk spellogik (ingen I/O). Delas av server och klient.
  data/      Kartor, scenarier, nationer och events (JSON/YAML) + Zod-validering.
  protocol/  Meddelandetyper mellan klient och server.
apps/
  server/    Auktoritativ spelserver (WebSocket). Kör simuleringen och skickar diffar.
  web/       Klient (Vite + React + WebGL2). Touch först, fungerar på mobil.
tools/
  mapgen/    Genererar provinskartor från Natural Earth.
```

## Kom igång

Kräver Node 22 och pnpm 10 (`corepack enable`).

```sh
pnpm install
pnpm dev            # startar server (ws://localhost:8787) och klient (http://localhost:5173)
pnpm test           # tester + datavalidering
pnpm typecheck
```

Testa på mobil: anslut telefonen till samma wifi och öppna `http://<datorns-ip>:5173`.
Testa multiplayer: öppna två flikar och välj Tyskland respektive Polen.

## Styrning

| | Desktop | Touch |
|---|---|---|
| Välj enheter | Vänsterklick på counter (shift = lägg till), shift+drag = ruta | Tryck på counters (varje tryck lägger till/tar bort), **Area select** + drag = ruta |
| Flytta / anfalla | **Högerklick** på provins, eller **M** och sedan klick | **Move** och sedan tryck på målet, eller långt tryck på provinsen |
| Avmarkera | Vänsterklick på provins, Esc | Tryck på provins, ✕ |
| Stoppa | H | Halt |
| Panorera / zooma | Dra, piltangenter/WASD / hjul, +/− | Dra / nyp |
| Paus / hastighet | Blanksteg / 1–5 | Knapparna nere |
| Kartläge (politisk/försörjning) | V eller knapparna nere till vänster | Knapparna nere till vänster |

Med enheter valda visar muspekaren väg, restid och om det blir anfall innan man klickar.

Varje counter har en statusikon: blå pil = på väg, röd = anfaller, grön sköld = försvarar, orange bakåtpil = har retirerat, z = omorganiserar. Egna förflyttningar ritas som pilar med ankomsttid vid målet. När du ger en marschorder växer pilen fram längs rutten till målet. Hovra över en counter (desktop) eller välj den för att se vad varje enhet gör.

Utzoomat krymper counters, och långt ut slås närliggande staplar från samma nation ihop till grupper. Klick på en grupp zoomar in.

## AI

Nationer utan mänsklig spelare styrs av en enkel AI (`packages/sim/src/ai.ts`). Den tänker var 6:e speltimme:

1. Avbryter anfall där organisationen är slut.
2. Anfaller fientliga grannprovinser där den har minst 1,4 gånger försvarets styrka, och tar tomma provinser med snabba enheter.
3. Flyttar övriga enheter till de mest hotade frontprovinserna.

"Historisk AI" (på som standard) gör att AI-nationer alltid väljer det historiska alternativet i events.

## Kartan

- **Huvudstäder** visas som stjärnor och **större städer** (över 300 000 invånare) som fyrkanter, större ju fler invånare.
- **Urban terräng** (städer över en miljon invånare) ritas som ett kvartersmönster som är tätast i stadskärnan och glesnar utåt.
- Terrängens färgton tonas ner när man zoomar ut, så att länderna behåller sin politiska färg.
- **Krigsgränser** ritas som streckade röda linjer mellan alla två länder som är i krig med varandra. Gränslinjerna plockas ut som vektorer ur provinskartan när den laddas.
- **Landsnamn** ligger i bakgrunden med glesa versaler längs landets huvudriktning, i en lätt båge. De räknas om när kontrollen över provinser ändras, och krymps, flyttas eller vrids så att de håller sig inom det egna landet (hav under texten är okej).

## Försörjning

Inspirerad av HoI2 men förenklad (`packages/sim/src/supply.ts`):

- **Hemland** = egna provinser som hänger ihop med huvudstaden. Från hemlandet sprids försörjning genom provinser man kontrollerar, även ockuperat land.
- Egna kustområden som är avskilda från huvudstaden, som Ostpreussen 1939, försörjs över havet (85 %).
- Nivån sjunker med avståndet: full de första två stegen in i ockuperat land, sedan 85 %, 70 %, 55 %, 40 % och lägst 30 %. Är huvudstaden förlorad är taket 60 %.
- **Inringade** enheter (ingen väg till hemlandet) har ingen försörjning. De tappar organisation och ungefär 2 % styrka per dag, och förintas till slut.
- Dålig försörjning ger långsammare återhämtning, ingen påfyllning (under 75 %) och lägre stridskraft (ner till 50 %).
- Kartläget **Supply** (knapp eller V) visar försörjningen i dina provinser. Counters med låg eller ingen försörjning får en orange eller röd varning.

## Världskartan

`SCENARIO=world_1939 pnpm dev` startar världskartan, ett provisoriskt scenario utan arméer, för att titta på kartan. Den fullständiga datan för 1939 kommer i ett senare steg.

- **Format:** Millers cylindriska projektion, 12 288 × 5 575 pixlar (cirka 2 km per pixel i Europa). Kartan går runt i öst–väst.
- **Fyra täthetsnivåer** (målstorlek per provins):

  | Nivå | Områden | Provinsstorlek |
  |---|---|---|
  | S | England, Benelux, Ruhr, Paris, Poslätten, Berlin–Schlesien–Böhmen, Moskva, Leningrad, Kanto–Kansai | ~3 500 km² |
  | A | övriga Europa, Medelhavskusten, Mellanöstern, Japan, Korea, östra Kina | ~9 000 km² |
  | B | Volga–Ural, Indien, Sydostasien, USA, Kanada, Östafrika | ~50 000 km² |
  | C | resten (Sibirien, Sahara, Amazonas …) | ~260 000 km² |

  Övergångarna mellan nivåerna jämnas ut. Resultatet är 2 738 landprovinser och 491 havszoner.
- **Havszoner** namnges efter Natural Earths havsområden, till exempel North Sea och Tyrrhenian Sea. De används först när flottan finns. Sund (Gibraltar, Öresund, Stora Bält, Kertj, Messina) förbinder land över vatten.
- **Terräng** omfattar även öken (från Natural Earth) och djungel (handritade områden).
- **Ägarskap 1939** sätts per land, med kolonier och mandat till kolonialmakterna, plus undantag för bland annat Manchukuo, Karafuto, Spanska Marocko och Dodekanesos.
- **I klienten** laddas en översikt i 1/4 upplösning direkt. Tiles i full upplösning laddas när man zoomar in. Gränslinjerna är förberäknade av kartgeneratorn (`borders.json`).
  - Tiles avkodas i bakgrundstrådar (`tileWorker.ts`), så att huvudtråden inte hackar.
  - De laddas upp till grafikkortet som 2 byte per pixel, i remsor med högst 6 ms per bildruta.
  - Tiles i och runt vyn förhämtas redan när man närmar sig inzoomningen, och runt vyn när man panorerar.
  - På dator hålls alla 18 tiles i minnet (cirka 450 MB), på telefon högst 10.

Kartan genereras med `pnpm --filter @otw/mapgen gen:world`, vilket tar cirka 3 minuter och kräver cirka 3 GB minne. Testkartan genereras med `pnpm map`.

### Provinseditor

Världskartan är **fryst**: provinsrastret (`tile_*.png`) och `provinces.json` är sanningen, och editorn ändrar dem direkt. Allt som går att härleda räknas om ur rastret varje gång något sparas: ytor, mittpunkter, grannar (land, hav och sund), kust, flodgränser, gränslinjer, översikt och förhandsbild. Att generera om världen från Natural Earth (`gen:world`) skriver över alla handgjorda ändringar och ska bara göras med flit.

Starta med `pnpm editor` och öppna http://localhost:5173/?editor. Kommandot startar en editorserver på port 8790 och webbklienten. Världskartan laddas på cirka 3 sekunder, och varje sparning tar cirka 7 sekunder.

| Verktyg | Tangent | Vad det gör |
|---|---|---|
| Select | 1 | Klicka på en provins eller havszon. Ändra namn, ägare 1939, terräng, nivå (S/A/B/C) och stadsstorlek. |
| Brush | 2 / B | Måla den valda provinsen över grannarnas pixlar för att flytta gränser. Penseldragen syns direkt och sparas med Save. `[` och `]` ändrar storleken. "Keep coastline" hindrar att land målas över hav och tvärtom. Shift-klick väljer en annan provins. |
| Split | 3 | Klicka två punkter för en linje genom den valda provinsen. Delen till vänster om linjen, sett från första punkten mot den andra, blir en ny provins med det namn du anger. |
| Merge | 4 | Klicka på provinser som ska slås ihop med den valda (land med land, hav med hav). |

Panelen visar **varningar**, och ett klick på en varning flyttar kartan dit. Editorn varnar för:
- provinser som är för små eller för stora för sin nivå (öar undantagna),
- dubblerade namn och provinser utan namn,
- exklaver som är helt omgivna av annat land.

Provinsindex är stabila: en ny provins får nästa lediga index, och bara ändrade tiles skrivs om. Ändringarna hamnar direkt i `packages/data/maps/world/`. Granska dem med `git diff` och ångra med `git checkout packages/data/maps/world`. `pnpm --filter @otw/mapgen derive world` räknar om kartan utan ändringar, till exempel efter en handredigering av `provinces.json`.

## Fred och annektering

Klicka på ett land i listan "At war with" i toppfältet för att förhandla fred.

- **Krigspoäng** (−100 till +100) är den andel av motståndarens land du ockuperar, minus den andel av ditt land de håller. Andelen viktas efter provinsernas värde: en provins är värd 1, en storstad 2 och en huvudstad 3.
- **Ett förslag** består av krav (provinser motståndaren äger) och eftergifter (egna provinser). Allt annat ockuperat land mellan er lämnas tillbaka, och trupper på främmande mark flyttas hem. Inga krav och inga eftergifter blir vitfred. Den som kräver allt motståndaren äger annekterar landet.
- **Snabbval:** White peace, Keep what we hold, Annex och Cede what they hold.
- **Priset** för ett förslag är kravens värde i krigspoäng minus eftergifternas. Krav på land du inte håller kostar dubbelt.
- **AI:n** godtar ett förslag om priset inte överstiger din krigspoäng. Under krigets första 30 dagar förhandlar AI:n inte alls, om inte någon av parterna leder med minst 50. Dialogen visar i förväg om AI:n kommer att säga ja.
- **En mänsklig motpart** får förslaget i en dialog och har 14 speldagar på sig att svara. Efter ett avslag måste du vänta 7 dagar innan du föreslår fred till samma land igen.
- **Kapitulation är annektering genom erövring.** Landet delas mellan ockupanterna längs fronterna, och varje ockupant blir ägare till det den håller.
- **Events** kan annektera ett land i fredstid med effekten `annex: { nation, by }`. Scenariot innehåller två sådana: Vilnius lämnas till Litauen (oktober 1939) och Sovjet annekterar Baltikum (juni 1940).
- **Ny huvudstad:** om en nation förlorar sin huvudstad i en fred får den en ny, den närmaste egna provinsen.

## Produktion

Öppna med knappen **Production** i nederkanten eller tangenten **P**. Knappen visar din industrikapacitet (IC). En orange prick betyder att industri står oanvänd.

- **Industrikapacitet:** varje provins har IC efter storleken på sin största ort: 0,3 utan stad, upp till 4 för en miljonstad. Värdet multipliceras med (0,5 + infrastruktur), så utvecklade länder får mer ut av sina städer. Ockuperade provinser ger ockupanten 30 %. Vid start har Tyskland cirka 128 IC, Polen 39 och Sovjet (den del som finns på kartan) 35.
- **Varje dag går IC först till påfyllning av förluster**, men högst hälften. Räcker det inte fylls enheterna på långsammare, vilket panelen visar. Påfyllningen kostar 1 % av divisionens pris per styrkepoäng.
- **Resten går till kön**, uppifrån och ned. Varje beställning tar emot högst pris ÷ byggtid IC per dag, så flera divisioner byggs parallellt när IC räcker. Beställningar kan flyttas först (↑) eller avbrytas (✕). Investerad IC går förlorad vid avbrott.
- **Färdiga divisioner** sätts in i huvudstaden, eller närmaste egna provins med god försörjning, med 30 % organisation.
- **AI:n** bygger bara i krig, och bara tills den har ungefär 20 % fler divisioner än fienderna tillsammans (högst en division per 2 IC).

| Typ | Pris (IC-dagar) | Minsta byggtid |
|---|---|---|
| Kavalleri | 350 | 25 dagar |
| Infanteri | 450 | 30 dagar |
| Bergsinfanteri | 520 | 35 dagar |
| Motoriserat | 650 | 40 dagar |
| Pansar | 900 | 50 dagar |

## Spara och ladda

- Servern autosparar var 30:e speldag och när den stängs av (Ctrl+C) till `apps/server/saves/autosave.json`.
- Knappen **Save** i spelet sparar en fil med datum, t.ex. `save-1939-09-14-06.json`.
- Starta från en sparfil (sökvägen räknas från `apps/server`):

```sh
LOAD=saves/autosave.json pnpm dev
```

## Kartor

Kartorna ligger i `packages/data/maps/<id>/`:

- `tile_X_Y.png`: ID-bitmap i tiles på 2048 px (plus 1 px kant). Pixelns RGB kodar provinsindex, och 0 betyder vatten.
- `provinces.json`: provinser med namn, mittpunkt, grannar och föreslagen ägare 1939.
- `preview.png`: en förhandsvisning för granskning. Den används inte i spelet.

Kartan ritas med WebGL. En shader slår upp varje provins färg i en liten tabell och ritar gränserna genom att jämföra grannpixlar. Ett ägarbyte uppdaterar därför bara ett enda värde.

Generera om en karta (laddar ner Natural Earth första gången):

```sh
pnpm map            # baltic_test
```

Terrängen (slätt, skog, kuperat, berg, träsk, stad) byggs av Natural Earths bergskedjor, några handritade områden (t.ex. Pripjatträsken), barrskog i norr och storstäder. Den sparas per pixel i `terrain.png` (för grafiken) och per provins i `provinces.json` (för spelet). Stora floder (`rivers.json`) ritas på kartan, och anfall över dem försvagas.

| Terräng | Försvar | Marsch |
|---|---|---|
| Slätt | ×1,0 | ×1,0 |
| Skog | ×1,25 | ×1,4 |
| Kuperat | ×1,3 | ×1,4 |
| Träsk | ×1,3 | ×1,8 |
| Stad | ×1,35 | ×1,0 |
| Berg | ×1,6 | ×2,2 |
| Anfall över stor flod | anfall ×0,6 | ×1,25 |

Generatorn är deterministisk. Inställningarna finns i `tools/mapgen/src/config.ts`: region, provinsstorlek, ägare 1939 och historiska ortnamn. Gränserna för 1939 är grova och bygger på dagens regioner plus några handritade polygoner. De ska finjusteras i en editor senare.

Kartdata: [Natural Earth](https://www.naturalearthdata.com/) (public domain).

## Principer

- **Servern bestämmer.** Klienten skickar bara ordrar. Servern validerar, simulerar och skickar händelser.
- **`sim` är deterministisk.** Ingen `Math.random()`, `Date.now()` eller I/O. All slump går via den seedade RNG:n i state.
- **Innehållet är data.** Nya provinser, nationer och events läggs i `packages/data/scenarios/`, inte i kod.
- **Spelet är på engelska.** All text som spelaren ser skrivs på engelska: UI, nationsnamn, events och felmeddelanden. Kod-kommentarer och dokumentation får vara på svenska.
- **1 tick = 1 speltimme.** Hastighet 1–5 (se `SPEED_MS_PER_TICK`).

## Status

Fas 0: Grundstrukturen och kartpipelinen är klara. Testkartan täcker Östersjöområdet med 268 provinser, och scenariot är Fall Weiss 1939.
