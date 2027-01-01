using System.Collections.Generic;

namespace Continuit
{
    public enum NpcStatus { Alive, Dead, Missing }

    public enum QuestStatus { NotStarted, Active, Completed, Failed }

    /// <summary>How a speaker takes part in a line.</summary>
    public enum Presence
    {
        /// <summary>In the scene.</summary>
        Here,
        /// <summary>Somewhere else, such as in a call or a letter.</summary>
        Remote,
        /// <summary>In a memory, a dream or a recording.</summary>
        Flashback
    }

    /// <summary>
    /// Anything in a story with a name. Names can change from one export to the
    /// next, but IDs never do, so refer to things by ID.
    /// </summary>
    public class Named
    {
        internal Named(JsonObject json)
        {
            Id = json.Text("id");
            Name = json.Text("name") ?? "";
            var details = new Dictionary<string, string>();
            foreach (var detail in json.Objects("details"))
            {
                var name = detail.Text("name") ?? "";
                // The author sees the first of two with the same name first.
                if (name != "" && !details.ContainsKey(name)) details[name] = detail.Text("text") ?? "";
            }
            Details = details;
        }

        public string Id { get; }
        public string Name { get; }

        /// <summary>What the author added in Continuit under "Your own details", by its name.</summary>
        public IReadOnlyDictionary<string, string> Details { get; }

        public override string ToString() => $"{Name} ({Id})";
    }

    public sealed class Quest : Named
    {
        internal Quest(JsonObject json) : base(json)
        {
            var stages = new List<Named>();
            foreach (var stage in json.Objects("stages")) stages.Add(new Named(stage));
            Stages = stages;
        }

        /// <summary>In the author's order.</summary>
        public IReadOnlyList<Named> Stages { get; }
    }

    /// <summary>An item, stat or faction, with the limits it stops at.</summary>
    public sealed class Amount : Named
    {
        internal Amount(JsonObject json) : base(json)
        {
            Min = json.Number("min");
            // Crossed limits still play, by the lower one.
            Max = System.Math.Max(Min, json.Number("max"));
        }

        public int Min { get; }
        public int Max { get; }
    }

    public sealed class StoryScene : Named
    {
        internal StoryScene(JsonObject json, Named chapter, Quest quest, Named area) : base(json)
        {
            Chapter = chapter;
            Quest = quest;
            Area = area;
        }

        /// <summary>Null when it has none, as for the quest and area.</summary>
        public Named Chapter { get; }
        public Quest Quest { get; }
        public Named Area { get; }
    }
}
