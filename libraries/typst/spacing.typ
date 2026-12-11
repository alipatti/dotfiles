// the three skips that all vertical spacing is built from, as lengths and,
// like latex's, as commands. the small one is also the gap between lines
#let skip = (small: 0.6em, med: 1em, big: 2em)
#let smallskip = v(skip.small, weak: true)
#let medskip = v(skip.med, weak: true)
#let bigskip = v(skip.big, weak: true)

// the one indent: the text of lists and term lists starts at it, and captions, notes,
// block quotes, the abstract and the contents are set on a measure narrowed by it
#let indent = 2em
