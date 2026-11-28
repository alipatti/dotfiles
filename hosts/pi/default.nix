# build a flashable image with
#   nix build .#nixosConfigurations.pi.config.system.build.sdImage

{
  lib,
  modulesPath,
  pkgs,
  ...
}:

{
  imports = [
    # bootloader, firmware and filesystems, so there is no hardware.nix
    "${modulesPath}/installer/sd-card/sd-image-aarch64.nix"
  ];
  # the sd image profile turns zfs on, which ties every kernel to a zfs build
  boot.supportedFilesystems.zfs = lib.mkForce false;
  # evaluating the flake can exhaust 1 GB of ram
  zramSwap.enable = true;

  nixpkgs.hostPlatform = "aarch64-linux";

  nix = {
    settings.experimental-features = [
      "nix-command"
      "flakes"
    ];
    gc.automatic = true;
    gc.options = "--delete-older-than 30d";
    optimise.automatic = true;
  };

  networking.hostName = "pi";
  # reachable as <hostname>.local
  services.avahi = {
    enable = true;
    nssmdns4 = true;
    publish.enable = true;
    publish.addresses = true;
  };

  # trusted network, so no password for ssh or sudo
  services.openssh = {
    enable = true;
    settings.PermitEmptyPasswords = true;
  };
  security.pam.services.sshd.allowNullPassword = true;
  security.sudo.wheelNeedsPassword = false;

  # log in once with `sudo tailscale up`
  services.tailscale.enable = true;

  time.timeZone = "America/New_York";
  i18n.defaultLocale = "en_US.UTF-8";

  programs.fish = {
    enable = true;
    useBabelfish = true;
  };
  environment.systemPackages = [ pkgs.git ];

  users.users.ali = {
    isNormalUser = true;
    shell = pkgs.fish;
    hashedPassword = "";
    extraGroups = [ "wheel" ];
  };
  system.stateVersion = "26.11"; # don't change this line
}
