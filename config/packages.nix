# programs with home-manager modules are enabled in their own files instead,
# and small shell tools are in ./fish

{ pkgs, ... }:
{
  imports = [ ../apps/paseo-chat ];

  home.packages = with pkgs; [
    # command line tools
    ripgrep-all # search pdfs & more
    tokei # line counter
    watchexec # run command on file change
    poppler-utils # pdf tools
    pdf2md # apps/pdf2md
    elan # lean

    # fonts
    lmodern # latin modern
    newcomputermodern # typst's default text font
    quicksand # rounded sans for slides
  ];
}
