//! What a story is made of.
//!
//! These types are also the file format: see `docs/story-format.md`. Fields
//! left at their default are not written, and unknown fields are rejected so
//! that saving can never silently drop something Continuit did not understand.

use crate::id::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::num::NonZeroU32;

/// The format version this build reads and writes.
pub const FORMAT_VERSION: u32 = 8;

/// The whole project in one piece is how the app and its interface exchange it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Project {
    pub settings: Settings,
    pub world: World,
    pub scenes: BTreeMap<SceneId, Scene>,
    pub layout: Layout,
    #[serde(default, skip_serializing_if = "is_default")]
    pub translations: BTreeMap<Language, Translation>,
    /// What readers of the web page said, in the order it came in.
    #[serde(default, rename = "readerNotes", skip_serializing_if = "is_default")]
    pub reader_notes: Vec<ReaderNote>,
}

impl Project {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            settings: Settings {
                format: FORMAT_VERSION,
                name: name.into(),
                start: None,
                last_day: None,
                player_name: None,
                language: None,
                page: PageLook::default(),
            },
            world: World::default(),
            scenes: BTreeMap::new(),
            layout: Layout::default(),
            translations: BTreeMap::new(),
            reader_notes: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub format: u32,
    pub name: String,
    /// The scene a new game opens with.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<SceneId>,
    /// Turns on the day counter, which runs from day 1 to this day.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_day: Option<u32>,
    /// What `{player}` shows until the player has chosen a name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub player_name: Option<String>,
    /// What the story is written in. English when it is left out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<Language>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub page: PageLook,
}

/// The story in another language. `docs/story-format.md` lists the keys.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Translation {
    pub texts: BTreeMap<String, Translated>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Translated {
    /// What the author's text was. When that is another by now, the translation
    /// needs another look.
    pub from: String,
    pub to: String,
}

/// What someone wrote while playing the web page. It can be about something
/// that is not in the story any more.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReaderNote {
    pub id: NoteId,
    /// What they are called, if they said.
    #[serde(default, skip_serializing_if = "is_default")]
    pub reader: String,
    pub scene: SceneId,
    /// The line or choice. Left out when it is about the scene, such as its end.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block: Option<BlockId>,
    pub text: String,
    /// What the author's text was. By now it can be another.
    #[serde(default, skip_serializing_if = "is_default")]
    pub about: String,
    /// The translation they were reading.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<Language>,
    /// What they did to get there from the beginning.
    #[serde(default, skip_serializing_if = "is_default")]
    pub path: Vec<PathStep>,
    /// Whether the author has dealt with it.
    #[serde(default, skip_serializing_if = "is_default")]
    pub done: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PathStep {
    /// So many lines were read.
    Lines(u32),
    Picked(OptionId),
    /// How chance turned out.
    Came(OutcomeId),
    Entered(SceneId),
}

/// What the story looks like as a web page.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PageLook {
    #[serde(default, skip_serializing_if = "is_default")]
    pub theme: Theme,
    /// A colour such as `#2b5db0`, instead of the theme's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent: Option<String>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub lettering: Lettering,
    /// Shown above the title.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover: Option<Picture>,
    /// Lets readers write notes for the author.
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: bool,
    /// Lets readers look up their items, stats and factions.
    #[serde(default, skip_serializing_if = "is_default")]
    pub status: bool,
    /// Tells readers how many of the endings they have found.
    #[serde(default, skip_serializing_if = "is_default")]
    pub endings: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    /// Light or dark, as the reader's system is.
    #[default]
    Auto,
    Light,
    Dark,
    Parchment,
    Forest,
    Midnight,
    Rose,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Lettering {
    #[default]
    Book,
    Plain,
    Typewriter,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Picture {
    /// A file in the project's `pictures` folder.
    pub file: PictureFile,
    /// What it shows, for players who cannot see it.
    #[serde(default, skip_serializing_if = "is_default")]
    pub description: String,
}

/// Where scenes sit on the map, and what is written between them. Kept apart from the scenes themselves so that
/// tidying the map never shows up as a change to the story.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Layout {
    #[serde(default)]
    pub scenes: BTreeMap<SceneId, Position>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: Vec<StickyNote>,
}

/// A note on the map, behind the scenes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StickyNote {
    pub id: StickyNoteId,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub color: Color,
    #[serde(default, skip_serializing_if = "is_default")]
    pub text: String,
}

/// What the author can tell things apart by. None of them looks like an alert.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Color {
    Purple,
    Teal,
    Pink,
    Olive,
    Brown,
    Slate,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Position {
    pub x: i32,
    pub y: i32,
}

/// Everything in the story that is not a scene, in the order the author chose.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct World {
    pub chapters: Vec<Chapter>,
    pub quests: Vec<Quest>,
    pub npcs: Vec<Npc>,
    pub items: Vec<Item>,
    pub factions: Vec<Faction>,
    pub stats: Vec<Stat>,
    pub areas: Vec<Area>,
    pub flags: Vec<Flag>,
    pub rules: Vec<Rule>,
    pub wordings: Vec<Wording>,
    pub answers: Vec<Answer>,
    pub tags: Vec<Tag>,
}

/// Something the author keeps track of, such as an age or the file of a portrait.
/// The story does not depend on it, but a game can read it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Detail {
    pub name: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Chapter {
    pub id: ChapterId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Quest {
    pub id: QuestId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    /// When the quest can be begun, and when it expires if unfinished.
    #[serde(default, skip_serializing_if = "is_default")]
    pub availability: Availability,
    /// Stages in order. A stage condition compares positions in this list.
    #[serde(default, skip_serializing_if = "is_default")]
    pub stages: Vec<Stage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stage {
    pub id: StageId,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Npc {
    pub id: NpcId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    /// Where they are at the start. `None` means nowhere the player can go.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<AreaId>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub status: NpcStatus,
    /// Shown on the web page beside what they say.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub portrait: Option<Picture>,
    /// Shown instead of the portrait, on lines with that emotion.
    #[serde(default, skip_serializing_if = "is_default")]
    pub moods: Vec<Mood>,
}

/// What someone looks like when they feel something.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Mood {
    /// As in their lines. Capitals make no difference.
    pub emotion: String,
    /// A file in the project's `pictures` folder.
    pub file: PictureFile,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NpcStatus {
    #[default]
    Alive,
    Dead,
    Missing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Item {
    pub id: ItemId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    /// How many the player starts with.
    #[serde(default, skip_serializing_if = "is_default")]
    pub start: u32,
    /// The most the player can hold.
    pub max: u32,
    /// Whether readers of the web page are kept from seeing it.
    #[serde(default, skip_serializing_if = "is_default")]
    pub hidden: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Faction {
    pub id: FactionId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    pub min: i32,
    pub start: i32,
    pub max: i32,
    /// Whether readers of the web page are kept from seeing it.
    #[serde(default, skip_serializing_if = "is_default")]
    pub hidden: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stat {
    pub id: StatId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    pub min: i32,
    pub start: i32,
    pub max: i32,
    /// Whether readers of the web page are kept from seeing it.
    #[serde(default, skip_serializing_if = "is_default")]
    pub hidden: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Area {
    pub id: AreaId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    /// Whether the player can go there from the start.
    pub unlocked: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Flag {
    pub id: FlagId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub start: bool,
}

/// Something the player types, such as the name of their ship, for texts to show
/// by its ID in braces.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Answer {
    pub id: AnswerId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    /// What texts show until the player has answered.
    #[serde(default, skip_serializing_if = "is_default")]
    pub start: String,
}

/// What the author sorts scenes by, such as "needs art". The story does not
/// depend on it, and players never see it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Tag {
    pub id: TagId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    pub color: Color,
}

/// Words that depend on what happened, for texts to show by its ID in braces.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Wording {
    pub id: WordingId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    /// Set when it goes through its cases by itself, whatever their conditions.
    #[serde(default, skip_serializing_if = "is_default")]
    pub varies: Option<Varies>,
    /// The first whose condition holds says what it is.
    #[serde(default, skip_serializing_if = "is_default")]
    pub cases: Vec<WordingCase>,
    /// What it is when none of them does.
    #[serde(default, skip_serializing_if = "is_default")]
    pub text: String,
}

/// How a wording goes on each time it was shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Varies {
    /// Through its cases, and then it stays at the last.
    InOrder,
    /// Through its cases, over and over.
    Around,
    Random,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WordingCase {
    pub id: CaseId,
    /// Without one it always holds.
    #[serde(default, skip_serializing_if = "is_default")]
    pub when: Option<Condition>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub text: String,
}

impl Wording {
    /// What it says in a case, by its place. The place after the last is for
    /// when no condition holds.
    pub fn says(&self, case: usize) -> &String {
        self.cases.get(case).map_or(&self.text, |case| &case.text)
    }
}

/// Something the author wants to be true of the story, whichever way it goes.
/// It changes nothing in play: the checks say whether it holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Rule {
    pub id: RuleId,
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    pub must: Must,
    #[serde(default, skip_serializing_if = "is_default")]
    pub at: RulePlace,
    pub when: Condition,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Must {
    /// No route may make the condition hold.
    Never,
    /// The condition holds on every route.
    Always,
    /// Some route makes the condition hold.
    Possible,
}

/// When a rule looks at the story.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RulePlace {
    /// Whenever play waits for the player.
    #[default]
    Anytime,
    /// Each time this scene begins, before anything in it has happened.
    Scene(SceneId),
    /// When the story has ended, in whichever scene.
    Endings,
    /// When the story has ended in this scene.
    Ending(SceneId),
}

/// A window of time described by conditions.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Availability {
    /// Opens when this holds. `None` means from the start.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub when: Option<Condition>,
    /// Closes for good once this holds. `None` means never.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until: Option<Condition>,
}

/// A scene's ID is its file name, so it is not repeated here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scene {
    pub name: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub notes: String,
    #[serde(default, skip_serializing_if = "is_default")]
    pub details: Vec<Detail>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chapter: Option<ChapterId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quest: Option<QuestId>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub tags: Vec<TagId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<AreaId>,
    /// Lets the player walk into this scene while it is available. `None`
    /// means it can only be reached by a link from another scene.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open: Option<Availability>,
    /// Whether the player can walk in again after playing it. Links can always
    /// lead back to a scene.
    #[serde(default, skip_serializing_if = "is_default")]
    pub repeatable: bool,
    /// How speakers take part, unless a line says otherwise.
    #[serde(default, skip_serializing_if = "is_default")]
    pub presence: Presence,
    /// Shown when the scene begins.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub picture: Option<Picture>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub music: Option<Music>,
    #[serde(default)]
    pub blocks: Vec<Block>,
    /// What happens after the last block.
    #[serde(default, skip_serializing_if = "is_default")]
    pub next: Next,
}

/// What plays from the beginning of a scene, over and over, on the web page.
/// A scene without any goes on with what was playing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Music {
    Silence,
    /// In the project's `sounds` folder.
    File(SoundFile),
}

impl Scene {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            notes: String::new(),
            details: Vec::new(),
            chapter: None,
            quest: None,
            tags: Vec::new(),
            area: None,
            open: None,
            repeatable: false,
            presence: Presence::Here,
            picture: None,
            music: None,
            blocks: Vec::new(),
            next: Next::Unset,
        }
    }
}

/// How a speaker takes part, which decides what the ghost NPC check expects.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Presence {
    /// Must be alive and in the scene's area.
    #[default]
    Here,
    /// A call or letter: must be alive, but can be anywhere.
    Remote,
    /// A flashback, dream or recording: no expectations.
    Flashback,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Next {
    /// Not decided yet.
    #[default]
    Unset,
    Scene(SceneId),
    /// Back to free roam, where any open scene can be entered.
    Leave,
    /// Back to the scene that this one was played from with [`Block::Visit`],
    /// or to free roam when it was not.
    Return,
    /// The story ends here.
    Ending,
}

/// Where a choice or check leads.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Destination {
    /// Not decided yet.
    #[default]
    Unset,
    Scene(SceneId),
    /// On to the next block of this scene.
    Continue,
    /// Back to free roam, where any open scene can be entered.
    Leave,
    /// As in [`Next`].
    Return,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Block {
    Dialogue {
        id: BlockId,
        speaker: Speaker,
        #[serde(default, skip_serializing_if = "is_default")]
        emotion: String,
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        when: Option<Condition>,
        /// Overrides the scene's presence for this line.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        presence: Option<Presence>,
        /// Played once on the web page, such as the line itself. In the
        /// project's `sounds` folder.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        sound: Option<SoundFile>,
    },
    Choice {
        id: BlockId,
        #[serde(default, skip_serializing_if = "is_default")]
        prompt: String,
        /// The player types an answer instead of seeing the options. Each says
        /// in its text which answers pick it.
        #[serde(default, skip_serializing_if = "is_default")]
        typed: bool,
        /// Where what they type is remembered.
        #[serde(default, skip_serializing_if = "is_default")]
        keep: Option<AnswerId>,
        options: Vec<ChoiceOption>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        time_limit: Option<TimeLimit>,
    },
    Trigger {
        id: BlockId,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        when: Option<Condition>,
        effects: Vec<Effect>,
    },
    /// Takes the first branch whose condition holds.
    Check {
        id: BlockId,
        branches: Vec<Branch>,
        #[serde(default, skip_serializing_if = "is_default")]
        otherwise: Destination,
    },
    /// One of the outcomes happens, which nobody gets to pick.
    Chance {
        id: BlockId,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        when: Option<Condition>,
        outcomes: Vec<Outcome>,
    },
    /// Plays another scene. When that returns, this one goes on.
    Visit {
        id: BlockId,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        when: Option<Condition>,
        /// `None` is not decided yet.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scene: Option<SceneId>,
    },
}

impl Block {
    pub fn id(&self) -> &BlockId {
        let (Self::Dialogue { id, .. }
        | Self::Choice { id, .. }
        | Self::Trigger { id, .. }
        | Self::Check { id, .. }
        | Self::Chance { id, .. }
        | Self::Visit { id, .. }) = self;
        id
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Speaker {
    Narrator,
    Player,
    Npc(NpcId),
}

/// How long the player has for a choice. The checks do not need it, as the
/// option that time picks is one the player could pick too.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TimeLimit {
    pub seconds: NonZeroU32,
    /// Picked when time is up. While it is ruled out, there is no limit.
    pub option: OptionId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChoiceOption {
    pub id: OptionId,
    pub text: String,
    /// In a choice where the player types: picked by whatever no other option
    /// accepts. Without such an option the player is asked again.
    #[serde(default, skip_serializing_if = "is_default")]
    pub any_other: bool,
    /// Whether it is gone for good once it was picked.
    #[serde(default, skip_serializing_if = "is_default")]
    pub once: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub when: Option<Condition>,
    /// Applied when the player picks this, before moving on.
    #[serde(default, skip_serializing_if = "is_default")]
    pub effects: Vec<Effect>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub to: Destination,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Branch {
    pub id: BranchId,
    pub when: Condition,
    #[serde(default, skip_serializing_if = "is_default")]
    pub to: Destination,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Outcome {
    pub id: OutcomeId,
    /// How likely this is, next to the other outcomes. Never 0, so that every
    /// outcome the checks look at can happen.
    pub weight: NonZeroU32,
    #[serde(default, skip_serializing_if = "is_default")]
    pub effects: Vec<Effect>,
    #[serde(default, skip_serializing_if = "is_default")]
    pub to: Destination,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum QuestStatus {
    NotStarted,
    Active,
    Completed,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Effect {
    SetFlag {
        flag: FlagId,
        value: bool,
    },
    GiveItem {
        item: ItemId,
        count: u32,
    },
    TakeItem {
        item: ItemId,
        count: u32,
    },
    AdjustStat {
        stat: StatId,
        by: i32,
    },
    AdjustFaction {
        faction: FactionId,
        by: i32,
    },
    /// Without `to`, takes the NPC off the map.
    MoveNpc {
        npc: NpcId,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<AreaId>,
    },
    SetNpcStatus {
        npc: NpcId,
        status: NpcStatus,
    },
    SetAreaUnlocked {
        area: AreaId,
        unlocked: bool,
    },
    SetQuestStatus {
        quest: QuestId,
        status: QuestStatus,
    },
    /// Also makes the quest active.
    SetQuestStage {
        quest: QuestId,
        stage: StageId,
    },
    AdvanceDay {
        by: u32,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Compare {
    #[serde(rename = "==")]
    Equal,
    #[serde(rename = "!=")]
    NotEqual,
    #[serde(rename = "<")]
    Less,
    #[serde(rename = "<=")]
    AtMost,
    #[serde(rename = ">")]
    Greater,
    #[serde(rename = ">=")]
    AtLeast,
}

impl Compare {
    pub(crate) fn holds(self, actual: i32, value: i32) -> bool {
        match self {
            Self::Equal => actual == value,
            Self::NotEqual => actual != value,
            Self::Less => actual < value,
            Self::AtMost => actual <= value,
            Self::Greater => actual > value,
            Self::AtLeast => actual >= value,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Condition {
    All {
        of: Vec<Condition>,
    },
    Any {
        of: Vec<Condition>,
    },
    /// Holds when `count` or more of the list hold: "any two of these quests".
    AtLeast {
        count: u32,
        of: Vec<Condition>,
    },
    Not {
        of: Box<Condition>,
    },
    Flag {
        flag: FlagId,
        is: bool,
    },
    Item {
        item: ItemId,
        compare: Compare,
        value: u32,
    },
    Stat {
        stat: StatId,
        compare: Compare,
        value: i32,
    },
    Faction {
        faction: FactionId,
        compare: Compare,
        value: i32,
    },
    NpcStatus {
        npc: NpcId,
        is: NpcStatus,
    },
    NpcIn {
        npc: NpcId,
        area: AreaId,
    },
    AreaUnlocked {
        area: AreaId,
        is: bool,
    },
    QuestStatus {
        quest: QuestId,
        is: QuestStatus,
    },
    /// Only holds while the quest is active.
    QuestStage {
        quest: QuestId,
        compare: Compare,
        stage: StageId,
    },
    Day {
        compare: Compare,
        value: u32,
    },
    ScenePlayed {
        scene: SceneId,
        is: bool,
    },
    /// How often the player has left the scene.
    TimesPlayed {
        scene: SceneId,
        compare: Compare,
        value: u32,
    },
}

fn is_default<T: Default + PartialEq>(value: &T) -> bool {
    *value == T::default()
}
