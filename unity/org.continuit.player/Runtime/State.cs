using System;
using System.Collections.Generic;

namespace Continuit
{
    // What a story remembers. The methods that change it follow the same rules as
    // effects inside the story, and each counts as a trigger block of its own.
    public sealed partial class Playthrough
    {
        /// <exception cref="ArgumentException">The story has nothing by that ID, as for all of these.</exception>
        public bool GetFlag(string id) => Get(Kind.Flag, id) == 1;

        /// <summary>How many the player holds.</summary>
        public int GetItem(string id) => Get(Kind.Item, id);

        public int GetStat(string id) => Get(Kind.Stat, id);

        public int GetFaction(string id) => Get(Kind.Faction, id);

        public NpcStatus GetNpcStatus(string id) => (NpcStatus)Get(Kind.NpcStatus, id);

        /// <summary>Where an NPC is, or null for nowhere the player can go.</summary>
        public Named GetNpcArea(string id)
        {
            var area = Get(Kind.NpcArea, id);
            return area < 0 ? null : Story.Areas[area];
        }

        public bool IsAreaUnlocked(string id) => Get(Kind.AreaUnlocked, id) == 1;

        public QuestStatus GetQuestStatus(string id) => (QuestStatus)Get(Kind.QuestStatus, id);

        /// <summary>The stage it is at, which is the first until the story sets another. Null for a quest without stages.</summary>
        public Named GetQuestStage(string id)
        {
            var stage = Get(Kind.QuestStage, id);
            var stages = ((Quest)Story.Find(id)).Stages;
            return stages.Count == 0 ? null : stages[stage];
        }

        /// <summary>The day it is, from 1. Always 1 in a story without days.</summary>
        public int Day => Get(Kind.Day, "");

        public bool WasScenePlayed(string id) => TimesScenePlayed(id) > 0;

        /// <summary>How often the player has left a scene, by any route.</summary>
        public int TimesScenePlayed(string id) => Get(Kind.Played, id);

        /// <summary>Whether a quest or scene has closed for good.</summary>
        public bool HasExpired(string id)
        {
            if (!(Story.Find(id) is Quest) && Story.SceneIndex(id) < 0) throw NotThere(Kind.Expired, id);
            var variable = Story.VariableOf(Kind.Expired, id);
            return variable >= 0 && values[variable] == 1;
        }

        /// <summary>
        /// What the player typed where the story remembers it, or what it says until then.
        /// </summary>
        public string GetAnswer(string id) =>
            Story.Unanswered.ContainsKey(id ?? "") ? ValueOf(id) : throw NoAnswer(id);

        /// <summary>Changes what the story remembers. Null is for not having answered.</summary>
        public void SetAnswer(string id, string text)
        {
            if (!Story.Unanswered.ContainsKey(id ?? "")) throw NoAnswer(id);
            if (Spaces.IsBlank(text)) answers.Remove(id);
            else answers[id] = Spaces.Strip(text);
            Refresh();
        }

        static ArgumentException NoAnswer(string id) =>
            new ArgumentException($"The story remembers no answer \"{id}\".", nameof(id));

        public void SetFlag(string id, bool value) => Make(Kind.Flag, id, value ? 1 : 0);

        public void GiveItem(string id, int count = 1) => Make(Kind.Item, id, count, true);

        /// <summary>Taking more than the player has leaves none.</summary>
        public void TakeItem(string id, int count = 1) => Make(Kind.Item, id, -Math.Max(-int.MaxValue, count), true);

        public void AdjustStat(string id, int by) => Make(Kind.Stat, id, by, true);

        public void AdjustFaction(string id, int by) => Make(Kind.Faction, id, by, true);

        /// <summary>Moves an NPC to an area, or to nowhere with null.</summary>
        public void MoveNpc(string id, string areaId)
        {
            var area = Story.AreaIndex(areaId);
            if (area < 0 && areaId != null) throw NotThere(Kind.AreaUnlocked, areaId);
            Make(Kind.NpcArea, id, area);
        }

        public void SetNpcStatus(string id, NpcStatus status) => Make(Kind.NpcStatus, id, (int)status);

        public void SetAreaUnlocked(string id, bool unlocked) => Make(Kind.AreaUnlocked, id, unlocked ? 1 : 0);

        public void SetQuestStatus(string id, QuestStatus status) => Make(Kind.QuestStatus, id, (int)status);

        /// <summary>Also makes the quest active.</summary>
        public void SetQuestStage(string id, string stageId)
        {
            Get(Kind.QuestStage, id);
            var stage = Story.StageIndex(id, stageId);
            if (stage < 0) throw new ArgumentException($"The quest \"{id}\" has no stage \"{stageId}\".");
            Apply(new List<Change>
            {
                new Change(Story.VariableOf(Kind.QuestStatus, id), (int)QuestStatus.Active, false),
                new Change(Story.VariableOf(Kind.QuestStage, id), stage, false),
            });
            Refresh();
        }

        public void AdvanceDay(int by = 1)
        {
            if (Story.LastDay == null) throw new InvalidOperationException("This story has no day counter.");
            if (by < 0) throw new ArgumentOutOfRangeException(nameof(by), "Days only go forward.");
            Make(Kind.Day, "", by, true);
        }

        int Get(Kind kind, string id) => values[Find(kind, id)];

        void Make(Kind kind, string id, int value, bool isAdded = false)
        {
            Apply(new List<Change> { new Change(Find(kind, id), value, isAdded) });
            Refresh();
        }

        int Find(Kind kind, string id)
        {
            var variable = Story.VariableOf(kind, id);
            return variable >= 0 ? variable : throw NotThere(kind, id);
        }

        static ArgumentException NotThere(Kind kind, string id)
        {
            string what;
            switch (kind)
            {
                case Kind.NpcStatus:
                case Kind.NpcArea: what = "NPC"; break;
                case Kind.AreaUnlocked: what = "area"; break;
                case Kind.QuestStatus:
                case Kind.QuestStage: what = "quest"; break;
                case Kind.Played: what = "scene"; break;
                case Kind.Expired: what = "quest or scene"; break;
                default: what = kind.ToString().ToLowerInvariant(); break;
            }
            return new ArgumentException($"The story has no {what} \"{id}\".");
        }
    }
}
