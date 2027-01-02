using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Continuit
{
    /// <summary>
    /// Judges what a player typed. Continuit does it by the same rules, in
    /// src/story/answers.ts.
    /// </summary>
    internal static class Answers
    {
        /// <summary>
        /// A comma between two digits is part of a number, and one after a backslash is a plain comma.
        /// </summary>
        static readonly Regex Between = new Regex(@"(?<!\\)(?:,(?![0-9])|(?<![0-9]),)|[،，、]", RegexOptions.CultureInvariant);

        /// <summary>Whether what was typed is one of the answers, which have commas between them.</summary>
        internal static bool Accept(string answers, string typed)
        {
            var given = Bare(typed ?? "");
            if (given == "") return false;
            foreach (var answer in Between.Split(answers))
                if (Bare(answer) == given) return true;
            return false;
        }

        /// <summary>What matters of an answer: its letters and digits, whatever their case.</summary>
        static string Bare(string text)
        {
            var bare = new StringBuilder();
            var isApart = false;
            var lower = text.ToLowerInvariant().Replace('ς', 'σ');
            for (var i = 0; i < lower.Length; i++)
            {
                var sign = lower[i];
                if ("'’‘`´".IndexOf(sign) >= 0) continue;
                var length = char.IsSurrogatePair(lower, i) ? 2 : 1;
                if (!IsWritten(CharUnicodeInfo.GetUnicodeCategory(lower, i))) isApart = true;
                else
                {
                    if (isApart && bare.Length > 0) bare.Append(' ');
                    isApart = false;
                    bare.Append(lower, i, length);
                }
                i += length - 1;
            }
            // An answer such as "?" is nothing but signs.
            return bare.Length > 0 ? bare.ToString() : Spaces.Strip(text);
        }

        /// <summary>Letters, the marks on them, and digits.</summary>
        static bool IsWritten(UnicodeCategory category) => category <= UnicodeCategory.OtherNumber;
    }
}
