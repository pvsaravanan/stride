# stride

A mod for [Claude Code](https://claude.com/claude-code) that shows what is filling your context window, as one bar above the prompt.

![The stride bar: a coloured segment per category, with exact token counts and the compaction point](docs/context-bar.webp)

## What it shows

- One colour per category: system prompt, system tools, MCP tools and instructions, agents, memory files, skills and messages.
- Exact token counts and each category's share of the window.
- The total, the window size, where auto-compaction runs, and a percentage that turns from green to yellow to red as you approach it.

Categories are counted the way `/context` counts them. They are still counts and estimates of the context, not billing data.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install stride --marketplace pvsaravanan/stride
```

Answer `y` to add the marketplace, then choose a scope.

## Use

`/stride` shows or hides the bar.

`/stride:round` (or `/stride round`) switches between exact counts (`8,774`) and rounded ones (`8.77K`).

Both choices are kept across sessions.

The bar refreshes after each turn, `/compact` and `/clear`. Counting makes token-count requests, which run in the background so your turn does not wait for them. The bar is hidden when the terminal is very narrow.

## Develop

Run the mod from a clone:

```bash
claude --plugin-dir /path/to/stride
```

Check and test it:

```bash
claude plugin validate .
claude plugin test .
```

Mods use an early-access Claude Code API (function hooks), which may change between releases. Built and tested on Claude Code 2.1.358.

## License

See [LICENSE](LICENSE).
