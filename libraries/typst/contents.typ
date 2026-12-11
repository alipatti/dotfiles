#import "spacing.typ": indent, skip

// the contents on the narrowed measure: one row per heading, a little air above each
// section, and the page numbers at the right edge, led to by dots for sections only
#let contents(entries, title: none) = context {
  title
  let rows = entries
    .enumerate()
    .map(((i, el)) => {
      let loc = el.location()
      let prefix = if el.numbering != none { numbering(el.numbering, ..counter(heading).at(loc)) }
      // subsections start under the title of their section
      let title = pad(left: (el.level - 1) * 1.4em, grid(
        columns: (0.4em + el.level * 1em, auto),
        prefix, el.body,
      ))
      let page = numbering(if loc.page-numbering() == none { "1" } else { loc.page-numbering() }, ..counter(page).at(loc))
      let leaders = if el.level == 1 { repeat(gap: 0.45em)[.] }
      grid.cell(
        inset: (top: if el.level == 1 and i > 0 { skip.small } else { 0em }),
        link(loc, grid(
          columns: (auto, 1fr, auto),
          align: bottom,
          title, box(width: 1fr, inset: (x: 0.6em), leaders), page,
        )),
      )
    })
  block(width: 100%, inset: (x: indent), grid(row-gutter: skip.small, ..rows))
}

#let style-contents(body) = {
  // sections and subsections only
  set outline(depth: 2)
  show outline: it => {
    if it.target != selector(heading) { return it }
    let entries = query(heading.where(outlined: true)).filter(el => it.depth == none or el.level <= it.depth)
    contents(entries, title: heading(outlined: false, numbering: none, if it.title == auto [Contents] else { it.title }))
  }

  body
}
