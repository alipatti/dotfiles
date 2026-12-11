// all vertical space is built from these. `skip.small` is also the leading
#let skip = (small: 0.6em, med: 1em, big: 2em)
#let smallskip = v(skip.small, weak: true)
#let medskip = v(skip.med, weak: true)
#let bigskip = v(skip.big, weak: true)

// where the text of lists starts, and the inset of quotes, captions, notes,
// the abstract, and the contents
#let indent = 2em
