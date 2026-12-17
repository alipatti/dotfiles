{
  self,
  config,
  lib,
  pkgs,
  ...
}:

let
  inherit (config) programs;
  json = pkgs.formats.json { };
  kitten = "${../../apps/paseo-chat/paseo.py}";
  # the daemon at the revision in flake.lock, same as fridge's
  paseo = self.inputs.paseo.packages.${pkgs.stdenv.hostPlatform.system}.default;
in
{
  options.paseo.settings = lib.mkOption {
    inherit (json) type;
    description = ''
      ~/.paseo/config.json for every paseo daemon: the launchd agent here
      and services.paseo on fridge. each daemon replaces the file on start
    '';
  };

  config = {
    # paseo-chat (apps/paseo-chat) runs in kitty
    home.packages = lib.mkIf programs.kitty.enable [ pkgs.paseo-chat ];

    # capture the native scroll offset before an expansion key reaches paseo-chat
    programs.kitty.extraConfig = lib.mkIf programs.kitty.enable ''
      watcher ${kitten}
      map --when-focus-on var:paseo_chat ctrl+o kitten ${kitten} calls
      map --when-focus-on var:paseo_chat ctrl+shift+o kitten ${kitten} output
      map --when-focus-on var:paseo_chat ctrl+s kitten ${kitten} agents
    '';

    paseo.settings =
      let
        # keep the same account. paseo skips usage reports if it sees -c in the command.
        codex = pkgs.writeShellScriptBin "codex" ''
          exec ${lib.getExe programs.codex.package} -c agents.enabled=false --disable multi_agent_v2 "$@"
        '';
        paseoTools.disabledTools = [
          # approving permission prompts
          "respond_to_permission"
          "list_pending_permissions"
          # raising a subagent's mode
          "set_agent_mode"
          "update_agent"
          # agents have a shell already
          "list_terminals"
          "create_terminal"
          "kill_terminal"
          "capture_terminal"
          "send_terminal_keys"
          # no repo here has a paseo.json
          "list_workspace_scripts"
          "start_workspace_script"
          "stop_workspace_script"
        ];
      in
      {
        daemon = {
          terminalProfiles = [ ];
          appendSystemPrompt =
            let
              # agy saves the display label, paseo expects the model id
              agyModel = lib.toLower (lib.replaceStrings [ " " ] [ "-" ] programs.antigravity-cli.settings.model);
            in
            ''
              ## Subagents

              Call Paseo's create_agent directly with a short title and a self-contained initialPrompt.
              Omit workspaceId to share the workspace.
              Default to the models and modes below.

              | provider | settings.modeId | default for |
              | --- | --- | --- |
              | codex/${programs.codex.settings.model} | auto-review | coding, implementation, long tasks |
              | claude/${programs.claude-code.settings.model} | auto | architecture, brainstorming |
              | antigravity/${agyModel} | accept-edits | -- |

              Use a variety of providers when doing a task where diversity of opinion is helpful (e.g. brainstorming, review).
              Run independent tasks in parallel and wait for completion notifications instead of polling.
            '';
          tools.groups = {
            schedules = false;
            changeRequests = false;
          };
        };
        agents.providers = {
          antigravity = { inherit paseoTools; };
          claude = {
            inherit paseoTools;
            # paseo's subagents and worktrees instead
            disallowedTools = [
              "Agent"
              "EnterWorktree"
              "ExitWorktree"
            ];
          };
          codex = {
            inherit paseoTools;
            command = [ "${codex}/bin/codex" ];
          };
        };
      };

    # the desktop app connects to this daemon instead of starting its own
    # (manageBuiltInDaemon is off in its settings)
    launchd.agents.paseo = lib.mkIf pkgs.stdenv.hostPlatform.isDarwin {
      enable = true;
      config = {
        ProgramArguments = [
          "${pkgs.writeShellScript "paseo-daemon" ''
            mkdir -p ~/.paseo
            install -m 0600 ${json.generate "paseo-config.json" config.paseo.settings} ~/.paseo/config.json
            exec ${lib.getExe' paseo "paseo-server"} --no-relay
          ''}"
        ];
        # launchd's PATH is bare, and agents need the same tools as a shell
        EnvironmentVariables.PATH = lib.concatStringsSep ":" [
          "${config.home.profileDirectory}/bin"
          "/run/current-system/sw/bin"
          "/nix/var/nix/profiles/default/bin"
          "/opt/homebrew/bin"
          "/usr/local/bin"
          "/usr/bin"
          "/bin"
          "/usr/sbin"
          "/sbin"
        ];
        RunAtLoad = true;
        # restart on crashes but not after `paseo daemon stop`
        KeepAlive.SuccessfulExit = false;
        StandardErrorPath = "${config.home.homeDirectory}/Library/Logs/paseo.log";
      };
    };
  };
}
