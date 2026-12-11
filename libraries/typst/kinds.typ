#import "text.typ": style-text
#import "links.typ": style-links
#import "lists.typ": style-lists
#import "frames.typ": style-frames
#import "code.typ": style-code
#import "math.typ": style-math
#import "headings.typ": style-headings
#import "title.typ": style-title
#import "contents.typ": style-contents
#import "figures.typ": style-figures
#import "theorems.typ": style-theorems

// the styling every kind shares, with what kinds differ in as options
#let base(
  // a key of `frame-styles`
  frames: "hairline",
  // put the contents under the title and give the two a page of their own
  title-page: false,
  // anything `page` takes as its margin
  margin: 1in,
  // a key of `heading-styles`
  headings: "small-caps",
  body,
) = {
  show: style-theorems
  show: style-text.with(margin: margin)
  show: style-links
  show: style-lists
  show: style-code
  show: style-math
  show: style-headings.with(style: headings)
  show: style-title.with(title-page: title-page)
  show: style-contents
  show: style-figures
  show: style-frames.with(style: frames)

  body
}

#let paper = base
#let notes = base.with(frames: "gray", title-page: true)
