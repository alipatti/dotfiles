{ self, pkgs, ... }:

{
  nixpkgs.config.allowUnfree = true;
  nixpkgs.overlays = [ (import ../apps) ];

  home-manager.useGlobalPkgs = true;
  home-manager.extraSpecialArgs = { inherit self; };
  home-manager.useUserPackages = true;
  # move files home-manager wants to own out of the way instead of failing
  home-manager.backupFileExtension = "bak";
  home-manager.overwriteBackup = true;
  home-manager.users.ali.imports = [ ../home ];

  users.users.ali.shell = pkgs.fish;
  # installs fish, adds it to /etc/shells, and sets up nix paths in /etc/fish
  programs.fish = {
    enable = true;
    # translate the bash init snippets to fish at build time instead of
    # spawning bash three times on every shell start
    useBabelfish = true;
  };
}
