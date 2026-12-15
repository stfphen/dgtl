-- Culture Engine: sources that follow a person or a search, not a publication
-- (lib/social.js). { kind: "account" | "mentions" | "search", person, aliases, query }
-- An account is the person's own feed (every post is theirs); mentions is a
-- news search for their name; search is a news search for a phrase.
alter table culture_sources add column if not exists tracks jsonb;
