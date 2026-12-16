"""Keep the native Kitty viewport in place while Paseo expands tools."""

from __future__ import annotations

from typing import TYPE_CHECKING

from kittens.tui.handler import result_handler

if TYPE_CHECKING:
    from kitty.boss import Boss
    from kitty.window import Window


def main(args: list[str]) -> None:
    pass


@result_handler(no_ui=True)
def handle_result(
    args: list[str],
    answer: None,
    target_window_id: int,
    boss: Boss,
) -> None:
    # read the offset before kitty's normal key handling scrolls to the bottom.
    window = boss.window_id_map[target_window_id]
    window.write_to_child(f"\x1b]paseo;{args[1]};{window.screen.scrolled_by}\x07")


def on_set_user_var(boss: Boss, window: Window, data: dict[str, str | None]) -> None:
    # the marker follows the redraw on the same tty, including over ssh.
    value = data["value"]

    if data["key"] == "paseo_chat" and value and value.isdecimal() and len(value) <= 9:
        window.scroll_fractional_lines(window.screen.scrolled_by - int(value))
