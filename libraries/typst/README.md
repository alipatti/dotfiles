# @ali/template

When adding a breaking change to this package,
do the following before making the change:

1. Add
   `"<old version>" = { rev = "<current commit>"; path = "libraries/typst"; };`
   to `releases` in `config/typst.nix`.
2. Bump the minor version in `typst.toml`, e.g. `0.1.0` to `0.2.0`.

Then push and rebuild.
Documents importing old versions compile against the pinned commit.

If the change is backwards-compatible, do not update any versions.

## Kinds of Document

Start a document with one kind: `#show: ali.paper` or `#show: ali.notes`.

- `paper`: hairline frames, and the title runs into the text.
- `notes`: gray frames,
  and the title and contents get the first page to themselves.

Pass options with `.with`,
e.g. `#show: ali.paper.with(margin: 1.5in, headings: "bold")`.

- `margin`: anything `page` takes as its margin.
  Defaults to `1in`.
- `headings`: `"small-caps"`
  (the default)
  or `"bold"`, which sets sections and subsections in upright bold.

## Layout

- `lib.typ` lists everything a document can use and defines nothing.
- `kinds.typ` composes the `style-*` rules into `base`
  and defines each kind as `base` with its options set.
- Each `style-<name>` rule lives in `<name>.typ` beside the helpers it
  exports.

To add a kind, add one line to `kinds.typ` and export it from `lib.typ`.
To add something kinds differ in,
add an option to `base` and pass it to the rule it concerns.
To add a frame style, add an entry to `frame-styles` in `frames.typ`.
To add a heading style, add an entry to `heading-styles` in `headings.typ`.

## Design

Keep to these decisions when changing the template.

### Page and Text

- Set 10pt New Computer Modern on US letter with 1in margins by default.
  Keep the size and leading: The documents are mostly read on screen.
- Build all vertical space from `skip.small`
  (0.6em, also the leading), `skip.med` (1em), and `skip.big` (2em).
- Use the one `indent` (2em) for lists, quotes, captions, notes,
  the abstract, and the contents.
  The text of a list starts at the indent,
  whatever the width of its marker.
- Separate paragraphs with space and do not indent them.

### Title and Headings

- Use the scale 10 / 12 / 14 / 17pt: body, subsection, section, title.
  Give headings absolute sizes,
  since a relative size multiplies Typst's own heading scale.
- Set sections in letterspaced small caps, subsections in italic,
  and level-3 headings as italic run-ins.
  Do not letterspace other small caps.
  The `"bold"` heading style sets sections
  and subsections in upright bold at the same sizes.
- Center the title and close it with the separator,
  in every kind of document.

### Floats and Tables

- Float figures and tables to the top of the page with the caption above
  and `figure-notes` below at the body size.
  Pass `placement: none` to keep a small table in the text.
- Close each float with `separator()`.
- Flush pending floats before each section.
- Give tables a header rule only.
- Print standard errors with the digits of their estimates.

### Theorems and Numbering

- Set theorem-like blocks in a frame
  (a hairline at the left, or a gray tint),
  with a small-caps label and an upright body.
  Leave `remark`, `note`, and `example` unframed with an italic label.
- Number theorems, definitions, and the like in one sequence per section
  ("Theorem 2.1", "Definition 2.2").
- Number figures and tables each in a flat sequence of their own
  ("Figure 1", "Table 2"),
  restarting by letter in an appendix ("Table A.1").
- Number every display, flat in the main text and by letter in an appendix.
- A proof that ends in a display gets its end mark below the equation
  number.
- Convergence arrows (`pto`, `dto`, ...) carry their mode under the arrow
  in the text and over it in displays.

### References and Links

- `@thm:x` gives "Theorem 2.1 (Title)", or "Theorem 2.1" when untitled.
- `@eq:x` gives "(1)".
  Write `@eq:x[Equation]` for "Equation (1)".
- Color citations and external links.
  Leave internal references black.
- Title the bibliography "References".

### Lists and Code

- Mark lists with a small bullet, then a dash.
  Number them "1." and then "(a)".
- Set code in New Computer Modern Mono without color.
  Set code blocks in the same frame as theorems.

### Rejected

Do not reintroduce these without a new reason: old-style figures,
notes smaller than the body, letterspacing all small caps,
page numbers directly after contents titles,
full-width group rules in table headers,
and numbering only cited equations.
