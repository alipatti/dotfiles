{ pkgs, ... }:
{
  home.packages = [ pkgs.uv ];

  home.sessionVariables.POLARS_ENGINE_AFFINITY = "streaming";

  programs.git.ignores = [ "__pycache__/" ];

  # keep the profile directory writable for history and logs
  home.file = {
    ".ipython/profile_default/ipython_config.py".source = ./ipython/ipython_config.py;
    ".ipython/profile_default/startup".source = ./ipython/startup;
  };
}
