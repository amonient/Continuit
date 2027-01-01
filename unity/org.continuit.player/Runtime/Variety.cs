using System.Collections.Generic;

namespace Continuit
{
    // Words that are others each time they are shown. They decide nothing in the story,
    // so they are not among its values.
    public sealed partial class Playthrough
    {
        /// <summary>The place of the case that each wording is at. Always 0 for those that do not vary.</summary>
        int[] turns;
        uint dice;

        internal void Vary(uint seed)
        {
            dice = seed;
            turns = new int[Story.Wordings.Count];
            for (var i = 0; i < turns.Length; i++)
            {
                var wording = Story.Wordings[i];
                if (wording.Varies == Varies.Random && wording.Cases.Count > 1) turns[i] = Next(wording.Cases.Count);
            }
            // In a new playthrough there is nothing to look at yet.
            if (Now != null) Refresh();
        }

        /// <summary>Goes on with every wording that the player has seen in the block they leave.</summary>
        void GoOn()
        {
            if (!Story.Wordings.Exists(w => w.Varies != Varies.No)) return;
            var seen = new HashSet<string>();
            var shown = new Text.Shown
            {
                Value = _ => null,
                Words = name =>
                {
                    seen.Add(name);
                    return null;
                }
            };
            var step = Story.Steps[scene].Steps[block];
            if (step is LineStep line) Text.Runs(line.Text, shown);
            else if (step is ChoiceStep choice)
            {
                Text.Runs(choice.Prompt, shown);
                foreach (var option in choice.Options) Text.Runs(option.Text, shown);
            }
            for (var i = 0; i < turns.Length; i++)
            {
                var wording = Story.Wordings[i];
                var count = wording.Cases.Count;
                if (count < 2 || !seen.Contains(wording.Id)) continue;
                switch (wording.Varies)
                {
                    case Varies.InOrder:
                        if (turns[i] < count - 1) turns[i]++;
                        break;
                    case Varies.Around:
                        turns[i] = (turns[i] + 1) % count;
                        break;
                    case Varies.Random:
                        // With only two, never the same twice would be taking turns.
                        turns[i] = count == 2 ? Next(2) : (turns[i] + 1 + Next(count - 1)) % count;
                        break;
                }
            }
        }

        /// <summary>A roll that comes out the same in every player of Continuit's stories.</summary>
        int Next(int among)
        {
            dice = unchecked(dice * 1664525u + 1013904223u);
            return (int)((dice >> 16) % (uint)among);
        }
    }
}
