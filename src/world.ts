/** The kinds of thing listed in the project drawer, in display order. */
export const worldSections = [
  {
    id: "story",
    label: "Main story",
    description: "Chapters and the scenes that carry the main plot.",
  },
  {
    id: "quests",
    label: "Side quests",
    description: "Optional quests, when they unlock and when they expire.",
  },
  {
    id: "npcs",
    label: "NPCs",
    description: "Characters, where they are and whether they are alive.",
  },
  {
    id: "items",
    label: "Items",
    description: "Things the player can gain, lose or be asked for.",
  },
  {
    id: "factions",
    label: "Factions",
    description: "Groups and the player's standing with them.",
  },
  {
    id: "areas",
    label: "Areas",
    description: "Places where scenes happen, and what unlocks them.",
  },
  {
    id: "flags",
    label: "Global flags",
    description: "Facts the story remembers and checks later.",
  },
] as const;

export type WorldSection = (typeof worldSections)[number];
export type WorldSectionId = WorldSection["id"];
