{ self, pkgs, ... }:

{
  environment.systemPackages = with pkgs; [
    skimpdf
    slack
    zoom-us
    spotify
    whatsapp-for-mac
    chatgpt
    # same revision as the daemons in config/paseo and on fridge
    # TODO: use pkgs.paseo-desktop once https://github.com/NixOS/nixpkgs/pull/587943 merges
    self.inputs.paseo.packages.${stdenv.hostPlatform.system}.desktop

    # menu bar apps
    stats

    # misc
    the-unarchiver
    tailscale-gui # menu bar app

    # quicklook extensions
    qlmarkdown # render markdown
    syntax-highlight # code, and plain text files without an extension
  ];
}
