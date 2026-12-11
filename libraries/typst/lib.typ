// kinds of document
#import "kinds.typ": notes, paper

// theorems
#import "theorems.typ": (
  assumption,
  axiom,
  conjecture,
  corollary,
  definition,
  example,
  exercise,
  lemma,
  note,
  postulate,
  problem,
  proof,
  property,
  proposition,
  remark,
  theorem,
)

// figures and diagrams
#import "@preview/subpar:0.2.2"
#import "@preview/cetz:0.4.2": canvas, draw
#import "@preview/fletcher:0.5.8" as fletcher: diagram, edge, node
#import "figures.typ": clearpage, figure-notes

// math
#import "macros.typ": *
#import "math.typ": nested-delims, relation-spacing

// tables and single values from csv data
#import "format.typ": format-num
#import "tables.typ": make-table
#import "data.typ": find-row, format-cell

// building blocks
#import "spacing.typ": bigskip, indent, medskip, skip, smallskip
#import "separator.typ": separator
#import "frames.typ": frame
#import "lists.typ": hang
#import "links.typ": tcite
#import "headings.typ": appendix
#import "title.typ": abstract
