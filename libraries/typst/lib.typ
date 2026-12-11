// theorems (re-exported: theorem, definition, corollary, proof, ...)
#import "theorems.typ": *

// figures and diagrams (re-exported)
#import "@preview/subpar:0.2.2"
#import "@preview/cetz:0.4.2": canvas, draw
#import "@preview/fletcher:0.5.8" as fletcher: diagram, edge, node

// macros
#import "macros.typ": *

// tables from csv data
#import "format.typ": format-num
#import "tables.typ": make-table

// single values from csv data
#import "data.typ": find-row, format-cell

// building blocks for documents
#import "spacing.typ": bigskip, indent, medskip, skip, smallskip
#import "separator.typ": ornament, separator

// styling, one show rule per file
#import "text.typ": style-text
#import "links.typ": style-links
#import "lists.typ": hang, style-lists
#import "frames.typ": frame, style-frames
#import "code.typ": style-code
#import "math.typ": nested-delims, relation-spacing, style-math
#import "headings.typ": after-runin, appendix, style-headings
#import "title.typ": abstract, style-title
#import "contents.typ": style-contents
#import "figures.typ": clearpage, figure-notes, style-figures

// the styling shared by every kind of document. the options are what the kinds differ in.
// to turn a feature off, drop its rule
#let template(
  // how theorem-like blocks and code blocks are set apart: "hairline" or "gray"
  frames: "hairline",
  // put the contents under the title and give the two a page of their own
  title-page: false,
  body,
) = {
  show: style-theorems
  show: style-text
  show: style-links
  show: style-lists
  show: style-code
  show: style-math
  show: style-headings
  show: style-title.with(title-page: title-page)
  show: style-contents
  show: style-figures
  show: style-frames.with(style: frames)

  body
}

// the kinds of document: use one with `#show: ali.paper`
#let paper = template
#let notes = template.with(frames: "gray", title-page: true)
