extends Logger
## Keeps the errors, since those of a script do not stop a test.

var _errors: PackedStringArray = []


func _log_error(_function: String, file: String, line: int, code: String, rationale: String,
		_editor_notify: bool, type: int, _traces: Array[ScriptBacktrace]) -> void:
	if type == ERROR_TYPE_WARNING:
		return
	_errors.append(rationale if rationale != "" else code)
	if type == ERROR_TYPE_SCRIPT:
		_errors[-1] += " (%s:%d)" % [file, line]


## Gives the errors since the last time.
func take() -> PackedStringArray:
	var errors := _errors
	_errors = PackedStringArray()
	return errors
