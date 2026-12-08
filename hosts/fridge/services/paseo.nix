# set a password once with `paseo daemon set-password`; until then anyone on
# the tailnet can drive agents here
{ pkgs, ... }:

let
  port = 6767;
in
{
  fridge.expose.paseo = port;

  # run the user service without a login session
  users.users.ali.linger = true;

  home-manager.users.ali = {
    home.packages = [ pkgs.paseo ];

    # a user service, so agents use ~/.claude and ~/.codex
    systemd.user.services.paseo = {
      Unit.Description = "paseo daemon";
      Service = {
        ExecStart = "${pkgs.paseo}/bin/paseo-server --no-relay";
        Environment = [
          "PASEO_LISTEN=127.0.0.1:${toString port}"
          "PASEO_HOSTNAMES=paseo.fridge.alipatti.com"
          "PASEO_WEB_UI_ENABLED=true"
          # claude, codex and git for the agents
          "PATH=/etc/profiles/per-user/ali/bin:/run/current-system/sw/bin"
        ];
        Restart = "on-failure";
        RestartSec = 5;
      };
      Install.WantedBy = [ "default.target" ];
    };
  };
}
