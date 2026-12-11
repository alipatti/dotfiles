#import "@preview/theorion:0.6.0": *
#import cosmos.simple: *
#import "frames.typ": frame
#import "numbering.typ": section-prefix
#import "spacing.typ": skip

// a small-caps label and an upright body in a frame
#let theorem-render(prefix: none, title: "", full-title: auto, style: "plain", body) = {
  let name = if title not in ("", [], auto, none) [ (#title)]
  let label = if style == "remark" { emph[#prefix#name.] } else [#smallcaps(prefix)#name.]
  // a fixed gap, whether or not the source breaks the line after the opening bracket
  let content = label + h(0.5em, weak: true) + body
  // remarks stay unframed
  if style == "remark" {
    block(width: 100%, above: skip.med + skip.small, below: skip.med + skip.small, content)
  } else {
    frame(content)
  }
}

// theorem-like environments share one sequence within each top-level section.
// every item drops a marker, and its number counts the markers since the last
// level-1 heading, prefixed with that heading's own number
#let item-count(loc) = {
  // an unnumbered section lends no prefix, so it must not restart the count either
  let sections = query(heading.where(level: 1).before(loc)).filter(el => el.numbering != none)
  let items = selector(<template:item>).before(loc)
  if sections.len() > 0 { items = items.after(sections.last().location()) }
  query(items).len()
}
// the part of theorion's counter interface that its frames use
#let item-counter = (
  step: () => [#metadata(none)<template:item>],
  update: _ => none,
  at: loc => (item-count(loc),),
)

#let plain-frame(id, ..args) = make-frame(
  id,
  theorion-i18n-map.at(id),
  counter: item-counter,
  numbering: loc => n => section-prefix(loc) + str(n),
  render: theorem-render,
  ..args,
)
#let definition-frame = plain-frame.with(render: theorem-render.with(style: "definition"))
#let remark-frame = plain-frame.with(render: theorem-render.with(style: "remark"))
#let (_, theorem-box, theorem, show-theorem) = plain-frame("theorem")
#let (_, lemma-box, lemma, show-lemma) = plain-frame("lemma")
#let (_, corollary-box, corollary, show-corollary) = plain-frame("corollary")
#let (_, proposition-box, proposition, show-proposition) = plain-frame("proposition")
#let (_, definition-box, definition, show-definition) = definition-frame("definition")
#let (_, assumption-box, assumption, show-assumption) = definition-frame("assumption")
#let (_, remark-box, remark, show-remark) = remark-frame("remark")
#let (_, example-box, example, show-example) = remark-frame("example")
#let show-theorion(body) = {
  show: show-theorem
  show: show-lemma
  show: show-corollary
  show: show-proposition
  show: show-definition
  show: show-assumption
  show: show-remark
  show: show-example
  body
}

// the end mark of a proof: an open square about the height of a lowercase letter
#let qed = text(size: 0.8em, sym.square.stroked)
#let theorion-proof = proof.with(qed: qed)
// a proof that ends in a display would leave its end mark alone on a line below.
// the mark goes into the space under the display instead, flush right
#let proof(..args, body) = {
  let parts = if body.has("children") { body.children } else { (body,) }
  while parts.len() > 0 and parts.last() in ([ ], parbreak()) { let _ = parts.pop() }
  let last = parts.at(-1, default: none)
  if last != none and last.func() == math.equation and last.block {
    let mark = place(bottom + right, dy: 0.9em, math.equation(qed))
    theorion-proof(..args, qed: none, parts.slice(0, -1).join() + block(width: 100%, last + mark))
  } else {
    theorion-proof(..args, body)
  }
}

#let style-theorems(body) = {
  show: show-theorion

  // reference theorem-like environments as "<kind> <number> (<title>)",
  // e.g. "Theorem 1.2 (Berge)", or as theorion's "Theorem 1.2" when untitled
  show ref: it => {
    let el = it.element
    if el == none or el.func() != figure or type(el.kind) != str or it.supplement != auto { return it }
    let title = el.caption.body
    if title == none or title == [] or title == [#""] { return it }
    context link(el.location(), [#el.supplement #theorion-display-number(el) (#title)])
  }

  body
}
