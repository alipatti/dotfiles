{
  config,
  lib,
  pkgs,
  ...
}:
let
  inherit (config.lib.dotfiles) link;

  # hosts claude code may reach, both from the sandbox and through WebFetch
  allowedDomains = [
    "pypi.org"
    "files.pythonhosted.org"
    "github.com"
    "api.github.com"
    "raw.githubusercontent.com"
    "objects.githubusercontent.com"
    "anthropic.com"
    "api.anthropic.com"
    "docs.anthropic.com"
    "crates.io"
    "static.crates.io"
    "docs.pola.rs"
    "pola.rs"
    "neovim.io"
    "json.schemastore.org"
    "schemastore.org"
    # canvas api, then the hosts file downloads redirect through and
    # submissions upload to
    "princeton.instructure.com"
    "*.canvas-user-content.com"
    "*.inscloudgate.net"
  ];
in
{
  home.packages = [
    # the nvim-peer skill's script, as a command so the reload hook, sandbox
    # exclusion and permission rule below can name it. copied into the store,
    # and uv caches its dependencies after the first run
    (pkgs.writeShellScriptBin "_nvim_peer" ''
      exec ${lib.getExe pkgs.uv} run --quiet --script ${./skills/nvim-peer/nvim_peer.py} "$@"
    '')
  ];

  # the tab title comes from fish_title (see ../kitty/tab_bar.py). set in
  # the shell: with it in settings.json's env, claude still retitled tabs
  # (that env seems to be applied after claude reads the flag)
  home.sessionVariables = {
    CLAUDE_CODE_DISABLE_TERMINAL_TITLE = "1";
    # drop the cwd from the startup header; the status line already shows it
    CLAUDE_CODE_HIDE_CWD = "1";
  };

  programs.antigravity-cli = {
    enable = true;
    mutableSettings = true; # keep trusted workspaces local
    settings = {
      model = "Gemini 4 Hydrogen";
      # paseo's claude and codex agents can't launch agy in auto mode
      agentMode = "accept-edits";
    };
  };

  # ~/.claude/settings.json is generated from this. claude code cannot write
  # to it, so toggles made through /config or /plugin have to be added here
  programs.claude-code = {
    enable = true;
    settings = {
      model = "claude-fable-5-2";
      effortLevel = "medium";
      theme = "dark-ansi";
      tui = "fullscreen";
      # don't auto-open the diff panel on the right; /diff still toggles it
      diffSidebarOpen = false;
      # start in focus view (prompt, one-line tool summary, final response);
      # ctrl+o still opens the full transcript with diffs
      viewMode = "focus";
      # summarize tool output instead of printing it in full
      verbose = false;
      # no tips under the spinner while claude is working
      spinnerTipsEnabled = false;
      # one fixed verb instead of the rotating whimsical ones
      spinnerVerbs = {
        mode = "replace";
        verbs = [ "Working" ];
      };
      # no spinner, shimmer, or flash animations
      prefersReducedMotion = true;
      # skills come from ./skills; don't pull claude.ai's into it
      syncClaudeAiSkills = false;

      permissions = {
        defaultMode = "auto";
        allow = map (d: "WebFetch(domain:${d})") allowedDomains ++ [
          # run unsandboxed (see sandbox.excludedCommands)
          "Bash(pdf2md:*)"
          "Bash(_nvim_peer:*)"
        ];
        # local history is fair game (the reflog keeps it recoverable) but
        # pushed history isn't. deny rules are checked before the sandbox
        # auto-allow; --force also covers --force-with-lease
        deny = map (c: "Bash(git ${c})") [
          "push*--force*"
          "push* -f*"
          "push* +*"
        ];
      };

      sandbox = {
        enabled = true;
        network.allowedDomains = allowedDomains;
        # pdf2md reaches its conversion host over ssh, which seatbelt blocks
        # (it can't even resolve tailscale names). _nvim_peer connects
        # to nvim's socket, which seatbelt refuses; it only runs the fixed
        # lua in ./skills/nvim-peer, never code passed to it
        excludedCommands = [
          "pdf2md"
          "_nvim_peer"
        ];
        # uv keeps managed pythons and tools in ~/.local/share/uv and writes
        # temp files there even for `uv run`. pnpm keeps its content-addressable
        # store in ~/.local/share/pnpm and otherwise falls back to a stray .pnpm-store in the project root.
        # `trash` moves files into ~/.Trash
        filesystem.allowWrite = [
          "~/.cache/"
          "~/.local/share/uv/"
          "~/.local/share/pnpm/"
          "~/Downloads/"
          "~/.Trash/"
        ];
      };

      hooks.PostToolUse = [
        {
          matcher = "Edit|MultiEdit|Write|Bash";
          hooks = [
            {
              type = "command";
              # reload buffers in the nvims in this kitty (./skills/nvim-peer)
              command = "_nvim_peer reload || true";
            }
          ];
        }
      ];

      statusLine = {
        type = "command";
        command = "${./statusline.py}";
      };

      enabledPlugins = {
        "github@claude-plugins-official" = true;
        "lua-lsp@claude-plugins-official" = true;
      };

      # notifications
      preferredNotifChannel = "notifications_disabled";
      inputNeededNotifEnabled = true;
      agentPushNotifEnabled = true;
      awaySummaryEnabled = false;

      # no co-authored-by trailer on commits or footer on prs
      attribution = {
        commit = "";
        pr = "";
      };

      # lessons go in claude.md files, skills, or config instead (see ./agents.md)
      autoMemoryEnabled = false;
      autoCompactEnabled = true;
      skipWorkflowUsageWarning = true;

      # nvim's default log dir isn't writable in the sandbox, so it falls
      # back to ./nvim.log in whatever directory it was run from
      env.NVIM_LOG_FILE = "/tmp/claude/nvim.log";
    };
  };

  programs.git.ignores = [
    "**/.claude/.cc-writes/"
    "**/.claude/settings.local.json"
    "**/.claude/worktrees/"
  ];

  # ~/.codex/config.toml is copied from this on each switch (see
  # home.activation.codexConfig) so codex can still record project trust
  programs.codex = {
    enable = true;
    settings = {
      model = "gpt-6.3-astra";
      model_reasoning_effort = "medium";
      service_tier = "default";
      approval_policy = "on-request";
      approvals_reviewer = "auto_review";
      features.js_repl = false;
      skills.bundled.enabled = false;
      # leave the tab title to fish_title; with no items codex never sets one
      tui.terminal_title = [ ];

      # uv keeps managed pythons and tools in ~/.local/share/uv and writes to
      # its cache even for `uv run`. pnpm keeps its store in
      # ~/.local/share/pnpm and its metadata cache in ~/.cache/pnpm
      default_permissions = "default";
      permissions =
        let
          uv = {
            "~/.cache/uv" = "write";
            "~/.local/share/uv" = "write";
          };
          pnpm = {
            "~/.cache/pnpm" = "write";
            "~/.local/share/pnpm" = "write";
          };
        in
        {
          default = {
            extends = ":workspace";
            filesystem = uv // pnpm;
          };
          # read-only reviewers (./skills/review/review.py) that can still run uv
          reviewer = {
            extends = ":read-only";
            filesystem = uv // {
              ":tmpdir" = "write";
              # the reviewed repo stays read-only even when it is under tmpdir
              ":workspace_roots"."." = "read";
            };
            network.enabled = true;
          };
        };
    };
  };

  home.file = {
    ".claude/CLAUDE.md".source = link ./agents.md;
    ".claude/skills".source = link ./skills;
    # enter inserts a newline and ctrl+enter takes over enter's default
    # submit, which queues mid-turn instead of interrupting like sendNow
    ".claude/keybindings.json".text = builtins.toJSON {
      "$schema" = "https://www.schemastore.org/claude-code-keybindings.json";
      "$docs" = "https://code.claude.com/docs/en/keybindings";
      bindings = [
        {
          context = "Chat";
          bindings = {
            enter = "chat:newline";
            "ctrl+enter" = "chat:submit";
          };
        }
      ];
    };
    ".codex/AGENTS.md".source = link ./agents.md;
    # written as a real file by home.activation.codexConfig instead
    ".codex/config.toml".enable = false;
    ".codex/skills".source = link ./skills;
  };

  # write the generated codex config as a mutable file, keeping the project
  # trust codex recorded since the last switch
  home.activation.codexConfig =
    let
      merge = pkgs.writeScript "merge-codex-config" ''
        #!${pkgs.python3}/bin/python3
        import sys, tomllib
        from pathlib import Path

        generated, dst = map(Path, sys.argv[1:])
        recorded = tomllib.loads(dst.read_text()).get("projects", {}) if dst.is_file() else {}
        tables = (f'[projects."{path}"]\ntrust_level = "{p["trust_level"]}"\n' for path, p in recorded.items())

        dst.unlink(missing_ok=True)
        dst.write_text("\n".join([generated.read_text(), *tables]))
      '';
    in
    lib.hm.dag.entryAfter [ "linkGeneration" ] ''
      run ${merge} ${config.home.file.".codex/config.toml".source} "$HOME/.codex/config.toml"
    '';
}
