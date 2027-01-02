using System;
using System.Linq;
using NUnit.Framework;

namespace Continuit.Tests
{
    public class PlaythroughTests
    {
        const string World = @"
            ""flags"": [{""id"": ""flg_a"", ""name"": ""A""}],
            ""items"": [{""id"": ""itm_rope"", ""name"": ""Rope"", ""start"": 1, ""max"": 3}],
            ""stats"": [{""id"": ""stt_nerve"", ""name"": ""Nerve"", ""min"": -2, ""start"": 0, ""max"": 2}],
            ""factions"": [{""id"": ""fac_guild"", ""name"": ""Guild"", ""min"": 0, ""start"": 0, ""max"": 9}],
            ""areas"": [{""id"": ""are_quay"", ""name"": ""Quay"", ""unlocked"": true}, {""id"": ""are_mill"", ""name"": ""Mill""}],
            ""npcs"": [{""id"": ""npc_mara"", ""name"": ""Mara"", ""area"": ""are_quay""}],
            ""quests"": [{""id"": ""qst_bell"", ""name"": ""Bell"",
                ""availability"": {""until"": {""type"": ""day"", ""compare"": "">="", ""value"": 3}},
                ""stages"": [{""id"": ""stg_ask"", ""name"": ""Ask""}, {""id"": ""stg_dive"", ""name"": ""Dive""}]}]";

        const string Scenes = @"
            {""id"": ""scn_a"", ""name"": ""Quay"", ""area"": ""are_quay"", ""quest"": ""qst_bell"", ""presence"": ""remote"",
             ""next"": ""leave"", ""blocks"": [
                {""type"": ""dialogue"", ""id"": ""blk_1"", ""speaker"": {""npc"": ""npc_mara""}, ""emotion"": ""wary"",
                 ""text"": ""Tide\u2019s \""out\"".\n\ud83d\udd14""},
                {""type"": ""dialogue"", ""id"": ""blk_2"", ""speaker"": ""player"", ""presence"": ""flashback"", ""text"": ""Then we walk.""},
                {""type"": ""choice"", ""id"": ""blk_3"", ""prompt"": ""Well?"", ""options"": [
                    {""id"": ""opt_yes"", ""text"": ""Yes"", ""to"": ""continue""},
                    {""id"": ""opt_no"", ""text"": ""No"", ""to"": ""continue"",
                     ""when"": {""type"": ""flag"", ""flag"": ""flg_a"", ""is"": true}}]}]},
            {""id"": ""scn_b"", ""name"": ""Mill"", ""area"": ""are_mill"", ""open"": {}, ""next"": ""ending""}";

        static string Bundle(string scenes = Scenes, string extra = "") =>
            $@"{{""continuit"": 2, ""name"": ""Test"", ""start"": ""scn_a"", ""lastDay"": 5, {extra} ""world"": {{{World}}}, ""scenes"": [{scenes}]}}";

        static Playthrough New() => new Playthrough(Story.Parse(Bundle()));

        [Test]
        public void ShowsAllThereIsToALine()
        {
            var play = New();
            var line = (Line)play.Now;
            Assert.That(line.Text, Is.EqualTo("Tide\u2019s \"out\".\n\U0001F514"));
            Assert.That((line.Speaker, line.Npc.Name, line.Emotion, line.Presence),
                Is.EqualTo((SpeakerKind.Npc, "Mara", "wary", Presence.Remote)));
            Assert.That((line.Scene.Name, line.Scene.Area.Name, line.Scene.Quest.Name), Is.EqualTo(("Quay", "Quay", "Bell")));
            play.Continue();
            line = (Line)play.Now;
            Assert.That((line.Speaker, line.Npc, line.Emotion, line.Presence),
                Is.EqualTo((SpeakerKind.Player, (Named)null, "", Presence.Flashback)));
        }

        [Test]
        public void TakesAnAnswerThatIsTyped()
        {
            Playthrough Ask(string more)
            {
                var scene = @"{""id"": ""scn_a"", ""name"": """", ""blocks"": [{""type"": ""choice"", ""id"": ""blk_1"", ""typed"": true,
                    ""options"": [" + more + @"{""id"": ""opt_rope"", ""text"": ""{itm_rope}, one rope"", ""to"": {""scene"": ""scn_b""}},
                        {""id"": ""opt_flag"", ""text"": ""secret"", ""to"": {""scene"": ""scn_b""},
                         ""when"": {""type"": ""flag"", ""flag"": ""flg_a"", ""is"": true}}]}]},
                    {""id"": ""scn_b"", ""name"": """", ""next"": ""ending""}, {""id"": ""scn_c"", ""name"": """", ""next"": ""leave""}";
                return new Playthrough(Story.Parse(Bundle(scene).Replace(@"""continuit"": 2", @"""continuit"": 5")));
            }
            var play = Ask("");
            Assert.That(((Choice)play.Now).IsTyped);
            foreach (var wrong in new[] { null, " ", "two", "secret" }) Assert.That(play.Answer(wrong), Is.False);
            Assert.That(play.Now, Is.InstanceOf<Choice>());
            Assert.That(play.Answer(" One ROPE!"));
            Assert.That(play.Now, Is.InstanceOf<Ended>());
            Assert.Throws<InvalidOperationException>(() => play.Answer("1"));
            play = Ask("");
            Assert.That(play.Answer("1") && play.Now is Ended);

            // What is right goes before any other answer, wherever that is in the list.
            const string other = @"{""id"": ""opt_other"", ""text"": """", ""anyOther"": true, ""to"": {""scene"": ""scn_c""}},";
            play = Ask(other);
            Assert.That(play.Answer("1") && play.Now is Ended);
            play = Ask(other);
            Assert.That(play.Answer(""), Is.False);
            Assert.That(play.Answer("two") && play.Now is Stuck);
        }

        [Test]
        public void RemembersWhatWasTyped()
        {
            const string scene = @"{""id"": ""scn_a"", ""name"": """", ""next"": ""ending"", ""blocks"": [
                {""type"": ""choice"", ""id"": ""blk_1"", ""prompt"": ""Not {ans_ship}?"", ""typed"": true, ""keep"": ""ans_ship"",
                 ""options"": [{""id"": ""opt_any"", ""text"": """", ""anyOther"": true, ""to"": ""continue""}]},
                {""type"": ""dialogue"", ""id"": ""blk_2"", ""speaker"": ""narrator"", ""text"": ""The *{ans_ship}* sails.""}]}";
            var bundle = Bundle(scene, @"""translations"": {""fr"": {""ans_ship"": ""le bateau""}},")
                .Replace(@"""continuit"": 2", @"""continuit"": 5")
                .Replace(@"""flags"":", @"""answers"": [{""id"": ""ans_ship"", ""name"": ""Ship"", ""start"": ""the boat""}], ""flags"":");
            var play = new Playthrough(Story.Parse(bundle));
            Assert.That(((Choice)play.Now).Prompt, Is.EqualTo("Not the boat?"));
            Assert.That(((Choice)new Playthrough(Story.Parse(bundle, "fr")).Now).Prompt, Is.EqualTo("Not le bateau?"));
            var before = play.Copy();
            Assert.That(play.Answer(@" The *Petrel* \"));
            Assert.That(((Line)play.Now).Text, Is.EqualTo(@"The The *Petrel* \ sails."));
            Assert.That(((Line)Playthrough.Load(play.Story, play.Save()).Now).Text, Is.EqualTo(@"The The *Petrel* \ sails."));
            Assert.That(before.GetAnswer("ans_ship"), Is.EqualTo("the boat"));
            play.SetAnswer("ans_ship", "Gull");
            Assert.That(((Line)play.Now).Text, Is.EqualTo("The Gull sails."));
            play.SetAnswer("ans_ship", null);
            Assert.That(play.GetAnswer("ans_ship"), Is.EqualTo("the boat"));
            Assert.Throws<ArgumentException>(() => play.GetAnswer("ans_gone"));
        }

        [Test]
        public void SaysHowLongThereIsForAChoice()
        {
            Choice Timed(string option, string flag = null)
            {
                var limit = $@"""prompt"": ""Well?"", ""timeLimit"": {{""seconds"": 8, ""option"": ""{option}""}}";
                var play = new Playthrough(Story.Parse(Bundle(Scenes.Replace(@"""prompt"": ""Well?""", limit))));
                if (flag != null) play.SetFlag(flag, true);
                play.Continue();
                play.Continue();
                return (Choice)play.Now;
            }
            var choice = Timed("opt_yes");
            Assert.That((choice.TimeLimit, choice.TimeUp), Is.EqualTo((8, choice.Options[0])));
            // Time never picks what is ruled out, or not there.
            Assert.That((Timed("opt_no").TimeLimit, Timed("opt_no").TimeUp), Is.EqualTo((0, (Option)null)));
            Assert.That(Timed("opt_no", "flg_a").TimeUp.Id, Is.EqualTo("opt_no"));
            Assert.That(Timed("opt_gone").TimeLimit, Is.EqualTo(0));
        }

        [Test]
        public void PutsValuesAndTheNameInWhatIsSaid()
        {
            var scenes = Scenes.Replace("Then we walk.", "**{player}**: {itm_rope} < 2 on day {day}, {itm_gone}.")
                .Replace("Well?", "*{stt_nerve}*").Replace("Yes", "{fac_guild}");
            var play = new Playthrough(Story.Parse(Bundle(scenes, "\"playerName\": \"Wren\",")));
            play.Continue();
            Assert.That(((Line)play.Now).Text, Is.EqualTo("Wren: 1 < 2 on day 1, {itm_gone}."));
            play.PlayerName = " <b>*Ash* ";
            play.GiveItem("itm_rope");
            Assert.That(((Line)play.Now).RichText, Is.EqualTo(
                "<b><noparse><</noparse>b>*Ash*</b>: 2 <noparse><</noparse> 2 on day 1, {itm_gone}."));

            // The name is kept, and a game can go back to the one in the story.
            play = Playthrough.Load(play.Story, play.Save()).Copy();
            Assert.That(play.PlayerName, Is.EqualTo("<b>*Ash*"));
            play.PlayerName = "";
            Assert.That(Playthrough.Load(play.Story, play.Save()).PlayerName, Is.EqualTo("Wren"));
            Assert.That(play.Fill("{player} hat *{itm_rope}*"), Is.EqualTo("Wren hat 2"));
            Assert.That(play.Fill("*{day}*", rich: true), Is.EqualTo("<i>1</i>"));

            play.Continue();
            var choice = (Choice)play.Now;
            Assert.That((choice.Prompt, choice.RichPrompt, choice.Options[0].Text), Is.EqualTo(("0", "<i>0</i>", "0")));
        }

        [Test]
        public void SaysWhatDependsOnWhatHappened()
        {
            var bundle = Bundle(Scenes.Replace("Then we walk.", "So, {wrd_kit} on day {day}."),
                    "\"translations\": {\"fr\": {\"cas_two\": \"{itm_rope} cordes\"}},")
                .Replace("\"world\": {", @"""world"": { ""wordings"": [{""id"": ""wrd_kit"", ""name"": ""Kit"", ""text"": ""*a* rope"",
                    ""cases"": [{""id"": ""cas_two"", ""text"": ""{itm_rope} ropes"",
                        ""when"": {""type"": ""item"", ""item"": ""itm_rope"", ""compare"": "">"", ""value"": 1}}]}],");
            var play = new Playthrough(Story.Parse(bundle));
            play.Continue();
            Assert.That(((Line)play.Now).RichText, Is.EqualTo("So, <i>a</i> rope on day 1."));
            play.GiveItem("itm_rope");
            Assert.That(((Line)play.Now).Text, Is.EqualTo("So, 2 ropes on day 1."));
            Assert.That(play.Fill("{wrd_kit}{wrd_gone}"), Is.EqualTo("2 ropes{wrd_gone}"));
            play = new Playthrough(Story.Parse(bundle, "fr"));
            play.GiveItem("itm_rope");
            Assert.That(play.Fill("{wrd_kit}"), Is.EqualTo("2 cordes"));
        }

        /// <summary>Goes around until the rope is gone, which three in four times takes longer.</summary>
        const string Dice = @"
            {""id"": ""scn_a"", ""name"": ""Quay"", ""next"": {""scene"": ""scn_a""}, ""blocks"": [
                {""type"": ""chance"", ""id"": ""blk_1"", ""when"": {""type"": ""item"", ""item"": ""itm_rope"", ""compare"": "">="", ""value"": 1},
                 ""outcomes"": [
                    {""id"": ""out_lost"", ""weight"": 1, ""to"": ""continue"",
                     ""effects"": [{""type"": ""takeItem"", ""item"": ""itm_rope"", ""count"": 1}]},
                    {""id"": ""out_kept"", ""weight"": 3, ""to"": ""continue""}]},
                {""type"": ""dialogue"", ""id"": ""blk_2"", ""speaker"": ""narrator"", ""text"": ""{itm_rope}""}]}";

        [Test]
        public void RollsByTheOdds()
        {
            var story = Story.Parse(Bundle(Dice));
            var lost = Enumerable.Range(0, 4000).Count(_ => ((Line)new Playthrough(story).Now).Text == "0");
            Assert.That(lost, Is.InRange(800, 1200));
        }

        [Test]
        public void LeavesChanceToAGameThatAsks()
        {
            var story = Story.Parse(Bundle(Dice));
            var play = new Playthrough(story, asksChance: true);
            var chance = (Chance)play.Now;
            Assert.That(chance.Outcomes.Select(o => (o.Id, o.Weight)), Is.EqualTo(new[] { ("out_lost", 1), ("out_kept", 3) }));
            Assert.Throws<InvalidOperationException>(() => play.Take("out_gone"));
            Assert.Throws<InvalidOperationException>(() => play.Continue());

            // It still asks after a copy, and a save can go on in a game that does not.
            var save = play.Save();
            Assert.That(Playthrough.Load(story, save).Now, Is.InstanceOf<Line>());
            play = play.Copy();
            play.Take("out_kept");
            Assert.That(((Line)play.Now).Text, Is.EqualTo("1"));
            play.Continue();
            play.Take("out_lost");
            play.Continue();
            Assert.That(((Line)play.Now).Text, Is.EqualTo("0"));

            var empty = Story.Parse(Bundle(@"{""id"": ""scn_a"", ""blocks"": [{""type"": ""chance"", ""id"": ""blk_1"", ""outcomes"": []}]}"));
            Assert.That(((Stuck)new Playthrough(empty).Now).Reason, Is.EqualTo(StuckReason.NoOption));
        }

        /// <summary>A quay that visits a shop, which returns by way of its till.</summary>
        const string Visits = @"
            {""id"": ""scn_a"", ""name"": ""Quay"", ""next"": ""ending"", ""blocks"": [
                {""type"": ""visit"", ""id"": ""blk_1"", ""scene"": ""scn_shop"",
                 ""when"": {""type"": ""flag"", ""flag"": ""flg_a"", ""is"": true}},
                {""type"": ""visit"", ""id"": ""blk_2"", ""scene"": ""scn_shop""},
                {""type"": ""dialogue"", ""id"": ""blk_3"", ""speaker"": ""narrator"", ""text"": ""Back.""}]},
            {""id"": ""scn_shop"", ""name"": ""Shop"", ""next"": {""scene"": ""scn_till""}, ""blocks"": [
                {""type"": ""dialogue"", ""id"": ""blk_4"", ""speaker"": ""narrator"", ""text"": ""Rope?""}]},
            {""id"": ""scn_till"", ""name"": ""Till"", ""next"": ""return"", ""blocks"": [
                {""type"": ""dialogue"", ""id"": ""blk_5"", ""speaker"": ""narrator"", ""text"": ""Thanks.""}]}";

        [Test]
        public void ComesBackFromAVisitAlsoAfterASave()
        {
            var play = new Playthrough(Story.Parse(Bundle(Visits)));
            Assert.That(((Line)play.Now).Id, Is.EqualTo("blk_4"));
            var copy = play.Copy();
            play = Playthrough.Load(play.Story, play.Save());
            play.Continue();
            Assert.That(play.WasScenePlayed("scn_shop"), Is.True);
            Assert.That(play.WasScenePlayed("scn_a"), Is.False);
            play.Continue();
            Assert.That(((Line)play.Now).Id, Is.EqualTo("blk_3"));
            copy.Continue();
            copy.Continue();
            Assert.That(((Line)copy.Now).Id, Is.EqualTo("blk_3"));
            copy.Continue();
            Assert.That(copy.Now, Is.InstanceOf<Ended>());
        }

        [Test]
        public void KnowsWhatIsHeardAlsoAfterAVisitAndASave()
        {
            const string scenes = @"{""id"": ""scn_a"", ""name"": """", ""music"": {""file"": ""rain.mp3""}, ""next"": {""scene"": ""scn_b""}, ""blocks"": [
                    {""type"": ""dialogue"", ""id"": ""blk_1"", ""speaker"": ""narrator"", ""text"": """", ""sound"": ""bell.ogg""},
                    {""type"": ""visit"", ""id"": ""blk_2"", ""scene"": ""scn_shop""},
                    {""type"": ""dialogue"", ""id"": ""blk_3"", ""speaker"": ""narrator"", ""text"": """"}]},
                {""id"": ""scn_shop"", ""name"": """", ""music"": {""file"": ""shop.mp3""}, ""next"": ""return"", ""blocks"": [
                    {""type"": ""dialogue"", ""id"": ""blk_4"", ""speaker"": ""narrator"", ""text"": """"}]},
                {""id"": ""scn_b"", ""name"": """", ""next"": {""scene"": ""scn_c""}, ""blocks"": [
                    {""type"": ""dialogue"", ""id"": ""blk_5"", ""speaker"": ""narrator"", ""text"": """"}]},
                {""id"": ""scn_c"", ""name"": """", ""music"": ""silence"", ""next"": ""leave"", ""blocks"": [
                    {""type"": ""dialogue"", ""id"": ""blk_6"", ""speaker"": ""narrator"", ""text"": """"}]}";
            var play = new Playthrough(Story.Parse(Bundle(scenes)));
            Playthrough Loaded(string changed = scenes, Func<string, string> edit = null) =>
                Playthrough.Load(Story.Parse(Bundle(changed)), edit == null ? play.Save() : edit(play.Save()));

            Assert.That((play.Music, ((Line)play.Now).Sound, play.Moves), Is.EqualTo(("rain.mp3", "bell.ogg", 0)));
            play.SetFlag("flg_a", true);
            Assert.That(play.Moves, Is.EqualTo(0), "the line is not a new one");
            play.Continue();
            Assert.That((play.Music, ((Line)play.Now).Sound, play.Moves), Is.EqualTo(("shop.mp3", (string)null, 1)));
            var copy = play.Copy();
            Assert.That((copy.Music, copy.Moves), Is.EqualTo(("shop.mp3", 1)));
            play = Loaded();
            Assert.That(play.Music, Is.EqualTo("shop.mp3"));
            // A save from before there was any sound.
            var old = Loaded(edit: save => System.Text.RegularExpressions.Regex.Replace(save, @",""music"":""\w+""", ""));
            Assert.That(old.Music, Is.EqualTo("shop.mp3"));
            old.Continue();
            Assert.That(old.Music, Is.EqualTo("rain.mp3"));
            play.Continue();
            copy.Continue();
            Assert.That((play.Music, copy.Music), Is.EqualTo(("rain.mp3", "rain.mp3")));
            play.Continue();
            play = Loaded();
            Assert.That((((Line)play.Now).Id, play.Music), Is.EqualTo(("blk_5", "rain.mp3")));
            // The author chose another since, or took the scene away.
            Assert.That(Loaded(scenes.Replace("rain.mp3", "wind.mp3")).Music, Is.EqualTo("wind.mp3"));
            Assert.That(Loaded(scenes.Replace("scn_a", "scn_new")).Music, Is.Null);
            play.Continue();
            Assert.That((play.Music, Loaded().Music), Is.EqualTo(((string)null, (string)null)));
            play.Continue();
            Assert.That((play.Music, Loaded().Music), Is.EqualTo(((string)null, (string)null)));
        }

        [Test]
        public void LeavesASceneThatItCanNoLongerComeBackTo()
        {
            var play = new Playthrough(Story.Parse(Bundle(Visits)));
            var save = play.Save();
            foreach (var changed in new[]
                     {
                         Visits.Replace("blk_2", "blk_other"), // The visit is gone.
                         Visits.Replace(@"""return""", @"""leave"""), // The shop returns no more.
                         Visits.Replace(@"""scn_shop"", ""name""", @"""scn_new"", ""name"""), // The shop is gone.
                     })
            {
                var loaded = Playthrough.Load(Story.Parse(Bundle(changed)), save);
                Assert.That(loaded.WasScenePlayed("scn_a"), Is.True);
                while (loaded.Now is Line) loaded.Continue();
                Assert.That(((Stuck)loaded.Now).Reason, Is.EqualTo(StuckReason.NothingOpen));
            }
        }

        [Test]
        public void CountsAndLetsOptionsGoAlsoAfterASave()
        {
            const string scenes = @"{""id"": ""scn_a"", ""name"": """", ""open"": {}, ""repeatable"": true, ""blocks"": [
                {""type"": ""choice"", ""id"": ""blk_1"", ""options"": [
                    {""id"": ""opt_ask"", ""text"": ""Ask"", ""once"": true, ""to"": {""scene"": ""scn_a""}},
                    {""id"": ""opt_go"", ""text"": ""Go"", ""to"": ""leave""}]}]},
                {""id"": ""scn_b"", ""name"": """", ""next"": ""ending"", ""open"": {""when"":
                    {""type"": ""timesPlayed"", ""scene"": ""scn_a"", ""compare"": "">"", ""value"": 2}}}";
            var play = new Playthrough(Story.Parse(Bundle(scenes).Replace(@"""continuit"": 2", @"""continuit"": 6")));
            Assert.That(((Choice)play.Now).Options.Count, Is.EqualTo(2));
            play.Pick("opt_ask");
            play = Playthrough.Load(play.Story, play.Save());
            var choice = (Choice)play.Now;
            // It is gone for good, so there is no use in showing it as something to come back for.
            Assert.That((choice.Options.Single().Id, choice.RuledOut.Count), Is.EqualTo(("opt_go", 0)));
            for (var times = 2; times < 5; times++)
            {
                play.Pick("opt_go");
                play = Playthrough.Load(play.Story, play.Save());
                Assert.That(play.TimesScenePlayed("scn_a"), Is.EqualTo(times));
                Assert.That(((Roaming)play.Now).Scenes.Count, Is.EqualTo(times > 2 ? 2 : 1));
                play.Enter("scn_a");
            }
        }

        [Test]
        public void TellsWhichOptionsAreRuledOut()
        {
            var play = New();
            play.Continue();
            play.Continue();
            var choice = (Choice)play.Now;
            Assert.That(choice.Prompt, Is.EqualTo("Well?"));
            Assert.That(choice.Options.Select(o => o.Text), Is.EqualTo(new[] { "Yes" }));
            Assert.That(choice.RuledOut.Select(o => o.Text), Is.EqualTo(new[] { "No" }));
            Assert.Throws<InvalidOperationException>(() => play.Pick("opt_no"));
            Assert.Throws<InvalidOperationException>(() => play.Continue());
            Assert.Throws<InvalidOperationException>(() => play.Enter("scn_b"));

            // The game changes something, and the same choice has more to pick.
            play.SetFlag("flg_a", true);
            play.Pick("opt_no");
            Assert.That(((Stuck)play.Now).Reason, Is.EqualTo(StuckReason.NothingOpen));
            play.SetAreaUnlocked("are_mill", true);
            play.Enter(((Roaming)play.Now).Scenes.Single());
            Assert.That(((Ended)play.Now).Scene.Name, Is.EqualTo("Mill"));
        }

        [Test]
        public void ChangesFromTheGameFollowTheSameRules()
        {
            var play = New();
            var changes = 0;
            play.Changed += () => changes++;
            play.GiveItem("itm_rope", 9);
            Assert.That(play.GetItem("itm_rope"), Is.EqualTo(3));
            play.TakeItem("itm_rope", int.MinValue);
            play.TakeItem("itm_rope", int.MaxValue);
            Assert.That(play.GetItem("itm_rope"), Is.EqualTo(0));
            play.AdjustStat("stt_nerve", -9);
            play.AdjustFaction("fac_guild", 4);
            Assert.That((play.GetStat("stt_nerve"), play.GetFaction("fac_guild")), Is.EqualTo((-2, 4)));
            play.MoveNpc("npc_mara", "are_mill");
            Assert.That(play.GetNpcArea("npc_mara").Name, Is.EqualTo("Mill"));
            play.MoveNpc("npc_mara", null);
            play.SetNpcStatus("npc_mara", NpcStatus.Dead);
            Assert.That((play.GetNpcArea("npc_mara"), play.GetNpcStatus("npc_mara")), Is.EqualTo(((Named)null, NpcStatus.Dead)));

            play.SetQuestStage("qst_bell", "stg_dive");
            Assert.That((play.GetQuestStatus("qst_bell"), play.GetQuestStage("qst_bell").Name),
                Is.EqualTo((QuestStatus.Active, "Dive")));
            // On day 3 the quest runs out, and fails because it was active.
            play.AdvanceDay(2);
            Assert.That((play.Day, play.HasExpired("qst_bell"), play.GetQuestStatus("qst_bell")),
                Is.EqualTo((3, true, QuestStatus.Failed)));
            play.SetQuestStatus("qst_bell", QuestStatus.Active);
            Assert.That(play.GetQuestStatus("qst_bell"), Is.EqualTo(QuestStatus.Failed));
            Assert.That(changes, Is.EqualTo(11));
        }

        [Test]
        public void SaysWhatIsNotInTheStory()
        {
            var play = New();
            Assert.That(Assert.Throws<ArgumentException>(() => play.GetFlag("flg_z")).Message,
                Is.EqualTo("The story has no flag \"flg_z\"."));
            Assert.Throws<ArgumentException>(() => play.GetFlag(null));
            Assert.Throws<ArgumentException>(() => play.MoveNpc("npc_mara", "are_z"));
            Assert.Throws<ArgumentException>(() => play.SetQuestStage("qst_bell", "stg_z"));
            Assert.Throws<ArgumentException>(() => play.HasExpired("npc_mara"));
            Assert.Throws<ArgumentOutOfRangeException>(() => play.AdvanceDay(-1));
            Assert.That(play.HasExpired("scn_a"), Is.False);
        }

        [Test]
        public void ACopyGoesOnSeparately()
        {
            var play = New();
            var before = play.Copy();
            play.Continue();
            play.SetFlag("flg_a", true);
            Assert.That((before.Now as Line)?.Id, Is.EqualTo("blk_1"));
            Assert.That(before.GetFlag("flg_a"), Is.False);
        }

        [Test]
        public void ASaveWhereTheStoryWasStuckGoesOnOnceItIsMended()
        {
            const string broken = @"
                {""id"": ""scn_a"", ""blocks"": [
                    {""type"": ""visit"", ""id"": ""blk_1"", ""scene"": ""scn_b""},
                    {""type"": ""dialogue"", ""id"": ""blk_2"", ""speaker"": ""narrator"", ""text"": ""{itm_rope}""}]},
                {""id"": ""scn_b"", ""next"": ""return"", ""blocks"": [
                    {""type"": ""choice"", ""id"": ""blk_3"", ""options"": [{""id"": ""opt_a"", ""text"": ""Take it"", ""to"": ""unset"",
                        ""effects"": [{""type"": ""giveItem"", ""item"": ""itm_rope"", ""count"": 1}]}]}]}";
            var mended = broken.Replace(@"""unset""", @"""continue""");
            var play = new Playthrough(Story.Parse(Bundle(broken)));
            play.Pick("opt_a");
            Assert.That(((Stuck)play.Now).Reason, Is.EqualTo(StuckReason.Undecided));
            var had = play.GetItem("itm_rope");

            // Nothing is different while the story is the same.
            play = Playthrough.Load(play.Story, play.Save()).Copy();
            Assert.That(((Stuck)play.Now).Reason, Is.EqualTo(StuckReason.Undecided));
            // It goes on from what was picked, which is not done again.
            var save = play.Save();
            play = Playthrough.Load(Story.Parse(Bundle(mended)), save);
            Assert.That(((Line)play.Now).Text, Is.EqualTo(had.ToString()));
            // What was picked is gone.
            play = Playthrough.Load(Story.Parse(Bundle(mended.Replace("opt_a", "opt_b"))), save);
            Assert.That(play.Now, Is.InstanceOf<Choice>());

            // At the end of a scene. A save from before had only the scene.
            play.Pick("opt_b");
            Assert.That(play.Now, Is.InstanceOf<Line>());
            play.Continue();
            Assert.That(((Stuck)play.Now).Reason, Is.EqualTo(StuckReason.Undecided));
            save = play.Save();
            var ends = mended.Replace(@"{""id"": ""scn_a"",", @"{""id"": ""scn_a"", ""next"": ""ending"",");
            Assert.That(Playthrough.Load(Story.Parse(Bundle(ends)), save).Now, Is.InstanceOf<Ended>());
            Assert.That(save, Does.Contain(@",""exit"":""next"""));
            play = Playthrough.Load(Story.Parse(Bundle(ends)), save.Replace(@",""exit"":""next""", ""));
            Assert.That(play.Now, Is.InstanceOf<Choice>());
        }

        [Test]
        public void ASaveOutlivesChangesToTheStory()
        {
            var play = New();
            play.GiveItem("itm_rope", 2);
            play.MoveNpc("npc_mara", "are_mill");
            play.SetQuestStage("qst_bell", "stg_dive");
            play.Continue();
            var save = play.Save();

            // Areas and stages now come in another order, the most rope is less, a
            // flag is new, and the line the player was at is gone.
            var changed = Bundle()
                .Replace(@"{""id"": ""are_quay""", @"{""id"": ""are_new"", ""name"": """"}, {""id"": ""are_quay""")
                .Replace(@"{""id"": ""stg_ask""", @"{""id"": ""stg_new"", ""name"": """"}, {""id"": ""stg_ask""")
                .Replace(@"""max"": 3", @"""max"": 2")
                .Replace(@"""flags"": [", @"""flags"": [{""id"": ""flg_new"", ""name"": """", ""start"": true},")
                .Replace("blk_2", "blk_other");
            var loaded = Playthrough.Load(Story.Parse(changed), save);
            Assert.That(loaded.GetItem("itm_rope"), Is.EqualTo(2));
            Assert.That(loaded.GetNpcArea("npc_mara").Name, Is.EqualTo("Mill"));
            Assert.That(loaded.GetQuestStage("qst_bell").Name, Is.EqualTo("Dive"));
            Assert.That(loaded.GetFlag("flg_new"), Is.True);
            Assert.That(((Line)loaded.Now).Id, Is.EqualTo("blk_1"));

            // Without the scene, the player is let out of it.
            var gone = Playthrough.Load(Story.Parse(Bundle().Replace("scn_a", "scn_c")), save);
            Assert.That(((Stuck)gone.Now).Reason, Is.EqualTo(StuckReason.NothingOpen));
        }

        [Test]
        public void HasWhatTheAuthorAdded()
        {
            var text = Bundle(Scenes.Replace("\"name\": \"Mill\",", "\"name\": \"Mill\", \"details\": [{\"name\": \"Camera\", \"text\": \"Wide\"}],"))
                .Replace("\"name\": \"Mara\",", @"""name"": ""Mara"", ""details"": [
                    {""name"": ""Portrait"", ""text"": ""mara.png""}, {""name"": """", ""text"": ""x""}, {""name"": ""Portrait"", ""text"": ""b""}],");
            var story = Story.Parse(text);
            Assert.That(story.Find("npc_mara").Details["Portrait"], Is.EqualTo("mara.png"));
            Assert.That(story.Find("npc_mara").Details, Has.Count.EqualTo(1));
            Assert.That(story.Find("scn_b").Details["Camera"], Is.EqualTo("Wide"));
            Assert.That(story.Find("itm_rope").Details, Is.Empty);
        }

        [Test]
        public void CanBeReadInAnotherLanguage()
        {
            var text = Bundle(extra: @"""language"": ""en-GB"", ""translations"": {""pl"": {}, ""fr"": {
                ""name"": ""Essai"", ""npc_mara"": ""Marie"", ""stg_ask"": ""Demander"", ""are_quay"": ""Quai"",
                ""blk_2"": ""Puis {player} marche, *{itm_rope}*."", ""blk_3"": ""Alors ?"", ""opt_yes"": ""Oui"",
                ""page:player"": ""Joueur"", ""emotion:wary"": ""méfiante"", ""blk_1"": """"}},");
            var story = Story.Parse(text, "fr");
            Assert.That(story.Languages, Is.EqualTo(new[] { "en-GB", "pl", "fr" }));
            Assert.That((story.Language, story.Name, story.Quests[0].Stages[0].Name), Is.EqualTo(("fr", "Essai", "Demander")));

            // What is not translated is as the author wrote it, and emotions are for the game.
            var play = new Playthrough(story);
            var line = (Line)play.Now;
            Assert.That(line.Text, Does.StartWith("Tide"));
            Assert.That((line.Npc.Name, line.Emotion, line.Scene.Name, line.Scene.Area.Name),
                Is.EqualTo(("Marie", "wary", "Quay", "Quai")));
            play.Continue();
            Assert.That(((Line)play.Now).RichText, Is.EqualTo("Puis Joueur marche, <i>1</i>."));
            play.Continue();
            var choice = (Choice)play.Now;
            Assert.That((choice.Prompt, choice.Options[0].Text), Is.EqualTo(("Alors ?", "Oui")));

            // A player can change their mind half-way.
            story = Story.Parse(text, "de");
            Assert.That((story.Language, story.Name), Is.EqualTo(("en-GB", "Test")));
            play = Playthrough.Load(story, play.Save());
            Assert.That(((Choice)play.Now).Options[0].Text, Is.EqualTo("Yes"));
            Assert.That(New().Story.Languages, Is.EqualTo(new[] { "en" }));
        }

        [Test]
        public void RefusesWhatIsNotAStoryOrSave()
        {
            foreach (var text in new[] { "", "{}", "[1", "{\"continuit\": 1.5}", "{\"continuit\": 1} x", "{\"format\": 1}" })
                Assert.Throws<FormatException>(() => Story.Parse(text), text);
            Assert.That(Assert.Throws<FormatException>(() => Story.Parse("{\"continuit\": 7}")).Message,
                Does.Contain("newer version"));
            Assert.That(Assert.Throws<FormatException>(() => Story.Parse(Bundle(Scenes.Replace("choice", "minigame")))).Message,
                Is.EqualTo("This player does not know the block \"minigame\"."));
            Assert.Throws<FormatException>(() => Playthrough.Load(New().Story, "{}"));
            // Fields that a later version adds without changing how stories play.
            Assert.That(Story.Parse("\uFEFF" + Bundle(extra: "\"later\": [1, {\"x\": null}],")).Name, Is.EqualTo("Test"));
        }
    }
}
