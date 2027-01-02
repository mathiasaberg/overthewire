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
pnpm dev            # startar server (ws://localhost:8787) och klient (http://localhost:5173), scenario World 1939
pnpm test           # tester + datavalidering
pnpm typecheck
```

Testa på mobil: anslut telefonen till samma wifi och öppna `http://<datorns-ip>:5173`.
Testa multiplayer: öppna två flikar och välj Tyskland respektive Polen.

## AI och balans

- **Mätbänk:** `pnpm --filter @otw/data milestones world_1939 [dagar|auto] [frön, t.ex. 0,2,3,4,5] [--jobs N] [--from ÅÅÅÅ-MM-DD] [--refresh]` kör scenariot med bara AI och jämför med historiska hållpunkter i `packages/data/milestones/world_1939.yaml` (Polen, Paris, Barbarossa, Minsk, Smolensk, Kiev, Moskva håller, Japan i Kina, Pearl Harbor m.fl.). `auto` (standard) slutar när alla hållpunkter är avgjorda; fröna körs i `--jobs` parallella processer (standard 2). `--from` börjar från sparade lägen i `packages/data/snapshots/` (skapas första gången, med det som hänt före datumet) för experiment som bara ändrar det som händer därefter; en varning skrivs om koden ändrats sedan läget sparades, och `--refresh` sparar om. Används efter varje AI-steg för att balansera löpande (`plan/design-ai.md`, `plan/design-balans.md`).
- **Balansdiagnostik:** `pnpm --filter @otw/data balance world_1939 [frö]` visar styrkorna vid de stora fronterna mot de historiska, med ekonomin bakom, vid givna datum.
- **Land-AI:** anfaller en grannprovins när den lediga kraften intill är minst 1,15 gånger försvaret; hotet från målet självt kräver ingen garnison (glesa fronter står inte still). Kraftsamling: ett anfallsmål per åtta frontprovinser (högst fyra) efter värde mot försvar, dit lediga reserver dras; mål som ringar in fiendeförband och mål nära fiendens huvudstad väger tyngre. Tomma fiendeprovinser tas när försörjningen är minst 0,5. Uppmarsch i fred mot en framtida fiende via eventeffekten `ai_focus` (*Aufmarsch Ost* 1941, bara AI); en granne med icke-angreppspakt bevakas med en fjärdedel av hotet. I krig bygger AI:n upp till 0,9 divisioner per IC, och kapprustningen räknar med planerade fiender (`ai_plan`, *The Decision for the East* juli 1940). Har den fienden i hemlandet och en armé under 60 % av målet bygger den milis.
- **AI:ns produktion** (`packages/sim/src/aiproduction.ts`): IC:n delas efter läget. Flyg får 25 % (från 30 IC). En sjömakt lägger 35 % på flottan i krig, men bara 10 % när fienden står vid hemlandets gräns, och 20 % i fred; andra nationer i krig mot en kuststat 5 %. Armén får resten och bygger mot kapprustningsmålet i krig och upprustningsmålet i fred (scenariots `rearmament`; i World 1939 rustar Sovjet till 160 divisioner till juni 1941, USA till 30 och Japan till 80 till december 1941 och Italien till 80 till juni 1940). Det armén inte använder i krig går till brigader (upp till hälften av divisionerna) och sedan till flyg och flotta, så att ingen IC står stilla. Pansarvärn i stället för artilleri när en tiondel av fiendens armé är pansar. Sjömakterna bygger mot en sammansättning (slagskepp, hangarfartyg om de har sådana, kryssare, jagare, ubåtar), andra ubåtar och jagare. Forskningen tar flottans och flygets tekniker tidigare efter hur stor del av IC:n som går dit.
- **Sjöoperationer** (`packages/sim/src/amphibai.ts`): AI:n skeppar divisioner som saknar landväg till fronten till en vänlig hamn nära fronten (en ö-nation behåller tre fjärdedelar av divisionerna på hemön) och landstiger på svagt försvarade fientliga kuster som inte nås över land, inom 1 500 km från en egen hamn och utan fientliga flottor till sjöss på vägen (fiendens huvudstad och större städer tas med risk). Den bygger transporter först när lastförmågan är under tre divisioner. Fartyg i hamn tar 40 % av skadan från flyganfall.
- **Inbördeskrig** slutar bara med att en sida kapitulerar, och bara vid sammanbrott (under 15 % av landet), inte när huvudstaden faller; ingen fred mellan sidorna. Hållpunkter för World 1936: `milestones/world_1936.yaml`.

## Järnväg och evakuering

Se `plan/design-logistik.md`, `packages/sim/src/railway.ts` och `packages/sim/src/evacuation.ts`.

- **Strategisk omgruppering:** divisionen väntar på tåg, lastar ett dygn, rullar utanför kartan genom land som du eller dina allierade kontrollerar och lastar av ett dygn i en provins du själv kontrollerar. Under resan kan den inte anfallas och syns inte för andra; den kommer fram med 60 % av organisationen och utan nedgrävning. Tågen går 20 km/h vid full infrastruktur (cirka 480 km per dygn); fel spårvidd (en femtedel av farten), bombskador och fiendens förbindelseanfall bromsar. Hannover–Stuttgart tar drygt tre dygn, mot över en vecka till fots.
- **Järnvägskapacitet:** 2 + IC/20 divisioner kan lasta eller rulla samtidigt (Tyskland och Sovjet cirka 10). En pågående evakuering tar en plats. Övriga väntar i turordning. Arméfönstret (O) listar tågen med mål och framkomst; statusraden visar väntan, lastning och framkomst.
- **Spårvidd:** Sovjet, Finland, Baltikum, Mongoliet och Tannu Tuva har bred (rysk) spårvidd; Spanien och Portugal iberisk. I en erövrad provins med fel spårvidd går tågen med en femtedel av farten och försörjningen blir 20 % sämre. Den som håller provinsen bygger om spåren på 20 dagar, men bara utifrån från provinser med rätt spårvidd, så spårbytet följer fronten med en eftersläpning, som 1941. Provinspanelen visar fel spårvidd och hur långt ombyggnaden kommit.
- **Evakuering av industri:** kräver *beredskap*, som följer av förutsättningarna i Sovjet 1941: planekonomi, auktoritärt styre och fast grepp om samhället. Beredskap = (0,7 × planering² + 0,3 × auktoritet) × (1 − missnöje), där planering och auktoritet är reglagen fri marknad–planekonomi och demokratisk–auktoritär. Under 55 % går det inte; över den går det fortare (fart 0,6–1,5) och förlusterna på vägen blir mindre (30 % ned mot 18 %). Sovjet har 92 % vid start, Tyskland drygt 70 %, Japan precis 55 %, demokratierna under 20 %. Evakueringsrådet (event, Sovjet) gör det 15 % snabbare. Beredskapen syns i Politics (U). I en egen provins med minst 1 IC över grundnivån (0,5) väljer du ett mål bland dina kärnprovinser (längst bort överst); industrin monteras ned (21 dagar vid fart 1), en del går förlorad, och resten startar om gradvis i målet (120 dagar vid fart 1). Faller provinsen innan nedmonteringen är klar förloras resten; faller målet innan en last kommit fram förloras lasten. Ett mål tar högst 15 IC.
- **AI:n:** reserver som ska sex provinser eller längre åker tåg när det finns plats; en nation med beredskap evakuerar industri ur provinser med fienden högst två steg bort till den kärnprovins som ligger längst bak (minst sex steg) och har plats.

## Styrning

| | Desktop | Touch |
|---|---|---|
| Välj enheter | Vänsterklick på counter (shift = lägg till), shift+drag = ruta (divisioner, annars flottor, annars flygflottiljer) | Tryck på counters (varje tryck lägger till/tar bort), **Area select** + drag = ruta |
| Ankomst | **Arrive** i sidopanelen: *ASAP*, *Together* (flera divisioner: närmare väntar så att alla når målet med den långsammaste) eller *At time* (datum och timme: divisionerna väntar och avgår så att de når fram då; de som inte hinner går direkt, och ett besked säger hur många). Förhandsvisningen visar ankomsten eller att målet är för långt bort | Samma |
| Flytta / anfalla | **Högerklick** på provins, eller **M** och sedan klick | **Move** och sedan tryck på målet, eller långt tryck på provinsen |
| Strategisk omgruppering (järnväg) | **By rail…** i sidopanelen och sedan klick på en egen provins, eller **Ctrl + högerklick** (Alt/Option + högerklick på Mac) | **By rail…** och sedan tryck på målet |
| Loggen | Loggen ligger längst ned på kartan, mellan sidopanelen och minikartan, med flikarna Events (datum och klockslag), Chat och **Popups**, där du väljer vilka typer av händelser som också visas som popup: en dialog som eventen, som stängs med OK (*Dismiss all* stänger alla som väntar). Som standard hamnar allt bara i loggen, och popuperna väntar medan ett event eller en kris visas. ▾ minimerar den till en rad med senaste händelsen. Höjden börjar i nivå med minikartan; dubbelklick på loggen gör den 50 % högre och tillbaka | Samma |
| Avmarkera, stäng fönster | Vänsterklick på provins; Esc stänger alla fönster och val (inte kartan) | Tryck på provins, ✕ |
| Stoppa | H | Halt |
| Panorera / zooma | Dra, piltangenter/WASD / hjul, +/− | Dra / nyp |
| Paus / hastighet | Blanksteg / 1–5, eller klockan uppe till höger (−, +, staplarna) | Klockan uppe till höger (tryck på staplarna för nästa fart) |
| Kartläge (politisk/försörjning) | V eller knapparna nere till vänster | Knapparna nere till vänster |
| Kartläge råvaror / fraktioner / hav / luft | R / G / B / L | Knapparna nere till vänster |
| Minikarta | Nere till höger: klick eller drag flyttar vyn, × fäller ihop | Samma |
| Spelmeny | Ikonen längst till vänster i toppraden: Save game, Saved games…, Large windows, Keyboard shortcuts, Leave game | Samma |
| Logg och chatt | Loggen längst ned (300 senaste) och chatten; ▾/▴ minimerar och visar | Samma |
| Kartlägen | Små ikoner under minikartan (politisk, försörjning, råvaror, fraktioner, sjö, väder, flyg); kortkommandona gäller som förut | Samma |
| Paneler: produktion, handel, forskning, diplomati | P, T, F, N, eller menyraden överst | Menyraden överst |
| Divisionens stridsvärden | I (eller ⓘ på enheten) | ⓘ på enheten |
| Arméer och generaler | O, eller Forces i menyraden. I sidopanelen (som HoI2): **Merge** slår ihop de valda divisionerna till en armé med automatiskt namn efter storleken (*1st Corps*, *2nd Army*, *1st Army Group*) eller in i den största valda armén; är en hel armé vald visas den som en enhet med namn (klicka för att byta), befälhavare med val, befälsgräns och bonus, och **Dissolve**; En armé som töms upphör. En armé står alltid i en provins och väljs alltid hel (klick på stapeln, i listan eller med Tab bläddrar mellan arméer och fria divisioner); den går som en enhet – samma väg, varje steg samtidigt i den långsammastes takt – och stannar hel. **Split…** bockar för divisioner som lämnar armén. Hamnar divisioner på annan plats (reträtt, järnväg) lämnar de armén: två eller fler blir en ny armé, en ensam blir fri. AI:ns arméer är dess största staplar, omorganiserade varje vecka | Samma |
| Välj en division ur stapeln | Klick i sidopanelens lista (shift = lägg till/ta bort) | Tryck i listan (lägger till/tar bort) |
| Bläddra i stapeln | Klicka på en vald stapel igen (hela stapeln → en division i taget → hela stapeln), Tab / Shift+Tab | – |

Med enheter valda visar muspekaren väg, restid och om det blir anfall innan man klickar.

**Toppraden** har spelmenyn (ikonen), nationen, en menyrad med knappar (Production, Trade, Research, Diplomacy med ⚔ och antal krig, Politics, Forces), lagren och klockan med paus, hastighet och datum. **Lagren** visar IC (med andelen till kriget eller det som står still), missnöjet, arbetskraften och de fem råvarorna med ikon, lager och förändring per dag (grönt plus, rött minus; orange lager räcker under 30 dagar). Varje siffra har en faktaruta (`TopTip.tsx`): vad IC gick till, vad som driver missnöjet och vad det kostar, rekryter och officerskåren, och råvarornas produktion, handel, förbrukning och dagar kvar (oljan delad på divisioner, fartyg och flyg). Ett klick öppnar produktions- respektive handelsfönstret; på pekskärm visar första trycket rutan och det andra öppnar fönstret. Krigen står under *At war with* överst i diplomatifönstret; ett klick på landet öppnar landsfönstret med *Negotiate peace*. Toppraden har två rader: nation, lager och klocka överst, menyknapparna under. Under 900 px får lagren en egen tredje rad. Panelerna öppnas uppifrån under menyn; med *Large windows* (standard) fyller produktion, forskning, handel, diplomati och arméer kartytan med innehållet i spalter.

**Sidopanelen** (som i HoI2) öppnas längs vänsterkanten när man väljer enheter eller en provins; på en smal skärm är den ett fällbart blad längst ner.

- **En division:** styrka, organisation, erfarenhet, nedgrävning och försörjning som mätare, de viktigaste stridsvärdena och stridsberedskapen. ⓘ öppnar alla värden.
- **Listan** över divisionerna i provinsen ligger överst i samma ordning hela tiden, så att man kan klicka och shift-klicka utan att den flyttar sig. Den division man väljer ensam läggs överst i stapeln på kartan och syns på countern. Staplar med flera divisioner ritas med en eller två brickor bakom.
- **Flera divisioner:** sammanlagd mjuk och hård attack och försvar, långsammaste hastigheten och medelvärden, plus listan att välja ur.
- **Provins:** ägare och ockupant, terräng (med försvarsfaktor), infrastruktur, IC, segerpoäng, befolkning, försörjning, hamn, råvaror per dag, floder, pågående strid och alla divisioner där. Härifrån förklaras krig.
- **Segerpoäng (victory points)** finns på huvudstäderna (30 för stormakterna, annars 5) och ett hundratal viktiga städer. De styr krigspoäng, fredspris och kapitulation (se Fred och annektering).

Divisionscountern visar antalet divisioner i stapeln, med två staplar nertill: styrka (ljus) och organisation (grön → röd). Främmande flottor visar bara fartygsslag och antal – inte namn, styrka eller värden. Varje counter har en statusikon: blå pil = på väg, röd = anfaller, grön sköld = försvarar, orange bakåtpil = har retirerat, z = omorganiserar. Egna förflyttningar ritas som pilar med ankomsttid vid målet. När du ger en marschorder växer pilen fram längs rutten till målet. Hovra över en counter (desktop) eller välj den för att se vad varje enhet gör.

Utzoomat krymper counters, och långt ut slås närliggande staplar från samma nation ihop till grupper. Klick på en grupp zoomar in.

## AI

Nationer utan mänsklig spelare styrs av en enkel AI (`packages/sim/src/ai.ts`). Den tänker var 6:e speltimme:

1. Avbryter anfall där organisationen är slut.
2. Anfaller fientliga grannprovinser där den har minst 1,15 gånger försvarets styrka, och tar tomma provinser med snabba enheter. En del av försvaret (50 % av hotet) lämnas kvar i provinsen man anfaller från.
3. Flyttar övriga enheter till de mest hotade frontprovinserna. Gränser mot neutrala grannar med trupper räknas som ett svagare hot (50 %), så att AI:n inte blottar dem.

**Fraktionskrig:** allierades frontprovinser mot gemensamma fiender räknas också, med halva vikten mot de egna, och AI:n kan anfalla från allierat land. En nation utan egen front skickar då sina reserver till den allierade fronten (t.ex. Italien och Ungern till östfronten 1941).

**Fredsvillkor** (`Nation.peaceRule`, för spelare och AI lika): Tyskland kan aldrig lämna kriget mot en stormakt eller avstå land, utan slåss tills det kapitulerar och annekteras helt. Sovjet kan sluta separatfred först när Leningrad, Moskva och Stalingrad är ockuperade och minst 67 % av kärnprovinserna väster om 60° öst är förlorade; innan dess ger det inte heller upp. En segrande nation får ta fred av en slagen motståndare. Fredsdialogen visar vad som fattas.

**Fred:** en gång i veckan ser AI:n över sina krig (`runAIPeace` i `packages/sim/src/peace.ts`). Krig mellan stormakter förs till slutet: den som vinner tar ingen förhandlingsfred av en slagen stormakt eller fraktionsledare (`fightsToTheEnd`, också när det är en bundsförvant som håller den slagnes land), om inte folket är utmattat (missnöje 40) eller regeringen valt *Leave the door open* i eventet Unconditional Surrender?. Efter minst 60 dagar föreslår den som leder med 50 krigspoäng eller mer fred där den behåller det den håller; utan historisk AI kräver den sina kärnor och anspråk om den håller några, och håller den fiendens huvudstad blir resten lydstat. Den som ligger efter sluter separatfred först nära kapitulation (högst 15 procentenheter över gränsen; viljan att slåss: Kina avträdde aldrig det ockuperade landet), efter minst 30 dagar, och erbjuder det fienden håller. Är fienden med i en fraktion går förslaget till ledaren och gäller hela fraktionen (*toFaction*: varje medlem får det den håller). En regering som flyttat huvudstaden eller gått i exil sluter ingen fred. En fraktionsledare sluter fred för hela fraktionen. Efter ett förslag väntar AI:n 30 dagar innan den försöker igen med samma land. Ingen förhandlar bort hela sitt land; det sköter kapitulationen. Lägeseventet *A Separate Peace* kräver samma närhet till kapitulation (villkoret `near_capitulation`).

"Historisk AI" (på som standard) gör att AI-nationer alltid väljer det historiska alternativet i events, och att de håller igen där historien gjorde det (`aiHold` i scenariot):

- **Låtsaskriget:** Tyskland och de allierade anfaller inte varandra förrän eventet Fall Gelb (10 maj 1940). Den som förlorar eget land släpper återhållsamheten direkt.
- **De allierade försvarar sig 1940:** efter Fall Gelb tar Frankrike, Storbritannien och Beneluxländerna tillbaka eget och allierat land men går inte in i Tyskland (`defensive` i `aiHold`), tills eventet The Tide Turns (november 1942).
- **Kina** försvarar sig, utom under vinteroffensiven december 1939 – mars 1940 (events).

## Kartan

- **Huvudstäder** visas som stjärnor och **större städer** (över 300 000 invånare) som fyrkanter, större ju fler invånare.
- **Urban terräng** (städer över en miljon invånare) ritas som ett kvartersmönster som är tätast i stadskärnan och glesnar utåt.
- Terrängens färgton tonas ner när man zoomar ut, så att länderna behåller sin politiska färg.
- **Ockupation:** provinserna målas i ägarens färg, och nationsgränserna följer ägaren. Ockuperat land (även land som en allierad håller) får en lätt ton och breda diagonala ränder i ockupantens färg, i det politiska läget och i fraktionsläget. Ränderna sitter fast på kartan och har ungefär samma bredd på skärmen oavsett zoom.
- **Gränser** ritas som utjämnade vektorlinjer med en mjuk skugga (inte pixelkanter): nationsgränserna kraftiga, provinsgränserna tunna och tonas bort långt utzoomat. Provinseditorn visar fortfarande pixelkanterna.
- **Rörelsepilar:** ett litet pilhuvud vid countern pekar mot nästa provins på divisionens väg. Egna och allierade divisioner syns alltid; främmande bara i provinser där du har divisioner eller intill dem (`packages/sim/src/intel.ts`, grunden för senare underrättelsetekniker).
- **Fronter** är gränserna mellan provinser som hålls av nationer i krig med varandra. Din egen front (där du eller en allierad står på ena sidan) ritas kraftig, mörkröd och heldragen med en ljus kant; andras krig tunna och dämpade. Gränslinjerna plockas ut som vektorer ur provinskartan när den laddas.
- **Provinsnamn** visas när man zoomat in och hålls inom provinsen. Kartans `derive` väljer per provins ett band där en rektangel ryms helt inom gränsen (via ett avståndsfält) och som går fritt från counters på provinsens stad redan vid den zoom där namnen börjar synas. Platsen är fast på kartan, så namnen ligger still när man zoomar; bara storleken (12–20 px) följer zoomen.
- **Landsnamn** ligger i bakgrunden med glesa versaler längs landets huvudriktning, i en lätt båge. De räknas om när kontrollen över provinser ändras, och krymps, flyttas eller vrids så att de håller sig inom det egna landet (hav under texten är okej).

## Enheter och strid

- **Generation:** egna och allierades divisioner, fartyg och flygflottiljer visar ett märke med romersk siffra (I för grundmodellen, II för den första modelltekniken och så vidare, som i HoI2) i listor och vyer. Titeln visar modellens namn (t.ex. "Battleship 1936"); rött märke = äldre än nationens senaste modell. Divisionslistan visar också modellnamnet under divisionens namn.
- **Nationella modellnamn:** modellerna heter som de historiska, efter ägaren: *Panzer V Panther Ausf. D* och *T-34/76 obr. 1943* i stället för *Medium Tank 1943*, *Bf 109 E Emil*, *Spitfire Mk I*, *Bismarck class*, *Type VIIC*, *Ju 87 B Stuka* (populärnamn där de finns). Över 600 namn för de nio stora nationerna och Rumänien, Ungern, Finland, Sverige och Slovakien finns i `packages/data/model_names.yaml` (byggs av `tools/models/build_model_names.py` ur `plan/design-modeller.md`). Samväldet lånar brittiska namn, Manchukuo japanska och Slovakien tyska; andra nationer och infanteriet har de generiska namnen. Brigader visar namnet på den senaste framforskade tekniken (*5 cm PaK 38*). Utlånade divisioner behåller långivarens namn. Det generiska namnet står i tooltipen; produktionskön och forskningsfönstret visar också de nationella namnen.

Stridsmodellen liknar HoI2 (se `plan/design-enheter-strid.md` i projektet):

- **Värden:** mjuk och hård attack (eld mot mjuka och hårda mål), försvar (minskar förlusterna när man försvarar), tålighet (när man anfaller), mjukhet (andel mjukt mål), organisation, moral (organisationens återhämtning), fart och förbrukning. Divisionstyperna ligger i `packages/data/unit_types.json`.
- **Typer:** milis, garnison, infanteri, bergs, kavalleri, motoriserat, mekaniserat (kräver Half-Tracks), lätt pansar (Light Tanks), pansar (Medium Tanks) och tungt pansar (Heavy Tanks).
- **Eld:** mjuk attack × motståndarnas mjukhet + hård attack × resten, gånger styrka, organisation, försörjning, truppkvalitet och erfarenhet. Anfall över stor flod × 0,6.
- **Skada:** varje enhet får sin andel av motståndarnas eld, minskad av försvaret (med nedgrävning) eller tåligheten: × 1 ÷ (1 + värde ÷ 6). Terrängen gör anfallarnas förluster större.
- **Stapling:** upp till 8 divisioner per sida räknas fullt, varje division därutöver en fjärdedel mindre än den förra (9:e 0,75, 10:e 0,56 …). Samma sak i luften (4 flottiljer per sida och mål eller luftstrid, sedan ×0,7 för var och en) och till sjöss (20 fartyg per sida i ett sjöslag, sedan ×0,85). **Kombinerade vapen:** pansar och infanteri på samma sida ger +10 % eld.
- **Nedgrävning:** en division som står still gräver ned sig på 10 dagar (ingenjörer 5) och får upp till +30 % försvar. **Erfarenhet:** växer i strid och ger upp till +25 % eld; påfyllning späder ut den. 1939 har Japan 20, Tyskland och Kina 10, Italien och Sovjet 5.
- **Brigader** (`packages/data/brigade_types.json`), en per division: artilleri, pansarvärn, ingenjörer, raketartilleri och självgående artilleri. Byggs med en ny division (välj i produktionen) eller till en befintlig (i enhetsvyn). AI:n ger var tredje nya infanteridivision artilleri, eller pansarvärn när en tiondel av fiendens armé är pansar, och i krig brigader till befintliga divisioner upp till hälften.
- **Vyer:** enhetsvyn (I eller ⓘ) visar grundvärde, tekniker, brigad och totalt, plus styrka, organisation, erfarenhet, nedgrävning, försörjning och stridskraft just nu. **Stridsfönstret** (klicka på stridsmarkören på kartan eller "Battle details" i provinspanelen; `apps/web/src/BattleView.tsx`, siffrorna i `packages/sim/src/battleview.ts`) är upplagt som i HoI2 med anfallarna till vänster och försvararna till höger: generalerna, en stapel med övertaget (hur länge var sida håller ut i nuvarande takt), sidornas modifierare och divisionerna. Peka på en division för dess faktorer. När striden är slut ligger sista timmen kvar med utgången överst. Produktionen har en typjämförelse ("Compare types").

## Försörjning

Inspirerad av HoI2 men förenklad (`packages/sim/src/supply.ts`):

- **Hemland** = egna provinser som hänger ihop med huvudstaden. Från hemlandet sprids försörjning genom provinser man kontrollerar, även ockuperat land.
- Egna kustområden som är avskilda från huvudstaden, som Ostpreussen 1939, försörjs över havet (85 %).
- **Hamnar:** ockuperade kustprovinser och flodhamnar (Yangtze upp till Wuhan) försörjs över havet med 70 %, om nationen själv har kust. Det gäller tills flottor finns.
- **Militär passage** (`militaryAccess` i scenariot) låter trupper stå i och försörjas genom ett annat lands område, till exempel Kwantungarmén i Manchukuo.
- Nivån sjunker med avståndet: full de första två stegen in i ockuperat land, sedan 85 %, 70 %, 55 %, 40 % och lägst 30 %. Är huvudstaden förlorad är taket 60 %.
- **Inringade** enheter (ingen väg till hemlandet) har ingen försörjning. De tappar organisation och ungefär 2 % styrka per dag, och förintas till slut.
- Dålig försörjning ger långsammare återhämtning, ingen påfyllning (under 75 %) och lägre stridskraft (ner till 50 %).
- Kartläget **Supply** (knapp eller V) visar försörjningen i dina provinser. Counters med låg eller ingen försörjning får en orange eller röd varning.

## Världskartan

`pnpm dev` startar scenariot **World 1939** (1 september 1939). Testscenariot på Östersjökartan startas med `SCENARIO=fall_weiss_1939 pnpm dev`. I lobbyn väljer den första spelaren scenario innan någon valt nation: **World 1936** eller **World 1939**.

### Scenariot World 1936 (under uppbyggnad)

Plan: `plan/design-1936.md`. Genereras av `tools/scenarios/world_1936.py` ur World 1939.
- **Klart (steg 1):** gränser och nationer 1 januari 1936. Österrike, Tjeckoslovakien (med Slovakien och Karpato-Ukraina), Albanien och Etiopien är egna länder; Memel är litauiskt och Hatay franskt. Kina har krigsherrarna Shanxi, Guangxi Clique, Yunnan, Xibei San Ma och Communist China; Japan har Manchukuo men ingen ockupation i Kina. Italien är i krig med Etiopien (norra Tigray ockuperat). Bara Komintern finns som fraktion. Spanien är spelbart.
- **Klart (steg 2):** ekonomi, forskning och politik 1936. Industrin är omskalad mot 1936 (USA 221, Sovjet 130, Storbritannien 121, Tyskland 111, Frankrike 95, Japan 76, Italien 54, Tjeckoslovakien 21, Österrike 10). Startteknik per land och område med samma motor som 1939 (stormakterna har 1936 års tekniker i sina starka områden, andra rangens länder infanteri och artilleri, småstater och krigsherrar bara grunderna). Mobilisering 1936 (Frankrike, Sovjet, Polen och Tjeckoslovakien med värnplikt, Tyskland begränsad, Italien mobiliserat för Etiopien, Storbritannien och USA frivilliga), högre neutralitet, missnöje (Spanien 30, Kina 25, Frankrike 15), västmakterna som duvor, Spanien som Folkfrontens republik, Tysklands syntetbränsle före fyraårsplanen och mindre förråd.
- **Klart (steg 3):** stridsordning 1936 (cirka 690 divisioner) i `tools/scenarios/world_1936_oob.py`: Wehrmacht under uppbyggnad (24 infanteridivisioner, tre pansardivisioner, inget i Rhenlandet), Frankrikes fredsarmé med Maginotlinjens fästningstrupper, Storbritannien med Territorialarmén på låg styrka, Indien och Egypten, USA:s lilla armé och Nationalgardet, Röda armén per militärdistrikt med de första mekaniserade kårerna, Italiens armé i Östafrika, Kwantungarmén, Nanjingarmén och krigsherrarna, Tjeckoslovakien, Österrike, Albanien, Etiopiens arméer och Spaniens organiska divisioner. Övriga länder behåller 1939 års förband (fredsstyrka för dem som var mobiliserade 1939). Flottorna utan fartyg från efter 1936, flyget en andel av 1939 års, befästningar 1936 (ingen Westwall). Underlag och exakthet: `packages/data/scenarios/world_1936/SOURCES.md`.
- **Klart (steg 5):** 37 events 1936–39 (`tools/scenarios/events_1936.yaml`) från Rhenlandet till Molotov–Ribbentrop och Fall Weiss, med ett historiskt val för AI:n och alternativ för spelaren (t.ex. Frankrike kan marschera in i Rhenlandet, Storbritannien stå fast vid Tjeckoslovakien, Sovjet söka allians med väst). Kedjor läser tidigare val. Spanska inbördeskriget skapar Nationalist Spain med halva armén; Tyskland, Italien och Sovjet kan skicka frivilliga. Fraktionerna Axis (Antikominternpakten) och Allies (garantin till Polen) uppstår genom events. World 1939:s events följer med, men Sovjets anfall på Polen, Baltikum och Finland kräver att pakten undertecknats. Befälhavare som bara finns 1936: Tuchatjevskij med flera (försvinner i utrensningarna 1937), Blomberg, Fritsch och Beck (avsatta 1938), de spanska generalerna på båda sidor och krigsherrarna i Kina.
- **Vägval:** både det historiska valet och alternativen kostar. Utrensningarna drar sju av tretton högre sovjetiska befälhavare med lott (Tuchatjevskij och de historiska offren troligast, men Zjukov kan också drabbas; en fjärdedel fängslas och kommer tillbaka efter cirka tre år) och försvagar Röda armén till 1941. Begränsar man dem kommer *The Army and the Party* 1938: rensa partiet och planerarna (industri och forskning ned), dela makten med generalerna eller slå till ändå. Eventens bestående verkan (nationsmodifierare) syns i Politics (U). Varje nytt parti får ett eget slumpfrö (`SEED=n` ger samma igen).
- **Steg 6 (pågår):** AI-nationerna rustar upp i fred mot styrkan i World 1939 (scenariots `rearmament`; bara med historisk AI). Manchukuo är Japans lydstat, och Marco Polo-bron skeppar japanska divisioner till fastlandet. Ett inbördeskrig delar arbetskraft och förråd efter befolkningen.
- **Kvar:** resten av provkörningen (steg 6), bland annat Spaniens avgörande. En djupare analys av de ekonomiska förutsättningarna 1936 görs senare.

### Scenariot World 1939

- **Gränser** enligt läget 1 september 1939, med den japanska ockupationen i Kina, Manchukuo och Mengjiang.
- **Stridsordning:** cirka 1 000 divisioner för 58 nationer. En enhet är en division; brigader är egna enheter med lägre styrka. Genereras av `tools/scenarios/world_1939_oob.py`. Källor och exakthet per land finns i `packages/data/scenarios/world_1939/SOURCES.md`.
- **Industri** kalibrerad mot industriproduktionen 1938–39: USA 260, Sovjet 175, Tyskland 165, Storbritannien 135, Japan 95, Frankrike 95, Italien 65. Kolonier räknas med 30 %.
- **Truppkvalitet** (faktor på stridskraften, tills forskning finns): Kina 0,5, Sovjet och Italien 0,75, Frankrike 0,8, Finland 1,1.
- **Events:** Danzig, Storbritanniens, Frankrikes och dominionernas krigsförklaringar, den sovjetiska invasionen av Polen, Vilnius, vinterkriget, Baltikum, Fall Gelb, Italiens krigsinträde och den kinesiska vinteroffensiven.
- **Prestanda:** cirka 90 ms per speldag på servern (4 ms per tick), alltså långt under tiden för högsta hastigheten. `pnpm --filter @otw/data bench world_1939 120` kör scenariot med bara AI och skriver ut tid per dag och utfallet.

Utfall med bara AI (ett körningsexempel): Polen kapitulerar 1 oktober, Finland i januari, Baltikum annekteras i juni 1940 och Japan håller ungefär sina områden i Kina. Efter Fall Gelb kapitulerar Luxemburg och Belgien, och i oktober 1940 sluter Frankrike separatfred och lämnar 48 provinser till Tyskland.

- **Format:** Millers cylindriska projektion, 12 288 × 5 575 pixlar (cirka 2 km per pixel i Europa). Kartan går runt i öst–väst.
- **Fyra täthetsnivåer** (målstorlek per provins):

  | Nivå | Områden | Provinsstorlek |
  |---|---|---|
  | S | England, Benelux, Ruhr, Paris, Poslätten, Berlin–Schlesien–Böhmen, Moskva, Leningrad, Kanto–Kansai | ~3 500 km² |
  | A | övriga Europa, Medelhavskusten, Mellanöstern, Japan, Korea, östra Kina | ~9 000 km² |
  | B | Volga–Ural, Indien, Sydostasien, USA, Kanada, Östafrika | ~50 000 km² |
  | C | resten (Sibirien, Sahara, Amazonas …) | ~260 000 km² |

  Övergångarna mellan nivåerna jämnas ut. Resultatet är 2 738 landprovinser och 491 havszoner.
- **Havszoner** namnges efter Natural Earths havsområden, till exempel North Sea och Tyrrhenian Sea. De används först när flottan finns. Sund (Gibraltar, Öresund, Stora Bält, Lilla Bält, Storströmmen, Kertj, Messina) förbinder land över vatten.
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

## Forskning

Panelen **Research** (knapp eller F) visar platser, pågående forskning och kön till vänster och teknikträdet per kategori som en **tidslinje** till höger (år som kolumner, en rad per gren, pilar från kraven). Klick på en teknik visar detaljerna (beskrivning, effekter, krav, generation, doktrinval) med *Research* och *Research next*; dubbelklick köar direkt. Designen: `plan/design-forskning.md`.

- **Teknikträdet** (`packages/data/technologies.yaml`) genereras av `tools/tech/build_techs.py`: 441 tekniker 1918–1947 i elva kategorier, utbyggt efter HoI2:s träd (bl.a. underhåll, landstigningstrupper, infanterivapen, pansarbilar, pansarvärnskanonvagnar, löpande band, oljeraffinering, jordbruk, beräkningsmaskiner, kryptografi, minkrig och sidogrenar i varje doktrinskola). Flera tekniker kan ha samma år och gren – Infantry, Armour, Artillery, Naval, Aircraft, Industry, Electronics, Land doctrine, Naval doctrine, Air doctrine och Secret weapons – med historiska beskrivningar (t.ex. kavitetsmagnetronen 1940, närhetsröret 1943, T-34 och Panther, Me 262, Type XXI).
- **Generationer:** modelltekniker (fet ram i trädet, t.ex. *Infantry 1939*, *Medium Tank 1943*, *Fighter 1941*, *Submarine 1945*) ger en ny modell av en enhetstyp. Nya divisioner, flygflottiljer och fartyg får nationens senaste modell. Befintliga divisioner och flottiljer behåller sin gamla modell och **uppgraderas gradvis** (`packages/sim/src/upgrades.ts`): upp till en femtedel av IC går till uppgraderingar när något väntar, en division kostar 5 % av sitt pris och en flygflottilj 25 %, minst 15 dagar, inte i strid, utan försörjning eller på uppdrag; äldst modell först. Fartyg behåller den modell de byggdes med. Sidopanelen och enhetsvyn visar modellen och uppgraderingen, produktionsfönstret IC till uppgraderingar.
- **Doktrinval (oåterkalleliga):** landkrig *Mobile Warfare*, *Superior Firepower*, *Mass Assault* eller *Grand Battle Plan*; sjökrig *Battleship Fleet*, *Carrier Fleet* eller *Submarine Warfare*; jaktdoktrin *First Strike* eller *Perimeter Defence*. När en skolas rot har påbörjats eller ligger i kön är de andra uteslutna för alltid (randiga i trädet). Luftdoktrinerna följer HoI2 med *Air Superiority* → slagfältets, operativa och strategiska förstörelse.
- **Platser:** 1 + IC ÷ 30, högst 5 (ingen forskning under 10 IC). Platserna blir dyrare ju fler som används: 2 + 4 + 6 + 8 + 10 IC per dag (alla fem 30 IC), som tas efter truppernas förnödenheter och påfyllning men före påfyllningen av lagret och produktionskön. Räcker IC inte forskar alla platser långsammare.
- **Tid:** grundtiden gäller under teknikens år. Före året tar den 30 % längre per år i förväg, efter året 10 % kortare per år (högst 40 %). Nationella styrkor gör en kategori snabbare (t.ex. Tyskland pansar och landdoktriner +20 %, USA industri +20 %, Storbritannien elektronik +20 %); elektroniska datorer och transistorn snabbar upp all forskning.
- **Effekter:** enheter (anfall, försvar, organisation, fart, förbrukning), brigader, fartyg (sjöanfall, ubåtsjakt, konvojanfall, luftvärn, försvar, upptäckt, synlighet, fart, räckvidd), flygtyper (luft-, mark-, sjö- och strategiskt anfall, försvar, fart, räckvidd, organisation), luftvärnets och radarns verkan, konvojskydd, landstigning, flyguppdragens verkan, uppgraderingskostnad, forskningstakt, byggtid för fartyg, IC, råvaror, rekrytering, påfyllning, pris och byggtid; syntetbränsle och syntetiska material en gång.
- **Prioritering:** ingen hinner allt. Forskningsfönstret visar ungefär hur många tekniker man hinner till slutet av 1945 med alla platser i bruk, mot hur många som återstår (för Storbritannien 1939 cirka 86 av 247).
- **Kö:** tekniker kan köas i kedja (krav som ligger före i kön räknas). Stoppas en teknik sparas framstegen. "Next" flyttar en teknik först och byter ut den senast startade om alla platser är upptagna.
- **Startteknik 1939** per nation (scenariots `techs`, genereras av `world_1939_oob.py` med nivå per kategori) och doktrinskolor: Tyskland Mobile Warfare, Submarine Warfare och First Strike; Storbritannien Superior Firepower, Battleship Fleet och Perimeter Defence; Frankrike och Italien Grand Battle Plan och Battleship Fleet; Sovjet Mass Assault och Submarine Warfare; USA Superior Firepower och Battleship Fleet; Japan Mass Assault och Carrier Fleet.
- **AI:n** håller 1 + IC ÷ 40 platser fulla med den tidigaste tillgängliga tekniken; generationer för enhetstyper den har går först, sedan nationella styrkor, högst ett år i förväg, och den väljer bara en skola per valgrupp. Diagnos: `pnpm --filter @otw/data exec tsx src/techdiag.ts [dagar]`.

## Dag och natt

Se `packages/sim/src/daylight.ts`. Dagsljuset räknas per provins och havszon ur solhöjden (läge, datum och klockslag; spelets klocka går på Greenwichtid). Natt är när solen står mer än 6° under horisonten, och skymningen glider däremellan; långa vinternätter i norr och midnattssol på sommaren följer av sig själva.

- **Landstrid:** anfallarens eld × 0,75 i mörker (stridsvyn visar det i faktorn för väder och ljus).
- **Flyg:** markstöd, förbindelseanfall, flygbasanfall och sjöanfall × 0,3; strategisk bombning × 0,6. Jakten hittar fienden mycket sämre i mörker utan radar.
- **Sjö:** upptäckten halveras; jagare och ubåtar (torpeder) skjuter 20 % bättre, slagskepp, kryssare och hangarfartyg 20 % sämre, och hangarfartygens plan flyger bara i dagsljus.
- Provinspanelen visar *Night* eller *Dusk* efter vädret.

## Väder

Se `plan/design-vader-underrattelser.md` § 1 och `packages/sim/src/weather.ts`.

- **Klimatzoner** ur läge och terräng: polar, kontinental (Östeuropa, Sovjet, Nordamerikas inland, Manchuriet), tempererad, medelhav, öken, tropisk och monsun. Södra halvklotet har årstiderna förskjutna ett halvår.
- **Väderregioner** om 6° × 6°: dagligt väder (klart, mulet, regn, storm, snö, snöstorm) efter zon och månad, med minne (vädret hänger kvar några dagar, stormar blåser över). Slumpen tas ur matchens RNG.
- **Mark:** torr, lera, frusen eller snötäckt. Regn blöter upp, klart väder torkar, tövädret och regnet under den kontinentala zonens lerperioder (april och oktober) ger lera; kyla fryser marken och snöfall täcker den. Leran avgörs per provins: regionens väta plus terrängen (sankmark +1,5, djungel +1, skog +0,5, kuperat −1, stad −1,5, berg −2) och fläckvisa skurar (±2,5, rutor om 2° som skiftar var tredje dag). Därför blir leran fläckig i stället för att täcka hela regioner.
- **Effekter:** marschtid (regn ×1,2, storm och snö ×1,3, snöstorm ×1,8; lera ×1,6 och för motoriserat och pansar ×2, snötäckt ×1,25); frusna floder är inget hinder; anfallarens eld (regn ×0,9, storm och snö ×0,85, snöstorm ×0,6, lera ×0,8, snötäckt ×0,9); flyguppdrag (mulet ×0,8, regn och snö ×0,5, storm och snöstorm: planen står på marken); storm till sjöss halverar upptäckten, stoppar landstigningar mot fientlig kust och håller hangarfartygens plan på däck.
- **Vinterförluster:** i snöstorm eller polar och kontinental vinter med snötäckt mark förlorar divisioner 0,3 % styrka per dag (*Winter Warfare Equipment* tar bort två tredjedelar, utan försörjning dubbelt).
- **Kartläget Weather (E)** färgar marken (terrängens färgton stängs av, mönstren som skogens prickar finns kvar, så snö blir vit) och havszonernas väder och visar vädret med väderkartornas symboler (WMO:s stationsmodell, `apps/web/src/weatherSymbols.tsx`): två gröna prickar för regn, röd åskpil för storm, grön stjärna för snö, pil med tvärstreck för snöstorm och brunt S med pil för sandstorm, på en liten pappersrund per väderregion. Klart och mulet ritas inte på kartan. Samma symboler i teckenförklaringen, provinspanelen (väder och mark) och stridsvyn (väderfaktorn).

## Underrättelser och krigsdimma

Se `plan/design-vader-underrattelser.md` § 2 och `packages/sim/src/intel.ts`.

- **Servern skickar bara det spelaren ser.** Egna och allierades enheter syns helt. Främmande (neutrala och fiender) har en nivå per plats: 0 inget, 1 *observation* (ett "?" i ägarens färg, "??" om många; för flotta och flyg med etikett), 2 *identifierad* (typ, antal och nästa marschsteg, men inte namn, styrka eller organisation), 3 *fullständig*.
- **Kontakt** (nivå 2): provinser som man själv eller en allierad kontrollerar eller har divisioner i, pågående strider, havszoner med egna flottor, målen för egna flyguppdrag (spaning) och grannarna till allt detta. En flotta ser grannzonerna men inte kusten.
- **Radar** ser fiendens flyg och fartyg inom 120 km per nivå (nivå 1). En flottilj som bara syns i luften visas över målet, inte vid sin bas.
- **I strid:** fiendens divisioner i en strid där man själv eller en allierad deltar visas med namn, modell, general och styrka, organisation och erfarenhet avrundade till tiotal. Marschvägen förblir dold.
- **Kryptering och kodknäckning:** 1 + tekniker (Cipher Machines, Improved Cipher Machines, One-Time Pads; Codebreaking, Bombes and Ultra, Electronic Computing). Övertag = egen kodknäckning − motpartens kryptering: från 2 syns kontakt helt (nivå 3); bakom fronten syns motpartens trupper på nivå 1 ett steg in från övertag 1, två steg från 2 och tre från 3 (nivå 2 ett steg in från 3, två från 4); i strid och sjöslag +3 % eld per poäng (högst +9 %).
- **Byggen i främmande land: senast känt läge.** Befästningar och flygbaser som fanns vid start är kända av alla; radar och luftvärn är aldrig offentliga. Vid kontakt ser man det verkliga läget och servern minns det per spelad nation (`state.knownBuildings`, bara avvikelser från det offentliga). Utan kontakt visas det man såg senast; provinspanelen visar då *Intelligence: Last seen …* eller *Pre-war information* och ett "?" efter befästningarna. En fiende kan alltså bygga ut en linje bakom fronten i hemlighet, och flygspaning avslöjar den.
- **Ekonomi och forskning:** man ser hela ekonomin (produktionskö, lager, förnödenheter, arbetskraft) och forskningen (aktiva tekniker och kö) bara för sig själv, sina allierade och nationer man har ett kodknäckningsövertag på minst 2 mot. För övriga är bara IC (avrundad), mobiliseringslag och klara tekniker kända (de behövs för enheternas värden); landsfönstret säger "economy unknown". Handelsavtalen är offentliga.
- AI-nationerna ser allt. Strider, sjöslag, arméer och loggens händelser filtreras på samma sätt. Lobbyn (utan nation) ser hela läget.

## Fraktioner och diplomati

Panelen **Diplomacy** (N) visar neutralitet, fraktioner och alla nationer. Kartläget **Factions** (G) färgar länderna efter fraktion.

- **Fraktioner:** Allies, Axis och Comintern, med en ledare var. Medlemmar har militär passage och delar försörjningsnät hos varandra. En allierads provins som befrias återgår till ägaren.
- **Neutralitet 0–100:** krigsförklaring kräver 40 eller lägre, eller en krigsorsak (`casus_belli`) från ett event. Att gå med i en fraktion kräver 60 eller lägre. Neutraliteten sjunker när andra förklarar krig (−3 för offrets grannar och allierade, −0,5 för övriga) och när nationer annekteras (−5 / −1), och genom events. Events förklarar krig utan neutralitetskrav.
- **Kallelser:** förklarar någon krig mot en medlem kallas de andra medlemmarna till försvar. Förklarar ledaren krig kallas medlemmarna till anfall. AI säger alltid ja till försvar, och ja till anfall om neutraliteten är högst 50. En spelare får en dialog och har 14 dagar på sig. Den som går in i ett krig på kallelse utlöser inga nya kallelser, och events kan stänga av kallelser (`no_calls`, t.ex. Sovjets anfall på Polen).
- **Medlemskap:** be om att få gå med eller bli inbjuden av ledaren; AI:n väger skälen (se nedan). Man lämnar bara i fred, och ledaren kan inte lämna.
- **Separatfred:** en medlem som sluter fred medan andra medlemmar fortsätter kriget lämnar fraktionen. Ledaren kan sluta fred för hela fraktionen: övriga medlemmar i krig med motparten får vitfred.
- **1939:** Allies (Storbritannien, Frankrike, Polen, dominionerna), Axis (Tyskland), Comintern (Sovjet, Mongoliet). Events: Belgien, Nederländerna, Luxemburg och Norge går med i Allies när de anfalls; Italien i Axis när det går in i kriget i juni 1940; Japan med Tremaktspakten i september 1940; Ungern, Rumänien, Slovakien och Bulgarien 1940–41. Därefter Barbarossa, Fortsättningskriget, Lend-Lease, Pearl Harbor, USA i Allies och Tysklands krigsförklaring mot USA.
- **Militär passage:** begärs från panelen (klicka på en nation). En AI-värd ger passage till den fraktion den lutar åt, men till en krigförande gäst bara om den själv har neutralitet 30 eller lägre, och aldrig till den som är i krig med värdens garantimakt. Värden kan dra tillbaka passage den gett; gästens trupper går då hem.
- **Icke-angreppspakter:** hindrar krigsförklaring åt båda håll. Uppsägning tar 30 dagar och gör omvärlden mindre neutral (−3 för motpartens grannar, −1 för övriga). AI säger ja om den inte lutar åt en fraktion som är i krig med förslagsställaren. 1939: Molotov–Ribbentrop (bryts av Barbarossa); 1941: den sovjetisk-japanska neutralitetspakten (event).
- **Garantier:** ensidiga och kräver neutralitet 60 eller lägre. Anfalls den garanterade kallas garantimakten in till försvar. Garantin upphör om den garanterade går med i en fraktion. 1939: Storbritanniens och Frankrikes garantier till Grekland och Rumänien.
- **Landsfönstret:** klick på ett landsnamn (diplomatipanelen med krigen, provinspanelen) öppnar landets diplomatifönster: relation, neutralitet och aggressivitet, avtal med oss (pakter, passage, garantier, handel, anspråk, krigsorsaker), landets förbindelser med andra (krig, fraktion, garantier, pakter, lydstater) och alla handlingar med kostnad och ”You have N diplomatic points”. Vad en handling gör, eller varför den inte går (gråa knappar), visas när man håller muspekaren över den.
- **Relationer −200…+200** per par: utgångsläge ur fraktion och lutning, driver långsamt mot ett mål (allierade +100, samma sida +50), rasar i krig. Krigsförklaringar, annekteringar och uppsagda pakter försämrar relationerna; accepterade förslag förbättrar dem (+10, avslag −5).
- **Aggressivitet 0–100:** krig utan krigsorsak +20 (med +5), annektering +15, accepterat krav +10, uppsagd pakt +5; befrielse −10 och frisläppt lydstat −5; sjunker 0,1 per dag. Hög aggressivitet drar ned allas relationer med landet och gör AI:n mindre villig. 1939: Tyskland 40, Japan 30, Italien 25, Sovjet 10.
- **Diplomatiska poäng:** 0,5 + IC/100 per dag, högst 100, start 40. Påverka 15, passage 10, pakt 20, garanti 15, inbjudan/ansökan/allians 30, krav 40. Efter en handling väntar man en vecka innan man kontaktar samma land igen.
- **AI:ns svar** är en summa av skäl (relation, lutning, neutralitet, hot från grannar, aggressivitet, styrka, beskyddare …); ja om summan är över noll. Svarsrutan visar skälen och relationens förändring.
- **Nya handlingar:** påverka nation (relationen upp, inget svar krävs), bilda en ny allians med ett land utan fraktion, kräva territorium, släppa en lydstat fri och befria en utplånad nation.
- **Kärnprovinser och anspråk:** kärnprovinsen är ägaren vid start (inte kolonier). Historiska anspråk 1939: Tyskland (korridoren, Posen, Övre Schlesien, Elsass-Lothringen), Italien (Nice, Savojen, Korsika, Dalmatien), Sovjet (Bessarabien, norra Bukovina, Karelska näset, östra Polen), Ungern (norra Transsylvanien, Vojvodina), Bulgarien (södra Dobrudja, Makedonien, västra Thrakien), Litauen (Vilnius). Provinspanelen visar kärna och anspråk.
- **Krav på territorium:** kräver alla kärnprovinser och anspråk landet äger. Målet väger styrkeförhållandet (IC), sina beskyddare (fraktion, garantimakter, herre), hur stor del av landet det förlorar, relation och neutralitet. Ja: landet lämnas över, aggressiviteten +10, relationen −30. Nej: krigsorsak mot målet.
- **Lydstater:** skapas med *Make puppet* i fredsdialogen (+40 i krigspoäng; lydstaten behåller resten av sitt land) eller genom befrielse. Lydstaten följer herren i krig åt båda håll, följer den in i och ut ur fraktioner, de har passage hos varandra, 20 % av lydstatens råvaror går till herren, och den för ingen egen utrikespolitik. Herre och lydstat sluter fred tillsammans.
- **Befrielse:** en utplånad nation vars kärnland man äger kan befrias från dess landsfönster; den får tillbaka det kärnlandet och blir lydstat under befriaren.
- **Expeditionsstyrkor:** markera egna divisioner och välj *Lend to* i sidopanelen. Mottagaren (allierad i fraktionen, herre eller lydstat) blir ägare och styr, försörjer och fyller på divisionerna, AI eller spelare; divisionerna behåller långivarens modell. Långivaren kallar hem dem från sidopanelen eller landsfönstret när de inte strider. Upphör alliansen går de hem av sig själva, och utplånas mottagaren återvänder de till långivaren. AI:n lånar ut strandade divisioner, men en nation med minst 40 IC högst 15 % av armén (en kår), så att den behåller sitt eget krig.
- **AI:ns diplomati** (`packages/sim/src/aidiplomacy.ts`, en gång i veckan): en AI-nation i krig lånar ut tre fjärdedelar av divisionerna i hemlandet som inte når fronten och som den inte kan skeppa själv, till en större partner med störst lastförmåga som når fronten med transporter därifrån (Kanada till Storbritannien); mottagaren skeppar dem. Stormakter (minst 50 IC) ger en ritning i veckan till sin största mindre partner i samma krig, en ny modell av något partnern har (Tyskland till Italien). Utan historisk AI kräver AI:n sina kärnor och anspråk när målet klart skulle säga ja (eller av en spelare när den är dubbelt så stark). Det en AI-nation inte får av andra AI-nationer frågar den spelare om (handelsförfrågan, högst en gång i månaden per spelare och råvara).
- **Militär kontroll:** fraktionsledaren (eller en herre över sin lydstat) tar befälet över en AI-medlems divisioner, flottor och flyg från landsfönstret. Ordrarna utförs i medlemmens namn; AI:n sköter fortfarande dess produktion, forskning och diplomati. Kontrollen upphör när medlemmen lämnar, får en spelare, eller ledaren inte längre spelas av någon.
- **Ritningar** (10 poäng): ge en allierad en teknik man har (den blir klar direkt), eller be om en. AI:n väger relation/2, allierade +30, herrens krav +100, gemensamma fiender +20 och "att dela hemligheter" −40. Kraven och doktrinskolorna gäller.
- **Effekter och villkor i events:** `non_aggression_pact`, `end_pact`, `guarantee`, `end_guarantee`, `grant_access`, `revoke_access`, `join_faction`, `leave_faction`, `set_neutrality`, `add_neutrality`, `casus_belli`, `declare_war` med `no_calls`; villkoren `in_faction` och `neutrality_below`.

## Befästningar och provinsbyggen

- **Befästningar** 0–10 per provins. Varje nivå ger försvararna +12 % skydd och anfallarna 3 % större förluster (nivå 8: skydd ×1,96, anfallarnas förluster ×1,24). AI:n räknar med befästningarna när den väljer var den anfaller. Stridsvyn visar nivån.
- **1939:** Maginotlinjen 8 (5 mot Luxemburg och i Alperna), Westwall 4 (2 i norr), KW-linjen och Liège 4, Vallo Alpino 3, Mannerheimlinjen 6, Metaxaslinjen 6, Stalinlinjen och Fjärran östern 3, Mława 2, Singapore 4 och Sevastopol 3. Kartan visar nivån som en liten bastion bredvid provinsens counter.
- **Bygg i egen, hållen provins** från provinspanelen ("Build here"); byggena hamnar i produktionskön:
  - befästning +1 nivå: 150 IC-dagar, minst 30 dagar (högst 10)
  - infrastruktur +10 %: 100 IC-dagar, minst 30 dagar (högst 100 %)
  - industri +1 IC: 500 IC-dagar, minst 120 dagar (högst 15 IC per provins)
- Förloras provinsen innan bygget är klart är investeringen förlorad. AI:n bygger inte provinsbyggen än. Luftvärn och radar byggs också där (se Flyget).

## Flyget

Flyget byggs i steg (se `plan/design-flotta-flyg.md` § 2). Alla fem stegen är klara: flygbaser, flygflottiljer, ombasering, produktion, uppdrag, luftstrid, luftvärn, radar, bombarnas verkan på marken och till sjöss, flyg-AI, kartläget Air och fallskärmsjägare.

- **Flygbaser** nivå 1–10 (`Province.airBase`): 87 historiska baser 1939 (Berlin, Köln, Uxbridge, Duxford, Le Bourget, Rom, Moskva, Tokyo, Langley …) och fler som provinsbygge (*Air base +1* i provinspanelen, 120 IC-dagar). Varje nivå rymmer en flottilj med full återhämtning; står fler där återhämtar de organisation långsammare (nivå ÷ antal).
- **Flygtyper** (`packages/data/air_types.json`): jakt, tung jakt, störtbombare, bombare, tung bombare, sjöbombare och transportplan, med luft-, mark-, sjö- och strategiskt anfall, luft- och ytförsvar, fart och räckvidd.
- **Flottiljer 1939** (`tools/scenarios/world_air.py`): 126 flottiljer för de flesta flygvapnen (se `SOURCES.md`).
- **Ombasering:** välj flottiljerna (klick på flygcountern, klick igen bläddrar) och högerklicka på en annan flygbas inom räckvidd; flygtiden är avstånd ÷ fart plus en timme. Faller basen flyger flottiljen till närmaste vänliga bas, eller upplöses om ingen finns.
- **Återhämtning:** organisation +2/h på basen (gånger kapacitetsfaktorn), styrka +2 %/dag.
- **Produktion:** *Air wings* i produktionspanelen; nya flottiljer ställs på nationens största flygbas med halv organisation.
- **Uppdrag:** välj flottiljer, välj uppdrag och antal dagar (1–30) i flygpanelen och *Choose target…*, klicka sedan på målprovinsen eller havszonen inom räckvidd. Jakt: luftöverlägsenhet (målet och grannprovinserna), avvärjning (tar bombare) och eskort; bombare: markstöd, förbindelser, strategisk bombning, flygbasanfall och sjöanfall (verkan i steg 3). Varje 4:e timme flyger flottiljen ett pass som kostar 3 organisation; under uppdrag återhämtar den bara en fjärdedel så fort. Uppdraget slutar när tiden gått, under 15 % organisation eller när målet hamnar utom räckhåll; *Recall* avbryter.
- **Luftstrid** (`packages/sim/src/airwar.ts`): möts fientliga flottiljer över en plats blir det strid med 50 % chans plus 4,5 % per radarnivå; varje flottilj strider högst en gång per pass. Skada = luftanfall × styrka × beredskap × erfarenhet × slump ÷ målets luftförsvar. Nedskjuten vid styrka 0. Rapporterna (de 40 senaste) visas i luftstridsvyn via markören på kartan.
- **Bombarnas verkan** (`runStrikes` i `airwar.ts`): verkan = typens värde × styrka × beredskap × erfarenhet × slump; ×0,5 om fiendens jakt angrep bombaren (×0,75 med egen jakt i striden) och ÷ (1 + 0,08 × luftvärnsnivån).
  - *Markstöd:* eld till den egna sidans landstrid i provinsen (visas som *air support* i stridsvyn); utan strid anfalls fiendens divisioner direkt, men förintas inte.
  - *Förbindelser:* fiendens försörjning sänks i målet (och hälften i grannarna), högst 50 % tillsammans med bombskador; organisationen nöts.
  - *Strategisk bombning:* bombskada (`Province.bombed`, högst 90 %) sänker IC, infrastruktur och försörjning; repareras 3 % per dag.
  - *Flygbasanfall:* skada på basen (`Province.airBaseHit`, lägre kapacitet, 10 % reparation per dag) och på flottiljer på marken.
  - *Sjöanfall:* träffar ett fartyg i zonen eller hamnen; fartyg kan sänkas.
  - *Hangarfartyg:* planen ger +10 sjöanfall de första 6 timmarna av ett sjöslag, stöd vid landstigning och extra luftvärn.
  - Resultaten syns i flygvyn (orange markör på kartan) och i provinspanelen (bombskada, förbindelseanfall).
- **Flyg-AI** (`packages/sim/src/airai.ts`, dagligen för nationer utan spelare): flottiljer under 60 % organisation eller 50 % styrka vilar; uppdragen är två dagar och görs om varje dag, högst två flottiljer per mål och uppdrag. Jakt avvärjer fiendens bombare över eget land, annars luftöverlägsenhet över den största striden; störtbombare och bombare ger markstöd i striderna (egna anfall först), annars förbindelser mot fiendens front eller sjöanfall; tunga bombare bombar fiendens industri där fiendens jakttäckning högst är 1,5 × vår (med tung jakt som eskort); sjöbombare anfaller fiendeflottor. Flottiljer utan mål ombaseras till basen närmast fronten med ledig plats. Historisk återhållsamhet (aiHold) stoppar bombning och förbindelseanfall under låtsaskriget. Nybyggena styrs av AI:ns produktion (se ovan): jakt tills hälften är jakt, sjömakterna var femte sjöbombare. Diagnos: `pnpm --filter @otw/data exec tsx src/airaidiag.ts [dagar]`.
- **Fallskärmsjägare** (`packages/sim/src/paradrop.ts`): fallskärmsdivisioner (*Paratrooper Division*, kräver tekniken *Airborne Infantry*; 1939 har Tyskland 7. Flieger-Division i Berlin och Sovjet en luftburen brigad i Moskva) hoppar från en flygbas där ett ledigt transportplan står – ett transportplan per division. Välj divisionen, *Paradrop…* och klicka på en provins inom transportplanets räckvidd utan fiendetrupper. Flygtiden är avstånd ÷ fart + 1 timme; *Halt* avbryter. Har fienden hunnit dit när planen kommer fram avbryts hoppet. Annars landar divisionen med högst halv organisation, tar provinsen och försörjs från luften (minst 50 %) i tre dygn. Luftvärn och fientlig jakt över målet skadar planen och divisionen. AI:n håller fallskärmsjägare på en bas med transportplan i reserv och släpper dem dagligen på en fientlig provins vid fronten (segerpoäng och industri väger mest).
- **Kartläget Air (L):** provinserna färgas efter jakttäckningen (`airCover`: luftanfall × styrka för jakt vars bas ligger inom räckhåll) – vår (blå), omstridd (lila), fiendens (röd) eller ingen; luftvärn, radar och bombskada som etiketter.
- **Luftvärn och radar** (`Province.aa`, `Province.radar`, 0–10): 25 luftvärnsplatser och 10 radarstationer 1939 (Chain Home, Freya); byggs i provinspanelen (*Anti-air +1* 100 IC-dagar, *Radar +1* 150). Fientliga fartygs luftvärn skjuter också över havszonen. Diagnos: `pnpm --filter @otw/data exec tsx src/airdiag.ts` (luftstrid) och `src/airstrike.ts` (alla bombaruppdrag).
- **Kartan och panelen:** flygcounters snett ovanför provinsens divisioner med flygplanssiluett ovanifrån (`apps/web/public/sprites/planes`, genererade av `tools/sprites/planes.py`), antal flottiljer och styrka; flygpanelen visar basen, flottiljerna och en vald flottiljs värden.

## Flottan

Flottan byggs i steg (se `plan/design-flotta-flyg.md`). Alla fem stegen är klara: flottor som kan seglas, byggas och organiseras, sjöslag, sjöherravälde med konvojer och blockad, trupptransporter och landstigning, samt marin AI. Flyget är nästa stora del.

- **Havszoner** (491 namngivna) och **marinbaser** (81 historiska, nivå 1–10; provinspanelen visar nivån). Flottor rör sig mellan havszoner och in i egna och allierade marinbaser (även med passage).
- **Fartygstyper** (`packages/data/ship_types.json`): slagskepp, slagkryssare, hangarfartyg, tunga och lätta kryssare, jagarflottiljer, ubåtsflottiljer och trupptransporter, med sjöanfall, ubåtsanfall, konvojanfall, kustbombardemang, luftvärn, försvar, upptäckt, synlighet, fart, räckvidd, pris och olja.
- **Flottorna 1939:** 60 flottor med 254 flottiljer för 25 nationer (Home Fleet i Scapa Flow, Kriegsmarine i Wilhelmshaven och Kiel, Rengō Kantai i Kure, US Battle Force i San Diego …).
- **Rörelse:** välj en flottcounter på havet eller i hamn och högerklicka på en havszon eller en vänlig marinbas. Farten är den långsammaste flottiljens. **Räckvidden** räknas som sjöväg från flottans bas; går flottan in i en annan bas blir den nya basen. En hamn som faller tömmer flottorna ut till sjöss.
- **Flottpanelen:** bas, fart, räckvidd, oljeförbrukning, uppdrag (patrull, konvojräder, eskort, i hamn – används från steg 2), flottiljerna med styrka och organisation, *Detach* för markerade flottiljer, sammanslagning med andra flottor på samma plats, byt namn genom att klicka på namnet. Klick på en counter med flera flottor bläddrar mellan dem.
- **Fartygsvyn (ⓘ):** ⓘ på en flottilj i flottpanelen (eller I med en flotta vald) öppnar alla värden: styrka, organisation och erfarenhet, typens värden fulla och vid nuvarande styrka, flottiljens andel av flottans eldkraft samt byggkostnad.
- **Sjöslag** (`packages/sim/src/seabattle.ts`): fiendeflottor i samma havszon upptäcker varandra med en chans per timme (bästa upptäckt × fiendens snittsynlighet / 400, högst 75 %); ubåtar är svåra att hitta. Patrull och eskort tar strid, räd bara mot svagare fiender, "i hamn" aldrig. Varje timme skjuter varje flottilj på en fiende vald efter synlighet: sjöanfall (ubåtsanfall mot ubåtar) × styrka × beredskap × erfarenhet × slump, delat med målets sjöförsvar. Under 15 % organisation bryter flottan och går hem mot basen; styrka 0 sänker flottiljen. Flottor i strid står still. **Utfall från hamn:** en flotta i vänlig hamn med uppdraget patrull och minst halv organisation går ut och anfaller när den upptäcker en fientlig flotta i en havszon intill hamnen.
- **Återhämtning och reparation:** organisation +2/h i vänlig hamn och +0,5/h till sjöss; styrka +2 % + 0,3 % per basnivå och dag i vänlig marinbas.
- **Sjöslagsvyn:** markören ovanför flottorna i zonen (eller *view battle* i flottpanelen) visar båda sidornas flottor och flottiljer, senaste timmens eld och sänkta fartyg. Loggen visar slag, sänkningar och reträtter. `pnpm --filter @otw/data exec tsx src/seadiag.ts "Home Fleet" "Flottenstreitkräfte"` kör ett slag i terminalen.
- **Sjöherravälde** (`packages/sim/src/seacontrol.ts`, räknas om dagligen): varje nations ytstridskraft per havszon ((sjöanfall + sjöförsvar) / 2 × styrka, inte ubåtar och transporter). Flottor i hamn med uppdraget patrull eller eskort ger hälften av sin kraft till alla zoner inom 900 km sjöväg. En zon är **stängd** för en nation när dess fienders närvaro är minst 10 och större än den egna sidans.
- **Sjöhandel och blockad:** handel över havet följer kortaste sjövägen mellan nationernas kuster genom zoner som inte är stängda för någon av dem; finns ingen går handeln över land eller inte alls. Det ersätter den gamla regeln "i krig med en sjömakt". **Rädare** (uppdraget räd: konvojanfall × styrka) sänker 0,4 % av lasten per poäng och zon längs vägen (högst 50 % per zon); **eskort** (ubåtsanfall + sjöanfall / 2, patrull hälften) dras av. Handelspanelen visar sjö- eller landväg och andel sänkt.
- **Kontraband** (`contrabandClosed`): den starkare flottan stoppar all handel till och från sina fiender, också på neutrala fartyg. Varje flotta når havet kring sin bas med styrkan ÷ (1 + km/2000), räknat varje vecka (`state.navalReach`; flottor med uppdraget *i hamn* räknas inte). Där fiendernas summa är större än den egna sidans kommer ingen last fram, utom i en neutral motparts egna kustvatten. Regeln gäller alla lika.
- **Försörjning över havet:** avskilda egna kustområden och hamnar i ockuperat land försörjs bara om de nås från hemlandets kust utan att passera stängda zoner.
- **Kartläget Naval (B):** havszonerna tonas efter vem som har herraväldet (egen sida, fiende, andra), rädare visas som röda (fiende) och blå (egna) ringar med rädstyrkan, och våra sjöhandelsvägar ritas streckade (röda vid förluster).
- **Trupptransporter** (`packages/sim/src/landing.ts`): välj divisioner i en hamn där en egen flotta med transporter ligger och tryck **Embark** (en division per transportflottilj). Ombord syns de som en siffra på flottcountern och i flottpanelen under *Troops aboard*; de strider och förbrukar inget. Segla och välj kustprovins i flottpanelen: **Unload** i hamn, **Land** från havet. Vänlig kust: iland med 70 % organisation. Fientlig och tom: provinsen tas direkt (50 % organisation). Fientlig och försvarad: divisionerna anfaller från havszonen med halv eld (bergsdivisioner 65 %) och stöd av kustbombardemang (hälften av egna fartygs värde i zonen); vinner de går de iland, stannar anfallet går de ombord igen (eller går förlorade om flottan är borta). Flottan kan inte segla iväg medan trupper landstiger, och sänkta transporter tar med sig lasten. 1939 har stormakterna några transportflottiljer (se `SOURCES.md`).
- **Marin AI** (`packages/sim/src/navalai.ts`, dagligen för nationer utan spelare): ubåtsflottor rädar i krig den zon inom räckhåll som har mest fientlig sjölast (inte där fienden har stor ytflotta) och sprider sig över flera zoner; ytflottan ligger på patrull i basen och går bara ut mot en fiende till sjöss inom 900 km när den är minst 1,5 gånger starkare än fiendens hela närvaro i zonen; förlorar nationen last till rädare skickas flottan bäst på ubåtsjakt (inte huvudflottan) på eskort; flottor under 60 % styrka går hem och ligger tills de är lagade (90 %); transporter ligger i hamn. Nybyggena styrs av AI:ns produktion (se ovan), från 40 IC. `pnpm --filter @otw/data exec tsx src/navdiag.ts 240` visar slag, sänkningar och förluster.
- **Hamnar på kartan:** flottor i hamn ritas från en hamnpunkt i öppet vatten intill staden (`maps/world/harbors.json`, räknad ur rastret av `python3 tools/mapgen/harbors.py`) och ett fast avstånd ut mot havet, så de hamnar rätt i alla zoomnivåer.
- **Olja:** full förbrukning under gång, halv till sjöss, ingen i hamn.
- **Bygg fartyg** under *Ships* i produktionspanelen; de sjösätts i nationens största egna marinbas som en egen flotta.
- **Countrar:** flottcountern visar den ledande fartygstypens siluett i en ljus ruta, typbeteckning i den blå listen, antal flottiljer och styrka. Siluetterna är egna SVG-bilder i `apps/web/public/sprites/ships/`, genererade av `tools/sprites/ships.py` (i HoI2-anda, fören åt höger). De används också i flottpanelen och produktionspanelen.

## Påminnelser, paus, statistik och ljud

- **Påminnelser** (`Alerts.tsx`): ikoner i toppraden för avskurna och illa försörjda divisioner, lager som tar slut inom 90 dagar, stillastående industri, lediga forskningsplatser och arméer utan befälhavare. Klick väljer trupperna eller öppnar fönstret.
- **Lagren** i toppraden visar dagar kvar med dagens underskott, bara när de krymper.
- **Automatisk paus** (`autopause.ts`), bara när man spelar ensam: loggens flik *Alerts* väljer vad som stannar klockan. Skälet visas överst på kartan.
- **Statistik** (K, `history.ts`): en mätpunkt var tionde dag för åtta stormakter och de spelade nationerna. Industrin är offentlig, resten syns för egna och allierade.
- **Ljud** (`sound.ts`): görs med Web Audio, utan ljudfiler. Volymen ställs i spelmenyn.
- **Flaggor** (`Flag.tsx`): egna förenklade SVG:er. Tyskland har de svartvitröda färgerna med järnkors i stället för hakkors.

## Arméer och generaler

- **Arméer (kampgrupper)** är namngivna grupper av divisioner. Välj divisioner och välj "+ New army" eller en befintlig armé i Army-väljaren i sidopanelen, eller använd fönstret **Forces** (O). Där byter man namn (klicka på namnet), sätter general, väljer arméns divisioner på kartan och upplöser arméer.
- **Generaler:** 203 historiska generaler för 35 nationer (`packages/data/leaders.yaml`) med grad, skicklighet 1–5 och egenskaper. Vissa blir tillgängliga senare (t.ex. Rommel februari 1940, Model juni 1941, Eisenhower juni 1942).
- **Kår- och divisionschefer:** 233 historiska till (`packages/data/division_commanders.yaml`), med graden 0 = divisionschef (Major General, leder en division) eller 1 = kårchef (4 divisioner). Räcker de inte utnämner spelet nya med påhittade namn (`commanders.ts`); deras skicklighet beror på hur väl officerskåren räcker till.
- **Appoint commanders** i Forces-fönstret låter staben sätta befälhavare överallt där det saknas: fria divisioner i samma provins blir en kår eller armé, en ensam division får en egen chef, och arméer utan general får en. Arméer som redan har en general rörs inte. *Keep doing this every day* gör det varje dag. AI-nationer gör det alltid.
- En ensam division med egen chef är en formation med divisionens namn. Slås den ihop med fler blir det en kår, och divisionschefen blir ledig.
- **Tjänstetid:** generaler kan lämna tjänsten med en orsak: *died* (Reichenau, Hube, Wingate) gäller alltid; *fell* (Vatutin, Kirponos, Chernyakhovsky) och *dismissed* (Hoepner, Bock, Manstein, Gamelin) bara för AI-nationer med historisk AI – en spelare bestämmer själv; *captured* aldrig på datum. Flera perioder går (Guderian avsatt december 1941, tillbaka mars 1943; Rundstedt). En general som lämnar tjänsten lämnar sin armé, och loggen säger till.
- **Befordringar och gradnamn:** historiska befordringar höjer graden och befälsgränsen (Rommel fältmarskalk juni 1942, Rokossovsky, Konev, Montgomery, Patton m.fl.). Graden visas med nationens engelska namn: *Field Marshal*, *Colonel General*, *Marshal of the Soviet Union* (före juni 1940 *Corps Commander* och *Army Commander*), *General of the Army* (från december 1944), *Marshal of Italy* osv.
- **Nya egenskaper:** *Winter specialist* (+10 % eld och skydd på lera, frost och snö: Zjukov, Konev, Govorov, Mannerheim, finländarna) och *Night fighter* (halva nattstraffet vid anfall: Yamashita, Tjujkov).
- **Bonus:** +5 % eld och skydd per skicklighetsnivå för arméns divisioner. Egenskaper ger +10 % i sitt läge: *Panzer leader* (pansar och motoriserat), *Offensive doctrine* (anfall), *Defensive doctrine* (försvar), *Mountaineer* (kuperat, berg, skog och djungel), *Organiser* (organisationen återhämtar sig 25 % snabbare).
- **Befälsgräns:** kårchef 4, armébefälhavare 12 och armégruppsbefälhavare 36 divisioner. Har armén fler späds bonusen ut (gräns ÷ antal).
- **AI-nationer** delar varje månad upp sina divisioner väst–öst mellan sina skickligaste generaler.
- Enhetskortet och enhetsvyn visar armé, general och bonus; stridsvyn visar generalerna på båda sidor.

### Amiraler

- **77 historiska amiraler** för 17 nationer (`packages/data/admirals.yaml`) med samma tjänstetid, perioder och befordringar som generalerna: Raeder avsatt januari 1943 och Dönitz storamiral samma dag, Lütjens stupad maj 1941, Yamamoto april 1943, Nimitz från december 1941, Kimmel avsatt efter Pearl Harbor, Horton tar över Western Approaches 1942.
- **Flottpanelen** visar flottans amiral och har en Admiral-väljare (en amiral som leder en annan flotta flyttas). Graden visas med nationens namn: *Grand Admiral*, *Admiral of the Fleet*, *Fleet Admiral* (USA från december 1944), *Admiral of the Fleet* (Sovjet) osv.
- **Bonus i sjöslag:** +5 % eld och skydd per skicklighetsnivå. Egenskaper: *Gunnery* (+10 % eld för slagskepp och kryssare), *Carrier admiral* (+20 % för hangarfartygens anfall), *Night action* (nattstrid utan kanonstraff, kryssarna anfaller som jagare), *Sea wolf* (+15 % för ubåtar i slag och mot konvojer), *Escort commander* (+20 % konvojeskort), *Spotter* (+20 % upptäckt), *Amphibious* (en fjärdedel mindre straff vid landstigning från flottan), *Organiser* (organisationen återhämtar sig 25 % snabbare).
- **Befälsgräns:** eskaderchef 6, flottchef 12 och flottbefälhavare 30 fartyg. Fler späds bonusen ut.
- **AI-nationer** sätter varje månad sina skickligaste amiraler på de största flottorna.

### Flygkommandon

- **Flygkommandon** (Luftflotte, No. N Group, Air Force, Air Army) grupperar flygflottiljer. I flygpanelen väljer man kommando för de valda flottiljerna (eller *+ New air command*), sätter befälhavare och markerar hela kommandot med **Select command**. I fönstret Forces (O) byter man namn, sätter befälhavare och upplöser kommandon.
- **70 historiska flygbefälhavare** för 15 nationer (`packages/data/air_commanders.yaml`) med tjänstetid och befordringar: Dowding avsatt november 1940, Harris från februari 1942, Galland 1941–45, Novikov från april 1942, Balbo nedskjuten juni 1940. Kesselring leder Luftflotte 2 till november 1943 och blir sedan general; Chennault leder kineserna till juli 1942 och sedan amerikanerna. Gradnamn: *Marshal of the RAF*, *Chief Marshal of Aviation* osv.
- **Bonus:** +5 % i luftstrid (eld och skydd) och på uppdrag per skicklighetsnivå. Egenskaper: *Fighter tactics* (+10 % för jakt), *Close support* (+15 % markstöd och förbindelseanfall), *Strategic bombing* (+15 % skada och 10 % mindre förluster för luftvärn), *Naval strike* (+15 % sjöanfall), *Night operations* (halva mörkerstraffet), *Air defence* (+20 % chans för jakten att hitta fienden), *Organiser* (organisationen återhämtar sig 25 % snabbare).
- **Befälsgräns:** 4, 12 och 36 flottiljer efter grad; fler späds bonusen ut.
- **AI-nationer** grupperar varje månad sina flottiljer väst–öst efter basen under de skickligaste befälhavarna.
- Fönstret Forces har en flik per vapengren – **Army**, **Air** och **Navy** – med förbanden och deras befälhavare, uppdelade i lediga, i tjänst och ej tillgängliga. Amiralen väljs direkt i flottabellen. **Divisions** listar alla divisioner i full bredd med sammanfattningen ovanför, och **Totals** räknar förbanden. Ett klick på en rubrik sorterar, ett klick på en rad väljer förbandet på kartan.

### Erfarenhet, avsättningar och kriser

- **Erfarenhet:** befälhavare får erfarenhet av strider (land, sjö och luft), erövrade provinser, förintade fiendedivisioner och sänkta fartyg. Vid 100 och 300 stiger skickligheten ett steg (högst två steg, högst 5). Fönstret Forces visar erfarenheten.
- **Promote och Relieve** i fönstret Forces (generaler, amiraler och flygbefälhavare): en befordran kostar 75 erfarenhet, och varje nation har ett tak per grad efter vapenslagets storlek (t.ex. en på högsta graden per 30 divisioner). Den avsatte är borta i 90 dagar; att avsätta en befälhavare med skicklighet 5 ger missnöje +1.
- **Historiska avsättningar** (Hoepner, Bock, Manstein, Dowding, Kimmel …): för en spelare blir datumet en fråga med val, men bara om han leder något, landet är i krig och det har gått dåligt senaste månaden (förlorade provinser eller minst två förlorade divisioner). *Dismiss him* (missnöje −1, trupperna +10 % organisation; perioder som återkommer gäller, t.ex. Guderian 1943) eller *Keep him in command* (missnöje +2 och onåd: nästa motgång ger frågan igen utan valet att behålla honom). Händer inget inom 90 dagar blir han kvar. AI-nationer avsätter på datum som förut.
- **Kriser** som uppstår av läget, med val som rådgivarna avgör efter 14 dagar (AI-nationer direkt):
  - *Army encircled:* en armé med minst sex divisioner är avskuren i 10 dagar. *Hold at all costs* (organisationen sjunker hälften så fort i 30 dagar, sedan kapitulerar armén om den fortfarande är avskuren och befälhavaren tas till fånga), *Promote him to the highest rank* (samma, +20 % organisation, missnöje +5 om armén ändå kapitulerar) eller *Authorise a breakout* (+25 % anfall i 7 dagar). Historisk AI: Tyskland håller, Sovjet håller 1941, övriga bryter ut.
  - *Offensive failed:* anfallit i 14 dagar, förlorat mer än 30 % och inte tagit någon provins: *Relieve the commander* eller *Give him another chance* (missnöje +1).
  - *A great victory:* fiendens huvudstad tagen, eller sex fiendedivisioner förintade på 14 dagar: *Promote him* eller *Decorate him* (erfarenhet till nästa nivå).
- **Stupade och tillfångatagna:** 1 % att befälhavaren stupar när en av hans divisioner förintas, 5 % för amiralen när ett slagskepp eller hangarfartyg i flottan sänks; 50 % att han tas till fånga när hans armé förintas inringad.

## Fred och annektering

Klicka på ett land under "At war with" i diplomatifönstret (N) och välj *Negotiate peace* för att förhandla fred.

- **Provinsvärde:** 1 för kärnland och ¼ för kolonier, plus provinsens segerpoäng. Berlin är alltså värt 31, och en huvudstad utan segerpoäng i datat räknas som 2. Fredsdialogen visar segerpoängen (VP) vid varje provins och sorterar efter värde.
- **Krigspoäng** (−100 till +100) är den andel av motståndarens land du ockuperar, minus den andel av ditt land de håller. Andelen viktas efter provinsvärdet, så huvudstäder och viktiga städer avgör.
- **Ett förslag** består av krav (provinser motståndaren äger) och eftergifter (egna provinser). Allt annat ockuperat land mellan er lämnas tillbaka, och trupper på främmande mark flyttas hem. Inga krav och inga eftergifter blir vitfred. Den som kräver allt motståndaren äger annekterar landet.
- **Snabbval:** White peace, Keep what we hold, Annex och Cede what they hold.
- **Priset** för ett förslag är kravens värde i krigspoäng minus eftergifternas. Krav på land du inte håller kostar dubbelt.
- **AI:n** godtar ett förslag om priset inte överstiger din krigspoäng. Under krigets första 30 dagar förhandlar AI:n inte alls, om inte någon av parterna leder med minst 50. Dialogen visar i förväg om AI:n kommer att säga ja.
- **Fraktioner:** se ovan (separatfred och fred för hela fraktionen).
- **En mänsklig motpart** får förslaget i en dialog och har 14 speldagar på sig att svara. Efter ett avslag måste du vänta 7 dagar innan du föreslår fred till samma land igen.
- **Kapitulation** sker när en nation i krig håller mindre än 35 % av sitt lands värde och huvudstaden har fallit, eller mindre än 15 % även med huvudstaden kvar (sammanbrott). Fredsdialogen visar hur mycket båda sidor håller och var gränsen går.
- **Kapitulation är annektering genom erövring.** Landet delas mellan ockupanterna längs fronterna, och varje ockupant blir ägare till det den håller. Det som ingen ockupant når går till den som håller mest värde.
- **Vapenstillestånd:** behåller nationen land som ingen ockupant når över land (kolonier över havet, värde minst 3) blir det i stället fred: ockupanterna behåller hemlandet, och nationen lever vidare neutral med resten och huvudstaden där (Vichyfrankrike). Det räknas som valet *armistice* i lägeseventet *An Armistice Government*.
- **Events** kan annektera ett land i fredstid med effekten `annex: { nation, by }`. Scenariot innehåller två sådana: Vilnius lämnas till Litauen (oktober 1939) och Sovjet annekterar Baltikum (juni 1940).
- **Neutralitetsåren 1939–41** (i World 1939 och 1936): Cash and Carry (alternativet: amerikanskt handelsstopp mot alla krigförande), Neutrality Patrol, Destroyers for Bases (fyra jagarflottiljer till Storbritannien), Lend-Lease (8 % av USA:s industri till Storbritannien, 5 % till Sovjet, så länge en handelsväg finns), Molotovbesöket (Sovjet kan gå med i Axeln), *Strike North or South?*, Indokina, oljeembargot (stoppar olja och strategiska material från USA och olja från Nederländerna), Hendaye, Blå divisionen, transiteringen genom Sverige, Island, Jugoslavien och kuppen i Belgrad, *Directive 25*, Iran. De datumstyrda eventen har lägesvillkor: Italien går in när Frankrike faller, Barbarossa kommer inte så länge Frankrike slåss, Pearl Harbor kräver att Japan valt söderut och att USA stoppat oljan. Handelsstopp och lån och arrende syns i handelsfönstret.
- **Inrikes och ekonomi:** *The Tizard Mission* (Storbritannien ger USA radar, magnetron, jetmotor och kärnfysik), *The Armaments Ministry* (Speer: industri +12 %, billigare produktion), *The Victory Program* (USA:s krigsekonomi), *Famine in Bengal*, *The Evacuation Council* (Sovjets evakuering går fortare), *The Manhattan Project* och andras kärnvapenprogram (forskningsbonus) och *The Atomic Race Is Won* för den som först har bomben (missnöje hos fienden, inget vapen på kartan).
- **Lägesevents** (`packages/data/events/situations.yaml`, alla scenarier på världskartan): utlöses av läget i stället för ett datum, för den det gäller och högst en gång per nation. *The Government Flees* (huvudstaden faller), *An Armistice Government* (stormakt med mer än halva landet förlorat; vapenstillestånd där förbanden hos de allierade, flottorna utomlands och en fjärdedel av arbetskraften blir en exilregering hos fraktionsledaren), *The Great Patriotic War* (Sovjet), *Total War* (diktaturer som förlorar), *The King Dismisses the Dictator*, *The Generals' Plot* (Tyskland, utan fred i väst), *Change of Sides* och *A Separate Peace* (bara AI-nationer), *The Last Levy* (milis i produktionskön), *A Change of Leadership* (demokratier), *Unconditional Surrender?*. I eventen står THIS för nationen och ENEMY för huvudfienden (den som håller huvudstaden, annars mest av landet); texten fylls i med namnen. Alternativ märkta `ai_only` (sidbyten, separatfred) visas aldrig för spelare.
- **Händelsemotorn** (utbyggd för 1936, `packages/sim/src/events.ts`):
  - Villkor: `date_before`, `capital_lost`, `territory_below` (kapitulationens mått), `capitulated`, `exists`, `at_war_any`, `at_peace`, `controls_all`, `controls_count`, `event_option` (valet i ett tidigare event, för eventkedjor där en nations val avgör nästa fråga), `dissent_above`, `relation_above`, `relation_below`.
  - Effekter: `add_dissent`, `relations`, `transfer_provinces` (flera i ett steg), `release_nation` (en vilande nation uppstår), `civil_war` (den vilande rebellnationen tar provinserna och en andel av förbanden där, de lojala tar sig till egen mark, och krig utbryter), `create_faction`, `expeditionary` (frivilliga som stannar utan allians så länge mottagaren är i krig och åker hem i fred), `leaders_purged` (generaler försvinner, skrivs bara för den nation som hade förutsättningarna).
  - **Vilande nationer** (`dormant` med en text om när de uppstår) äger inget vid start, kan inte kapitulera, får inga events förrän de finns och kan väljas i lobbyn i väntan på eventet. World 1936 har *Nationalist Spain* (spanska inbördeskriget, juli 1936) och *Slovakia* (mars 1939).
- **Ny huvudstad:** om en nation förlorar sin huvudstad i en fred får den en ny, den närmaste egna provinsen.

## Produktion

Öppna med knappen **Production** i nederkanten eller tangenten **P**. Knappen visar din industrikapacitet (IC). En orange prick betyder att industri står oanvänd.

- **Industrikapacitet:** varje provins har IC efter storleken på sin största ort: 0,3 utan stad, upp till 4 för en miljonstad. Värdet multipliceras med (0,5 + infrastruktur), så utvecklade länder får mer ut av sina städer. Ett scenario kan ange IC per provins (`industry`), som World 1939 gör. Ockuperade provinser ger ockupanten 30 %.
- **Varje dag går IC först till förnödenheter:** det trupperna och påfyllningen förbrukar (påfyllningen högst 30 % av IC:n), plus 3 % av det som saknas till lagermålet (0, 15, 30, 60 eller 90 dagars förbrukning, valt i panelen; standard 30). 1 IC under en dag blir 1 förnödenhet.
- **Förråd:** IC som blir över läggs till hälften i lagret, upp till ett års förbrukning, och det som ligger över lagermålet kan produktionen ta av (högst halva IC:n per dag). Industri som står still i fred blir alltså materiel i förråd som utrustar nya divisioner i krig.
- **Resten går till kön**, uppifrån och ned. Varje beställning tar emot högst pris ÷ byggtid IC per dag, så flera divisioner byggs parallellt när IC räcker. Beställningar kan flyttas först (↑) eller avbrytas (✕). Investerad IC går förlorad vid avbrott.
- **Färdiga divisioner** sätts upp med 30 % organisation i ett hemområde, som de tyska Wehrkreise: en egen kärnprovins med god försörjning som inte ligger vid fronten, vald efter befolkningen (där arbetskraften finns) och spridd så att varje provins väger befolkning ÷ (1 + antal divisioner som redan satts upp där). Därifrån åker de tåg till **samlingsplatsen** (*Make rally point for new divisions* i provinspanelen; produktionspanelen visar den). Utan samlingsplats, eller om tåget inte når fram, stannar de hemma. AI:n skickar sina med tåg till fronten, eller sätter in dem direkt där om tåget inte når fram (som Japan i Korea).
- **AI:n** bygger bara i krig, och bara tills den har ungefär 20 % fler divisioner än fienderna tillsammans (högst en division per 2 IC).

| Typ | Pris (IC-dagar) | Minsta byggtid |
|---|---|---|
| Kavalleri | 350 | 25 dagar |
| Infanteri | 450 | 30 dagar |
| Bergsinfanteri | 520 | 35 dagar |
| Motoriserat | 650 | 40 dagar |
| Pansar | 900 | 50 dagar |

## Förnödenheter

- **Lager:** varje nation har ett förnödenhetslager som IC fyller på (se Produktion). Vid start räcker det till 30 dagars förbrukning.
- **Förbrukning per division och dag vid full styrka:** kavalleri 0,3, infanteri 0,4, bergs 0,45, motoriserat 0,6, pansar 0,8. Dubbelt i strid. Enheter förbrukar bara den andel som når fram genom försörjningsnätet.
- **Brist:** räcker lagret inte får alla enheter samma andel av sitt behov. Försörjningen som når fram blir då nätets nivå × (25 % + 75 % × andelen), så tomma lager ger lägre stridskraft och långsammare återhämtning men nöter inte ned enheterna som en inringning.
- **Påfyllning** kostar förnödenheter (0,4 % av divisionens pris per styrkepoäng, så en hel påfyllning kostar 40 % av en ny division) och full arbetskraft, och tas ur det som blir över när trupperna fått sitt.

## Råvaror och handel

Öppna med knappen **Trade** i nederkanten eller tangenten **T**. Kartläget **Resources** (knapp eller R) visar råvarukällorna.

- **Fem råvaror:** kol (energi), järnmalm, olja, strategiska material (gummi, tenn, volfram, krom, nickel, mangan, bauxit, molybden, koppar) och livsmedel.
- **Livsmedel:** 1 enhet föder en miljon människor ett dygn. Befolkningen i nationens egna, egenkontrollerade provinser äter (kolonier och ockuperat land räknas inte). Varje nations produktion sätts av dess självförsörjning 1938–39 (`foodSelfSufficiency` i scenariot: Storbritannien 35 %, Tyskland 85 %, Italien och Frankrike 95 %, Sovjet 105 %, Rumänien och Ungern 125 %, Kanada 180 %, Argentina 200 %, annars 105 %) och fördelas på provinserna efter terräng (slätt mest, öken och stad minst) och befolkning. Startlager 120 dagar. Brist sänker rekryteringen (ned till 30 % utan mat); under 75 % mättade krymper befolkningen långsamt (svält). Livsmedel handlas som andra råvaror (0,1 IC per enhet) och sänks av rädare – blockaden av Storbritannien blir en fråga om mat. Ritas inte på kartan, eftersom nästan varje provins har jordbruk; provinspanelen visar mängden.
- **Konsumtionsvaror:** en andel av IC (0–50 %, reglage i produktionsfönstret) går till konsumtionsvaror före förnödenheterna. Folket väntar sig 15 % i fred och 10 % i krig i en demokrati, 8 % och 5 % i en auktoritär stat (`government` i scenariot). AI:n följer kravet.
- **Krigsekonomi 0–1** (`warEconomy`, dissent.ts): konsumtionskravet sjunker när ekonomin ställs om. Målet i krig är fiendernas IC mot den egna × 1,2 (högst 1), takten 1/900 av avståndet per dag, dubbelt när en fiende står på eget kärnland; events som *The Two-Ocean Navy*, *Lend-Lease* och *The Victory Program* höjer nivån och takten.
- **Officerskåren** (officers.ts, produktionsfönstret): varje division behöver 250–600 officerare och flottiljen 150. Täckningen (kåren mot behovet) styr utbildningen av nya förband, organisationens återhämtning och ledningen. Kåren växer ur sig själv, räknat på dess största storlek hittills, och i ett stort krig minst ur 0,08 per IC × krigsekonomin (civila ingenjörer och lärare) (1/1300 per dag i krig, en tredjedel i fred, snabbare med officersskolor och vid stor brist) och minskar med förlusterna; en inringad division tar alla med sig. Reservofficerare kallas in i ett stort krig. Startvärden `officers` och `officerReserve` i scenariot; effekten `officers_lost` (utrensningar).
- **Utbildningstid:** Rushed, Short, Full eller Thorough. Kortare ger divisioner, ersättare och officerare fortare, men gröna soldater och flygare.
- **Ledningstempo:** ett stillastående förband kommer i väg 14 timmar efter ordern ÷ tempot. Doktrinskolan (Mobile Warfare snabbast, Grand Battle Plan långsammast), radio och officerarna höjer tempot, som också styr bonusen för kombinerade vapen. Effekten `surprise` (Barbarossa) slår mot organisation, ställningar och staber i stället för en fast stridsfaktor.
- **Flygarnas utbildning:** nya flottiljer och ersättare får erfarenhet efter flygskolor, utbildningstid, officerare och bränsle (under 60 dagars olja får skolorna mindre).
- **Vapenförråd** (depots.ts): äldre vapen betalar upp till 75 % av nytt infanteri i ett stort krig, 1/90 av förrådet per dag. Uppgraderade förband fyller på dem. Startvärde `depots`.
- **Kanaler och sund** (canals.ts): Panama, Suez, Kiel och Bosporen binder ihop haven, och Danska sunden (Köpenhamn) och Gibraltar kan spärras. Ägarens fiender kommer inte igenom, inte heller den vars fiende har passage där. En neutral ägare i Köpenhamn och Istanbul stänger för krigförandes örlogsfartyg men inte för handel. Gibraltar är brittiskt så länge ingen fiende till Storbritannien håller Cádiz; ubåtar kan smyga förbi.
- **Landstigningsfarkoster** (landing.ts, `landing_craft`): utan en hamn man kan använda går bara 3 divisioner i veckan iland, upp till 14 med all landstigningsteknik (1937–1944). Resten väntar ombord. Flottpanelen visar hur många som är lediga.
- **Sprängda hamnar** (`wreckPort`): en marinbas som erövras är obrukbar i 42 dagar, utom under krigets första 30 dagar.
- **Hamnkapacitet** (overseas.ts): ett område utan landväg till den egna huvudstaden bär 2,5 infanteridivisioner per nivå användbar marinbas, 3 plus landstigningsfarkosterna över stränderna och lite från landet (en division per 3 egna eller 8 ockuperade provinser). Pansar räknas dubbelt och allierade delar. Är området överfullt sjunker försörjningen för alla, lägst till 35 %. Provinspanelen visar Port capacity.
- **Anfall kräver försörjning** (`supplyAttackFactor`): anfallskraften är 0,1 + 0,9 × försörjningen, försvaret 0,5 + 0,5 ×.
- **Medförda förråd:** avskurna divisioner slits bara till en fjärdedel först, och fullt efter 14 dagar. De första fem dygnen anfaller de utan avdrag för ammunitionen.
- **Armé-AI:n** slår tillbaka brohuvuden (högst 30 % av armén), bryter sig ut ur fickor, undsätter dem och vaktar halsen bakom framskjutna arméer. Utvilade divisioner anfaller ned till 20 % försörjning. Hotas halsen av en klart starkare fiende dras armén ur säcken.
- **Säkra landstigningar** (amphibai.ts `assured`): demokratiernas AI landstiger bara när det som kan sättas iland på två veckor håller mot fiendens reserver, mot fastlandet från en uppmarschhamn i närheten, vid en hamn och ett brohuvud i taget. För alla demokratier, också spelares, väger divisioner som går under inom 90 dagar efter en landstigning tre gånger så tungt i missnöjet (`FAILED_LANDING_FACTOR`).
- **Huvudstaden** (events.ts `maintainCapitals`): faller den flyttar regeringen genast och utan kostnad till en betydande stad minst fyra steg från fronten, och hem igen när den gamla är befriad. Den ursprungliga huvudstaden räknas fortfarande för kapitulationen.
- **Arbetskraft:** en division kostar också männen bakom den (infanteri 25 000, milis 10 000). Ersättare till infanteri är mest män (28 % av divisionens pris för en hel påfyllning), till pansar och motoriserat mest materiel (55 %). Fotfolk fylls alltid på i minst 30 % av takten så länge det finns män. Omfattande värnplikt ger 1,8 % av befolkningen per år och total 3,2 %. Annekterat land med ett annat folk ger en tiondel, som en koloni.
- **Fotfolk på egen mark** i krig tar bara 60 % av sina förnödenheter från industrin, resten från landet (`HOME_SUPPLY_SHARE`).
- **Långa försörjningslinjer** kostar: hälften av det som inte når fram förbrukas på vägen (`SUPPLY_TRANSIT_LOSS`).
- **Utvecklarläge:** spelmenyn har *Fog of war (dev)* när man spelar ensam. Av visar den alla nationers förband, ekonomi och forskning. Servern startas med `DEV_TOOLS=0` för att dölja den.
- **Räkning av förband** (tally.ts): Forces → Totals visar start, producerade, borta och kvar per typ, för allierade nationer och med dimman av för alla.
- **Utbildningstid:** under 90 % av officersbehovet tar nya divisioner längre tid (högst dubbelt; inte milis).
- **Marinbaser** kan byggas (+1 nivå, 200 IC-dagar), också på erövrad kust. Transporternas räckvidd är 10 000 km, och AI:n skeppar trupper i etapper mellan hamnar. En flotta som byter bas når 1,5 gånger sin räckvidd (`REBASE_RANGE`: marschfart och tankfartyg). Sjömakternas AI flyttar en gång i veckan ytflottor som ligger utanför kriget till de hav där fiendens flottor finns (`planRebasing` i `navalai.ts`), utom en fjärdedel som stannar hemma. Konvojerna går runt havszoner där fienden är starkare (`safePath`). En landstigning får eskort: stridsgrupper samlas i lastningshamnen och seglar med tills de är starkare än fiendens närmaste flotta (`escortNeed`), och andra täcker zonen. Divisioner på en vänlig kust utan hamn kan hämtas från havszonen (*Evacuate*: halva organisationen och 10 % av styrkan går förlorad). Ett örike i krig med en sjömakt håller minst 15 % av armén på hemöarna, och en nation utan landfront sätter inte upp fler divisioner än officerskåren kan leda (`CADRE_FLOOR`).
- **Serieproduktion** (serial.ts, produktionsfönstret): fyra slag – infanteri, fordon, flyg, fartyg – har var sin vana 0–100 %. Den växer när slaget får minst 20 % av krigsproduktionen, långsammare med fler än tre typer på en gång, och glöms när slaget inte tillverkas. Full vana sänker kostnaden med 20 % plus industritekniken (upp till 19 punkter) och planekonomin (±1 punkt per steg), högst 50 %. Startvärde `serial` i scenariot. **Ammunition och förnödenheter** är ett femte slag med samma regler: vanan växer när truppernas förbrukning tar minst 20 % av industrin och gör den billigare.
- **Ockupationspolitik** (occupation.ts, Politics): ett vägval för allt ockuperat och annekterat land, som kan ändras var 90:e dag. *Cooperation* ger 20 % av industrin i ockuperat och 40 % i annekterat land, lite motstånd och fler frivilliga. *Military administration* ger 30 och 50 %. *Exploitation* ger 45 och 65 % och upp till 20 % fler egna rekryter (tvångsarbetare i fabrikerna), men motståndet växer dubbelt så fort, också i annekterat land, tills garnisoner håller det nere. Demokratier kan inte välja det. AI-diktaturer i ett stort krig går över till det när krigsekonomin nått 72 %.
- **Civil olja** (resources.ts, scenariots `civilOil` per IC): ekonomin använder olja, mest i USA. Krigsekonomin ransonerar upp till 60 %. Förbanden får sitt först, och utan civil olja går industrin på 85 %. AI-nationer säljer inte olja till en fraktion de är i krig med, och AI-allierade delar på köpen när en av dem nästan är utan.
- **Oljekris** (amphibai.ts `oilCrisis`): en sjömakt med underskott och mindre än 540 dagars lager bygger transporter och riktar landstigningarna mot oljefälten, hamnarna på vägen dit och stränderna intill dem. Ingen AI skickar armén mer än 700 mil från huvudstaden om inte eget land ligger inom 300 mil.
- **Befolkningen** fördelas efter städer, yta, terräng och klimat (`SPARSE` i packages/data/src/index.ts).
- **Påfyllning vid tunn försörjning:** ersättning kommer fram från 30 % försörjning, i takt med den (förr krävdes 75 %). I fred förbrukar förbanden 60 % av förnödenheterna.
- **AI:ns uppmarsch:** högst tio divisioner per provins i uppmarsch och försvar. En armé med färre än 1,5 divisioner per frontprovins mot en minst lika stor fiende förlänger inte fronten, och hamnar i ockuperat land nära fienden får garnison.
- **Södra gruppen** (amphibai.ts): en sjömakt som också har en landfront tar divisioner därifrån till svagt försvarade mål på andra sidan havet, högst en fjärdedel av armén och bara så många som huvudfronten kan avvara. Målen värderas också efter råvarorna nationen har brist på (Japan går mot Palembang och Medan). Samma divisioner undsätter en front på andra sidan havet där fienden är starkare. En tom ö tas av en division, och transportflottan delas så att flera landstigningar går samtidigt.
- **AI:ns invasionsstyrka** (amphibai.ts): när minst tio divisioner väntar i uppmarschhamnarna samlas transporter för tolv divisioner i en hamn nära fiendens kust, landstigning går före överskeppning, och ett brohuvud fylls på därifrån.
- **AI:ns flotta:** nya krigsfartyg i samma hamn bildar stridsgrupper om upp till åtta, och upp till hälften av ytflottorna eskorterar handeln och trupptransporterna där fiendens ubåtar jagar.
- **AI:ns värnplikt:** när arbetskraften räcker mindre än 60 dagar i krig skärps mobiliseringen ett steg i månaden; total mobilisering bara med fienden vid hemlandet.
- **AI:ns gränsvakt:** neutrala grannar med neutralitet över 60 bevakas med en fjärdedel av vikten, och i krig drar reserverna bara mot fronten.
- **AI:ns val av förband** (aichoice.ts): styrka per pris, där priset är IC, arbetskraft och olja (dyrare ju mindre som finns), mot en grundvikt per roll. Flyg väljs efter fiendens flyg, landfront och industri.
- **Missnöje 0–100** (toppraden och produktionsfönstret, med vad som drev det i går): +0,5 per dag när konsumtionsvarorna saknas helt (överskott sänker, högst −0,25), +0,5 vid total matbrist, +0,15 när all industri är bombad (men bombning ensam driver det aldrig över 20), förlorade divisioner (+0,6 per tjugondel av armén), förlorat land (hemlandet +20 × andelen av landets värde, huvudstaden +6, erövringar bara +6). Erövringar och kapitulerade fiender (−5) sänker det, och det sjunker 0,03 per dag i fred och 0,01 i krig. Startvärden 1939 i scenariot (Kina 25, Spanien 20, Frankrike och Italien 10 m.fl.).
- **Missnöjets verkan:** stridskraft och organisationens återhämtning × (1 − m/250), IC × (1 − m/400), rekrytering × (1 − m/200) och kapitulationsgränsen + m/4 procentenheter. Från 50 kan egna provinser utan trupper drabbas av **oroligheter** (halv IC och råvaror, försörjning × 0,7) tills en division stått där en vecka.
- **Partisaner:** motståndet (0–100) i ockuperat land växer med 0,08 per dag, dubbelt så fort medan det gamla landet fortfarande slåss, lite långsammare under en demokratisk ockupant, och sjunker med 1 per dag när ockupanten har en division där. Det sänker ockupantens IC och råvaror (× (1 − r/200)) och försörjning (× (1 − r/300)). Provinspanelen visar oroligheter och motstånd.
- **Reglage och statsskick** (panelen **Politics**, U): sex reglage −5 … +5 – demokratisk–auktoritär, vänster–höger, hök–duva, interventionism–isolationism, fri marknad–planekonomi, yrkesarmé–värnplikt. Spelaren flyttar ett reglage ett steg, sedan väntar nästa ändring 180 dagar; AI:n rör dem inte, men events kan (effekten `policy`, t.ex. brittisk värnplikt, Lend-Lease och USA:s krigsinträde). De två första reglagen ger statsskicket som i HoI2 (socialdemokrati, vänster-, social- och marknadsliberalism, socialkonservatism, paternalistisk autokrati, fascism, nationalsocialism, leninism, stalinism). Verkan per steg: produktionskostnad (hök −1 %, planekonomi −1 %), IC (planekonomi +1 %), forskning (fri marknad +2 %), rekrytering (hök +2 %, värnplikt +4 %), organisationens återhämtning (yrkesarmé +3 %), missnöje av förluster (hök −5 %), konsumtionskrav (demokrati +0,5 %, duva +0,3 %, fri marknad +0,3 % av IC), neutraliteten för krig utan krigsorsak (40 + 3 × demokrati­reglaget − interventionismen), diplomatins kostnad (isolationism +5 %), motstånd i ockuperat land (auktoritärt +0,01 per dag och steg) och neutraliteten i fred (duvor +0,02 per dag och steg, högst 80). Isolationism +4 och +5 stänger frivilliga fraktioner och allianser. Statsskicket begränsar (stalinism utan fri marknad, demokrati utan full planekonomi), och samma ideologiska läger drar relationerna mot +25, fientliga läger mot −25. Startvärden 1939 i scenariot för stormakterna och ett tjugotal andra.
- **Källor:** cirka 220 handplacerade källor med ungefärlig produktion 1937–38 (`packages/data/maps/world/resources.json`, genereras av `tools/scenarios/world_resources.py`). Stora fält (Ruhr, Donbass, Appalacherna, Lorraine, Texas med flera) fördelas på de provinser de täcker. Kol, malm och strategiska material skalas så att världen producerar ungefär 15 % mer än industrin förbrukar vid start; olja räknas 1 miljon ton per år = 1 enhet per dag.
- **Småproducenter:** varje landprovins har en liten grundnivå av kol och malm efter terräng (kuperat och berg mest), sammanlagt 8 % av världens produktion.
- **Produktion** går till kontrollantens lager om provinsen har förbindelse med hemlandet (samma nät som försörjningen). Ockupanter får hälften.
- **Industrin** förbrukar per IC och dag kol 1, malm 0,5 och strategiska material 0,1. Räcker lagret inte sjunker IC efter den råvara som begränsar mest: utan kol eller malm ned till 25 %, utan strategiska material ned till 60 % (ersättningsmaterial, snålare legeringar).
- **Syntetiska material:** Tyskland gör Buna-gummi och andra ersättningsmaterial av överskottskol (5 kol → 1 strategiskt material) när lagret räcker kortare än 90 dagar. Kapaciteten byggs ut med events 1940 (Hüls) och 1941 (ersättningsprogrammet).
- **Lagertak:** lagret rymmer högst två års förbrukning (minst 60 dagars egen produktion); överskottet går förlorat.
- **Olja** förbrukas av motoriserade förband (0,125 per dag) och pansar (0,25 per dag), dubbelt på marsch och i strid, och av flottor till sjöss och flyg på uppdrag. Nivån är satt så att Tysklands förbrukning 1941–44 hamnar kring de 9–10 miljoner ton per år som landet hade. Raffineringsteknikerna ger 5 % mer drivmedel var ur samma råolja (`refining`); dieselmotorer och bränslelogistik sänker förbandens förbrukning. Vid brist blir de långsammare (ned till halva farten) och får sämre försörjning. Tyskland, Japan och Storbritannien har **syntetbränsle** som omvandlar överskottskol (3 kol → 1 olja) när oljelagret är lågt; två tyska events bygger ut kapaciteten 1940 och 1941.
- **Handel:** ett avtal är en mängd per dag från en exportör till en importör, som betalar med industrivaror (pris per enhet: kol 0,05 IC, malm 0,08, olja 0,3, strategiska 0,4, livsmedel 0,1). Sjöhandeln stoppas där fiendens flotta är starkare (kontraband, se flottan) – då återstår landvägen genom provinser som ingen av parternas fiender håller, högst 4 000 km mellan huvudstäderna om länderna inte gränsar till varandra. Krig mellan parterna bryter avtalet.
- **Oljebolagens skyddsmakter** (`oilPatron` i scenariot): Iran, Irak och Nederländerna (Storbritannien) samt Latinamerika och Saudiarabien (USA) säljer inte olja till en nation som skyddsmakten är i krig med eller har oljeembargo mot, om inte relationen är minst 100. Panelen listar vilka som skulle vilja sälja men inte kan, och varför.
- **Små köpförfrågningar** (under 1 IC per dag, eller från nationer under 20 IC som inte är allierade eller vänner) avböjs, godtas eller visas efter spelarens val i handelsfönstret; standard är att avböja.
- **AI:n** säljer det den har över (efter 60 dagars lager) och köper det den saknar, en gång i veckan. Den med kortast lager köper först, helst av en säljare i närheten, och den som själv importerar en råvara säljer den inte vidare. Köp som inte längre behövs sägs upp. En spelare köper från eller säljer till AI-nationer i panelen; listan bygger på den offentliga marknaden (vad AI-nationerna kan sälja och vill köpa, räknat en gång per dag), eftersom deras ekonomi i övrigt är dold.
- **Byteshandel:** som tidens clearingavtal (svensk malm mot tyskt kol, sovjetisk olja och spannmål mot tyska maskiner) kan betalningen vara en annan råvara i stället för IC (*Pay with* / *Be paid in* i panelen). Betalningen skickas åt andra hållet och kan sänkas av rädare. En AI-nation godtar ett byte om det den får är värt minst lika mycket efter marknadspris och den behöver det, eller om den har det den ger över.
- **Handel mellan spelare:** under *Trade with players* i panelen väljer man spelare, köp eller sälj, mängd per dag, råvara och pris i IC per dag (tomt = marknadspris, 0 = gåva). Förslaget går som en diplomatisk förfrågan; den andra spelaren svarar inom 14 dagar, och ett ja ger ett vanligt avtal med det priset. Det kräver en handelsväg, och krig bryter avtalet.
- **Startlager:** 180 dagars förbrukning (olja 90 dagar, livsmedel 120). Scenariot kan ange andra värden (`stockDays`); Tyskland börjar med ett års strategiska material.

## Arbetskraft

Arbetskraften (manpower, i tusental man) visas i produktionspanelen och på knappen Production.

- **Befolkning:** varje nation har sin folkmängd 1939 i scenariot. Den fördelas på provinserna efter städernas storlek och landsbygd efter yta och terräng. Imperier har separata siffror för kärnland och kolonier.
- **Rekryter varje dag:** befolkning × mobiliseringsgrad ÷ 365, från egna provinser man kontrollerar. Kolonier ger 10 %, ockuperat land inget. Kolonier är provinser som saknar landförbindelse med huvudstaden och ligger mer än 800 km bort.
- **Mobilisering** väljs i panelen:

  | Lag | Rekryter per år | Industri |
  |---|---|---|
  | Volunteer army | 0,25 % av befolkningen | ×1,05 |
  | Limited conscription | 0,6 % | ×1 |
  | Extensive conscription | 1,2 % | ×0,95 |
  | Total mobilization (bara i krig) | 2,2 % | ×0,85 |

- **Kostnader:** en ny division betalar arbetskraft när den läggs i kön (infanteri, bergs och motoriserat 12k, pansar 10k, kavalleri 8k). Avbryts den kommer arbetskraften tillbaka. Påfyllning kostar typens arbetskraft per förlorad styrkeprocent; räcker poolen inte går påfyllningen långsammare.
- **AI:n** sparar en månads rekryter till påfyllning innan den beställer nya divisioner.
- **World 1939:** Tyskland, Sovjet, Frankrike, Polen, Japan, Finland och Schweiz börjar med omfattande värnplikt, USA och dominionerna med frivillig armé. Events: Storbritanniens National Service Act (vid krigsutbrottet) och USA:s första fredstida värnplikt (september 1940).

## Spara och ladda

- **Saved games** öppnas med *Load a saved game…* i lobbyn eller *Saved games…* i spelmenyn. Där laddar, hämtar och tar man bort sparade spel, och sparar under eget namn.
- **Egna filer:** *Add files…* (eller släpp filerna på fönstret) lägger till `.json` eller en `.zip` med flera sparfiler. Finns namnet redan med annat innehåll får den nya filen en siffra.
- **Vid laddning** kommer man till valet av nation, med klockan pausad. Har partiet gått vidare sedan det sparades läggs det undan som `before-load-<datum>` (de fem senaste behålls). Man kan inte ladda, hämta eller ta bort spel medan andra spelare är med.
- **Nytt parti:** scenarioknapparna i lobbyn startar om från början, också när ett spel pågår (det läggs undan på samma sätt).
- *Save game* i spelmenyn sparar direkt med datum, t.ex. `save-1939-09-14-06.json`.
- Servern autosparar var 10:e speldag, och när den stängs av (Ctrl+C) om partiet gått vidare, till `apps/server/saves/autosave.json`. De två förra finns kvar som `autosave-2` och `autosave-3`. Ett nytt partis första autosparning lägger undan den gamla som `before-load-…`. Ett fel i simuleringen stannar spelet i stället för servern.
- Servern provkör en sparfil ett dygn på en kopia innan den öppnas (`restore.ts`), så att en trasig fil inte stoppar spelet.
- Det går också att starta direkt från en sparfil (sökvägen räknas från `apps/server`):

```sh
LOAD=saves/autosave.json pnpm dev
```

- Provkörningar med bara AI kan sparas som sparfiler: `pnpm --filter @otw/data outcomes world_1939 1946-01-01 0,1 --saves <katalog>` skriver `case-<frö>-<datum>.json` vid varje mätning (var sjätte månad med `--every 6`). De öppnas i Saved games eller med `LOAD=`.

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

Fas 1: Världskartan (3 229 provinser) och scenariot World 1939 med stridsordning, industri och events är klara. Testkartan på Östersjöområdet (268 provinser, Fall Weiss 1939) finns kvar för tester.
