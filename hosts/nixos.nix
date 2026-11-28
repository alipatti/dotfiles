# imported by every nixos host

{ self, ... }:

{
  imports = [
    ./shared.nix
    self.inputs.home-manager.nixosModules.home-manager
  ];

  nix = {
    # nixos-rebuild enables flakes for itself only; nix run and direnv need this
    settings.experimental-features = [
      "nix-command"
      "flakes"
    ];
    gc.automatic = true;
    gc.options = "--delete-older-than 30d";
    optimise.automatic = true;
  };

  # resolve .local (mdns) names
  services.avahi = {
    enable = true;
    nssmdns4 = true;
  };

  # log in once with `sudo tailscale up`
  services.tailscale.enable = true;

  time.timeZone = "America/New_York";
  i18n.defaultLocale = "en_US.UTF-8";

  users.users.ali = {
    isNormalUser = true;
    extraGroups = [ "wheel" ]; # allow sudo
  };
}
