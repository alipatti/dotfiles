#import "spacing.typ": skip

#let frame-styles = (
  hairline: (stroke: (left: 0.5pt), inset: (left: 1em, y: 0.15em)),
  gray: (fill: luma(95%), inset: (x: 0.9em, y: 0.8em)),
)
#let frame-spacing = skip.med + skip.small

// a state and not a parameter: the theorem environments are built when the package
// loads and documents call `frame` directly, so neither can take the kind's option
#let frame-style = state("frame-style", "hairline")

#let frame(body) = context block(
  width: 100%,
  spacing: frame-spacing,
  ..frame-styles.at(frame-style.get()),
  body,
)

#let style-frames(style: "hairline", body) = {
  assert(style in frame-styles, message: "frames: expected one of " + repr(frame-styles.keys()))
  frame-style.update(style)
  body
}
