#import "@preview/theorion:0.6.0": cosmos, theorion-display-number
#import cosmos.rainbow: show-theorion

#let style-theorems(body) = {
  show: show-theorion

  // reference theorem-like environments as "<title> (<number>)",
  // e.g. "Berge (1.2.4)", falling back to theorion's default when untitled
  show ref: it => {
    let el = it.element
    if el != none and el.func() == figure and type(el.kind) == str and it.supplement == auto {
      let title = el.caption.body
      if title != none and title != [] and title != [#""] {
        context link(el.location(), [#title (#theorion-display-number(el))])
      } else {
        it
      }
    } else {
      it
    }
  }

  body
}
