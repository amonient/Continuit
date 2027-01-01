class_name ContinuitEntry
extends RefCounted
## Anything in a story with a name: an NPC, an item, a quest, a scene and so on.
##
## Names can change from one export to the next, but IDs never do, so refer to
## things by ID.

var id := ""
var name := ""

## What the author added in Continuit under "Your own details": each text by its name.
var details: Dictionary[String, String] = {}

## The limits an item, stat or faction stops at. 0 for anything else.
var min_amount := 0
var max_amount := 0

## The stages of a quest, in the author's order. Empty for anything else.
var stages: Array[ContinuitEntry] = []

## What a scene belongs to. Each is [code]null[/code] when it has none, and for anything else.
var chapter: ContinuitEntry
var quest: ContinuitEntry
var area: ContinuitEntry


func _to_string() -> String:
	return "%s (%s)" % [name, id]
