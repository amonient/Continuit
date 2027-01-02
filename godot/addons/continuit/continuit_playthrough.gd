class_name ContinuitPlaythrough
extends RefCounted
## One player's way through a [ContinuitStory].
##
## Show what is in [member now], then say what the player did with [method go_on],
## [method pick] or [method enter]. It follows docs/story-rules.md, and Continuit's tests
## hold it to playing exactly as the simulator does.
## [br][br]
## Anything that cannot be done, or is not in the story, changes nothing. The error is in
## the Debugger.

## After the player did something, or the game changed something.
signal changed

const Text := preload("continuit_text.gd")

# How many blocks may run without the player doing anything. Reaching this means scenes
# are linked in a circle with nothing to stop on.
const _AUTOMATIC_LIMIT := 10000

enum _At { BLOCK, ROAMING, ENDED, STUCK }

# What these are called in a save, so they cannot change.
const _PLACES := ["Block", "Roaming", "Ended"]
const _REASONS := ["NoStart", "Undecided", "NoDestination", "NoOption", "NothingOpen", "Loop"]

var story: ContinuitStory
## What the player is faced with.
var now: ContinuitMoment

## What the story calls the player. Set it to what they typed, or to nothing for the name
## in the story.
var player_name: String:
	get:
		return story.player_name if _player_name == "" else _player_name
	set(value):
		_player_name = Text.trim(value)
		_refresh()

## The day it is, from 1. Always 1 in a story without days.
var day: int:
	get:
		return _get_value(ContinuitStory._Of.DAY, "")

## The file to play over and over, such as [code]rain.mp3[/code], or empty for silence. It goes on
## until a scene has other music, also in free roam.
var music: String:
	get:
		return "" if _heard < 0 else story._scenes[_heard].music

## How often play has gone on since this playthrough began or was loaded. It tells a new line from
## the same one after your game changed something.
var moves := 0

var _values: PackedInt64Array = []
var _place := _At.STUCK
var _scene := -1
var _block := 0
var _reason := ContinuitMoment.Reason.NO_START
# The option or outcome that was last taken, which can be where the story is stuck.
var _taken := ""
var _player_name := ""
# What the player typed, by the ID of the answer.
var _answers := {}
var _asks_chance := false
# The blocks that visit another scene and wait for it to return, as scene, block and what was
# heard there, the last on top.
var _waiting: Array[Vector3i] = []
# The scene whose music plays, or -1.
var _heard := -1
# The place of the case that each wording is at. Always 0 for those that do not vary.
var _turns: PackedInt64Array = []
var _dice := 0


## Begins a new game. What is up to chance is rolled by itself. With [param asks_chance]
## it is left to the game: [member now] then stops there, and [method take] goes on.
func _init(of_story: ContinuitStory, asks_chance := false) -> void:
	story = of_story
	_asks_chance = asks_chance
	for variable in story._variables:
		_values.append(variable.start)
	_vary(randi())
	_expire()
	if story._start < 0:
		_get_stuck(ContinuitMoment.Reason.NO_START, -1)
	else:
		_arrive(story._start)
		_run()
	now = _look()


## A playthrough that goes on separately from here, such as for stepping back.
func copy() -> ContinuitPlaythrough:
	var other := ContinuitPlaythrough.new(story, _asks_chance)
	other._values = _values.duplicate()
	other._place = _place
	other._scene = _scene
	other._block = _block
	other._reason = _reason
	other._taken = _taken
	other._player_name = _player_name
	other._answers = _answers.duplicate()
	other._waiting = _waiting.duplicate()
	other._turns = _turns.duplicate()
	other._dice = _dice
	other._heard = _heard
	other.moves = moves
	other.now = now
	return other


## Goes on from a line.
func go_on() -> void:
	if now.kind != ContinuitMoment.Kind.LINE:
		push_error("There is no line to go on from.")
		return
	_go_on_wordings()
	_block += 1
	_proceed()


## Picks one of the [member ContinuitMoment.options] of a choice.
func pick(option_id: String) -> void:
	if now.kind == ContinuitMoment.Kind.CHOICE:
		for option in story._scenes[_scene].steps[_block].options:
			if option.id == option_id and _holds(option.when):
				_go_on_wordings()
				_taken = option.id
				_apply(option.changes)
				_follow(option.to)
				_proceed()
				return
	push_error("\"%s\" is not an option now." % option_id)


## Goes on from a choice where the player types, with what they typed. Gives [code]false[/code]
## when that leads nowhere, and the player should be asked again.
func answer(typed: String) -> bool:
	if now.kind != ContinuitMoment.Kind.CHOICE or not now.is_typed:
		push_error("There is no question to answer now.")
		return false
	if Text.trim(typed) == "":
		return false
	var step := story._scenes[_scene].steps[_block]
	var others := {}
	for option in step.options:
		if option.any_other:
			others[option.id] = true
	var picked := ""
	var other := ""
	for open in now.options:
		if others.has(open.id):
			if other == "":
				other = open.id
		elif picked == "" and Text.accepts(open.text, typed):
			picked = open.id
	if picked == "":
		picked = other
	if picked == "":
		return false
	if story._unanswered.has(step.keep):
		_answers[step.keep] = Text.trim(typed)
	pick(picked)
	return true


## Goes on from chance with the one of its [member ContinuitMoment.outcomes] that came up.
func take(outcome_id: String) -> void:
	if now.kind == ContinuitMoment.Kind.CHANCE:
		for outcome in story._scenes[_scene].steps[_block].outcomes:
			if outcome.id == outcome_id:
				_take(outcome)
				_proceed()
				return
	push_error("\"%s\" cannot come up now." % outcome_id)


## Walks into one of the [member ContinuitMoment.scenes] from free roam.
func enter(scene_id: String) -> void:
	var index := story._index_of_scene(scene_id)
	if _place != _At.ROAMING or index < 0 or not _is_open(index):
		push_error("The player cannot walk into \"%s\" now." % scene_id)
		return
	_arrive(index)
	_proceed()


## Puts the values of now in a text of your own, and takes its styles out.
## With [param rich] they become BBCode.
func fill(text: String, rich := false) -> String:
	var runs := _runs(text)
	return Text.rich(runs) if rich else Text.plain(runs)


# What a story remembers. The methods that change it follow the same rules as effects
# inside the story, and each counts as a trigger block of its own.

func get_flag(id: String) -> bool:
	return _get_value(ContinuitStory._Of.FLAG, id) == 1


## How many the player holds.
func get_item(id: String) -> int:
	return _get_value(ContinuitStory._Of.ITEM, id)


func get_stat(id: String) -> int:
	return _get_value(ContinuitStory._Of.STAT, id)


func get_faction(id: String) -> int:
	return _get_value(ContinuitStory._Of.FACTION, id)


func get_npc_status(id: String) -> ContinuitStory.NpcStatus:
	return _get_value(ContinuitStory._Of.NPC_STATUS, id) as ContinuitStory.NpcStatus


## Where an NPC is, or [code]null[/code] for nowhere the player can go.
func get_npc_area(id: String) -> ContinuitEntry:
	var variable := _find(ContinuitStory._Of.NPC_AREA, id)
	return null if variable < 0 or _values[variable] < 0 else story.areas[_values[variable]]


func is_area_unlocked(id: String) -> bool:
	return _get_value(ContinuitStory._Of.AREA_UNLOCKED, id) == 1


func get_quest_status(id: String) -> ContinuitStory.QuestStatus:
	return _get_value(ContinuitStory._Of.QUEST_STATUS, id) as ContinuitStory.QuestStatus


## The stage it is at, which is the first until the story sets another.
## [code]null[/code] for a quest without stages.
func get_quest_stage(id: String) -> ContinuitEntry:
	var variable := _find(ContinuitStory._Of.QUEST_STAGE, id)
	if variable < 0 or story.find(id).stages.is_empty():
		return null
	return story.find(id).stages[_values[variable]]


func was_scene_played(id: String) -> bool:
	return times_scene_played(id) > 0


## How often the player has left a scene, by any route.
func times_scene_played(id: String) -> int:
	return _get_value(ContinuitStory._Of.PLAYED, id)


## Whether a quest or scene has closed for good.
func has_expired(id: String) -> bool:
	if story._index_of_scene(id) < 0 and not story.find(id) in story.quests:
		_not_there(ContinuitStory._Of.EXPIRED, id)
		return false
	var variable := story._variable_of(ContinuitStory._Of.EXPIRED, id)
	return variable >= 0 and _values[variable] == 1


## What the player typed where the story remembers it, or what it says until then.
func get_answer(id: String) -> String:
	if not story._unanswered.has(id):
		push_error("The story remembers no answer \"%s\"." % id)
		return ""
	return _answers.get(id, story._unanswered[id])


## Changes what the story remembers. Nothing is for not having answered.
func set_answer(id: String, text: String) -> void:
	if not story._unanswered.has(id):
		push_error("The story remembers no answer \"%s\"." % id)
		return
	if Text.trim(text) == "":
		_answers.erase(id)
	else:
		_answers[id] = Text.trim(text)
	_refresh()


func set_flag(id: String, value: bool) -> void:
	_make(ContinuitStory._Of.FLAG, id, 1 if value else 0)


func give_item(id: String, count := 1) -> void:
	_make(ContinuitStory._Of.ITEM, id, count, true)


## Taking more than the player has leaves none.
func take_item(id: String, count := 1) -> void:
	_make(ContinuitStory._Of.ITEM, id, -_whole(count), true)


func adjust_stat(id: String, by: int) -> void:
	_make(ContinuitStory._Of.STAT, id, by, true)


func adjust_faction(id: String, by: int) -> void:
	_make(ContinuitStory._Of.FACTION, id, by, true)


## Moves an NPC to an area, or to nowhere without one.
func move_npc(id: String, area_id := "") -> void:
	var area := story._index_of_area(area_id)
	if area < 0 and area_id != "":
		_not_there(ContinuitStory._Of.AREA_UNLOCKED, area_id)
		return
	_make(ContinuitStory._Of.NPC_AREA, id, area)


func set_npc_status(id: String, status: ContinuitStory.NpcStatus) -> void:
	_make(ContinuitStory._Of.NPC_STATUS, id, status)


func set_area_unlocked(id: String, unlocked: bool) -> void:
	_make(ContinuitStory._Of.AREA_UNLOCKED, id, 1 if unlocked else 0)


func set_quest_status(id: String, status: ContinuitStory.QuestStatus) -> void:
	_make(ContinuitStory._Of.QUEST_STATUS, id, status)


## Also makes the quest active.
func set_quest_stage(id: String, stage_id: String) -> void:
	var variable := _find(ContinuitStory._Of.QUEST_STAGE, id)
	if variable < 0:
		return
	var stage := story._index_of_stage(id, stage_id)
	if stage < 0:
		push_error("The quest \"%s\" has no stage \"%s\"." % [id, stage_id])
		return
	_values[story._variable_of(ContinuitStory._Of.QUEST_STATUS, id)] = ContinuitStory.QuestStatus.ACTIVE
	_values[variable] = stage
	_expire()
	_refresh()


func advance_day(by := 1) -> void:
	if story.last_day == 0:
		push_error("This story has no day counter.")
	elif by < 0:
		push_error("Days only go forward.")
	else:
		_make(ContinuitStory._Of.DAY, "", by, true)


## Everything needed to go on later, as text to put in a save file. It refers to everything
## by ID, so that it still loads after the story was changed and exported again.
func save() -> String:
	var values := {}
	for i in _values.size():
		var variable := story._variables[i]
		var value: Variant = _values[i]
		# Positions in a list can change, so these are saved by ID.
		if variable.of == ContinuitStory._Of.NPC_AREA and value >= 0:
			value = story.areas[value].id
		elif variable.of == ContinuitStory._Of.QUEST_STAGE and story.find(variable.id).stages:
			value = story.find(variable.id).stages[value].id
		values[ContinuitStory._name_of(variable.of, variable.id)] = value
	var saved := {
		"continuitSave": 1,
		"place": _REASONS[_reason] if _place == _At.STUCK else _PLACES[_place],
	}
	if _scene >= 0:
		saved["scene"] = story.scenes[_scene].id
	# Where the story is stuck is kept as well, to go on from once it is mended.
	if _place == _At.BLOCK or _place == _At.STUCK and _scene >= 0:
		var steps := story._scenes[_scene].steps
		if _block < steps.size():
			saved["block"] = steps[_block].id
		if _place == _At.STUCK and _reason != ContinuitMoment.Reason.LOOP:
			if _block >= steps.size():
				saved["exit"] = "next"
			elif steps[_block].does in [ContinuitStory._Does.CHOICE, ContinuitStory._Does.CHANCE]:
				saved["exit"] = _taken
		if _waiting:
			saved["waiting"] = _waiting.map(func(at: Vector3i) -> Dictionary:
				var visit := {"scene": story.scenes[at.x].id, "block": story._scenes[at.x].steps[at.y].id}
				if at.z >= 0:
					visit["music"] = story.scenes[at.z].id
				return visit)
	# Music is saved as the scene it began in, as the author can choose another file.
	if _heard >= 0:
		saved["music"] = story.scenes[_heard].id
	if _player_name != "":
		saved["player"] = _player_name
	if _answers:
		saved["answers"] = _answers
	var wordings := {}
	for i in _turns.size():
		var wording := story._wordings[i]
		if wording.varies != ContinuitStory._Varies.NO and wording.cases[0].id != wording.id:
			wordings[wording.id] = wording.cases[_turns[i]].id
	if wordings:
		saved["dice"] = str(_dice)
		saved["wordings"] = wordings
	saved["values"] = values
	return JSON.stringify(saved, "", false)


## Goes on from a save. When the story has changed since, anything new in it starts as in
## a new game. If the place the player was at is gone, they are put at the start of that
## scene, or in free roam without it. A scene that was to go on after a visit, at a place
## that is gone, is left instead. Where the story was stuck, it goes on if that was mended.
## Gives [code]null[/code] when it is not a save.
## Whether the game is asked for chance is not in the save.
static func from_save(of_story: ContinuitStory, text: String, asks_chance := false) -> ContinuitPlaythrough:
	var json := JSON.new()
	var saved: Variant = json.data if json.parse(text) == OK else null
	# A text is not compared with a number, which would be an error of its own.
	var version: Variant = saved.get("continuitSave") if saved is Dictionary else null
	var is_save: bool = (version is float or version is int) and version == 1
	if not is_save or not saved.get("values") is Dictionary:
		push_error("This is not a save that this player can read.")
		return null
	var play := ContinuitPlaythrough.new(of_story, asks_chance)
	play._restore(saved)
	return play


func _restore(saved: Dictionary) -> void:
	for i in _values.size():
		var variable := story._variables[i]
		_values[i] = variable.start
		var value: Variant = saved["values"].get(ContinuitStory._name_of(variable.of, variable.id))
		if value is String:
			var index := -1
			if variable.of == ContinuitStory._Of.NPC_AREA:
				index = story._index_of_area(value)
			elif variable.of == ContinuitStory._Of.QUEST_STAGE:
				index = story._index_of_stage(variable.id, value)
			if index >= 0:
				_values[i] = index
		elif value is float or value is int:
			_values[i] = int(clamp(value, variable.least, variable.most))
	_expire()
	_player_name = _text(saved, "player")
	var answers: Variant = saved.get("answers")
	for id: String in (story._unanswered if answers is Dictionary else {}):
		if answers.get(id) is String:
			_answers[id] = answers[id]
	if _text(saved, "dice").is_valid_int():
		_dice = int(_text(saved, "dice")) & 0xffffffff
	var wordings: Variant = saved.get("wordings")
	if wordings is Dictionary:
		for i in _turns.size():
			var cases := story._wordings[i].cases
			for at in cases.size():
				if story._wordings[i].varies != ContinuitStory._Varies.NO and cases[at].id == _text(wordings, story._wordings[i].id):
					_turns[i] = at
	_waiting.clear()
	var waiting: Variant = saved.get("waiting")
	for visit: Variant in (waiting if waiting is Array else []):
		var from := story._index_of_scene(_text(visit, "scene")) if visit is Dictionary else -1
		if from < 0:
			continue
		var steps := story._scenes[from].steps
		var at := steps.size() - 1
		while at >= 0 and not (steps[at].id == _text(visit, "block") and steps[at].does == ContinuitStory._Does.VISIT):
			at -= 1
		if at < 0:
			_count(from)
		else:
			_waiting.append(Vector3i(from, at, _read_heard(visit, from)))

	var place := _text(saved, "place")
	_scene = story._index_of_scene(_text(saved, "scene"))
	_heard = _read_heard(saved, _scene)
	if place == _REASONS[ContinuitMoment.Reason.NO_START]:
		if story._start < 0:
			_get_stuck(ContinuitMoment.Reason.NO_START, -1)
		else:
			_arrive(story._start)
			_run()
	elif place == _PLACES[_At.ROAMING] or _scene < 0:
		_place = _At.ROAMING
		_scene = -1
		_stop_waiting()
		_expire()
	elif place == _PLACES[_At.ENDED]:
		_place = _At.ENDED
	elif place in _REASONS:
		_try_again(_text(saved, "block"), _text(saved, "exit"))
	else:
		var steps := story._scenes[_scene].steps
		var index := steps.size() - 1
		while index >= 0 and not (steps[index].id == _text(saved, "block") and _stops(steps[index])):
			index -= 1
		_go_to(_scene, maxi(0, index))
		_stop_waiting()
		_expire()
		# A game that asks for chance can save there, and may not ask any more.
		if index < 0 or steps[index].does == ContinuitStory._Does.CHANCE:
			_run()
	now = _look()


## What was heard. Without it, as in an older save, it is what the scene itself plays.
func _read_heard(saved: Dictionary, scene: int) -> int:
	var heard := story._index_of_scene(_text(saved, "music"))
	return scene if heard < 0 and scene >= 0 and story._scenes[scene].has_music else heard


## Gives no text for anything else that a damaged save can have there.
static func _text(saved: Dictionary, field: String) -> String:
	var found: Variant = saved.get(field)
	return found if found is String else ""


## Goes on from where the story was stuck. What the player picked there has done its
## changes already, so only where it leads is looked at again.
func _try_again(id: String, exit: String) -> void:
	var steps := story._scenes[_scene].steps
	var index := steps.size() if id == "" and exit == "next" else 0
	for i in steps.size():
		if id != "" and steps[i].id == id:
			index = i
	_go_to(_scene, index)
	_stop_waiting()
	_expire()
	if id != "" and index < steps.size() and steps[index].id == id:
		for option in steps[index].options:
			if option.id == exit:
				_taken = exit
				_follow(option.to)
				_run()
				return
		for outcome in steps[index].outcomes:
			if outcome.id == exit:
				_taken = exit
				_follow(outcome.to)
				_run()
				return
	_run()


func _runs(text: String) -> Array[Text.Run]:
	return Text.runs(text, _shown, story._says.bind(_values, _turns))


func _shown(name: String) -> Variant:
	if name == "player":
		return player_name
	if story._unanswered.has(name):
		return _answers.get(name, story._unanswered[name])
	var variable := -1
	if name == "day" and story.last_day > 0:
		variable = story._variable_of(ContinuitStory._Of.DAY, "")
	else:
		for of: ContinuitStory._Of in [ContinuitStory._Of.ITEM, ContinuitStory._Of.STAT, ContinuitStory._Of.FACTION]:
			variable = maxi(variable, story._variable_of(of, name))
	return null if variable < 0 else str(_values[variable])


func _proceed() -> void:
	moves += 1
	_run()
	_refresh()


func _refresh() -> void:
	now = _look()
	changed.emit()


func _holds(condition: ContinuitStory._Condition) -> bool:
	return condition == null or condition.holds(_values)


# Words that are others each time they are shown decide nothing in the story, so they are
# not among its values.

func _vary(seed_value: int) -> void:
	_dice = seed_value
	_turns.clear()
	for wording in story._wordings:
		var count := wording.cases.size()
		_turns.append(_next(count) if wording.varies == ContinuitStory._Varies.RANDOM and count > 1 else 0)
	# In a new playthrough there is nothing to look at yet.
	if now != null:
		_refresh()


## Goes on with every wording that the player has seen in the block they leave.
func _go_on_wordings() -> void:
	if not story._wordings.any(func(wording: ContinuitStory._Wording) -> bool: return wording.varies != ContinuitStory._Varies.NO):
		return
	var seen := {}
	var see := func(id: String) -> Variant:
		seen[id] = true
		return null
	var step := story._scenes[_scene].steps[_block]
	Text.runs(step.text, func(_name: String) -> Variant: return null, see)
	for option in step.options:
		Text.runs(option.text, func(_name: String) -> Variant: return null, see)
	for i in _turns.size():
		var wording := story._wordings[i]
		var count := wording.cases.size()
		if count < 2 or not seen.has(wording.id):
			continue
		match wording.varies:
			ContinuitStory._Varies.IN_ORDER:
				_turns[i] = mini(_turns[i] + 1, count - 1)
			ContinuitStory._Varies.AROUND:
				_turns[i] = (_turns[i] + 1) % count
			ContinuitStory._Varies.RANDOM:
				# With only two, never the same twice would be taking turns.
				_turns[i] = _next(2) if count == 2 else (_turns[i] + 1 + _next(count - 1)) % count


## A roll that comes out the same in every player of Continuit's stories.
func _next(among: int) -> int:
	_dice = (_dice * 1664525 + 1013904223) & 0xffffffff
	return (_dice >> 16) % among


## Whether a block can wait for the player or the game.
static func _stops(step: ContinuitStory._Step) -> bool:
	return step.does in [ContinuitStory._Does.LINE, ContinuitStory._Does.CHOICE, ContinuitStory._Does.CHANCE]


func _look() -> ContinuitMoment:
	var moment := ContinuitMoment.new()
	if _scene >= 0:
		moment.scene = story.scenes[_scene]
	match _place:
		_At.BLOCK:
			var step := story._scenes[_scene].steps[_block]
			moment.id = step.id
			var runs := _runs(step.text)
			moment.text = Text.plain(runs)
			moment.rich_text = Text.rich(runs)
			if step.does == ContinuitStory._Does.LINE:
				moment.kind = ContinuitMoment.Kind.LINE
				moment.speaker = step.speaker
				moment.npc = step.npc
				moment.emotion = step.emotion
				moment.presence = step.presence
				moment.sound = step.sound
				return moment
			if step.does == ContinuitStory._Does.CHANCE:
				moment.kind = ContinuitMoment.Kind.CHANCE
				for each in step.outcomes:
					var outcome := ContinuitMoment.Outcome.new()
					outcome.id = each.id
					outcome.weight = each.weight
					moment.outcomes.append(outcome)
				return moment if step.outcomes else _stuck(ContinuitMoment.Reason.NO_OPTION, moment.scene)
			moment.kind = ContinuitMoment.Kind.CHOICE
			moment.is_typed = step.is_typed
			for each in step.options:
				# One that went away is not coming back, so it is not ruled out either.
				if each.picked >= 0 and _values[each.picked] == 1:
					continue
				var option := ContinuitMoment.Option.new()
				option.id = each.id
				runs = _runs(each.text)
				option.text = Text.plain(runs)
				option.rich_text = Text.rich(runs)
				(moment.options if _holds(each.when) else moment.ruled_out).append(option)
				if step.time_limit > 0 and option.id == step.time_up and moment.options.has(option):
					moment.time_up = option
					moment.time_limit = step.time_limit
			if moment.options.is_empty():
				return _stuck(ContinuitMoment.Reason.NO_OPTION, moment.scene)
		_At.ROAMING:
			moment.kind = ContinuitMoment.Kind.ROAMING
			for i in story.scenes.size():
				if _is_open(i):
					moment.scenes.append(story.scenes[i])
			if moment.scenes.is_empty():
				return _stuck(ContinuitMoment.Reason.NOTHING_OPEN, null)
		_At.ENDED:
			moment.kind = ContinuitMoment.Kind.ENDED
		_:
			return _stuck(_reason, moment.scene)
	return moment


static func _stuck(why: ContinuitMoment.Reason, scene: ContinuitEntry) -> ContinuitMoment:
	var moment := ContinuitMoment.new()
	moment.kind = ContinuitMoment.Kind.STUCK
	moment.scene = scene
	moment.reason = why
	return moment


## Runs blocks that need nothing from the player.
func _run() -> void:
	for i in _AUTOMATIC_LIMIT:
		if _place != _At.BLOCK:
			return
		var scene := story._scenes[_scene]
		if _block >= scene.steps.size():
			_follow(scene.next)
			continue
		var step := scene.steps[_block]
		match step.does:
			ContinuitStory._Does.LINE:
				if _holds(step.when):
					return
				_block += 1
			ContinuitStory._Does.CHOICE:
				return
			ContinuitStory._Does.TRIGGER:
				if _holds(step.when):
					_apply(step.changes)
				_block += 1
			ContinuitStory._Does.CHECK:
				var to := step.otherwise
				for branch in step.branches:
					if branch.when.holds(_values):
						to = branch.to
						break
				_follow(to)
			ContinuitStory._Does.CHANCE:
				if not _holds(step.when):
					_block += 1
				elif _asks_chance or step.outcomes.is_empty():
					return
				else:
					_take(_roll(step.outcomes))
			ContinuitStory._Does.VISIT:
				if _holds(step.when):
					_follow(step.to, true)
				else:
					_block += 1
	if _place == _At.BLOCK:
		_get_stuck(ContinuitMoment.Reason.LOOP, _scene)


func _take(outcome: ContinuitStory._Outcome) -> void:
	_taken = outcome.id
	_apply(outcome.changes)
	_follow(outcome.to)


static func _roll(outcomes: Array[ContinuitStory._Outcome]) -> ContinuitStory._Outcome:
	var all := 0
	for outcome in outcomes:
		all += outcome.weight
	# randf() has too few digits for long odds.
	var left := randi() / 4294967296.0 * all
	for outcome in outcomes:
		left -= outcome.weight
		if left < 0:
			return outcome
	return outcomes[-1]


## Follows a link out of a block, or out of the end of a scene.
func _follow(to: int, is_visit := false) -> void:
	match to:
		ContinuitStory._CONTINUE:
			_block += 1
			return
		ContinuitStory._UNDECIDED:
			_get_stuck(ContinuitMoment.Reason.UNDECIDED, _scene)
			return
		ContinuitStory._NOWHERE:
			_get_stuck(ContinuitMoment.Reason.NO_DESTINATION, _scene)
			return
	if is_visit:
		# A scene can be visited from itself. Waiting in the same place twice would only
		# play what follows it twice.
		for i in range(_waiting.size() - 1, -1, -1):
			if _waiting[i].x == _scene and _waiting[i].y == _block:
				_waiting.remove_at(i)
		_waiting.append(Vector3i(_scene, _block, _heard))
	else:
		# A scene counts as played once the player leaves it, by any route.
		_count(_scene)
	if to == ContinuitStory._RETURN and _waiting:
		var back: Vector3i = _waiting.pop_back()
		_go_to(back.x, back.y + 1)
		_heard = back.z
	elif to == ContinuitStory._RETURN or to == ContinuitStory._LEAVE:
		_place = _At.ROAMING
		_scene = -1
	elif to == ContinuitStory._ENDING:
		_place = _At.ENDED
	else:
		_arrive(to)
	_stop_waiting()
	_expire()


## When nothing leads back to the scenes that wait, the player has left those too.
func _stop_waiting() -> void:
	if _place == _At.BLOCK and story._scenes[_scene].can_return:
		return
	for left in _waiting:
		_count(left.x)
	_waiting.clear()


## Counts a scene as played once more.
func _count(scene: int) -> void:
	_set_value(story._scenes[scene].played, 1, true)


## Begins a scene, and its music.
func _arrive(scene: int) -> void:
	_go_to(scene, 0)
	if story._scenes[scene].has_music:
		_heard = scene


func _go_to(scene: int, block: int) -> void:
	_place = _At.BLOCK
	_scene = scene
	_block = block


func _get_stuck(why: ContinuitMoment.Reason, scene: int) -> void:
	_place = _At.STUCK
	_reason = why
	_scene = scene


func _apply(changes: Array[ContinuitStory._Change]) -> void:
	for change in changes:
		_set_value(change.variable, change.value, change.is_added)
	_expire()


func _set_value(variable: int, value: int, is_added: bool) -> void:
	if is_added:
		var limits := story._variables[variable]
		value = clampi(_values[variable] + value, limits.least, limits.most)
	_values[variable] = value


## Closes what has run out of time. One quest failing can end another, so this repeats
## until nothing changes. Each round looks at every "until" before closing anything, so
## the order of the lists never matters.
func _expire() -> void:
	while true:
		var closing: Array[int] = []
		for expiry in story._expiries:
			if _values[expiry.expired] == 0 and expiry.until.holds(_values):
				closing.append(expiry.expired)
		for variable in closing:
			_values[variable] = 1
		var has_failed := false
		for expiry in story._expiries:
			if (expiry.quest_status >= 0 and _values[expiry.expired] == 1
					and _values[expiry.quest_status] == ContinuitStory.QuestStatus.ACTIVE):
				_values[expiry.quest_status] = ContinuitStory.QuestStatus.FAILED
				has_failed = true
		if closing.is_empty() and not has_failed:
			return


func _is_open(index: int) -> bool:
	var scene := story._scenes[index]
	if (not scene.is_open
			or not scene.is_repeatable and _values[scene.played] > 0
			or scene.expired >= 0 and _values[scene.expired] == 1
			or scene.area_unlocked >= 0 and _values[scene.area_unlocked] == 0
			or not _holds(scene.when)):
		return false
	if scene.quest == null:
		return true
	match _values[scene.quest.status]:
		ContinuitStory.QuestStatus.NOT_STARTED:
			return ((scene.quest.expired < 0 or _values[scene.quest.expired] == 0)
					and _holds(scene.quest.when))
		ContinuitStory.QuestStatus.FAILED:
			return false
	return true


func _get_value(of: ContinuitStory._Of, id: String) -> int:
	var variable := _find(of, id)
	return 0 if variable < 0 else _values[variable]


func _make(of: ContinuitStory._Of, id: String, value: int, is_added := false) -> void:
	var variable := _find(of, id)
	if variable < 0:
		return
	_set_value(variable, _whole(value), is_added)
	_expire()
	_refresh()


## No amount is larger, and adding two of these cannot overflow.
static func _whole(value: int) -> int:
	return clampi(value, -ContinuitStory._MOST, ContinuitStory._MOST)


func _find(of: ContinuitStory._Of, id: String) -> int:
	var variable := story._variable_of(of, id)
	if variable < 0:
		_not_there(of, id)
	return variable


static func _not_there(of: ContinuitStory._Of, id: String) -> void:
	const WHAT := ["flag", "item", "stat", "faction", "NPC", "NPC", "area", "quest", "quest",
			"day", "scene", "option", "quest or scene"]
	push_error("The story has no %s \"%s\"." % [WHAT[of], id])
