using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

namespace Continuit
{
    /// <summary>
    /// Reads what the author wrote, with values such as <c>{itm_coins}</c>, and
    /// <c>*italic*</c> and <c>**bold**</c> in it. Continuit shows text by the same
    /// rules, in src/story/text.ts.
    /// </summary>
    internal static class Text
    {
        /// <summary>Some of a text, all in one style.</summary>
        internal sealed class Run
        {
            public string Text;
            public bool Bold, Italic;
        }

        readonly struct Mark
        {
            public readonly int Count, Part, At;

            public Mark(int count, int part, int at)
            {
                Count = count;
                Part = part;
                At = at;
            }
        }

        /// <summary>A mark after a backslash, something in braces, or stars.</summary>
        static readonly Regex Special = new Regex(@"\\([*{])|\{([^{}\n]+)\}|\*+", RegexOptions.CultureInvariant);

        /// <summary>What a text has in braces, as it is now.</summary>
        internal sealed class Shown
        {
            /// <summary>Gives what to show for a value, or null to show it as it is written.</summary>
            public Func<string, string> Value;
            /// <summary>Gives what a wording says, or null for anything else.</summary>
            public Func<string, string> Words;
        }

        internal static string Plain(string text, Shown shown)
        {
            var plain = new StringBuilder();
            foreach (var run in Runs(text, shown)) plain.Append(run.Text);
            return plain.ToString();
        }

        /// <summary>With the tags that Unity's text components know.</summary>
        internal static string Rich(string text, Shown shown)
        {
            var rich = new StringBuilder();
            foreach (var run in Runs(text, shown))
            {
                if (run.Bold) rich.Append("<b>");
                if (run.Italic) rich.Append("<i>");
                // Neither the author nor a player's name can begin a tag.
                rich.Append(run.Text.Replace("<", "<noparse><</noparse>"));
                if (run.Italic) rich.Append("</i>");
                if (run.Bold) rich.Append("</b>");
            }
            return rich.ToString();
        }

        internal static List<Run> Runs(string text, Shown shown)
        {
            var parts = new List<Run>();
            // Stars that could still begin a style, with the part that they are.
            var open = new List<Mark>();
            var done = 0;
            foreach (Match match in Special.Matches(text))
            {
                if (match.Index > done) Add(text.Substring(done, match.Index - done));
                done = match.Index + match.Length;
                if (match.Groups[1].Success) Add(match.Groups[1].Value);
                else if (match.Groups[2].Success) Show(match.Groups[2].Value, match.Value);
                else Stars(match.Length, match.Index);
            }
            if (done < text.Length) Add(text.Substring(done));

            var merged = new List<Run>();
            foreach (var part in parts)
            {
                var last = merged.Count > 0 ? merged[merged.Count - 1] : null;
                if (last != null && last.Bold == part.Bold && last.Italic == part.Italic) last.Text += part.Text;
                else if (part.Text.Length > 0) merged.Add(part);
            }
            return merged;

            void Show(string name, string whole)
            {
                // A wording has values and styles of its own, but no other wordings.
                var said = shown.Words?.Invoke(name);
                if (said == null) Add(shown.Value(name) ?? whole);
                else parts.AddRange(Runs(said, new Shown { Value = shown.Value }));
            }

            void Add(string added) => parts.Add(new Run { Text = added });

            bool Close(int count)
            {
                var index = open.FindLastIndex(mark => mark.Count == count);
                if (index < 0) return false;
                var opener = open[index];
                parts[opener.Part].Text = "";
                for (var i = opener.Part + 1; i < parts.Count; i++)
                {
                    if (count == 2) parts[i].Bold = true;
                    else parts[i].Italic = true;
                }
                // What began inside and never ended is plain, but for the rest of a "***".
                for (var i = open.Count - 1; i >= index; i--)
                    if (i == index || open[i].At != opener.At) open.RemoveAt(i);
                return true;
            }

            void Stars(int count, int at)
            {
                var left = count;
                if (count <= 3 && at > 0 && !char.IsWhiteSpace(text[at - 1]))
                {
                    if (count < 3)
                    {
                        if (Close(count)) left = 0;
                    }
                    else
                    {
                        var last = open.Count > 0 ? open[open.Count - 1].Count : 1;
                        if (Close(last)) left -= last;
                        if (Close(3 - last)) left -= 3 - last;
                    }
                }
                if (left == 0) return;
                var opens = count <= 3 && at + count < text.Length && !char.IsWhiteSpace(text[at + count]);
                if (left == 3 && opens)
                {
                    Star(2, true);
                    Star(1, true);
                }
                else Star(left, opens);

                void Star(int size, bool canOpen)
                {
                    if (canOpen) open.Add(new Mark(size, parts.Count, at));
                    Add(new string('*', size));
                }
            }
        }
    }
}
