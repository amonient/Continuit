//! Makes up small stories, to compare different ways of getting an answer.

#![allow(dead_code)]

use continuit_core::model::*;
use fastrand::Rng;
use serde_json::{Value, json};

fn from<T: serde::de::DeserializeOwned>(json: Value) -> T {
    serde_json::from_value(json).unwrap()
}

pub fn project(world: Value, scenes: Value) -> Project {
    let mut project = Project::new("Test");
    project.settings.start = Some("scn_0".parse().unwrap());
    let list = |name: &str| world.get(name).cloned().unwrap_or(json!([]));
    project.world = World {
        answers: Vec::new(),
        chapters: vec![],
        quests: from(list("quests")),
        npcs: from(list("npcs")),
        items: from(list("items")),
        factions: from(list("factions")),
        stats: from(list("stats")),
        areas: from(list("areas")),
        flags: from(list("flags")),
        rules: from(list("rules")),
        wordings: from(list("wordings")),
        tags: vec![],
    };
    project.scenes = from(scenes);
    project
}

fn pick<'a>(rng: &mut Rng, from: &[&'a str]) -> &'a str {
    from[rng.usize(..from.len())]
}

pub fn condition(rng: &mut Rng, scenes: usize, depth: u8) -> Value {
    if depth > 0 && rng.u8(..3) == 0 {
        let of: Vec<_> = (0..rng.u8(1..4))
            .map(|_| condition(rng, scenes, depth - 1))
            .collect();
        return match rng.u8(..4) {
            0 => json!({"type": "not", "of": of[0]}),
            1 => json!({"type": "atLeast", "count": rng.u8(1..3), "of": of}),
            2 => json!({"type": "any", "of": of}),
            _ => json!({"type": "all", "of": of}),
        };
    }
    let compare = pick(rng, &["==", "!=", "<", ">="]);
    let quest = pick(rng, &["qst_a", "qst_b"]);
    match rng.u8(..10) {
        0..3 => json!({"type": "flag", "flag": pick(rng, &["flg_x", "flg_y"]), "is": rng.bool()}),
        3 => json!({"type": "stat", "stat": "stt_n", "compare": compare, "value": rng.i32(-1..3)}),
        4 => json!({"type": "day", "compare": compare, "value": rng.u8(1..4)}),
        5 => json!({"type": "npcIn", "npc": "npc_m", "area": pick(rng, &["are_p", "are_q"])}),
        6 => json!({"type": "npcStatus", "npc": "npc_m", "is": pick(rng, &["alive", "dead"])}),
        7 => json!({"type": "questStatus", "quest": quest,
            "is": pick(rng, &["notStarted", "active", "completed", "failed"])}),
        8 => json!({"type": "questStage", "quest": "qst_a", "compare": compare,
            "stage": pick(rng, &["stg_1", "stg_2"])}),
        _ if rng.bool() => json!({"type": "scenePlayed",
            "scene": format!("scn_{}", rng.usize(..scenes)), "is": rng.bool()}),
        _ => json!({"type": "timesPlayed", "scene": format!("scn_{}", rng.usize(..scenes)),
            "compare": compare, "value": rng.u8(0..4)}),
    }
}

fn effects(rng: &mut Rng) -> Value {
    let quest = pick(rng, &["qst_a", "qst_b"]);
    (0..rng.u8(0..3))
        .map(|_| match rng.u8(..10) {
            0..3 => json!({"type": "setFlag", "flag": pick(rng, &["flg_x", "flg_y"]),
                "value": rng.u8(..4) > 0}),
            3 => json!({"type": "adjustStat", "stat": "stt_n", "by": rng.i32(-2..3)}),
            4 => json!({"type": "advanceDay", "by": 1}),
            5 => json!({"type": "moveNpc", "npc": "npc_m", "to": pick(rng, &["are_p", "are_q"])}),
            6 => json!({"type": "setNpcStatus", "npc": "npc_m",
                "status": pick(rng, &["alive", "dead", "missing"])}),
            7 => json!({"type": "setQuestStatus", "quest": quest,
                "status": pick(rng, &["active", "completed", "completed", "failed"])}),
            8 => json!({"type": "setQuestStage", "quest": "qst_a",
                "stage": pick(rng, &["stg_1", "stg_2"])}),
            _ => json!({"type": "setAreaUnlocked", "area": "are_q", "unlocked": rng.u8(..4) > 0}),
        })
        .collect()
}

pub fn random_story(seed: u64) -> Project {
    let rng = &mut Rng::with_seed(seed);
    let scenes = rng.usize(2..8);
    // Fewer links make for more, smaller groups of scenes.
    let links = rng.u8(0..5);
    let to = |rng: &mut Rng, in_block: bool| match rng.u8(..8) {
        n if n < links => json!({"scene": format!("scn_{}", rng.usize(..scenes))}),
        4 | 5 if in_block => json!("continue"),
        6 if rng.bool() => json!("unset"),
        6 => json!("return"),
        _ => json!("leave"),
    };
    let mut all = json!({});
    for index in 0..scenes {
        let blocks: Vec<_> = (0..rng.usize(0..4))
            .map(|b| {
                let id = format!("blk_{index}_{b}");
                match rng.u8(..6) {
                    0 => {
                        let mut line = json!({"type": "dialogue", "id": id, "text": "",
                            "speaker": {"npc": "npc_m"}});
                        if rng.bool() {
                            line["when"] = condition(rng, scenes, 1);
                        }
                        if rng.u8(..3) == 0 {
                            line["presence"] = json!(pick(rng, &["remote", "flashback"]));
                        }
                        line
                    }
                    1 => {
                        let mut trigger =
                            json!({"type": "trigger", "id": id, "effects": effects(rng)});
                        if rng.bool() {
                            trigger["when"] = condition(rng, scenes, 1);
                        }
                        trigger
                    }
                    2 => {
                        let options: Vec<_> = (0..rng.usize(1..4))
                            .map(|o| {
                                let mut option = json!({"id": format!("opt_{index}_{b}_{o}"),
                                    "text": "", "effects": effects(rng), "to": to(rng, true)});
                                if rng.bool() {
                                    option["when"] = condition(rng, scenes, 1);
                                }
                                if rng.u8(..3) == 0 {
                                    option["once"] = json!(true);
                                }
                                option
                            })
                            .collect();
                        json!({"type": "choice", "id": id, "options": options})
                    }
                    3 => {
                        let outcomes: Vec<_> = (0..rng.usize(1..4))
                            .map(|o| {
                                json!({"id": format!("out_{index}_{b}_{o}"),
                                    "weight": rng.u8(1..100), "effects": effects(rng),
                                    "to": to(rng, true)})
                            })
                            .collect();
                        let mut chance = json!({"type": "chance", "id": id, "outcomes": outcomes});
                        if rng.bool() {
                            chance["when"] = condition(rng, scenes, 1);
                        }
                        chance
                    }
                    4 => {
                        let mut visit = json!({"type": "visit", "id": id});
                        if rng.u8(..10) > 0 {
                            visit["scene"] = json!(format!("scn_{}", rng.usize(..scenes)));
                        }
                        if rng.bool() {
                            visit["when"] = condition(rng, scenes, 1);
                        }
                        visit
                    }
                    _ => {
                        let branches: Vec<_> = (0..rng.usize(1..3))
                            .map(|o| {
                                json!({"id": format!("brn_{index}_{b}_{o}"),
                                    "when": condition(rng, scenes, 1), "to": to(rng, true)})
                            })
                            .collect();
                        json!({"type": "check", "id": id, "branches": branches,
                            "otherwise": to(rng, true)})
                    }
                }
            })
            .collect();
        let next = if index == scenes - 1 || rng.u8(..8) == 0 {
            json!("ending")
        } else if rng.u8(..3) == 0 {
            json!("return")
        } else {
            to(rng, false)
        };
        let mut scene = json!({"name": "", "blocks": blocks, "next": next,
            "repeatable": rng.bool()});
        // Most stories need an easy way to finish, or every one is hopeless.
        let last = index == scenes - 1;
        if last || rng.u8(..3) > 0 {
            let mut open = json!({});
            if rng.u8(..if last { 4 } else { 2 }) == 0 {
                open["when"] = condition(rng, scenes, 2);
            }
            if rng.u8(..5) == 0 {
                open["until"] = condition(rng, scenes, 1);
            }
            scene["open"] = open;
        }
        if rng.u8(..3) == 0 {
            scene["quest"] = json!(pick(rng, &["qst_a", "qst_b"]));
        }
        if rng.u8(..3) > 0 {
            scene["area"] = json!(pick(rng, &["are_p", "are_p", "are_q"]));
        }
        all[format!("scn_{index}")] = scene;
    }
    let availability = |rng: &mut Rng| {
        let mut availability = json!({});
        for field in ["when", "until"] {
            if rng.u8(..3) == 0 {
                availability[field] = condition(rng, scenes, 1);
            }
        }
        availability
    };
    let world = json!({
        "flags": [{"id": "flg_x", "name": ""}, {"id": "flg_y", "name": "", "start": rng.bool()}],
        "stats": [{"id": "stt_n", "name": "", "min": -1, "start": 0, "max": 2}],
        "areas": [{"id": "are_p", "name": "", "unlocked": true},
            {"id": "are_q", "name": "", "unlocked": rng.bool()}],
        "npcs": [{"id": "npc_m", "name": "", "area": "are_p"}],
        "quests": [
            {"id": "qst_a", "name": "", "availability": availability(rng),
             "stages": [{"id": "stg_1", "name": ""}, {"id": "stg_2", "name": ""}]},
            {"id": "qst_b", "name": "", "availability": availability(rng)}]
    });
    let mut project = project(world, all);
    project.settings.last_day = Some(3);
    project
}

/// A hub with side quests of three scenes each, and an ending.
pub fn hub(quests: usize, reputation: bool) -> Project {
    let mut scenes = json!({
        "scn_0": {"name": "", "next": "leave"},
        "scn_end": {"name": "", "open": {}, "next": "ending"}
    });
    let mut all = vec![];
    for q in 0..quests {
        let id = format!("qst_{q}");
        all.push(json!({"id": id, "name": "", "stages": [{"id": format!("stg_{q}"), "name": ""}]}));
        let is = |status: &str| json!({"type": "questStatus", "quest": id, "is": status});
        let set = |status: &str| json!({"type": "setQuestStatus", "quest": id, "status": status});
        let mut done = vec![set("completed")];
        if reputation {
            done.push(json!({"type": "adjustStat", "stat": "stt_n", "by": 1}));
        }
        scenes[format!("scn_{q}_ask")] = json!({"name": "", "quest": id, "repeatable": true,
            "open": {"when": is("notStarted")}, "blocks": [
                {"type": "choice", "id": format!("blk_{q}"), "options": [
                    {"id": format!("opt_{q}_yes"), "text": "", "effects": [set("active")], "to": "leave"},
                    {"id": format!("opt_{q}_no"), "text": "", "to": "leave"}]}]});
        scenes[format!("scn_{q}_do")] = json!({"name": "", "quest": id, "next": "leave",
            "open": {"when": is("active")}, "blocks": [
                {"type": "trigger", "id": format!("blk_{q}_do"), "effects": done}]});
        scenes[format!("scn_{q}_after")] = json!({"name": "", "quest": id, "next": "leave",
            "open": {"when": is("completed")}});
    }
    let mut world = json!({"quests": all});
    if reputation {
        world["stats"] = json!([{"id": "stt_n", "name": "", "min": 0, "start": 0, "max": quests}]);
        scenes["scn_end"]["open"]["when"] =
            json!({"type": "stat", "stat": "stt_n", "compare": ">=", "value": quests / 2});
    }
    project(world, scenes)
}
