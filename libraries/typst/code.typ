#import "frames.typ": frame

#let style-code(body) = {
  // the text face's own monospace, without colour
  set raw(theme: none)
  show raw: set text(font: "New Computer Modern Mono", size: 1.1em)
  // blocks in the same frame as theorems
  show raw.where(block: true): set par(justify: false)
  show raw.where(block: true): frame

  body
}
