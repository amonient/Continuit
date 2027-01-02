//! Commands that check the story in the background while it is being written.
//!
//! The interface sends each draft once, with [`check_story`], and gets the
//! instant alerts back. It then asks for the routes, which can take longer. A
//! newer draft stops whatever is still being tried for an older one. The
//! simulator plays the latest draft.

use crate::faults::caught;
use crate::packed::unpack;
use continuit_core::deep::{self, Limits, QuestEffect};
use continuit_core::model::Project;
use continuit_core::numbers::{self, Numbers};
use continuit_core::report::{self, Alert, NotProven, Replay, Route, Routes, RuleResult};
use continuit_core::simulator::{self, Played, Playthrough};
use continuit_core::story::Story;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use tauri::State;
use tauri::ipc::Request;

#[derive(Default)]
pub struct Checks(Mutex<Latest>);

#[derive(Default)]
struct Latest {
    number: u32,
    draft: Option<Arc<Draft>>,
    /// The last draft that had every route tried. It can be older than `draft`.
    finished: Option<Arc<Finished>>,
    /// Stops the count of the story's numbers that began last.
    counting: Option<Arc<AtomicBool>>,
}

/// One version of the story, without the words.
struct Draft {
    number: u32,
    project: Project,
    story: Story,
    instant: Vec<Alert>,
    stop: AtomicBool,
}

struct Finished {
    draft: Arc<Draft>,
    routes: Routes,
}

#[derive(Deserialize)]
struct Sent {
    project: Project,
}

#[derive(Debug, Serialize)]
pub struct Instant {
    /// Stays the same when only words have changed since the last draft.
    number: u32,
    alerts: Vec<Alert>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tried {
    alerts: Vec<Alert>,
    rules: Vec<RuleResult>,
    not_proven: NotProven,
}

#[tauri::command(async)]
pub fn check_story(checks: State<Checks>, request: Request) -> Result<Instant, String> {
    let Sent { project } = unpack(&request)?;
    caught(|| checks.start(project))
}

/// Says how long the story is, and where players end up in it. Returns nothing
/// when it was asked again, or the project was closed.
#[tauri::command(async)]
pub fn story_numbers(checks: State<Checks>, request: Request) -> Result<Option<Numbers>, String> {
    let Sent { project } = unpack(&request)?;
    caught(|| checks.count(&project, numbers::Limits::default()))
}

/// Returns nothing when a newer draft has come in.
#[tauri::command(async)]
pub fn check_routes(checks: State<Checks>, number: u32) -> Result<Option<Tried>, String> {
    caught(|| checks.try_routes(number))
}

/// The way to an alert that [`check_routes`] found.
#[tauri::command(async)]
pub fn alert_route(
    checks: State<Checks>,
    number: u32,
    route: usize,
) -> Result<Option<Route>, String> {
    caught(|| checks.route(number, route))
}

/// The moves that lead to an alert, for the simulator.
#[tauri::command(async)]
pub fn alert_replay(
    checks: State<Checks>,
    number: u32,
    route: usize,
) -> Result<Option<Replay>, String> {
    caught(|| checks.replay(number, route))
}

/// What each quest means for each ending, for the quest lanes. Returns nothing
/// when a newer draft has come in.
#[tauri::command(async)]
pub fn quest_effects(
    checks: State<Checks>,
    number: u32,
) -> Result<Option<Vec<QuestEffect>>, String> {
    caught(|| checks.quest_effects(number))
}

/// Plays the latest draft. Returns nothing when no story is open.
#[tauri::command(async)]
pub fn play(checks: State<Checks>, playthrough: Playthrough) -> Result<Option<Played>, String> {
    caught(|| {
        let draft = checks.latest().draft.clone()?;
        Some(simulator::play(&draft.project, &draft.story, &playthrough))
    })
}

/// Forgets the story, for when no project is open.
#[tauri::command]
pub fn stop_checks(checks: State<Checks>) {
    checks.stop();
}

impl Checks {
    fn latest(&self) -> std::sync::MutexGuard<'_, Latest> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn start(&self, project: Project) -> Instant {
        let project = report::without_words(project);
        let last = self.latest().draft.clone();
        if let Some(last) = last.filter(|last| last.project == project) {
            return Instant {
                number: last.number,
                alerts: last.instant.clone(),
            };
        }
        let story = Story::new(&project);
        let instant = report::instant(&project, &story);

        let mut latest = self.latest();
        latest.stop();
        latest.number += 1;
        let number = latest.number;
        latest.draft = Some(Arc::new(Draft {
            number,
            project,
            story,
            instant: instant.clone(),
            stop: AtomicBool::new(false),
        }));
        Instant {
            number,
            alerts: instant,
        }
    }

    fn count(&self, project: &Project, limits: numbers::Limits) -> Option<Numbers> {
        let stop = Arc::new(AtomicBool::new(false));
        self.latest().count_with(Some(stop.clone()));
        let limits = numbers::Limits {
            cancel: Some(&stop),
            ..limits
        };
        let numbers = numbers::numbers(project, limits);
        (!stop.load(Ordering::Relaxed)).then_some(numbers)
    }

    fn try_routes(&self, number: u32) -> Option<Tried> {
        let draft = self.latest().draft.clone();
        let draft = draft.filter(|draft| draft.number == number)?;
        let limits = Limits {
            cancel: Some(&draft.stop),
            ..Limits::default()
        };
        let routes = report::routes(&draft.project, &draft.story, &draft.instant, limits);

        let mut latest = self.latest();
        if draft.stop.load(Ordering::Relaxed) {
            return None;
        }
        let tried = Tried {
            alerts: routes.alerts.clone(),
            rules: routes.rules.clone(),
            not_proven: routes.not_proven.clone(),
        };
        latest.finished = Some(Arc::new(Finished { draft, routes }));
        Some(tried)
    }

    fn quest_effects(&self, number: u32) -> Option<Vec<QuestEffect>> {
        let draft = self.latest().draft.clone();
        let draft = draft.filter(|draft| draft.number == number)?;
        let limits = Limits {
            cancel: Some(&draft.stop),
            ..Limits::default()
        };
        let effects = deep::quest_effects(&draft.project, &draft.story, limits);
        (!draft.stop.load(Ordering::Relaxed)).then_some(effects)
    }

    fn route(&self, number: u32, route: usize) -> Option<Route> {
        let finished = self.latest().finished.clone();
        let Finished { draft, routes } = &*finished.filter(|f| f.draft.number == number)?;
        routes.route(&draft.project, &draft.story, route)
    }

    fn replay(&self, number: u32, route: usize) -> Option<Replay> {
        let finished = self.latest().finished.clone();
        let Finished { draft, routes } = &*finished.filter(|f| f.draft.number == number)?;
        routes.replay(&draft.project, &draft.story, route)
    }

    fn stop(&self) {
        let mut latest = self.latest();
        latest.stop();
        latest.draft = None;
        latest.finished = None;
        latest.count_with(None);
    }
}

impl Latest {
    /// Stops the count that is going on, for another or for none.
    fn count_with(&mut self, stop: Option<Arc<AtomicBool>>) {
        if let Some(last) = std::mem::replace(&mut self.counting, stop) {
            last.store(true, Ordering::Relaxed);
        }
    }

    fn stop(&self) {
        if let Some(draft) = &self.draft {
            draft.stop.store(true, Ordering::Relaxed);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use continuit_core::id::SceneId;
    use continuit_core::model::{Block, Next, Scene, Speaker};

    fn wandering() -> Project {
        let mut project = Project::new("Story");
        let mut scene = Scene::new("Opening");
        scene.next = Next::Leave;
        let start = SceneId::random();
        project.settings.start = Some(start.clone());
        project.scenes.insert(start, scene);
        project
    }

    #[test]
    fn each_draft_is_checked_and_can_show_its_routes() {
        let checks = Checks::default();
        let first = checks.start(wandering());
        assert_eq!(first.alerts, []);
        let tried = checks.try_routes(first.number).unwrap();
        let index = tried.alerts[0].route.unwrap();
        assert!(checks.route(first.number, index).is_some());
        assert!(checks.route(first.number, 99).is_none());
        assert!(checks.replay(first.number, index).is_some());
        assert_eq!(checks.quest_effects(first.number), Some(vec![]));

        // The routes stay on show until the next draft has its own.
        let second = checks.start(wandering());
        assert_ne!(first.number, second.number);
        assert!(checks.route(first.number, index).is_some());
        assert!(checks.try_routes(first.number).is_none());
        assert!(checks.quest_effects(first.number).is_none());
        checks.try_routes(second.number).unwrap();
        assert!(checks.route(first.number, index).is_none());

        checks.stop();
        assert!(checks.try_routes(second.number).is_none());
        assert!(checks.route(second.number, index).is_none());
    }

    #[test]
    fn a_change_of_words_is_not_a_new_draft() {
        let checks = Checks::default();
        let project = wandering();
        let first = checks.start(project.clone());
        let mut reworded = project;
        reworded.settings.name = "Another name".into();
        assert_eq!(checks.start(reworded).number, first.number);
        assert!(checks.try_routes(first.number).is_some());
    }

    #[test]
    fn values_in_the_words_still_count() {
        let checks = Checks::default();
        let mut project = wandering();
        let say = |project: &mut Project, text: &str| {
            let scene = project.scenes.values_mut().next().unwrap();
            scene.blocks = vec![Block::Dialogue {
                id: "blk_a".parse().unwrap(),
                speaker: Speaker::Narrator,
                emotion: String::new(),
                when: None,
                presence: None,
                sound: None,
                text: text.into(),
            }];
        };
        project.settings.last_day = Some(3);
        say(&mut project, "Day {day}, with {itm_gone}.");
        let first = checks.start(project.clone());
        assert_eq!(first.alerts.len(), 1);
        let draft = checks.latest().draft.clone().unwrap();
        let played = simulator::play(&draft.project, &draft.story, &Playthrough::default());
        let played = serde_json::to_string(&played).unwrap();
        assert!(played.contains(r#""day":1"#), "{played}");

        say(&mut project, "It is day {day}. You have {itm_gone}!");
        assert_eq!(checks.start(project.clone()).number, first.number);
        say(&mut project, "It is day {day}.");
        let fixed = checks.start(project);
        assert_ne!(fixed.number, first.number);
        assert_eq!(fixed.alerts, []);
    }

    #[test]
    fn only_the_last_count_goes_on() {
        // Round and round, which every player does until they are bored.
        let mut project = wandering();
        let start = project.settings.start.clone().unwrap();
        let scene = project.scenes.get_mut(&start).unwrap();
        scene.next = Next::Scene(start);
        scene.blocks = vec![Block::Dialogue {
            id: "blk_a".parse().unwrap(),
            speaker: Speaker::Narrator,
            emotion: String::new(),
            when: None,
            presence: None,
            sound: None,
            text: "On and on.".into(),
        }];
        let limits = || numbers::Limits {
            players: usize::MAX,
            time: std::time::Duration::from_secs(60),
            ..numbers::Limits::default()
        };
        let checks = Checks::default();
        let begun = std::time::Instant::now();
        std::thread::scope(|threads| {
            let first = threads.spawn(|| checks.count(&project, limits()));
            while checks.latest().counting.is_none() {
                std::thread::yield_now();
            }
            // Another one takes its place, and closing the project ends that.
            assert!(
                checks
                    .count(&wandering(), numbers::Limits::default())
                    .is_some()
            );
            assert!(first.join().unwrap().is_none());
            let last = threads.spawn(|| checks.count(&project, limits()));
            while !last.is_finished() {
                checks.stop();
            }
            assert!(last.join().unwrap().is_none());
        });
        assert!(begun.elapsed().as_secs() < 30);
    }

    #[test]
    fn a_newer_draft_stops_the_one_before() {
        let checks = Checks::default();
        checks.start(wandering());
        let old = checks.latest().draft.clone().unwrap();
        checks.start(wandering());
        assert!(old.stop.load(Ordering::Relaxed));
    }
}
