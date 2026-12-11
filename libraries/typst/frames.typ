#import "spacing.typ": skip

#let frame-styles = (
  hairline: (stroke: (left: 0.5pt), inset: (left: 1em, y: 0.15em)),
  gray: (fill: luma(95%), inset: (x: 0.9em, y: 0.8em)),
)

// the style is a state and not a parameter because the theorem environments are built
// when the package loads, and documents call `frame` directly, so neither can be
// handed the template's option
#let frame-style = state("frame-style", "hairline")

// theorem-like environments and code blocks are set apart from the text in one way
#let frame(body) = context block(
  width: 100%,
  above: skip.med + skip.small,
  below: skip.med + skip.small,
  ..frame-styles.at(frame-style.get()),
  body,
)

#let style-frames(style: "hairline", body) = {
  frame-style.update(style)
  body
}
