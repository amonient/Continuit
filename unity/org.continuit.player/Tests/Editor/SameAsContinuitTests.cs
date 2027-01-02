using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;

namespace Continuit.Tests
{
    /// <summary>
    /// Plays stories along every route that Continuit's own engine recorded, and
    /// compares every situation on the way. The recordings are made by
    /// crates/continuit-core/tests/bundle.rs, in the folder that WALKS names.
    /// </summary>
    public class SameAsContinuitTests
    {
        static string Folder => Environment.GetEnvironmentVariable("WALKS");

        [Test]
        public void EverySampleAndRandomStoryPlaysTheSame()
        {
            if (string.IsNullOrEmpty(Folder)) Assert.Ignore("Set WALKS to a folder of recordings to run this.");
            var files = Directory.GetFiles(Folder, "*.json");
            Assert.That(files, Is.Not.Empty);
            int stories = 0, situations = 0, moves = 0;
            foreach (var file in files)
            {
                var number = 0;
                foreach (JsonObject walk in (List<object>)Json.Read(File.ReadAllText(file)))
                {
                    var name = $"{Path.GetFileName(file)} story {number++}";
                    Compare(walk, name, ref situations, ref moves);
                    stories++;
                }
            }
            TestContext.WriteLine($"{stories} stories, {situations} situations and {moves} moves are the same.");
        }

        [Test]
        public void EveryTextIsReadTheSame()
        {
            if (string.IsNullOrEmpty(Folder)) Assert.Ignore("Set WALKS to a folder of recordings to run this.");
            var list = (JsonObject)Json.Read(File.ReadAllText(Path.Combine(Folder, "text.list")));
            var values = list.Object("values");
            var wordings = list.Object("wordings");
            foreach (var one in list.Objects("texts"))
            {
                var runs = Text.Runs(one.Text("text"), new Text.Shown { Value = values.Text, Words = wordings.Text })
                    .Select(run => $"{run.Text}|{(run.Bold ? "b" : "")}{(run.Italic ? "i" : "")}");
                var expected = ((List<object>)one["runs"]).Cast<List<object>>()
                    .Select(run => $"{run[0]}|{(run.Count > 1 ? run[1] : "")}");
                Assert.That(runs, Is.EqualTo(expected), one.Text("text"));
            }
        }

        [Test]
        public void EveryAnswerIsJudgedTheSame()
        {
            if (string.IsNullOrEmpty(Folder)) Assert.Ignore("Set WALKS to a folder of recordings to run this.");
            var list = (List<object>)Json.Read(File.ReadAllText(Path.Combine(Folder, "answers.list")));
            Assert.That(list, Is.Not.Empty);
            foreach (var one in list.Cast<JsonObject>())
                Assert.That(Answers.Accept(one.Text("answers"), one.Text("typed")), Is.EqualTo(one.Is("is")),
                    $"{one.Text("typed")} for {one.Text("answers")}");
        }

        static void Compare(JsonObject walk, string name, ref int situations, ref int moves)
        {
            var story = Story.Parse(walk.Text("story"));
            var variables = ((List<object>)walk["variables"]).Cast<string>().ToList();
            var states = walk.Objects("states").ToList();
            var reached = new Playthrough[states.Count];
            reached[0] = new Playthrough(story, asksChance: true);
            reached[0].Vary((uint)(long)walk["seed"]);
            Check(reached[0], 0);
            for (var i = 0; i < states.Count; i++)
            {
                situations++;
                var next = ((List<object>)states[i]["next"]).Cast<List<object>>().ToList();
                Assert.That(Actions(reached[i].Now), Is.EqualTo(next.Select(n => n[0])), $"{name}, situation {i}");
                foreach (var move in next)
                {
                    // Every move is made after saving and loading, so a save that
                    // leaves something out cannot go unnoticed.
                    var play = Playthrough.Load(story, reached[i].Save(), asksChance: true);
                    Check(play, i);
                    Act(play, (string)move[0]);
                    moves++;
                    if (move[1] == null) continue;
                    var index = (int)(long)move[1];
                    Check(play, index, move.Count > 2 ? (List<object>)move[2] : null);
                    reached[index] = reached[index] ?? play;
                }
            }

            void Check(Playthrough play, int index, List<object> says = null)
            {
                var state = states[index];
                var expected = (List<object>)state["values"];
                if (Describe(play.Now) != state.Text("now"))
                    Assert.Fail($"{name}, situation {index}: {Describe(play.Now)} should be {state.Text("now")}");
                Assert.That(Says(play.Now), Is.EqualTo(says ?? (List<object>)state["says"]), $"{name}, situation {index}");
                for (var v = 0; v < variables.Count; v++)
                    if (Value(play, variables[v]) != (long)expected[v])
                        Assert.Fail($"{name}, situation {index}: {variables[v]} is {Value(play, variables[v])}, not {expected[v]}");
            }
        }

        static IEnumerable<string> Actions(Moment now)
        {
            switch (now)
            {
                case Line _: return new[] { "continue" };
                case Choice choice: return choice.Options.Select(o => o.Id);
                case Chance chance: return chance.Outcomes.Select(o => o.Id);
                case Roaming roaming: return roaming.Scenes.Select(s => s.Id);
                default: return new string[0];
            }
        }

        static void Act(Playthrough play, string action)
        {
            if (play.Now is Line) play.Continue();
            else if (play.Now is Choice) play.Pick(action);
            else if (play.Now is Chance) play.Take(action);
            else play.Enter(action);
        }

        /// <summary>What there is to read. Options are in the author's order, open or not.</summary>
        static IEnumerable<string> Says(Moment now)
        {
            switch (now)
            {
                case Line line: return new[] { line.Text };
                case Choice choice:
                    var options = choice.Options.Concat(choice.RuledOut).OrderBy(o => o.Id, StringComparer.Ordinal);
                    return new[] { choice.Prompt }.Concat(options.Select(o => o.Text));
                default: return new string[0];
            }
        }

        static string Describe(Moment now)
        {
            switch (now)
            {
                case Line line: return $"line {line.Scene.Id} {line.Id}";
                case Choice choice: return $"choice {choice.Scene.Id} {choice.Id}";
                case Chance chance: return $"chance {chance.Scene.Id} {chance.Id}";
                case Roaming _: return "roaming";
                case Ended ended: return $"ended {ended.Scene.Id}";
                default:
                    var reason = ((Stuck)now).Reason.ToString();
                    return $"stuck {char.ToLowerInvariant(reason[0])}{reason.Substring(1)} {now.Scene?.Id}".TrimEnd();
            }
        }

        /// <summary>Reads a value the way a game would, as the number Continuit has for it.</summary>
        static long Value(Playthrough play, string variable)
        {
            var parts = variable.Split(' ');
            var id = parts.ElementAtOrDefault(1);
            var story = play.Story;
            switch (parts[0])
            {
                case "flag": return play.GetFlag(id) ? 1 : 0;
                case "item": return play.GetItem(id);
                case "stat": return play.GetStat(id);
                case "faction": return play.GetFaction(id);
                case "npcStatus": return (int)play.GetNpcStatus(id);
                case "npcArea": return story.Areas.ToList().IndexOf(play.GetNpcArea(id));
                case "areaUnlocked": return play.IsAreaUnlocked(id) ? 1 : 0;
                case "questStatus": return (int)play.GetQuestStatus(id);
                case "questStage":
                    return Math.Max(0, ((Quest)story.Find(id)).Stages.ToList().IndexOf(play.GetQuestStage(id)));
                case "day": return play.Day;
                case "played":
                    // Continuit stops counting just past what the story asks about.
                    Assert.That(play.WasScenePlayed(id), Is.EqualTo(play.TimesScenePlayed(id) > 0));
                    return Math.Min(play.TimesScenePlayed(id), parts.Length > 2 ? int.Parse(parts[2]) : 1);
                case "expired": return play.HasExpired(id) ? 1 : 0;
                default: throw new ArgumentException(variable);
            }
        }
    }
}
