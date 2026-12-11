#import "separator.typ": separator
#import "spacing.typ": indent, medskip, skip

// the space between the title's separator and what follows it
#let title-below = skip.big + skip.small

// the title in small caps, then author, date and description from the document's metadata,
// centered and closed by the separator
#let title-block(body, size) = {
  // spacing inside the block is in ems of the title's size
  set text(size: size, weight: "regular")
  align(center, {
    // a title that wraps is neither stretched nor hyphenated
    set par(justify: false)
    set text(hyphenate: false)
    smallcaps(body)
    parbreak()
    // back to the size of the body
    set text(size: 10pt)
    let parts = (context document.author.join(", ", last: " and "),)
    parts.push(context if type(document.date) == datetime { document.date.display("[month repr:long] [day], [year]") })
    parts.push(context document.description)
    parts.join(parbreak())
    // the rule sits 0.2em nearer the top of its line than the bottom,
    // so this leaves the same space on both sides of it
    v(title-below - 0.2em, weak: true)
    separator()
    v(title-below, weak: true)
  })
}

// an abstract on the narrowed measure, under a label set like a caption's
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
  // the title sets its own size, which the block needs in order to return to the body's
  show title: it => context {
    title-block(if it.body == auto { document.title } else { it.body }, text.size)
    if title-page {
      // back to the body's text, which the title's own styling would otherwise reach
      set text(size: 10pt, weight: "regular")
      outline()
      pagebreak(weak: true)
    }
  }

  body
}
