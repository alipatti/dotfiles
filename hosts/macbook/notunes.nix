{ pkgs, ... }:

let
  noTunes = pkgs.fetchzip {
    url = "https://github.com/tombonez/noTunes/releases/download/v3.5/noTunes-3.5.zip";
    hash = "sha256-IQyFgLeDotrHoODqxbtvAqUt47DbIcHhIcBqaoabY4Q=";
    stripRoot = false;
  };
in
{
  launchd.user.agents.notunes.serviceConfig = {
    ProgramArguments = [
      "/usr/bin/open"
      "${noTunes}/noTunes.app"
      "--args"
      "-hideIcon"
      "YES"
    ];
    RunAtLoad = true;
  };
}
