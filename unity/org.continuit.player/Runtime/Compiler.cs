using System;
using System.Collections.Generic;

namespace Continuit
{
    // Prepares a story for playing. Everything it can remember becomes one
    // numbered variable, every condition a test on variables, and every effect a
    // change to one. This follows story.rs in Continuit, which decides what is
    // right when the two differ.

    internal enum Kind
    {
        Flag, Item, Stat, Faction, NpcStatus, NpcArea, AreaUnlocked, QuestStatus, QuestStage, Day,
        /// <summary>How often the player left a scene.</summary>
        Played,
        /// <summary>Set when an option that goes away is picked.</summary>
        Picked,
        /// <summary>Set once the "until" of a quest or scene has held.</summary>
        Expired
    }

    internal sealed class Variable
    {
        public Kind Kind;
        public string Id;
        public int Min, Start, Max;
    }

    internal abstract class Condition
    {
        public abstract bool Holds(int[] values);

        /// <summary>Whether a condition holds, or there is none.</summary>
        public static bool HoldsOrNone(Condition condition, int[] values) =>
            condition == null || condition.Holds(values);
    }

    /// <summary>A condition about something that is not in the story.</summary>
    internal sealed class Never : Condition
    {
        public override bool Holds(int[] values) => false;
    }

    internal sealed class Test : Condition
    {
        readonly int variable, value;
        readonly string compare;

        public Test(int variable, string compare, int value)
        {
            this.variable = variable;
            this.compare = compare;
            this.value = value;
        }

        public override bool Holds(int[] values)
        {
            var actual = values[variable];
            switch (compare)
            {
                case "==": return actual == value;
                case "!=": return actual != value;
                case "<": return actual < value;
                case "<=": return actual <= value;
                case ">": return actual > value;
                default: return actual >= value;
            }
        }
    }

    /// <summary>Holds when enough of a list do.</summary>
    internal sealed class Group : Condition
    {
        readonly List<Condition> of;
        readonly int count;

        public Group(List<Condition> of, int count)
        {
            this.of = of;
            this.count = count;
        }

        public override bool Holds(int[] values)
        {
            var held = 0;
            foreach (var condition in of)
                if (condition.Holds(values)) held++;
            return held >= count;
        }
    }

    internal sealed class Not : Condition
    {
        readonly Condition of;

        public Not(Condition of) => this.of = of;

        public override bool Holds(int[] values) => !of.Holds(values);
    }

    /// <summary>Sets a variable, or adds to it within its limits.</summary>
    internal readonly struct Change
    {
        public readonly int Variable, Value;
        public readonly bool IsAdded;

        public Change(int variable, int value, bool isAdded)
        {
            Variable = variable;
            Value = value;
            IsAdded = isAdded;
        }
    }

    internal enum GoKind { Undecided, Nowhere, Scene, Continue, Leave, Return, Ending }

    internal readonly struct Go
    {
        public readonly GoKind Kind;
        public readonly int Scene;

        public Go(GoKind kind, int scene = -1)
        {
            Kind = kind;
            Scene = scene;
        }
    }

    internal abstract class Step
    {
        public string Id;
    }

    internal sealed class LineStep : Step
    {
        public Condition When;
        public SpeakerKind Speaker;
        public Named Npc;
        public string Emotion, Text, Sound;
        public Presence Presence;
    }

    internal sealed class ChoiceStep : Step
    {
        public string Prompt;
        /// <summary>Whether the player types an answer.</summary>
        public bool IsTyped;
        /// <summary>The ID of the answer that what they type is remembered as, or null.</summary>
        public string Keep;
        /// <summary>In seconds, or 0 without a time limit.</summary>
        public int TimeLimit;
        /// <summary>The ID of the option that is picked when time is up.</summary>
        public string TimeUp;
        public readonly List<OptionStep> Options = new List<OptionStep>();
    }

    internal sealed class OptionStep
    {
        public string Id, Text;
        /// <summary>Whether it is for all answers that no other option accepts.</summary>
        public bool AnyOther;
        /// <summary>What remembers that it was picked and went away, or -1 for one that stays.</summary>
        public int Picked;
        public Condition When;
        public List<Change> Changes;
        public Go To;
    }

    internal sealed class TriggerStep : Step
    {
        public Condition When;
        public List<Change> Changes;
    }

    internal sealed class CheckStep : Step
    {
        public readonly List<(Condition When, Go To)> Branches = new List<(Condition, Go)>();
        public Go Otherwise;
    }

    internal sealed class ChanceStep : Step
    {
        public Condition When;
        public readonly List<OutcomeStep> Outcomes = new List<OutcomeStep>();
    }

    internal sealed class OutcomeStep
    {
        public string Id;
        public int Weight;
        public List<Change> Changes;
        public Go To;
    }

    /// <summary>Plays another scene, and goes on after it when that returns.</summary>
    internal sealed class VisitStep : Step
    {
        public Condition When;
        public Go To;
    }

    internal sealed class SceneSteps
    {
        public StoryScene Scene;
        public int Played;
        /// <summary>Whether the player can ever walk in.</summary>
        public bool IsOpen;
        public Condition When;
        /// <summary>Variables, or -1 when there is none.</summary>
        public int Expired = -1, AreaUnlocked = -1;
        public QuestWindow Quest;
        public bool IsRepeatable;
        /// <summary>The file to play from here on, empty for silence, or null to keep what is playing.</summary>
        public string Music;
        public readonly List<Step> Steps = new List<Step>();
        public Go Next;
        /// <summary>Whether links lead from here to one that returns from a visit.</summary>
        public bool CanReturn;

        /// <summary>Where the scene can lead, apart from what it visits.</summary>
        public IEnumerable<Go> Exits()
        {
            foreach (var step in Steps)
                switch (step)
                {
                    case ChoiceStep choice:
                        foreach (var option in choice.Options) yield return option.To;
                        break;
                    case ChanceStep chance:
                        foreach (var outcome in chance.Outcomes) yield return outcome.To;
                        break;
                    case CheckStep check:
                        foreach (var branch in check.Branches) yield return branch.To;
                        yield return check.Otherwise;
                        break;
                }
            yield return Next;
        }
    }

    /// <summary>When a quest can be begun.</summary>
    internal sealed class QuestWindow
    {
        public int Status, Expired = -1;
        public Condition When;
    }

    internal sealed class Expiry
    {
        public Condition Until;
        public int Expired;
        /// <summary>The status of the quest that expires, or -1 for a scene.</summary>
        public int QuestStatus;
    }

    internal enum Varies { No, InOrder, Around, Random }

    /// <summary>Words that depend on what happened, or that are others each time.</summary>
    internal sealed class Wording
    {
        public string Id;
        public Varies Varies;
        public readonly List<WordingCase> Cases = new List<WordingCase>();
    }

    internal sealed class WordingCase
    {
        public string Id;
        /// <summary>Null always holds.</summary>
        public Condition When;
        public string Text;
    }

    public sealed partial class Story
    {
        internal readonly List<Wording> Wordings = new List<Wording>();
        /// <summary>What each remembered answer says until the player has given it, by its ID.</summary>
        internal readonly Dictionary<string, string> Unanswered = new Dictionary<string, string>();
        internal readonly List<Variable> Variables = new List<Variable>();
        internal readonly List<SceneSteps> Steps = new List<SceneSteps>();
        internal readonly List<Expiry> Expiries = new List<Expiry>();
        /// <summary>Position of the start scene, or -1.</summary>
        internal readonly int Start;

        /// <summary>What is translated, by key. Null in the author's own language.</summary>
        readonly JsonObject texts;

        readonly Dictionary<(Kind, string), int> lookup = new Dictionary<(Kind, string), int>();
        readonly Dictionary<string, int> sceneIndex = new Dictionary<string, int>(StringComparer.Ordinal);
        readonly Dictionary<string, int> areaIndex = new Dictionary<string, int>(StringComparer.Ordinal);

        Story(JsonObject bundle, string language)
        {
            var translations = bundle.Object("translations") ?? new JsonObject();
            var languages = new List<string> { bundle.Text("language") ?? "en" };
            languages.AddRange(translations.Keys);
            Languages = languages;
            Language = languages[0];
            if (language != null && translations.Has(language))
            {
                Language = language;
                texts = translations.Object(language);
            }

            var world = bundle.Object("world") ?? new JsonObject();
            Name = Translated("name", bundle.Text("name") ?? "");
            PlayerName = Translated("playerName", bundle.Text("playerName"));
            if (string.IsNullOrEmpty(PlayerName)) PlayerName = Translated("page:player", "Player");
            LastDay = bundle.Has("lastDay") ? bundle.Number("lastDay") : (int?)null;
            Chapters = ReadList(world, "chapters", json => new Named(json));
            Quests = ReadList(world, "quests", json => new Quest(json));
            Npcs = ReadList(world, "npcs", json => new Named(json));
            Items = ReadList(world, "items", json => new Amount(json));
            Factions = ReadList(world, "factions", json => new Amount(json));
            Stats = ReadList(world, "stats", json => new Amount(json));
            Areas = ReadList(world, "areas", json => new Named(json));
            Flags = ReadList(world, "flags", json => new Named(json));
            Scenes = ReadList(bundle, "scenes", json => new StoryScene(json,
                Find<Named>(json.Text("chapter")),
                Find<Quest>(json.Text("quest")),
                Find<Named>(json.Text("area"))));
            for (var i = 0; i < Areas.Count; i++) areaIndex[Areas[i].Id] = i;
            for (var i = 0; i < Scenes.Count; i++) sceneIndex[Scenes[i].Id] = i;

            DeclareVariables(world, bundle);
            Start = SceneIndex(bundle.Text("start"));

            var windows = new Dictionary<string, QuestWindow>(StringComparer.Ordinal);
            foreach (var json in world.Objects("quests"))
            {
                var id = json.Text("id");
                var availability = json.Object("availability") ?? new JsonObject();
                var status = lookup[(Kind.QuestStatus, id)];
                windows[id] = new QuestWindow
                {
                    Status = status,
                    When = ReadOptionalCondition(availability, "when"),
                    Expired = ReadUntil(availability, id, status),
                };
            }
            var index = 0;
            foreach (var json in bundle.Objects("scenes")) Steps.Add(ReadScene(json, Scenes[index++], windows));
            FindReturning();

            foreach (var json in world.Objects("answers"))
                Unanswered[json.Text("id") ?? ""] = Translated(json.Text("id"), json.Text("start") ?? "");

            foreach (var json in world.Objects("wordings"))
            {
                var wording = new Wording { Id = json.Text("id") ?? "" };
                Enum.TryParse(json.Text("varies"), true, out wording.Varies);
                foreach (var one in json.Objects("cases"))
                    wording.Cases.Add(new WordingCase
                    {
                        Id = one.Text("id"),
                        When = ReadOptionalCondition(one, "when"),
                        Text = Translated(one.Text("id"), one.Text("text") ?? ""),
                    });
                // For when none of them holds. Those that vary only say it without cases.
                if (wording.Varies == Varies.No || wording.Cases.Count == 0)
                    wording.Cases.Add(new WordingCase { Text = Translated(wording.Id, json.Text("text") ?? "") });
                Wordings.Add(wording);
            }
        }

        /// <summary>What a wording says now, or null for anything that is not one.</summary>
        /// <param name="turns">The place of the case that each wording that varies is at.</param>
        internal string Says(string id, int[] values, int[] turns)
        {
            var index = Wordings.FindIndex(w => w.Id == id);
            if (index < 0) return null;
            var wording = Wordings[index];
            return wording.Varies == Varies.No
                ? wording.Cases.Find(one => Condition.HoldsOrNone(one.When, values)).Text
                : wording.Cases[turns[index]].Text;
        }

        string Translated(string key, string text)
        {
            var translated = key == null ? null : texts?.Text(key);
            return string.IsNullOrEmpty(translated) ? text : translated;
        }

        void TranslateName(JsonObject json)
        {
            if (texts != null) json["name"] = Translated(json.Text("id"), json.Text("name"));
        }

        internal int SceneIndex(string id) => id != null && sceneIndex.TryGetValue(id, out var index) ? index : -1;

        internal int AreaIndex(string id) => id != null && areaIndex.TryGetValue(id, out var index) ? index : -1;

        /// <summary>Position of a variable, or -1 for something that is not in the story.</summary>
        internal int VariableOf(Kind kind, string id) =>
            id != null && lookup.TryGetValue((kind, id), out var variable) ? variable : -1;

        void DeclareVariables(JsonObject world, JsonObject bundle)
        {
            foreach (var flag in world.Objects("flags")) DeclareSwitch(Kind.Flag, flag.Text("id"), flag.Is("start"));
            foreach (var (kind, name) in new[] { (Kind.Item, "items"), (Kind.Stat, "stats"), (Kind.Faction, "factions") })
                foreach (var json in world.Objects(name))
                    Declare(kind, json.Text("id"), json.Number("min"), json.Number("start"), json.Number("max"));
            foreach (var area in world.Objects("areas"))
                DeclareSwitch(Kind.AreaUnlocked, area.Text("id"), area.Is("unlocked"));
            foreach (var npc in world.Objects("npcs"))
            {
                var id = npc.Text("id");
                Declare(Kind.NpcStatus, id, 0, (int)ReadEnum(npc.Text("status"), NpcStatus.Alive), 2);
                Declare(Kind.NpcArea, id, -1, AreaIndex(npc.Text("area")), Areas.Count - 1);
            }
            foreach (var quest in world.Objects("quests"))
            {
                var id = quest.Text("id");
                Declare(Kind.QuestStatus, id, 0, 0, 3);
                Declare(Kind.QuestStage, id, 0, 0, Math.Max(0, Find<Quest>(id).Stages.Count - 1));
                if (HasUntil(quest.Object("availability"))) DeclareSwitch(Kind.Expired, id, false);
            }
            Declare(Kind.Day, "", 1, 1, LastDay ?? 1);
            foreach (var scene in bundle.Objects("scenes"))
            {
                Declare(Kind.Played, scene.Text("id"), 0, 0, int.MaxValue);
                foreach (var block in scene.Objects("blocks"))
                    foreach (var option in block.Objects("options"))
                        if (option.Is("once")) DeclareSwitch(Kind.Picked, option.Text("id"), false);
                if (HasUntil(scene.Object("open"))) DeclareSwitch(Kind.Expired, scene.Text("id"), false);
            }
        }

        static bool HasUntil(JsonObject availability) => availability != null && availability.Has("until");

        void DeclareSwitch(Kind kind, string id, bool on) => Declare(kind, id, 0, on ? 1 : 0, 1);

        void Declare(Kind kind, string id, int min, int start, int max)
        {
            // Crossed limits still play, by the lower one.
            max = Math.Max(min, max);
            lookup[(kind, id)] = Variables.Count;
            Variables.Add(new Variable
            {
                Kind = kind, Id = id, Min = min, Start = Math.Max(min, Math.Min(max, start)), Max = max,
            });
        }

        SceneSteps ReadScene(JsonObject json, StoryScene scene, Dictionary<string, QuestWindow> windows)
        {
            var made = new SceneSteps
            {
                Scene = scene,
                Played = lookup[(Kind.Played, scene.Id)],
                IsRepeatable = json.Is("repeatable"),
                Next = ReadGo(json, "next"),
            };
            if (json.TryGetValue("music", out var music) && music != null)
                made.Music = (music as JsonObject)?.Text("file") ?? "";
            var open = json.Object("open");
            if (open != null)
            {
                made.IsOpen = true;
                made.When = ReadOptionalCondition(open, "when");
                made.Expired = ReadUntil(open, scene.Id, -1);
                if (scene.Area != null) made.AreaUnlocked = VariableOf(Kind.AreaUnlocked, scene.Area.Id);
                if (scene.Quest != null) made.Quest = windows[scene.Quest.Id];
            }
            var presence = ReadEnum(json.Text("presence"), Presence.Here);
            foreach (var block in json.Objects("blocks"))
            {
                var step = ReadBlock(block, presence);
                step.Id = block.Text("id");
                made.Steps.Add(step);
            }
            return made;
        }

        Step ReadBlock(JsonObject json, Presence presence)
        {
            switch (json.Text("type"))
            {
                case "dialogue":
                    var line = new LineStep
                    {
                        When = ReadOptionalCondition(json, "when"),
                        Emotion = json.Text("emotion") ?? "",
                        Text = Translated(json.Text("id"), json.Text("text") ?? ""),
                        Presence = ReadEnum(json.Text("presence"), presence),
                        Sound = json.Text("sound"),
                    };
                    json.TryGetValue("speaker", out var speaker);
                    if (speaker is JsonObject npc)
                    {
                        line.Speaker = SpeakerKind.Npc;
                        line.Npc = Find<Named>(npc.Text("npc"));
                    }
                    else line.Speaker = ReadEnum(speaker as string, SpeakerKind.Narrator);
                    return line;
                case "choice":
                    var choice = new ChoiceStep { Prompt = Translated(json.Text("id"), json.Text("prompt") ?? "") };
                    choice.IsTyped = json.Is("typed");
                    choice.Keep = json.Text("keep");
                    var limit = json.Object("timeLimit");
                    if (limit != null)
                    {
                        choice.TimeLimit = limit.Number("seconds");
                        choice.TimeUp = limit.Text("option");
                    }
                    foreach (var option in json.Objects("options"))
                    {
                        var picked = VariableOf(Kind.Picked, option.Text("id"));
                        var changes = ReadEffects(option);
                        if (picked >= 0) changes.Insert(0, new Change(picked, 1, false));
                        choice.Options.Add(new OptionStep
                        {
                            Id = option.Text("id"),
                            Text = Translated(option.Text("id"), option.Text("text") ?? ""),
                            AnyOther = option.Is("anyOther"),
                            Picked = picked,
                            When = ReadOptionalCondition(option, "when"),
                            Changes = changes,
                            To = ReadGo(option, "to"),
                        });
                    }
                    return choice;
                case "trigger":
                    return new TriggerStep { When = ReadOptionalCondition(json, "when"), Changes = ReadEffects(json) };
                case "check":
                    var check = new CheckStep { Otherwise = ReadGo(json, "otherwise") };
                    foreach (var branch in json.Objects("branches"))
                        check.Branches.Add((ReadCondition(branch.Object("when")), ReadGo(branch, "to")));
                    return check;
                case "chance":
                    var chance = new ChanceStep { When = ReadOptionalCondition(json, "when") };
                    foreach (var outcome in json.Objects("outcomes"))
                        chance.Outcomes.Add(new OutcomeStep
                        {
                            Id = outcome.Text("id"),
                            Weight = Math.Max(1, outcome.Number("weight")),
                            Changes = ReadEffects(outcome),
                            To = ReadGo(outcome, "to"),
                        });
                    return chance;
                case "visit":
                    var visited = json.Text("scene");
                    return new VisitStep
                    {
                        When = ReadOptionalCondition(json, "when"),
                        To = visited == null ? new Go(GoKind.Undecided) : GoToScene(visited),
                    };
                default:
                    throw Unknown("block", json.Text("type"));
            }
        }

        /// <summary>Gives the variable that remembers it, or -1 when it never closes.</summary>
        int ReadUntil(JsonObject availability, string id, int questStatus)
        {
            if (!HasUntil(availability)) return -1;
            var expired = lookup[(Kind.Expired, id)];
            Expiries.Add(new Expiry
            {
                Until = ReadCondition(availability.Object("until")), Expired = expired, QuestStatus = questStatus,
            });
            return expired;
        }

        void FindReturning()
        {
            var ledFrom = new List<int>[Steps.Count];
            for (var i = 0; i < ledFrom.Length; i++) ledFrom[i] = new List<int>();
            var found = new Stack<int>();
            for (var from = 0; from < Steps.Count; from++)
                foreach (var to in Steps[from].Exits())
                    if (to.Kind == GoKind.Return) found.Push(from);
                    else if (to.Kind == GoKind.Scene) ledFrom[to.Scene].Add(from);
            while (found.Count > 0)
            {
                var scene = found.Pop();
                if (Steps[scene].CanReturn) continue;
                Steps[scene].CanReturn = true;
                foreach (var from in ledFrom[scene]) found.Push(from);
            }
        }

        Go GoToScene(string id)
        {
            var scene = SceneIndex(id);
            return scene < 0 ? new Go(GoKind.Nowhere) : new Go(GoKind.Scene, scene);
        }

        Go ReadGo(JsonObject json, string name)
        {
            json.TryGetValue(name, out var to);
            if (to is JsonObject link) return GoToScene(link.Text("scene"));
            switch (to as string ?? "unset")
            {
                case "unset": return new Go(GoKind.Undecided);
                case "continue": return new Go(GoKind.Continue);
                case "leave": return new Go(GoKind.Leave);
                case "return": return new Go(GoKind.Return);
                case "ending": return new Go(GoKind.Ending);
                default: throw Unknown("link", to as string);
            }
        }

        List<Change> ReadEffects(JsonObject json)
        {
            var changes = new List<Change>();
            foreach (var effect in json.Objects("effects")) ReadEffect(effect, changes);
            return changes;
        }

        /// <summary>Adds nothing for an effect on something that is not in the story.</summary>
        void ReadEffect(JsonObject json, List<Change> changes)
        {
            void Set(Kind kind, string id, int value)
            {
                var variable = VariableOf(kind, id);
                if (variable >= 0) changes.Add(new Change(variable, value, false));
            }

            void Add(Kind kind, string id, int by)
            {
                var variable = VariableOf(kind, id);
                if (variable >= 0) changes.Add(new Change(variable, by, true));
            }

            var type = json.Text("type");
            switch (type)
            {
                case "setFlag":
                    Set(Kind.Flag, json.Text("flag"), json.Is("value") ? 1 : 0);
                    break;
                case "giveItem":
                    Add(Kind.Item, json.Text("item"), json.Number("count"));
                    break;
                case "takeItem":
                    Add(Kind.Item, json.Text("item"), -json.Number("count"));
                    break;
                case "adjustStat":
                    Add(Kind.Stat, json.Text("stat"), json.Number("by"));
                    break;
                case "adjustFaction":
                    Add(Kind.Faction, json.Text("faction"), json.Number("by"));
                    break;
                case "moveNpc":
                    var area = AreaIndex(json.Text("to"));
                    if (area >= 0 || !json.Has("to")) Set(Kind.NpcArea, json.Text("npc"), area);
                    break;
                case "setNpcStatus":
                    Set(Kind.NpcStatus, json.Text("npc"), (int)ReadEnum(json.Text("status"), NpcStatus.Alive));
                    break;
                case "setAreaUnlocked":
                    Set(Kind.AreaUnlocked, json.Text("area"), json.Is("unlocked") ? 1 : 0);
                    break;
                case "setQuestStatus":
                    Set(Kind.QuestStatus, json.Text("quest"),
                        (int)ReadEnum(json.Text("status"), QuestStatus.NotStarted));
                    break;
                case "setQuestStage":
                    var stage = StageIndex(json.Text("quest"), json.Text("stage"));
                    if (stage < 0) break;
                    Set(Kind.QuestStatus, json.Text("quest"), (int)QuestStatus.Active);
                    Set(Kind.QuestStage, json.Text("quest"), stage);
                    break;
                case "advanceDay":
                    if (LastDay != null) Add(Kind.Day, "", json.Number("by"));
                    break;
                default:
                    throw Unknown("effect", type);
            }
        }

        Condition ReadOptionalCondition(JsonObject json, string name) =>
            json.Has(name) ? ReadCondition(json.Object(name)) : null;

        Condition ReadCondition(JsonObject json)
        {
            if (json == null) throw new FormatException("A condition is missing.");
            var type = json.Text("type");
            switch (type)
            {
                case "all":
                    var all = ReadConditions(json);
                    return new Group(all, all.Count);
                case "any":
                    return new Group(ReadConditions(json), 1);
                case "atLeast":
                    return new Group(ReadConditions(json), json.Number("count"));
                case "not":
                    return new Not(ReadCondition(json.Object("of")));
                case "flag":
                    return Is(Kind.Flag, json.Text("flag"), json.Is("is") ? 1 : 0);
                case "item":
                    return Compare(Kind.Item, json.Text("item"), json);
                case "stat":
                    return Compare(Kind.Stat, json.Text("stat"), json);
                case "faction":
                    return Compare(Kind.Faction, json.Text("faction"), json);
                case "npcStatus":
                    return Is(Kind.NpcStatus, json.Text("npc"), (int)ReadEnum(json.Text("is"), NpcStatus.Alive));
                case "npcIn":
                    var area = AreaIndex(json.Text("area"));
                    return area < 0 ? new Never() : Is(Kind.NpcArea, json.Text("npc"), area);
                case "areaUnlocked":
                    return Is(Kind.AreaUnlocked, json.Text("area"), json.Is("is") ? 1 : 0);
                case "questStatus":
                    return Is(Kind.QuestStatus, json.Text("quest"),
                        (int)ReadEnum(json.Text("is"), QuestStatus.NotStarted));
                case "questStage":
                    var stage = StageIndex(json.Text("quest"), json.Text("stage"));
                    if (stage < 0) return new Never();
                    // Only holds while the quest is active.
                    return new Group(new List<Condition>
                    {
                        Is(Kind.QuestStatus, json.Text("quest"), (int)QuestStatus.Active),
                        new Test(VariableOf(Kind.QuestStage, json.Text("quest")), ReadCompare(json), stage),
                    }, 2);
                case "day":
                    return LastDay == null ? new Never() : Compare(Kind.Day, "", json);
                case "scenePlayed":
                    var played = VariableOf(Kind.Played, json.Text("scene"));
                    return played < 0 ? (Condition)new Never() : new Test(played, json.Is("is") ? ">" : "==", 0);
                case "timesPlayed":
                    return Compare(Kind.Played, json.Text("scene"), json);
                default:
                    throw Unknown("condition", type);
            }
        }

        List<Condition> ReadConditions(JsonObject json)
        {
            var conditions = new List<Condition>();
            foreach (var condition in json.Objects("of")) conditions.Add(ReadCondition(condition));
            return conditions;
        }

        Condition Is(Kind kind, string id, int value)
        {
            var variable = VariableOf(kind, id);
            return variable < 0 ? (Condition)new Never() : new Test(variable, "==", value);
        }

        Condition Compare(Kind kind, string id, JsonObject json)
        {
            var variable = VariableOf(kind, id);
            var compare = ReadCompare(json);
            return variable < 0 ? (Condition)new Never() : new Test(variable, compare, json.Number("value"));
        }

        static string ReadCompare(JsonObject json)
        {
            var compare = json.Text("compare");
            if (Array.IndexOf(new[] { "==", "!=", "<", "<=", ">", ">=" }, compare) < 0)
                throw Unknown("comparison", compare);
            return compare;
        }

        internal int StageIndex(string quest, string stage)
        {
            var stages = Find<Quest>(quest)?.Stages;
            for (var i = 0; stages != null && i < stages.Count; i++)
                if (stages[i].Id == stage) return i;
            return -1;
        }

        /// <summary>In JSON, names of values start with a small letter.</summary>
        static T ReadEnum<T>(string name, T otherwise) where T : struct
        {
            if (name == null) return otherwise;
            if (Enum.TryParse<T>(name, true, out var value)) return value;
            throw Unknown("value", name);
        }

        static FormatException Unknown(string what, string name) =>
            new FormatException($"This player does not know the {what} \"{name}\".");
    }
}
