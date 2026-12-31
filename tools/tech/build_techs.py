#!/usr/bin/env python3
"""
Bygger teknikträdet (packages/data/technologies.yaml) – forskning 2.0, se plan/design-forskning.md.

Trädet skrivs här som kompakta tabeller i stället för för hand i YAML, så att generationerna och
doktrinskolorna blir konsekventa. Kör:  python3 tools/tech/build_techs.py

Begrepp:
- area: fliken i forskningsfönstret.
- line: raden (grenen) i tidslinjen.
- model: modellteknik – effekterna gäller bara enheter med den modellen eller senare (se
  research.ts: modelLevel). Nya enheter får nationens senaste modell; divisioner och
  flygflottiljer uppgraderas gradvis mot IC, fartyg behåller sin modell.
- exclusive: valgrupp – den första som påbörjas utesluter de andra för alltid.

Effekterna anges i procent (org läggs till max-organisationen):
  { units: [...], soft_attack, hard_attack, attack, defense, toughness, morale, org, speed, supply, oil }
  { brigades: [...], soft_attack, hard_attack, defense }
  { ships: [...], sea_attack, sub_attack, convoy_attack, shore, aa, sea_defense, air_defense, detection, visibility, speed, range }
  { air: [...], air_attack, soft_attack, hard_attack, naval_attack, strategic_attack, air_defense, surface_defense, speed, range, org }
  { training } { officers } { command } { pilots } { serial } { industry } { resource_use } { manpower } { reinforce } { build_cost } { build_time } { naval_build } { research }
  { aa_effect } { radar_effect } { convoy_defense } { landing } { landing_craft } { upgrade_cost } { encryption } { decryption }
  { air_mission: <uppdrag>, value } { refining } { synthetic_oil } { synthetic_rare }
"""
import os

import yaml

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "packages", "data", "technologies.yaml")

MODEL_DESC = {
    'inf_model_1918': 'Great War rifle infantry: bolt-action rifles, heavy machine guns and light field guns.',
    'inf_model_1936': 'Light machine guns at section level and modern mortars.',
    'inf_model_1939': 'Standardised squad weapons and anti-tank guns at regiment level.',
    'inf_model_1941': 'Submachine guns and semi-automatic rifles.',
    'inf_model_1943': 'Hand-held anti-tank weapons and fast-firing machine guns.',
    'inf_model_1945': 'Assault rifles and recoilless rifles.',
    'inf_model_1947': 'Post-war infantry: assault rifles for all, radios down to platoon level.',
    'mtn_model_1939': 'Specialised alpine equipment and training.',
    'para_model_1938': 'Parachute troops. Unlocks paratrooper divisions.',
    'mil_model_1944': 'Simple anti-tank weapons for second-line troops.',
    'cav_model_1942': 'Cavalry-mechanised groups.',
    'mot_model_1939': 'All-wheel-drive lorries.',
    'mot_model_1943': 'Motorised infantry trained to fight with armour.',
    'mech_model_1939': 'Armoured halftracks. Unlocks mechanized divisions.',
    'arm_light_1936': 'Light tanks with machine guns and light cannon. Unlocks light armored divisions.',
    'arm_light_1938': 'Better armour and 20–37 mm guns.',
    'arm_light_1940': 'Fast light tanks.',
    'arm_light_1942': 'Up-gunned light tanks and reconnaissance vehicles.',
    'arm_light_1944': 'Late light tanks with medium-calibre guns.',
    'arm_medium_1938': 'Medium tanks with turreted guns. Unlocks armored divisions.',
    'arm_medium_1940': 'Sloped armour and 75–76 mm guns.',
    'arm_medium_1941': 'Long-barrelled 75 mm guns.',
    'arm_medium_1943': 'Heavy-medium tanks with high-velocity guns.',
    'arm_medium_1945': 'Late-war medium tanks.',
    'arm_medium_1947': 'The first main battle tanks.',
    'arm_heavy_1940': 'Heavily armoured breakthrough tanks. Unlocks heavy armored divisions.',
    'arm_heavy_1942': 'Heavy tanks with 88 mm-class guns.',
    'arm_heavy_1944': 'Heavy tanks with 122 mm-class guns and thicker armour.',
    'arm_heavy_1946': 'Post-war heavy tanks with well-sloped armour.',
    'dd_model_1936': 'Modern fleet destroyers.',
    'dd_model_1942': 'Destroyers and destroyer escorts built for convoy work.',
    'dd_model_1944': 'Large destroyers with dual-purpose guns.',
    'cl_model_1936': '6-inch-gun cruisers.',
    'cl_model_1939': 'Anti-aircraft cruisers.',
    'cl_model_1942': 'Wartime cruisers built in numbers.',
    'ca_model_1936': 'Treaty cruisers with 8-inch guns.',
    'ca_model_1939': 'Improved treaty cruisers.',
    'ca_model_1942': 'Wartime heavy cruisers free of treaty limits.',
    'ca_model_1944': 'Heavy cruisers with rapid-fire 8-inch guns.',
    'bb_model_1936': 'Treaty battleships.',
    'bb_model_1939': 'Fast battleships.',
    'bb_model_1941': 'Super-battleships and heavy anti-aircraft batteries.',
    'cv_model_1936': 'Purpose-built fleet carriers.',
    'cv_model_1939': 'Larger air groups.',
    'cv_model_1941': 'Armoured flight decks and large fleet carriers.',
    'cv_model_1943': 'Fleet carriers in numbers, escort carriers.',
    'cv_model_1945': 'Large carriers for heavier aircraft.',
    'ss_model_1936': 'Ocean-going submarines.',
    'ss_model_1939': 'Long-range attack submarines.',
    'ss_model_1941': 'Long-range fleet submarines.',
    'ss_model_1945': 'Fast and silent submerged: large batteries and streamlined hulls.',
    'tp_model_1941': 'Mass-produced cargo ships and purpose-built landing ships.',
    'ftr_model_1936': 'Monoplane fighters with retractable gear.',
    'ftr_model_1939': 'Fast monoplane fighters with eight guns or cannon.',
    'ftr_model_1941': 'Fighters with more powerful engines and heavier armament.',
    'ftr_model_1943': 'Long-range fighters with high-altitude engines.',
    'ftr_model_1944': 'The first jet fighters.',
    'ftr_model_1947': 'Swept-wing jet fighters.',
    'hf_model_1938': 'Twin-engined fighters.',
    'hf_model_1941': 'Fast twin-engined fighters and night fighters.',
    'hf_model_1944': 'Late twin-engined fighters.',
    'cas_model_1936': 'Dive bombers.',
    'cas_model_1939': 'Improved dive bombers and armoured attack prototypes.',
    'cas_model_1942': 'Armoured ground-attack aircraft.',
    'cas_model_1944': 'Fighter-bombers with rockets.',
    'tac_model_1936': 'Monoplane medium bombers.',
    'tac_model_1939': 'Fast medium bombers.',
    'tac_model_1941': 'Twin-engined bombers built in numbers.',
    'tac_model_1943': 'Fast bombers that outrun fighters.',
    'tac_model_1945': 'The first jet bombers.',
    'str_model_1939': 'Four-engined bombers.',
    'str_model_1941': 'Heavy bombers built in numbers.',
    'str_model_1942': 'Heavy bombers with large bomb loads.',
    'str_model_1944': 'Very heavy bombers: pressurised, remote-controlled guns.',
    'nav_bomber_model_1936': 'Torpedo bombers.',
    'nav_bomber_model_1939': 'Long-range land-based torpedo bombers.',
    'nav_bomber_model_1942': 'Heavier torpedo bombers with longer range.',
    'tra_model_1936': 'Three-engined transports.',
    'tra_model_1941': 'Twin-engined transports and gliders.',
}

T = []
IDS = set()


def tech(id, name, area, year, line, effects, req=(), days=None, model=None, exclusive=None, desc=None):
    assert id not in IDS, id
    IDS.add(id)
    t = {"id": id, "name": name, "area": area, "year": year, "line": line}
    t["days"] = days or (90 + max(0, year - 1934) * 6)
    if req:
        t["requires"] = list(req)
    if model:
        t["model"] = model
    if exclusive:
        t["exclusive"] = exclusive
    t["effects"] = effects
    # Modelltekniker beskrivs utan exempelmodeller: de nationella namnen finns i model_names.yaml.
    if model and id in MODEL_DESC:
        desc = MODEL_DESC[id]
    if desc:
        t["description"] = desc
    T.append(t)
    return id


def chain(prefix, area, line, steps, model_types=None, kind="units", first_req=(), days=None):
    """En kedja av generationer: steps = [(år, namn, effekter, beskrivning)]."""
    prev = None
    out = []
    for year, name, eff, desc in steps:
        id = f"{prefix}_{year}"
        req = [prev] if prev else list(first_req)
        effects = [{kind: model_types, **eff}] if model_types else eff
        tech(id, name, area, year, line, effects, req, days=days, model=bool(model_types), desc=desc)
        prev = id
        out.append(id)
    return out


# =====================================================================================
# Infanteri
# =====================================================================================
FOOT = ["infantry"]
chain("inf_model", "infantry", "Infantry", [
    (1918, "Infantry 1918", {}, "Great War rifle infantry: bolt-action rifles, Maxim guns and light field guns."),
    (1936, "Infantry 1936", {"soft_attack": 8, "defense": 6}, "Light machine guns at section level (MG 34, Bren), modern mortars."),
    (1939, "Infantry 1939", {"soft_attack": 8, "defense": 6, "hard_attack": 10}, "Standardised squad weapons, 37 mm anti-tank guns at regiment level."),
    (1941, "Infantry 1941", {"soft_attack": 10, "defense": 6}, "Submachine guns (MP 40, PPSh-41) and semi-automatic rifles (M1 Garand)."),
    (1943, "Infantry 1943", {"soft_attack": 8, "hard_attack": 40, "defense": 8}, "Hand-held anti-tank weapons (Bazooka, Panzerfaust, PIAT) and the MG 42."),
    (1945, "Infantry 1945", {"soft_attack": 12, "hard_attack": 15, "defense": 6}, "Assault rifles (StG 44) and recoilless rifles."),
    (1947, "Infantry 1947", {"soft_attack": 10, "defense": 8, "org": 3}, "Post-war infantry: AK-47, radios down to platoon level."),
], FOOT)
chain("mtn_model", "infantry", "Mountain infantry", [
    (1936, "Mountain Infantry 1936", {"soft_attack": 8, "defense": 8}, "Pack artillery and light machine guns for mountain troops."),
    (1939, "Mountain Infantry 1939", {"soft_attack": 8, "defense": 8, "speed": 5}, "Specialised alpine equipment and training (Gebirgsjäger, Alpini)."),
    (1941, "Mountain Infantry 1941", {"soft_attack": 10, "defense": 6}, "Light infantry weapons and pack radios."),
    (1943, "Mountain Infantry 1943", {"soft_attack": 8, "hard_attack": 35, "defense": 8}, "Light anti-tank weapons carried by mule and man."),
    (1945, "Mountain Infantry 1945", {"soft_attack": 12, "defense": 8}, "Late-war light infantry kit."),
], ["mountain"], first_req=["inf_model_1936"])
chain("para_model", "infantry", "Paratroopers", [
    (1938, "Airborne Infantry", {"org": 5}, "Parachute troops (Fallschirmjäger, VDV). Unlocks paratrooper divisions."),
    (1941, "Airborne Infantry 1941", {"soft_attack": 12, "defense": 8}, "Weapons containers, recoilless guns for airborne troops."),
    (1944, "Airborne Infantry 1944", {"soft_attack": 12, "hard_attack": 30, "defense": 8}, "Gliders with jeeps and anti-tank guns, pathfinders."),
], ["paratrooper"], first_req=["inf_model_1936"])
chain("mil_model", "infantry", "Militia and garrison", [
    (1936, "Reserve Equipment 1936", {"soft_attack": 6, "defense": 6}, "Second-line rifles and machine guns for reserve formations."),
    (1940, "Reserve Equipment 1940", {"soft_attack": 6, "defense": 8}, "Captured and surplus equipment issued to garrisons."),
    (1944, "Reserve Equipment 1944", {"soft_attack": 6, "hard_attack": 30, "defense": 8}, "Volkssturm-style anti-tank weapons for second-line troops."),
], ["militia", "garrison"])
chain("cav_model", "infantry", "Cavalry", [
    (1918, "Cavalry 1918", {}, "Great War cavalry: lance, carbine and horse artillery."),
    (1936, "Cavalry 1936", {"soft_attack": 6, "defense": 6}, "Modernised cavalry with machine-gun squadrons."),
    (1939, "Cavalry 1939", {"soft_attack": 6, "speed": 5}, "Horse artillery and armoured car detachments."),
    (1942, "Cavalry 1942", {"soft_attack": 8, "defense": 6}, "Cavalry-mechanised groups (Soviet KMG)."),
], ["cavalry"])
chain("mot_model", "infantry", "Motorized infantry", [
    (1936, "Motorized Infantry 1936", {"soft_attack": 6, "speed": 5}, "Lorried infantry with towed support weapons."),
    (1939, "Motorized Infantry 1939", {"soft_attack": 8, "defense": 6}, "All-wheel-drive lorries (Opel Blitz, GMC CCKW)."),
    (1941, "Motorized Infantry 1941", {"soft_attack": 8, "defense": 6, "speed": 5}, "Motorised regiments with integral anti-tank companies."),
    (1943, "Motorized Infantry 1943", {"soft_attack": 8, "hard_attack": 30, "defense": 6}, "Panzergrenadier-style motorised infantry."),
    (1945, "Motorized Infantry 1945", {"soft_attack": 10, "defense": 6}, "Late-war motorised infantry."),
], ["motorized"], first_req=["inf_model_1936"])
chain("mech_model", "infantry", "Mechanized infantry", [
    (1939, "Halftracks", {"org": 3}, "Armoured halftracks (Sd.Kfz. 251, M3). Unlocks mechanized divisions."),
    (1941, "Mechanized Infantry 1941", {"soft_attack": 8, "defense": 8}, "Halftracks with heavier weapons carriers."),
    (1943, "Mechanized Infantry 1943", {"soft_attack": 8, "hard_attack": 25, "defense": 8}, "Mechanised infantry with self-propelled support."),
    (1945, "Mechanized Infantry 1945", {"soft_attack": 10, "defense": 10, "speed": 5}, "Fully tracked armoured personnel carriers."),
], ["mechanized"], first_req=["mot_model_1939"])
tech("inf_engineering_1937", "Combat Engineering", "infantry", 1937, "Infantry support",
     [{"units": ["infantry", "mountain", "motorized", "mechanized"], "defense": 4}], desc="Field fortification and obstacle clearing.")
tech("inf_winter_1940", "Winter Warfare Equipment", "infantry", 1940, "Infantry support",
     [{"units": ["infantry", "mountain", "militia", "garrison", "cavalry"], "org": 3, "defense": 3}], ["inf_engineering_1937"],
     desc="Lessons of the Winter War: ski troops, white camouflage, cold-weather clothing.")
tech("inf_flamethrower_1942", "Assault Weapons", "infantry", 1942, "Infantry support",
     [{"units": ["infantry", "mountain", "paratrooper"], "soft_attack": 5}], ["inf_winter_1940"],
     desc="Flamethrowers and demolition charges for assaulting fortifications.")
tech("inf_night_1944", "Night Vision Devices", "infantry", 1944, "Infantry support",
     [{"units": ["infantry", "mechanized", "motorized"], "defense": 4, "soft_attack": 3}], ["inf_flamethrower_1942"],
     desc="Early infrared sights (Vampir, Sniperscope).")

# =====================================================================================
# Pansar
# =====================================================================================
chain("arm_light", "armor", "Light tanks", [
    (1936, "Light Tank 1936", {"org": 3}, "Light tanks (Panzer II, T-26, Vickers Mk VI). Unlocks light armored divisions."),
    (1938, "Light Tank 1938", {"soft_attack": 10, "hard_attack": 10, "defense": 8}, "Better armour and 20–37 mm guns (Panzer 38(t), BT-7)."),
    (1940, "Light Tank 1940", {"soft_attack": 8, "hard_attack": 12, "defense": 8, "speed": 5}, "Fast light tanks (M3 Stuart, T-60)."),
    (1942, "Light Tank 1942", {"soft_attack": 8, "hard_attack": 12, "defense": 10}, "Up-gunned light tanks and recce vehicles (T-70, Luchs)."),
    (1944, "Light Tank 1944", {"soft_attack": 8, "hard_attack": 15, "defense": 10, "speed": 5}, "Late light tanks (M24 Chaffee)."),
], ["light_armor"])
chain("arm_medium", "armor", "Medium tanks", [
    (1938, "Medium Tank 1938", {"org": 3}, "Medium tanks with turreted guns (Panzer III, Panzer IV, Somua S35). Unlocks armored divisions."),
    (1940, "Medium Tank 1940", {"soft_attack": 10, "hard_attack": 12, "defense": 10, "toughness": 8}, "Sloped armour and the 76 mm gun (T-34 model 1940)."),
    (1941, "Medium Tank 1941", {"soft_attack": 8, "hard_attack": 12, "defense": 8}, "Long 75 mm guns (Panzer IV F2, M4 Sherman)."),
    (1943, "Medium Tank 1943", {"soft_attack": 8, "hard_attack": 18, "defense": 12, "toughness": 10}, "Panther and T-34-85: heavy-medium tanks."),
    (1945, "Medium Tank 1945", {"soft_attack": 10, "hard_attack": 15, "defense": 10, "speed": 5}, "Late-war mediums (T-44, M26 Pershing)."),
    (1947, "Main Battle Tank", {"soft_attack": 10, "hard_attack": 18, "defense": 12, "toughness": 10}, "First main battle tanks (Centurion, T-54)."),
], ["armor"], days=150)
chain("arm_heavy", "armor", "Heavy tanks", [
    (1940, "Heavy Tank 1940", {"org": 3}, "Breakthrough tanks (KV-1, Char B1). Unlocks heavy armored divisions."),
    (1942, "Heavy Tank 1942", {"soft_attack": 10, "hard_attack": 15, "defense": 12, "toughness": 12}, "Tiger I with the 88 mm gun."),
    (1944, "Heavy Tank 1944", {"soft_attack": 10, "hard_attack": 15, "defense": 12, "toughness": 12}, "IS-2 and Tiger II."),
    (1946, "Heavy Tank 1946", {"soft_attack": 8, "hard_attack": 12, "defense": 12, "toughness": 10}, "IS-3 with its pike nose."),
], ["heavy_armor"], first_req=["arm_medium_1938"], days=160)
ARMOR = ["light_armor", "armor", "heavy_armor"]
tech("arm_suspension_1937", "Torsion Bar Suspension", "armor", 1937, "Automotive",
     [{"units": ARMOR + ["mechanized"], "speed": 5}], desc="Better cross-country speed and ride (Panzer III, KV).")
tech("arm_diesel_1939", "Diesel Tank Engines", "armor", 1939, "Automotive",
     [{"units": ARMOR, "oil": -10, "toughness": 3}], ["arm_suspension_1937"], desc="The V-2 diesel: more range, less fire risk.")
tech("arm_wide_tracks_1941", "Wide Tracks", "armor", 1941, "Automotive",
     [{"units": ARMOR, "speed": 5}], ["arm_diesel_1939"], desc="Lower ground pressure in mud and snow.")
tech("arm_transmission_1943", "Improved Transmissions", "armor", 1943, "Automotive",
     [{"units": ARMOR + ["mechanized"], "speed": 5, "oil": -5}], ["arm_wide_tracks_1941"], desc="Fewer breakdowns on the march.")
tech("arm_radio_1937", "Tank Radios", "armor", 1937, "Armour and guns",
     [{"units": ARMOR, "org": 4}], desc="A radio in every tank, commanders in three-man turrets.")
tech("arm_sloped_1940", "Sloped Armour", "armor", 1940, "Armour and guns",
     [{"units": ARMOR, "defense": 6, "toughness": 6}], ["arm_radio_1937"], desc="Angled plates for more effective thickness (T-34).")
tech("arm_apcr_1942", "Tungsten-Core Ammunition", "armor", 1942, "Armour and guns",
     [{"units": ARMOR, "hard_attack": 10}], ["arm_sloped_1940"], desc="APCR rounds for anti-tank fighting.")
tech("arm_stabiliser_1943", "Gun Stabilisers", "armor", 1943, "Armour and guns",
     [{"units": ARMOR, "soft_attack": 5, "hard_attack": 5}], ["arm_apcr_1942"], desc="Gyrostabilised guns for firing on the move (M4 Sherman).")
tech("arm_skirts_1943", "Armour Skirts", "armor", 1943, "Armour and guns",
     [{"units": ARMOR, "toughness": 5}], ["arm_apcr_1942"], desc="Schürzen against anti-tank rifles and hollow charges.")
tech("arm_recovery_1941", "Armoured Recovery", "armor", 1941, "Armour and guns",
     [{"reinforce": -5}, {"units": ARMOR, "org": 3}], ["arm_radio_1937"], desc="Recovery vehicles and field workshops bring damaged tanks back.")

# =====================================================================================
# Artilleri
# =====================================================================================
tech("art_model_1936", "Artillery 1936", "artillery", 1936, "Artillery",
     [{"brigades": ["artillery"], "soft_attack": 10}], desc="Modern 105 mm and 25-pounder field guns.")
tech("art_model_1939", "Artillery 1939", "artillery", 1939, "Artillery",
     [{"brigades": ["artillery"], "soft_attack": 12}], ["art_model_1936"], desc="Fire direction centres and medium howitzers.")
tech("art_model_1941", "Artillery 1941", "artillery", 1941, "Artillery",
     [{"brigades": ["artillery"], "soft_attack": 12, "hard_attack": 10}], ["art_model_1939"], desc="Heavier divisional artillery, time-on-target fire.")
tech("art_model_1943", "Artillery 1943", "artillery", 1943, "Artillery",
     [{"brigades": ["artillery"], "soft_attack": 12}], ["art_model_1941"], desc="Massed artillery divisions (Soviet breakthrough artillery).")
tech("art_model_1945", "Artillery 1945", "artillery", 1945, "Artillery",
     [{"brigades": ["artillery"], "soft_attack": 12}], ["art_model_1943"], desc="Radar-directed counter-battery fire.")
tech("art_at_guns_1938", "Anti-Tank Guns", "artillery", 1938, "Anti-tank",
     [{"brigades": ["anti_tank"], "hard_attack": 5}], desc="37–47 mm anti-tank guns. Unlocks anti-tank brigades.")
tech("art_at_1940", "Anti-Tank Guns 1940", "artillery", 1940, "Anti-tank",
     [{"brigades": ["anti_tank"], "hard_attack": 15}], ["art_at_guns_1938"], desc="50–57 mm guns (Pak 38, 6-pounder).")
tech("art_at_1942", "Anti-Tank Guns 1942", "artillery", 1942, "Anti-tank",
     [{"brigades": ["anti_tank"], "hard_attack": 20, "defense": 10}], ["art_at_1940"], desc="75 mm guns (Pak 40, 17-pounder).")
tech("art_at_1944", "Anti-Tank Guns 1944", "artillery", 1944, "Anti-tank",
     [{"brigades": ["anti_tank"], "hard_attack": 20}], ["art_at_1942"], desc="88 mm Pak 43 and 100 mm BS-3.")
tech("art_rockets_1941", "Rocket Artillery", "artillery", 1941, "Rocket artillery",
     [{"brigades": ["rocket_artillery"], "soft_attack": 5}], ["art_model_1939"], desc="Katyusha and Nebelwerfer. Unlocks rocket artillery brigades.")
tech("art_rockets_1943", "Rocket Artillery 1943", "artillery", 1943, "Rocket artillery",
     [{"brigades": ["rocket_artillery"], "soft_attack": 15}], ["art_rockets_1941"], desc="Heavier rockets and better launchers.")
tech("art_rockets_1945", "Rocket Artillery 1945", "artillery", 1945, "Rocket artillery",
     [{"brigades": ["rocket_artillery"], "soft_attack": 15}], ["art_rockets_1943"], desc="Spin-stabilised rockets.")
tech("art_self_propelled_1941", "Self-Propelled Artillery", "artillery", 1941, "Self-propelled guns",
     [{"brigades": ["sp_artillery"], "soft_attack": 5}], ["art_model_1939", "arm_light_1936"], desc="Guns on tank chassis (Wespe, M7 Priest). Unlocks self-propelled artillery brigades.")
tech("art_sp_1943", "Self-Propelled Artillery 1943", "artillery", 1943, "Self-propelled guns",
     [{"brigades": ["sp_artillery"], "soft_attack": 12, "hard_attack": 15}], ["art_self_propelled_1941"], desc="Assault guns and tank destroyers (StuG III, SU-76).")
tech("art_sp_1945", "Self-Propelled Artillery 1945", "artillery", 1945, "Self-propelled guns",
     [{"brigades": ["sp_artillery"], "soft_attack": 12, "hard_attack": 15}], ["art_sp_1943"], desc="Heavy assault guns (ISU-152, Jagdpanther).")
tech("art_aa_1936", "Anti-Aircraft Guns 1936", "artillery", 1936, "Anti-aircraft",
     [{"aa_effect": 10}], desc="20 mm and 88 mm Flak, 3.7-inch AA gun.")
tech("art_aa_1939", "Anti-Aircraft Guns 1939", "artillery", 1939, "Anti-aircraft",
     [{"aa_effect": 15}], ["art_aa_1936"], desc="Predictors and searchlight co-operation.")
tech("art_aa_1942", "Anti-Aircraft Guns 1942", "artillery", 1942, "Anti-aircraft",
     [{"aa_effect": 15}], ["art_aa_1939"], desc="Heavier guns (128 mm Flak) and gun-laying radar.")
tech("art_aa_1944", "Anti-Aircraft Guns 1944", "artillery", 1944, "Anti-aircraft",
     [{"aa_effect": 20}], ["art_aa_1942"], desc="Radar-directed heavy AA with proximity fuzes.")
tech("art_sound_ranging_1938", "Sound Ranging", "artillery", 1938, "Fire control",
     [{"brigades": ["artillery", "rocket_artillery", "sp_artillery"], "soft_attack": 5}], desc="Locating enemy batteries by sound and flash.")
tech("art_spotter_1941", "Air Observation Posts", "artillery", 1941, "Fire control",
     [{"brigades": ["artillery", "sp_artillery"], "soft_attack": 6}], ["art_sound_ranging_1938"], desc="Light aircraft spotting for the guns (Fieseler Storch, Auster).")

# =====================================================================================
# Flottan
# =====================================================================================
chain("dd_model", "naval", "Destroyers", [
    (1936, "Destroyer 1936", {"sea_attack": 10, "sub_attack": 10, "aa": 10}, "Modern fleet destroyers (Tribal, Fubuki)."),
    (1939, "Destroyer 1939", {"sub_attack": 15, "aa": 10, "range": 10}, "Escort-capable destroyers with depth-charge rails."),
    (1942, "Destroyer 1942", {"sub_attack": 15, "aa": 20, "detection": 10}, "Destroyers and destroyer escorts built for convoy work (Fletcher)."),
    (1944, "Destroyer 1944", {"sea_attack": 10, "sub_attack": 15, "aa": 20}, "Large destroyers with dual-purpose guns (Gearing, Battle class)."),
], ["destroyer"], kind="ships")
chain("cl_model", "naval", "Light cruisers", [
    (1936, "Light Cruiser 1936", {"sea_attack": 10, "aa": 10}, "6-inch-gun cruisers (Southampton, Mogami as built)."),
    (1939, "Light Cruiser 1939", {"aa": 20, "sea_defense": 10}, "Anti-aircraft cruisers (Dido, Atlanta)."),
    (1942, "Light Cruiser 1942", {"sea_attack": 10, "aa": 15, "sea_defense": 10}, "Wartime cruisers (Cleveland)."),
    (1944, "Light Cruiser 1944", {"sea_attack": 10, "aa": 15}, "Late-war cruisers with radar fire control."),
], ["light_cruiser"], kind="ships")
chain("ca_model", "naval", "Heavy cruisers", [
    (1936, "Heavy Cruiser 1936", {"sea_attack": 10, "sea_defense": 10}, "Treaty cruisers (Admiral Hipper, Takao)."),
    (1939, "Heavy Cruiser 1939", {"sea_attack": 10, "aa": 15}, "Improved treaty cruisers (Wichita)."),
    (1942, "Heavy Cruiser 1942", {"sea_defense": 15, "aa": 15}, "Baltimore class."),
    (1944, "Heavy Cruiser 1944", {"sea_attack": 10, "sea_defense": 10}, "Des Moines-class rapid-fire 8-inch guns."),
], ["heavy_cruiser"], kind="ships")
chain("bb_model", "naval", "Battleships", [
    (1936, "Battleship 1936", {"sea_attack": 8, "sea_defense": 8}, "Treaty battleships (King George V, North Carolina)."),
    (1939, "Battleship 1939", {"sea_attack": 10, "sea_defense": 10, "speed": 10}, "Fast battleships (Bismarck, Iowa)."),
    (1941, "Battleship 1941", {"sea_attack": 10, "sea_defense": 10, "aa": 20}, "Super-battleships (Yamato) and heavy AA batteries."),
    (1944, "Battleship 1944", {"sea_defense": 10, "aa": 20}, "Radar-directed main and secondary batteries."),
], ["battleship", "battlecruiser"], kind="ships", days=200)
chain("cv_model", "naval", "Aircraft carriers", [
    (1936, "Carrier 1936", {"sea_attack": 10, "aa": 10}, "Purpose-built carriers (Ark Royal, Yorktown, Soryu)."),
    (1939, "Carrier 1939", {"sea_attack": 15, "sea_defense": 10}, "Larger air groups (Shokaku)."),
    (1941, "Carrier 1941", {"sea_attack": 15, "aa": 15, "sea_defense": 10}, "Armoured flight decks (Illustrious) and fleet carriers (Essex)."),
    (1943, "Carrier 1943", {"sea_attack": 15, "aa": 20}, "Essex class in numbers, escort carriers."),
    (1945, "Carrier 1945", {"sea_attack": 15, "sea_defense": 10}, "Midway class."),
], ["carrier"], kind="ships", days=200)
chain("ss_model", "naval", "Submarines", [
    (1936, "Submarine 1936", {"convoy_attack": 10, "range": 10}, "Ocean-going boats (Type VII, Gato prototypes)."),
    (1939, "Submarine 1939", {"convoy_attack": 15, "visibility": -10}, "Type VIIC and IXC."),
    (1941, "Submarine 1941", {"convoy_attack": 15, "range": 15}, "Long-range fleet boats (Gato, Balao)."),
    (1943, "Submarine 1943", {"visibility": -20, "sea_defense": 10}, "Snorkels: running diesels at periscope depth."),
    (1945, "Submarine 1945", {"convoy_attack": 20, "visibility": -20, "speed": 20}, "Type XXI Elektroboot: fast and silent submerged."),
], ["submarine"], kind="ships")
chain("tp_model", "naval", "Transports", [
    (1936, "Transport 1936", {"sea_defense": 10}, "Converted merchantmen for troop transport."),
    (1941, "Transport 1941", {"sea_defense": 10, "speed": 10}, "Liberty ships and purpose-built landing ships (LST)."),
], ["transport"], kind="ships")
SURFACE = ["battleship", "battlecruiser", "heavy_cruiser", "light_cruiser", "destroyer", "carrier"]
ESCORTS = ["destroyer", "light_cruiser"]
tech("nav_asdic_1937", "ASDIC", "naval", 1937, "Anti-submarine warfare",
     [{"ships": ESCORTS, "sub_attack": 10, "detection": 10}], desc="Active sonar (Type 127/128 sets).")
tech("nav_depth_charges_1939", "Depth-Charge Throwers", "naval", 1939, "Anti-submarine warfare",
     [{"ships": ESCORTS, "sub_attack": 15}], ["nav_asdic_1937"], desc="Patterns of depth charges thrown to the sides.")
tech("nav_hedgehog_1942", "Hedgehog", "naval", 1942, "Anti-submarine warfare",
     [{"ships": ESCORTS, "sub_attack": 20}], ["nav_depth_charges_1939"], desc="Ahead-throwing anti-submarine mortar.")
tech("nav_squid_1944", "Squid", "naval", 1944, "Anti-submarine warfare",
     [{"ships": ESCORTS, "sub_attack": 20}], ["nav_hedgehog_1942"], desc="Depth-finding ASDIC and the Squid mortar.")
tech("nav_fire_control_1938", "Fire Control Computers", "naval", 1938, "Gunnery",
     [{"ships": SURFACE, "sea_attack": 8}], desc="Mechanical fire control tables (Admiralty, Ford Rangekeeper).")
tech("nav_radar_fire_1943", "Radar Fire Control", "naval", 1943, "Gunnery",
     [{"ships": SURFACE, "sea_attack": 12}], ["nav_fire_control_1938", "elc_centimetric_1942"], desc="Blind gunnery at night (North Cape, Surigao Strait).")
tech("nav_torpedo_1939", "Improved Torpedoes", "naval", 1939, "Torpedoes",
     [{"ships": ["destroyer", "submarine", "light_cruiser"], "sea_attack": 8, "convoy_attack": 8}], desc="Long-range torpedoes (Type 93 Long Lance).")
tech("nav_torpedo_1943", "Homing Torpedoes", "naval", 1943, "Torpedoes",
     [{"ships": ["submarine"], "convoy_attack": 15, "sea_attack": 10}], ["nav_torpedo_1939"], desc="Acoustic homing torpedoes (Zaunkönig, Mark 24).")
tech("nav_damage_control_1939", "Damage Control", "naval", 1939, "Ship design",
     [{"ships": SURFACE, "sea_defense": 8}], desc="Damage control parties and compartmentation.")
tech("nav_damage_control_1942", "Improved Damage Control", "naval", 1942, "Ship design",
     [{"ships": SURFACE, "sea_defense": 10}], ["nav_damage_control_1939"], desc="Lessons from Pearl Harbor and Guadalcanal.")
tech("nav_naval_aa_1940", "Naval Anti-Aircraft Guns", "naval", 1940, "Ship design",
     [{"ships": SURFACE, "aa": 15}], ["nav_damage_control_1939"], desc="Bofors 40 mm and Oerlikon 20 mm in large numbers.")
tech("nav_naval_aa_1943", "Proximity-Fuzed Naval AA", "naval", 1943, "Ship design",
     [{"ships": SURFACE, "aa": 25}], ["nav_naval_aa_1940", "elc_proximity_1943"], desc="5-inch guns with VT fuzes.")
tech("nav_replenishment_1941", "Underway Replenishment", "naval", 1941, "Ship design",
     [{"ships": SURFACE + ["submarine"], "range": 15}], ["nav_damage_control_1939"], desc="Fleet oilers refuelling at sea.")
tech("nav_welded_hulls_1940", "Welded Hulls", "naval", 1940, "Shipbuilding",
     [{"naval_build": -10}], desc="Welding instead of riveting.")
tech("nav_prefab_1942", "Prefabricated Ships", "naval", 1942, "Shipbuilding",
     [{"naval_build": -15}], ["nav_welded_hulls_1940"], desc="Liberty-ship methods: ships built in sections.")

# =====================================================================================
# Flyget
# =====================================================================================
chain("ftr_model", "aircraft", "Fighters", [
    (1936, "Fighter 1936", {"air_attack": 10, "speed": 10}, "Monoplane fighters with retractable gear (Bf 109B, Hurricane, I-16)."),
    (1939, "Fighter 1939", {"air_attack": 12, "speed": 8, "air_defense": 8}, "Spitfire I, Bf 109E, A6M Zero."),
    (1941, "Fighter 1941", {"air_attack": 12, "speed": 8, "air_defense": 8}, "Fw 190, Bf 109F, Spitfire V, Yak-1."),
    (1943, "Fighter 1943", {"air_attack": 12, "speed": 8, "range": 30}, "P-51 Mustang with Merlin, La-5, Bf 109G."),
    (1944, "Jet Fighter", {"air_attack": 20, "speed": 40}, "Me 262 and Gloster Meteor."),
    (1947, "Swept-Wing Jet Fighter", {"air_attack": 15, "speed": 15, "air_defense": 10}, "MiG-15 and F-86 Sabre."),
], ["fighter"], kind="air")
# Jetjakten kräver jetmotorn.
for t in T:
    if t["id"] == "ftr_model_1944":
        t["requires"].append("sec_jet_engine_1941")
chain("hf_model", "aircraft", "Heavy fighters", [
    (1938, "Heavy Fighter 1938", {"air_attack": 10, "range": 15}, "Twin-engined fighters (Bf 110)."),
    (1941, "Heavy Fighter 1941", {"air_attack": 10, "soft_attack": 15, "naval_attack": 15}, "Beaufighter, Mosquito, P-38 Lightning."),
    (1944, "Heavy Fighter 1944", {"air_attack": 12, "soft_attack": 12, "speed": 10}, "Late twin-engined fighters (Me 410, Do 335)."),
], ["heavy_fighter"], kind="air")
chain("cas_model", "aircraft", "Dive bombers and ground attack", [
    (1936, "Dive Bomber 1936", {"soft_attack": 10, "hard_attack": 10}, "Ju 87 Stuka, early SBD Dauntless."),
    (1939, "Dive Bomber 1939", {"soft_attack": 10, "hard_attack": 12, "naval_attack": 10}, "Ju 87B/R, Il-2 prototypes."),
    (1942, "Ground Attack 1942", {"soft_attack": 12, "hard_attack": 15, "surface_defense": 15}, "Il-2 Shturmovik: armoured ground attack."),
    (1944, "Ground Attack 1944", {"soft_attack": 12, "hard_attack": 20, "speed": 10}, "Fighter-bombers with rockets (Typhoon, P-47)."),
], ["cas"], kind="air")
chain("tac_model", "aircraft", "Bombers", [
    (1936, "Bomber 1936", {"soft_attack": 10, "speed": 10}, "Monoplane medium bombers (He 111, SB-2, Blenheim)."),
    (1939, "Bomber 1939", {"soft_attack": 10, "strategic_attack": 10, "air_defense": 10}, "Ju 88, Wellington, B-25 prototypes."),
    (1941, "Bomber 1941", {"soft_attack": 12, "range": 15}, "B-25 Mitchell, B-26 Marauder, Pe-2."),
    (1943, "Bomber 1943", {"soft_attack": 12, "speed": 15, "air_defense": 10}, "Mosquito bomber, A-26 Invader."),
    (1945, "Jet Bomber", {"soft_attack": 12, "speed": 40}, "Arado Ar 234, later the Canberra."),
], ["tactical"], kind="air")
for t in T:
    if t["id"] == "tac_model_1945":
        t["requires"].append("sec_jet_engine_1941")
chain("str_model", "aircraft", "Heavy bombers", [
    (1939, "Heavy Bomber 1939", {"strategic_attack": 10, "air_defense": 10}, "Four-engined bombers (B-17, Pe-8)."),
    (1941, "Heavy Bomber 1941", {"strategic_attack": 15, "range": 15}, "Stirling, Halifax, B-24 Liberator."),
    (1942, "Heavy Bomber 1942", {"strategic_attack": 15, "air_defense": 15}, "Avro Lancaster, B-17F/G."),
    (1944, "Very Heavy Bomber", {"strategic_attack": 20, "speed": 15, "range": 20}, "B-29 Superfortress: pressurised, remote-controlled guns."),
], ["strategic"], kind="air", days=160)
chain("nav_bomber_model", "aircraft", "Naval bombers", [
    (1936, "Naval Bomber 1936", {"naval_attack": 10}, "Torpedo bombers (Swordfish, B5N Kate)."),
    (1939, "Naval Bomber 1939", {"naval_attack": 12, "range": 10}, "G4M Betty, Beaufort."),
    (1942, "Naval Bomber 1942", {"naval_attack": 15, "speed": 10}, "TBF Avenger, B6N Jill."),
    (1944, "Naval Bomber 1944", {"naval_attack": 15, "air_defense": 10}, "Late-war strike aircraft with radar."),
], ["naval_bomber"], kind="air")
chain("tra_model", "aircraft", "Transport planes", [
    (1936, "Transport Plane 1936", {"range": 10}, "Ju 52 and DC-2."),
    (1941, "Transport Plane 1941", {"range": 20, "speed": 10, "surface_defense": 10}, "C-47 Skytrain and gliders."),
], ["transport_plane"], kind="air")
ALL_AIR = ["fighter", "heavy_fighter", "cas", "tactical", "strategic", "naval_bomber", "transport_plane"]
BOMBERS = ["cas", "tactical", "strategic", "naval_bomber"]
tech("air_engines_1937", "Aero Engines 1937", "aircraft", 1937, "Engines and airframes",
     [{"air": ALL_AIR, "speed": 6}], desc="Supercharged inline engines (DB 601, Merlin).")
tech("air_engines_1940", "Aero Engines 1940", "aircraft", 1940, "Engines and airframes",
     [{"air": ALL_AIR, "speed": 6}], ["air_engines_1937"], desc="2,000 hp radials (BMW 801, R-2800).")
tech("air_engines_1943", "Aero Engines 1943", "aircraft", 1943, "Engines and airframes",
     [{"air": ALL_AIR, "speed": 6}], ["air_engines_1940"], desc="Two-stage superchargers, water-methanol injection.")
tech("air_self_sealing_1938", "Self-Sealing Fuel Tanks", "aircraft", 1938, "Engines and airframes",
     [{"air": ALL_AIR, "air_defense": 8, "surface_defense": 8}], desc="Rubber-lined tanks and armour for the crew.")
tech("air_drop_tanks_1941", "Drop Tanks", "aircraft", 1941, "Engines and airframes",
     [{"air": ["fighter", "heavy_fighter"], "range": 30}], ["air_self_sealing_1938"], desc="Jettisonable fuel tanks for escort fighters.")
tech("air_cannon_1940", "Aircraft Cannon", "aircraft", 1940, "Weapons",
     [{"air": ["fighter", "heavy_fighter"], "air_attack": 8}], desc="20 mm cannon in fighters (MG FF, Hispano).")
tech("air_rockets_1943", "Air-to-Ground Rockets", "aircraft", 1943, "Weapons",
     [{"air": ["cas", "heavy_fighter"], "hard_attack": 15, "naval_attack": 10}], ["air_cannon_1940"], desc="RP-3 and HVAR rockets.")
tech("air_bombsight_1939", "Bombsights", "aircraft", 1939, "Weapons",
     [{"air": ["tactical", "strategic"], "strategic_attack": 8, "soft_attack": 5}], desc="Gyro-stabilised bombsights (Norden, Lotfe).")
tech("air_bombsight_1943", "Improved Bombsights", "aircraft", 1943, "Weapons",
     [{"air": ["tactical", "strategic"], "strategic_attack": 10}], ["air_bombsight_1939"], desc="Stabilised Automatic Bomb Sight.")
tech("air_aerial_torpedo_1940", "Aerial Torpedoes", "aircraft", 1940, "Weapons",
     [{"air": ["naval_bomber", "tactical"], "naval_attack": 12}], desc="Shallow-water torpedoes (Taranto, Pearl Harbor).")
tech("air_radar_1941", "Airborne Radar", "aircraft", 1941, "Electronics",
     [{"air": ["heavy_fighter", "naval_bomber"], "air_attack": 8, "naval_attack": 10}], ["elc_radar_1937"], desc="AI and ASV radar sets in aircraft.")
tech("air_radar_1943", "Centimetric Airborne Radar", "aircraft", 1943, "Electronics",
     [{"air": ["heavy_fighter", "naval_bomber", "strategic"], "air_attack": 8, "naval_attack": 15, "strategic_attack": 8}],
     ["air_radar_1941", "elc_centimetric_1942"], desc="H2S, ASV Mk III and AI Mk VIII.")

# =====================================================================================
# Industri
# =====================================================================================
tech("ind_assembly_1936", "Assembly-Line Production", "industry", 1936, "Production", [{"industry": 3}], desc="Moving assembly lines in arms factories.")
tech("ind_flow_1938", "Flow Production", "industry", 1938, "Production", [{"industry": 4}], ["ind_assembly_1936"], desc="Continuous flow in aircraft and tank plants.")
tech("ind_mass_1940", "Mass Production", "industry", 1940, "Production", [{"industry": 4}], ["ind_flow_1938"], desc="Willow Run-style mass production.")
tech("ind_rationalisation_1942", "Industrial Rationalisation", "industry", 1942, "Production", [{"industry": 5}], ["ind_mass_1940"], desc="Speer's rationalisation, fewer types in larger runs.")
tech("ind_dispersal_1944", "Dispersed Production", "industry", 1944, "Production", [{"industry": 3}, {"resource_use": -5}], ["ind_rationalisation_1942"], desc="Underground and dispersed factories.")
tech("ind_machine_tools_1937", "Machine Tools", "industry", 1937, "Tooling", [{"build_cost": -4}], desc="Precision machine tools.")
tech("ind_machine_tools_1940", "Improved Machine Tools", "industry", 1940, "Tooling", [{"build_cost": -4}, {"build_time": -5}], ["ind_machine_tools_1937"], desc="Specialised jigs and fixtures.")
tech("ind_machine_tools_1943", "Advanced Machine Tools", "industry", 1943, "Tooling", [{"build_cost": -5}, {"build_time": -5}], ["ind_machine_tools_1940"], desc="Carbide cutting tools.")
tech("ind_standard_parts_1941", "Standardised Parts", "industry", 1941, "Tooling", [{"upgrade_cost": -15}], ["ind_machine_tools_1937"], desc="Interchangeable parts make refits cheaper.")
tech("ind_hydrogenation_1938", "Coal Hydrogenation", "industry", 1938, "Synthetics", [{"synthetic_oil": 2}], desc="Bergius process: oil from coal.")
tech("ind_hydrogenation_1941", "Fischer–Tropsch Synthesis", "industry", 1941, "Synthetics", [{"synthetic_oil": 3}], ["ind_hydrogenation_1938"], desc="Synthetic fuel from coal gas.")
tech("ind_synthetic_rubber_1940", "Synthetic Rubber", "industry", 1940, "Synthetics", [{"synthetic_rare": 1}], desc="Buna rubber.")
tech("ind_synthetic_1943", "Synthetic Materials", "industry", 1943, "Synthetics", [{"synthetic_rare": 1}, {"resource_use": -3}], ["ind_synthetic_rubber_1940"], desc="Plastics and substitutes.")
tech("ind_light_alloys_1937", "Light Alloys", "industry", 1937, "Materials", [{"resource_use": -4}], desc="Aluminium alloys for aircraft and engines.")
tech("ind_steel_1939", "Steel Refining", "industry", 1939, "Materials", [{"resource_use": -4}], ["ind_light_alloys_1937"], desc="Electric arc furnaces and alloy steels.")
tech("ind_scrap_1941", "Scrap Recovery", "industry", 1941, "Materials", [{"resource_use": -5}], ["ind_steel_1939"], desc="Recycling and scrap drives.")
tech("ind_substitutes_1943", "Substitute Materials", "industry", 1943, "Materials", [{"resource_use": -5}], ["ind_scrap_1941"], desc="Economy alloys and Ersatz materials.")
tech("ind_logistics_1938", "Military Logistics", "industry", 1938, "Logistics", [{"units": "all", "supply": -5}], desc="Supply depots and railheads planned for war.")
tech("ind_motor_transport_1940", "Motor Transport Columns", "industry", 1940, "Logistics", [{"units": "all", "supply": -5}], ["ind_logistics_1938"], desc="Lorried supply columns (Red Ball Express).")
tech("ind_jerrycan_1941", "Fuel Logistics", "industry", 1941, "Logistics", [{"units": "all", "oil": -8}], ["ind_motor_transport_1940"], desc="Jerrycans, pipelines and fuel depots (PLUTO).")
tech("ind_standardised_supply_1942", "Standardised Supply", "industry", 1942, "Logistics", [{"units": "all", "supply": -7}, {"reinforce": -8}], ["ind_motor_transport_1940"], desc="Standard rations, calibres and spare parts.")
tech("ind_medicine_1938", "Military Medicine", "industry", 1938, "Medicine", [{"manpower": 4}, {"reinforce": -6}], desc="Field hospitals and evacuation chains.")
tech("ind_blood_1940", "Blood Plasma", "industry", 1940, "Medicine", [{"reinforce": -8}], ["ind_medicine_1938"], desc="Dried plasma and blood banks.")
tech("ind_penicillin_1943", "Penicillin", "industry", 1943, "Medicine", [{"manpower": 5}, {"reinforce": -10}], ["ind_blood_1940"], desc="Mass-produced penicillin from 1943–44.")
tech("ind_agriculture_1937", "Agricultural Mechanisation", "industry", 1937, "Manpower", [{"manpower": 5}], desc="Tractors free farm labour for the army.")
tech("ind_women_1941", "Women in Industry", "industry", 1941, "Manpower", [{"manpower": 8}], ["ind_agriculture_1937"], desc="Labour mobilisation of women.")

# =====================================================================================
# Elektronik
# =====================================================================================
tech("elc_radio_1936", "Military Radio", "electronics", 1936, "Communications", [{"units": "all", "org": 2}], desc="Portable radios for battalions.")
tech("elc_vhf_1939", "VHF Radio", "electronics", 1939, "Communications", [{"units": "all", "org": 2}, {"air": ALL_AIR, "air_attack": 4}], ["elc_radio_1936"], desc="Clear voice radio for aircraft and tanks.")
tech("elc_walkie_1942", "Hand-Held Radios", "electronics", 1942, "Communications", [{"units": "all", "org": 3}], ["elc_vhf_1939"], desc="SCR-536 handie-talkie at company level.")
tech("elc_radar_1937", "Radar", "electronics", 1937, "Radar", [{"radar_effect": 15}], desc="Early-warning radar (Chain Home, Freya).")
tech("elc_gci_1940", "Ground-Controlled Interception", "electronics", 1940, "Radar", [{"radar_effect": 20}, {"air_mission": "intercept", "value": 10}], ["elc_radar_1937"], desc="The Dowding system and plan-position displays.")
tech("elc_magnetron_1940", "Cavity Magnetron", "electronics", 1940, "Radar", [{"radar_effect": 10}], ["elc_radar_1937"], desc="Randall and Boot, February 1940: kilowatt microwave power.")
tech("elc_centimetric_1942", "Centimetric Radar", "electronics", 1942, "Radar", [{"radar_effect": 20}, {"ships": SURFACE, "detection": 20}], ["elc_magnetron_1940"], desc="Microwave radar in ships and aircraft (Type 271, SG).")
tech("elc_hfdf_1941", "HF/DF", "electronics", 1941, "Radar", [{"convoy_defense": 15}], ["elc_radar_1937"], desc="'Huff-Duff' direction finding against U-boat radio traffic.")
tech("elc_proximity_1943", "Proximity Fuze", "electronics", 1943, "Fuzes and computing", [{"aa_effect": 25}, {"brigades": ["artillery"], "soft_attack": 8}], ["elc_magnetron_1940"], desc="VT fuze, first used in January 1943.")
tech("elc_navigation_1942", "Radio Navigation", "electronics", 1942, "Navigation", [{"air": ["strategic", "tactical"], "strategic_attack": 12}], ["elc_vhf_1939"], desc="Gee, Oboe and Knickebein beams.")
tech("elc_jamming_1943", "Radar Countermeasures", "electronics", 1943, "Navigation", [{"air": ["strategic", "tactical"], "air_defense": 10}], ["elc_navigation_1942"], desc="Window (chaff) and jammers.")
tech("elc_encryption_1937", "Cipher Machines", "electronics", 1937, "Cryptography", [{"encryption": 1}, {"units": "all", "org": 1}], desc="Rotor cipher machines (Enigma, Typex, SIGABA).")
tech("elc_codebreaking_1940", "Codebreaking", "electronics", 1940, "Cryptography", [{"decryption": 1}, {"convoy_defense": 10}, {"units": "all", "defense": 2}], ["elc_encryption_1937"], desc="Bletchley Park and Ultra; Magic in the Pacific.")
tech("elc_computing_1944", "Electronic Computing", "electronics", 1944, "Fuzes and computing", [{"decryption": 1}, {"research": 10}], ["elc_codebreaking_1940"], desc="Colossus (1944) and ENIAC (1945).")
tech("elc_fire_control_1944", "Analogue Fire Control", "electronics", 1944, "Fuzes and computing", [{"aa_effect": 15}, {"ships": SURFACE, "sea_attack": 5}], ["elc_proximity_1943"], desc="M9 gun director and radar-linked predictors.")
tech("elc_transistor_1947", "Transistor", "electronics", 1947, "Fuzes and computing", [{"research": 10}], ["elc_computing_1944"], desc="Bell Labs, December 1947.")

# =====================================================================================
# Landdoktriner: fyra skolor som utesluter varandra
# =====================================================================================
MOBILE = ["light_armor", "armor", "heavy_armor", "motorized", "mechanized"]
INF = ["infantry", "mountain", "militia", "garrison", "paratrooper"]
LAND = "land_doctrine"
tech("ldoc_staff_1936", "General Staff", LAND, 1936, "Common", [{"units": "all", "org": 3}], desc="Professional staff work and war games.")
tech("ldoc_infantry_1937", "Infantry Warfare", LAND, 1937, "Common", [{"units": INF, "defense": 4, "soft_attack": 3}], ["ldoc_staff_1936"], desc="Fire and movement at section level.")
tech("ldoc_logistics_1940", "Operational Logistics", LAND, 1940, "Common", [{"units": "all", "supply": -4}], ["ldoc_staff_1936"], desc="Supply planned with the operation.")
tech("ldoc_night_1942", "Night Operations", LAND, 1942, "Common", [{"units": "all", "soft_attack": 3}], ["ldoc_infantry_1937"], desc="Attacks and infiltration at night.")
tech("ldoc_urban_1943", "Urban Warfare", LAND, 1943, "Common", [{"units": INF, "defense": 5}], ["ldoc_night_1942"], desc="Lessons of Stalingrad.")
tech("ldoc_amphibious_1942", "Amphibious Warfare", LAND, 1942, "Common", [{"landing": 20}, {"landing_craft": 2}], ["ldoc_infantry_1937"], desc="Landing doctrine and specialised landing craft.")

SCHOOLS = {
    "Mobile Warfare": ("mob", [
        (1936, "Mobile Warfare", [{"units": MOBILE, "speed": 5, "org": 3}], "Tanks and motorised troops concentrated for deep penetration."),
        (1938, "Schwerpunkt", [{"units": MOBILE, "soft_attack": 5, "hard_attack": 5}], "Concentration at the decisive point."),
        (1939, "Blitzkrieg", [{"units": MOBILE, "soft_attack": 6, "hard_attack": 6, "org": 3}], "Armour, aircraft and radio in one tempo."),
        (1941, "Kampfgruppe", [{"units": MOBILE + ["infantry"], "org": 4, "defense": 4}], "Ad hoc combined-arms battle groups."),
        (1943, "Elastic Defence", [{"units": MOBILE + INF, "defense": 6}], "Mobile reserves for counter-attacks."),
        (1945, "Mobile Defence", [{"units": MOBILE, "org": 5, "soft_attack": 5}], "Post-war manoeuvre doctrine."),
    ]),
    "Superior Firepower": ("fire", [
        (1936, "Superior Firepower", [{"units": INF + ["motorized", "mechanized"], "soft_attack": 5}, {"brigades": ["artillery"], "soft_attack": 5}], "Let the guns do the work: lavish ammunition and artillery."),
        (1938, "Fire Support Teams", [{"brigades": ["artillery", "sp_artillery", "rocket_artillery"], "soft_attack": 10}], "Forward observers at company level."),
        (1939, "Combined Arms", [{"units": "all", "soft_attack": 4, "hard_attack": 4}], "Infantry, tanks and guns working together."),
        (1941, "Time on Target", [{"brigades": ["artillery", "rocket_artillery", "sp_artillery"], "soft_attack": 12}], "All guns' shells landing at once."),
        (1943, "Mechanised Firepower", [{"units": MOBILE, "soft_attack": 5, "defense": 5}], "Firepower over manoeuvre."),
        (1945, "Air–Land Co-operation", [{"units": "all", "soft_attack": 5}, {"air_mission": "ground_support", "value": 15}], "Cab-rank close air support and artillery."),
    ]),
    "Mass Assault": ("mass", [
        (1936, "Mass Assault", [{"units": INF + ["cavalry"], "morale": 8}, {"manpower": 5}], "Numbers decide: large conscript armies."),
        (1938, "Deep Battle", [{"units": "all", "soft_attack": 4}, {"units": MOBILE, "speed": 3}], "Simultaneous blows through the whole depth (Tukhachevsky)."),
        (1939, "Human Wave", [{"units": INF, "soft_attack": 6, "org": 3}], "Massed infantry attacks."),
        (1941, "People's War", [{"manpower": 8}, {"reinforce": -10}], "Total mobilisation and rapid replacement."),
        (1943, "Breakthrough Operations", [{"units": "all", "soft_attack": 5}, {"brigades": ["artillery", "rocket_artillery"], "soft_attack": 10}], "Massed artillery and tank armies (Bagration)."),
        (1945, "Deep Operations", [{"units": MOBILE, "org": 5, "speed": 5}], "Operational manoeuvre groups."),
    ]),
    "Grand Battle Plan": ("plan", [
        (1936, "Grand Battle Plan", [{"units": INF, "defense": 6}], "The methodical battle: planning, fortification, controlled advance."),
        (1938, "Defence in Depth", [{"units": INF, "defense": 6, "toughness": 4}], "Several lines of resistance."),
        (1939, "Methodical Battle", [{"units": "all", "org": 4}], "Rehearsed and fully supported attacks."),
        (1941, "Trench Warfare Revisited", [{"units": INF, "defense": 8}], "Fortified fronts and strongpoints."),
        (1943, "Prepared Offensive", [{"units": "all", "soft_attack": 5, "org": 3}], "Set-piece offensives with overwhelming preparation."),
        (1945, "Integrated Defence", [{"units": "all", "defense": 6}], "Post-war positional defence."),
    ]),
}
for school, (key, steps) in SCHOOLS.items():
    prev = None
    for year, name, eff, desc in steps:
        id = f"ldoc_{key}_{year}"
        tech(id, name, LAND, year, school, eff, [prev] if prev else ["ldoc_staff_1936"], exclusive="land_school" if not prev else None, desc=desc)
        prev = id

# =====================================================================================
# Sjödoktriner: tre skolor
# =====================================================================================
NAV = "naval_doctrine"
tech("ndoc_fleet_1936", "Fleet Staff", NAV, 1936, "Common", [{"ships": SURFACE, "sea_attack": 3, "detection": 5}], desc="Fleet exercises and staff work.")
tech("ndoc_convoy_1939", "Convoy System", NAV, 1939, "Common", [{"convoy_defense": 15}], ["ndoc_fleet_1936"], desc="Merchant ships sailing in escorted convoys.")
tech("ndoc_escort_groups_1941", "Escort Groups", NAV, 1941, "Common", [{"convoy_defense": 15}, {"ships": ESCORTS, "sub_attack": 8}], ["ndoc_convoy_1939"], desc="Trained support groups hunting U-boats (Walker).")
tech("ndoc_air_cover_1943", "Convoy Air Cover", NAV, 1943, "Common", [{"convoy_defense": 15}], ["ndoc_escort_groups_1941"], desc="Escort carriers and very-long-range aircraft close the air gap.")
tech("ndoc_night_1940", "Night Fighting", NAV, 1940, "Common", [{"ships": SURFACE, "sea_attack": 6}], ["ndoc_fleet_1936"], desc="Searchlights, star shells and later radar.")
tech("ndoc_amphibious_1943", "Amphibious Assault", NAV, 1943, "Common", [{"landing": 20}, {"landing_craft": 3}], ["ndoc_fleet_1936"], desc="Landing ships, beachmasters and naval gunfire support.")
NSCHOOLS = {
    "Battleship Fleet": ("bb", [
        (1936, "Battleship Fleet", [{"ships": ["battleship", "battlecruiser"], "sea_attack": 8, "sea_defense": 5}], "The decisive battle between battle lines (Kantai Kessen, Jutland lessons)."),
        (1938, "Battle Line", [{"ships": ["battleship", "battlecruiser", "heavy_cruiser"], "sea_attack": 8}], "Concentrated gunfire of the line."),
        (1939, "Cruiser Warfare", [{"ships": ["heavy_cruiser", "light_cruiser"], "sea_attack": 8, "convoy_attack": 10}], "Cruisers hunting raiders and trade."),
        (1941, "Surface Action Groups", [{"ships": SURFACE, "sea_defense": 6}], "Balanced task groups around capital ships."),
        (1943, "Fleet Air Defence", [{"ships": ["battleship", "battlecruiser"], "aa": 20}], "Battleships as anti-aircraft escorts."),
        (1945, "Shore Bombardment Doctrine", [{"ships": ["battleship", "heavy_cruiser"], "shore": 25}], "Big guns supporting landings."),
    ]),
    "Carrier Fleet": ("cv", [
        (1936, "Carrier Fleet", [{"ships": ["carrier"], "sea_attack": 10}], "Aircraft are the main striking arm of the fleet."),
        (1938, "Carrier Strike", [{"ships": ["carrier"], "sea_attack": 12}], "Massed air strikes from several carriers."),
        (1939, "Carrier Task Force", [{"ships": ["carrier"], "sea_defense": 10}, {"ships": ESCORTS, "aa": 10}], "Carriers escorted by cruisers and destroyers (Kido Butai)."),
        (1941, "Fast Carrier Groups", [{"ships": ["carrier"], "sea_attack": 12, "speed": 5}], "Independent fast carrier task groups."),
        (1943, "Combat Air Patrol", [{"ships": ["carrier"], "aa": 25}], "Radar-directed fighter cover over the fleet."),
        (1945, "Carrier Supremacy", [{"ships": ["carrier"], "sea_attack": 15}, {"air_mission": "naval_strike", "value": 10}], "Task Force 58."),
    ]),
    "Submarine Warfare": ("ss", [
        (1936, "Submarine Warfare", [{"ships": ["submarine"], "convoy_attack": 10}], "Trade war with submarines (guerre de course)."),
        (1938, "Commerce Raiding", [{"ships": ["submarine"], "convoy_attack": 12, "range": 10}], "Submarines against merchant shipping far from home."),
        (1939, "Wolfpacks", [{"ships": ["submarine"], "convoy_attack": 15, "sea_attack": 10}], "Rudeltaktik: coordinated attacks on convoys (Dönitz)."),
        (1941, "Milk Cows", [{"ships": ["submarine"], "range": 25}], "Supply submarines extend patrols."),
        (1943, "Submerged Attack", [{"ships": ["submarine"], "visibility": -15, "sea_defense": 10}], "Attacks from depth with homing torpedoes."),
        (1945, "Undersea Warfare", [{"ships": ["submarine"], "convoy_attack": 15, "visibility": -15}], "Fast submarines and modern tactics."),
    ]),
}
for school, (key, steps) in NSCHOOLS.items():
    prev = None
    for year, name, eff, desc in steps:
        id = f"ndoc_{key}_{year}"
        tech(id, name, NAV, year, school, eff, [prev] if prev else ["ndoc_fleet_1936"], exclusive="naval_school" if not prev else None, desc=desc)
        prev = id

# =====================================================================================
# Luftdoktriner: som HoI2 (hoi2.paradoxwikis.com/Air_Doctrine_Tech_Tree)
# =====================================================================================
AIRD = "air_doctrine"
FTR = ["fighter", "heavy_fighter"]
tech("adoc_superiority_1936", "Air Superiority Doctrine", AIRD, 1936, "Air superiority", [{"air": FTR, "org": 3}, {"air_mission": "air_superiority", "value": 10}], desc="Win the air first.")
tech("adoc_flying_circus_1936", "Flying Circus", AIRD, 1936, "Air superiority", [{"air": FTR, "air_attack": 5}], ["adoc_superiority_1936"], desc="Concentrated fighter formations.")
tech("adoc_force_substitution_1936", "Force Substitution", AIRD, 1936, "Air superiority", [{"air": ALL_AIR, "org": 2}], ["adoc_superiority_1936"], desc="Rotating units to keep strength up.")
both = ["adoc_flying_circus_1936", "adoc_force_substitution_1936"]
# Slagfältets förstörelse (markstöd)
tech("adoc_battlefield_1936", "Battlefield Destruction", AIRD, 1936, "Battlefield destruction", [{"air_mission": "ground_support", "value": 10}], both, desc="Aircraft as flying artillery.")
tech("adoc_dive_bombing_1937", "Dive Bombing", AIRD, 1937, "Battlefield destruction", [{"air": ["cas"], "soft_attack": 6, "hard_attack": 6}], ["adoc_battlefield_1936"], desc="Precision attack in a steep dive.")
tech("adoc_direct_support_1938", "Direct Ground Support", AIRD, 1938, "Battlefield destruction", [{"air_mission": "ground_support", "value": 10}], ["adoc_battlefield_1936"], desc="Air liaison officers with the forward troops.")
tech("adoc_bomber_veteran_1938", "Bomber Veteran Initiative", AIRD, 1938, "Battlefield destruction", [{"air": BOMBERS, "org": 3}], ["adoc_battlefield_1936"], desc="Experienced crews lead formations.")
tech("adoc_night_strikes_1939", "Night Strikes", AIRD, 1939, "Battlefield destruction", [{"air": ["cas", "tactical"], "surface_defense": 8}], ["adoc_dive_bombing_1937", "adoc_direct_support_1938", "adoc_bomber_veteran_1938"], desc="Harassing attacks at night.")
tech("adoc_combat_unit_1941", "Combat Unit Destruction", AIRD, 1941, "Battlefield destruction", [{"air_mission": "ground_support", "value": 10}], ["adoc_night_strikes_1939"], desc="Hunting armour and artillery.")
tech("adoc_hunt_destroy_1941", "Hunt and Destroy Groups", AIRD, 1941, "Battlefield destruction", [{"air": ["cas"], "hard_attack": 10}], ["adoc_combat_unit_1941"], desc="Tank-busting squadrons (Rudel, Il-2 regiments).")
tech("adoc_low_echelon_1942", "Low Echelon CAS", AIRD, 1942, "Battlefield destruction", [{"air": ["cas"], "surface_defense": 10}], ["adoc_combat_unit_1941"], desc="Low-level attacks under the flak.")
# Operativ förstörelse (förbindelser)
tech("adoc_operational_1937", "Operational Destruction", AIRD, 1937, "Operational destruction", [{"air_mission": "interdiction", "value": 10}], both, desc="Strike behind the front.")
tech("adoc_interdiction_1938", "Battlefield Interdiction", AIRD, 1938, "Operational destruction", [{"air_mission": "interdiction", "value": 10}], ["adoc_operational_1937"], desc="Isolate the battlefield.")
tech("adoc_strafing_1938", "Strafing", AIRD, 1938, "Operational destruction", [{"air": ["fighter", "heavy_fighter", "cas"], "soft_attack": 8}], ["adoc_operational_1937"], desc="Gun attacks on columns.")
tech("adoc_logistical_strike_1938", "Logistical Strike", AIRD, 1938, "Operational destruction", [{"air_mission": "interdiction", "value": 10}], ["adoc_operational_1937"], desc="Rail and road targets.")
tech("adoc_night_strafing_1939", "Night Strafing", AIRD, 1939, "Operational destruction", [{"air": ["tactical", "heavy_fighter"], "surface_defense": 8}], ["adoc_interdiction_1938", "adoc_strafing_1938", "adoc_logistical_strike_1938"], desc="Intruder missions at night.")
tech("adoc_infrastructure_1941", "Infrastructure Destruction", AIRD, 1941, "Operational destruction", [{"air_mission": "interdiction", "value": 15}], ["adoc_night_strafing_1939"], desc="Bridges, marshalling yards and depots.")
tech("adoc_airbase_attack_1942", "Airfield Attack", AIRD, 1942, "Operational destruction", [{"air_mission": "airbase_strike", "value": 20}], ["adoc_infrastructure_1941"], desc="Destroying the enemy air force on the ground.")
tech("adoc_keypoint_1943", "Keypoint Bombardment", AIRD, 1943, "Operational destruction", [{"air_mission": "interdiction", "value": 10}], ["adoc_infrastructure_1941"], desc="Transportation plan before Overlord.")
# Strategisk förstörelse
tech("adoc_strategic_1937", "Strategic Destruction", AIRD, 1937, "Strategic destruction", [{"air_mission": "strategic_bombing", "value": 10}], both, desc="Bombing the enemy's war economy (Douhet).")
tech("adoc_escort_box_1938", "Escort Box System", AIRD, 1938, "Strategic destruction", [{"air": ["strategic"], "air_defense": 10}], ["adoc_strategic_1937"], desc="Mutual fire support in bomber boxes.")
tech("adoc_combat_groups_1939", "Combat-Bombardment Groups", AIRD, 1939, "Strategic destruction", [{"air_mission": "strategic_bombing", "value": 10}], ["adoc_strategic_1937"], desc="Self-defending bomber groups.")
tech("adoc_dead_reckoning_1939", "Dead Reckoning Bombardment", AIRD, 1939, "Strategic destruction", [{"air": ["strategic", "tactical"], "strategic_attack": 5}], ["adoc_strategic_1937"], desc="Navigation over long distances.")
tech("adoc_night_bombardment_1939", "Night Bombardment", AIRD, 1939, "Strategic destruction", [{"air": ["strategic"], "air_defense": 10}], ["adoc_escort_box_1938", "adoc_combat_groups_1939", "adoc_dead_reckoning_1939"], desc="Bomber Command goes over to night bombing.")
tech("adoc_mass_destruction_1942", "Mass Destruction", AIRD, 1942, "Strategic destruction", [{"air_mission": "strategic_bombing", "value": 15}], ["adoc_night_bombardment_1939"], desc="Thousand-bomber raids.")
tech("adoc_escort_relay_1942", "Escort Relay System", AIRD, 1942, "Strategic destruction", [{"air_mission": "escort", "value": 15}], ["adoc_mass_destruction_1942"], desc="Fighter escorts taking over in relays.")
tech("adoc_carpet_1942", "Carpet Bombing", AIRD, 1942, "Strategic destruction", [{"air": ["strategic"], "strategic_attack": 10}], ["adoc_mass_destruction_1942"], desc="Area bombing.")
tech("adoc_armada_1943", "Flying Armada", AIRD, 1943, "Strategic destruction", [{"air_mission": "strategic_bombing", "value": 10}], ["adoc_carpet_1942"], desc="Combined bomber offensive day and night.")
# Jaktdoktrinerna: First Strike eller Perimeter Defence (utesluter varandra)
tech("adoc_first_strike_1939", "First Strike Doctrine", AIRD, 1939, "First strike", [{"air": FTR, "air_attack": 5}, {"air_mission": "air_superiority", "value": 10}], ["adoc_superiority_1936"], exclusive="fighter_school", desc="Offensive fighter sweeps over enemy territory.")
tech("adoc_dispersed_1939", "Dispersed Fighting", AIRD, 1939, "First strike", [{"air": FTR, "org": 3}], ["adoc_first_strike_1939"], desc="Loose pairs and fours (the finger-four).")
tech("adoc_frontal_1939", "Frontal Missions", AIRD, 1939, "First strike", [{"air_mission": "air_superiority", "value": 10}], ["adoc_first_strike_1939"], desc="Free hunts ahead of the front.")
tech("adoc_fighter_veteran_1939", "Fighter Veteran Initiative", AIRD, 1939, "First strike", [{"air": FTR, "air_attack": 5}], ["adoc_first_strike_1939"], desc="Experienced leaders and Experten.")
tech("adoc_offensive_box_1942", "Offensive Fighter Box", AIRD, 1942, "First strike", [{"air": FTR, "air_attack": 6, "air_defense": 4}], ["adoc_dispersed_1939", "adoc_frontal_1939", "adoc_fighter_veteran_1939"], desc="Large fighter formations on the offensive.")
tech("adoc_fighter_ace_1943", "Fighter Ace Initiative", AIRD, 1943, "First strike", [{"air": FTR, "air_attack": 8}], ["adoc_offensive_box_1942"], desc="Aces leading the fighter arm.")
tech("adoc_perimeter_1939", "Perimeter Defence Doctrine", AIRD, 1939, "Perimeter defence", [{"air_mission": "intercept", "value": 15}], ["adoc_superiority_1936"], exclusive="fighter_school", desc="Fighters defending one's own airspace.")
tech("adoc_formation_1939", "Formation Fighting", AIRD, 1939, "Perimeter defence", [{"air": FTR, "air_defense": 6}], ["adoc_perimeter_1939"], desc="Tight defensive formations.")
tech("adoc_home_defence_1940", "Home Defence", AIRD, 1940, "Perimeter defence", [{"air_mission": "intercept", "value": 10}, {"radar_effect": 10}], ["adoc_perimeter_1939"], desc="Sector stations and fighter control.")
tech("adoc_recon_1940", "Recon Skirmisher", AIRD, 1940, "Perimeter defence", [{"radar_effect": 10}], ["adoc_perimeter_1939"], desc="Observer Corps and reconnaissance.")
tech("adoc_defensive_box_1942", "Defensive Fighter Box", AIRD, 1942, "Perimeter defence", [{"air": FTR, "air_defense": 8, "air_attack": 4}], ["adoc_formation_1939", "adoc_home_defence_1940", "adoc_recon_1940"], desc="Big Wing and massed interceptions.")
tech("adoc_filter_room_1943", "Filter Room System", AIRD, 1943, "Perimeter defence", [{"air_mission": "intercept", "value": 15}], ["adoc_defensive_box_1942"], desc="Fusing radar and observer reports into one air picture.")
# Övrigt
tech("adoc_naval_air_1938", "Naval Aviation", AIRD, 1938, "Naval air", [{"air_mission": "naval_strike", "value": 10}], ["adoc_superiority_1936"], desc="Land-based aircraft against shipping.")
tech("adoc_maritime_patrol_1941", "Maritime Patrol", AIRD, 1941, "Naval air", [{"convoy_defense": 10}], ["adoc_naval_air_1938"], desc="Coastal Command patrols and Leigh Lights.")
tech("adoc_airborne_1940", "Airborne Assault", AIRD, 1940, "Naval air", [{"units": ["paratrooper"], "org": 5}], ["adoc_superiority_1936", "para_model_1938"], desc="Eben-Emael and Crete: drops ahead of the army.")

# =====================================================================================
# Hemliga vapen
# =====================================================================================
SEC = "secret"
tech("sec_rocket_research_1938", "Rocket Research", SEC, 1938, "Rockets", [{"research": 2}], desc="Peenemünde and the liquid-fuel rocket.")
tech("sec_v1_1943", "Flying Bombs", SEC, 1943, "Rockets", [{"air_mission": "strategic_bombing", "value": 5}], ["sec_rocket_research_1938"], desc="The V-1 pulse-jet cruise missile.")
tech("sec_v2_1944", "Ballistic Missiles", SEC, 1944, "Rockets", [{"air_mission": "strategic_bombing", "value": 5}], ["sec_v1_1943"], desc="The V-2, first used in September 1944.")
tech("sec_guided_1943", "Guided Weapons", SEC, 1943, "Rockets", [{"air_mission": "naval_strike", "value": 15}], ["sec_rocket_research_1938", "elc_vhf_1939"], desc="Fritz X and Hs 293 radio-guided bombs.")
tech("sec_sam_1945", "Surface-to-Air Missiles", SEC, 1945, "Rockets", [{"aa_effect": 20}], ["sec_guided_1943"], desc="Wasserfall and Nike prototypes.")
tech("sec_jet_engine_1941", "Jet Engines", SEC, 1941, "Jet propulsion", [{"research": 1}], ["air_engines_1937"], desc="Whittle and von Ohain; the He 178 flew in August 1939.")
tech("sec_axial_jet_1944", "Axial-Flow Jets", SEC, 1944, "Jet propulsion", [{"air": ["fighter", "tactical"], "speed": 10}], ["sec_jet_engine_1941"], desc="Jumo 004 and later engines.")
tech("sec_helicopter_1944", "Helicopters", SEC, 1944, "Jet propulsion", [{"reinforce": -3}], ["air_engines_1940"], desc="Sikorsky R-4: rescue and liaison.")
tech("sec_nuclear_1940", "Nuclear Physics", SEC, 1940, "Nuclear", [{"research": 2}], desc="Fission discovered (Hahn and Strassmann, December 1938).")
tech("sec_reactor_1942", "Nuclear Reactor", SEC, 1942, "Nuclear", [{"research": 2}], ["sec_nuclear_1940"], desc="Chicago Pile-1, December 1942.")
tech("sec_isotope_1943", "Isotope Separation", SEC, 1943, "Nuclear", [{"research": 1}], ["sec_reactor_1942"], desc="Oak Ridge and Hanford.")
tech("sec_atomic_bomb_1945", "Atomic Bomb", SEC, 1945, "Nuclear", [{"air_mission": "strategic_bombing", "value": 25}], ["sec_isotope_1943"], days=400, desc="Trinity, July 1945. (No separate weapon yet: boosts strategic bombing.)")


# =====================================================================================
# Utökning efter HoI2:s teknikträd (hoi2.paradoxwikis.com, 2026-12-14): fler grenar och
# fler steg, så att man inte hinner med allt och måste prioritera.
# =====================================================================================
BY_ID = {t["id"]: t for t in T}


def patch(id, line=None, req=()):
    """Ändrar en befintlig teknik: ny gren och/eller fler krav."""
    t = BY_ID[id]
    if line:
        t["line"] = line
    for q in req:
        t.setdefault("requires", [])
        if q not in t["requires"]:
            t["requires"].append(q)


def add(id, name, area, year, line, effects, req=(), **kw):
    tech(id, name, area, year, line, effects, req, **kw)
    BY_ID[id] = T[-1]


INF_ALL = ["infantry", "mountain", "militia", "garrison", "paratrooper"]
LINE_INF = ["infantry", "mountain", "paratrooper"]

# --- Infanteri: kavalleri, landstigningstrupper, underhåll, infanterivapen -------------------
add("cav_semimot_1938", "Semi-Motorized Cavalry", "infantry", 1938, "Cavalry",
    [{"units": ["cavalry"], "speed": 5, "soft_attack": 4}], ["cav_model_1936"], desc="Cavalry with lorried artillery and support echelons.")
add("cav_armored_1945", "Armoured Cavalry", "infantry", 1945, "Cavalry",
    [{"units": ["cavalry"], "soft_attack": 10, "defense": 10, "speed": 10}], ["cav_model_1942", "mech_model_1943"],
    desc="Cavalry regiments converted to armoured cars and halftracks.")
add("inf_marines_1937", "Naval Infantry", "infantry", 1937, "Marines and landings", [{"landing": 8}, {"landing_craft": 1}], ["inf_model_1936"],
    desc="Marine corps trained for opposed landings (USMC, Rikusentai).")
add("inf_marines_1939", "Amphibious Tractors", "infantry", 1939, "Marines and landings", [{"landing": 8}, {"landing_craft": 1}], ["inf_marines_1937"],
    desc="Tracked landing vehicles that cross reefs (LVT 'Alligator').")
add("inf_marines_1941", "Amphibious Assault Training", "infantry", 1941, "Marines and landings",
    [{"landing": 8}, {"landing_craft": 1}, {"units": ["infantry"], "defense": 2}], ["inf_marines_1939"], desc="Combined training of landing teams, shore parties and beachmasters.")
add("inf_marines_1944", "Amphibious Trucks", "infantry", 1944, "Marines and landings", [{"landing": 12}, {"landing_craft": 3}], ["inf_marines_1941"],
    desc="DUKW and armoured amphtracs (LVT(A)) for the beach and beyond.")
add("inf_supply_1936", "Rear Area Supply Dumps", "infantry", 1936, "Supply services", [{"units": "all", "supply": -3}],
    desc="Planned depots behind the front.")
add("inf_supply_1940", "Deep Logistic Organization", "infantry", 1940, "Supply services", [{"units": "all", "supply": -4}], ["inf_supply_1936"],
    desc="Supply priorities set by the operation, not by the depot.")
add("inf_supply_1942", "Frontline Supply Service", "infantry", 1942, "Supply services", [{"units": "all", "supply": -4, "org": 2}], ["inf_supply_1940"],
    desc="Supply companies down to regiment level.")
add("inf_repair_1937", "Rear Area Vehicle Repair", "infantry", 1937, "Supply services", [{"reinforce": -4}], ["inf_supply_1936"],
    desc="Repair shops for lorries and guns behind the front.")
add("inf_repair_1941", "Deep Vehicle Repair Organization", "infantry", 1941, "Supply services", [{"reinforce": -4}], ["inf_repair_1937", "inf_supply_1940"],
    desc="Mobile workshops following the armies.")
add("inf_repair_1943", "Frontline Vehicle Repair", "infantry", 1943, "Supply services", [{"reinforce": -5}], ["inf_repair_1941", "inf_supply_1942"],
    desc="Recovery and repair teams at the front.")
add("inf_mortars_1938", "Heavy Mortars", "infantry", 1938, "Infantry weapons", [{"units": LINE_INF, "soft_attack": 4}], ["inf_model_1936"],
    desc="81–120 mm mortars at battalion and regiment.")
add("inf_at_rifles_1939", "Anti-Tank Rifles", "infantry", 1939, "Infantry weapons", [{"units": LINE_INF, "hard_attack": 8}], ["inf_mortars_1938"],
    desc="Boys, PTRD and Panzerbüchse: a stopgap against light tanks.")
add("inf_rifle_grenades_1941", "Rifle Grenades", "infantry", 1941, "Infantry weapons", [{"units": LINE_INF, "soft_attack": 3, "hard_attack": 5}], ["inf_at_rifles_1939"],
    desc="Hollow-charge grenades fired from the rifle.")
add("inf_mines_1942", "Mine Warfare", "infantry", 1942, "Infantry weapons", [{"units": INF_ALL, "defense": 5}], ["inf_at_rifles_1939"],
    desc="Minefields by the hundred thousand (El Alamein, Kursk).")

# --- Pansar: pansarbilar, pansarvärnskanonvagnar, supertunga -------------------------------
add("arm_ac_1937", "Armoured Cars", "armor", 1937, "Armoured cars", [{"units": ["cavalry", "motorized"], "soft_attack": 4, "speed": 3}],
    desc="Reconnaissance armoured cars (Sd.Kfz. 222, BA-10).")
add("arm_ac_1941", "Improved Armoured Cars", "armor", 1941, "Armoured cars", [{"units": ["cavalry", "motorized", "mechanized"], "soft_attack": 4, "defense": 3}], ["arm_ac_1937"],
    desc="Eight-wheeled armoured cars with cannon.")
add("arm_ac_1944", "Heavy Armoured Cars", "armor", 1944, "Armoured cars", [{"units": ["cavalry", "motorized", "mechanized"], "soft_attack": 4, "hard_attack": 6}], ["arm_ac_1941"],
    desc="Puma and Staghound: armoured cars with tank guns.")
add("arm_td_1940", "Tank Destroyers", "armor", 1940, "Tank destroyers", [{"brigades": ["anti_tank"], "hard_attack": 10}], ["arm_light_1938", "art_at_1940"],
    desc="Anti-tank guns on tank chassis (Panzerjäger I, Marder).")
add("arm_td_1942", "Turreted Tank Destroyers", "armor", 1942, "Tank destroyers", [{"brigades": ["anti_tank"], "hard_attack": 10, "defense": 5}], ["arm_td_1940"],
    desc="M10 Wolverine and the US tank-destroyer doctrine.")
add("arm_td_1944", "Heavy Tank Destroyers", "armor", 1944, "Tank destroyers", [{"brigades": ["anti_tank"], "hard_attack": 15, "defense": 5}], ["arm_td_1942", "arm_medium_1943"],
    desc="Jagdpanther, SU-100 and Archer.")
add("arm_superheavy_1944", "Super-Heavy Tank", "armor", 1944, "Heavy tanks", [{"units": ["heavy_armor"], "defense": 10, "toughness": 15, "speed": -10, "oil": 10}],
    ["arm_heavy_1944"], days=220, desc="Maus and the E-100: nearly invulnerable, nearly immobile.")
add("arm_engines_1938", "High-Power Tank Engines", "armor", 1938, "Automotive", [{"units": ARMOR, "speed": 4}], ["arm_suspension_1937"],
    desc="Maybach HL 120 and similar 300 hp engines.")
add("arm_engines_1944", "Improved Tank Engines", "armor", 1944, "Automotive", [{"units": ARMOR, "speed": 4}], ["arm_engines_1938", "arm_transmission_1943"],
    desc="Ford GAA and V-2 developments.")
add("arm_cast_hulls_1942", "Cast Hulls and Turrets", "armor", 1942, "Armour and guns", [{"units": ARMOR, "toughness": 4}], ["arm_sloped_1940"],
    desc="Cast armour, quicker to make and free of weak rivets.")
add("arm_flame_1943", "Flame Tanks", "armor", 1943, "Armour and guns", [{"units": ["armor", "heavy_armor"], "soft_attack": 6}], ["arm_sloped_1940", "inf_flamethrower_1942"],
    desc="Churchill Crocodile and OT-34 against bunkers.")

# --- Artilleri ------------------------------------------------------------------------------
add("art_heavy_1939", "Heavy Howitzers", "artillery", 1939, "Artillery", [{"brigades": ["artillery"], "soft_attack": 8}], ["art_model_1936"],
    desc="150–155 mm howitzers at corps level.")
add("art_infantry_guns_1936", "Infantry Guns", "artillery", 1936, "Light guns", [{"units": ["infantry"], "soft_attack": 3}],
    desc="Light guns with the infantry regiments.")
add("art_mountain_guns_1937", "Mountain Guns", "artillery", 1937, "Light guns", [{"units": ["mountain"], "soft_attack": 6}], ["art_infantry_guns_1936"],
    desc="Pack howitzers that break down for mules.")
add("art_recoilless_1944", "Recoilless Guns", "artillery", 1944, "Light guns", [{"units": ["paratrooper", "mountain"], "hard_attack": 15}], ["art_mountain_guns_1937"],
    desc="Light recoilless rifles for airborne and mountain troops.")
add("art_fdc_1942", "Fire Direction Centres", "artillery", 1942, "Fire control", [{"brigades": ["artillery", "sp_artillery"], "soft_attack": 8}], ["art_spotter_1941"],
    desc="Massed fire from every battery within range at one call.")
add("art_counterbattery_1944", "Counter-Battery Radar", "artillery", 1944, "Fire control", [{"brigades": ["artillery"], "soft_attack": 6}], ["art_fdc_1942", "elc_centimetric_1942"],
    desc="Mortar-locating radar and flash spotting combined.")
add("art_sp_rockets_1943", "Self-Propelled Rocket Launchers", "artillery", 1943, "Rocket artillery", [{"brigades": ["rocket_artillery"], "soft_attack": 8, "defense": 5}],
    ["art_rockets_1941", "arm_light_1938"], desc="Katyushas on lorries and tracks (Panzerwerfer, Calliope).")
add("art_aa_1945", "Quick-Firing AA Guns", "artillery", 1945, "Anti-aircraft", [{"aa_effect": 15}], ["art_aa_1944"],
    desc="Automatic heavy AA guns with radar laying.")

# --- Flottan ----------------------------------------------------------------------------------
add("nav_frigates_1941", "Frigates and Corvettes", "naval", 1941, "Anti-submarine warfare",
    [{"ships": ["destroyer"], "sub_attack": 10}, {"convoy_defense": 5}], ["nav_depth_charges_1939"], desc="Flower-class corvettes and River-class frigates in numbers.")
add("nav_escort_carriers_1942", "Escort Carriers", "naval", 1942, "Anti-submarine warfare", [{"convoy_defense": 10}], ["cv_model_1939", "nav_frigates_1941"],
    desc="Small carriers on merchant hulls close the mid-Atlantic gap.")
add("nav_surface_radar_1941", "Surface Search Radar", "naval", 1941, "Sensors", [{"ships": SURFACE, "detection": 15}], ["elc_radar_1937"],
    desc="Type 271 and SG sets: seeing ships and surfaced U-boats at night.")
add("nav_sonobuoys_1944", "Sonobuoys", "naval", 1944, "Sensors", [{"convoy_defense": 5}, {"ships": ESCORTS, "detection": 10}], ["nav_surface_radar_1941"],
    desc="Air-dropped listening buoys.")
add("nav_mines_1938", "Naval Mines", "naval", 1938, "Mine warfare", [{"convoy_defense": 4}], desc="Defensive minefields and minelayers.")
add("nav_degaussing_1940", "Degaussing", "naval", 1940, "Mine warfare", [{"convoy_defense": 4}, {"ships": SURFACE, "sea_defense": 3}], ["nav_mines_1938"],
    desc="Countering magnetic mines by demagnetising hulls.")
add("nav_shipyards_1938", "Shipyard Expansion", "naval", 1938, "Shipbuilding", [{"naval_build": -5}], desc="New slipways and dry docks.")
patch("nav_welded_hulls_1940", req=["nav_shipyards_1938"])
add("nav_modular_1944", "Modular Construction", "naval", 1944, "Shipbuilding", [{"naval_build": -10}], ["nav_prefab_1942"],
    desc="Whole hull blocks built inland (Type XXI).")
add("nav_rwr_1942", "Radar Warning Receivers", "naval", 1942, "Submarine equipment", [{"ships": ["submarine"], "visibility": -10}], ["elc_radar_1937"],
    desc="Metox and Naxos warn U-boats of radar.")
add("nav_anechoic_1944", "Anechoic Coating", "naval", 1944, "Submarine equipment", [{"ships": ["submarine"], "visibility": -10}], ["nav_rwr_1942"],
    desc="Alberich rubber tiles against sonar.")
add("nav_tdc_1941", "Torpedo Data Computer", "naval", 1941, "Torpedoes", [{"ships": ["submarine"], "convoy_attack": 8, "sea_attack": 8}], ["nav_torpedo_1939"],
    desc="Analogue computer that tracks the target and sets the torpedo.")

# --- Flyget -----------------------------------------------------------------------------------
add("air_turrets_1940", "Power-Operated Turrets", "aircraft", 1940, "Weapons", [{"air": ["tactical", "strategic"], "air_defense": 8}], ["air_bombsight_1939"],
    desc="Hydraulic gun turrets on bombers.")
add("air_gunsight_1943", "Gyro Gunsights", "aircraft", 1943, "Weapons", [{"air": ["fighter", "heavy_fighter"], "air_attack": 6}], ["air_cannon_1940"],
    desc="Computing gunsights that lead the target.")
add("air_pressurised_1942", "Pressurised Cabins", "aircraft", 1942, "Engines and airframes", [{"air": ["strategic"], "range": 10, "air_defense": 5}], ["air_engines_1940"],
    desc="High-altitude bombing without oxygen masks.")
add("air_runways_1938", "Hard-Surface Runways", "aircraft", 1938, "Air bases", [{"air": ALL_AIR, "org": 3}], desc="Concrete runways for heavy aircraft all year round.")
add("air_psp_1942", "Pierced Steel Planking", "aircraft", 1942, "Air bases", [{"air": ALL_AIR, "org": 3, "range": 5}], ["air_runways_1938"],
    desc="Forward airstrips laid in days.")
add("air_carrier_groups_1938", "Carrier Air Groups", "aircraft", 1938, "Carrier aviation", [{"ships": ["carrier"], "sea_attack": 8}], ["cv_model_1936"],
    desc="Fighters, dive and torpedo bombers in one air group.")
add("air_carrier_night_1943", "Night Carrier Operations", "aircraft", 1943, "Carrier aviation", [{"ships": ["carrier"], "sea_attack": 8, "aa": 5}],
    ["air_carrier_groups_1938", "air_radar_1941"], desc="Radar-equipped night fighters and strike aircraft at sea.")

# --- Industri -----------------------------------------------------------------------------------
add("ind_agri_1936", "Modern Agriculture", "industry", 1936, "Agriculture", [{"manpower": 3}], desc="Scientific farming frees labour.")
patch("ind_agriculture_1937", line="Agriculture", req=["ind_agri_1936"])
add("ind_agri_1939", "Agrichemistry", "industry", 1939, "Agriculture", [{"manpower": 3}], ["ind_agriculture_1937"], desc="Synthetic fertilisers and pesticides.")
add("ind_agri_1941", "Agricultural Production", "industry", 1941, "Agriculture", [{"manpower": 3}], ["ind_agri_1939"],
    desc="Refrigeration, dehydration and industrial food processing.")
add("ind_construction_1936", "Construction Engineering", "industry", 1936, "Construction", [{"build_time": -3}],
    desc="Standardised building methods for factories and military works.")
add("ind_construction_1938", "Improved Construction Engineering", "industry", 1938, "Construction", [{"build_time": -3}], ["ind_construction_1936"],
    desc="Prefabricated plants and quality control.")
add("ind_construction_1940", "Advanced Construction Engineering", "industry", 1940, "Construction", [{"build_time": -4}], ["ind_construction_1938"],
    desc="Construction battalions (Seabees, Organisation Todt).")
add("ind_production_control_1939", "Production Control", "industry", 1939, "Assembly lines", [{"industry": 2}], ["ind_machine_tools_1937", "ind_construction_1938"],
    desc="Scientific management and continuous improvement.")
add("ind_production_planning_1939", "Production Planning", "industry", 1939, "Assembly lines", [{"build_cost": -3}], ["ind_machine_tools_1937", "ind_construction_1938"],
    desc="Planning of inventory, resources and shifts.")
add("ind_al_experiment_1940", "Assembly Line Experimentation", "industry", 1940, "Assembly lines", [{"industry": 3}],
    ["ind_production_control_1939", "ind_production_planning_1939"], desc="Modular design and sectional assembly.")
add("ind_al_aircraft_1940", "Aircraft Assembly Lines", "industry", 1940, "Assembly lines", [{"build_time": -4}], ["ind_al_experiment_1940"],
    desc="Aircraft built in modules on moving lines.")
add("ind_al_ship_1940", "Ship Assembly Lines", "industry", 1940, "Assembly lines", [{"naval_build": -10}], ["ind_al_experiment_1940"],
    desc="Hull sections built in series.")
add("ind_al_vehicle_1940", "Vehicle Assembly Lines", "industry", 1940, "Assembly lines", [{"build_time": -4}], ["ind_al_experiment_1940"],
    desc="Tanks and lorries built like cars.")
add("ind_al_small_arms_1940", "Small Arms Assembly Lines", "industry", 1940, "Assembly lines", [{"build_cost": -3}], ["ind_al_experiment_1940"],
    desc="Stamped and welded weapons (Sten, PPS, MG 42).")
add("ind_refining_1936", "Basic Oil Refining", "industry", 1936, "Oil refining", [{"refining": 5}], desc="Cracking and distillation.")
add("ind_refining_1938", "Improved Oil Refining", "industry", 1938, "Oil refining", [{"refining": 5}], ["ind_refining_1936"],
    desc="Catalytic cracking and high-octane fuel.")
add("ind_refining_1940", "Advanced Oil Refining", "industry", 1940, "Oil refining", [{"refining": 5}], ["ind_refining_1938"],
    desc="100-octane aviation fuel and isomerisation.")
patch("ind_hydrogenation_1941", req=["ind_refining_1938"])
add("ind_synthetic_plants_1942", "Improved Synthetic Oil Plants", "industry", 1942, "Synthetics", [{"synthetic_oil": 2}], ["ind_hydrogenation_1941", "ind_refining_1940"],
    desc="Better catalysts and larger reactors (Leuna, Pölitz).")
add("ind_synthetic_plants_1943", "Advanced Synthetic Oil Plants", "industry", 1943, "Synthetics", [{"synthetic_oil": 2}], ["ind_synthetic_plants_1942"],
    desc="Synthetic plants at full scale.")

# --- Elektronik: beräkning, kryptografi, radar ---------------------------------------------------
add("elc_tabulating_1936", "Census Tabulating Machines", "electronics", 1936, "Computing", [{"research": 2}], desc="Punched-card machines (Hollerith).")
add("elc_computing_1937", "Basic Computing Machines", "electronics", 1937, "Computing", [{"research": 2}], ["elc_tabulating_1936"],
    desc="Relay calculators and applied mathematics.")
add("elc_computing_1939", "Improved Computing Machines", "electronics", 1939, "Computing", [{"research": 2}], ["elc_computing_1937"],
    desc="Programmable relay machines (Zuse Z2, Bell Model I).")
add("elc_computing_1941", "Advanced Computing Machines", "electronics", 1941, "Computing", [{"research": 2}], ["elc_computing_1939"],
    desc="Zuse Z3 (May 1941), the Harvard Mark I.")
patch("elc_computing_1944", line="Computing", req=["elc_computing_1941"])
patch("elc_transistor_1947", line="Computing")
add("elc_computing_1946", "Stored-Program Computers", "electronics", 1946, "Computing", [{"research": 3}], ["elc_computing_1944"],
    desc="EDVAC design, Manchester Baby (1948).")
patch("elc_codebreaking_1940", req=["elc_computing_1937"])
add("elc_encryption_1940", "Improved Cipher Machines", "electronics", 1940, "Cryptography", [{"encryption": 1}, {"units": "all", "org": 1}, {"convoy_defense": 3}], ["elc_encryption_1937"],
    desc="More rotors and better key discipline.")
add("elc_one_time_pads_1942", "One-Time Pads", "electronics", 1942, "Cryptography", [{"encryption": 1}, {"units": "all", "defense": 1}, {"convoy_defense": 5}], ["elc_encryption_1940"],
    desc="Unbreakable ciphers for the most secret traffic.")
add("elc_bombes_1942", "Bombes and Ultra", "electronics", 1942, "Cryptography", [{"decryption": 1}, {"convoy_defense": 10}, {"units": "all", "soft_attack": 2}],
    ["elc_codebreaking_1940", "elc_computing_1939"], desc="Electromechanical bombes read Enigma daily; convoys routed around the wolfpacks.")
add("elc_radar_1939", "Improved Radar Warning", "electronics", 1939, "Radar", [{"radar_effect": 10}], ["elc_radar_1937"],
    desc="Chain Home Low and Würzburg against low-flying aircraft.")
patch("elc_gci_1940", req=["elc_radar_1939"])
add("elc_centimetric_1943", "Improved Centimetric Radar", "electronics", 1943, "Radar", [{"radar_effect": 10}, {"ships": SURFACE, "detection": 10}], ["elc_centimetric_1942"],
    desc="3 cm (X-band) sets.")
add("elc_centimetric_1944", "Advanced Centimetric Radar", "electronics", 1944, "Radar", [{"radar_effect": 15}], ["elc_centimetric_1943"],
    desc="Microwave early warning (MEW) and transportable radar.")

# --- Landdoktriner: fler steg och sidogrenar i varje skola ----------------------------------------
add("ldoc_mountain_1939", "Mountain Warfare", LAND, 1939, "Common", [{"units": ["mountain"], "soft_attack": 5, "defense": 5}], ["ldoc_infantry_1937"],
    desc="Fighting in Norway and the Alps.")
add("ldoc_desert_1941", "Desert Warfare", LAND, 1941, "Common", [{"units": MOBILE, "supply": -5, "oil": -5}], ["ldoc_logistics_1940"],
    desc="Lessons of North Africa: water, fuel and navigation.")
SIDE = [
    # Mobile Warfare (som HoI2:s Mobility Focus)
    ("ldoc_mob_spearhead_1937", "Spearhead", 1937, "Mobile Warfare", [{"units": MOBILE, "speed": 3, "soft_attack": 3}], ["ldoc_mob_1936"], "Tanks lead, infantry follows."),
    ("ldoc_mob_delay_1939", "Delay Doctrine", 1939, "Mobile Warfare", [{"units": INF, "defense": 4}], ["ldoc_mob_spearhead_1937"], "Trading space for time with mobile rearguards."),
    ("ldoc_mob_firebrigade_1943", "Firebrigade", 1943, "Mobile Warfare", [{"units": MOBILE, "defense": 4, "org": 3}], ["ldoc_mob_1941"], "Panzer divisions rushed to every crisis."),
    ("ldoc_mob_hq_1944", "Spearhead HQs", 1944, "Mobile Warfare", [{"units": MOBILE, "soft_attack": 4, "hard_attack": 4, "speed": 3}], ["ldoc_mob_1941"], "Command from the front in armoured command vehicles."),
    # Superior Firepower
    ("ldoc_fire_standoff_1939", "Stand Off Doctrine", 1939, "Superior Firepower", [{"brigades": ["artillery"], "soft_attack": 6}], ["ldoc_fire_1938"], "Destroy the enemy before closing."),
    ("ldoc_fire_integrated_1940", "Integrated Support", 1940, "Superior Firepower", [{"units": "all", "org": 2, "soft_attack": 3}], ["ldoc_fire_standoff_1939"], "Support weapons pooled at division."),
    ("ldoc_fire_rct_1942", "Regimental Combat Teams", 1942, "Superior Firepower", [{"units": "all", "org": 3, "defense": 3}], ["ldoc_fire_1941", "ldoc_fire_integrated_1940"], "Self-contained regiments with their own guns and engineers."),
    ("ldoc_fire_defence_1944", "Combined Arms Defence", 1944, "Superior Firepower", [{"units": "all", "defense": 5}], ["ldoc_fire_rct_1942"], "Defence in depth with tanks, guns and air."),
    # Mass Assault
    ("ldoc_mass_front_1937", "Large Front", 1937, "Mass Assault", [{"units": INF, "org": 3}], ["ldoc_mass_1936"], "Broad-front offensives that overload the defence."),
    ("ldoc_mass_pocket_1939", "Pocket Defence", 1939, "Mass Assault", [{"units": INF, "defense": 4}], ["ldoc_mass_1936"], "Encircled units fight on."),
    ("ldoc_mass_echelon_1941", "Echeloned Defence", 1941, "Mass Assault", [{"units": INF, "defense": 4, "toughness": 3}], ["ldoc_mass_pocket_1939"], "Belts of anti-tank strongpoints (Kursk)."),
    ("ldoc_mass_infiltration_1942", "Infiltration Assault", 1942, "Mass Assault", [{"units": INF, "soft_attack": 5}], ["ldoc_mass_1939"], "Small groups seep through the line at night."),
    ("ldoc_mass_stages_1942", "Operational Stages", 1942, "Mass Assault", [{"units": MOBILE, "org": 3, "speed": 3}], ["ldoc_mass_1938"], "Tank corps committed in successive echelons."),
    # Grand Battle Plan
    ("ldoc_plan_preplanned_1940", "Pre-planned Defence", 1940, "Grand Battle Plan", [{"units": INF, "defense": 5}], ["ldoc_plan_1938"], "Every position, fire plan and counter-attack prepared."),
    ("ldoc_plan_central_1942", "Central Planning", 1942, "Grand Battle Plan", [{"units": "all", "org": 4}], ["ldoc_plan_preplanned_1940"], "Army-level control of every operation."),
    ("ldoc_plan_attrition_1942", "Attritional Containment", 1942, "Grand Battle Plan", [{"brigades": ["artillery"], "soft_attack": 8}], ["ldoc_plan_1939"], "Wear the enemy down with guns before attacking."),
    ("ldoc_plan_assault_1944", "Assault Breakthrough", 1944, "Grand Battle Plan", [{"units": "all", "soft_attack": 5}], ["ldoc_plan_central_1942", "ldoc_plan_attrition_1942"], "Set-piece breakthrough battles (Alamein, Cobra)."),
]
for id, name, year, school, eff, req, desc in SIDE:
    add(id, name, LAND, year, school, eff, req, desc=desc)
patch("ldoc_mob_1938", req=["ldoc_mob_spearhead_1937"])

# --- Sjödoktriner --------------------------------------------------------------------------------
add("ndoc_mines_1938", "Mine Warfare Doctrine", NAV, 1938, "Common", [{"convoy_defense": 5}], ["ndoc_fleet_1936"], desc="Defensive mine barrages and swept channels.")
add("ndoc_gunfire_support_1941", "Naval Gunfire Support", NAV, 1941, "Common", [{"ships": SURFACE, "shore": 15}], ["ndoc_fleet_1936"], desc="Fire control parties ashore.")
NSIDE = [
    ("ndoc_bb_being_1937", "Fleet in Being", 1937, "Battleship Fleet", [{"ships": ["battleship", "battlecruiser"], "sea_defense": 6}], ["ndoc_bb_1936"], "A fleet that ties down the enemy by existing."),
    ("ndoc_bb_decisive_1940", "Decisive Battle", 1940, "Battleship Fleet", [{"ships": ["battleship", "battlecruiser"], "sea_attack": 8}], ["ndoc_bb_1938"], "Everything staked on one great fleet action."),
    ("ndoc_bb_radar_1943", "Radar Gunnery Doctrine", 1943, "Battleship Fleet", [{"ships": ["battleship", "battlecruiser", "heavy_cruiser"], "sea_attack": 10}], ["ndoc_bb_1941"], "Blind gunnery at night and in fog."),
    ("ndoc_cv_training_1937", "Carrier Air Group Training", 1937, "Carrier Fleet", [{"ships": ["carrier"], "sea_attack": 6}], ["ndoc_cv_1936"], "Deck crews and aircrew trained as a team."),
    ("ndoc_cv_deck_park_1940", "Deck Park", 1940, "Carrier Fleet", [{"ships": ["carrier"], "sea_attack": 8}], ["ndoc_cv_1939"], "Aircraft parked on deck to enlarge the air group."),
    ("ndoc_cv_escort_1942", "Escort Carrier Groups", 1942, "Carrier Fleet", [{"convoy_defense": 10}], ["ndoc_cv_1941"], "Hunter-killer groups around escort carriers."),
    ("ndoc_ss_night_1937", "Night Surface Attack", 1937, "Submarine Warfare", [{"ships": ["submarine"], "convoy_attack": 8, "visibility": -5}], ["ndoc_ss_1936"], "Attacking surfaced at night, inside the convoy."),
    ("ndoc_ss_patrols_1940", "Long-Range Patrols", 1940, "Submarine Warfare", [{"ships": ["submarine"], "range": 15}], ["ndoc_ss_1938"], "Patrols off distant coasts (Drumbeat)."),
    ("ndoc_ss_fleet_1942", "Fleet Submarine Operations", 1942, "Submarine Warfare", [{"ships": ["submarine"], "sea_attack": 12}], ["ndoc_ss_1939"], "Submarines scouting and striking for the battle fleet."),
]
for id, name, year, school, eff, req, desc in NSIDE:
    add(id, name, NAV, year, school, eff, req, desc=desc)

# --- Hemliga vapen ---------------------------------------------------------------------------------
add("sec_rocket_interceptor_1943", "Rocket Interceptor", SEC, 1943, "Rockets", [{"air_mission": "intercept", "value": 10}], ["sec_rocket_research_1938", "ftr_model_1941"],
    desc="Me 163 Komet: minutes of fuel, unmatched climb.")
add("sec_multistage_1947", "Multi-Stage Rockets", SEC, 1947, "Rockets", [{"air_mission": "strategic_bombing", "value": 5}], ["sec_v2_1944"],
    desc="Bumper-WAC and the road to intercontinental missiles.")
add("sec_atomic_labs_1936", "Atomic Research Laboratories", SEC, 1936, "Nuclear", [{"research": 1}], desc="Cyclotrons and radiation laboratories.")
patch("sec_nuclear_1940", req=["sec_atomic_labs_1936"])
add("sec_nuclear_fuel_1941", "Nuclear Fuel Analysis", SEC, 1941, "Nuclear", [{"research": 1}], ["sec_nuclear_1940"], desc="Uranium 235, plutonium and heavy water.")
patch("sec_reactor_1942", req=["sec_nuclear_fuel_1941"])
add("sec_nuclear_power_1946", "Nuclear Power", SEC, 1946, "Nuclear", [{"research": 2}], ["sec_reactor_1942"], desc="Power reactors and naval propulsion studies.")
add("sec_helicopter_assault_1947", "Helicopter Assault", SEC, 1947, "Jet propulsion", [{"units": ["cavalry", "paratrooper"], "speed": 10, "org": 5}],
    ["sec_helicopter_1944"], desc="Air cavalry: troops landed by helicopter.")

# --- Officerare, ledning och utbildning (plan/design-kvalitet.md) -----------------------------------
CMD = "Command and training"
add("ldoc_officer_schools_1937", "Officer Schools", LAND, 1937, CMD, [{"officers": 15}], ["ldoc_staff_1936"], desc="More war schools and a common tactical language for every officer.")
add("ldoc_nco_schools_1939", "NCO Schools", LAND, 1939, CMD, [{"officers": 10}, {"training": 4}], ["ldoc_officer_schools_1937"], desc="Sergeants trained to take over the platoon when the officer falls.")
add("ldoc_short_courses_1941", "Short Officer Courses", LAND, 1941, CMD, [{"officers": 35}, {"training": -3}], ["ldoc_officer_schools_1937"], desc="Wartime commissions after a few months: many officers, less polish.")
add("ldoc_front_schools_1942", "Divisional Combat Schools", LAND, 1942, CMD, [{"training": 6}, {"officers": 10}], ["ldoc_nco_schools_1939"], desc="Replacements are trained by veterans in the division before they reach the line.")
add("ldoc_command_posts_1943", "Mobile Command Posts", LAND, 1943, CMD, [{"command": 10}], ["ldoc_front_schools_1942"], desc="Commanders lead from radio vehicles close to the front.")
AIRD = "air_doctrine"
PIL = "Aircrew training"
add("adoc_pilots_1937", "Operational Conversion", AIRD, 1937, PIL, [{"pilots": 8}], desc="Pilots learn their front-line aircraft before joining a squadron.")
add("adoc_pilots_1940", "Operational Training Units", AIRD, 1940, PIL, [{"pilots": 8}], ["adoc_pilots_1937"], desc="Tour-expired veterans teach the next course.")
add("adoc_pilots_1942", "Continental Air Training", AIRD, 1942, PIL, [{"pilots": 10}], ["adoc_pilots_1940"], desc="Large schools far from the front, with fuel and good weather.")
# Ledningstempot följer doktrinskolan: uppdragstaktiken lägger besluten hos den som står vid fronten,
# det metodiska slaget samlar dem hos den högre staben.
COMMAND = {
    "elc_radio_1936": 10, "elc_vhf_1939": 10, "arm_radio_1937": 8,
    "ldoc_mob_1936": 30, "ldoc_mob_1938": 15, "ldoc_mob_1941": 15, "ldoc_mob_hq_1944": 10,
    "ldoc_fire_1939": 12, "ldoc_fire_integrated_1940": 12, "ldoc_fire_rct_1942": 15, "ldoc_fire_1943": 10,
    "ldoc_mass_1938": 8, "ldoc_mass_stages_1942": 15, "ldoc_mass_1943": 15, "ldoc_mass_1945": 15,
    "ldoc_plan_1939": -8, "ldoc_plan_central_1942": -5, "ldoc_plan_1943": 15,
}
SERIAL = {"ind_assembly_1936": 3, "ind_flow_1938": 3, "ind_mass_1940": 4, "ind_rationalisation_1942": 5, "ind_standard_parts_1941": 4}
_by = {t["id"]: t for t in T}
for _id, _v in COMMAND.items():
    _by[_id]["effects"].append({"command": _v})
for _id, _v in SERIAL.items():
    _by[_id]["effects"].insert(0, {"serial": _v})
# Utbildningen: stabsdoktrinen och varje steg i landdoktrinen (utom ledningsgrenen ovan).
for _t in T:
    if _t["area"] == LAND and _t["line"] != CMD:
        _t["effects"].insert(0, {"training": 15 if _t["id"] == "ldoc_staff_1936" else 4})

class NoAliases(yaml.SafeDumper):
    """Inga YAML-ankare (&id001) – samma lista får skrivas ut flera gånger."""

    def ignore_aliases(self, data):
        return True


def main():
    # Kontroll: alla krav finns och är inte senare.
    ids = {t["id"]: t for t in T}
    for t in T:
        for q in t.get("requires", []):
            assert q in ids, (t["id"], q)
            assert ids[q]["year"] <= t["year"], (t["id"], q)
    header = __doc__.strip().replace("\n", "\n# ")
    with open(OUT, "w") as f:
        f.write("# GENERERAD av tools/tech/build_techs.py – ändra där, inte här.\n#\n# " + header + "\n\n")
        yaml.dump(T, f, Dumper=NoAliases, sort_keys=False, allow_unicode=True, width=160, default_flow_style=None)
    areas = {}
    for t in T:
        areas[t["area"]] = areas.get(t["area"], 0) + 1
    print(len(T), "tekniker:", areas)


if __name__ == "__main__":
    main()
