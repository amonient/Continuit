/** What an exported page says itself. Translators get these with the story. */
export const pageWords = {
  language: "Language",
  back: "Back",
  again: "Start again",
  name: "What is your name?",
  begin: "Begin",
  continue: "Continue",
  player: "Player",
  you: "You",
  someone: "Someone",
  where: "Where to next?",
  end: "The end",
  places: "Saved places",
  savePlace: "Save this place",
  noPlaces: "Nothing saved yet.",
  goThere: "Go there",
  removePlace: "Remove",
  leaveHere: "Go there? Where you are now is not saved.",
  placesLost: "Your browser keeps nothing for this page, so these are gone when you close it.",
  close: "Close",
  sure: "Go back to the beginning of the story?",
  stuck:
    "The story cannot go on from here. That is a gap in the story, and not something you did wrong. You can go back and try another way.",
};

/** Only there when readers can write notes. */
export const noteWords = {
  note: "Leave a note",
  changeNote: "Change your note",
  yourNote: "Your note for the author",
  noteHint: "Only you can see this until you send it.",
  noteDone: "Done",
  removeNote: "Remove",
  notes: "Your notes",
  sendNotes: "Send your notes",
  notesHow: "Save your notes as a file, and send that to whoever shared this story with you.",
  notesName: "Your name, if you want to give it",
  saveNotes: "Save the file",
  notesSaved: "Saved. The file is where your browser puts downloads.",
};

/** Only there when readers can look up what they have. */
export const statusWords = {
  status: "What you have",
  nothingYet: "Nothing yet.",
};

/** Only there when readers are told how many endings they have found. */
export const endingWords = {
  endingsFound: "Endings found",
  allFound: "You have found them all.",
};

/** Only there when the story has something to hear. */
export const soundWords = {
  soundOff: "Turn sound off",
  soundOn: "Turn sound on",
};

/** Only there when a choice has a time limit. */
export const limitWords = {
  timeLeft: "Seconds left",
  limitsOff: "Turn time limits off",
  limitsOn: "Turn time limits on",
};

/** Only there when a question has to be answered by typing. */
export const typingWords = {
  yourAnswer: "Your answer",
  giveAnswer: "Answer",
  wrongAnswer: "That is not it. Try again.",
};

export type PageWord =
  | keyof typeof pageWords
  | keyof typeof noteWords
  | keyof typeof statusWords
  | keyof typeof endingWords
  | keyof typeof soundWords
  | keyof typeof limitWords
  | keyof typeof typingWords;
