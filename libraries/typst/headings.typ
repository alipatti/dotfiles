#import "figures.typ": clearpage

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

#let style-headings(body) = {
  set heading(numbering: "1.1")

  show heading.where(level: 1): it => {
    set text(size: 1em, weight: "bold")
    v(2em, weak: true)
    it
    v(1em, weak: true)
  }
  show heading.where(level: 2): it => {
    set text(size: .9em, weight: "bold")
    v(1.5em, weak: true)
    it
    v(1em, weak: true)
  }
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
    // text follows the heading, so the next blank line is a real paragraph break
    it + after-runin.update(false)
  }
  // likewise the blank lines between the items of a list right after the heading
  show selector.or(list, enum, terms): it => it + after-runin.update(false)
  show parbreak: it => context if after-runin.get() {
    after-runin.update(false)
  } else {
    it
  }

  body
}

// start the appendices on a new page: letter headings from A and reference them as
// "Appendix A", and number figures and tables afresh as A1, A2, ...
// applied to the rest of the document with `#show: ali.appendix`
#let appendix(body) = {
  clearpage()
  counter(heading).update(0)
  counter(figure.where(kind: image)).update(0)
  counter(figure.where(kind: table)).update(0)
  set heading(numbering: "A.1", supplement: [Appendix])
  set figure(numbering: n => "A" + str(n))
  body
}
