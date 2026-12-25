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
  services.avahi.settings.publish = {
    disable-publishing = false;
    publish-addresses = true;
  };

  # log in automatically at the console and require a key over ssh
  services.getty.autologinUser = "ali";
  users.users.ali = {
    hashedPassword = "!";
    openssh.authorizedKeys.keys = [
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDWmq5oxKbBitmbNR6RmfaSwih8z1naI5ZvSujbTTUcD"
    ];
  };
  services.openssh = {
    enable = true;
    settings = {
      PasswordAuthentication = false;
      KbdInteractiveAuthentication = false;
    };
  };
  security.sudo.wheelNeedsPassword = false;

  environment.systemPackages = [ pkgs.git ];

  # let the rgb matrix driver map gpio/pwm registers via /dev/mem
  boot.kernelParams = [ "iomem=relaxed" ];
  # onboard audio uses the pwm hardware the matrix driver needs
  boot.blacklistedKernelModules = [ "snd_bcm2835" ];

  system.stateVersion = "26.11"; # don't change this line
}
