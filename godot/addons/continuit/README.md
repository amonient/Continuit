# Continuit player for Godot

Plays stories written in Continuit in your Godot game, by the same rules as
Continuit's simulator and checks. It is plain GDScript, and works in every build of Godot.

## Add it to your game

1. In Continuit, press **Export**, pick **Godot** and choose a place in your game's
   project folder.
2. In the same window, press **Add it**. That puts this folder in your game, as
   `addons/continuit`.

Or copy the folder there by hand. There is nothing to turn on in the project settings.

To get a newer version later, close Godot, delete `addons/continuit` and press **Add it**
again.

To see it work, open `addons/continuit/sample/story_player.tscn` and press F6. To try your own
story, drag the exported file onto **Story** of the `StoryPlayer` node. Before you change the
sample, copy it to a folder of your own, so that a newer version does not replace it.

## Play a story

```gdscript
var story := ContinuitStory.read(preload("res://story.json"))
var play := ContinuitPlaythrough.new(story)
```

`play.now` is what the player is faced with. Show it, then say what they did:

| `play.now.kind` is | Show | Go on with |
| --- | --- | --- |
| `LINE` | `speaker`, `npc`, `emotion`, `text` | `play.go_on()` |
| `CHOICE` | `text`, `options`, and `ruled_out` if you like | `play.pick(option.id)` |
| `ROAMING` | `scenes` the player can walk into | `play.enter(scene.id)` |
| `ENDED` | `scene`, which says which ending it is | |
| `STUCK` | Nothing. The checks in Continuit find these | |

```gdscript
match play.now.kind:
	ContinuitMoment.Kind.LINE:
		show_line(play.now.npc.name if play.now.npc else "", play.now.text)
	ContinuitMoment.Kind.CHOICE:
		for option in play.now.options:
			add_button(option.text, play.pick.bind(option.id))
```

The signal `play.changed` comes after every step, which is a good time to show `now` again.

In free roam your game can do anything it likes. When the player walks up to
someone, look for a scene to enter:

```gdscript
if play.now.kind == ContinuitMoment.Kind.ROAMING:
	for scene in play.now.scenes:
		if scene.area and scene.area.id == "are_harbour":
			play.enter(scene.id)
			break
```

Everything is described in Godot's own help too. Press F1 and search for `Continuit`.

## Choices with a time limit

`play.now.time_limit` is how many seconds the player has for a choice, or 0 when they have all the
time they want. Your game keeps the time, as only it knows when it is paused. When time is up, pick
`time_up`:

```gdscript
func _process(delta: float) -> void:
	if play.now.time_limit == 0:
		return
	waited += delta # Set it to 0 when a choice comes up.
	if waited >= play.now.time_limit:
		play.pick(play.now.time_up.id)
```

Not everyone can read or press a button in time, so let players turn time limits off.

## Answers that the player types

When `play.now.is_typed` is true, show a `LineEdit` instead of the options, which are the answers:

```gdscript
if not play.answer(field.text):
	show_hint("That is not it. Try again.")
```

`answer` finds the option that accepts what was typed, and goes on. It gives `false` when there is
none, and the player can try again. Capitals and punctuation do not matter.

To remember what was typed, such as the name of a ship, the author picks a **remembered answer** in
Continuit. Texts then show it by themselves, and it goes with the save. Your game can read it with
`play.get_answer("ans_ship")`, and change it with `play.set_answer("ans_ship", "Petrel")`.

## Chance

What the author left to chance is rolled by the player, and your game does not notice. To show dice
or a card instead, ask for it:

```gdscript
var play := ContinuitPlaythrough.new(story, true)
```

`play.now.kind` can then also be `CHANCE`, with its `outcomes`. Each has a `weight`, which says how
likely it is next to the others. Say which came up with `play.take(outcome.id)`. Give `true` to
`ContinuitPlaythrough.from_save` as well, as it is not in the save.

## Values and styles in text

`text` has the values filled in, such as how many coins there are, and no styles. For
*italic* and **bold**, give `rich_text` to a `RichTextLabel` with BBCode turned on.

If your game asks for the player's name, tell the story:

```gdscript
play.player_name = name_edit.text
```

It goes with the save. Until then the story uses the name from Continuit's project settings.
Words that depend on what happened are filled in as well.
To put the values in a text of your own, call `play.fill(text)`, or `play.fill(text, true)`
to have the styles.

## Let the game and the story affect each other

Everything goes by the ID it has in the exported file. Names can change, but IDs
never do.

```gdscript
if play.get_flag("flg_bell_rung"):
	open_gate()
if play.times_scene_played("scn_tavern") >= 3:
	greet_as_regular()
play.give_item("itm_rope")
play.set_npc_status("npc_mara", ContinuitStory.NpcStatus.DEAD)
play.advance_day()
```

Changes from your game follow the story's own rules: amounts stop at their
limits, and quests can run out of time. Continuit's checks do not know about
them, though. To have something checked, let the story change it.

Something that is not in the story changes nothing, and is an error in the Debugger.

## Your own details

What you add to an NPC, item, scene or anything else under **Your own details** is there by its name:

```gdscript
if play.now.npc:
	show_portrait(play.now.npc.details.get("Portrait", ""))
```

`story.find("itm_rope").details` has those of anything by its ID. Details are not translated.

## Save and load

```gdscript
var save := play.save()
play = ContinuitPlaythrough.from_save(story, save)
```

A save is a short text to put in your own save file. It still loads after the
story has been changed and exported again. If the line the player was at is
gone, they go back to the start of that scene. If the scene is gone, they are
put in free roam. Scenes that wait for a visit to be over are in the save too.
A player who was stuck goes on from there, once the story has been mended.

Loading makes a new playthrough, so connect to its `changed` again. `from_save` gives `null`
when the text is not a save.

`play.copy()` keeps a playthrough as it is, such as for stepping back.

## Languages

A story that is translated in Continuit has all its languages in the same file. Say which to
read it in, and every text and name in it is in that language:

```gdscript
var story := ContinuitStory.read(preload("res://story.json"), "fr")
```

`story.languages` lists what there is, with the author's own first. What has no translation yet
stays in that one, and so does everything if the language is not there. `story.language` says
which it became.

To change it half-way, go on from a save:

```gdscript
play = ContinuitPlaythrough.from_save(ContinuitStory.read(file, "de"), play.save())
```

`emotion` is always as the author wrote it, so that you can choose a picture or an animation by it.

## Music and sounds

If the author gave scenes music and lines a sound, Continuit puts the files in a folder beside the story, such as
`story sounds` for `story.json`. To hear them, add a `ContinuitSounds` node to your scene, and give it each
playthrough, also after loading a save:

```gdscript
$ContinuitSounds.follow(play, "res://story.json")
```

Music fades in and out, and gets quieter while a line has a sound. For volumes of their own, pick other buses in
`music_bus` and `line_bus`. Godot cannot play M4A files.

If your game has an audio system of its own, `play.music` is the file to play over and over, and `play.now.sound`
the one to play with a line. Each is empty for none. `play.moves` goes up with each step, which tells a new line
from the same one after your game changed something.

The `id` of a line and of an option never changes, so use it as a key for voices that you add in Godot.

## Versions

Tested in Godot 4.8, and not yet in older versions. It does not work in Godot 3.
