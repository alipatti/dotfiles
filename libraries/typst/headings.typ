#import "figures.typ": clearpage
#import "numbering.typ": appendix-start, section-prefix
#import "spacing.typ": skip

// show rules can't look ahead, so a run-in (level-3) heading sets a flag that makes
// the blank line after it be dropped instead of starting a new paragraph
#let after-runin = state("after-runin", false)

// zero-width marker ending a run-in heading, so that the `show par` rule can tell
// a paragraph holding nothing but the heading from one that continues with text
#let runin-end = h(0pt)
#let flatten-content(it) = if it.has("children") {
  it.children.map(flatten-content).flatten()
} else if it.has("child") {
  flatten-content(it.child)
} else {
  (it,)
}
#let runin-only(body) = {
  let parts = flatten-content(body).rev()
  let end = parts.position(part => part == runin-end)
  end != none and parts.slice(0, end).all(part => part in ([], [ ]) or repr(part.func()) == "tag")
}

#let numbered(it, body) = {
  if it.numbering != none {
    context counter(heading).display(it.numbering)
    h(0.75em)
  }
  body
}

// how sections and subsections are set. level-3 run-ins are italic in every style
#let heading-styles = (
  small-caps: (
    weight: "regular",
    section: body => text(tracking: 0.05em, smallcaps(body)),
    subsection: body => text(style: "italic", body),
  ),
  bold: (weight: "bold", section: body => body, subsection: body => body),
)

#let style-headings(style: "small-caps", body) = {
  assert(style in heading-styles, message: "headings: expected one of " + repr(heading-styles.keys()))
  let (weight, section, subsection) = heading-styles.at(style)

  set heading(numbering: "1.1")

  // absolute sizes, since a relative one would multiply typst's own heading scale
  show heading: set text(hyphenate: false)
  show heading.where(level: 1).or(heading.where(level: 2)): set par(justify: false)
  show heading.where(level: 1): set text(size: 14pt, weight: weight)
  show heading.where(level: 1): set block(above: skip.big, below: skip.med)
  show heading.where(level: 1): it => place.flush() + block(sticky: true, section(numbered(it, it.body)))
  show heading.where(level: 2): set text(size: 12pt, weight: weight)
  show heading.where(level: 2): set block(above: skip.med + skip.small, below: skip.med)
  show heading.where(level: 2): it => block(sticky: true, numbered(it, subsection(it.body)))
  show heading.where(level: 3): it => {
    after-runin.update(true)
    text(style: "italic", weight: "regular", it.body + [. ])
    runin-end
  }
  // a run-in heading followed directly by a list or display is a one-line paragraph,
  // which nothing keeps on the same page as what follows
  show par: it => if runin-only(it.body) {
    // the block stops a tight list from attaching to the paragraph, so `below`
    // restores the tight gap
    context block(sticky: true, above: par.spacing, below: par.leading, it)
  } else {
    // text has followed the heading, so the next blank line is a real paragraph break
    it + after-runin.update(false)
  }
  // likewise once a list has followed it
  show selector.or(list, enum, terms): it => it + after-runin.update(false)
  show parbreak: it => context if after-runin.get() {
    after-runin.update(false)
  } else {
    it
  }

  body
}

// `#show: ali.appendix` starts the appendices: headings are lettered, and equations,
// figures, and tables are numbered within each appendix as A.1, A.2, ...
#let appendix(body) = {
  clearpage()
  appendix-start
  counter(heading).update(0)
  set heading(numbering: "A.1", supplement: [Appendix])
  show heading.where(level: 1): it => {
    counter(math.equation).update(0)
    counter(figure.where(kind: image)).update(0)
    counter(figure.where(kind: table)).update(0)
    it
  }
  set math.equation(numbering: n => "(" + section-prefix(here()) + str(n) + ")")
  body
}
