extends Control
## Plays a story as plain text and buttons. Copy it as a start for your own dialogue
## screen, or to see how the player is used.

const SAVE := "user://continuit_story_player.save"

## A story exported from Continuit.
@export var story: JSON

var _story: ContinuitStory
var _play: ContinuitPlaythrough
## The choice that time is running out for, and how many seconds are left.
var _timed: ContinuitMoment
var _left := 0.0
var _sounds := ContinuitSounds.new()

@onready var _title: Label = %Title
@onready var _load: Button = %Load
@onready var _where: Label = %Where
@onready var _speaker: Label = %Speaker
@onready var _text: RichTextLabel = %Text
@onready var _time: Label = %Time
@onready var _actions: VBoxContainer = %Actions


func _ready() -> void:
	add_child(_sounds)
	_load.pressed.connect(_load_game)
	%Save.pressed.connect(_save_game)
	%Restart.pressed.connect(func() -> void: _begin(ContinuitPlaythrough.new(_story)))
	_story = ContinuitStory.read(story)
	if _story == null:
		_show("", "", "Give the Story Player a story exported from Continuit.")
		for button: Button in [_load, %Save, %Restart]:
			button.disabled = true
		return
	_title.text = _story.name
	_begin(ContinuitPlaythrough.new(_story))


func _begin(play: ContinuitPlaythrough) -> void:
	if play == null:
		return
	if _play:
		_play.changed.disconnect(_show_now)
	_play = play
	_timed = null
	# Tells of every step, and of changes your game makes, such as
	# play.give_item("itm_rope") when the player picks one up.
	_play.changed.connect(_show_now)
	_sounds.follow(_play, story.resource_path)
	_show("", "", "")
	_show_now()


func _save_game() -> void:
	var file := FileAccess.open(SAVE, FileAccess.WRITE)
	if file:
		file.store_string(_play.save())
		file.close()
	_show_now()


func _load_game() -> void:
	_begin(ContinuitPlaythrough.from_save(_story, FileAccess.get_file_as_string(SAVE)))


func _process(delta: float) -> void:
	if _timed == null:
		return
	# Stands still while your game is paused.
	_left -= delta
	if _left <= 0:
		_pick(_timed.time_up.id)
	else:
		_show_time()


func _pick(option_id: String) -> void:
	_timed = null
	_play.pick(option_id)


func _show_time() -> void:
	_time.visible = _timed != null
	_time.text = "Seconds left: %d" % ceili(_left)


func _show_now() -> void:
	_load.disabled = not FileAccess.file_exists(SAVE)
	for old in _actions.get_children():
		_actions.remove_child(old)
		old.queue_free()
	var now := _play.now
	var scene := now.scene.name if now.scene else ""
	# The same choice is shown again after saving, and goes on with the time it had.
	var before := _timed.id if _timed else ""
	_timed = now if now.time_limit > 0 else null
	if _timed and _timed.id != before:
		_left = _timed.time_limit
	_show_time()
	match now.kind:
		ContinuitMoment.Kind.LINE:
			var speaker := now.npc.name if now.npc else ""
			if now.speaker == ContinuitMoment.Speaker.PLAYER:
				speaker = "You"
			if now.emotion != "":
				speaker = "%s (%s)" % [speaker, now.emotion]
			_show(scene, speaker, now.rich_text)
			_add_action("Continue", _play.go_on)
		ContinuitMoment.Kind.CHOICE:
			# Without a question, it answers the line before it.
			if now.text != "" or _where.text != scene:
				_show(scene, "", now.rich_text)
			if now.is_typed:
				_ask_for_answer()
				return
			for option in now.options:
				_add_action(option.text, _pick.bind(option.id))
			for option in now.ruled_out:
				_add_action(option.text)
		ContinuitMoment.Kind.ROAMING:
			_show("", "", "Where to?")
			for open in now.scenes:
				var place := "%s, %s" % [open.name, open.area.name] if open.area else open.name
				_add_action(place, _play.enter.bind(open.id))
		ContinuitMoment.Kind.ENDED:
			_show(scene, "", "The end.")
		ContinuitMoment.Kind.STUCK:
			_show(scene, "", "The story cannot go on (%s)." % ContinuitMoment.Reason.find_key(now.reason))
	# So that it can be played with the keyboard or a controller.
	for button: Button in _actions.get_children():
		if not button.disabled:
			button.grab_focus()
			break


func _show(where: String, speaker: String, text: String) -> void:
	_where.text = where
	_where.visible = where != ""
	_speaker.text = speaker
	_speaker.visible = speaker != ""
	_text.text = text


## Adds a field to type in. What leads nowhere is asked for again.
func _ask_for_answer() -> void:
	var field := LineEdit.new()
	field.max_length = 200
	_actions.add_child(field)
	var send := func() -> void:
		if not _play.answer(field.text):
			field.clear()
			field.placeholder_text = "That is not it. Try again."
			field.grab_focus()
	field.text_submitted.connect(func(_typed: String) -> void: send.call())
	_add_action("Answer", send)
	field.grab_focus()


## Adds a button, which cannot be pressed without an action.
func _add_action(label: String, action := Callable()) -> void:
	var button := Button.new()
	button.text = label
	button.alignment = HORIZONTAL_ALIGNMENT_LEFT
	button.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	button.disabled = not action.is_valid()
	if action.is_valid():
		button.pressed.connect(action)
	_actions.add_child(button)
