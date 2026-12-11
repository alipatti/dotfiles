#import "nested-delims.typ": nested-delims
#import "relation-spacing.typ": relation-spacing

#let style-math(body) = {
  show math.equation: set text(font: "New Computer Modern Math")
  set math.equation(numbering: "(1)")

  // grow nested delimiters by depth
  show: nested-delims

  // extra space around relations in display math
  show: relation-spacing

  body
}
