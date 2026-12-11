#import "spacing.typ": indent

#let marker-gap = 0.5em

// a list's marker, set flush right so that the text starts at the indent
#let hang(marker) = box(width: indent - marker-gap, align(right, marker))

#let style-lists(body) = {
  set list(
    indent: 0em,
    body-indent: marker-gap,
    marker: (context hang(box(circle(radius: 0.14em, fill: text.fill), baseline: -0.16em)), hang[--]),
  )
  set enum(
    indent: 0em,
    body-indent: marker-gap,
    full: true,
    numbering: (..n) => hang(numbering(if n.pos().len() == 1 { "1." } else { "(a)" }, n.pos().last())),
  )
  // term lists as hanging paragraphs, "_term_. description". padding with a negative
  // first-line indent because `par(hanging-indent: ..)` drops displays and other
  // blocks in the description
  show terms: it => context {
    let spacing = if it.spacing != auto { it.spacing } else if it.tight { par.leading } else { par.spacing }
    set par(spacing: spacing)
    // full width, since a display centers on the width of the text otherwise
    block(width: 100%, inset: (left: indent / 2), it.children.map(item => pad(left: indent / 2)[#h(-indent / 2)#emph(item.term). #item.description]).join())
  }

  body
}
