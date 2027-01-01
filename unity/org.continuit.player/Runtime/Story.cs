using System;
using System.Collections.Generic;

namespace Continuit
{
    /// <summary>
    /// A story exported from Continuit. It never changes, so one can be shared by
    /// any number of <see cref="Playthrough"/>s.
    /// </summary>
    public sealed partial class Story
    {
        /// <summary>The version of the bundle format that this player reads.</summary>
        public const int BundleVersion = 2;

        readonly Dictionary<string, Named> byId = new Dictionary<string, Named>(StringComparer.Ordinal);

        /// <summary>Reads the file that Continuit exports.</summary>
        /// <param name="language">
        /// One of the <see cref="Languages"/>, such as "fr" or "pt-BR". Without it, or when
        /// the story is not in that language, everything is as the author wrote it.
        /// </param>
        /// <exception cref="FormatException">The text is not a story this player can read.</exception>
        public static Story Parse(string json, string language = null)
        {
            var bundle = Json.Read(json) as JsonObject;
            if (bundle == null || !bundle.Has("continuit"))
                throw new FormatException("This is not a story exported from Continuit.");
            var version = bundle.Number("continuit");
            if (version > BundleVersion)
                throw new FormatException("This story was exported by a newer version of Continuit. " +
                    "Update the Continuit Player in this project to play it.");
            return new Story(bundle, language);
        }

        public string Name { get; }

        /// <summary>The language everything is in now. What is not translated yet is in the first of the
        /// <see cref="Languages"/>.</summary>
        public string Language { get; }

        /// <summary>The languages the story can be read in. The first is the author's own.</summary>
        public IReadOnlyList<string> Languages { get; }

        public IReadOnlyList<Named> Chapters { get; }
        public IReadOnlyList<Quest> Quests { get; }
        public IReadOnlyList<Named> Npcs { get; }
        public IReadOnlyList<Amount> Items { get; }
        public IReadOnlyList<Amount> Factions { get; }
        public IReadOnlyList<Amount> Stats { get; }
        public IReadOnlyList<Named> Areas { get; }
        public IReadOnlyList<Named> Flags { get; }
        public IReadOnlyList<StoryScene> Scenes { get; }

        /// <summary>What the player is called until they have a name of their own.</summary>
        public string PlayerName { get; }

        /// <summary>The last day the day counter gets to, or null for a story without days.</summary>
        public int? LastDay { get; }

        /// <summary>Anything in the story by its ID, or null when it is not there.</summary>
        public Named Find(string id) => id != null && byId.TryGetValue(id, out var found) ? found : null;

        T Find<T>(string id) where T : Named => Find(id) as T;

        List<T> ReadList<T>(JsonObject json, string name, Func<JsonObject, T> read) where T : Named
        {
            var list = new List<T>();
            foreach (var item in json.Objects(name))
            {
                TranslateName(item);
                foreach (var stage in item.Objects("stages")) TranslateName(stage);
                var made = read(item);
                if (made.Id == null) throw new FormatException($"Something in \"{name}\" has no ID.");
                list.Add(made);
                byId[made.Id] = made;
            }
            return list;
        }
    }
}
