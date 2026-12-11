// theorems (re-exported: theorem, definition, corollary, proof, ...)
#import "@preview/theorion:0.6.0": *
#import cosmos.rainbow: *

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

// styling, one show rule per file
#import "theorems.typ": style-theorems
#import "text.typ": style-text
#import "math.typ": nested-delims, relation-spacing, style-math
#import "headings.typ": after-runin, appendix, style-headings
#import "title.typ": style-title
#import "figures.typ": clearpage, style-figures

#let template(body) = {
  show: style-theorems
  show: style-text
  show: style-math
  show: style-headings
  show: style-title
  show: style-figures

  body
}
