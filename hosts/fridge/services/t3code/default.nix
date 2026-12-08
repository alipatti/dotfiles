# pair each browser once with `t3 pair`
{
  self,
  config,
  lib,
  pkgs,
  ...
}:

let
  port = 3773;
  # TODO: use pkgs.t3code once https://github.com/NixOS/nixpkgs/pull/589125 merges
  src = "${self.inputs.nixpkgs-t3code}/pkgs/by-name/t3/t3code";
  t3code = pkgs.callPackage "${src}/package.nix" {
    enableClaude = true;
    t3code-unwrapped = (pkgs.callPackage "${src}/unwrapped.nix" { }).overrideAttrs (old: {
      patches = old.patches or [ ] ++ [
        # adding a project in safari (in 0.1.15, which needs a newer pnpm than nixpkgs has)
        (pkgs.fetchpatch {
          url = "https://github.com/pingdotgg/t3code/commit/9488ce846b0643160dd9524b10f27f6be5479b28.patch";
          hash = "sha256-1p7Ni8Y6dYAEqAeYTfut5EwlJ5vii5HFCTWF1HXTKo4=";
        })
      ];
    });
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
        defaultModelSelection = {
          instanceId = "claudeAgent";
          model = "claude-fable-5-2";
        };
        githubStarPromptDismissed = true;
        enableProviderUpdateChecks = false;
        defaultTheme = "plain";
        defaultAppearance = "system";
      };
      # css only applies through a theme. surfaces from libraries/web/theme.css,
      # accents are alipatti.com's link colours. t3 derives dark from canvas and
      # accent; light roles left unset would come from the pink t3 chat theme
      themes.plain = {
        name = "Plain";
        appearance = "dark";
        canvas = "#1e1e1e";
        accent = "#78c2e2";
        colors = {
          # dark text on the light accent
          accentForeground = "#273940";
          messageActionForeground = "#273940";
          surface = "#2c2c2e";
          text = "#e8e8ea";
          textMuted = "#98989d";
        };
        variants.light =
          let
            set = color: roles: lib.genAttrs roles (_: color);
          in
          set "#f5f5f7" [
            "canvas"
            "chrome"
            "toolbar"
            "sidebar"
            "terminalBackground"
          ]
          // set "#ffffff" [
            "surface"
            "surfaceRaised"
            "surfaceOverlay"
            "toolbarControl"
            "codeBackground"
            "sidebarRowActive"
            "sidebarRowSelected"
          ]
          // set "#f0f0f0" [
            "secondary"
            "muted"
            "accentSurface"
            "messageSurface"
            "updateSurface"
            "toolbarControlHover"
            "sidebarControlSurface"
            "sidebarRowHover"
          ]
          // set "#dddddf" [
            "border"
            "input"
            "toolbarBorder"
            "sidebarBorder"
            "terminalSelection"
            "terminalScrollbar"
          ]
          // set "#171717" [
            "text"
            "toolbarForeground"
            "toolbarControlForeground"
            "secondaryForeground"
            "accentSurfaceForeground"
            "messageForeground"
            "codeForeground"
            "sidebarForeground"
            "terminalForeground"
          ]
          // set "#737373" [
            "textMuted"
            "mutedForeground"
            "placeholder"
            "secondaryLabel"
            "iconMuted"
            "sidebarMutedForeground"
            "terminalScrollbarHover"
          ]
          // set "#006d9a" [
            "accent"
            "focus"
            "messageAction"
            "messageActionHover"
            "update"
            "updateForeground"
            "terminalCursor"
          ];
        css =
          builtins.replaceStrings
            [ "@hostname@" "@monofont@" ]
            [
              config.networking.hostName
              config.home-manager.users.ali.programs.kitty.font.name
            ]
            (builtins.readFile ./t3code.css);
      };
    };

    systemd.user.services.t3code.Service.Environment = [
      "T3CODE_TELEMETRY_ENABLED=false"
      "DO_NOT_TRACK=1"
      "T3CODE_OTEL_SDK_DISABLED=true"
    ];
  };
}
