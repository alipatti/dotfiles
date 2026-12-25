# everything here runs as root at `darwin-rebuild switch`

{ self, ... }:

{
  imports = [
    ../shared.nix
    self.inputs.home-manager.darwinModules.home-manager
    ./apps.nix
    ./notunes.nix
    ./mounts.nix
    ./defaults.nix
  ];

  nixpkgs.hostPlatform = "aarch64-darwin";
  system.stateVersion = 7;

  home-manager.users.ali.imports = [ ../../home/darwin.nix ];

  # must match the key in flake.nix for `darwin-rebuild --flake ~/.dotfiles`
  networking.hostName = "macbook";
  networking.computerName = "macbook";

  # determinate nix manages the daemon and /etc/nix/nix.conf, not nix-darwin.
  # extra settings go in /etc/nix/nix.custom.conf
  nix.enable = false;

  security.pam.services.sudo_local.touchIdAuth = true;

  # user that defaults apply to
  system.primaryUser = "ali";

  # nix-darwin has to "own" the user to be allowed to set its shell (in
  # ../shared.nix)
  users.knownUsers = [ "ali" ];
  users.users.ali = {
    uid = 501;
    home = "/Users/ali";
  };
}
