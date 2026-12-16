# per-user config for hpc clusters without root. the flake builds one
# home-manager config per entry in `clusters`, each with `module`

{
  # cluster name = my home directory there (the username is its last part).
  # ./setup picks the entry from the hostname with trailing digits dropped
  # (adroit5 -> adroit), or from its argument (./setup cannon)
  clusters = rec {
    adroit = "/home/ap1741";
    cannon = "/n/home13/alipatti";
    # cannon login nodes (login.rc.fas.harvard.edu picks one of these)
    boslogin = cannon;
    holylogin = cannon;
  };

  module =
    { pkgs, self, ... }:
    {
      imports = [ ./server.nix ];

      nixpkgs.config.allowUnfree = true;
      nixpkgs.overlays = [ (import ../apps) ];

      # xdg paths, locale and terminfo for non-nixos distro
      targets.genericLinux.enable = true;
      # gpu uses module/pip cuda, not nix
      targets.genericLinux.gpu.enable = false;

      nix.package = pkgs.nix;
      nix.settings.experimental-features = [
        "nix-command"
        "flakes"
      ];
      # keeps nixpkgs from being garbage collected between runs of ./setup
      nix.registry.nixpkgs.flake = self.inputs.nixpkgs;
    };
}
