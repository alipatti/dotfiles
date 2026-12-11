#import "figures.typ": clearpage
#import "numbering.typ": appendix-start, section-prefix
#import "spacing.typ": skip

// run-in level-3 headings: show rules can't look ahead, so a flag marks
// the blank line right after a heading to be dropped instead of starting a new paragraph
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

// a fixed gap sets the number apart
#let numbered(it, body) = {
  if it.numbering != none {
    context counter(heading).display(it.numbering)
    h(0.75em)
  }
  body
}

// letterspaced small caps, then italic, then run-in italic, all in the body weight
// to sit with the title
#let style-headings(body) = {
  set heading(numbering: "1.1")

  // the sizes are absolute (10 / 12 / 14 / 17pt with the body and the title),
  // since a relative size would multiply typst's own heading scale
  show heading: set text(hyphenate: false)
  show heading.where(level: 1).or(heading.where(level: 2)): set par(justify: false)
  show heading.where(level: 1): set text(size: 14pt, weight: "regular", tracking: 0.05em)
  show heading.where(level: 1): set block(above: skip.big, below: skip.med)
  // pending floats land before a new section starts
  show heading.where(level: 1): it => place.flush() + block(sticky: true, smallcaps(numbered(it, it.body)))
  show heading.where(level: 2): set text(size: 12pt, weight: "regular")
  show heading.where(level: 2): set block(above: skip.med + skip.small, below: skip.med)
  show heading.where(level: 2): it => block(sticky: true, numbered(it, text(style: "italic", it.body)))
  show heading.where(level: 3): it => {
    after-runin.update(true)
    text(style: "italic", weight: "regular", it.body + [. ])
    runin-end
  }
  // a run-in heading followed directly by a list or display is a one-line paragraph,
  // which nothing keeps on the same page as what follows
  show par: it => if runin-only(it.body) {
    // the block hides the paragraph from a tight list, which would otherwise attach to it,
    // so `below` restores the tight gap
    context block(sticky: true, above: par.spacing, below: par.leading, it)
  } else {
    // a heading that runs straight into its text has no blank line to drop
    it + after-runin.update(false)
  }
  show parbreak: it => context if after-runin.get() {
    after-runin.update(false)
  } else {
    it
  }

  body
}

// start the appendices on a new page: letter headings from A and reference them as
// "Appendix A". numbered items pick the letter up from the heading, and equations,
// figures and tables are numbered afresh within each appendix as (A.1), (A.2), ...
// applied to the rest of the document with `#show: ali.appendix`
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
