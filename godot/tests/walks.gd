extends SceneTree
## Plays stories along every route that Continuit's own engine recorded, and compares
## every situation on the way. The recordings are made by
## crates/continuit-core/tests/bundle.rs, in the folder that WALKS names. Several of
## these can run side by side, each with the names of some of the files.

const Watch := preload("watch.gd")
const Text := preload("../addons/continuit/continuit_text.gd")

var _faults := 0


func _initialize() -> void:
	var watch := Watch.new()
	OS.add_logger(watch)
	var folder := OS.get_environment("WALKS")
	var files := OS.get_cmdline_user_args()
	if files.is_empty() and folder != "":
		files = DirAccess.get_files_at(folder)
	if files.is_empty():
		printerr("Set WALKS to a folder of recordings.")
		quit(1)
		return
	var total := PackedInt64Array([0, 0, 0])
	for file in files:
		var read: Variant = JSON.parse_string(FileAccess.get_file_as_string(folder.path_join(file)))
		if file == "text.list":
			_compare_texts(read)
			continue
		if file == "answers.list":
			for one: Dictionary in read:
				if Text.accepts(one["answers"], one["typed"]) != one["is"]:
					_fail("%s for %s should be %s" % [one["typed"], one["answers"], one["is"]])
			continue
		if read.is_empty():
			_fail(file + " is empty")
		for walk: Dictionary in read:
			_compare(walk, "%s story %d" % [file, total[0]], total)
			total[0] += 1
	for error in watch.take():
		_fail(error)
	print("%d stories, %d situations and %d moves compared. %d differ." % [total[0], total[1], total[2], _faults])
	quit(1 if _faults else 0)


func _fail(what: String) -> void:
	_faults += 1
	if _faults <= 20:
		printerr(what)


func _compare_texts(list: Dictionary) -> void:
	var value := func(name: String) -> Variant: return list["values"].get(name)
	var words := func(name: String) -> Variant: return list["wordings"].get(name)
	for one: Dictionary in list["texts"]:
		var found := []
		for run in Text.runs(one["text"], value, words):
			var style := ("b" if run.bold else "") + ("i" if run.italic else "")
			found.append([run.text] if style == "" else [run.text, style])
		if found != one["runs"]:
			_fail("%s gives %s, not %s" % [one["text"], found, one["runs"]])


func _compare(walk: Dictionary, name: String, total: PackedInt64Array) -> void:
	var story := ContinuitStory.parse(walk["story"])
	if story == null:
		_fail(name + " cannot be read")
		return
	var states: Array = walk["states"]
	var reached: Array[ContinuitPlaythrough] = []
	reached.resize(states.size())
	reached[0] = ContinuitPlaythrough.new(story, true)
	reached[0]._vary(int(walk["seed"]))
	_check(reached[0], walk, 0, name)
	for i in states.size():
		total[1] += 1
		var next: Array = states[i]["next"]
		if _actions(reached[i].now) != next.map(func(move: Array) -> String: return move[0]):
			_fail("%s, situation %d: %s, not %s" % [name, i, _actions(reached[i].now), next])
			return
		var saved := reached[i].save()
		for move: Array in next:
			# Every move is made after saving and loading, so a save that leaves
			# something out cannot go unnoticed.
			var play := ContinuitPlaythrough.from_save(story, saved, true)
			_check(play, walk, i, name)
			match play.now.kind:
				ContinuitMoment.Kind.LINE: play.go_on()
				ContinuitMoment.Kind.CHOICE: play.pick(move[0])
				ContinuitMoment.Kind.CHANCE: play.take(move[0])
				_: play.enter(move[0])
			total[2] += 1
			if move[1] == null:
				continue
			var index := int(move[1])
			if not _check(play, walk, index, name, move[2] if move.size() > 2 else null):
				return
			if reached[index] == null:
				reached[index] = play


func _check(play: ContinuitPlaythrough, walk: Dictionary, index: int, name: String, says: Variant = null) -> bool:
	var state: Dictionary = walk["states"][index]
	var found := [_describe(play.now), _says(play.now)]
	var expected := [state["now"], state["says"] if says == null else says]
	for i in state["values"].size():
		found.append(_value(play, walk["variables"][i]))
		expected.append(int(state["values"][i]))
	if found == expected:
		return true
	_fail("%s, situation %d:\n  %s should be\n  %s" % [name, index, found, expected])
	return false


static func _actions(now: ContinuitMoment) -> Array:
	match now.kind:
		ContinuitMoment.Kind.LINE: return ["continue"]
		ContinuitMoment.Kind.CHOICE: return now.options.map(func(option: ContinuitMoment.Option) -> String: return option.id)
		ContinuitMoment.Kind.CHANCE: return now.outcomes.map(func(outcome: ContinuitMoment.Outcome) -> String: return outcome.id)
	return Array(now.scenes.map(func(scene: ContinuitEntry) -> String: return scene.id))


## What there is to read. Options are in the author's order, open or not.
static func _says(now: ContinuitMoment) -> Array:
	if now.kind == ContinuitMoment.Kind.LINE:
		return [now.text]
	if now.kind != ContinuitMoment.Kind.CHOICE:
		return []
	var options := now.options + now.ruled_out
	options.sort_custom(func(a: ContinuitMoment.Option, b: ContinuitMoment.Option) -> bool: return a.id < b.id)
	return [now.text] + options.map(func(option: ContinuitMoment.Option) -> String: return option.text)


static func _describe(now: ContinuitMoment) -> String:
	match now.kind:
		ContinuitMoment.Kind.LINE: return "line %s %s" % [now.scene.id, now.id]
		ContinuitMoment.Kind.CHOICE: return "choice %s %s" % [now.scene.id, now.id]
		ContinuitMoment.Kind.CHANCE: return "chance %s %s" % [now.scene.id, now.id]
		ContinuitMoment.Kind.ROAMING: return "roaming"
		ContinuitMoment.Kind.ENDED: return "ended " + now.scene.id
	var reason: String = ContinuitMoment.Reason.find_key(now.reason).to_camel_case()
	return "stuck " + reason + (" " + now.scene.id if now.scene else "")


## Reads a value the way a game would, as the number Continuit has for it.
static func _value(play: ContinuitPlaythrough, variable: String) -> int:
	var id := variable.get_slice(" ", 1)
	match variable.get_slice(" ", 0):
		"flag": return int(play.get_flag(id))
		"item": return play.get_item(id)
		"stat": return play.get_stat(id)
		"faction": return play.get_faction(id)
		"npcStatus": return play.get_npc_status(id)
		"npcArea": return play.story.areas.find(play.get_npc_area(id))
		"areaUnlocked": return int(play.is_area_unlocked(id))
		"questStatus": return play.get_quest_status(id)
		"questStage": return maxi(0, play.story.find(id).stages.find(play.get_quest_stage(id)))
		"day": return play.day
		"played":
			# Continuit stops counting just past what the story asks about.
			var most := variable.get_slice(" ", 2).to_int() if variable.get_slice_count(" ") > 2 else 1
			return mini(play.times_scene_played(id), most)
		"expired": return int(play.has_expired(id))
	return -99
