{ self, pkgs, ... }:
{
  imports = [ ../config ];

  home.packages = with pkgs; [
    firefox
    slack
    spotify
    prismlauncher
    self.inputs.paseo.packages.${stdenv.hostPlatform.system}.desktop # same revision as the daemon
    wl-clipboard # clipboard for the tailscale systray
    gcc # rustup toolchains and uv sdists need a c compiler
  ];

  xdg.mimeApps = {
    enable = true;
    defaultApplications = {
      "text/html" = "firefox.desktop";
      "x-scheme-handler/http" = "firefox.desktop";
      "x-scheme-handler/https" = "firefox.desktop";
    };
  };

  # paseo desktop uses the systemd daemon. it replaces this link when it saves settings
  xdg.configFile."Paseo/desktop-settings.json" = {
    force = true;
    text = builtins.toJSON { settings.daemon.manageBuiltInDaemon = false; };
  };

  services.tailscale-systray.enable = true;

  dconf.settings = {
    "org/gnome/desktop/input-sources".xkb-options = [ "caps:escape" ];
    "org/gnome/shell".enabled-extensions = [ "appindicatorsupport@rgcjonas.gmail.com" ];
  };
}
