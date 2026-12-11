#import "separator.typ": separator
#import "spacing.typ": indent, medskip, skip
#import "text.typ": body-size

#let title-below = skip.big + skip.small

// the title, then author, date, and description from the document's metadata.
// called inside the title's own styling, so ems are the title's
#let title-block(body) = align(center, {
  set par(justify: false)
  set text(weight: "regular", hyphenate: false)
  smallcaps(body)
  parbreak()
  set text(size: body-size)
  let parts = (context document.author.join(", ", last: " and "),)
  parts.push(context if type(document.date) == datetime { document.date.display("[month repr:long] [day], [year]") })
  parts.push(context document.description)
  parts.join(parbreak())
  // the rule sits 0.2em nearer the top of its line than the bottom
  v(title-below - 0.2em, weak: true)
  separator()
  v(title-below, weak: true)
})

#let abstract(body) = block(width: 100%, above: title-below, below: skip.big, inset: (x: indent), {
  align(center, smallcaps[Abstract])
  medskip
  body
})

#let style-title(
  // put the contents under the title and give the two a page of their own
  title-page: false,
  body,
) = {
  show title: it => {
    title-block(if it.body == auto { context document.title } else { it.body })
    if title-page {
      // the title's styling would otherwise reach the contents
      set text(size: body-size, weight: "regular")
      outline()
      pagebreak(weak: true)
    }
  }

  body
}
