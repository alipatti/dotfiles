#import "nested-delims.typ": nested-delims
#import "numbering.typ": section-prefix
#import "relation-spacing.typ": relation-spacing

#let style-math(body) = {
  show math.equation: set text(font: "New Computer Modern Math")
  set math.equation(numbering: "(1)")

  // grow nested delimiters by depth
  show: nested-delims

  // extra space around relations in display math
  show: relation-spacing

  // convergence arrows (see macros.typ) carry their mode on top in displays
  show math.equation.where(block: true): it => {
    show <template:convergence>: arrow => math.class("relation", math.attach(math.stretch(sym.arrow.r), t: arrow.b))
    it
  }

  // reference equations as "(1)" alone; a supplement, as in `@eq:x[Equation]`,
  // is tied to the number
  show ref: it => {
    let el = it.element
    if el == none or el.func() != math.equation { return it }
    let loc = el.location()
    let supplement = if it.supplement != auto [#it.supplement~]
    // only an appendix numbers its equations with a function, which adds the letter
    let prefix = if type(el.numbering) == function { section-prefix(loc) }
    link(loc, context [#supplement\(#prefix#counter(math.equation).at(loc).first())])
  }

  body
}
