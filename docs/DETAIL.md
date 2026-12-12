# Session search

## What it does

Adds a Session search tab to the DSH right sidebar, plus a matching card on the start page's empty pane. Type a keyword and press Enter to search the full text of every session message: hits are grouped by session, each row shows the session title, the hit time and a snippet with the keyword highlighted, and clicking a hit opens that session.

The plugin builds no index of its own. Search is served by the host's session index, so the result set matches DSH's built-in session search exactly and no extra disk is used.

## When to use it

Once you have dozens or hundreds of sessions, remembering which conversation buried a conclusion stops working, and scrolling the left-hand session list no longer helps. Session search turns a keyword into the entry point and lands you in the conversation that said it.

## How to use it

1. Open DSH and click the Session search tab in the right sidebar, or the Session search card on the start page.
2. Type a keyword and press Enter, or click Search.
3. Hits appear grouped by session, with the keyword highlighted in each snippet.
4. Click any hit to jump to that session.

![会话搜索面板](preview.svg)

## Turn on the host index first

DSH ships with the full-text session index disabled (`session-query-sqlite` configured with `openAt: never` and `:memory:`). The panel still opens and still submits, but reports:

```
session search is disabled: this deployment configures the session-query index with openAt "never"
```

That is a host switch, not a plugin fault. Add an override layer to the profile's `cordis.patch.yml`:

```yaml
- id: session-query-sqlite
  name: '@deepseek-ai/dsh-session-query-sqlite'
  config:
    path: !!js dshHomePath('session-search.db')
    openAt: first-search
```

A patch replaces `config` wholesale rather than merging it, so restate every field. `openAt` accepts `first-search` (build the index on the first search, recommended) or `startup`; point `path` at a dedicated derived index file rather than the session-persistence database. Restart DSH afterwards.

## Limits of the search

The host index uses SQLite's `unicode61` tokenizer, which matches words and phrases rather than arbitrary substrings: searching `AI` does not match `BRAID`. Chinese is tokenized the same way, so a long unbroken Chinese phrase may return nothing — prefer short words or compact phrases.

## Outcomes

| State | What you see |
|-------|--------------|
| Normal | Hits grouped by session, keyword highlighted, hit count next to the title |
| No hits | "Nothing found" in the panel |
| Index disabled | Red notice saying session search is disabled; enable the index as described above |
| Service not ready | A notice that the session service is not ready yet; retry shortly |

## Notes

- The first search builds the index, so it can be slow when you have many sessions; later searches return to normal.
- The index is derived data: deleting `session-search.db` loses nothing, and the next search rebuilds it.
- The plugin never writes session files, it only reads them.
