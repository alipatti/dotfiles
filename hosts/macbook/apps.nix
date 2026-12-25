{
  config,
  self,
  pkgs,
  ...
}:

{
  environment.systemPackages = with pkgs; [
    skimpdf
    slack
    zoom-us
    spotify
    whatsapp-for-mac
    # same revision as the daemons in config/paseo.nix and on fridge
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

  # sign in to the app store first. leave updates to the app store.
  system.activationScripts.postActivation.text = ''
    # activation clears sudo_uid, so run mas as the app store user
    run_mas() {
      sudo -u ${config.system.primaryUser} -H ${pkgs.mas}/bin/mas "$@"
    }

    installed=$(run_mas list)
    install_app_store_app() {
      local id
      for id in "$@"; do
        if grep -Eq "^[[:space:]]*''${id}[[:space:]]" <<< "$installed"; then
          return 0
        fi
      done
      run_mas install "$1"
    }

    install_app_store_app 1544743900 # hush
    install_app_store_app 6745342698 # ublock origin lite
    # accept the old pages and numbers ids on existing machines
    install_app_store_app 361309726 409201541 # pages
    install_app_store_app 361304891 409203825 # numbers
  '';
}
