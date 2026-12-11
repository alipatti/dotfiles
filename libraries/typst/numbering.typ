// the number of the top-level section around a location as a prefix: "2." or "B."
#let section-prefix(loc) = {
  let sections = query(heading.where(level: 1).before(loc))
  if sections.len() == 0 or sections.last().numbering == none { return "" }
  numbering(sections.last().numbering, counter(heading).at(loc).first()) + "."
}

#let appendix-start = [#metadata(none)<template:appendix>]
#let in-appendix(loc) = query(selector(<template:appendix>).before(loc)).len() > 0

// "2" in the main text and "A.1" in an appendix, where `appendix` restarts the count
#let figure-number(el) = context {
  let loc = el.location()
  if in-appendix(loc) { section-prefix(loc) }
  str(counter(figure.where(kind: el.kind)).at(loc).first())
}
