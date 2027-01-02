# What changed

## Not released yet

- Options that go away: switch on **Goes away once picked** for a question that can only be asked once. It
  needs no flag any more, and the checks find it when a player can run out of options
- Conditions can ask how often a scene was played, such as "at least three times". Twine stories that count
  visits come along with it
- Music and sounds now work in Unity and Godot too. An export puts them in a folder beside the story, and the
  players have a part that plays them as the web page does. Update the player in your game for this. Older
  ones play the story without sound
- A spreadsheet of the script can come back. **Load changes**, under **Export** and **Spreadsheet**, shows what
  someone corrected, and you pick what to take. What you changed yourself since then stays
- **Script**, beside **Story map** and **Quest lanes**, has the words of the whole story on one page, to read and
  to write in
- Several scenes can be changed at once. Pick them with Ctrl or Shift on the map or in the list, or all that a
  search finds, and give them a chapter, side quest, tags or area, or delete them
- Fixed: in exported scripts, scenes in a chapter were listed under "Other scenes"
- Fixed: **Project settings** under **Leads here**, on the start scene, left an empty window
- Fixed: the same happened when choosing something in the alerts that was just deleted, when changing how
  a wording varies while it had an alert, and with notes from readers in a language that does not exist
- Fixed: on web pages, changing the language while typing an answer changed the reader's name to it. What
  was typed now stays
- Fixed: a web page did not open any more when the browser had kept a place that it could not read
- Fixed: Twine stories that compare a word with a variable that never changes could not be imported
- When the last changes cannot be saved, **Close project** now asks what to do, and you can close without
  saving. Before, it did nothing
- After a save that failed, Continuit tries again by itself
- Fixed: after a Twine import that failed, its folder stayed and kept you from trying again
- Fixed: when files were changed outside Continuit, **Keep mine** only replaced some of them. It now lists
  and replaces all of them, and always keeps a copy of what was there
- Ctrl+Z and Ctrl+Y leave the story alone while you type in a search box or have a dialog open
- Fixed: text could not be dragged into a line
- Fixed: **Remember what they type as** could drop an answer that led somewhere
- Fixed: in the simulator, what was typed for one question was still there for the next
- Fixed: a scene that visits itself was not made to return
- A tag that is missing from the project can be taken off a scene
- Fixed: marking a note from a reader as done while others were loading was forgotten
- Fixed: a damaged or harmful file with notes could make the app stop responding
- Quest lanes, the checks and **Show the way there** now say so when there is no answer, where they
  stayed busy or showed nothing before
- Fixed: when writing a Word or Excel file was interrupted, the one that was there was lost
- Texts that are too long for a cell in Excel were cut without a word. Continuit now says so, and does
  not take a cut translation for the whole one
- Fixed: on older browsers, web pages showed nothing useful. They now open in Safari from version 15.4,
  and older ones say that they cannot play the story
- Fixed: in Unity and Godot, a game that was saved where the story was stuck stayed stuck after you
  mended the story. Update the player in your game for this
- Fixed: when Twine passages had the same name, only the last was imported
- Copies of scenes and blocks keep their translations
- When you delete something, the translations that still show it are listed too
- Fixed: a project could not be made with a name that Windows keeps for itself, such as "CON"
- Fixed: a file could be exported into the project's own folder when its path was written in another way
- Fixed: an export could replace a file of yours with a name that ends in `.json.tmp`
- Fixed: on web pages, **Start again** was forgotten when the reader left before they pressed **Begin**.
  A page also asks for a name now when only the translation that is read uses it
- After something could not be played or checked, the simulator and the alerts told you to restart
  Continuit. Both try again by themselves, and the simulator now has a button for it
- Large animated pictures keep moving. Before, only their first moment was left
- Continuit now says so when the guide does not open, or when an update can no longer be stopped
- An update that stops coming in is given up after 20 seconds
- Number fields say why they do not take what you type, and a stat or faction whose lowest is above its
  highest says so
- Fixed: a new block could take the focus again when it came back by redo
- **Find and replace** finds the names of your own details too
- The first screen shows the new name of a project as soon as it is saved
- Versions that Continuit named itself, such as *Changed outside Continuit*, stayed forever. They now get
  fewer after a month. Those that you name stay
- The simulator shows the limits of every number, and says so when what you type is outside them
- An earlier version that is open no longer saves and compares on every letter you type, and a problem
  goes away once it is over
- **Story in numbers** stops counting for a story that has changed since, which took needless work
- Fixed: a scene whose name is only spaces could not be clicked in the translations

Export web pages again to fix those that readers already have.
- When part of the window fails, the rest keeps working and your changes are still saved. Before, the
  whole window went empty, and your last changes could be lost
- A fault in the story engine no longer closes Continuit. It says that the check or the simulator does not
  work, and you can go on writing and save. After any other fault, a message says why it closes
- Twine: very long passages are read much faster, a minus before a variable is understood, and a Twine 1
  page with a line that starts with `::` is no longer taken for Twee
- Fixed: a translated spreadsheet with a cell far to the right could take very long to read
- Unity: the same signs count as spaces as everywhere else
- Godot: a damaged save no longer causes script errors
- Fixed: a translated spreadsheet could end up in another project, when that was opened while the file was
  still being read

Projects are saved in a newer format, which 1.6.0 cannot open. Games need the new player for Unity or
Godot for options that go away and for how often a scene was played. The older one does not open a story
that has them, and still plays all others.

## 1.6.0

- Choices with a time limit: say how many seconds the player has, and which option is picked when time
  is up. It works on web pages, where readers can turn time limits off, and in Unity and Godot
- Questions the player types an answer to, such as a password or a riddle. Say which answers are right,
  and what any other does. They work on web pages and in Unity and Godot, and text boxes in Twine
  stories become such questions when the story compares them with a few words
- Remember what the player types, such as the name of their ship, and show it in any line. Text boxes in
  Twine stories that are only shown come along as well
- Portraits: give an NPC a picture, and web pages show it beside what they say. They can
  have another for each emotion, such as tired or angry
- Readers of a web page can save places in the story, and go back to any of them
- Web pages can count the endings a reader has found, out of how many there are
- On web pages, readers can look up their items, stats and factions. Switch it on in the project settings,
  and keep what should stay a secret hidden

Projects are saved in a newer format, which 1.5.0 cannot open. Games need the new player for Unity or
Godot for time limits and typed answers. The older one does not open a story with typed answers, and
gives players all the time they want. Portraits, saved places, endings and the list of what readers have
are only on web pages.

## 1.5.0

- Rules of your own: say what must never happen, must always be true or must be possible, such as
  "nobody gets the happy ending after betraying Mara". Continuit tries every route, and shows the way
  to where a rule is broken
- Words that depend on what happened: select a few words in a line, press **Vary**, and say what they
  are instead and when. Use the same words in as many lines as you like
- Words that are others each time they come up: in order, over and over, or at random. For small talk,
  weather, and someone who is asked the same thing again
- Twine stories come in tidier: a few words inside an `if` become words that change, in one line,
  where there used to be a copy of the whole line for each
- Coloured tags for scenes, such as "draft" or "needs art". They show on the map, and choosing one
  points out its scenes. Tags from Twine come along when you import a story
- Sticky notes on the map, for plans and reminders
- Your own details on scenes, NPCs, items and more, such as a voice or the file of a portrait. Games made
  with Unity or Godot can read them
- Ctrl+F on the map also finds words in sticky notes
- Dark mode: choose light, dark or the same as your computer, at the bottom right

Projects are saved in a newer format, which 1.4.0 cannot open. A game needs the new player for
Unity or Godot before it can play a story with words that change. Other stories are exported as before.

## 1.4.0

- Notes from readers: whoever plays your web page can write a note on any line, and send you
  them all as a file. Load it to see each note beside its scene, and play to where it was written
- Earlier versions: Continuit keeps the story as it was while you write. See what changed since,
  and bring back one scene or the whole story. Versions that you name stay for good
- Music and sounds for your web page: music that plays from a scene on, and a sound for any line,
  such as a door or a recorded voice. Readers can turn it off
- Story in numbers: playing time, how many players reach each ending, which scenes few of them
  see, and how much everyone says. 1,000 made-up players play it to find out
- Update from within the app: **Check for updates** now also downloads the new version, installs
  it and opens it again. Continuit still only goes online when you ask it to

Projects are saved in a newer format, which 1.3.0 cannot open. Exported stories have not
changed, so games can keep the player they have.

## 1.3.0

- Export a story to Godot, with a player for your game and a sample scene
- Find and replace in the whole story, with a look at each change first
- Chance: a block for what luck decides, with odds for each outcome. The checks try them all, and
  stories from Twine keep their `random` and `either`
- Visit: a block that plays another scene and then goes on, so that a shop or a campfire talk is
  written once and used in many places

Projects are saved in a newer format, which 1.2.0 cannot open. Games need the new player package
for stories with chance or visits in them. Other stories still play in the older one.

## 1.2.0

- Import a story from Twine, with a list of what did not carry over
- Translate a story: send a spreadsheet to a translator and load it when it comes back. Lines
  that changed since are pointed out
- Exported web pages have a menu with the languages, and the Unity player can play each
- Check for a newer version from the first screen. Continuit never does so by itself

Projects are saved in a newer format, which 1.1.0 cannot open. Games need the new player package
to play translations. Exported stories still play in the older one, in the language they were
written in.

## 1.1.0

- Export a story as a web page: one file that plays in a browser, with nothing to install
- Pictures for that page, a cover, and a choice of colours and lettering
- Export the script as a Word document or an Excel spreadsheet
- Text can show what the story remembers, such as `{Coins}`, and the player's name
- Bold and italic text
- Copy blocks from one scene to another, and duplicate whole scenes
- The Unity player shows all of this too, apart from the pictures

Projects are saved in a newer format, which 1.0.0 cannot open. Games need the new player
package for stories exported from now on. Older exports still play in it.

## 1.0.0

The first release.

- Story map, quest lanes and an editor for scenes, conditions and effects
- Checks that run while you write, with the way to each fault
- A simulator to play from any scene in any situation
- Export to Unity, with a player package and a sample scene
- A tutorial and four sample stories
