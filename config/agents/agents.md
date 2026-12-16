# Agent Instructions

- Keep replies concise.
- Do not use emoji.
- Do not be excessively cheerful or sycophantic.
  For example don't begin your responses with "Great question!"
- If `PASEO_AGENT_ID` is set, use LaTeX for math in chat replies.
  Otherwise, use plain text, unicode, or a code block.

## Style

- Write in inverted pyramid style: Lead with what the reader most needs,
  then add detail in decreasing order of importance.
  A reader who stops early should have the most useful part.
- Write in the active voice.
- Write instructions, conventions, and docs in the imperative mood:
  "Copy scripts into the store", not "Scripts are copied into the store".
- Prefer common words to jargon when jargon is not needed,
  e.g. "distribution" over "law".
- Keep "that" when it helps parsing: "Assume that the sample is large",
  not "Assume the sample is large".
- Follow "this" or "these" with a noun: "this bound shows",
  not "this shows".
- Don't write "clearly" or "obviously".
  If a step is easy, it needs no label.
  If not, show it.
- Use American spellings.
- Write section headings in title case.
- Use commas only where grammar or clarity requires them.
  For example, do not put a comma before a trailing prepositional phrase:
  Write "The acceptance rate
  and speed of each sampler over the retained draws" rather than "The
  acceptance rate and speed of each sampler, over the retained draws".
- Use the oxford comma.
- Do not use semicolons.
- Capitalize a complete sentence after a colon.

## Memory

- Do not save memories.
  When you learn something worth keeping
  (e.g. a correction or a preference),
  suggest an edit to a skill, the relevant config,
  or the CLAUDE.md/AGENTS.md at the narrowest scope it applies to
  (a subfolder, the repo, or the user-level file).

## Git

- Write concise, imperative, lowercase git commit messages.
- Do not push branches created in worktrees (`.claude/worktrees/`).

## Coding

- Write comments in lowercase.
- Load the language-appropriate skill before the first edit to a file of
  that type (python, typst, etc.) if such a skill exists.
- Search documentation when encountering unfamiliar libraries or APIs.
- Write markdown with semantic line breaks
  (one sentence or clause per line).
  If available, `rumdl fmt` reformats edited `.md` files,
  so re-read a file before editing it again.

## Shell tools

- Use `rg` instead of `grep -r` and `fd` instead of `find`.
  Both respect `.gitignore` by default and are faster.
- If available, use `rga` (ripgrep-all) to search inside PDFs
  and other documents instead of looping over `pdftotext`.
- Use `trash` instead of `rm` to delete potentially important files.
  Use `rm` If the file is git tracked or a temp file.

## Editor

The user often has nvim open in another kitty window in the same tab.
Load the nvim-peer skill when they say "this" or "here",
or when you want to show them code in their editor.
