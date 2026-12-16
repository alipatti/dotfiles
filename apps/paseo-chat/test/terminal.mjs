import { setKittyProtocolActive } from "@earendil-works/pi-tui"

export function mockTerminal(t, terminal) {
  let input
  t.mock.method(terminal, "start", handler => { input = handler })
  for (const method of ["stop", "hideCursor", "showCursor"]) t.mock.method(terminal, method, () => {})
  const write = t.mock.method(terminal, "write", () => {})
  setKittyProtocolActive(true)
  return { press: data => input(data), write }
}
