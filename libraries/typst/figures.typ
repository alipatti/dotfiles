// equivalent of latex's \clearpage: place pending floats, then start a new page
#let clearpage() = {
  place.flush()
  pagebreak(weak: true)
}

#let style-figures(body) = {
  // tables
  set table(stroke: (x, y) => (
    left: if x > 0 { 0.5pt } else { 0pt },
    bottom: if y == 0 { 0.5pt } else { 0pt },
  ))

  // figures
  set figure(gap: 2em, placement: top)
  // space between floating figures and the body text (default 1.5em)
  set place(clearance: 2.5em)
  // space around inline figures, which otherwise get only paragraph spacing
  show figure: set block(spacing: 2em)
  // number images and tables in one sequence (figure 1, table 2, ...)
  // by stepping the other kind's counter alongside each figure
  show figure.where(kind: image): it => counter(figure.where(kind: table)).step() + it
  show figure.where(kind: table): it => counter(figure.where(kind: image)).step() + it
  // inset captions by 1em per side; center single-line captions,
  // otherwise justify with a flush-left last line
  show figure.caption: it => {
    let caption = {
      smallcaps[#it.supplement #context it.counter.display(it.numbering)]
      it.separator
      it.body
    }
    pad(x: 1em, layout(size => {
      if measure(caption).width <= size.width { align(center, caption) } else { align(left, caption) }
    }))
  }

  body
}
