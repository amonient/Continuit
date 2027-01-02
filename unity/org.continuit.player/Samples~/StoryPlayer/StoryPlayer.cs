using Continuit;
using UnityEngine;
using UnityEngine.UIElements;

/// <summary>
/// Plays a story as plain text and buttons. Copy it as a start for your own
/// dialogue screen, or to see how the player is used.
/// </summary>
[RequireComponent(typeof(UIDocument), typeof(StorySounds))]
public sealed class StoryPlayer : MonoBehaviour
{
    const string SaveKey = "Continuit.StoryPlayer.Save";

    /// <summary>Has the file of the story, and plays its music and sounds.</summary>
    StorySounds sounds;
    Story loaded;
    Playthrough play;
    Label where, speaker, text, time;
    ScrollView actions;
    Button load;

    /// <summary>The choice that time is running out for, and how many seconds are left.</summary>
    Choice timed;
    float left;

    void OnEnable()
    {
        sounds = GetComponent<StorySounds>();
        var root = GetComponent<UIDocument>().rootVisualElement;
        where = root.Q<Label>("where");
        speaker = root.Q<Label>("speaker");
        text = root.Q<Label>("text");
        time = root.Q<Label>("time");
        actions = root.Q<ScrollView>("actions");
        load = root.Q<Button>("load");
        load.clicked += Load;
        root.Q<Button>("save").clicked += Save;
        root.Q<Button>("restart").clicked += () => Begin(new Playthrough(loaded));

        if (sounds.StoryFile == null)
        {
            Show("", "", "Give the Story Sounds of the Story Player a story exported from Continuit.");
            return;
        }
        loaded = Story.Parse(sounds.StoryFile.text);
        root.Q<Label>("title").text = loaded.Name;
        Begin(new Playthrough(loaded));
    }

    void Begin(Playthrough next)
    {
        play = next;
        timed = null;
        // Tells of every step, and of changes your game makes, such as
        // play.GiveItem("itm_rope") when the player picks one up.
        play.Changed += ShowNow;
        sounds.Follow(play);
        Show("", "", "");
        ShowNow();
    }

    void Save()
    {
        PlayerPrefs.SetString(SaveKey, play.Save());
        ShowNow();
    }

    void Load() => Begin(Playthrough.Load(loaded, PlayerPrefs.GetString(SaveKey)));

    void Update()
    {
        if (timed == null) return;
        // Stands still while your game is paused with Time.timeScale.
        left -= Time.deltaTime;
        if (left <= 0) Pick(timed.TimeUp);
        else ShowTime();
    }

    void Pick(Option option)
    {
        timed = null;
        play.Pick(option);
    }

    void ShowTime() => time.text = timed == null ? "" : $"Seconds left: {Mathf.CeilToInt(left)}";

    void ShowNow()
    {
        // The same choice is shown again after saving, and goes on with the time it had.
        var before = timed;
        timed = play.Now is Choice now && now.TimeLimit > 0 ? now : null;
        if (timed != null && before?.Id != timed.Id) left = timed.TimeLimit;
        ShowTime();
        load.SetEnabled(PlayerPrefs.HasKey(SaveKey));
        actions.Clear();
        var scene = play.Now.Scene?.Name ?? "";
        switch (play.Now)
        {
            case Line line:
                var name = line.Speaker == SpeakerKind.Player ? "You" : line.Npc?.Name ?? "";
                Show(scene, line.Emotion == "" ? name : $"{name} ({line.Emotion})", line.RichText);
                AddAction("Continue", play.Continue, false);
                break;
            case Choice choice:
                // Without a question, it answers the line before it.
                if (choice.Prompt != "" || where.text != scene) Show(scene, "", choice.RichPrompt);
                if (choice.IsTyped)
                {
                    AskForAnswer();
                    break;
                }
                foreach (var option in choice.Options) AddAction(option.RichText, () => Pick(option));
                foreach (var option in choice.RuledOut) AddAction(option.RichText, null);
                break;
            case Roaming roaming:
                Show("", "", "Where to?");
                foreach (var open in roaming.Scenes) AddAction(NameWithArea(open), () => play.Enter(open), false);
                break;
            case Ended _:
                Show(scene, "", "The end.");
                break;
            case Stuck stuck:
                Show(scene, "", $"The story cannot go on ({stuck.Reason}).");
                break;
        }
    }

    void Show(string where, string speaker, string text)
    {
        this.where.text = where;
        this.speaker.text = speaker;
        this.text.text = text;
    }

    /// <summary>Adds a field to type in. What leads nowhere is asked for again.</summary>
    void AskForAnswer()
    {
        var field = new TextField { maxLength = 200 };
        field.AddToClassList("answer");
        actions.Add(field);
        AddAction("Answer", () =>
        {
            if (play.Answer(field.value)) return;
            field.value = "";
            speaker.text = "That is not it. Try again.";
        });
    }

    static string NameWithArea(StoryScene scene) =>
        scene.Area == null ? scene.Name : $"{scene.Name}, {scene.Area.Name}";

    /// <summary>Adds a button, which cannot be pressed without an action.</summary>
    void AddAction(string label, System.Action action, bool isRich = true)
    {
        var button = new Button(action) { text = label, enableRichText = isRich };
        button.AddToClassList("action");
        button.SetEnabled(action != null);
        actions.Add(button);
    }
}
