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
    ../nixos.nix
    # bootloader, firmware and filesystems, so there is no hardware.nix
    "${modulesPath}/installer/sd-card/sd-image-aarch64.nix"
  ];
  # the sd image profile turns zfs on, which ties every kernel to a zfs build
  boot.supportedFilesystems.zfs = lib.mkForce false;
  # evaluating the flake can exhaust 1 GB of ram
  zramSwap.enable = true;

  nixpkgs.hostPlatform = "aarch64-linux";

  home-manager.users.ali.imports = [ ../../home/server.nix ];

  networking.hostName = "pi";
  # reachable as <hostname>.local
  services.avahi.publish = {
    enable = true;
    addresses = true;
  };

  # trusted network, so no password for ssh or sudo
  services.openssh = {
    enable = true;
    settings.PermitEmptyPasswords = true;
  };
  security.pam.services.sshd.allowNullPassword = true;
  security.sudo.wheelNeedsPassword = false;

  environment.systemPackages = [ pkgs.git ];

  # let the rgb matrix driver map gpio/pwm registers via /dev/mem
  boot.kernelParams = [ "iomem=relaxed" ];
  # onboard audio uses the pwm hardware the matrix driver needs
  boot.blacklistedKernelModules = [ "snd_bcm2835" ];

  users.users.ali.hashedPassword = "";
  system.stateVersion = "26.11"; # don't change this line
}
