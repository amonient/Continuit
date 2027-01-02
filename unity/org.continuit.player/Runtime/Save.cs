using System;
using System.Text;

namespace Continuit
{
    // Saves refer to everything by ID, so that they still load after the story
    // was changed and exported again.
    public sealed partial class Playthrough
    {
        /// <summary>Everything needed to go on later, as text to put in a save file.</summary>
        public string Save()
        {
            var text = new StringBuilder("{\"continuitSave\":1,\"place\":");
            Json.Write(text, place == Place.Stuck ? reason.ToString() : place.ToString());
            if (scene >= 0)
            {
                text.Append(",\"scene\":");
                Json.Write(text, Story.Scenes[scene].Id);
            }
            // Where the story is stuck is kept as well, to go on from once it is mended.
            if (place == Place.Block || place == Place.Stuck && scene >= 0)
            {
                var steps = Story.Steps[scene].Steps;
                if (block < steps.Count)
                {
                    text.Append(",\"block\":");
                    Json.Write(text, steps[block].Id);
                }
                var exit = place == Place.Block || reason == StuckReason.Loop ? null
                    : block >= steps.Count ? "next"
                    : steps[block] is ChoiceStep || steps[block] is ChanceStep ? taken
                    : null;
                if (exit != null)
                {
                    text.Append(",\"exit\":");
                    Json.Write(text, exit);
                }
                if (waiting.Count > 0)
                {
                    text.Append(",\"waiting\":[");
                    for (var i = 0; i < waiting.Count; i++)
                    {
                        text.Append(i > 0 ? ",{\"scene\":" : "{\"scene\":");
                        Json.Write(text, Story.Scenes[waiting[i].Scene].Id);
                        text.Append(",\"block\":");
                        Json.Write(text, Story.Steps[waiting[i].Scene].Steps[waiting[i].Block].Id);
                        WriteHeard(text, waiting[i].Heard);
                        text.Append('}');
                    }
                    text.Append(']');
                }
            }
            WriteHeard(text, heard);
            if (playerName != null)
            {
                text.Append(",\"player\":");
                Json.Write(text, playerName);
            }
            if (answers.Count > 0)
            {
                text.Append(",\"answers\":{");
                var isFirst = true;
                foreach (var answer in answers)
                {
                    if (!isFirst) text.Append(',');
                    isFirst = false;
                    Json.Write(text, answer.Key);
                    text.Append(':');
                    Json.Write(text, answer.Value);
                }
                text.Append('}');
            }
            var varying = Story.Wordings.FindAll(w => w.Varies != Varies.No && w.Cases[0].Id != null);
            if (varying.Count > 0)
            {
                text.Append(",\"dice\":\"").Append(dice.ToString(System.Globalization.CultureInfo.InvariantCulture))
                    .Append("\",\"wordings\":{");
                foreach (var wording in varying)
                {
                    if (wording != varying[0]) text.Append(',');
                    Json.Write(text, wording.Id);
                    text.Append(':');
                    Json.Write(text, wording.Cases[turns[Story.Wordings.IndexOf(wording)]].Id);
                }
                text.Append('}');
            }
            text.Append(",\"values\":{");
            for (var i = 0; i < values.Length; i++)
            {
                if (i > 0) text.Append(',');
                var variable = Story.Variables[i];
                Json.Write(text, NameOf(variable));
                text.Append(':');
                // Positions in a list can change, so these are saved by ID.
                var held = variable.Kind == Kind.NpcArea && values[i] >= 0 ? Story.Areas[values[i]]
                    : variable.Kind == Kind.QuestStage ? GetQuestStage(variable.Id)
                    : null;
                if (held != null) Json.Write(text, held.Id);
                else text.Append(values[i].ToString(System.Globalization.CultureInfo.InvariantCulture));
            }
            return text.Append("}}").ToString();
        }

        /// <summary>
        /// Goes on from a save. When the story has changed since, anything new in
        /// it starts as in a new game. If the place the player was at is gone, they
        /// are put at the start of that scene, or in free roam without it. A scene that
        /// was to go on after a visit, at a place that is gone, is left instead. Where the
        /// story was stuck, it goes on if that was mended.
        /// </summary>
        /// <param name="asksChance">As when beginning a new game. It is not in the save.</param>
        /// <exception cref="FormatException">The text is not a save.</exception>
        public static Playthrough Load(Story story, string save, bool asksChance = false)
        {
            var json = Json.Read(save) as JsonObject;
            var saved = json?.Object("values");
            if (saved == null || json.Number("continuitSave") != 1)
                throw new FormatException("This is not a save that this player can read.");
            var loaded = new Playthrough(story, asksChance);
            loaded.Restore(json, saved);
            return loaded;
        }

        void Restore(JsonObject json, JsonObject saved)
        {
            for (var i = 0; i < values.Length; i++)
            {
                var variable = Story.Variables[i];
                values[i] = variable.Start;
                if (!saved.TryGetValue(NameOf(variable), out var value)) continue;
                if (value is string id)
                {
                    var index = variable.Kind == Kind.NpcArea
                        ? Story.AreaIndex(id)
                        : Story.StageIndex(variable.Id, id);
                    if (index >= 0) values[i] = index;
                }
                else values[i] = Within(variable, saved.Number(NameOf(variable)));
            }
            Expire();
            playerName = json.Text("player");
            foreach (var id in Story.Unanswered.Keys)
                if (json.Object("answers")?.Text(id) is string answer) answers[id] = answer;
            if (uint.TryParse(json.Text("dice"), out var rolled)) dice = rolled;
            for (var i = 0; i < turns.Length; i++)
            {
                var id = json.Object("wordings")?.Text(Story.Wordings[i].Id);
                var at = id == null ? -1 : Story.Wordings[i].Cases.FindIndex(one => one.Id == id);
                if (at >= 0 && Story.Wordings[i].Varies != Varies.No) turns[i] = at;
            }
            waiting.Clear();
            foreach (var visit in json.Objects("waiting"))
            {
                var from = Story.SceneIndex(visit.Text("scene"));
                if (from < 0) continue;
                var id = visit.Text("block");
                var at = Story.Steps[from].Steps.FindIndex(s => s.Id == id && s is VisitStep);
                if (at < 0) Count(from);
                else waiting.Add((from, at, ReadHeard(visit, from)));
            }

            var name = json.Text("place");
            scene = Story.SceneIndex(json.Text("scene"));
            heard = ReadHeard(json, scene);
            var wasStuck = Enum.TryParse<StuckReason>(name, out var why);
            if (wasStuck && why == StuckReason.NoStart)
            {
                if (Story.Start < 0) GetStuck(why, -1);
                else
                {
                    Arrive(Story.Start);
                    Run();
                }
            }
            else if (name == nameof(Place.Roaming) || scene < 0)
            {
                place = Place.Roaming;
                scene = -1;
                StopWaiting();
                Expire();
            }
            else if (name == nameof(Place.Ended)) place = Place.Ended;
            else if (wasStuck) TryAgain(json.Text("block"), json.Text("exit"));
            else
            {
                var id = json.Text("block");
                var steps = Story.Steps[scene].Steps;
                var index = steps.FindIndex(s => s.Id == id && (s is LineStep || s is ChoiceStep || s is ChanceStep));
                GoTo(scene, Math.Max(0, index));
                StopWaiting();
                Expire();
                // A game that asks for chance can save there, and may not ask any more.
                if (index < 0 || steps[index] is ChanceStep) Run();
            }
            Now = Look();
        }

        // Music is saved as the scene it began in, as the author can choose another file.
        void WriteHeard(StringBuilder text, int heard)
        {
            if (heard < 0) return;
            text.Append(",\"music\":");
            Json.Write(text, Story.Scenes[heard].Id);
        }

        /// <summary>Without it, as in an older save, it is what the scene itself plays.</summary>
        int ReadHeard(JsonObject json, int scene)
        {
            var heard = Story.SceneIndex(json.Text("music"));
            return heard < 0 && scene >= 0 && Story.Steps[scene].Music != null ? scene : heard;
        }

        /// <summary>
        /// Goes on from where the story was stuck. What the player picked there has done its
        /// changes already, so only where it leads is looked at again.
        /// </summary>
        void TryAgain(string id, string exit)
        {
            var steps = Story.Steps[scene].Steps;
            var index = id != null ? steps.FindIndex(s => s.Id == id) : exit == "next" ? steps.Count : 0;
            GoTo(scene, Math.Max(0, index));
            StopWaiting();
            Expire();
            var step = index >= 0 && index < steps.Count ? steps[index] : null;
            var option = (step as ChoiceStep)?.Options.Find(o => o.Id == exit);
            var outcome = (step as ChanceStep)?.Outcomes.Find(o => o.Id == exit);
            if (option != null || outcome != null)
            {
                taken = exit;
                Follow(option != null ? option.To : outcome.To);
            }
            Run();
        }

        static string NameOf(Variable variable) =>
            variable.Id.Length == 0 ? variable.Kind.ToString() : $"{variable.Kind} {variable.Id}";
    }
}
