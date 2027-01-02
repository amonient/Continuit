# Continuit Player

Plays stories written in Continuit in your Unity game, by the same rules as
Continuit's simulator and checks. It is plain C# with no other packages.

## Add it to your game

1. In Continuit, press **Export** and choose a place in your game's `Assets`.
2. In the same window, press **Add it**. That puts this package in your game's
   `Packages` folder.

Or add it by hand: open Unity's **Package Manager**, which is in the **Window** menu,
choose **+ > Install package from disk** and pick `package.json` in this folder.

To get a newer version later, close Unity, delete `Packages/org.continuit.player`
and press **Add it** again.

To see it work, open the package's **Samples** tab and import **Story
Player**. Open its scene and press Play. To try your own story, put the exported
file in **Story** of the **Story Sounds** on the `Story Player` object.

## Play a story

```csharp
using Continuit;

Story story = Story.Parse(textAsset.text);
var play = new Playthrough(story);
```

`play.Now` is what the player is faced with. Show it, then say what they did:

| `play.Now` is | Show | Go on with |
| --- | --- | --- |
| `Line` | `Speaker`, `Npc`, `Emotion`, `Text` | `play.Continue()` |
| `Choice` | `Prompt`, `Options`, and `RuledOut` if you like | `play.Pick(option)` |
| `Roaming` | `Scenes` the player can walk into | `play.Enter(scene)` |
| `Ended` | `Scene`, which says which ending it is | |
| `Stuck` | Nothing. The checks in Continuit find these | |

```csharp
switch (play.Now)
{
    case Line line:
        ShowLine(line.Npc?.Name, line.Text);
        break;
    case Choice choice:
        foreach (var option in choice.Options) AddButton(option.Text, () => play.Pick(option));
        break;
}
```

`play.Changed` happens after every step, which is a good time to show `Now` again.

In free roam your game can do anything it likes. When the player walks up to
someone, look for a scene to enter:

```csharp
if (play.Now is Roaming roaming)
    foreach (var scene in roaming.Scenes)
        if (scene.Area?.Id == "are_harbour") play.Enter(scene);
```

## Choices with a time limit

`choice.TimeLimit` is how many seconds the player has, or 0 when they have all the time they want.
Your game keeps the time, as only it knows when it is paused. When time is up, pick
`choice.TimeUp`:

```csharp
void Update()
{
    if (!(play.Now is Choice choice) || choice.TimeLimit == 0) return;
    waited += Time.deltaTime; // Set it to 0 when a choice comes up.
    if (waited >= choice.TimeLimit) play.Pick(choice.TimeUp);
}
```

Not everyone can read or press a button in time, so let players turn time limits off.

## Answers that the player types

When `choice.IsTyped` is true, show a text field instead of the options, which are the answers:

```csharp
if (!play.Answer(field.value)) ShowHint("That is not it. Try again.");
```

`Answer` finds the option that accepts what was typed, and goes on. It gives `false` when there is
none, and the player can try again. Capitals and punctuation do not matter.

To remember what was typed, such as the name of a ship, the author picks a **remembered answer** in
Continuit. Texts then show it by themselves, and it goes with the save. Your game can read it with
`play.GetAnswer("ans_ship")`, and change it with `play.SetAnswer("ans_ship", "Petrel")`.

## Chance

What the author left to chance is rolled by the player, and your game does not notice. To show dice
or a card instead, ask for it:

```csharp
var play = new Playthrough(story, asksChance: true);
```

`play.Now` can then also be a `Chance`, with its `Outcomes`. Each has a `Weight`, which says how
likely it is next to the others. Say which came up with `play.Take(outcome.Id)`. Give
`asksChance: true` to `Playthrough.Load` too, as it is not in the save.

## Values and styles in text

`Text` and `Prompt` have the values filled in, such as how many coins there are, and no
styles. For *italic* and **bold**, use these in a label that knows rich text, which UI Toolkit
and TextMesh Pro labels do:

| Plain | With styles |
| --- | --- |
| `line.Text` | `line.RichText` |
| `choice.Prompt` | `choice.RichPrompt` |
| `option.Text` | `option.RichText` |

If your game asks for the player's name, tell the story:

```csharp
play.PlayerName = nameField.value;
```

It goes with the save. Until then the story uses the name from Continuit's project settings.
Words that depend on what happened are filled in as well.
To put the values in a text of your own, call `play.Fill(text)`, or `play.Fill(text, rich: true)`
to have the styles.

## Let the game and the story affect each other

Everything goes by the ID it has in the exported file. Names can change, but IDs
never do.

```csharp
if (play.GetFlag("flg_bell_rung")) OpenGate();
if (play.TimesScenePlayed("scn_tavern") >= 3) GreetAsRegular();
play.GiveItem("itm_rope");
play.SetNpcStatus("npc_mara", NpcStatus.Dead);
play.AdvanceDay();
```

Changes from your game follow the story's own rules: amounts stop at their
limits, and quests can run out of time. Continuit's checks do not know about
them, though. To have something checked, let the story change it.

## Your own details

What you add to an NPC, item, scene or anything else under **Your own details** is there by its name:

```csharp
if (line.Npc != null && line.Npc.Details.TryGetValue("Portrait", out var file)) ShowPortrait(file);
```

`story.Find("itm_rope").Details` has those of anything by its ID. Details are not translated.

## Save and load

```csharp
string save = play.Save();
play = Playthrough.Load(story, save);
```

A save is a short text to put in your own save file. It still loads after the
story has been changed and exported again. If the line the player was at is
gone, they go back to the start of that scene. If the scene is gone, they are
put in free roam. Scenes that wait for a visit to be over are in the save too.
A player who was stuck goes on from there, once the story has been mended.

`play.Copy()` keeps a playthrough as it is, such as for stepping back.

## Languages

A story that is translated in Continuit has all its languages in the same file. Say which to
read it in, and every text and name in it is in that language:

```csharp
Story story = Story.Parse(textAsset.text, "fr");
```

`story.Languages` lists what there is, with the author's own first. What has no translation yet
stays in that one, and so does everything if the language is not there. `story.Language` says
which it became.

To change it half-way, go on from a save:

```csharp
play = Playthrough.Load(Story.Parse(textAsset.text, "de"), play.Save());
```

`Emotion` is always as the author wrote it, so that you can choose a picture or an animation by it.

## Music and sounds

If the author gave scenes music and lines a sound, Continuit puts the files in a folder beside the story, such as
`Story sounds` for `Story.json`. To hear them, add a **Story Sounds** component to an object, put the exported
file in its **Story**, and give it each playthrough, also after loading a save:

```csharp
[SerializeField] StorySounds sounds;

var play = new Playthrough(Story.Parse(sounds.StoryFile.text));
sounds.Follow(play);
```

Music fades in and out, and gets quieter while a line has a sound. For volumes of their own, pick groups of an
Audio Mixer in **Music Output** and **Line Output**. Unity cannot play M4A files. Scenes find
new files by themselves. If the component is in a prefab, open and save that after an export with new sounds.

If your game has an audio system of its own, `play.Music` is the file to play over and over, or null, and
`line.Sound` the one to play with a line, or null. `play.Moves` goes up with each step, which tells a new line from
the same one after your game changed something.

`Line.Id` and `Option.Id` never change, so use them as keys for voices that you add in Unity.

## Versions

Tested in Unity 6.5 (6000.5). The code is written for Unity 2021.3 and later.
