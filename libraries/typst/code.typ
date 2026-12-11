#import "frames.typ": frame

#let style-code(body) = {
  set raw(theme: none)
  show raw: set text(font: "New Computer Modern Mono", size: 1.1em)
  show raw.where(block: true): set par(justify: false)
  show raw.where(block: true): frame

  body
}
