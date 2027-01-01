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
  sure: "Go back to the beginning of the story?",
  stuck:
    "The story cannot go on from here. That is a gap in the story, and not something you did wrong. You can go back and try another way.",
};

export type PageWord = keyof typeof pageWords;
