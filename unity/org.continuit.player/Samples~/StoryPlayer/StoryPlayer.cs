using Continuit;
using UnityEngine;
using UnityEngine.UIElements;

/// <summary>
/// Plays a story as plain text and buttons. Copy it as a start for your own
/// dialogue screen, or to see how the player is used.
/// </summary>
[RequireComponent(typeof(UIDocument))]
public sealed class StoryPlayer : MonoBehaviour
{
    const string SaveKey = "Continuit.StoryPlayer.Save";

    [Tooltip("A story exported from Continuit.")]
    [SerializeField] TextAsset story;

    Story loaded;
    Playthrough play;
    Label where, speaker, text;
    ScrollView actions;
    Button load;

    void OnEnable()
    {
        var root = GetComponent<UIDocument>().rootVisualElement;
        where = root.Q<Label>("where");
        speaker = root.Q<Label>("speaker");
        text = root.Q<Label>("text");
        actions = root.Q<ScrollView>("actions");
        load = root.Q<Button>("load");
        load.clicked += Load;
        root.Q<Button>("save").clicked += Save;
        root.Q<Button>("restart").clicked += () => Begin(new Playthrough(loaded));

        if (story == null)
        {
            Show("", "", "Give the Story Player a story exported from Continuit.");
            return;
        }
        loaded = Story.Parse(story.text);
        root.Q<Label>("title").text = loaded.Name;
        Begin(new Playthrough(loaded));
    }

    void Begin(Playthrough next)
    {
        play = next;
        // Tells of every step, and of changes your game makes, such as
        // play.GiveItem("itm_rope") when the player picks one up.
        play.Changed += ShowNow;
        Show("", "", "");
        ShowNow();
    }

    void Save()
    {
        PlayerPrefs.SetString(SaveKey, play.Save());
        ShowNow();
    }

    void Load() => Begin(Playthrough.Load(loaded, PlayerPrefs.GetString(SaveKey)));

    void ShowNow()
    {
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
                foreach (var option in choice.Options) AddAction(option.RichText, () => play.Pick(option));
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
