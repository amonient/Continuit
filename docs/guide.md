# Continuit guide

Continuit is for writing stories in which the player has a say. While you
write, it plays through every route on its own and tells you where a player
would get stuck, or meet someone who should not be there.

- [Your first story](#your-first-story): a tutorial of about ten minutes
- [Writing scenes](#writing-scenes)
- [The map](#the-map)
- [Quest lanes](#quest-lanes)
- [Alerts](#alerts)
- [The simulator](#the-simulator)
- [Export to Unity](#export-to-unity)
- [Your files](#your-files)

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
- [play your story in Unity](#export-to-unity)

## Writing scenes

A scene is a list of blocks, played from top to bottom:

| Block | Does |
| --- | --- |
| **Dialogue** | Someone says something |
| **Choice** | The player picks an option |
| **Trigger** | Changes something, such as giving an item, without the player seeing it |
| **Check** | Goes one way or another by what has happened, without asking |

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
| Only for a while | Press **Close for good when…** and say when. To use days, turn on the **Day counter** in the project settings |

### Good to know

- Changes save themselves about a second after you stop. If a file was also
  changed outside Continuit, it asks before replacing anything.
- Ctrl+Z undoes and Ctrl+Y redoes, back to when the project was opened.
- You can rename anything at any time. Nothing refers to names.
- Type a new name in any list to make that thing on the spot.
- What still needs deciding is shown in amber.

## The map

- Drag empty ground to move around, and use the wheel to zoom. **Fit** shows the
  whole story, and **Tidy** arranges it from left to right.
- Drag from a dot to a scene to link them, or to empty ground to make a new scene
  there. Click a link and press Delete to remove it.
- Double-click empty ground to add a scene.
- Choose an NPC, item, flag or anything else on the left to point out every scene
  that uses it, and how.
- Ctrl+F searches names and script. Enter goes to the next scene found.
- Far out, the story is drawn as one picture. Point at a scene for its name, click
  to open it, or double-click to zoom in on it.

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

## Export to Unity

1. Press **Export**, then **Choose**, and go to the `Assets` folder of your game.
   Give the file a name and save.
2. Press **Export**. The whole story goes into that file, without your notes and
   the map.
3. The first time, press **Add it** to put the Continuit Player in your game. It is
   a Unity package that plays the file.
4. Go back to Unity, which picks up both.

To see it work, open Unity's **Package Manager** from the **Window** menu and choose
**Continuit Player**. On its **Samples** tab, import **Story Player**. Then open the
scene it adds to your project, and press Play. To play your own story there, drag
your file onto **Story** of the Story Player object.

Continuit remembers where to export to, so after a change it is **Export** twice. You
can export at any time. If something is broken, the window says so first.

How to use the player in your own game is explained in the `README.md` file of the
package, in `Packages/Continuit Player` in Unity's Project window. If you use another
engine, a programmer can find what is in the file in `docs/story-bundle.md` of
Continuit's source.

## Your files

A project is an ordinary folder. Copy it to make a backup, or keep it in Git to work
with others: every scene is a small text file of its own.

Continuit works without the internet. It does not send your story, or anything about
you, anywhere.
