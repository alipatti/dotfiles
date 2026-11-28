{ pkgs, ... }:
{
  programs.git = {
    enable = true;
    lfs.enable = true;
    settings = {
      user = {
        name = "Alistair Pattison";
        email = "alistairpattison@gmail.com";
      };

      init.defaultBranch = "main";
      push = {
        autoSetupRemote = true;
        followTags = true;
      };
      pull.rebase = "merges";
    };

    # tool-specific ignores live with the tool's config
    ignores = [
      ".DS_Store"
      "*.local.*"
      ";"
    ];
  };

  # encrypts secrets.env (see ../../.gitattributes)
  home.packages = [ pkgs.git-crypt ];

  # also registers gh as git's credential helper for github. auth state lives
  # in ~/.config/gh/hosts.yml, written by `gh auth login`
  programs.gh = {
    enable = true;
    settings = {
      git_protocol = "https";
      prompt = "enabled";
      aliases.co = "pr checkout";
    };
  };

  # sets core.hooksPath, so these apply to every repo and per-repo .git/hooks
  # (and `pre-commit install`) stop working. tags python package version
  # bumps; the script needs python 3.11+, which the system python isn't.
  # the script is copied into the store, so changes need a rebuild
  programs.git.hooks.post-commit = pkgs.writeShellScript "post-commit" ''
    exec ${pkgs.python3}/bin/python3 ${./tag_version.py} "$@"
  '';
}
