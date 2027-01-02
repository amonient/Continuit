namespace Continuit
{
    /// <summary>
    /// What counts as a space in Continuit, which is not quite the same as in C#. U+0085 is none
    /// there, and U+FEFF is one.
    /// </summary>
    internal static class Spaces
    {
        internal static bool IsSpace(char sign) =>
            sign == '\uFEFF' || (sign != '\u0085' && char.IsWhiteSpace(sign));

        internal static bool IsBlank(string text) => string.IsNullOrEmpty(text) || Strip(text) == "";

        /// <summary>Without the spaces around it.</summary>
        internal static string Strip(string text)
        {
            var from = 0;
            var to = text.Length;
            while (from < to && IsSpace(text[from])) from++;
            while (to > from && IsSpace(text[to - 1])) to--;
            return text.Substring(from, to - from);
        }
    }
}
