{ ... }:

{
  # apps that aren't in nixpkgs (the rest are in ./apps.nix). nix-darwin
  # generates a brewfile and runs `brew bundle` on activation; it does not
  # install brew.
  homebrew = {
    enable = true;
    # uninstall anything not listed here, but keep its data ("zap" deletes it)
    onActivation.cleanup = "uninstall";

    casks = [ "claude" ];

    # mac app store apps, installed with mas. needs an app store sign-in, and
    # unlike casks, apps removed from this list are not uninstalled
    masApps = {
      Hush = 1544743900;
      "uBlock Origin Lite" = 6745342698;
      Pages = 409201541;
      Numbers = 409203825;
      Xcode = 497799835;
    };
  };
}
