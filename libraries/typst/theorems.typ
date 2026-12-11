#import "@preview/theorion:0.6.0": make-frame, proof as theorion-proof, theorion-display-number, theorion-i18n-map
#import "frames.typ": frame, frame-spacing
#import "numbering.typ": section-prefix

// theorion's render interface. a remark is unframed and takes an italic label
#let render(prefix: none, title: "", full-title: auto, remark: false, body) = {
  let name = if title not in ("", [], auto, none) [ (#title)]
  let label = if remark { emph[#prefix#name.] } else [#smallcaps(prefix)#name.]
  // a weak gap is the same whether or not the source breaks the line before the body
  let content = label + h(0.5em, weak: true) + body
  if remark { block(width: 100%, spacing: frame-spacing, content) } else { frame(content) }
}

// all environments share one sequence per numbered top-level section: each drops
// a marker, and its number counts the markers since that section's heading
#let item-count(loc) = {
  let sections = query(heading.where(level: 1).before(loc)).filter(el => el.numbering != none)
  let items = selector(<template:item>).before(loc)
  if sections.len() > 0 { items = items.after(sections.last().location()) }
  query(items).len()
}
// the part of theorion's counter interface that `make-frame` uses
#let item-counter = (
  step: () => [#metadata(none)<template:item>],
  update: _ => none,
  at: loc => (item-count(loc),),
)

// theorion's (counter, unnumbered variant, environment, show rule)
#let environment(id, ..args) = make-frame(
  id,
  theorion-i18n-map.at(id),
  counter: item-counter,
  numbering: loc => n => section-prefix(loc) + str(n),
  render: render.with(..args),
)
#let environments = (
  (
    "theorem",
    "lemma",
    "corollary",
    "proposition",
    "conjecture",
    "definition",
    "axiom",
    "postulate",
    "assumption",
    "property",
    "exercise",
    "problem",
  ).map(id => (id, environment(id)))
    + ("remark", "note", "example").map(id => (id, environment(id, remark: true)))
).to-dict()

#let (
  theorem,
  lemma,
  corollary,
  proposition,
  conjecture,
  definition,
  axiom,
  postulate,
  assumption,
  property,
  exercise,
  problem,
  remark,
  note,
  example,
) = environments.pairs().map(((id, parts)) => (id, parts.at(2))).to-dict()

#let qed = text(size: 0.8em, sym.square.stroked)
// theorion sets the end mark of a proof that ends in a display alone on a line below,
// so place it in the space under the display instead
#let proof(..args, body) = {
  let parts = if body.has("children") { body.children } else { (body,) }
  while parts.len() > 0 and parts.last() in ([ ], parbreak()) { let _ = parts.pop() }
  let last = parts.at(-1, default: none)
  if last != none and last.func() == math.equation and last.block {
    let mark = place(bottom + right, dy: 0.9em, math.equation(qed))
    theorion-proof(..args, qed: none, parts.slice(0, -1).join() + block(width: 100%, last + mark))
  } else {
    theorion-proof(..args, qed: qed, body)
  }
}

#let style-theorems(body) = {
  show: body => environments.values().fold(body, (body, parts) => (parts.at(3))(body))

  // reference a titled environment as "Theorem 1.2 (Berge)"
  show ref: it => {
    let el = it.element
    if el == none or el.func() != figure or el.kind not in environments.keys() or it.supplement != auto { return it }
    let title = el.caption.body
    if title == none or title == [] or title == [#""] { return it }
    context link(el.location(), [#el.supplement #theorion-display-number(el) (#title)])
  }

  body
}
