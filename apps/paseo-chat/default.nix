{
  config,
  pkgs,
  lib,
  ...
}:
let
  # skip the development-only typescript binaries for every platform.
  lock = lib.importJSON ./package-lock.json;
  package = removeAttrs (lib.importJSON ./package.json) [ "devDependencies" ];
  app = pkgs.importNpmLock.buildNodeModules {
    inherit (pkgs) nodejs;
    inherit package;
    packageLock = lock // {
      packages = lib.filterAttrs (_: dep: !(dep.dev or false)) lock.packages // {
        "" = package;
      };
    };
    derivationArgs.postInstall = ''
      cp ${./.}/*.ts "$out/"
    '';
  };

  chat = pkgs.writeShellApplication {
    name = "chat";
    runtimeInputs = with pkgs; [
      nodejs
      fd
      starship
    ];
    text = ''exec node ${app}/chat.ts "$@"'';
  };

  kitten = pkgs.writeText "paseo.py" ''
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
  '';
in
lib.mkIf config.programs.kitty.enable {
  home.packages = [ chat ];

  # capture the native scroll offset before an expansion key reaches paseo.
  programs.kitty.extraConfig = ''
    watcher ${kitten}
    map --when-focus-on var:paseo_chat ctrl+o kitten ${kitten} calls
    map --when-focus-on var:paseo_chat ctrl+shift+o kitten ${kitten} output
    map --when-focus-on var:paseo_chat ctrl+s kitten ${kitten} agents
  '';
}
