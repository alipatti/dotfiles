#import "numbering.typ": figure-number, in-appendix, section-prefix
#import "separator.typ": separator
#import "spacing.typ": indent, skip

// latex's \clearpage
#let clearpage() = {
  place.flush()
  pagebreak(weak: true)
}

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

// goes last inside the figure's body
#let figure-notes(body) = block(width: 100%, above: skip.med, inset: (x: indent), {
  set align(left)
  set par(justify: true)
  [_Notes:_ #body]
})

#let style-figures(body) = {
  set table(stroke: (x, y) => (bottom: if y == 0 { 0.5pt } else { 0pt }))

  set figure(gap: skip.med, placement: top)
  set figure.caption(position: top)
  // the ornament's ink sits 0.2em below the middle of its line
  set place(clearance: skip.med + skip.small + 0.2em)
  // theorem environments are figures too, so select the two kinds
  show figure.where(kind: image).or(figure.where(kind: table)): set block(spacing: skip.big)
  // the separator has to sit inside the float, so rebuild the float from the figure's parts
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
  // captions outside a float. the figure has stepped the counter already
  show figure.caption: it => caption(it, context {
    if in-appendix(here()) { section-prefix(here()) }
    str(counter(figure.where(kind: it.kind)).get().first())
  })

  show ref: it => {
    let el = it.element
    if el == none or el.func() != figure or el.kind not in (image, table) { return it }
    let supplement = if it.supplement == auto { el.supplement } else { it.supplement }
    link(el.location(), [#supplement #figure-number(el)])
  }

  body
}
