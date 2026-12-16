{
  self,
  config,
  lib,
  pkgs,
  ...
}:

{
  imports = [ self.inputs.paseo.nixosModules.paseo ];

  fridge.expose.paseo = config.services.paseo.port;

  services.paseo = {
    enable = true;
    # as me, so agents use ~/.claude, ~/.codex and my PATH
    user = "ali";
    group = "users";
    hostnames = [ "paseo.fridge.alipatti.com" ];
    relay.enable = false;
    environment.PASEO_WEB_UI_ENABLED = "true";
    # replaces ~/.paseo/config.json on each start
    settings =
      let
        inherit (config.home-manager.users.ali) programs;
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

              | provider | settings.modeId |
              | --- | --- |
              | codex/${programs.codex.settings.model} | auto-review |
              | claude/${programs.claude-code.settings.model} | auto |
              | antigravity/${agyModel} | accept-edits |

              Default to your own provider for most tasks.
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
  };
}
