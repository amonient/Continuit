using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Continuit
{
    /// <summary>
    /// Just enough JSON for stories and saves, so that the player needs no other
    /// package. Unity's own JsonUtility cannot read values of different types.
    /// </summary>
    internal sealed class Json
    {
        readonly string text;
        int at;

        Json(string text) => this.text = text;

        /// <summary>
        /// Gives a string, long, bool, null, JsonObject or List of these.
        /// </summary>
        public static object Read(string text)
        {
            if (text == null) throw new ArgumentNullException(nameof(text));
            var json = new Json(text);
            if (text.Length > 0 && text[0] == '\uFEFF') json.at = 1;
            var value = json.Value();
            json.Space();
            if (json.at < text.Length) throw json.Unexpected();
            return value;
        }

        object Value()
        {
            Space();
            if (at >= text.Length) throw Unexpected();
            switch (text[at])
            {
                case '{':
                    return Object();
                case '[':
                    return List();
                case '"':
                    return Text();
                case 't':
                    return Word("true", true);
                case 'f':
                    return Word("false", false);
                case 'n':
                    return Word("null", null);
                default:
                    return Number();
            }
        }

        JsonObject Object()
        {
            var fields = new JsonObject();
            at++;
            Space();
            if (Skip('}')) return fields;
            do
            {
                Space();
                if (at >= text.Length || text[at] != '"') throw Unexpected();
                var name = Text();
                Space();
                Expect(':');
                fields[name] = Value();
                Space();
            } while (Skip(','));
            Expect('}');
            return fields;
        }

        List<object> List()
        {
            var items = new List<object>();
            at++;
            Space();
            if (Skip(']')) return items;
            do
            {
                items.Add(Value());
                Space();
            } while (Skip(','));
            Expect(']');
            return items;
        }

        string Text()
        {
            var result = new StringBuilder();
            at++;
            while (at < text.Length)
            {
                var c = text[at++];
                if (c == '"') return result.ToString();
                if (c != '\\')
                {
                    result.Append(c);
                    continue;
                }
                if (at >= text.Length) break;
                switch (text[at++])
                {
                    case '"': result.Append('"'); break;
                    case '\\': result.Append('\\'); break;
                    case '/': result.Append('/'); break;
                    case 'b': result.Append('\b'); break;
                    case 'f': result.Append('\f'); break;
                    case 'n': result.Append('\n'); break;
                    case 'r': result.Append('\r'); break;
                    case 't': result.Append('\t'); break;
                    case 'u':
                        if (at + 4 > text.Length || !ushort.TryParse(text.Substring(at, 4),
                                NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out var code))
                            throw Unexpected();
                        result.Append((char)code);
                        at += 4;
                        break;
                    default:
                        at--;
                        throw Unexpected();
                }
            }
            throw Unexpected();
        }

        long Number()
        {
            var start = at;
            if (text[at] == '-') at++;
            while (at < text.Length && text[at] >= '0' && text[at] <= '9') at++;
            // Stories only hold whole numbers.
            if (long.TryParse(text.Substring(start, at - start), NumberStyles.AllowLeadingSign,
                    CultureInfo.InvariantCulture, out var number)) return number;
            at = start;
            throw Unexpected();
        }

        object Word(string word, object value)
        {
            if (string.CompareOrdinal(text, at, word, 0, word.Length) != 0) throw Unexpected();
            at += word.Length;
            return value;
        }

        void Space()
        {
            while (at < text.Length && (text[at] == ' ' || text[at] == '\n' || text[at] == '\r' || text[at] == '\t'))
                at++;
        }

        bool Skip(char c)
        {
            if (at >= text.Length || text[at] != c) return false;
            at++;
            return true;
        }

        void Expect(char c)
        {
            if (!Skip(c)) throw Unexpected();
        }

        FormatException Unexpected() => new FormatException(at >= text.Length
            ? "The JSON ends too soon."
            : $"The JSON has an unexpected '{text[at]}' at character {at + 1}.");

        public static void Write(StringBuilder result, string value)
        {
            result.Append('"');
            foreach (var c in value)
            {
                if (c == '"' || c == '\\') result.Append('\\').Append(c);
                else if (c < ' ') result.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                else result.Append(c);
            }
            result.Append('"');
        }
    }

    /// <summary>The fields of a JSON object. Fields that are left out read as empty.</summary>
    internal sealed class JsonObject : Dictionary<string, object>
    {
        public JsonObject() : base(StringComparer.Ordinal) { }

        public bool Has(string name) => TryGetValue(name, out var value) && value != null;

        public string Text(string name) => Get<string>(name);

        public bool Is(string name) => Get<object>(name) is bool value && value;

        /// <summary>Amounts beyond two billion count as two billion.</summary>
        public int Number(string name)
        {
            var value = Get<object>(name);
            if (value == null) return 0;
            if (!(value is long number)) throw Wrong(name);
            return (int)Math.Max(int.MinValue, Math.Min(int.MaxValue, number));
        }

        public JsonObject Object(string name) => Get<JsonObject>(name);

        public IEnumerable<JsonObject> Objects(string name)
        {
            foreach (var item in Get<List<object>>(name) ?? new List<object>())
                yield return item as JsonObject ?? throw Wrong(name);
        }

        T Get<T>(string name) where T : class
        {
            if (!TryGetValue(name, out var value) || value == null) return null;
            return value as T ?? throw Wrong(name);
        }

        static FormatException Wrong(string name) => new FormatException($"\"{name}\" does not hold what it should.");
    }
}
