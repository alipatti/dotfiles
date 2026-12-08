# pair each browser once with `t3 pair`
{ self, pkgs, ... }:

let
  port = 3773;
  # TODO: remove once https://github.com/NixOS/nixpkgs/pull/589125 merges
  t3code = pkgs.callPackage "${self.inputs.nixpkgs-t3code}/pkgs/by-name/t3/t3code/package.nix" {
    enableClaude = true; # same pkgs.claude-code as the shell, so the same ~/.claude login
  };
in
{
  fridge.expose.ai = port;

  # run the user service without a login session
  users.users.ali.linger = true;

  home-manager.users.ali = {
    programs.t3code = {
      enable = true;
      package = t3code;
      server = {
        enable = true;
        extraArgs = [
          "--host"
          "127.0.0.1"
          "--port"
          (toString port)
        ];
      };
      userSettings = {
        defaultRuntimeMode = "auto";
        defaultTheme = "plain";
      };
      themes.plain = {
        name = "Plain";
        appearance = "dark";
        # libraries/web/theme.css, dark
        canvas = "#1e1e1e";
        accent = "#0a84ff";
        css = builtins.readFile ./t3code.css;
      };
    };

    systemd.user.services.t3code.Service.Environment = [
      "T3CODE_TELEMETRY_ENABLED=false"
      "DO_NOT_TRACK=1"
      "T3CODE_OTEL_SDK_DISABLED=true"
    ];
  };
}
