class_name ContinuitSounds
extends Node
## Plays the music and sounds of a story. Add it to a scene, and call [method follow] with each
## [ContinuitPlaythrough]. The sounds are in the folder that Continuit puts beside the story.

## How loud music is while a line has a sound of its own.
const UNDER := 0.35
## In seconds. Music never starts or stops all at once.
const FADE_TIME := 0.8

## The audio bus for music.
@export var music_bus := &"Master"
## The audio bus for the sounds of lines.
@export var line_bus := &"Master"

var _play: ContinuitPlaythrough
var _folder := ""
var _moves := -1
var _file := ""
var _music: AudioStreamPlayer
var _line: AudioStreamPlayer
var _leaving: Array[AudioStreamPlayer] = []


## Plays what is heard in a playthrough from now on, or nothing without one. [param story_path] is
## where the story's file is, such as [code]res://story.json[/code].
func follow(play: ContinuitPlaythrough, story_path := "") -> void:
	if _play:
		_play.changed.disconnect(_hear)
	_play = play
	_folder = story_path.get_basename() + " sounds"
	_moves = -1
	if _play:
		_play.changed.connect(_hear)
	_hear()


func _hear() -> void:
	if _line == null:
		_line = _add_player(line_bus)
	var file := _play.music if _play else ""
	if file != _file:
		_change_music(file)
	# The game can change something while a line is shown, which is then not a new one.
	if _play and _play.moves == _moves:
		return
	_moves = _play.moves if _play else -1
	_line.stop()
	_line.stream = _find(_play.now.sound) if _play else null
	if _line.stream:
		_line.play()


func _change_music(file: String) -> void:
	_file = file
	if _music:
		_leaving.append(_music)
	_music = null
	var stream := _find(file)
	if stream == null:
		return
	_music = _add_player(music_bus)
	_music.stream = stream
	_music.volume_linear = 0.0
	# Over and over, however the file was imported.
	_music.finished.connect(_music.play)
	_music.play()


func _process(delta: float) -> void:
	var step := delta / FADE_TIME
	if _music:
		_music.volume_linear = move_toward(_music.volume_linear, UNDER if _line.playing else 1.0, step)
	for old: AudioStreamPlayer in _leaving.duplicate():
		old.volume_linear = move_toward(old.volume_linear, 0.0, step)
		if is_zero_approx(old.volume_linear):
			_leaving.erase(old)
			old.queue_free()


func _add_player(bus: StringName) -> AudioStreamPlayer:
	var player := AudioStreamPlayer.new()
	player.bus = bus
	add_child(player)
	return player


func _find(file: String) -> AudioStream:
	if file == "":
		return null
	var path := _folder.path_join(file)
	if ResourceLoader.exists(path):
		return load(path)
	push_error("%s is not in %s. Export the story again." % [file, _folder])
	return null
