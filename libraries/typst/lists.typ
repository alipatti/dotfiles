#import "spacing.typ": indent

// a list's marker, set flush right in the space before its text
#let hang(marker) = box(width: indent - 0.5em, align(right, marker))

#let style-lists(body) = {
  // the text of a list starts at the indent, whatever the width of its marker
  set list(
    indent: 0em,
    body-indent: 0.5em,
    // a dash under a bullet
    marker: (context hang(box(circle(radius: 0.1em, fill: text.fill), baseline: -0.2em)), hang[--]),
  )
  // letters under numbers
  set enum(
    indent: 0em,
    body-indent: 0.5em,
    full: true,
    numbering: (..n) => hang(numbering(if n.pos().len() == 1 { "1." } else { "(a)" }, n.pos().last())),
  )
  // term lists as hanging paragraphs: "_term_. description" starting at half the indent,
  // with wrapped lines at the full indent
  // (padding with a negative first-line indent rather than `par(hanging-indent: ..)`,
  // which drops display math and other blocks in the description)
  show terms: it => context {
    let spacing = if it.spacing != auto { it.spacing } else if it.tight { par.leading } else { par.spacing }
    set par(spacing: spacing)
    block(inset: (left: indent / 2), it.children.map(item => pad(left: indent / 2)[#h(-indent / 2)#emph(item.term). #item.description]).join())
  }

  body
}
