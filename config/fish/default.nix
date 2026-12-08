# the prompt is in ../prompt.nix

{
  config,
  lib,
  pkgs,
  ...
}:
let
  inherit (config.lib.dotfiles) live;
in
{
  # home-manager generates ~/.config/fish/config.fish. functions are
  # copied from ./functions below, so edits need a rebuild
  programs.fish = {
    enable = true;

    shellAbbrs = {
      # git
      g = "git";
      gs = "git status";
      gd = "git diff";
      ga = "git add";
      gaa = "git add --all";
      gc = "git commit";
      gcm = "git commit -m";
      gcam = "git commit -am";
      gcanea = "git commit -a --no-edit --amend";
      gp = "git push";
      gl = "git log";
      gladog = "git log --all --decorate --oneline --graph";
      gb = "git branch";

      # claude
      c = "claude";
      ca = "claude agents";

      # other
      vim = "nvim";
      ipy = "ipython";
      ssh.function = "ssh_abbr";
      ksf = "kitten ssh fridge";
    };

    # runs after the starship/zoxide/fzf integrations
    interactiveShellInit = lib.mkAfter ''
      # claude desktop's terminal panel does not answer fish's terminal queries,
      # which makes fish stall 10s at startup and print a warning. fish only
      # reads fish_features at startup, so export the flag and re-exec once.
      if test "$TERM_PROGRAM" = claude-desktop; and not contains no-query-term $fish_features
          set -gx fish_features $fish_features no-query-term
          if status is-login
              exec fish -l
          else
              exec fish
          end
      end

      set -g fish_greeting # no greeting

      # automatic venv activation
      activate_venv --quiet

      # report the cwd to the terminal now and on every cd
      report_cwd

      # secrets are git-crypt encrypted, so skip the file until it is unlocked
      set -l secrets ${live ../../secrets.env}
      if string match -q 'text*' (${lib.getExe pkgs.file} -b --mime-type $secrets)
          direnv dotenv fish $secrets | source
      end
    '';
  };

  # small command line tools
  home.packages = with pkgs; [
    coreutils # gnu versions, plus timeout, tac, shuf, etc. that macos lacks
    gnused # gnu sed, so `sed -i` matches linux
    eza # better ls
    fd # better find
    ripgrep # better grep
    jq # json parser
    wget
    file
    xz
    zstd
    p7zip # 7z
  ];

  programs.zoxide.enable = true;
  # keep fish as the shell inside nix shell / nix develop
  programs.nix-your-shell.enable = true;

  # loads .envrc and, with load_dotenv, bare .env files on cd after `direnv allow`
  programs.direnv = {
    enable = true;
    nix-direnv.enable = true;
    config.global = {
      load_dotenv = true;
      # status lines must match the filter, so none print; errors bypass it.
      # (log_format = "-" is documented to disable logging but is printed
      # literally in 2.37)
      log_filter = "^$";
      hide_env_diff = true;
    };
  };
  # nix-direnv's cached dev shells
  programs.git.ignores = [ ".direnv/" ];
  programs.fzf = {
    enable = true;
    # ctrl-t and alt-c: respect .gitignore and show dotfiles
    fileWidget.command = "fd --hidden --exclude .git";
    changeDirWidget.command = "fd --type d --hidden --exclude .git";
    defaultOptions = [
      "--height 40%"
      "--layout=reverse"
      "--info=right"
      "--padding=1,3"
      "--prompt='❯ '"
      "--marker='✔ '"
      "--pointer='➤'"
      "--color=16"
      "--color=bg+:-1"
      "--gutter=' '"
    ];
  };
  programs.bat = {
    enable = true;
    config.theme = "Coldark-Dark";
  };
  programs.tmux = {
    enable = true;
    shell = lib.getExe config.programs.fish.package;
    mouse = true;
    escapeTime = 0;
  };
  home.sessionVariables.MANPAGER = "sh -c 'col -bx | bat -l man -p'";

  xdg.configFile = {
    "fish/functions".source = ./functions;
  };

  home.file.".hushlogin".text = ""; # no "last login" line from login(1)
}
