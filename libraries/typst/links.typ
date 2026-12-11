#let link-color = rgb("#1f4e9c")

#let tcite(key, ..args) = cite(key, form: "prose", ..args)

#let style-links(body) = {
  // references within the document stay black
  show link: it => {
    set text(fill: link-color) if type(it.dest) == str
    it
  }
  show cite: set text(fill: link-color)

  set bibliography(style: "chicago-author-date", title: [References])

  body
}
