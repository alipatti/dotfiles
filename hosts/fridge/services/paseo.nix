{ self, config, ... }:

{
  imports = [ self.inputs.paseo.nixosModules.paseo ];

  fridge.expose.paseo = config.services.paseo.port;

  services.paseo = {
    enable = true;
    # as me, so agents use ~/.claude, ~/.codex and my PATH
    user = "ali";
    group = "users";
    hostnames = [ "paseo.fridge.alipatti.com" ];
    relay.enable = false;
    environment.PASEO_WEB_UI_ENABLED = "true";
    # replaces ~/.paseo/config.json on each start. see config/paseo.nix
    inherit (config.home-manager.users.ali.paseo) settings;
  };
}
