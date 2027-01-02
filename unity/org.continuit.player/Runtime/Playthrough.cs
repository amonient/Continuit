using System;
using System.Collections.Generic;

namespace Continuit
{
    /// <summary>
    /// One player's way through a story. It follows docs/story-rules.md, and
    /// Continuit's tests hold it to playing exactly as the simulator does.
    /// </summary>
    public sealed partial class Playthrough
    {
        /// <summary>
        /// How many blocks may run without the player doing anything. Reaching
        /// this means scenes are linked in a circle with nothing to stop on.
        /// </summary>
        const int AutomaticLimit = 10000;

        static readonly Random Dice = new Random();

        enum Place { Block, Roaming, Ended, Stuck }

        readonly int[] values;
        readonly bool asksChance;
        /// <summary>The blocks that visit another scene and wait for it to return, the last on top.</summary>
        readonly List<(int Scene, int Block, int Heard)> waiting = new List<(int, int, int)>();
        /// <summary>The scene whose music plays, or -1.</summary>
        int heard = -1;
        Place place;
        int scene = -1, block;
        StuckReason reason;
        /// <summary>The option or outcome that was last taken, which can be where the story is stuck.</summary>
        string taken;
        string playerName;
        /// <summary>What the player typed, by the ID of the answer.</summary>
        readonly Dictionary<string, string> answers = new Dictionary<string, string>();

        /// <summary>Begins a new game.</summary>
        /// <param name="asksChance">
        /// Leaves what is up to chance to the game: <see cref="Now"/> is then a
        /// <see cref="Chance"/>, and <see cref="Take"/> goes on. Without it, the player
        /// rolls by itself and never stops for that.
        /// </param>
        public Playthrough(Story story, bool asksChance = false)
        {
            this.asksChance = asksChance;
            Story = story ?? throw new ArgumentNullException(nameof(story));
            values = new int[story.Variables.Count];
            for (var i = 0; i < values.Length; i++) values[i] = story.Variables[i].Start;
            lock (Dice) Vary((uint)Dice.Next());
            Expire();
            if (story.Start < 0) GetStuck(StuckReason.NoStart, -1);
            else
            {
                Arrive(story.Start);
                Run();
            }
            Now = Look();
        }

        Playthrough(Playthrough other)
        {
            Story = other.Story;
            values = (int[])other.values.Clone();
            turns = (int[])other.turns.Clone();
            dice = other.dice;
            asksChance = other.asksChance;
            waiting.AddRange(other.waiting);
            place = other.place;
            scene = other.scene;
            block = other.block;
            reason = other.reason;
            taken = other.taken;
            playerName = other.playerName;
            heard = other.heard;
            Moves = other.Moves;
            foreach (var answer in other.answers) answers.Add(answer.Key, answer.Value);
            Now = other.Now;
        }

        /// <summary>Happens after the player did something, or the game changed something.</summary>
        public event Action Changed;

        public Story Story { get; }

        /// <summary>What the player is faced with.</summary>
        public Moment Now { get; private set; }

        /// <summary>
        /// The file to play over and over, such as "rain.mp3", or null for silence. It goes on until
        /// a scene has other music, also in free roam.
        /// </summary>
        public string Music
        {
            get
            {
                var file = heard < 0 ? null : Story.Steps[heard].Music;
                return string.IsNullOrEmpty(file) ? null : file;
            }
        }

        /// <summary>
        /// How often play has gone on since this playthrough began or was loaded. It tells a new
        /// line from the same one after your game changed something.
        /// </summary>
        public int Moves { get; private set; }

        /// <summary>
        /// What the story calls the player. Set it to what they typed, or to null for
        /// the name in the story.
        /// </summary>
        public string PlayerName
        {
            get => playerName ?? Story.PlayerName;
            set
            {
                playerName = Spaces.IsBlank(value) ? null : Spaces.Strip(value);
                Refresh();
            }
        }

        /// <summary>
        /// Puts the values of now in a text of your own, such as a translation of a
        /// line, and reads its styles. <paramref name="rich"/> keeps those as tags.
        /// </summary>
        public string Fill(string text, bool rich = false) =>
            rich ? Text.Rich(text, Shown) : Text.Plain(text, Shown);

        Text.Shown Shown => new Text.Shown { Value = ValueOf, Words = name => Story.Says(name, values, turns) };

        string ValueOf(string name)
        {
            if (name == "player") return PlayerName;
            if (Story.Unanswered.TryGetValue(name, out var start))
                return answers.TryGetValue(name, out var answer) ? answer : start;
            var variable = name == "day" && Story.LastDay != null ? Story.VariableOf(Kind.Day, "")
                : Math.Max(Story.VariableOf(Kind.Item, name),
                    Math.Max(Story.VariableOf(Kind.Stat, name), Story.VariableOf(Kind.Faction, name)));
            return variable < 0 ? null : values[variable].ToString(System.Globalization.CultureInfo.InvariantCulture);
        }

        /// <summary>A playthrough that goes on separately from here, such as for stepping back.</summary>
        public Playthrough Copy() => new Playthrough(this);

        /// <summary>Goes on from a line.</summary>
        public void Continue()
        {
            if (!(Now is Line)) throw new InvalidOperationException("There is no line to go on from.");
            GoOn();
            block++;
            Proceed();
        }

        public void Pick(Option option) => Pick(option?.Id);

        /// <summary>Picks one of the options of a choice.</summary>
        public void Pick(string optionId)
        {
            if (Now is Choice choice)
                foreach (var open in choice.Options)
                {
                    if (open.Id != optionId) continue;
                    GoOn();
                    var step = ((ChoiceStep)Story.Steps[scene].Steps[block]).Options.Find(o => o.Id == open.Id);
                    taken = step.Id;
                    Apply(step.Changes);
                    Follow(step.To);
                    Proceed();
                    return;
                }
            throw new InvalidOperationException($"\"{optionId}\" is not an option now.");
        }

        /// <summary>
        /// Goes on from a choice where the player types, with what they typed. Gives false when that
        /// leads nowhere, and the player should be asked again.
        /// </summary>
        public bool Answer(string typed)
        {
            if (!(Now is Choice choice && choice.IsTyped))
                throw new InvalidOperationException("There is no question to answer now.");
            if (Spaces.IsBlank(typed)) return false;
            var step = (ChoiceStep)Story.Steps[scene].Steps[block];
            string picked = null, other = null;
            foreach (var open in choice.Options)
            {
                if (step.Options.Find(o => o.Id == open.Id).AnyOther) other ??= open.Id;
                else if (Answers.Accept(open.Text, typed)) picked ??= open.Id;
            }
            picked ??= other;
            if (picked == null) return false;
            if (step.Keep != null && Story.Unanswered.ContainsKey(step.Keep)) answers[step.Keep] = Spaces.Strip(typed);
            Pick(picked);
            return true;
        }

        /// <summary>Goes on from a <see cref="Chance"/> with the outcome that came up.</summary>
        public void Take(string outcomeId)
        {
            var outcome = Now is Chance
                ? ((ChanceStep)Story.Steps[scene].Steps[block]).Outcomes.Find(o => o.Id == outcomeId)
                : null;
            if (outcome == null) throw new InvalidOperationException($"\"{outcomeId}\" cannot come up now.");
            Take(outcome);
            Proceed();
        }

        void Take(OutcomeStep outcome)
        {
            taken = outcome.Id;
            Apply(outcome.Changes);
            Follow(outcome.To);
        }

        static OutcomeStep Roll(List<OutcomeStep> outcomes)
        {
            long all = 0;
            foreach (var outcome in outcomes) all += outcome.Weight;
            double left;
            lock (Dice) left = Dice.NextDouble() * all;
            foreach (var outcome in outcomes)
            {
                left -= outcome.Weight;
                if (left < 0) return outcome;
            }
            return outcomes[outcomes.Count - 1];
        }

        public void Enter(StoryScene scene) => Enter(scene?.Id);

        /// <summary>Walks into a scene from free roam.</summary>
        public void Enter(string sceneId)
        {
            var index = Story.SceneIndex(sceneId);
            if (place != Place.Roaming || index < 0 || !IsOpen(index))
                throw new InvalidOperationException($"The player cannot walk into \"{sceneId}\" now.");
            Arrive(index);
            Proceed();
        }

        void Proceed()
        {
            Moves++;
            Run();
            Refresh();
        }

        void Refresh()
        {
            Now = Look();
            Changed?.Invoke();
        }

        Moment Look()
        {
            var at = scene < 0 ? null : Story.Scenes[scene];
            switch (place)
            {
                case Place.Block:
                    if (Story.Steps[scene].Steps[block] is LineStep line) return new Line(at, line, Shown);
                    if (Story.Steps[scene].Steps[block] is ChanceStep chance)
                        return chance.Outcomes.Count == 0
                            ? (Moment)new Stuck(at, StuckReason.NoOption)
                            : new Chance(at, chance);
                    var step = (ChoiceStep)Story.Steps[scene].Steps[block];
                    var options = new List<Option>();
                    var ruledOut = new List<Option>();
                    foreach (var option in step.Options)
                    {
                        // One that went away is not coming back, so it is not ruled out either.
                        if (option.Picked >= 0 && values[option.Picked] == 1) continue;
                        (Condition.HoldsOrNone(option.When, values) ? options : ruledOut)
                            .Add(new Option(option, Shown));
                    }
                    if (options.Count == 0) return new Stuck(at, StuckReason.NoOption);
                    return new Choice(at, step, options, ruledOut, Shown);
                case Place.Roaming:
                    var scenes = new List<StoryScene>();
                    for (var i = 0; i < Story.Scenes.Count; i++)
                        if (IsOpen(i)) scenes.Add(Story.Scenes[i]);
                    return scenes.Count == 0 ? (Moment)new Stuck(null, StuckReason.NothingOpen) : new Roaming(scenes);
                case Place.Ended:
                    return new Ended(at);
                default:
                    return new Stuck(at, reason);
            }
        }

        /// <summary>Runs blocks that need nothing from the player.</summary>
        void Run()
        {
            for (var i = 0; i < AutomaticLimit; i++)
            {
                if (place != Place.Block) return;
                var steps = Story.Steps[scene];
                if (block >= steps.Steps.Count)
                {
                    Follow(steps.Next);
                    continue;
                }
                switch (steps.Steps[block])
                {
                    case LineStep line:
                        if (Condition.HoldsOrNone(line.When, values)) return;
                        block++;
                        break;
                    case ChoiceStep _:
                        return;
                    case TriggerStep trigger:
                        if (Condition.HoldsOrNone(trigger.When, values)) Apply(trigger.Changes);
                        block++;
                        break;
                    case CheckStep check:
                        var branch = check.Branches.FindIndex(b => b.When.Holds(values));
                        Follow(branch < 0 ? check.Otherwise : check.Branches[branch].To);
                        break;
                    case ChanceStep chance:
                        if (!Condition.HoldsOrNone(chance.When, values)) block++;
                        else if (asksChance || chance.Outcomes.Count == 0) return;
                        else Take(Roll(chance.Outcomes));
                        break;
                    case VisitStep visit:
                        if (Condition.HoldsOrNone(visit.When, values)) Follow(visit.To, isVisit: true);
                        else block++;
                        break;
                }
            }
            if (place == Place.Block) GetStuck(StuckReason.Loop, scene);
        }

        /// <summary>Follows a link out of a block, or out of the end of a scene.</summary>
        void Follow(Go to, bool isVisit = false)
        {
            switch (to.Kind)
            {
                case GoKind.Continue:
                    block++;
                    return;
                case GoKind.Undecided:
                    GetStuck(StuckReason.Undecided, scene);
                    return;
                case GoKind.Nowhere:
                    GetStuck(StuckReason.NoDestination, scene);
                    return;
            }
            if (isVisit)
            {
                // A scene can be visited from itself. Waiting in the same place
                // twice would only play what follows it twice.
                waiting.RemoveAll(w => w.Scene == scene && w.Block == block);
                waiting.Add((scene, block, heard));
            }
            // A scene counts as played once the player leaves it, by any route.
            else Count(scene);
            switch (to.Kind)
            {
                case GoKind.Scene:
                    Arrive(to.Scene);
                    break;
                case GoKind.Return when waiting.Count > 0:
                    var back = waiting[waiting.Count - 1];
                    waiting.RemoveAt(waiting.Count - 1);
                    GoTo(back.Scene, back.Block + 1);
                    heard = back.Heard;
                    break;
                case GoKind.Return:
                case GoKind.Leave:
                    place = Place.Roaming;
                    scene = -1;
                    break;
                case GoKind.Ending:
                    place = Place.Ended;
                    break;
            }
            StopWaiting();
            Expire();
        }

        /// <summary>When nothing leads back to the scenes that wait, the player has left those too.</summary>
        void StopWaiting()
        {
            if (place == Place.Block && Story.Steps[scene].CanReturn) return;
            foreach (var left in waiting) Count(left.Scene);
            waiting.Clear();
        }

        /// <summary>Counts a scene as played once more.</summary>
        void Count(int scene) => Apply(new Change(Story.Steps[scene].Played, 1, true));

        /// <summary>Begins a scene, and its music.</summary>
        void Arrive(int scene)
        {
            GoTo(scene, 0);
            if (Story.Steps[scene].Music != null) heard = scene;
        }

        void GoTo(int scene, int block)
        {
            place = Place.Block;
            this.scene = scene;
            this.block = block;
        }

        void GetStuck(StuckReason reason, int scene)
        {
            place = Place.Stuck;
            this.reason = reason;
            this.scene = scene;
        }

        void Apply(List<Change> changes)
        {
            foreach (var change in changes) Apply(change);
            Expire();
        }

        void Apply(Change change)
        {
            var variable = Story.Variables[change.Variable];
            values[change.Variable] = change.IsAdded
                ? Within(variable, (long)values[change.Variable] + change.Value)
                : change.Value;
        }

        static int Within(Variable variable, long value) =>
            (int)Math.Max(variable.Min, Math.Min(variable.Max, value));

        /// <summary>
        /// Closes what has run out of time. One quest failing can end another, so
        /// this repeats until nothing changes. Each round looks at every "until"
        /// before closing anything, so the order of the lists never matters.
        /// </summary>
        void Expire()
        {
            while (true)
            {
                var closing = Story.Expiries.FindAll(e => values[e.Expired] == 0 && e.Until.Holds(values));
                foreach (var expiry in closing) values[expiry.Expired] = 1;
                var hasFailed = false;
                foreach (var expiry in Story.Expiries)
                {
                    if (expiry.QuestStatus < 0 || values[expiry.Expired] == 0 ||
                        values[expiry.QuestStatus] != (int)QuestStatus.Active) continue;
                    values[expiry.QuestStatus] = (int)QuestStatus.Failed;
                    hasFailed = true;
                }
                if (closing.Count == 0 && !hasFailed) return;
            }
        }

        bool IsOpen(int index)
        {
            var steps = Story.Steps[index];
            if (!steps.IsOpen
                || !steps.IsRepeatable && values[steps.Played] > 0
                || steps.Expired >= 0 && values[steps.Expired] == 1
                || steps.AreaUnlocked >= 0 && values[steps.AreaUnlocked] == 0
                || !Condition.HoldsOrNone(steps.When, values)) return false;
            var quest = steps.Quest;
            if (quest == null) return true;
            switch ((QuestStatus)values[quest.Status])
            {
                case QuestStatus.NotStarted:
                    return (quest.Expired < 0 || values[quest.Expired] == 0)
                        && Condition.HoldsOrNone(quest.When, values);
                case QuestStatus.Failed:
                    return false;
                default:
                    return true;
            }
        }
    }
}
