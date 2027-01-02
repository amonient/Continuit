class_name ContinuitMoment
extends RefCounted
## What the player is faced with. See [member ContinuitPlaythrough.now].

enum Kind {
	## A line of dialogue. [method ContinuitPlaythrough.go_on] goes on.
	LINE,
	## A choice. [method ContinuitPlaythrough.pick] goes on.
	CHOICE,
	## Free roam. The player can walk into any of [member scenes] with
	## [method ContinuitPlaythrough.enter].
	ROAMING,
	## The story has ended. [member scene] says which ending it was.
	ENDED,
	## The story cannot go on. Continuit's checks find these before a player does, unless
	## the game changes the story's state in a way they do not know.
	STUCK,
	## Something is up to chance, and the game decides what comes up.
	## [method ContinuitPlaythrough.take] goes on. Only a playthrough that asks for chance
	## stops here.
	CHANCE,
}

enum Speaker { NARRATOR, PLAYER, NPC }

## How a speaker takes part in a line.
enum Presence {
	## In the scene.
	HERE,
	## Somewhere else, such as in a call or a letter.
	REMOTE,
	## In a memory, a dream or a recording.
	FLASHBACK,
}

enum Reason {
	## The story has no start scene.
	NO_START,
	## A link was never decided.
	UNDECIDED,
	## A link leads to a scene that does not exist.
	NO_DESTINATION,
	## Every option in a choice is ruled out, or a chance has no outcomes.
	NO_OPTION,
	## Free roam, with no scene open.
	NOTHING_OPEN,
	## Scenes lead to each other for ever without stopping for the player.
	LOOP,
}


## One of the options of a choice.
class Option:
	extends RefCounted
	var id := ""
	## What it says, with values and the player's name in it.
	var text := ""
	## The same with bold and italic, as BBCode.
	var rich_text := ""


## Something that can come up by chance.
class Outcome:
	extends RefCounted
	var id := ""
	## The odds, next to those of the other outcomes.
	var weight := 1


var kind := Kind.STUCK
## [code]null[/code] in free roam, and when there is no scene to start in.
var scene: ContinuitEntry

## Of a line, choice or chance. Stays the same for good, so use it for voice lines.
var id := ""
## What is said, or what the player is asked, with values and the player's name in it.
## A choice without a question has none.
var text := ""
## The same with bold and italic, as BBCode for a [RichTextLabel].
var rich_text := ""

## Of a line.
var speaker := Speaker.NARRATOR
## Who speaks, when that is an NPC.
var npc: ContinuitEntry
## As the author wrote it, or empty.
var emotion := ""
var presence := Presence.HERE
## The file to play once with the line, such as [code]bell.mp3[/code], or empty.
var sound := ""

## Of a choice: whether the player has to type an answer, which
## [method ContinuitPlaythrough.answer] takes. [member options] are then the answers, so do not
## show them.
var is_typed := false
## Of a choice: what the player can pick.
var options: Array[Option] = []
## Options whose condition does not hold, for games that show them greyed out.
## Not those that went away for good.
var ruled_out: Array[Option] = []
## How many seconds the player has, or 0 when they have all the time they want. Your game keeps
## the time, and picks [member time_up] when it is over.
var time_limit := 0
## The one of [member options] to pick when time is up. [code]null[/code] without a limit.
var time_up: Option

## Of chance: what can come up, in the author's order.
var outcomes: Array[Outcome] = []

## Of free roam: where the player can go.
var scenes: Array[ContinuitEntry] = []

## Why the story is stuck.
var reason := Reason.NO_START
