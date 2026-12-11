#let ornament = $diamond.stroked.small$

#let separator(ornament: ornament) = block(width: 45%, {
  let rule = box(width: 1fr, baseline: -0.25em, line(length: 100%, stroke: 0.4pt))
  rule + h(1em) + ornament + h(1em) + rule
})
