#import "spacing.typ": indent, skip

#let body-size = 10pt

#let style-text(body) = {
  set text(font: "New Computer Modern", size: body-size, lang: "en")

  set page(paper: "us-letter", margin: (x: 1.5in, top: 1.25in, bottom: 1.5in), numbering: "1")
  set par(justify: true, leading: skip.small, first-line-indent: 0em, spacing: skip.med)
  // discourage a paragraph from ending on a line with only a word or two
  set text(costs: (runt: 200%))

  show quote.where(block: true): set pad(x: indent)
  show quote.where(block: true): set block(spacing: skip.med)

  body
}
