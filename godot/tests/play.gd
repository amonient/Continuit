extends SceneTree
## Tests what a game does with the player, apart from playing the same as Continuit,
## which walks.gd compares. These follow PlaythroughTests.cs of the Unity player.

const Watch := preload("watch.gd")

const WORLD := """
	"flags": [{"id": "flg_a", "name": "A"}],
	"items": [{"id": "itm_rope", "name": "Rope", "start": 1, "max": 3}],
	"stats": [{"id": "stt_nerve", "name": "Nerve", "min": -2, "start": 0, "max": 2}],
	"factions": [{"id": "fac_guild", "name": "Guild", "min": 0, "start": 0, "max": 9}],
	"areas": [{"id": "are_quay", "name": "Quay", "unlocked": true}, {"id": "are_mill", "name": "Mill"}],
	"npcs": [{"id": "npc_mara", "name": "Mara", "area": "are_quay"}],
	"quests": [{"id": "qst_bell", "name": "Bell",
		"availability": {"until": {"type": "day", "compare": ">=", "value": 3}},
		"stages": [{"id": "stg_ask", "name": "Ask"}, {"id": "stg_dive", "name": "Dive"}]}]"""

const SCENES := """
	{"id": "scn_a", "name": "Quay", "area": "are_quay", "quest": "qst_bell", "presence": "remote",
	 "next": "leave", "blocks": [
		{"type": "dialogue", "id": "blk_1", "speaker": {"npc": "npc_mara"}, "emotion": "wary",
		 "text": "Tide\\u2019s \\"out\\".\\n\\ud83d\\udd14"},
		{"type": "dialogue", "id": "blk_2", "speaker": "player", "presence": "flashback", "text": "Then we walk."},
		{"type": "choice", "id": "blk_3", "prompt": "Well?", "options": [
			{"id": "opt_yes", "text": "Yes", "to": "continue"},
			{"id": "opt_no", "text": "No", "to": "continue",
			 "when": {"type": "flag", "flag": "flg_a", "is": true}}]}]},
	{"id": "scn_b", "name": "Mill", "area": "are_mill", "open": {}, "next": "ending"}"""

var _watch := Watch.new()
var _test := ""
var _checked := 0
var _faults := 0


func _initialize() -> void:
	OS.add_logger(_watch)
	_run.call_deferred()


func _run() -> void:
	var tests := 0
	for method in get_method_list():
		if method["name"].begins_with("test_"):
			_test = method["name"]
			var before := _checked
			await call(_test)
			_errors([])
			if _checked < before + 2:
				_same(true, false, "it stopped early")
			tests += 1
	print("%d tests, %d checks, %d failed." % [tests, _checked, _faults])
	quit(1 if _faults or tests < 11 else 0)


func _same(found: Variant, expected: Variant, what := "") -> void:
	_checked += 1
	if typeof(found) != typeof(expected) or found != expected:
		_faults += 1
		printerr("%s %s: %s should be %s" % [_test, what, found, expected])


## The errors since the last time. A script that fails shows up here too.
func _errors(expected: Array) -> void:
	_same(Array(_watch.take()), expected, "errors")


static func bundle(scenes := SCENES, extra := "") -> String:
	return "{\"continuit\": 2, \"name\": \"Test\", \"start\": \"scn_a\", \"lastDay\": 5, %s \"world\": {%s}, \"scenes\": [%s]}" \
			% [extra, WORLD, scenes]


static func begin(text := bundle()) -> ContinuitPlaythrough:
	return ContinuitPlaythrough.new(ContinuitStory.parse(text))


func test_shows_all_there_is_to_a_line() -> void:
	var play := begin()
	var line := play.now
	_same(line.text, "Tide\u2019s \"out\".\n\U01F514")
	_same([line.kind, line.speaker, line.npc.name, line.emotion, line.presence],
			[ContinuitMoment.Kind.LINE, ContinuitMoment.Speaker.NPC, "Mara", "wary", ContinuitMoment.Presence.REMOTE])
	_same([line.scene.name, line.scene.area.name, line.scene.quest.name], ["Quay", "Quay", "Bell"])
	play.go_on()
	line = play.now
	_same([line.speaker, line.npc, line.emotion, line.presence],
			[ContinuitMoment.Speaker.PLAYER, null, "", ContinuitMoment.Presence.FLASHBACK])


func _timed(option: String, flag := "") -> ContinuitMoment:
	var limit := "\"prompt\": \"Well?\", \"timeLimit\": {\"seconds\": 8, \"option\": \"%s\"}" % option
	var play := begin(bundle(SCENES.replace("\"prompt\": \"Well?\"", limit)))
	if flag:
		play.set_flag(flag, true)
	play.go_on()
	play.go_on()
	return play.now


## With any other answer, that is the first option.
func _asking(other := "") -> ContinuitPlaythrough:
	var scenes := """
		{"id": "scn_a", "name": "", "blocks": [{"type": "choice", "id": "blk_1", "typed": true, "options": [%s
			{"id": "opt_rope", "text": "{itm_rope}, one rope", "to": {"scene": "scn_b"}},
			{"id": "opt_flag", "text": "secret", "to": {"scene": "scn_b"},
			 "when": {"type": "flag", "flag": "flg_a", "is": true}}]}]},
		{"id": "scn_b", "name": "", "next": "ending"}, {"id": "scn_c", "name": "", "next": "leave"}""" % other
	return begin(bundle(scenes))


func test_takes_an_answer_that_is_typed() -> void:
	var play := _asking()
	_same(play.now.is_typed, true)
	for wrong: String in ["", " ", "two", "secret"]:
		_same(play.answer(wrong), false, wrong)
	_same(play.now.kind, ContinuitMoment.Kind.CHOICE)
	_same([play.answer(" One ROPE!"), play.now.kind], [true, ContinuitMoment.Kind.ENDED])
	_same(play.answer("1"), false)
	_errors(["There is no question to answer now."])
	# What is right goes before any other answer, wherever that is in the list.
	const OTHER := "{\"id\": \"opt_other\", \"text\": \"\", \"anyOther\": true, \"to\": {\"scene\": \"scn_c\"}},"
	play = _asking(OTHER)
	_same([play.answer("1"), play.now.kind], [true, ContinuitMoment.Kind.ENDED])
	play = _asking(OTHER)
	_same([play.answer(""), play.answer("two"), play.now.kind], [false, true, ContinuitMoment.Kind.STUCK])


func test_remembers_what_was_typed() -> void:
	const SCENE := """{"id": "scn_a", "name": "", "next": "ending", "blocks": [
		{"type": "choice", "id": "blk_1", "prompt": "Not {ans_ship}?", "typed": true, "keep": "ans_ship",
		 "options": [{"id": "opt_any", "text": "", "anyOther": true, "to": "continue"}]},
		{"type": "dialogue", "id": "blk_2", "speaker": "narrator", "text": "The *{ans_ship}* sails."}]}"""
	var text := bundle(SCENE, "\"translations\": {\"fr\": {\"ans_ship\": \"le bateau\"}},").replace("\"flags\":",
			"\"answers\": [{\"id\": \"ans_ship\", \"name\": \"Ship\", \"start\": \"the boat\"}], \"flags\":")
	var play := begin(text)
	_same(play.now.text, "Not the boat?")
	_same(ContinuitPlaythrough.new(ContinuitStory.parse(text, "fr")).now.text, "Not le bateau?")
	var before := play.copy()
	_same(play.answer(" The *Petrel* \\"), true)
	_same(play.now.text, "The The *Petrel* \\ sails.")
	_same(ContinuitPlaythrough.from_save(play.story, play.save()).now.text, "The The *Petrel* \\ sails.")
	_same(before.get_answer("ans_ship"), "the boat")
	play.set_answer("ans_ship", "Gull")
	_same(play.now.text, "The Gull sails.")
	play.set_answer("ans_ship", "")
	_same(play.get_answer("ans_ship"), "the boat")
	_same(play.get_answer("ans_gone"), "")
	_errors(["The story remembers no answer \"ans_gone\"."])


func test_the_sample_asks_until_the_answer_is_right() -> void:
	var sample: Control = load("res://addons/continuit/sample/story_player.tscn").instantiate()
	root.add_child(sample)
	sample._begin(_asking())
	var field: LineEdit = sample.get_node("%Actions").get_child(0)
	_same(sample.get_node("%Actions").get_child_count(), 2)
	field.text = "two"
	sample.get_node("%Actions").get_child(1).pressed.emit()
	_same([field.text, field.placeholder_text], ["", "That is not it. Try again."])
	field.text = "one rope"
	field.text_submitted.emit(field.text)
	_same(sample.get_node("%Text").get_parsed_text(), "The end.")
	sample.queue_free()


func test_says_how_long_there_is_for_a_choice() -> void:
	var choice := _timed("opt_yes")
	_same([choice.time_limit, choice.time_up], [8, choice.options[0]])
	# Time never picks what is ruled out, or not there.
	choice = _timed("opt_no")
	_same([choice.time_limit, choice.time_up], [0, null])
	_same(_timed("opt_no", "flg_a").time_up.id, "opt_no")
	_same(_timed("opt_gone").time_limit, 0)


## Goes around until the rope is gone, which three in four times takes longer.
const DICE := """
	{"id": "scn_a", "name": "Quay", "next": {"scene": "scn_a"}, "blocks": [
		{"type": "chance", "id": "blk_1", "when": {"type": "item", "item": "itm_rope", "compare": ">=", "value": 1},
		 "outcomes": [
			{"id": "out_lost", "weight": 1, "to": "continue",
			 "effects": [{"type": "takeItem", "item": "itm_rope", "count": 1}]},
			{"id": "out_kept", "weight": 3, "to": "continue"}]},
		{"type": "dialogue", "id": "blk_2", "speaker": "narrator", "text": "{itm_rope}"}]}"""


func test_rolls_by_the_odds() -> void:
	var story := ContinuitStory.parse(bundle(DICE))
	var lost := 0
	for i in 4000:
		lost += int(ContinuitPlaythrough.new(story).now.text == "0")
	_same(lost > 800 and lost < 1200, true, "%d of 4000" % lost)


func test_leaves_chance_to_a_game_that_asks() -> void:
	var story := ContinuitStory.parse(bundle(DICE))
	var play := ContinuitPlaythrough.new(story, true)
	_same(play.now.kind, ContinuitMoment.Kind.CHANCE)
	_same(play.now.outcomes.map(func(o: ContinuitMoment.Outcome) -> Array: return [o.id, o.weight]),
			[["out_lost", 1], ["out_kept", 3]])
	play.take("out_gone")
	play.go_on()
	_errors(["\"out_gone\" cannot come up now.", "There is no line to go on from."])

	# It still asks after a copy, and a save can go on in a game that does not.
	var save := play.save()
	_same(ContinuitPlaythrough.from_save(story, save).now.kind, ContinuitMoment.Kind.LINE)
	_same(ContinuitPlaythrough.from_save(story, save, true).now.kind, ContinuitMoment.Kind.CHANCE)
	play = play.copy()
	play.take("out_kept")
	_same(play.now.text, "1")
	play.go_on()
	play.take("out_lost")
	play.go_on()
	_same(play.now.text, "0")

	var empty := begin(bundle("{\"id\": \"scn_a\", \"blocks\": [{\"type\": \"chance\", \"id\": \"blk_1\", \"outcomes\": []}]}"))
	_same([empty.now.kind, empty.now.reason], [ContinuitMoment.Kind.STUCK, ContinuitMoment.Reason.NO_OPTION])


func test_puts_values_and_the_name_in_what_is_said() -> void:
	var scenes := SCENES.replace("Then we walk.", "**{player}**: {itm_rope} [ 2 on day {day}, {itm_gone}.") \
			.replace("Well?", "*{stt_nerve}*").replace("Yes", "{fac_guild}")
	var play := begin(bundle(scenes, "\"playerName\": \"Wren\","))
	play.go_on()
	_same(play.now.text, "Wren: 1 [ 2 on day 1, {itm_gone}.")
	play.player_name = " [b]*Ash* "
	play.give_item("itm_rope")
	_same(play.now.rich_text, "[b][lb]b]*Ash*[/b]: 2 [lb] 2 on day 1, {itm_gone}.")
	var label := RichTextLabel.new()
	label.bbcode_enabled = true
	label.text = play.now.rich_text
	_same(label.get_parsed_text(), play.now.text)
	label.free()

	# The name is kept, and a game can go back to the one in the story.
	play = ContinuitPlaythrough.from_save(play.story, play.save()).copy()
	_same(play.player_name, "[b]*Ash*")
	play.player_name = ""
	_same(ContinuitPlaythrough.from_save(play.story, play.save()).player_name, "Wren")
	_same(play.fill("{player} hat *{itm_rope}*"), "Wren hat 2")
	_same(play.fill("*{day}*", true), "[i]1[/i]")

	play.go_on()
	_same([play.now.text, play.now.rich_text, play.now.options[0].text], ["0", "[i]0[/i]", "0"])


## A quay that visits a shop, which returns by way of its till.
const VISITS := """
	{"id": "scn_a", "name": "Quay", "next": "ending", "blocks": [
		{"type": "visit", "id": "blk_1", "scene": "scn_shop", "when": {"type": "flag", "flag": "flg_a", "is": true}},
		{"type": "visit", "id": "blk_2", "scene": "scn_shop"},
		{"type": "dialogue", "id": "blk_3", "speaker": "narrator", "text": "Back."}]},
	{"id": "scn_shop", "name": "Shop", "next": {"scene": "scn_till"}, "blocks": [
		{"type": "dialogue", "id": "blk_4", "speaker": "narrator", "text": "Rope?"}]},
	{"id": "scn_till", "name": "Till", "next": "return", "blocks": [
		{"type": "dialogue", "id": "blk_5", "speaker": "narrator", "text": "Thanks."}]}"""


func test_comes_back_from_a_visit_also_after_a_save() -> void:
	var play := begin(bundle(VISITS))
	_same(play.now.id, "blk_4")
	var copy := play.copy()
	play = ContinuitPlaythrough.from_save(play.story, play.save())
	play.go_on()
	_same([play.was_scene_played("scn_shop"), play.was_scene_played("scn_a")], [true, false])
	play.go_on()
	_same(play.now.id, "blk_3")
	copy.go_on()
	copy.go_on()
	_same(copy.now.id, "blk_3")
	copy.go_on()
	_same(copy.now.kind, ContinuitMoment.Kind.ENDED)


const SOUNDS := """
	{"id": "scn_a", "name": "", "music": {"file": "rain.mp3"}, "next": {"scene": "scn_b"}, "blocks": [
		{"type": "dialogue", "id": "blk_1", "speaker": "narrator", "text": "", "sound": "bell.ogg"},
		{"type": "visit", "id": "blk_2", "scene": "scn_shop"},
		{"type": "dialogue", "id": "blk_3", "speaker": "narrator", "text": ""}]},
	{"id": "scn_shop", "name": "", "music": {"file": "shop.mp3"}, "next": "return", "blocks": [
		{"type": "dialogue", "id": "blk_4", "speaker": "narrator", "text": ""}]},
	{"id": "scn_b", "name": "", "next": {"scene": "scn_c"}, "blocks": [
		{"type": "dialogue", "id": "blk_5", "speaker": "narrator", "text": ""}]},
	{"id": "scn_c", "name": "", "music": "silence", "next": "leave", "blocks": [
		{"type": "dialogue", "id": "blk_6", "speaker": "narrator", "text": ""}]}"""


func test_knows_what_is_heard_also_after_a_visit_and_a_save() -> void:
	var play := begin(bundle(SOUNDS))
	_same([play.music, play.now.sound, play.moves], ["rain.mp3", "bell.ogg", 0])
	play.set_flag("flg_a", true)
	_same(play.moves, 0, "the line is not a new one")
	play.go_on()
	_same([play.music, play.now.sound, play.moves], ["shop.mp3", "", 1])
	var copy := play.copy()
	_same([copy.music, copy.moves], ["shop.mp3", 1])
	play = ContinuitPlaythrough.from_save(play.story, play.save())
	_same(play.music, "shop.mp3")
	# A save from before there was any sound.
	var saved: Dictionary = JSON.parse_string(play.save())
	saved.erase("music")
	saved["waiting"][0].erase("music")
	var old := ContinuitPlaythrough.from_save(play.story, JSON.stringify(saved))
	_same(old.music, "shop.mp3")
	old.go_on()
	_same(old.music, "rain.mp3")
	play.go_on()
	copy.go_on()
	_same([play.music, copy.music], ["rain.mp3", "rain.mp3"])
	play.go_on()
	# The author chose another since, or took the scene away.
	for changed: Array in [["rain.mp3", "rain.mp3", "rain.mp3"], ["rain.mp3", "wind.mp3", "wind.mp3"], ["scn_a", "scn_new", ""]]:
		var story := ContinuitStory.parse(bundle(SOUNDS.replace(changed[0], changed[1])))
		var loaded := ContinuitPlaythrough.from_save(story, play.save())
		_same([loaded.now.id, loaded.music], ["blk_5", changed[2]])
	play.go_on()
	_same([play.music, ContinuitPlaythrough.from_save(play.story, play.save()).music], ["", ""])
	play.go_on()
	_same([play.music, ContinuitPlaythrough.from_save(play.story, play.save()).music], ["", ""])


func test_plays_what_is_heard() -> void:
	# There is no such story, only the folder of its sounds.
	const STORY := "res://tests/noises.json"
	var sounds := ContinuitSounds.new()
	root.add_child(sounds)
	var play := begin(bundle(SOUNDS.replace("rain.mp3", "rain.wav").replace("shop.mp3", "gone.mp3").replace("bell.ogg", "bell.wav")))
	sounds.follow(play, STORY)
	var music: AudioStreamPlayer = sounds._music
	var line: AudioStreamPlayer = sounds._line
	_same([music.stream.resource_path.get_file(), music.playing], ["rain.wav", true])
	_same([line.stream.resource_path.get_file(), line.playing], ["bell.wav", true])
	# Music makes room for a line, until the line is over.
	sounds._process(10)
	_same(is_equal_approx(music.volume_linear, ContinuitSounds.UNDER), true, "under the line")
	line.stop()
	play.set_flag("flg_a", true)
	_same(line.playing, false, "the same line is not played again")
	sounds._process(10)
	_same(is_equal_approx(music.volume_linear, 1.0), true, "alone")
	_errors([])
	play.go_on()
	_same(sounds._music == null, true)
	_errors(["gone.mp3 is not in res://tests/noises sounds. Export the story again."])
	play.go_on()
	_same([sounds._music.stream.resource_path.get_file(), sounds._music == music], ["rain.wav", false])
	music = sounds._music
	play.go_on()
	_same(sounds._music == music, true, "the same music just goes on")
	sounds.follow(null)
	_same(sounds._music == null, true)
	sounds._process(10)
	await process_frame
	_same(sounds.get_child_count(), 1, "what has faded out is gone")
	sounds.queue_free()


func test_leaves_a_scene_that_it_can_no_longer_come_back_to() -> void:
	var saved := begin(bundle(VISITS)).save()
	for changed: String in [
		VISITS.replace("blk_2", "blk_other"), # The visit is gone.
		VISITS.replace("\"return\"", "\"leave\""), # The shop returns no more.
		VISITS.replace("\"scn_shop\", \"name\"", "\"scn_new\", \"name\""), # The shop is gone.
	]:
		var loaded := ContinuitPlaythrough.from_save(ContinuitStory.parse(bundle(changed)), saved)
		_same(loaded.was_scene_played("scn_a"), true)
		while loaded.now.kind == ContinuitMoment.Kind.LINE:
			loaded.go_on()
		_same(loaded.now.reason, ContinuitMoment.Reason.NOTHING_OPEN)


func test_gets_over_a_damaged_save() -> void:
	var story := ContinuitStory.parse(bundle(VISITS))
	var unreadable := "This is not a save that this player can read."
	for text: String in ["", "[]", "7", "null", "{", "{}", "{\"continuitSave\": \"1\", \"values\": {}}",
			"{\"continuitSave\": [], \"values\": {}}", "{\"continuitSave\": 1, \"values\": []}"]:
		_same(ContinuitPlaythrough.from_save(story, text) == null, true, text)
		_errors([unreadable])
	var saved: Dictionary = JSON.parse_string(begin(bundle(VISITS)).save())
	for field: String in ["place", "scene", "block", "exit", "waiting", "player", "answers", "dice", "wordings", "music"]:
		for wrong: Variant in [null, true, 7, 1e300, "?", [], [7], ["?"], {}, {"scene": 7, "block": 7},
				[{"scene": "scn_a", "block": 7}], [{"scene": [], "block": {}}]]:
			var changed := saved.duplicate(true)
			changed[field] = wrong
			_same(ContinuitPlaythrough.from_save(story, JSON.stringify(changed)) != null, true, field)
			_errors([])
	for wrong: Variant in [null, true, 1e300, -1e300, "?", [], {}]:
		var changed := saved.duplicate(true)
		for name: String in changed["values"]:
			changed["values"][name] = wrong
		_same(ContinuitPlaythrough.from_save(story, JSON.stringify(changed)) != null, true, "values")
		_errors([])


func test_counts_and_lets_options_go_also_after_a_save() -> void:
	var play := begin(bundle("""
		{"id": "scn_a", "name": "", "open": {}, "repeatable": true, "blocks": [
			{"type": "choice", "id": "blk_1", "options": [
				{"id": "opt_ask", "text": "Ask", "once": true, "to": {"scene": "scn_a"}},
				{"id": "opt_go", "text": "Go", "to": "leave"}]}]},
		{"id": "scn_b", "name": "", "next": "ending", "open": {"when":
			{"type": "timesPlayed", "scene": "scn_a", "compare": ">", "value": 2}}}""")
			.replace("\"continuit\": 2", "\"continuit\": 6"))
	_same(play.now.options.size(), 2)
	play.pick("opt_ask")
	play = ContinuitPlaythrough.from_save(play.story, play.save())
	# It is gone for good, so there is no use in showing it as something to come back for.
	_same([play.now.options.size(), play.now.options[0].id, play.now.ruled_out.size()], [1, "opt_go", 0])
	for times in [2, 3, 4]:
		play.pick("opt_go")
		play = ContinuitPlaythrough.from_save(play.story, play.save())
		_same(play.times_scene_played("scn_a"), times)
		_same(play.now.scenes.size(), 2 if times > 2 else 1)
		play.enter("scn_a")


func test_tells_which_options_are_ruled_out() -> void:
	var play := begin()
	play.go_on()
	play.go_on()
	_same([play.now.text, play.now.options.size(), play.now.options[0].text], ["Well?", 1, "Yes"])
	_same([play.now.ruled_out.size(), play.now.ruled_out[0].text], [1, "No"])
	_errors([])
	play.pick("opt_no")
	play.go_on()
	play.enter("scn_b")
	_errors(["\"opt_no\" is not an option now.", "There is no line to go on from.",
			"The player cannot walk into \"scn_b\" now."])
	_same(play.now.id, "blk_3")

	# The game changes something, and the same choice has more to pick.
	play.set_flag("flg_a", true)
	play.pick("opt_no")
	_same([play.now.kind, play.now.reason], [ContinuitMoment.Kind.STUCK, ContinuitMoment.Reason.NOTHING_OPEN])
	play.set_area_unlocked("are_mill", true)
	_same([play.now.kind, play.now.scenes.size()], [ContinuitMoment.Kind.ROAMING, 1])
	play.enter(play.now.scenes[0].id)
	_same([play.now.kind, play.now.scene.name], [ContinuitMoment.Kind.ENDED, "Mill"])


func test_changes_from_the_game_follow_the_same_rules() -> void:
	var play := begin()
	var changes := [0]
	play.changed.connect(func() -> void: changes[0] += 1)
	play.give_item("itm_rope", 9)
	_same(play.get_item("itm_rope"), 3)
	play.take_item("itm_rope", -9223372036854775807 - 1)
	_same(play.get_item("itm_rope"), 3)
	play.take_item("itm_rope", 9223372036854775807)
	_same(play.get_item("itm_rope"), 0)
	play.adjust_stat("stt_nerve", -9)
	play.adjust_faction("fac_guild", 4)
	_same([play.get_stat("stt_nerve"), play.get_faction("fac_guild")], [-2, 4])
	play.move_npc("npc_mara", "are_mill")
	_same(play.get_npc_area("npc_mara").name, "Mill")
	play.move_npc("npc_mara")
	play.set_npc_status("npc_mara", ContinuitStory.NpcStatus.DEAD)
	_same([play.get_npc_area("npc_mara"), play.get_npc_status("npc_mara")], [null, ContinuitStory.NpcStatus.DEAD])

	play.set_quest_stage("qst_bell", "stg_dive")
	_same([play.get_quest_status("qst_bell"), play.get_quest_stage("qst_bell").name],
			[ContinuitStory.QuestStatus.ACTIVE, "Dive"])
	# On day 3 the quest runs out, and fails because it was active.
	play.advance_day(2)
	_same([play.day, play.has_expired("qst_bell"), play.get_quest_status("qst_bell")],
			[3, true, ContinuitStory.QuestStatus.FAILED])
	play.set_quest_status("qst_bell", ContinuitStory.QuestStatus.ACTIVE)
	_same(play.get_quest_status("qst_bell"), ContinuitStory.QuestStatus.FAILED)
	_same(changes[0], 11)


func test_says_what_is_not_in_the_story() -> void:
	var play := begin()
	var before := play.save()
	_same([play.get_flag("flg_z"), play.get_flag(""), play.get_npc_area("npc_z"), play.get_quest_stage("qst_z")],
			[false, false, null, null])
	_errors(["The story has no flag \"flg_z\".", "The story has no flag \"\".",
			"The story has no NPC \"npc_z\".", "The story has no quest \"qst_z\"."])
	play.move_npc("npc_mara", "are_z")
	play.set_quest_stage("qst_bell", "stg_z")
	play.set_quest_stage("qst_z", "stg_z")
	play.give_item("itm_z")
	_same(play.has_expired("npc_mara"), false)
	play.advance_day(-1)
	_errors(["The story has no area \"are_z\".", "The quest \"qst_bell\" has no stage \"stg_z\".",
			"The story has no quest \"qst_z\".", "The story has no item \"itm_z\".",
			"The story has no quest or scene \"npc_mara\".", "Days only go forward."])
	_same(play.has_expired("scn_a"), false)
	_same(play.save(), before)


func test_a_copy_goes_on_separately() -> void:
	var play := begin()
	var before := play.copy()
	play.go_on()
	play.set_flag("flg_a", true)
	_same(before.now.id, "blk_1")
	_same(before.get_flag("flg_a"), false)
	before.go_on()
	_same(before.now.id, "blk_2")


func test_a_save_where_the_story_was_stuck_goes_on_once_it_is_mended() -> void:
	var broken := """
		{"id": "scn_a", "blocks": [
			{"type": "visit", "id": "blk_1", "scene": "scn_b"},
			{"type": "dialogue", "id": "blk_2", "speaker": "narrator", "text": "{itm_rope}"}]},
		{"id": "scn_b", "next": "return", "blocks": [
			{"type": "choice", "id": "blk_3", "options": [{"id": "opt_a", "text": "Take it", "to": "unset",
				"effects": [{"type": "giveItem", "item": "itm_rope", "count": 1}]}]}]}"""
	var mended := broken.replace("\"unset\"", "\"continue\"")
	var play := begin(bundle(broken))
	play.pick("opt_a")
	_same(play.now.reason, ContinuitMoment.Reason.UNDECIDED)
	var had := play.get_item("itm_rope")

	# Nothing is different while the story is the same.
	play = ContinuitPlaythrough.from_save(play.story, play.save()).copy()
	_same([play.now.kind, play.now.reason], [ContinuitMoment.Kind.STUCK, ContinuitMoment.Reason.UNDECIDED])
	# It goes on from what was picked, which is not done again.
	var saved := play.save()
	play = ContinuitPlaythrough.from_save(ContinuitStory.parse(bundle(mended)), saved)
	_same(play.now.text, str(had))
	# What was picked is gone.
	play = ContinuitPlaythrough.from_save(ContinuitStory.parse(bundle(mended.replace("opt_a", "opt_b"))), saved)
	_same(play.now.kind, ContinuitMoment.Kind.CHOICE)

	# At the end of a scene. A save from before had only the scene.
	play.pick("opt_b")
	play.go_on()
	_same([play.now.kind, play.now.reason], [ContinuitMoment.Kind.STUCK, ContinuitMoment.Reason.UNDECIDED])
	saved = play.save()
	var ends := ContinuitStory.parse(bundle(mended.replace("{\"id\": \"scn_a\",", "{\"id\": \"scn_a\", \"next\": \"ending\",")))
	_same(ContinuitPlaythrough.from_save(ends, saved).now.kind, ContinuitMoment.Kind.ENDED)
	_same(ContinuitPlaythrough.from_save(ends, saved.replace(",\"exit\":\"next\"", "")).now.kind, ContinuitMoment.Kind.CHOICE)


func test_a_save_outlives_changes_to_the_story() -> void:
	var play := begin()
	play.give_item("itm_rope", 2)
	play.move_npc("npc_mara", "are_mill")
	play.set_quest_stage("qst_bell", "stg_dive")
	play.go_on()
	var saved := play.save()

	# Areas and stages now come in another order, the most rope is less, a flag is new,
	# and the line the player was at is gone.
	var changed := bundle() \
			.replace("{\"id\": \"are_quay\"", "{\"id\": \"are_new\", \"name\": \"\"}, {\"id\": \"are_quay\"") \
			.replace("{\"id\": \"stg_ask\"", "{\"id\": \"stg_new\", \"name\": \"\"}, {\"id\": \"stg_ask\"") \
			.replace("\"max\": 3", "\"max\": 2") \
			.replace("\"flags\": [", "\"flags\": [{\"id\": \"flg_new\", \"name\": \"\", \"start\": true},") \
			.replace("blk_2", "blk_other")
	var loaded := ContinuitPlaythrough.from_save(ContinuitStory.parse(changed), saved)
	_same([loaded.get_item("itm_rope"), loaded.get_npc_area("npc_mara").name, loaded.get_quest_stage("qst_bell").name],
			[2, "Mill", "Dive"])
	_same([loaded.get_flag("flg_new"), loaded.now.id], [true, "blk_1"])

	# Without the scene, the player is let out of it.
	var gone := ContinuitPlaythrough.from_save(ContinuitStory.parse(bundle().replace("scn_a", "scn_c")), saved)
	_same(gone.now.reason, ContinuitMoment.Reason.NOTHING_OPEN)


func test_says_what_depends_on_what_happened() -> void:
	var text := bundle(SCENES.replace("Then we walk.", "So, {wrd_kit} on day {day}."),
			"\"translations\": {\"fr\": {\"cas_two\": \"{itm_rope} cordes\"}},").replace("\"world\": {", """"world": {
		"wordings": [{"id": "wrd_kit", "name": "Kit", "text": "*a* rope", "cases": [{"id": "cas_two", "text": "{itm_rope} ropes",
			"when": {"type": "item", "item": "itm_rope", "compare": ">", "value": 1}}]}],""")
	var play := begin(text)
	play.go_on()
	_same(play.now.rich_text, "So, [i]a[/i] rope on day 1.")
	play.give_item("itm_rope")
	_same(play.now.text, "So, 2 ropes on day 1.")
	_same(play.fill("{wrd_kit}{wrd_gone}"), "2 ropes{wrd_gone}")
	play = ContinuitPlaythrough.new(ContinuitStory.parse(text, "fr"))
	play.give_item("itm_rope")
	_same(play.fill("{wrd_kit}"), "2 cordes")


func test_has_what_the_author_added() -> void:
	var text := bundle(SCENES.replace("\"name\": \"Mill\",", "\"name\": \"Mill\", \"details\": [{\"name\": \"Camera\", \"text\": \"Wide\"}],")) \
			.replace("\"name\": \"Mara\",", """"name": "Mara", "details": [
			{"name": "Portrait", "text": "mara.png"}, {"name": "", "text": "x"}, {"name": "Portrait", "text": "b"}],""")
	var story := ContinuitStory.parse(text)
	_same(story.find("npc_mara").details.get("Portrait"), "mara.png")
	_same(story.find("npc_mara").details.size(), 1)
	_same(story.find("scn_b").details.get("Camera"), "Wide")
	_same(story.find("itm_rope").details.get("Portrait", "none"), "none")


func test_can_be_read_in_another_language() -> void:
	var text := bundle(SCENES, """"language": "en-GB", "translations": {"pl": {}, "fr": {
		"name": "Essai", "npc_mara": "Marie", "stg_ask": "Demander", "are_quay": "Quai",
		"blk_2": "Puis {player} marche, *{itm_rope}*.", "blk_3": "Alors ?", "opt_yes": "Oui",
		"page:player": "Joueur", "emotion:wary": "méfiante", "blk_1": ""}},""")
	var story := ContinuitStory.parse(text, "fr")
	_same(story.languages, PackedStringArray(["en-GB", "pl", "fr"]))
	_same([story.language, story.name, story.quests[0].stages[0].name], ["fr", "Essai", "Demander"])

	# What is not translated is as the author wrote it, and emotions are for the game.
	var play := ContinuitPlaythrough.new(story)
	_same(play.now.text.begins_with("Tide"), true)
	_same([play.now.npc.name, play.now.emotion, play.now.scene.name, play.now.scene.area.name],
			["Marie", "wary", "Quay", "Quai"])
	play.go_on()
	_same(play.now.rich_text, "Puis Joueur marche, [i]1[/i].")
	play.go_on()
	_same([play.now.text, play.now.options[0].text], ["Alors ?", "Oui"])

	# A player can change their mind half-way.
	story = ContinuitStory.parse(text, "de")
	_same([story.language, story.name], ["en-GB", "Test"])
	play = ContinuitPlaythrough.from_save(story, play.save())
	_same(play.now.options[0].text, "Yes")
	_same(begin().story.languages, PackedStringArray(["en"]))


func test_refuses_what_is_not_a_story_or_save() -> void:
	for text: String in ["", "{}", "[1", "{\"continuit\": 1.5}", "{\"continuit\": 1} x", "{\"format\": 1}", "[]", "3",
			"{\"continuit\": 1, \"world\": []}", bundle(SCENES + ", 3"), bundle(SCENES + ", {}")]:
		_same(ContinuitStory.parse(text), null, text)
		_same(_watch.take().size(), 1, text)
	_same(ContinuitStory.read(null), null)
	_same(ContinuitStory.parse("{\"continuit\": 7}"), null)
	_same(ContinuitStory.parse(bundle(SCENES.replace("choice", "minigame"))), null)
	_errors(["This is not a story exported from Continuit.",
			"This story was exported by a newer version of Continuit. Update the Continuit player in this project to play it.",
			"This player does not know the block \"minigame\"."])
	for text: String in ["", "{}", "[]", "{\"continuitSave\": 2, \"values\": {}}"]:
		_same(ContinuitPlaythrough.from_save(begin().story, text), null)
		_errors(["This is not a save that this player can read."])
	# Fields that a later version adds without changing how stories play.
	_same(ContinuitStory.parse("\ufeff" + bundle(SCENES, "\"later\": [1, {\"x\": null}],")).name, "Test")


func test_the_sample_can_be_played_to_an_end() -> void:
	const SAVE := "user://continuit_story_player.save"
	if FileAccess.file_exists(SAVE):
		DirAccess.remove_absolute(SAVE)
	var sample: Control = load("res://addons/continuit/sample/story_player.tscn").instantiate()
	root.add_child(sample)
	await process_frame
	_same(sample.get_node("%Title").text, "The Lantern Festival")
	_same(sample.get_node("%Load").disabled, true)
	sample.get_node("%Save").pressed.emit()
	var first: String = sample.get_node("%Text").get_parsed_text()
	var steps := 0
	while steps < 100:
		var open := sample.get_node("%Actions").get_children().filter(func(b: Button) -> bool: return not b.disabled)
		if open.is_empty():
			break
		# The last one, so that it does not go round in a circle.
		open[-1 if steps % 2 else 0].pressed.emit()
		steps += 1
	_same(sample.get_node("%Text").get_parsed_text(), "The end.", "after %d steps" % steps)
	sample.get_node("%Load").pressed.emit()
	_same(sample.get_node("%Text").get_parsed_text(), first)
	sample.queue_free()
	DirAccess.remove_absolute(SAVE)


func test_the_sample_picks_when_time_is_up() -> void:
	var sample: Control = load("res://addons/continuit/sample/story_player.tscn").instantiate()
	root.add_child(sample)
	var timed := SCENES.replace("\"prompt\": \"Well?\"",
			"\"prompt\": \"Well?\", \"timeLimit\": {\"seconds\": 8, \"option\": \"opt_yes\"}")
	sample._begin(begin(bundle(timed)))
	var play: ContinuitPlaythrough = sample._play
	play.go_on()
	sample._process(60)
	_same(sample.get_node("%Time").visible, false)
	play.go_on()
	_same([sample.get_node("%Time").visible, sample.get_node("%Time").text], [true, "Seconds left: 8"])
	sample._process(3)
	# Showing it again does not give more time.
	play.set_flag("flg_a", true)
	_same([play.now.kind, sample.get_node("%Time").text], [ContinuitMoment.Kind.CHOICE, "Seconds left: 5"])
	sample._process(5)
	_same([play.now.kind == ContinuitMoment.Kind.CHOICE, sample.get_node("%Time").visible], [false, false])
	sample.queue_free()
