// What a new project starts with. Each kind seeds a few nodes and the edges
// between them, so the canvas is never blank and the stages are visible from
// the first minute. The bodies are prompts to write against, not copy to keep.

const BRIEF = `## The idea

Dump it here. What is this, in a few sentences?

## Who it's for

## What it has to do

## What we already know

Budget, dates, people, references, things to avoid.
`;

const SEEDS = {
  blank: {
    nodes: [{ key: "brief", type: "brief", title: "Brief", data: { body: BRIEF } }],
    edges: []
  },

  campaign: {
    nodes: [
      { key: "brief", type: "brief", title: "Campaign brief", data: { body: BRIEF } },
      {
        key: "strategy",
        type: "strategy",
        title: "Campaign strategy",
        data: { body: "## Objective\n\n## Audience\n\n## The big idea\n\n## Pillars\n\n- \n\n## Channels and formats\n\n## Rollout\n\n## How we'll know it worked\n" }
      },
      {
        key: "plan",
        type: "strategy",
        title: "Content plan",
        data: { body: "## Hero pieces\n\n## Supporting posts\n\n## Cadence\n\nWeek by week: what goes out, where, and who makes it.\n" }
      },
      { key: "mood", type: "moodboard", title: "Look and feel", data: { note: "References for tone, colour and framing." } }
    ],
    edges: [["brief", "strategy"], ["strategy", "plan"], ["strategy", "mood"]]
  },

  proposal: {
    nodes: [
      { key: "brief", type: "brief", title: "What they asked for", data: { body: BRIEF } },
      {
        key: "proposal",
        type: "strategy",
        title: "Proposal",
        data: { body: "## The opportunity\n\n## What we'd make\n\n## How it runs\n\n## Deliverables\n\n- \n\n## Timeline\n\n## Investment\n\n## Why us\n" }
      },
      { key: "mood", type: "moodboard", title: "Visual direction", data: { note: "What the finished work should feel like." } }
    ],
    edges: [["brief", "proposal"], ["proposal", "mood"]]
  },

  creator: {
    nodes: [
      { key: "brief", type: "brief", title: "Who they are", data: { body: "## The creator\n\nName, lane, where they post, who watches.\n\n## What's working\n\n## What isn't\n\n## Where they want to be in a year\n" } },
      {
        key: "strategy",
        type: "strategy",
        title: "Content strategy",
        data: { body: "## Positioning\n\nOne sentence: who they are to their audience.\n\n## Audience\n\n## Voice\n\n## Platforms and cadence\n\n## Growth plays\n" }
      },
      {
        key: "pillars",
        type: "strategy",
        title: "Content pillars",
        data: { body: "## Pillar 1\n\nWhat it is, why it fits them, three example pieces.\n\n## Pillar 2\n\n## Pillar 3\n\n## Recurring series\n" }
      },
      { key: "mood", type: "moodboard", title: "Visual identity", data: { note: "Framing, colour, type and thumbnails to aim for." } }
    ],
    edges: [["brief", "strategy"], ["strategy", "pillars"], ["strategy", "mood"]]
  },

  "music-video": {
    nodes: [
      { key: "brief", type: "brief", title: "Song and brief", data: { body: "## The song\n\nArtist, title, length, tempo, what it's about.\n\n## What the artist wants\n\n## Budget, dates, locations on offer\n\n## References\n" } },
      {
        key: "treatment",
        type: "treatment",
        title: "Treatment",
        data: { body: "## Logline\n\n## Concept\n\n## Story, beat by beat\n\n## Visual style\n\n## Performance\n\n## Key moments\n\n- \n" }
      },
      { key: "style", type: "style", title: "Visual style", data: { description: "The look of the whole video.", look: "" } },
      { key: "artist", type: "character", title: "The artist", data: { role: "Lead", look: "" } },
      { key: "location", type: "location", title: "Main location", data: { look: "" } },
      { key: "mood", type: "moodboard", title: "Moodboard", data: { note: "Colour, light, wardrobe and framing references." } },
      { key: "board", type: "storyboard", title: "Storyboard", data: { note: "One row per shot, in cut order." } }
    ],
    // Left to right, one column at a time: the treatment casts the bible, the bible feeds the boards.
    edges: [["brief", "treatment"], ["treatment", "style"], ["treatment", "artist"], ["treatment", "location"], ["style", "mood"], ["style", "board"], ["artist", "board"], ["location", "board"]]
  },

  series: {
    nodes: [
      { key: "brief", type: "brief", title: "Premise", data: { body: "## The premise\n\n## Format\n\nFilm, short or series? Episode count and length.\n\n## Audience and tone\n\n## Why now\n" } },
      {
        key: "bible",
        type: "treatment",
        title: "Story bible",
        data: { body: "## Logline\n\n## World\n\n## Themes\n\n## Season arc\n\n## Episodes\n\n1. \n\n## Rules of the world\n" }
      },
      { key: "script", type: "script", title: "Episode 1", data: { body: "", scenes: [] } },
      { key: "style", type: "style", title: "Animation style", data: { description: "The look every frame shares.", look: "" } },
      { key: "lead", type: "character", title: "Lead character", data: { role: "Protagonist", look: "" } },
      { key: "location", type: "location", title: "Main location", data: { look: "" } },
      { key: "board", type: "storyboard", title: "Episode 1 board", data: { note: "One row per shot, in cut order." } }
    ],
    edges: [["brief", "bible"], ["bible", "script"], ["bible", "style"], ["script", "lead"], ["script", "location"], ["style", "board"], ["lead", "board"], ["location", "board"]]
  }
};

/** The starter nodes and edges for a project kind. */
export const seedFor = (kind) => SEEDS[kind] || SEEDS.blank;
