{
  config,
  lib,
  pkgs,
  ...
}:
{
  home.packages = with pkgs; [
    neovim
    tree-sitter

    # language servers, enabled in ./plugin/lsp.lua. ty and ruff's
    # servers run through uvx, and the web ones are in ../web.nix
    lua-language-server
    yaml-language-server
    taplo
    vscode-langservers-extracted # json
    fish-lsp
    tinymist
    nixd # nix
    nixfmt # used by nixd for formatting
    texlab

    (pkgs.writeShellScriptBin "_nvim_peer" ''
      exec ${lib.getExe pkgs.uv} run --quiet --script ${../agents/skills/nvim-peer/nvim_peer.py} "$@"
    '')
  ];

  programs.fish.shellAbbrs.vim = "nvim";
  home.sessionVariables.EDITOR = "nvim";

  xdg.configFile."nvim".source = config.lib.dotfiles.link ./.;

  programs.claude-code.settings = {
    # seatbelt blocks access to the nvim socket
    permissions.allow = [ "Bash(_nvim_peer:*)" ];
    sandbox.excludedCommands = [ "_nvim_peer" ];
    # keep nvim from falling back to ./nvim.log inside the sandbox
    env.NVIM_LOG_FILE = "/tmp/claude/nvim.log";
    hooks.PostToolUse = [
      {
        matcher = "Edit|MultiEdit|Write|Bash";
        hooks = [
          {
            type = "command";
            command = "_nvim_peer reload || true";
          }
        ];
      }
    ];
  };
}
