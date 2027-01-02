class_name ContinuitStory
extends RefCounted
## A story exported from Continuit.
##
## It never changes, so one can be shared by any number of [ContinuitPlaythrough]s.

## The version of this player.
const VERSION := "1.6.0"
## The version of the exported file that this player reads.
const BUNDLE_VERSION := 6

enum NpcStatus { ALIVE, DEAD, MISSING }
enum QuestStatus { NOT_STARTED, ACTIVE, COMPLETED, FAILED }

var name := ""
## The language everything is in now. What is not translated yet is in the first of
## [member languages].
var language := ""
## The languages the story can be read in. The first is the author's own.
var languages: PackedStringArray = []
## What the player is called until they have a name of their own.
var player_name := ""
## The last day the day counter gets to, or 0 for a story without days.
var last_day := 0

var chapters: Array[ContinuitEntry] = []
var quests: Array[ContinuitEntry] = []
var npcs: Array[ContinuitEntry] = []
var items: Array[ContinuitEntry] = []
var factions: Array[ContinuitEntry] = []
var stats: Array[ContinuitEntry] = []
var areas: Array[ContinuitEntry] = []
var flags: Array[ContinuitEntry] = []
var scenes: Array[ContinuitEntry] = []


## Reads an exported file that was loaded as a resource, such as with [code]preload[/code].
## [param in_language] is one of [member languages], such as "fr" or "pt-BR". Without it, or
## when the story is not in that language, everything is as the author wrote it.
## [br][br]
## Gives [code]null[/code] when it is not a story this player can read. The error is in the
## Debugger.
static func read(json: JSON, in_language := "") -> ContinuitStory:
	return _make(json.data if json else null, in_language)


## The same as [method read], from the text of the file.
static func parse(text: String, in_language := "") -> ContinuitStory:
	var json := JSON.new()
	if json.parse(text.trim_prefix("\ufeff")) != OK:
		push_error("This is not a story exported from Continuit. Line %d: %s"
				% [json.get_error_line() + 1, json.get_error_message()])
		return null
	return _make(json.data, in_language)


## Anything in the story by its ID, or [code]null[/code] when it is not there.
func find(id: String) -> ContinuitEntry:
	return _by_id.get(id)


# From here on, the story is prepared for playing. Everything it can remember becomes
# one numbered variable, every condition a test on variables, and every effect a change
# to one. This follows story.rs in Continuit, which decides what is right when the two
# differ.

enum _Of {
	FLAG, ITEM, STAT, FACTION, NPC_STATUS, NPC_AREA, AREA_UNLOCKED, QUEST_STATUS, QUEST_STAGE, DAY,
	## How often the player left a scene.
	PLAYED,
	## Set when an option that goes away is picked.
	PICKED,
	## Set once the "until" of a quest or scene has held.
	EXPIRED,
}
enum _Does { LINE, CHOICE, TRIGGER, CHECK, CHANCE, VISIT }

# Where a link leads, when that is not the position of a scene.
const _UNDECIDED := -1
const _NOWHERE := -2
const _CONTINUE := -3
const _LEAVE := -4
const _ENDING := -5
const _RETURN := -6

const _MOST := 2147483647
const _NPC_STATUS := { "alive": 0, "dead": 1, "missing": 2 }
const _QUEST_STATUS := { "notStarted": 0, "active": 1, "completed": 2, "failed": 3 }
const _PRESENCE := { "here": 0, "remote": 1, "flashback": 2 }
const _LINKS := { "unset": _UNDECIDED, "continue": _CONTINUE, "leave": _LEAVE, "return": _RETURN, "ending": _ENDING }
const _COMPARE := ["==", "!=", "<", "<=", ">", ">="]


class _Variable:
	var of: _Of
	var id: String
	var least: int
	var start: int
	var most: int


## One that is about something that is not in the story never holds.
class _Condition:
	func holds(_values: PackedInt64Array) -> bool:
		return false


class _Test:
	extends _Condition
	var variable: int
	var compare: String
	var value: int

	func _init(which: int, how: String, with: int) -> void:
		variable = which
		compare = how
		value = with

	func holds(values: PackedInt64Array) -> bool:
		var actual := values[variable]
		match compare:
			"==": return actual == value
			"!=": return actual != value
			"<": return actual < value
			"<=": return actual <= value
			">": return actual > value
		return actual >= value


## Holds when enough of a list do.
class _Group:
	extends _Condition
	var of: Array[_Condition]
	var count: int

	func _init(list: Array[_Condition], enough: int) -> void:
		of = list
		count = enough

	func holds(values: PackedInt64Array) -> bool:
		var held := 0
		for condition in of:
			if condition.holds(values):
				held += 1
		return held >= count


class _Not:
	extends _Condition
	var of: _Condition

	func _init(condition: _Condition) -> void:
		of = condition

	func holds(values: PackedInt64Array) -> bool:
		return not of.holds(values)


## Sets a variable, or adds to it within its limits.
class _Change:
	var variable: int
	var value: int
	var is_added: bool

	func _init(which: int, what: int, adds: bool) -> void:
		variable = which
		value = what
		is_added = adds


class _Option:
	var id: String
	var text: String
	## Whether it is for all answers that no other option accepts.
	var any_other: bool
	## What remembers that it was picked and went away, or -1 for one that stays.
	var picked: int
	var when: _Condition
	var changes: Array[_Change]
	var to: int


class _Branch:
	var when: _Condition
	var to: int


class _Outcome:
	var id: String
	var weight: int
	var changes: Array[_Change] = []
	var to: int


## A block. Which of these it has depends on what it does.
class _Step:
	var does: _Does
	var id: String
	var when: _Condition
	var speaker := ContinuitMoment.Speaker.NARRATOR
	var npc: ContinuitEntry
	var emotion: String
	var text: String
	var presence := ContinuitMoment.Presence.HERE
	var sound: String
	var options: Array[_Option] = []
	## Whether the player types an answer.
	var is_typed := false
	## The ID of the answer that what they type is remembered as, if any.
	var keep: String
	## In seconds, or 0 without a time limit.
	var time_limit := 0
	## The ID of the option that is picked when time is up.
	var time_up: String
	var changes: Array[_Change] = []
	var branches: Array[_Branch] = []
	var otherwise: int
	var outcomes: Array[_Outcome] = []
	## The scene that a visit plays.
	var to: int


## When a quest can be begun. Variables are -1 when there is none.
class _Window:
	var status: int
	var when: _Condition
	var expired := -1


class _Scene:
	var played: int
	## Whether the player can ever walk in.
	var is_open := false
	var when: _Condition
	var expired := -1
	var area_unlocked := -1
	var quest: _Window
	var is_repeatable: bool
	## Whether other music begins here, and the file, which is empty for silence.
	var has_music := false
	var music := ""
	var steps: Array[_Step] = []
	var next: int
	## Whether links lead from here to one that returns from a visit.
	var can_return := false

	## Where the scene can lead, apart from what it visits.
	func exits() -> Array[int]:
		var found: Array[int] = [next]
		for step in steps:
			for option in step.options:
				found.append(option.to)
			for outcome in step.outcomes:
				found.append(outcome.to)
			for branch in step.branches:
				found.append(branch.to)
			if step.does == _Does.CHECK:
				found.append(step.otherwise)
		return found


enum _Varies { NO, IN_ORDER, AROUND, RANDOM }


## Words that depend on what happened, or that are others each time.
class _Wording:
	var id: String
	var varies := _Varies.NO
	var cases: Array[_Case] = []


## Without a condition it always holds.
class _Case:
	var id: String
	var when: _Condition
	var text: String


class _Expiry:
	var until: _Condition
	var expired: int
	## The status of the quest that expires, or -1 for a scene.
	var quest_status: int


var _variables: Array[_Variable] = []
var _scenes: Array[_Scene] = []
var _expiries: Array[_Expiry] = []
var _wordings: Array[_Wording] = []
# What each remembered answer says until the player has given it, by its ID.
var _unanswered := {}
## Position of the start scene, or -1.
var _start := -1

var _by_id := {}
## What is translated, by key. Empty in the author's own language.
var _texts := {}
## Positions by kind and ID.
var _lookup := {}
var _scene_index := {}
var _area_index := {}
## The first thing that could not be read.
var _error := ""


static func _make(bundle: Variant, in_language: String) -> ContinuitStory:
	if not bundle is Dictionary or bundle.get("continuit") == null:
		push_error("This is not a story exported from Continuit.")
		return null
	var story := ContinuitStory.new()
	var version := story._number(bundle, "continuit")
	if version > BUNDLE_VERSION:
		push_error("This story was exported by a newer version of Continuit. "
				+ "Update the Continuit player in this project to play it.")
		return null
	if story._error == "":
		story._read_all(bundle, in_language)
	if story._error != "":
		push_error(story._error)
		return null
	return story


func _read_all(bundle: Dictionary, in_language: String) -> void:
	var translations := _object(bundle, "translations")
	var own := _text(bundle, "language")
	languages.append(own if own != "" else "en")
	languages.append_array(PackedStringArray(translations.keys()))
	language = languages[0]
	if in_language != "" and translations.get(in_language) != null:
		language = in_language
		_texts = _object(translations, in_language)

	var world := _object(bundle, "world")
	name = _translated("name", _text(bundle, "name"))
	player_name = _translated("playerName", _text(bundle, "playerName"))
	if player_name == "":
		player_name = _translated("page:player", "Player")
	if _has(bundle, "lastDay"):
		last_day = maxi(1, _number(bundle, "lastDay"))
	chapters = _read_list(world, "chapters")
	quests = _read_list(world, "quests")
	npcs = _read_list(world, "npcs")
	items = _read_list(world, "items")
	factions = _read_list(world, "factions")
	stats = _read_list(world, "stats")
	areas = _read_list(world, "areas")
	flags = _read_list(world, "flags")
	scenes = _read_list(bundle, "scenes")
	if _error != "":
		return
	for i in areas.size():
		_area_index[areas[i].id] = i
	for i in scenes.size():
		_scene_index[scenes[i].id] = i

	_declare_all(world, bundle)
	_start = _index_of_scene(_text(bundle, "start"))

	var windows := {}
	for json in _objects(world, "quests"):
		var id := _text(json, "id")
		var availability := _object(json, "availability")
		var window := _Window.new()
		window.status = _variable_of(_Of.QUEST_STATUS, id)
		window.when = _optional_condition(availability, "when")
		window.expired = _read_until(availability, id, window.status)
		windows[id] = window
	var index := 0
	for json in _objects(bundle, "scenes"):
		_scenes.append(_read_scene(json, scenes[index], windows))
		index += 1
	_find_returning()

	for json in _objects(world, "answers"):
		_unanswered[_text(json, "id")] = _translated(_text(json, "id"), _text(json, "start"))

	for json in _objects(world, "wordings"):
		var wording := _Wording.new()
		wording.id = _text(json, "id")
		wording.varies = maxi(0, ["", "inOrder", "around", "random"].find(_text(json, "varies"))) as _Varies
		var cases := _objects(json, "cases")
		# The last is for when none of them holds. Those that vary only say it without cases.
		if wording.varies == _Varies.NO or cases.is_empty():
			cases.append(json)
		for each: Dictionary in cases:
			var made := _Case.new()
			made.id = _text(each, "id")
			made.when = _optional_condition(each, "when")
			made.text = _translated(made.id, _text(each, "text"))
			wording.cases.append(made)
		_wordings.append(wording)


## What a wording says now, or null for anything that is not one. [param turns] has the
## place of the case that each wording that varies is at.
func _says(id: String, values: PackedInt64Array, turns: PackedInt64Array) -> Variant:
	for i in _wordings.size():
		if _wordings[i].id != id:
			continue
		if _wordings[i].varies != _Varies.NO:
			return _wordings[i].cases[turns[i]].text
		for each in _wordings[i].cases:
			if each.when == null or each.when.holds(values):
				return each.text
	return null


# Fields that are left out read as empty.

func _fail(message: String) -> void:
	if _error == "":
		_error = message


func _wrong(field: String) -> void:
	_fail("\"%s\" does not hold what it should." % field)


func _unknown(what: String, called: Variant) -> void:
	_fail("This player does not know the %s \"%s\"." % [what, called])


func _has(json: Dictionary, field: String) -> bool:
	return json.get(field) != null


func _text(json: Dictionary, field: String) -> String:
	var value: Variant = json.get(field)
	if value is String:
		return value
	if value != null:
		_wrong(field)
	return ""


func _is(json: Dictionary, field: String) -> bool:
	var value: Variant = json.get(field)
	return value is bool and value


## Amounts beyond two billion count as two billion.
func _number(json: Dictionary, field: String) -> int:
	var value: Variant = json.get(field)
	if value is int or value is float and value == floorf(value):
		return int(clamp(value, -_MOST - 1, _MOST))
	if value != null:
		_wrong(field)
	return 0


func _object(json: Dictionary, field: String) -> Dictionary:
	var value: Variant = json.get(field)
	if value is Dictionary:
		return value
	if value != null:
		_wrong(field)
	return {}


func _objects(json: Dictionary, field: String) -> Array[Dictionary]:
	var list: Array[Dictionary] = []
	var value: Variant = json.get(field)
	if value is Array:
		for item: Variant in value:
			if item is Dictionary:
				list.append(item)
			else:
				_wrong(field)
	elif value != null:
		_wrong(field)
	return list


func _one_of(json: Dictionary, field: String, known: Dictionary, otherwise: int) -> int:
	if not _has(json, field):
		return otherwise
	var value: Variant = json[field]
	if not known.has(value):
		_unknown("value", value)
		return otherwise
	return known[value]


func _translated(key: String, text: String) -> String:
	var translated := _text(_texts, key)
	return text if translated == "" else translated


func _read_list(json: Dictionary, field: String) -> Array[ContinuitEntry]:
	var list: Array[ContinuitEntry] = []
	for item in _objects(json, field):
		var entry := _read_entry(item, field)
		for stage in _objects(item, "stages"):
			entry.stages.append(_read_entry(stage, field))
		entry.min_amount = _number(item, "min")
		# Crossed limits still play, by the lower one.
		entry.max_amount = maxi(entry.min_amount, _number(item, "max"))
		if field == "scenes":
			entry.chapter = _one_from(chapters, _text(item, "chapter"))
			entry.quest = _one_from(quests, _text(item, "quest"))
			entry.area = _one_from(areas, _text(item, "area"))
		list.append(entry)
		_by_id[entry.id] = entry
	return list


func _read_entry(json: Dictionary, field: String) -> ContinuitEntry:
	var entry := ContinuitEntry.new()
	entry.id = _text(json, "id")
	if entry.id == "":
		_fail("Something in \"%s\" has no ID." % field)
	entry.name = _translated(entry.id, _text(json, "name"))
	for detail in _objects(json, "details"):
		var called := _text(detail, "name")
		# The author sees the first of two with the same name first.
		if called != "" and not entry.details.has(called):
			entry.details[called] = _text(detail, "text")
	return entry


func _one_from(list: Array[ContinuitEntry], id: String) -> ContinuitEntry:
	var entry := find(id)
	return entry if entry in list else null


func _index_of_scene(id: String) -> int:
	return _scene_index.get(id, -1)


func _index_of_area(id: String) -> int:
	return _area_index.get(id, -1)


func _index_of_stage(quest: String, stage: String) -> int:
	var entry := find(quest)
	if entry:
		for i in entry.stages.size():
			if entry.stages[i].id == stage:
				return i
	return -1


## Position of a variable, or -1 for something that is not in the story.
func _variable_of(of: _Of, id: String) -> int:
	return _lookup.get(_name_of(of, id), -1)


## These are also what values are called in a save, so they cannot change.
static func _name_of(of: _Of, id: String) -> String:
	const NAMES := ["Flag", "Item", "Stat", "Faction", "NpcStatus", "NpcArea", "AreaUnlocked",
			"QuestStatus", "QuestStage", "Day", "Played", "Picked", "Expired"]
	return NAMES[of] if id == "" else NAMES[of] + " " + id


func _declare_all(world: Dictionary, bundle: Dictionary) -> void:
	for flag in _objects(world, "flags"):
		_declare_switch(_Of.FLAG, _text(flag, "id"), _is(flag, "start"))
	for list: Array in [[_Of.ITEM, "items"], [_Of.STAT, "stats"], [_Of.FACTION, "factions"]]:
		for json in _objects(world, list[1]):
			_declare(list[0], _text(json, "id"), _number(json, "min"), _number(json, "start"), _number(json, "max"))
	for area in _objects(world, "areas"):
		_declare_switch(_Of.AREA_UNLOCKED, _text(area, "id"), _is(area, "unlocked"))
	for npc in _objects(world, "npcs"):
		var id := _text(npc, "id")
		_declare(_Of.NPC_STATUS, id, 0, _one_of(npc, "status", _NPC_STATUS, 0), 2)
		_declare(_Of.NPC_AREA, id, -1, _index_of_area(_text(npc, "area")), areas.size() - 1)
	for quest in _objects(world, "quests"):
		var id := _text(quest, "id")
		_declare(_Of.QUEST_STATUS, id, 0, 0, 3)
		_declare(_Of.QUEST_STAGE, id, 0, 0, maxi(0, find(id).stages.size() - 1))
		if _has(_object(quest, "availability"), "until"):
			_declare_switch(_Of.EXPIRED, id, false)
	_declare(_Of.DAY, "", 1, 1, maxi(1, last_day))
	for scene in _objects(bundle, "scenes"):
		_declare(_Of.PLAYED, _text(scene, "id"), 0, 0, 0x7fffffff)
		for block in _objects(scene, "blocks"):
			for option in _objects(block, "options"):
				if _is(option, "once"):
					_declare_switch(_Of.PICKED, _text(option, "id"), false)
		if _has(_object(scene, "open"), "until"):
			_declare_switch(_Of.EXPIRED, _text(scene, "id"), false)


func _declare_switch(of: _Of, id: String, on: bool) -> void:
	_declare(of, id, 0, 1 if on else 0, 1)


func _declare(of: _Of, id: String, least: int, start: int, most: int) -> void:
	var variable := _Variable.new()
	variable.of = of
	variable.id = id
	variable.least = least
	variable.most = maxi(least, most)
	variable.start = clampi(start, least, variable.most)
	_lookup[_name_of(of, id)] = _variables.size()
	_variables.append(variable)


func _read_scene(json: Dictionary, entry: ContinuitEntry, windows: Dictionary) -> _Scene:
	var made := _Scene.new()
	made.played = _variable_of(_Of.PLAYED, entry.id)
	made.is_repeatable = _is(json, "repeatable")
	made.next = _read_link(json, "next")
	if _has(json, "music"):
		made.has_music = true
		if json["music"] is Dictionary:
			made.music = _text(json["music"], "file")
	if _has(json, "open"):
		var open := _object(json, "open")
		made.is_open = true
		made.when = _optional_condition(open, "when")
		made.expired = _read_until(open, entry.id, -1)
		if entry.area:
			made.area_unlocked = _variable_of(_Of.AREA_UNLOCKED, entry.area.id)
		if entry.quest:
			made.quest = windows[entry.quest.id]
	var presence := _one_of(json, "presence", _PRESENCE, 0)
	for block in _objects(json, "blocks"):
		made.steps.append(_read_block(block, presence))
	return made


func _read_block(json: Dictionary, presence: int) -> _Step:
	var step := _Step.new()
	step.id = _text(json, "id")
	var type := _text(json, "type")
	match type:
		"dialogue":
			step.does = _Does.LINE
			step.when = _optional_condition(json, "when")
			step.emotion = _text(json, "emotion")
			step.text = _translated(step.id, _text(json, "text"))
			step.sound = _text(json, "sound")
			step.presence = _one_of(json, "presence", _PRESENCE, presence) as ContinuitMoment.Presence
			var speaker: Variant = json.get("speaker")
			if speaker is Dictionary:
				step.speaker = ContinuitMoment.Speaker.NPC
				step.npc = _one_from(npcs, _text(speaker, "npc"))
			elif speaker == "player":
				step.speaker = ContinuitMoment.Speaker.PLAYER
			elif speaker != null and speaker != "narrator":
				_unknown("value", speaker)
		"choice":
			step.does = _Does.CHOICE
			step.text = _translated(step.id, _text(json, "prompt"))
			step.is_typed = _is(json, "typed")
			step.keep = _text(json, "keep")
			var limit: Variant = json.get("timeLimit")
			if limit is Dictionary:
				step.time_limit = _number(limit, "seconds")
				step.time_up = _text(limit, "option")
			for each in _objects(json, "options"):
				var option := _Option.new()
				option.id = _text(each, "id")
				option.text = _translated(option.id, _text(each, "text"))
				option.any_other = _is(each, "anyOther")
				option.when = _optional_condition(each, "when")
				option.changes = _read_effects(each)
				option.picked = _variable_of(_Of.PICKED, option.id)
				if option.picked >= 0:
					option.changes.push_front(_Change.new(option.picked, 1, false))
				option.to = _read_link(each, "to")
				step.options.append(option)
		"trigger":
			step.does = _Does.TRIGGER
			step.when = _optional_condition(json, "when")
			step.changes = _read_effects(json)
		"check":
			step.does = _Does.CHECK
			step.otherwise = _read_link(json, "otherwise")
			for each in _objects(json, "branches"):
				var branch := _Branch.new()
				branch.when = _read_condition(each, "when")
				branch.to = _read_link(each, "to")
				step.branches.append(branch)
		"chance":
			step.does = _Does.CHANCE
			step.when = _optional_condition(json, "when")
			for each in _objects(json, "outcomes"):
				var outcome := _Outcome.new()
				outcome.id = _text(each, "id")
				outcome.weight = maxi(1, _number(each, "weight"))
				outcome.changes = _read_effects(each)
				outcome.to = _read_link(each, "to")
				step.outcomes.append(outcome)
		"visit":
			step.does = _Does.VISIT
			step.when = _optional_condition(json, "when")
			step.to = _scene_or_nowhere(json) if _has(json, "scene") else _UNDECIDED
		_:
			_unknown("block", type)
	return step


## Gives the variable that remembers it, or -1 when it never closes.
func _read_until(availability: Dictionary, id: String, quest_status: int) -> int:
	if not _has(availability, "until"):
		return -1
	var expiry := _Expiry.new()
	expiry.until = _read_condition(availability, "until")
	expiry.expired = _variable_of(_Of.EXPIRED, id)
	expiry.quest_status = quest_status
	_expiries.append(expiry)
	return expiry.expired


func _find_returning() -> void:
	var led_from := {}
	var found: Array[int] = []
	for from in _scenes.size():
		for to in _scenes[from].exits():
			if to == _RETURN:
				found.append(from)
			elif to >= 0:
				led_from.get_or_add(to, []).append(from)
	while found:
		var scene: int = found.pop_back()
		if not _scenes[scene].can_return:
			_scenes[scene].can_return = true
			found.append_array(led_from.get(scene, []))


func _scene_or_nowhere(json: Dictionary) -> int:
	var scene := _index_of_scene(_text(json, "scene"))
	return _NOWHERE if scene < 0 else scene


func _read_link(json: Dictionary, field: String) -> int:
	var to: Variant = json.get(field)
	if to is Dictionary:
		return _scene_or_nowhere(to)
	if to == null:
		return _UNDECIDED
	if not _LINKS.has(to):
		_unknown("link", to)
		return _UNDECIDED
	return _LINKS[to]


func _read_effects(json: Dictionary) -> Array[_Change]:
	var changes: Array[_Change] = []
	for effect in _objects(json, "effects"):
		_read_effect(effect, changes)
	return changes


func _read_effect(json: Dictionary, changes: Array[_Change]) -> void:
	var type := _text(json, "type")
	match type:
		"setFlag":
			_change(changes, _Of.FLAG, _text(json, "flag"), 1 if _is(json, "value") else 0)
		"giveItem":
			_change(changes, _Of.ITEM, _text(json, "item"), _number(json, "count"), true)
		"takeItem":
			_change(changes, _Of.ITEM, _text(json, "item"), -_number(json, "count"), true)
		"adjustStat":
			_change(changes, _Of.STAT, _text(json, "stat"), _number(json, "by"), true)
		"adjustFaction":
			_change(changes, _Of.FACTION, _text(json, "faction"), _number(json, "by"), true)
		"moveNpc":
			var area := _index_of_area(_text(json, "to"))
			if area >= 0 or not _has(json, "to"):
				_change(changes, _Of.NPC_AREA, _text(json, "npc"), area)
		"setNpcStatus":
			_change(changes, _Of.NPC_STATUS, _text(json, "npc"), _one_of(json, "status", _NPC_STATUS, 0))
		"setAreaUnlocked":
			_change(changes, _Of.AREA_UNLOCKED, _text(json, "area"), 1 if _is(json, "unlocked") else 0)
		"setQuestStatus":
			_change(changes, _Of.QUEST_STATUS, _text(json, "quest"), _one_of(json, "status", _QUEST_STATUS, 0))
		"setQuestStage":
			var quest := _text(json, "quest")
			var stage := _index_of_stage(quest, _text(json, "stage"))
			if stage >= 0:
				_change(changes, _Of.QUEST_STATUS, quest, QuestStatus.ACTIVE)
				_change(changes, _Of.QUEST_STAGE, quest, stage)
		"advanceDay":
			if last_day > 0:
				_change(changes, _Of.DAY, "", _number(json, "by"), true)
		_:
			_unknown("effect", type)


## Adds nothing for an effect on something that is not in the story.
func _change(changes: Array[_Change], of: _Of, id: String, value: int, is_added := false) -> void:
	var variable := _variable_of(of, id)
	if variable >= 0:
		changes.append(_Change.new(variable, value, is_added))


func _optional_condition(json: Dictionary, field: String) -> _Condition:
	return _read_condition(json, field) if _has(json, field) else null


func _read_conditions(json: Dictionary) -> Array[_Condition]:
	var list: Array[_Condition] = []
	for each in _objects(json, "of"):
		list.append(_make_condition(each))
	return list


func _read_condition(json: Dictionary, field: String) -> _Condition:
	if not _has(json, field):
		_fail("A condition is missing.")
		return _Condition.new()
	return _make_condition(_object(json, field))


func _make_condition(json: Dictionary) -> _Condition:
	var type := _text(json, "type")
	match type:
		"all":
			var all := _read_conditions(json)
			return _Group.new(all, all.size())
		"any":
			return _Group.new(_read_conditions(json), 1)
		"atLeast":
			return _Group.new(_read_conditions(json), _number(json, "count"))
		"not":
			return _Not.new(_read_condition(json, "of"))
		"flag":
			return _equals(_Of.FLAG, _text(json, "flag"), 1 if _is(json, "is") else 0)
		"item":
			return _compared(_Of.ITEM, _text(json, "item"), json)
		"stat":
			return _compared(_Of.STAT, _text(json, "stat"), json)
		"faction":
			return _compared(_Of.FACTION, _text(json, "faction"), json)
		"npcStatus":
			return _equals(_Of.NPC_STATUS, _text(json, "npc"), _one_of(json, "is", _NPC_STATUS, 0))
		"npcIn":
			var area := _index_of_area(_text(json, "area"))
			return _Condition.new() if area < 0 else _equals(_Of.NPC_AREA, _text(json, "npc"), area)
		"areaUnlocked":
			return _equals(_Of.AREA_UNLOCKED, _text(json, "area"), 1 if _is(json, "is") else 0)
		"questStatus":
			return _equals(_Of.QUEST_STATUS, _text(json, "quest"), _one_of(json, "is", _QUEST_STATUS, 0))
		"questStage":
			var quest := _text(json, "quest")
			var stage := _index_of_stage(quest, _text(json, "stage"))
			if stage < 0:
				return _Condition.new()
			# Only holds while the quest is active.
			return _Group.new([
				_equals(_Of.QUEST_STATUS, quest, QuestStatus.ACTIVE),
				_Test.new(_variable_of(_Of.QUEST_STAGE, quest), _read_compare(json), stage),
			] as Array[_Condition], 2)
		"day":
			return _compared(_Of.DAY, "", json) if last_day > 0 else _Condition.new()
		"scenePlayed":
			var played := _variable_of(_Of.PLAYED, _text(json, "scene"))
			return _Condition.new() if played < 0 else _Test.new(played, ">" if _is(json, "is") else "==", 0)
		"timesPlayed":
			return _compared(_Of.PLAYED, _text(json, "scene"), json)
	_unknown("condition", type)
	return _Condition.new()


func _equals(of: _Of, id: String, value: int) -> _Condition:
	var variable := _variable_of(of, id)
	return _Condition.new() if variable < 0 else _Test.new(variable, "==", value)


func _compared(of: _Of, id: String, json: Dictionary) -> _Condition:
	var variable := _variable_of(of, id)
	var compare := _read_compare(json)
	return _Condition.new() if variable < 0 else _Test.new(variable, compare, _number(json, "value"))


func _read_compare(json: Dictionary) -> String:
	var compare := _text(json, "compare")
	if not compare in _COMPARE:
		_unknown("comparison", compare)
	return compare
