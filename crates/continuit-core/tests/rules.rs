//! Checks what becomes of the author's own rules.

mod oracle;
mod random;

use continuit_core::deep::{Limits, RuleResult, Verdict, check};
use continuit_core::model::*;
use continuit_core::play::Action;
use continuit_core::report::{self, Problem, RuleVerdict, Severity};
use continuit_core::story::Story;
use fastrand::Rng;
use oracle::{Looked, is_true, look_for};
use random::{condition, hub, project, random_story};
use serde_json::{Value, json};

fn rule(id: usize, must: &str, at: Value, when: Value) -> Rule {
    let rule = json!({"id": format!("rul_{id}"), "name": "", "must": must, "at": at, "when": when});
    serde_json::from_value(rule).unwrap()
}

fn check_rules(project: &Project, limits: Limits) -> Vec<RuleResult> {
    check(project, &Story::new(project), limits).rules
}

fn verdicts(project: &Project) -> Vec<Verdict> {
    let results = check_rules(project, Limits::default());
    results.into_iter().map(|r| r.verdict).collect()
}

// ---- Random stories ----

/// A few rules about a story, of every kind.
fn random_rules(seed: u64, project: &Project) -> Vec<Rule> {
    let rng = &mut Rng::with_seed(seed ^ 0x5eed);
    let scenes = project.scenes.len();
    (0..6)
        .map(|id| {
            let scene = format!("scn_{}", rng.usize(..scenes));
            let at = match rng.u8(..5) {
                0 | 1 => json!("anytime"),
                2 => json!({"scene": scene}),
                3 => json!("endings"),
                // The last scene always ends the story.
                _ => json!({"ending": format!("scn_{}", scenes - 1)}),
            };
            let must = ["never", "always", "possible"][rng.usize(..3)];
            rule(id, must, at, condition(rng, scenes, 2))
        })
        .collect()
}

/// Plays the way to what was found, and sees that it is there.
fn assert_shown(project: &Project, rule: &Rule, path: &[Action], what: &str) {
    let story = Story::new(project);
    let mut state = story.start();
    for &action in path {
        state = story.act(&state, action).expect("the path can be played");
    }
    // What is so when a scene begins can be over by the time play waits. The
    // number of decisions has to match all the same.
    if !matches!(rule.at, RulePlace::Scene(_)) {
        let holds = is_true(project, &story, &state, &rule.when);
        assert_eq!(holds, rule.must != Must::Always, "{what}");
    }
}

fn on_random_rules(first: u64, count: u64, check: impl Fn(&str, &Project, &Rule, Looked) + Sync) {
    let count = std::env::var("STORIES").map_or(count, |n| n.parse().unwrap());
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get() as u64);
    let found = std::sync::Mutex::new([0_u64; 4]);
    std::thread::scope(|scope| {
        for thread in 0..threads {
            let (check, found) = (&check, &found);
            scope.spawn(move || {
                for seed in (first + thread..first + count).step_by(threads as usize) {
                    let mut project = random_story(seed);
                    for rule in random_rules(seed, &project) {
                        let Some(looked) = look_for(&project, &rule) else {
                            break;
                        };
                        let kind = match (looked.holds, looked.fails) {
                            (Some(_), Some(_)) => 0,
                            (Some(_), None) => 1,
                            (None, Some(_)) => 2,
                            (None, None) => 3,
                        };
                        found.lock().unwrap()[kind] += 1;
                        project.world.rules = vec![rule.clone()];
                        check(&format!("story {seed}, {rule:?}"), &project, &rule, looked);
                    }
                }
            });
        }
    });
    let found = found.into_inner().unwrap();
    println!("sometimes, always, never, play never gets there: {found:?}");
    assert!(found.iter().all(|&n| n > count / 50), "{found:?}");
}

/// The fewest decisions to what settles a rule, if anything does.
fn settles(rule: &Rule, looked: Looked) -> Option<usize> {
    match rule.must {
        Must::Never | Must::Possible => looked.holds,
        Must::Always => looked.fails,
    }
}

fn decisions(path: &[Action]) -> usize {
    path.iter().filter(|a| **a != Action::Continue).count()
}

#[test]
fn random_rules_get_the_same_answers_as_playing_everything() {
    on_random_rules(0, 1000, |what, project, rule, looked| {
        let results = check_rules(project, Limits::default());
        let [result] = &results[..] else {
            panic!("{what}: {results:?}");
        };
        let fewest = settles(rule, looked);
        let was_there = looked
            != (Looked {
                holds: None,
                fails: None,
            });
        match (rule.must, fewest) {
            (Must::Possible, Some(_)) => assert_eq!(result.verdict, Verdict::Holds, "{what}"),
            (Must::Possible, None) | (_, Some(_)) => {
                assert!(matches!(result.verdict, Verdict::Broken { .. }), "{what}");
            }
            (_, None) if was_there => assert_eq!(result.verdict, Verdict::Holds, "{what}"),
            (_, None) => assert_eq!(result.verdict, Verdict::NeverThere, "{what}"),
        }
        assert_eq!(result.path.as_deref().map(decisions), fewest, "{what}");
        if let Some(path) = &result.path {
            assert_shown(project, rule, path, what);
        }
    });
}

#[test]
fn running_out_of_time_never_leads_to_a_false_claim() {
    on_random_rules(1_000_000, 300, |what, project, rule, looked| {
        let full = check_rules(project, Limits::default()).remove(0);
        for states in [0, 1, 3, 10, 40] {
            let limits = Limits {
                states_per_search: states,
                ..Limits::default()
            };
            let result = check_rules(project, limits).remove(0);
            if result.verdict != Verdict::NotProven {
                let is_same = match (result.verdict, full.verdict) {
                    // A short search can doubt whether links are still open.
                    (Verdict::Broken { .. }, Verdict::Broken { .. }) => true,
                    (a, b) => a == b,
                };
                assert!(is_same, "{what}, {states} states: {result:?}");
            }
            if let Some(path) = &result.path {
                assert!(Some(decisions(path)) >= settles(rule, looked), "{what}");
                assert_shown(project, rule, path, what);
            }
        }
    });
}

#[test]
fn rules_get_the_same_answers_together_as_alone() {
    for seed in 0..1000 {
        let mut project = random_story(seed);
        let rules = random_rules(seed, &project);
        for states in [500_000, 20] {
            let limits = Limits {
                states_per_search: states,
                ..Limits::default()
            };
            project.world.rules = rules.clone();
            let together = check_rules(&project, limits);
            assert_eq!(together.len(), rules.len());
            for (rule, together) in rules.iter().zip(together) {
                project.world.rules = vec![rule.clone()];
                let alone = check_rules(&project, limits).remove(0);
                let what = format!("story {seed}, {states} states, {rule:?}");
                // Sharing can settle more with the same limit, but never less.
                if alone.verdict != Verdict::NotProven {
                    assert_eq!(together.verdict, alone.verdict, "{what}");
                }
                if states > 20 {
                    let count = |r: &RuleResult| r.path.as_deref().map(decisions);
                    assert_eq!(count(&together), count(&alone), "{what}");
                }
            }
        }
    }
}

// ---- By hand ----

/// Mara can be betrayed on the way to either of two endings.
fn betrayal() -> Project {
    let option = |id: &str, effects: Value, to: &str| json!({"id": id, "text": "", "effects": effects, "to": {"scene": to}});
    let dead = json!([{"type": "setNpcStatus", "npc": "npc_m", "status": "dead"}]);
    project(
        json!({"npcs": [{"id": "npc_m", "name": "Mara"}]}),
        json!({
            "scn_0": {"name": "", "blocks": [{"type": "choice", "id": "blk_0", "options": [
                option("opt_help", json!([]), "scn_good"),
                option("opt_betray", dead, "scn_bad")]}]},
            "scn_good": {"name": "", "next": "ending"},
            "scn_bad": {"name": "", "next": "ending"},
            "scn_lost": {"name": "", "next": "ending"},
        }),
    )
}

fn is_dead() -> Value {
    json!({"type": "npcStatus", "npc": "npc_m", "is": "dead"})
}

#[test]
fn each_kind_of_rule_is_told_apart_by_where_it_looks() {
    let mut project = betrayal();
    project.world.rules = [
        ("never", json!({"ending": "scn_good"})),
        ("never", json!({"ending": "scn_bad"})),
        ("never", json!("endings")),
        ("always", json!({"scene": "scn_bad"})),
        ("always", json!("anytime")),
        ("possible", json!("endings")),
        ("possible", json!({"scene": "scn_0"})),
        ("never", json!({"ending": "scn_lost"})),
    ]
    .into_iter()
    .enumerate()
    .map(|(id, (must, at))| rule(id, must, at, is_dead()))
    .collect();
    let broken = Verdict::Broken { unfinished: false };
    let expected = [
        Verdict::Holds,
        broken,
        broken,
        Verdict::Holds,
        broken,
        Verdict::Holds,
        broken,
        Verdict::NeverThere,
    ];
    assert_eq!(verdicts(&project), expected);
}

#[test]
fn a_broken_rule_is_an_alert_with_the_way_there() {
    let mut project = betrayal();
    project.world.rules = vec![
        rule(0, "never", json!("endings"), is_dead()),
        rule(1, "possible", json!("endings"), is_dead()),
    ];
    let story = Story::new(&project);
    let instant = report::instant(&project, &story);
    assert!(instant.iter().all(|a| a.place.kind != "rules"));
    let routes = report::routes(&project, &story, &instant, Limits::default());
    let alerts: Vec<_> = routes
        .alerts
        .iter()
        .filter(|a| a.place.kind == "rules")
        .collect();
    let [alert] = alerts[..] else {
        panic!("{alerts:?}");
    };
    assert_eq!(alert.place.id, "rul_0");
    assert_eq!(alert.severity, Severity::Broken);
    assert_eq!(alert.problem, Problem::RuleBroken { unfinished: false });
    let verdicts: Vec<_> = routes.rules.iter().map(|r| r.verdict).collect();
    assert_eq!(verdicts, [RuleVerdict::Broken, RuleVerdict::Holds]);
    // The one that holds shows how, in the same way.
    for index in [alert.route, routes.rules[1].route] {
        let route = routes.route(&project, &story, index.unwrap()).unwrap();
        let json = serde_json::to_string(&route).unwrap();
        assert!(json.contains("opt_betray"), "{json}");
    }
}

#[test]
fn what_is_still_to_be_written_could_make_something_possible() {
    let mut project = betrayal();
    let start = project.scenes.get_mut(&"scn_0".parse().unwrap()).unwrap();
    let Block::Choice { options, .. } = &mut start.blocks[0] else {
        unreachable!()
    };
    options[1].to = Destination::Unset;
    options[1].effects.clear();
    project.world.rules = vec![rule(0, "possible", json!("anytime"), is_dead())];
    assert_eq!(verdicts(&project), [Verdict::Broken { unfinished: true }]);
}

#[test]
fn a_rule_about_something_missing_has_no_answer() {
    let mut project = betrayal();
    let missing = json!({"type": "flag", "flag": "flg_unset", "is": true});
    project.world.rules = vec![
        rule(0, "never", json!("anytime"), missing),
        rule(1, "always", json!({"scene": "scn_gone"}), is_dead()),
        rule(2, "never", json!({"ending": "scn_good"}), is_dead()),
    ];
    let story = Story::new(&project);
    let problems: Vec<_> = report::instant(&project, &story)
        .into_iter()
        .filter(|a| a.place.kind == "rules")
        .map(|a| (a.place.id, a.problem))
        .collect();
    let gone = "scn_gone".to_owned();
    assert_eq!(
        problems,
        [
            ("rul_0".to_owned(), Problem::NotChosen),
            ("rul_1".to_owned(), Problem::Missing { id: gone })
        ]
    );
    let results = check_rules(&project, Limits::default());
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].rule.as_str(), "rul_2");
}

#[test]
fn a_rule_that_can_say_nothing_is_worth_a_look_once() {
    let mut project = betrayal();
    let both = json!({"type": "all", "of": [is_dead(),
        {"type": "npcStatus", "npc": "npc_m", "is": "alive"}]});
    project.world.rules = vec![rule(0, "possible", json!("anytime"), both)];
    let story = Story::new(&project);
    let instant = report::instant(&project, &story);
    let routes = report::routes(&project, &story, &instant, Limits::default());
    let about_it: Vec<_> = (instant.iter().chain(&routes.alerts))
        .filter(|a| a.place.kind == "rules")
        .map(|a| (a.severity, a.problem.clone()))
        .collect();
    assert_eq!(about_it, [(Severity::Warning, Problem::Contradiction)]);
}

#[test]
fn rules_change_nothing_else_that_the_checks_say() {
    for seed in 0..200 {
        let mut project = random_story(seed);
        let limits = Limits::default();
        let before = check(&project, &Story::new(&project), limits);
        project.world.rules = random_rules(seed, &project);
        let after = check(&project, &Story::new(&project), limits);
        assert_eq!(before.findings, after.findings, "story {seed}");
    }
}

#[test]
fn a_rule_about_one_quest_is_proven_however_many_others_there_are() {
    let mut project = hub(300, false);
    let status = |is: &str| json!({"type": "questStatus", "quest": "qst_7", "is": is});
    project.world.rules = vec![
        rule(
            0,
            "never",
            json!({"scene": "scn_7_after"}),
            status("active"),
        ),
        rule(1, "never", json!("anytime"), status("failed")),
        rule(2, "possible", json!("endings"), status("completed")),
    ];
    let limits = Limits {
        states_per_search: 1000,
        ..Limits::default()
    };
    let results = check_rules(&project, limits);
    let verdicts: Vec<_> = results.iter().map(|r| r.verdict).collect();
    assert_eq!(verdicts, [Verdict::Holds; 3]);
}

#[test]
fn nothing_is_proven_without_a_start() {
    let mut project = betrayal();
    project.settings.start = None;
    project.world.rules = vec![rule(0, "never", json!("anytime"), is_dead())];
    let report = check(&project, &Story::new(&project), Limits::default());
    assert_eq!(report.rules[0].verdict, Verdict::NotProven);
    assert_eq!(report.not_proven.rules.len(), 1);
}

/// Run with: cargo test --release -p continuit-core --test rules -- --ignored --nocapture
#[test]
#[ignore = "measures speed"]
fn speed_on_large_stories() {
    for (name, mut project, rules) in [
        ("600 separate quests", hub(600, false), 50),
        ("10 linked quests", hub(10, true), 10),
        ("30 linked quests", hub(30, true), 10),
    ] {
        let story = Story::new(&project);
        let started = std::time::Instant::now();
        check(&project, &story, Limits::default());
        let without = started.elapsed();
        project.world.rules = (0..rules)
            .map(|id| {
                let quest = format!("qst_{id}");
                let failed = json!({"type": "questStatus", "quest": quest, "is": "failed"});
                rule(id, "never", json!("endings"), failed)
            })
            .collect();
        let started = std::time::Instant::now();
        let results = check_rules(&project, Limits::default());
        let proven = results.iter().filter(|r| r.verdict == Verdict::Holds);
        println!(
            "{name}: {without:?} without rules, {:?} with {rules}, {} proven",
            started.elapsed(),
            proven.count()
        );
    }
}
