{ lib, pkgs, ... }:
{
  imports = [
    ../config/agents
    ../config/fish
    ../config/git
    ../config/prompt.nix
    ../config/python
    ../config/ssh.nix
    ../config/viewer.nix
  ];

  # macos has its own trash command
  home.packages = lib.optional pkgs.stdenv.hostPlatform.isLinux pkgs.trashy;
}
