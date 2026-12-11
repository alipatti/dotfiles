#let todo(x) = "TODO: " + x
#let inner(x, y) = $chevron.l #x, #y chevron.r$
#let to = $arrow.r$
#let of = $med circle.small med$
#let toto = $arrows.rr$
#let End = $op("End")$
#let poly = $op("poly")$
#let var = $op("var")$
#let cov = $op("cov")$
#let st = $op("s.t.")$
// "evaluated at" bar, shrunk so it doesn't overshoot fractions
#let at(body, cond, size: 80%) = $lr(#body |, size: #size)_(#cond)$

// probability and convergence
#let pto = $stretch(arrow.r)^p$
#let dto = $stretch(arrow.r)^d$
#let asto = $stretch(arrow.r)^"a.s."$
#let qmto = $stretch(arrow.r)^2$
#let iid = $attach(~, t: "i.i.d.")$
#let ind = $bb(1)$
#let supp = $op("supp")$
#let argmax = $op("arg" thin "max", limits: #true)$

#let tcite(key, ..args) = cite(key, form: "prose", ..args)
