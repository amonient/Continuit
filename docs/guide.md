# Continuit guide

Continuit is for writing stories in which the player has a say. While you
write, it plays through every route on its own and tells you where a player
would get stuck, or meet someone who should not be there.

- [Your first story](#your-first-story): a tutorial of about ten minutes
- [Import from Twine](#import-from-twine)
- [Writing scenes](#writing-scenes)
- [Find and replace](#find-and-replace)
- [The map](#the-map)
- [Quest lanes](#quest-lanes)
- [Alerts](#alerts)
- [Rules of your own](#rules-of-your-own)
- [The simulator](#the-simulator)
- [Story in numbers](#story-in-numbers)
- [Share as a web page](#share-as-a-web-page)
- [Notes from readers](#notes-from-readers)
- [Translate the story](#translate-the-story)
- [Export the script](#export-the-script)
- [Export to Unity](#export-to-unity)
- [Export to Godot](#export-to-godot)
- [Earlier versions](#earlier-versions)
- [Your files](#your-files)
- [Updates](#updates)

## Your first story

You will write a very short story, make a mistake that is easy to make, and
see Continuit find it. Keep this window next to Continuit while you go.

### 1. Make a project

1. Type `The Night Ferry` under **New project**.
2. Press **Create project**.

There is one scene so far, called Opening. It is open on the right, and shown on
the map in the middle.

### 2. Write the first scene

1. On the right, change the name `Opening` to `The jetty`.
2. Under **Script**, press **Dialogue** and type:
   `The last ferry is about to leave. A lamp hangs by the door.`
3. Press **Choice**. It starts with two options.
4. In **Option 1**, type `Take the lamp`. Click the box after **Leads to**, type
   `On board` and press Enter. That makes a new scene and links to it.
5. In **Option 2**, type `Leave it there`. Click its **Leads to** box and pick
   **On board** from the list.

The map now shows two lines from The jetty to On board.

### 3. Remember what the player did

The story should remember who took the lamp. That is what a flag is for.

1. In **Option 1**, press **Add effect**. It says **Set flag**.
2. Click **Choose a flag**, type `Has the lamp` and press Enter.

Picking this option now turns the flag on.

### 4. Write the rest

1. Click **On board** on the map to open it. Everything is also in the list on the
   left, in case it is out of view.
2. Press **Dialogue** and type `The engine stops. It is pitch dark.`
3. Press **Choice**. In **Option 1**, type `Light the lamp`. Click its
   **Leads to** box, type `Dawn` and press Enter.
4. Only someone with the lamp can do that. Still in **Option 1**, press
   **Add a condition**, click **Choose a flag** and pick **Has the lamp**.
5. You do not need the second option. Press the cross beside **Option 2**.
6. Click **Dawn** on the map. Press **Dialogue** and type
   `The far shore, at last.`
7. Click the box under **After the last block** and pick **The story ends**.

### 5. See what went wrong

The bottom of the window now says **1 broken**. The checks have played your story
in every way there is, and one way does not work.

1. Click **1 broken** to see the list, then click the alert in it.
2. Look at the map. The way to the fault glows: the player leaves the lamp at
   the jetty, and on board there is nothing they can pick.
3. Press **Load in the simulator** under the alert. It plays the story up to the
   place where it goes wrong. Press **Edit** at the top right to go back.

![The way to the fault glows on the map](images/alert.png)

### 6. Put it right

1. Click **On board** on the map.
2. In the choice, press **Add option**. Type `Wait for help`.
3. Click its **Leads to** box and pick **Dawn**.

A moment later the bottom of the window says **No faults found**. Whatever the
player does, they get to an ending.

### 7. Play it

Press **Play** at the top. It goes on from where you left off, so press **Start
again**, and click through your story. On the left you see what it remembers, such
as **Has the lamp**.

That is all there is to it: write, look at the bottom of the window, and fix what
turns up. From here you could:

- close the project and open **The Lantern Festival** on the start screen, to see
  side quests that can be done in any order
- [send your story to someone](#share-as-a-web-page), who can play it in their browser
- play your story in [Unity](#export-to-unity) or [Godot](#export-to-godot)

## Import from Twine

A story you began in Twine can go on in Continuit. In Twine, open it and choose **Build**, then
**Publish to File**. On Continuit's first screen, press **Choose a file** next to **Import from
Twine** and pick that file. You can also import Twee files, and an archive with several stories.
It becomes a new project, and your Twine file stays as it is.

Stories in Harlowe, SugarCube and Chapbook carry over best. Of Snowman stories, only the text,
the links and simple values do.

| In Twine | In Continuit |
| --- | --- |
| Passage | Scene, with a line for each paragraph. The narrator says all of them |
| Link | Option of a choice at the end of the scene |
| Link that shows more text | Option that goes on in the scene, or a scene of its own |
| Variable that is true or false | Flag |
| Variable with a number | Stat |
| Variable with one of a few words | A flag for each word |
| Text box for a variable that is compared with a few words | A question with a [typed answer](#let-the-player-type-an-answer). Capitals and punctuation no longer matter |
| Text box for a variable that is only shown | A question whose answer is [remembered](#remember-what-the-player-types) |
| List, such as what the player carries | An item or flag for each thing in it |
| Text or link inside an `if` | The same, under **When** |
| A few words inside an `if`, in the middle of a sentence | [Words that depend on what happened](#words-that-depend-on-what-happened) |
| Passage shown inside others | A copy in each of them. To have it once, make it a scene and use [visits](#play-a-scene-from-several-places) |
| `random`, `either` and the like | A **Chance** block, with a flag or stat for what came up when something depends on it. Words that are only shown become a wording that changes at random |
| Passage without a way on | Ending |
| Tag | Tag |

After the import, Continuit lists what did not carry over, such as pictures, scripts and
text boxes that only show up sometimes. The list is also in the notes of each scene, so you can
do one after the other. In the story itself:

- A condition that could not be read is a flag, with the code as its name. It is off until you
  set it, or pick another condition instead.
- A value that could not be shown leaves its code in the text.
- A link that is not clear has nothing to lead to yet.
- When passages have the same name, links go to the last one. The others get a number after their name.

Two things to look at yourself:

- Numbers in Twine go on forever, and stats have a lowest and a highest value. Continuit picks
  limits that every change in the story fits into once. Make them wider if a scene that adds to a
  number can come back often.
- In Twine a story just stops when no link is left to show. Here that is a player who is stuck, so
  Continuit points it out. Add an option for it if it was meant to be an ending.

## Writing scenes

A scene is a list of blocks, played from top to bottom:

| Block | Does |
| --- | --- |
| **Dialogue** | Someone says something |
| **Choice** | The player picks an option |
| **Trigger** | Changes something, such as giving an item, without the player seeing it |
| **Check** | Goes one way or another by what has happened, without asking |
| **Chance** | Leaves it to luck which of several things happens |
| **Visit** | Plays another scene, then goes on here |

**After the last block** says what comes next: another scene, free roam or the
end. In **free roam** the player decides where to go. They can walk into any scene
that has **Player can walk in** switched on and is open at that time.

### When things can happen

Conditions decide everything about order. They look the same wherever they are.

| You want | Do this |
| --- | --- |
| One thing after another | Link the scenes, or lead from one to the next |
| Any time | Switch on **Player can walk in** |
| Only after a mission | Press **Only open when…** and check that the quest is completed |
| After any two of three | Choose the condition **At least** and add all three |
| A mission that helps but is not needed | Put the condition on a line or option in the scene, not on the scene |
| After hearing something a few times | Choose the condition **Scene, how often**. It counts each time the player leaves the scene |
| Only for a while | Press **Close for good when…** and say when. To use days, turn on the **Day counter** in the project settings |

### Ask something only once

Switch on **Goes away once picked** under an option, and players are not offered it again when they come
back to the choice. That suits a talk with several questions: let each lead back to the same scene, and
go away.

- Keep one option that stays, such as `Goodbye`. Otherwise players can run out of them and get stuck, and
  the checks say so.
- It stays away for the whole story, also in a scene that can be played again.
- Time never picks an option that went away. Without it, the player has all the time they want.
- In the simulator it is still there, and says that it went away.

### Leave something to chance

Add a **Chance** block when luck decides, such as whether the guard notices the player. Give each
outcome how likely it is, where it leads and what it changes. Players do not see the block: one of
the outcomes simply happens.

- The numbers are percentages when they add up to 100. Otherwise they are shares, so that 1, 1
  and 1 are a third each, and the percentage is shown next to them.
- To tell later how it went, let an outcome turn on a flag.
- The checks try every outcome, however unlikely. An ending that only bad luck can rule out is
  still one that some player will not get to.
- On a web page, going **Back** and on again can turn out differently.

### Give the player little time

Under the options of a choice, press **Add a time limit** to make the player think fast. Say how many
seconds there are, and which option is picked when time is up. For someone who says nothing at all,
add an option such as `Say nothing`.

- On a web page a bar gets shorter while time runs out. It waits while the reader writes a note or looks
  at another tab. **Back** gives them all of the time again.
- Not everyone reads fast. Readers can turn time limits off at the top of the page.
- If the option is not offered because of its condition, there is no limit that time.
- In the simulator time stands still, and the option says when it would be picked.
- In Unity and Godot your game keeps the time. The player's `README.md` shows how.

### Let the player type an answer

For a password or a riddle, switch on **The player types the answer** in a choice. The options become
answers, which players do not see.

- Write what is right, with commas between answers that mean the same: `lantern, a lantern`. Capitals
  and punctuation do not matter, but spelling does, so add likely ways to write it.
- Each answer leads somewhere and changes things, like an option. An answer can also have a condition,
  such as a password that only works once Mara has told it.
- **Say what any other answer does** if a wrong answer has consequences. Without it the player is asked
  again until they get it right, so let the story give a hint.
- An answer can have a value in braces, for a riddle such as how many coins are left.
- Translate the answers as well, so that readers can answer in their own language.
- In the simulator you can type an answer or pick one. The checks try each of them, as if every player
  could think of it.

### Remember what the player types

For the name of a ship or a pet, let the player type it and show it from then on.

1. Add a choice, write the question, and switch on **The player types the answer**.
2. Under **Remember what they type as**, type a name for it, such as `Ship`. If you have not written any
   answers, the question now takes whatever the player types.
3. Show it in any line with its name in braces: `The {Ship} leaves at dawn.`

- It is in the list on the left, under **Remembered answers**. Say there what texts show until the player has
  answered, such as `the boat`.
- Asking again replaces what was typed before.
- Conditions cannot look at it. If the story should react to some answers, such as a name that someone
  knows, add those as answers and let them turn on a flag. The rest go under any other answer.
- Continuit points out an answer that is shown and never asked for, or the other way around.
- What a reader of your web page types is not in the notes they send you.

### Play a scene from several places

A shop, a campfire talk or a fight can be one scene that others visit. Add a **Visit** block where it
should happen, and pick the scene or type a name to make a new one. When that scene is over, play
comes back to the block after the visit.

- The visited scene needs a way back: **Return from the visit**, under **After the last block** or as
  where an option leads. A new scene gets this by itself. For another, the block says when it is
  missing, and **Make it return** adds it.
- A visited scene can lead on to others, as long as the last one returns. One that leads to free
  roam or to an ending really goes there.
- When the player walks in from free roam instead, returning takes them back to free roam.
- Conditions in the visited scene can make it different each time, such as a line for the first
  visit only.
- The checks follow each visit separately. A fault can be there when coming from one scene and not
  from another, and the steps of the alert show which.

On the map, a visit is a link like any other.

### Values and styles in text

Text can show what the story remembers. Type a name in braces, such as `You have {Coins}
coins`, or pick it from **Insert a value** beside **Script**. It works with items, stats,
factions and [what the player typed](#remember-what-the-player-types), and in lines, questions and options.

- `{day}` shows the day, if the story has a day counter.
- `{player}` shows the player's name. On a web page, readers are asked for it first. In the
  project settings, **Player's name** says what to use until there is one.
- For *italic* and **bold**, select some text and press **I** or **B**, or Ctrl+I or Ctrl+B.
  That puts stars around it: `*italic*` and `**bold**`.
- To write a star or brace itself, put a backslash before it: `\*`.

You can rename what a text shows, and the text follows.

### Words that depend on what happened

One line can say different things, without a copy of it for each. Mara can call the player
"friend" or "stranger", and a sky can be clear or stormy.

1. In a line, question or option, select the words that should change and press **Vary**, beside
   **Script**. They become a *wording*, which opens beside the map.
2. Under **Case 1**, say when it is something else, and what it says then.
3. Add more cases if you need them. The first case that holds decides. When none does, it says what
   is under **Otherwise it says**.

The line now has the wording's name in braces, such as `Hello, {friend}.` Put the same name in any
other text, by typing it or from **Insert a value**, and it changes there too. All of them are in the
list on the left, under **Wordings**.

It can also say something else each time it is shown, whatever happened. Under **It changes**, pick:

- **Each time, in order, then stay on the last**, for someone who is asked the same thing again
- **Each time, in order, over and over**, for a clock or a ferry
- **Each time, at random**, for weather, birds and small talk. With three texts or more, the same one
  never comes up twice in a row

To see another turn, play on until the words come up again. A game keeps its place in them when the
player saves.

A wording can be empty, and can have values and styles in it, but no other wording. It only changes
what is said. To change what happens, use an *only if* or a check.

### Use something again

- The copy button on a block copies it, and **Copy all blocks** copies the whole script of a
  scene. **Paste** then appears in every scene of the project.
- The copy button at the top of a scene duplicates it. The copy leads to the same places, and
  nothing leads to the copy yet.
- Copies keep their translations. Only the new name of a scene still needs one.

### Your own details

Scenes, NPCs, items and everything else a game uses can have details of your own, such as an age, a voice
or the file of a portrait. Press **Add a detail** and give it a name and a text. What you add to one NPC is
offered for the others, so that all of them can have the same.

The story does not depend on them. In Unity and Godot your game can read them by name, as the player's
`README.md` explains. They are left out of web pages.

### Good to know

- Continuit can be light or dark. Choose at the bottom right, or leave it at **Same as computer**. It
  only changes the app. A web page of your story has [colours of its own](#share-as-a-web-page).
- Changes save themselves about a second after you stop. If a file was also
  changed outside Continuit, it asks before replacing anything. When it cannot save, such as on a full
  disk, it says so and keeps trying.
- Ctrl+Z undoes and Ctrl+Y redoes, back to when the project was opened. While you type in a search
  box, they are about what you typed there.
- You can rename anything at any time. Nothing refers to names.
- Type a new name in any list to make that thing on the spot.
- What still needs deciding is shown in amber.

## Find and replace

Press the magnifying glass at the top, or Ctrl+H, to change a word everywhere, such as when a
town gets another name. If some text is selected, it starts with that.

Everything that has it is listed, with what would change. Press **Replace** for one, or
**Replace all**. Ctrl+Z takes all of it back in one step. Click the name of a scene to go there,
and Ctrl+H to come back to the list.

- **Look in** keeps it to the script, to names, or to notes and details.
- **Whole words only** finds `art` but not `party`.
- Unless **Match capitals** is on, `harbour` finds `Harbour` too. If you replace it with a
  word in small letters, that gets a capital wherever the old one had it.
- `{Coins}` in a line is not a word but a value. It only changes if you look for it with its
  braces. Rename the item itself, and every line shows the new name.

Translations stay as they are. The lines that changed are marked there, for you to look over.

## The map

- Drag empty ground to move around, and use the wheel to zoom. **Fit** shows the
  whole story, and **Tidy** arranges it from left to right.
- Drag from a dot to a scene to link them, or to empty ground to make a new scene
  there. Click a link and press Delete to remove it.
- Double-click empty ground to add a scene.
- Choose an NPC, item, flag or anything else on the left to point out every scene
  that uses it, and how.
- **Add note** puts a sticky note on the map. Drag it by its top, make it bigger from its corner,
  and click it to change its colour or delete it. Notes stay behind the scenes, so a big one can go
  around a group of them. **Tidy** moves each note along with the scene it is closest to.
- Ctrl+F searches names, script, notes and sticky notes. Enter goes to the next one found.
- Far out, the story is drawn as one picture. Point at a scene for its name, click
  to open it, or double-click to zoom in on it.

### Tags

Tags sort scenes in any way you like, such as "draft", "needs art" or "Mara's story".

- Under **Details** of a scene, type a name in **Add a tag** to make one, or pick one you have. A scene
  can have several. They show in their colours along the bottom of the scene, even from far away.
- Choose a tag on the left, under **Tags**, to point out every scene that has it. There you can
  also change its name and colour.

Tags and sticky notes are only for you. They are not in exported stories or on web pages.

### Change several scenes at once

Pick the scenes first:

- On the map or in the list on the left, hold Ctrl (Cmd on a Mac) and click each one. Click one again to leave it out.
- In the list, click the first one, then hold Shift and click the last one.
- On the map, hold Shift and drag a box around them.
- Search on the map, or choose a chapter, tag or anything else on the left to point out its scenes. Then press
  **Pick all**.

On the right you can now give all of them a chapter, side quest, tag or area, or change how NPCs take part. Where
they are not the same it says **Different ones**, and they stay that way until you choose something. A tag that only
some have can go on all of them, or come off. The bin deletes them, and first says what still leads to them from
elsewhere.

Each change is one step to undo. Drag one of the scenes on the map to move them all.

## Quest lanes

**Quest lanes** at the top of the map shows the same story with the main story on
top and a lane underneath for every side quest. What comes later is further to the
right, and Continuit works out where everything goes.

- **Opens** says when a quest can be started, and **Closes for good** when it no
  longer can. In between, its lane is green. Click either card to change it.
- A dashed green line runs from a scene to what it helps open, and a dotted grey
  line to what it helps close for good.
- **Effect on endings** says what completing the quest means for each ending: the
  ending needs it, is ruled out by it, or can be affected by it. This is worked out
  by trying the routes, so it follows a moment after a change.
- Drag a scene to another lane to change its quest. Double-click a lane, or use the
  plus beside its name, to add a scene to it.
- Linking, searching, alerts and undo work as they do on the map. Nothing here moves
  a scene on the map.

## The whole script

**Script** at the top of the map has the words of the whole story on one page, under its chapters and side
quests. Read it from top to bottom, and click any line, question or option to change it.

- The scene you write in opens on the right, at the same block. Conditions, emotions and everything else are there.
- Click the name of a speaker to let someone else say the line.
- Ctrl+Enter adds a line under the one you are in, with the same speaker. **Add line** adds one at the end of
  the scene.
- Backspace in an empty line takes it away.
- Click where an option leads to go to that scene, or choose any scene on the left.
- Ctrl+F searches the script. Enter goes to the next text that has it, and Shift+Enter to the one before.

Wordings are not on this page. They are on the left, under **Wordings**.

## Alerts

The story is checked in the background after every change. Click the counts at the
bottom of the window for the whole list.

- **Broken** (red): players would run into it, such as a dead end, a speaker who is
  dead by then, or a scene no route gets to.
- **Worth a look** (amber): unfinished or left over, such as a link still to be
  decided or a flag that nothing checks.
- **Not proven** (grey): there are too many routes to try them all.

Click an alert to open what it is about. If there is a way to run into it, the
shortest one glows on the map and is listed step by step. It goes away once the
fault is fixed. A dashed line is a walk through free roam.

## Rules of your own

The alerts find what is wrong in any story. Only you know what has to be true in yours: that nobody gets
the happy ending after betraying Mara, or that it can be finished without a single coin. Write that down
as a rule, and Continuit tries every route to see whether it holds, after every change.

Open **Rules** at the bottom of the list on the left, and press **New rule**. Then say:

- **This**: whether it must never happen, must always be true, or must be possible
- **Where it counts**: at any time, when a scene begins, at every ending, or at one of them
- what it is about, with the same conditions as everywhere else

| You want | This | Where it counts | Condition |
| --- | --- | --- | --- |
| No happy ending for traitors | must never happen | at one ending: Dawn | the flag Betrayed Mara is on |
| Nobody gets into the vault without the key | must always be true | when a scene begins: The vault | Key, at least 1 |
| You can win without money | must be possible | at one ending: Dawn | Coins is 0 |
| The two brothers are never both dead | must never happen | at any time | All of these: both are dead |

- If a rule is broken, it gets an alert like any other, with the shortest way to where it goes wrong.
- If something must be possible and is, **Show the way there** shows how.
- **Not proven** means that there are too many routes to try them all.
- At any time means whenever the player is reading, choosing or walking around, and at the end.

Rules are only for you. Players never notice them, and they are left out when you export.

## The simulator

Press **Play** for a new game, or **Play from here** in any scene. After a look
around elsewhere, **Play** goes on from where you were, and **Start again** goes back
to the start. Nothing you do here changes your story.

- Everything the story remembers is on the left. Change any of it at any time.
  Changes made before the first move count from the start of the scene.
- Options that are ruled out are shown with what they need.
- **Jump to…** goes to any scene and keeps the state as it is. **Step back** undoes
  the last thing you did, back to the start.
- **Load in the simulator** on an alert plays to the moment it goes wrong. If the
  player only gets stuck later, you can play on to there.
- **Edit scene**, or a click on the map, goes back to editing. The playthrough
  waits, and is played again in the story as you leave it.

## Story in numbers

Click the number of scenes at the bottom of the window, or **Story in numbers** in the project
settings. It shows:

- **Playing time**, and how much of the script one player reads. It is for 200 words a minute, or
  400 characters in Chinese and Japanese, and a few seconds for each choice. Videos, fights and
  walking around in your game are not in it.
- **Where players end up**: how many reach each ending, and how many get stuck.
- **Scenes few players see**, which may be more work than they are worth, or need an easier way in.
- **Who says how much**, in words and lines. That helps to plan recordings.

To find out, Continuit lets 1,000 made-up players play the story. They pick at random, and some
are more curious than others. Real players have tastes, so it is a rough guide. When it says that
nobody saw a scene, it can still be possible to get there: [the alerts](#alerts) say for certain
when it is not. Very large stories get fewer players, so that you do not have to wait.

## Share as a web page

1. Press **Export**, and pick **Web page**.
2. Press **Choose**, give the file a name and save.
3. Press **Export**.

That makes one `.html` file with the whole story in it. Send it any way you send files.
Whoever gets it opens it in their web browser. They do not need Continuit, an account or
the internet, and nothing they do is sent anywhere. It takes a browser from 2022 or later: Safari
15.4, Firefox 104, Chrome or Edge 97. An older one says that it cannot play the story.

**Web page** in the project settings says how it looks: the colours, the lettering and a
cover. In a scene, **Picture** under **Details** is shown when that scene begins. Describe
each picture, so that players who cannot see it know what it shows. Large pictures are made smaller,
but one that moves is kept as it is, and makes the page larger by as much.

An NPC can have a **Portrait**, which is shown beside everything they say. It is cut to a square, so a
picture of their face works best. Under **Portraits for emotions** you can add another for each emotion in
their lines, such as one where Mara looks tired. Lines with any other emotion show the usual portrait.

Switch on **Show readers what they have** to give the page a button that lists the reader's items,
stats and factions. Items show up once the reader has them. If something should stay a secret, such as
how much Mara trusts them, open it and switch off **Readers of the web page can see this**.

Switch on **Count the endings they find** to give readers a reason to play again. At each ending they
see how many they have found and how many there are, such as 2 / 5. The names of endings stay secret. It
counts every scene that ends the story, and the page remembers them after **Start again**.

### Music and sounds

A web page can also be heard, and so can a game made with [Unity](#export-to-unity) or
[Godot](#export-to-godot):

- **Music** under a scene's **Details** plays over and over from that scene on, until another
  scene has music of its own or **Silence**. After a visit, what played before comes back.
- **Add a sound** on a line plays a file once when the line is shown, such as
  a door, or an actor who reads it. Music gets quieter until it is over.
- MP3, M4A, OGG and WAV files up to 20 MB work. MP3 is the safest choice: some versions of
  Safari cannot play OGG, and Unity and Godot cannot play M4A. All of them become part of the
  page, so long or many files make one that is hard to send.
- Use only music that you are allowed to share.
- On a web page, readers press **Begin** first, as browsers keep a page silent until then. They can turn the
  sound off, and the page remembers that.

### Good to know

- **It is meant for computers.** Phones often show a file like this without running it. To
  play on a phone, the file has to be on a website. It also works there as it is.
- Some mail services do not let `.html` files through. Put it in a zip, or share it another
  way. It has to be taken out of the zip before it is opened.
- **Back** undoes the last step. Most browsers also remember where the reader was. If you
  send a newer version, they may go on from as far as it is still the same.
- With **Saved places**, readers can save where they are, as often as they like, and go back there later. These
  stay in their browser too.
- Options that are ruled out are not shown. In free roam, readers see the names of the
  scenes and areas they can go to.
- Your notes, what readers said and the map are left out. Everything else is in the file, so someone who looks
  inside it can find the parts they have not played.
- If something is broken, the window says so first. A reader who gets stuck is told that it
  is a gap in the story, and can go back.

## Notes from readers

Whoever plays the web page can tell you what they think, on the very line it is about.

1. Press **Export**, pick **Web page** and switch on **Let readers leave notes**. Export the
   page and send it to them.
2. They press **Leave a note** under what they are reading, or the pencil beside an earlier line.
3. When they are done, they press **Your notes** at the top, then **Save the file**, and send you
   that file any way they like.
4. Press the project's name at the top, then **Notes from readers**, then **Load notes**. You can
   pick the files of several readers at once.

Each note is listed under its scene, with the line as it was when they read it. **Play to here**
opens the simulator where the reader was, after the same choices. Press **Done** when you have
dealt with a note. Those that are left are also shown with their scene, and counted at the bottom
of the window.

- Notes stay in the reader's browser until they send the file. The page sends nothing by itself.
- A reader can go on and send a new file later. Only what is new or changed is added.
- When you have changed a line since, its note says so. If you changed the way there,
  **Play to here** goes as far as it still can.
- The file says what they did to get to each note, and their name if they gave it.
- Switch it off before you share the finished story. The page then has no notes at all.

## Translate the story

1. Press the project's name at the top. Under **Languages**, say what the story is written in,
   and pick a language from **Translate into**.
2. Press **Export for the translator** and send them the spreadsheet. It works in Excel,
   LibreOffice and Google Sheets.
3. They fill in the column that is named after the language. They should leave the **ID** column
   as it is, and can sort and filter the rows.
4. When you have it back, press **Load a translation** and pick the file.

You can go on writing while it is away. A line that changed since is pointed out after loading,
with what it was translated from. Export again at any time: what is done is in the file already,
and **To do** says what is new or has changed.

Below the buttons is every text with its translation, for you to correct, or to do it all there.
Besides the script there are names, and the words of the web page, such as **Continue**.

Good to know for whoever translates:

- `{Gold}` shows a value, so the same has to be in the translation. Continuit says so if it is
  not. Stars make text *italic* or **bold**, as in the original.
- Words that depend on what happened are at the end, one row for each case, and **Only if** says when
  each is used. The line that shows them has their name in braces.
- The file can come back as an Excel file (`.xlsx`) or as CSV.
- A cell in Excel holds 32,767 characters. Continuit says so when a text is longer, and leaves out a
  translation that fills a whole cell, as the end may be missing. Write that one in Continuit.
- Leave empty what is not done. It shows in the story's own language.

A web page then has a menu with all the languages, and begins in the reader's own if it is there.
In Unity and Godot, your game picks one, as the player's `README.md` explains. The
simulator and the Word document stay in the language you write in.

## Export the script

Press **Export** and pick one of these, then choose where to put it:

- **Document** is a Word file to read, proofread or record from. It has the scenes in order,
  with who speaks and how, when a line is said, and where each choice leads.
- **Spreadsheet** is an Excel file with one row for every line, question and option. Sort or
  filter it to find all the lines of one character. A translator needs
  [another one](#translate-the-story), which can come back into your story.

Your notes are left out of both. Continuit does not write over a file that was changed since, so choose
another name for the next one.

### Take corrections back

What someone changes in the Word document does not come back into your story. In the spreadsheet it can:

1. Send them the spreadsheet, and ask them to correct the **Text** column. They can sort it and add columns,
   but the **ID** of each row has to stay. It can come back as an Excel file (`.xlsx`) or as CSV.
2. Press **Export**, pick **Spreadsheet**, and press **Load changes**.
3. Continuit shows each text that was changed, as it is and as it would be. Pick the ones you want.

You can go on writing in the meantime. Texts that only you changed stay as they are. If you both changed the same
one, Continuit says so and leaves it to you. Translations of a changed text are marked as changed. Only
**Text** is read, so a corrected emotion or name has to be typed in by hand.

The file has a hidden column, **Check**, which says what each text was. Without it, as in files from version 1.6.0 and
before, Continuit cannot tell who changed a text and lists all that differ.

Every row of the spreadsheet has an ID that stays the same when the text changes. If the
story shows values, **Text with IDs** has the text as a game needs it.

## Export to Unity

1. Press **Export**, pick **Unity**, then press **Choose**, and go to the `Assets` folder of your game.
   Give the file a name and save.
2. Press **Export**. The whole story goes into that file, without your notes and
   the map.
3. The first time, press **Add it** to put the Continuit Player in your game. It is
   a Unity package that plays the file.
4. Go back to Unity, which picks up both.

If the story has [music or sounds](#music-and-sounds), they go in a folder beside the file, with the same
name and "sounds" behind it. Keep the two together. Files you no longer use stay there until you delete them.

To see it work, open Unity's **Package Manager** from the **Window** menu and choose
**Continuit Player**. On its **Samples** tab, import **Story Player**. Then open the
scene it adds to your project, and press Play. To play your own story there, drag
your file onto **Story** of the Story Player object, under **Story Sounds**.

Continuit remembers where to export to, so after a change it is **Export** twice. You
can export at any time. If something is broken, the window says so first.

How to use the player in your own game is explained in the `README.md` file of the
package, in `Packages/Continuit Player` in Unity's Project window.

## Export to Godot

1. Press **Export**, pick **Godot**, then press **Choose**, and go to the project folder of your
   game, which has `project.godot` in it. Give the file a name and save.
2. Press **Export**. The whole story goes into that file, without your notes and
   the map.
3. The first time, press **Add it** to put the Continuit player in your game. It is
   a folder of scripts, `addons/continuit`.
4. Go back to Godot, which picks up both.

If the story has [music or sounds](#music-and-sounds), they go in a folder beside the file, with the same
name and "sounds" behind it. Keep the two together. Files you no longer use stay there until you delete them.

To see it work, open `story_player.tscn` in `addons/continuit/sample` and press F6. To play
your own story there, drag your file onto **Story** of the StoryPlayer node.

How to use the player in your own game is explained in `README.md` in `addons/continuit`.

If you use another engine, a programmer can find what is in the file in
`docs/story-bundle.md` of Continuit's source.

## Earlier versions

Everything is saved as you write, and **Undo** takes back the last steps until you close the
project. For anything older there are earlier versions. Press **Saved** at the bottom of the window,
or **Earlier versions** in the project settings.

While you write, Continuit keeps the story as it was every ten minutes. After a day it holds on to
the last version of each day, and after a month to the last of each week.

- **To keep one for good**, give it a name, such as *First draft*, and press **Keep**.
- **To see what changed**, pick a version. It lists the scenes that were deleted, changed or added
  since then. Pick a scene to read it as it was, with the lines that are not the same now marked.
- **To get a scene back**, pick it there and press **Bring back this scene**. The rest of the story
  stays as it is now.
- **To get everything back**, press **Go back to this version**. What you had is kept as a version
  first. Notes from readers stay as they are.

You can undo both. If the story was also changed outside Continuit and you choose your own, what was
in the files is kept as a version too. Files that cannot be read as a story are copied to a folder in
`history` instead, whose name begins with `replaced`.

Continuit calls such versions *Before going back* and *Changed outside Continuit*. They stay for a month, and
then get fewer like the rest. To keep what is in one for good, go back to it and give that a name.

## Your files

A project is an ordinary folder. Copy it to make a backup, or keep it in Git to work
with others: every scene is a small text file of its own. Pictures are copied into its
`pictures` folder and sounds into `sounds`, and stay there when you stop using them. You can
delete those yourself.
Earlier versions are in its `history` folder, which you can also delete. They are no replacement for a
copy on another disk.

Continuit works without the internet. It does not send your story, or anything about
you, anywhere.

## Updates

**Check for updates**, at the bottom of the first screen, asks GitHub which version is the
newest. Continuit only goes online for that and for the update itself, and never does so by itself. GitHub sees
your internet address then, as any website does.

If there is a newer version, press **Update now**, then **Update and restart**. Continuit downloads
it, closes to install it, and opens again. It only installs what its makers have signed. Your
projects stay as they are. If it does not work, a button opens the page to download it from.
Install that over the old one.
