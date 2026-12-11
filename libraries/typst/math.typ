#import "nested-delims.typ": nested-delims
#import "numbering.typ": section-prefix
#import "relation-spacing.typ": relation-spacing

#let style-math(body) = {
  show math.equation: set text(font: "New Computer Modern Math")
  set math.equation(numbering: "(1)")

  show: nested-delims
  show: relation-spacing

  // convergence arrows (see macros.typ) carry their mode on top in displays
  show math.equation.where(block: true): it => {
    show <template:convergence>: arrow => math.class("relation", math.attach(math.stretch(sym.arrow.r), t: arrow.b))
    it
  }

  // reference equations as "(1)", or "Equation (1)" for `@eq:x[Equation]`
  show ref: it => {
    let el = it.element
    if el == none or el.func() != math.equation { return it }
    let loc = el.location()
    let supplement = if it.supplement != auto [#it.supplement~]
    // only `appendix` numbers equations with a function
    let prefix = if type(el.numbering) == function { section-prefix(loc) }
    link(loc, context [#supplement\(#prefix#counter(math.equation).at(loc).first())])
  }

  body
}
