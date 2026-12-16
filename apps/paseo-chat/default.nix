{
  config,
  pkgs,
  lib,
  ...
}:
let
  kitten = "${./paseo.py}";
in
lib.mkIf config.programs.kitty.enable {
  home.packages = [ pkgs.paseo-chat ];

  # capture the native scroll offset before an expansion key reaches paseo.
  programs.kitty.extraConfig = ''
    watcher ${kitten}
    map --when-focus-on var:paseo_chat ctrl+o kitten ${kitten} calls
    map --when-focus-on var:paseo_chat ctrl+shift+o kitten ${kitten} output
    map --when-focus-on var:paseo_chat ctrl+s kitten ${kitten} agents
  '';
}
