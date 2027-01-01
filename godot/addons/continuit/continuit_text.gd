extends RefCounted
## Reads what the author wrote, with values such as {itm_coins}, and *italic* and
## **bold** in it. Continuit shows text by the same rules, in src/story/text.ts.

# What counts as a space in Continuit.
const SPACES := "\t\n\u000b\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"

# A mark after a backslash, something in braces, or stars.
static var _special := RegEx.create_from_string("\\\\([*{])|\\{([^{}\\n]+)\\}|\\*+")


## Some of a text, all in one style.
class Run:
	var text := ""
	var bold := false
	var italic := false

	func _init(what: String) -> void:
		text = what


## Stars that could still begin a style, with the part that they are.
class Mark:
	var count: int
	var part: int
	var at: int

	func _init(stars: int, place: int, where: int) -> void:
		count = stars
		part = place
		at = where


static func plain(from: Array[Run]) -> String:
	var result := ""
	for run in from:
		result += run.text
	return result


## As BBCode.
static func rich(from: Array[Run]) -> String:
	var result := ""
	for run in from:
		# Neither the author nor a player's name can begin a tag.
		var text := run.text.replace("[", "[lb]")
		if run.italic:
			text = "[i]" + text + "[/i]"
		if run.bold:
			text = "[b]" + text + "[/b]"
		result += text
	return result


## [param fill] gives what to show for a value, or null to show it as it is written.
## [param words] gives what a wording says, which has values and styles of its own, but
## no other wordings. It gives null for anything else.
static func runs(text: String, fill: Callable, words := Callable()) -> Array[Run]:
	var parts: Array[Run] = []
	var open: Array[Mark] = []
	var done := 0
	for found in _special.search_all(text):
		var at := found.get_start()
		if at > done:
			parts.append(Run.new(text.substr(done, at - done)))
		done = found.get_end()
		if found.get_start(1) >= 0:
			parts.append(Run.new(found.get_string(1)))
		elif found.get_start(2) >= 0:
			var name := found.get_string(2)
			var said: Variant = words.call(name) if words.is_valid() else null
			if said != null:
				parts.append_array(runs(said, fill))
			else:
				var value: Variant = fill.call(name)
				parts.append(Run.new(found.get_string() if value == null else value))
		else:
			_stars(text, done - at, at, parts, open)
	if done < text.length():
		parts.append(Run.new(text.substr(done)))

	var merged: Array[Run] = []
	for part in parts:
		var last: Run = null if merged.is_empty() else merged[-1]
		if last and last.bold == part.bold and last.italic == part.italic:
			last.text += part.text
		elif part.text != "":
			merged.append(part)
	return merged


static func _stars(text: String, count: int, at: int, parts: Array[Run], open: Array[Mark]) -> void:
	var left := count
	if count <= 3 and at > 0 and not SPACES.contains(text[at - 1]):
		if count < 3:
			if _close(count, parts, open):
				left = 0
		else:
			var last := 1 if open.is_empty() else open[-1].count
			for each: int in [last, 3 - last]:
				if _close(each, parts, open):
					left -= each
	if left == 0:
		return
	var after := at + count
	var opens := count <= 3 and after < text.length() and not SPACES.contains(text[after])
	for each: int in ([2, 1] if left == 3 and opens else [left]):
		if opens:
			open.append(Mark.new(each, parts.size(), at))
		parts.append(Run.new("*".repeat(each)))


static func _close(count: int, parts: Array[Run], open: Array[Mark]) -> bool:
	var index := open.size() - 1
	while index >= 0 and open[index].count != count:
		index -= 1
	if index < 0:
		return false
	var opener := open[index]
	parts[opener.part].text = ""
	for i in range(opener.part + 1, parts.size()):
		if count == 2:
			parts[i].bold = true
		else:
			parts[i].italic = true
	# What began inside and never ended is plain, but for the rest of a "***".
	for i in range(open.size() - 1, index - 1, -1):
		if i == index or open[i].at != opener.at:
			open.remove_at(i)
	return true


# A comma between two digits is part of a number, and one after a backslash is a plain comma.
static var _between := RegEx.create_from_string("(?<!\\\\)(?:,(?![0-9])|(?<![0-9]),)|[،，、]")
static var _quotes := RegEx.create_from_string("['’‘`´]")
static var _signs := RegEx.create_from_string("[^\\p{L}\\p{M}\\p{N}]+")


## Whether what a player typed is one of the answers, which have commas between them.
## Continuit judges it by the same rules, in src/story/answers.ts.
static func accepts(answers: String, typed: String) -> bool:
	var given := _bare(typed)
	if given == "":
		return false
	var at := 0
	for comma in _between.search_all(answers):
		if _bare(answers.substr(at, comma.get_start() - at)) == given:
			return true
		at = comma.get_end()
	return _bare(answers.substr(at)) == given


## What matters of an answer: its letters and digits, whatever their case.
static func _bare(text: String) -> String:
	var lower := _quotes.sub(text.to_lower().replace("ς", "σ"), "", true)
	var found := trim(_signs.sub(lower, " ", true))
	# An answer such as "?" is nothing but signs.
	return found if found != "" else trim(text)


static func trim(text: String) -> String:
	var from := 0
	var to := text.length()
	while from < to and SPACES.contains(text[from]):
		from += 1
	while to > from and SPACES.contains(text[to - 1]):
		to -= 1
	return text.substr(from, to - from)
