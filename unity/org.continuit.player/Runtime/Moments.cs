using System;
using System.Collections.Generic;

namespace Continuit
{
    /// <summary>
    /// What the player is faced with: a <see cref="Line"/>, <see cref="Choice"/>,
    /// <see cref="Roaming"/>, <see cref="Ended"/> or <see cref="Stuck"/>. It is a
    /// <see cref="Chance"/> only in a game that asks for those.
    /// </summary>
    public abstract class Moment
    {
        private protected Moment(StoryScene scene) => Scene = scene;

        /// <summary>Null in free roam, and when there is no scene to start in.</summary>
        public StoryScene Scene { get; }
    }

    public enum SpeakerKind { Narrator, Player, Npc }

    /// <summary>A line of dialogue. <see cref="Playthrough.Continue"/> goes on.</summary>
    public sealed class Line : Moment
    {
        internal Line(StoryScene scene, LineStep step, Text.Shown shown) : base(scene)
        {
            Id = step.Id;
            Speaker = step.Speaker;
            Npc = step.Npc;
            Emotion = step.Emotion;
            Text = Continuit.Text.Plain(step.Text, shown);
            RichText = Continuit.Text.Rich(step.Text, shown);
            Presence = step.Presence;
            Sound = step.Sound;
        }

        /// <summary>Stays the same for good, so use it for voice lines and translations.</summary>
        public string Id { get; }
        public SpeakerKind Speaker { get; }
        /// <summary>Who speaks, when that is an NPC.</summary>
        public Named Npc { get; }
        /// <summary>As the author wrote it, or empty.</summary>
        public string Emotion { get; }
        /// <summary>What is said, with values and the player's name in it.</summary>
        public string Text { get; }
        /// <summary>The same with bold and italic, as tags for Unity's text components.</summary>
        public string RichText { get; }
        public Presence Presence { get; }
        /// <summary>The file to play once with the line, such as "bell.mp3", or null.</summary>
        public string Sound { get; }
    }

    /// <summary>A choice. <see cref="Playthrough.Pick(Option)"/> goes on.</summary>
    public sealed class Choice : Moment
    {
        internal Choice(StoryScene scene, ChoiceStep step, List<Option> options, List<Option> ruledOut,
            Text.Shown shown) : base(scene)
        {
            Id = step.Id;
            Prompt = Continuit.Text.Plain(step.Prompt, shown);
            RichPrompt = Continuit.Text.Rich(step.Prompt, shown);
            Options = options;
            RuledOut = ruledOut;
            IsTyped = step.IsTyped;
            if (step.TimeLimit > 0) TimeUp = options.Find(o => o.Id == step.TimeUp);
            if (TimeUp != null) TimeLimit = step.TimeLimit;
        }

        public string Id { get; }
        /// <summary>What the player is asked, or empty.</summary>
        public string Prompt { get; }
        public string RichPrompt { get; }
        /// <summary>
        /// Whether the player has to type an answer, which <see cref="Playthrough.Answer"/> takes.
        /// <see cref="Options"/> are then the answers, so do not show them.
        /// </summary>
        public bool IsTyped { get; }
        public IReadOnlyList<Option> Options { get; }
        /// <summary>Options whose condition does not hold, for games that show them greyed out. Not those that went away for good.</summary>
        public IReadOnlyList<Option> RuledOut { get; }
        /// <summary>
        /// How many seconds the player has, or 0 when they have all the time they want. Your game
        /// keeps the time, and picks <see cref="TimeUp"/> when it is over.
        /// </summary>
        public int TimeLimit { get; }
        /// <summary>The one of <see cref="Options"/> to pick when time is up. Null without a limit.</summary>
        public Option TimeUp { get; }
    }

    public sealed class Option
    {
        internal Option(OptionStep step, Text.Shown shown)
        {
            Id = step.Id;
            Text = Continuit.Text.Plain(step.Text, shown);
            RichText = Continuit.Text.Rich(step.Text, shown);
        }

        public string Id { get; }
        public string Text { get; }
        public string RichText { get; }
    }

    /// <summary>
    /// Something is up to chance, and the game decides what comes up, such as with dice
    /// of its own. <see cref="Playthrough.Take"/> goes on. Only a playthrough that was
    /// begun with <c>asksChance</c> stops here.
    /// </summary>
    public sealed class Chance : Moment
    {
        internal Chance(StoryScene scene, ChanceStep step) : base(scene)
        {
            Id = step.Id;
            Outcomes = step.Outcomes.ConvertAll(o => new Outcome(o));
        }

        public string Id { get; }
        /// <summary>What can come up, in the author's order.</summary>
        public IReadOnlyList<Outcome> Outcomes { get; }
    }

    public sealed class Outcome
    {
        internal Outcome(OutcomeStep step)
        {
            Id = step.Id;
            Weight = step.Weight;
        }

        public string Id { get; }
        /// <summary>The odds, next to those of the other outcomes.</summary>
        public int Weight { get; }
    }

    /// <summary>
    /// Free roam: the player can walk into any of these scenes with
    /// <see cref="Playthrough.Enter(StoryScene)"/>.
    /// </summary>
    public sealed class Roaming : Moment
    {
        internal Roaming(List<StoryScene> scenes) : base(null) => Scenes = scenes;

        public IReadOnlyList<StoryScene> Scenes { get; }
    }

    /// <summary>The story has ended. The scene says which ending it was.</summary>
    public sealed class Ended : Moment
    {
        internal Ended(StoryScene scene) : base(scene) { }
    }

    public enum StuckReason
    {
        /// <summary>The story has no start scene.</summary>
        NoStart,
        /// <summary>A link was never decided.</summary>
        Undecided,
        /// <summary>A link leads to a scene that does not exist.</summary>
        NoDestination,
        /// <summary>Every option in a choice is ruled out, or a chance has no outcomes.</summary>
        NoOption,
        /// <summary>Free roam, with no scene open.</summary>
        NothingOpen,
        /// <summary>Scenes lead to each other for ever without stopping for the player.</summary>
        Loop
    }

    /// <summary>
    /// The story cannot go on. Continuit's checks find these before a player
    /// does, unless the game changes the story's state in a way they do not know.
    /// </summary>
    public sealed class Stuck : Moment
    {
        internal Stuck(StoryScene scene, StuckReason reason) : base(scene) => Reason = reason;

        public StuckReason Reason { get; }
    }
}
