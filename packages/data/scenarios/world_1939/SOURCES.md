# World 1939 – källor och avvägningar

Startdatum 1 september 1939. Stridsordningen genereras av `tools/scenarios/world_1939_oob.py`
(kör den igen efter ändringar; den skriver `units`, `wars` och `militaryAccess` i `scenario.json`).

## Principer

- En enhet = en division. Brigader (kavalleri-, berg-, gräns- och motoriserade brigader) är egna
  enheter med lägre styrka (40–50).
- Kinesiska divisioner har styrka 50 (4 000–5 000 man mot europeiska 12 000–17 000).
- Mindre länders arméer och kolonialgarnisoner har reducerad styrka efter storlek och mobiliseringsgrad.
- Militär passage (`militaryAccess`, [gäst, värd]) låter trupper stå i och försörjas genom ett annat lands
  område: tyska XVIII. Armeekorps i Slovakien, Kwantungarmén i Manchukuo, sovjetiska 1:a armégruppen
  i Mongoliet, brittiska styrkor i Egypten, amerikanska i Filippinerna och Panamakanalzonen.
- Slovakiens fältarmé Bernolák står vid den polska gränsen men är inte i krig från start: med tre
  divisioner blev den ett lätt byte för den polska AI:n, vilket gav orimliga utfall.
- Finland har från start även fältarmén från mobiliseringen i oktober 1939 (YH), eftersom spelet
  ännu saknar mobilisering och vinterkriget annars blir för kort.
- Japanska oberoende blandade brigader (garnisoner längs järnvägar och i städer) är med, och Yangtze
  upp till Wuhan har flodhamnar, eftersom den japanska flottan försörjde Wuhan uppför floden.

## Befolkning och arbetskraft

- Befolkning per land: Wikipedia, *List of countries by population in 1939*. Imperiernas siffror
  är delade i kärnland och kolonier (uppskattning). Japans siffra i listan innehåller ockuperade
  Kina och Manchukuo; här räknas bara Japan, Korea, Taiwan och Söderhavsmandatet. Kina har
  fria Kina plus de ockuperade områdena (som Kina äger men inte rekryterar från).
- Uppskattade (saknas i listan som egna länder): Filippinerna, Manchukuo, Sinkiang, Tibet, Tannu Tuva.
- Mobiliseringslagar och startpooler är egna avvägningar (generatorns `MOBILIZATION` och `MANPOWER`).

## Övriga avvägningar (tills forskning, arbetskraft och flotta finns)

- **Industri** per nation kalibrerad mot industriproduktionen 1938–39 (generatorns `IC_TARGET`).
  Kolonier räknas med 30 %.
- **Truppkvalitet** (`QUALITY`): Kina 0,5, Manchukuo 0,6, Sovjet och Italien 0,75, Nederländerna 0,7,
  Belgien 0,75, Frankrike 0,8, Polen 0,85, Finland 1,1. Speglar ledning, eldkraft och taktik 1939–40.
- **Historisk AI-återhållsamhet** (`aiHold`): låtsaskriget i väst fram till Fall Gelb, och Kinas
  defensiva strategi utom under vinteroffensiven.

## Flottorna 1939

- Marinbaser och flottor finns i `tools/scenarios/world_navy.py`. Baserna anges med koordinater och placeras på närmaste kustprovins (i basens land när det anges).
- Kapitalfartyg (slagskepp, slagkryssare) och hangarfartyg är egna namngivna flottiljer med den status de hade i september 1939. Fartyg som togs i tjänst senare (Bismarck, Tirpitz, Littorio, Vittorio Veneto, Yamato, Shōkaku, Wasp …) finns inte från start.
- Kryssare är grupperade i eskadrar, jagare och ubåtar i flottiljer; antalet flottiljer är avvägt mot flottornas storlek (Royal Navy och US Navy störst, sedan Japan, Frankrike och Italien), inte ett fartyg per flottilj.
- Fördelningen på baser följer huvuddragen (Home Fleet i Scapa Flow, Mediterranean Fleet i Alexandria, US Battle Force på västkusten, Rengō Kantai i Kure osv.) och är förenklad. Tyska fickslagskepp räknas som tunga kryssare; svenska, finska och norska pansarskepp likaså.
- Trupptransporter (en division per flottilj) är representativa, inte historiska enheter: de stora sjömakterna kunde 1939 snabbt rekvirera handelstonnage (BEF över Kanalen, japanska landstigningar i Kina, Weserübung 1940). Storbritannien och Japan 4, Tyskland 3, USA, Italien och Frankrike 2, Sovjet 1.

## Flygvapnen 1939

- Flygbaser och flygflottiljer finns i `tools/scenarios/world_air.py`. Baserna anges med koordinater och placeras i närmaste provins som ägs av nationen; nivån speglar basens storlek.
- En flottilj motsvarar ungefär en Geschwader (Luftwaffe), Group (RAF), Groupement (Armée de l'Air), Stormo (Regia Aeronautica), militärdistriktets flyg eller brigad (VVS), Hikō Shūdan/Kōkūtai (Japan) eller Group/Patrol Wing (USA). Blandade förband förenklas till en flygtyp.
- Antalet följer flygvapnens storlek i september 1939 i stora drag: Luftwaffe störst i Europa (21 flottiljer), VVS många men sämre (21), RAF med samväldet 17, Armée de l'Air 12, Regia Aeronautica 13, Japan 10, USA 9, Polen 3 och mindre flygvapen 1–2. Siffrorna är avvägda, inte räknade plan för plan.
- Flygplanssiluetterna (`tools/sprites/planes.py`) och fartygssiluetterna är egna ritningar.
- Fallskärmstrupper 1939: Tysklands 7. Flieger-Division (Kurt Student, uppsatt 1938, under uppbyggnad – därför 60 % styrka) vid Berlin med Kampfgeschwader zbV 1, och en sovjetisk luftburen brigad (VDV hade flera brigader 1939; en representativ placerad vid Moskva med transportflyget, 40 %). Italien och Frankrike hade små fallskärmsförband och får tekniken vid start men inga divisioner.

## Källor

- Wikipedia: *German order of battle for the invasion of Poland*; *Polish army order of battle in 1939*;
  *Soviet order of battle for invasion of Poland in 1939*.
- ww2-weapons.com: arméöversikter för Tyskland, Frankrike, Japan och Italien 1939–40.
- Encyclopaedia Britannica: *World War II – Forces and resources of the European combatants, 1939*.
- G. F. Nafziger, *French Order of Battle in WWII* (översikt av mobiliseringen i september 1939).

## Exakthet

| Del | Grad |
| --- | --- |
| Tyskland mot Polen (HG Nord/Süd) | Divisionsnummer och arméer enligt källorna. |
| Tyskland väst (HG C) och OKH-reserv | Rätt storlek; fördelningen på arméer är ungefärlig. |
| Polen | Arméer och divisioner enligt källorna; KOP förenklat till tre enheter. |
| Sovjet, invasionsstyrkorna mot Polen | Divisionsnummer enligt källorna. |
| Sovjet, inre och fjärran östliga distrikt | Rätt storlek per region; numreringen är representativ. |
| Frankrike | Typer och antal enligt källorna; placering per armé ungefärlig. |
| Italien | Divisionsnamn historiska; placering efter läget sommaren 1939. |
| Japan | Divisionsnummer och områdesarméer i stort enligt läget hösten 1939. |
| Kina | Antal per krigszon ungefärligt; numreringen är representativ. |
| Övriga länder | Fredsorganisation eller mobiliseringsläge 1939 i förenklad form. |
