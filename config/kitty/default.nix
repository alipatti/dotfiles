# on macos the app bundle ends up in ~/Applications/Home Manager Apps.
# docs: https://sw.kovidgoyal.net/kitty/conf/

{ pkgs, lib, ... }:
let
  isDarwin = pkgs.stdenv.hostPlatform.isDarwin;
  split = "${./split.py}";
  paseo = "${./paseo.py}";
in
{
  # loaded by tab_bar_style = "custom"
  xdg.configFile."kitty/tab_bar.py".source = ./tab_bar.py;

  # options for `kitten ssh`. docs: https://sw.kovidgoyal.net/kitty/kittens/ssh/
  xdg.configFile."kitty/ssh.conf".text = ''
    # lets remote programs (e.g. apps/viewer) use `kitten @` through
    # listen_on. with allow_remote_control = socket-only, this gives anything
    # on the remote host full control of kitty, so it's only for these hosts,
    # matched against the name given to kitten ssh
    # needs kitten ssh's own ControlMaster (share_connections, on by default),
    # which overrides the one in ../ssh.nix. its socket is at
    # /tmp/kssh-rdir-$UID/kssh-$KITTY_PID-%C on macos
    hostname fridge
    forward_remote_control yes
  '';

  programs.kitty = {
    enable = true;

    font = {
      package = pkgs.nerd-fonts.cousine;
      name = "Cousine Nerd Font Mono";
      size = 14;
    };
    themeFile = "Catppuccin-Frappe";

    # fish sources the integration itself; the title comes from fish_title
    shellIntegration.mode = "no-title";

    settings = {
      # tab bar
      tab_bar_min_tabs = 1;
      tab_bar_margin_width = 5;
      tab_bar_margin_height = "15 10";
      # pills drawn by ./tab_bar.py from the title fish_title sets
      tab_bar_style = "custom";
      active_tab_font_style = "bold";
      tab_bar_background = "none";

      # the default shape, so it also applies over ssh where kitty's shell
      # integration isn't loaded
      cursor_shape = "beam";

      # dim inactive windows
      inactive_text_alpha = 0.45;

      # window
      window_padding_width = "0 15";
      remember_window_size = false;
      initial_window_width = "120c";
      initial_window_height = "40c";

      # goto_layout only matches names listed here, so the bias has to be set here
      enabled_layouts = "tall:bias=60,fat:bias=60,stack";

      # reflows tall/fat on resize, via on_resize in the split script
      watcher = split;

      # remote control
      allow_remote_control = "socket-only";
      listen_on = "unix:/tmp/kitty-{kitty_pid}";
    }
    // lib.optionalAttrs isDarwin {
      # kitty starts from launchd with a bare PATH. programs it runs directly,
      # without a shell in between (e.g. the split script's python3 and
      # kitten), would otherwise miss the nix profile paths that fish sets up
      env = "read_from_shell=PATH";

      macos_quit_when_last_window_closed = true;
      macos_show_window_title_in = "none";
      macos_titlebar_color = "background";
    }
    // lib.optionalAttrs (!isDarwin) {
      hide_window_decorations = true;
    };

    # capture the native scroll offset before an expansion key reaches paseo.
    extraConfig = ''
      watcher ${paseo}
      map --when-focus-on var:paseo_chat ctrl+o kitten ${paseo} calls
      map --when-focus-on var:paseo_chat ctrl+shift+o kitten ${paseo} output
      map --when-focus-on var:paseo_chat ctrl+s kitten ${paseo} agents
    '';

    keybindings = {
      "ctrl+;" = "toggle_layout stack";
      "ctrl+." = "next_window";
      "ctrl+," = "previous_window";
      "ctrl+'" = "move_window_to_top";

      # undo/redo, translated to keys fish understands
      "cmd+z" = "send_key ctrl+_";
      "cmd+shift+z" = "send_key ctrl+shift+z";

      # splits
      "kitty_mod+enter" = "remote_control_script ${split}";
      "cmd+enter" = "remote_control_script ${split}";
    }
    // lib.optionalAttrs (!isDarwin) {
      "shift+ctrl+]" = "next_tab";
      "shift+ctrl+[" = "prev_tab";
      "ctrl+t" = "new_tab";
    };
  };
}
