{
  self,
  config,
  lib,
  pkgs,
  ...
}:
let
  # not codex: it would build from source
  llm-agents = self.inputs.llm-agents.packages.${pkgs.stdenv.hostPlatform.system};

  # mirror claude's explicit-only flag for codex
  skills = pkgs.runCommand "agent-skills" { } ''
    cp -r ${./skills} "$out"
    chmod -R u+w "$out"
    for skill in "$out"/*; do
      [ -f "$skill/SKILL.md" ] || continue
      if sed -n '1,/^---$/p' "$skill/SKILL.md" | grep -qx 'disable-model-invocation: true'; then
        mkdir -p "$skill/agents"
        printf 'policy:\n  allow_implicit_invocation: false\n' > "$skill/agents/openai.yaml"
      fi
    done
  '';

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
    package = llm-agents.antigravity-cli;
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
    package = llm-agents.claude-code;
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
        # (it cannot resolve tailscale names)
        excludedCommands = [ "pdf2md" ];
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

      statusLine = {
        type = "command";
        command = "${./statusline.py}";
      };

      enabledPlugins = {
        "cc-plugin-plugin-authoring@builtin" = false;
        "cc-plugin-telemetry@builtin" = false;
        "github@claude-plugins-official" = false;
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
      # keep these default plugins out of chat's skill list
      plugins = {
        "openai-templates@openai-curated-remote".enabled = false;
        "pages@openai-curated-remote".enabled = false;
        "sites@openai-curated-remote".enabled = false;
        "visualize@openai-curated-remote".enabled = false;
        "work-pets@openai-curated-remote".enabled = false;
      };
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
    ".claude/CLAUDE.md".source = ./agents.md;
    ".claude/skills".source = skills;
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
    ".codex/AGENTS.md".source = ./agents.md;
    # written as a real file by home.activation.codexConfig instead
    ".codex/config.toml".enable = false;
    ".codex/skills".source = skills;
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
