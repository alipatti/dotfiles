// the number of the top-level section around a location, as a prefix:
// "2." or, in an appendix, "B."
#let section-prefix(loc) = {
  let sections = query(heading.where(level: 1).before(loc))
  if sections.len() == 0 or sections.last().numbering == none { return "" }
  numbering(sections.last().numbering, counter(heading).at(loc).first()) + "."
}

// whether a location lies in the appendices, which leave a marker where they start
#let appendix-start = [#metadata(none)<template:appendix>]
#let in-appendix(loc) = query(selector(<template:appendix>).before(loc)).len() > 0

// figures and tables each have a sequence of their own: "Table 2" in the main text,
// and "Table A.1" in an appendix, where the count restarts with each letter
#let figure-number(el) = context {
  let loc = el.location()
  if in-appendix(loc) { section-prefix(loc) }
  str(counter(figure.where(kind: el.kind)).at(loc).first())
}
