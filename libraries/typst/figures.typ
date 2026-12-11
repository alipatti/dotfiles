#import "numbering.typ": figure-number, in-appendix, section-prefix
#import "separator.typ": separator
#import "spacing.typ": indent, skip

// equivalent of latex's \clearpage: place pending floats, then start a new page
#let clearpage() = {
  place.flush()
  pagebreak(weak: true)
}

// center single-line captions, otherwise justify with a flush-left last line
#let caption(it, number) = {
  let caption = {
    smallcaps[#it.supplement #number]
    it.separator
    it.body
  }
  pad(x: indent, layout(size => {
    if measure(caption).width <= size.width { align(center, caption) } else { align(left, caption) }
  }))
}

// source notes set below a figure or table, inside the figure body
#let figure-notes(body) = block(width: 100%, above: skip.med, inset: (x: indent), {
  set align(left)
  set par(justify: true)
  [_Notes:_ #body]
})

#let style-figures(body) = {
  // tables: one rule under the header
  set table(stroke: (x, y) => (bottom: if y == 0 { 0.5pt } else { 0pt }))

  // figures: a short title above, notes below
  set figure(gap: skip.med, placement: top)
  set figure.caption(position: top)
  // space between floating figures and the body text
  // (the ornament's ink sits 0.2em below the middle of its line)
  set place(clearance: skip.med + skip.small + 0.2em)
  // space around inline figures, which otherwise get only paragraph spacing
  // (theorem-like environments are figures too, and must keep the spacing of their displays)
  show figure.where(kind: image).or(figure.where(kind: table)): set block(spacing: skip.big)
  // a float at the top of a page ends with the separator, which sets it apart from the text.
  // the mark has to sit inside the float, so the float is rebuilt around the figure's parts
  let float(it) = if it.placement != top {
    it
  } else {
    place(top, float: true, scope: it.scope, block(width: 100%, {
      set align(center)
      caption(it.caption, figure-number(it))
      v(it.gap, weak: true)
      it.body
      v(skip.med + skip.small, weak: true)
      separator()
    }))
  }
  show figure.where(kind: image).or(figure.where(kind: table)): float
  // a caption only knows its kind, and the figure around it has stepped the counter already
  show figure.caption: it => caption(it, context {
    if in-appendix(here()) { section-prefix(here()) }
    str(counter(figure.where(kind: it.kind)).get().first())
  })

  // reference figures and tables by their own numbers
  show ref: it => {
    let el = it.element
    if el == none or el.func() != figure or el.kind not in (image, table) { return it }
    let supplement = if it.supplement == auto { el.supplement } else { it.supplement }
    link(el.location(), [#supplement #figure-number(el)])
  }

  body
}
