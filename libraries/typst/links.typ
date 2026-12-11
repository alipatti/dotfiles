#let link-color = rgb("#1f4e9c")

#let style-links(body) = {
  // colour external links and citations, and leave references within the document black
  show link: it => {
    set text(fill: link-color) if type(it.dest) == str
    it
  }
  show cite: set text(fill: link-color)

  set bibliography(style: "chicago-author-date", title: [References])

  body
}
