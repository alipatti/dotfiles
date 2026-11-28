# programs with home-manager modules are enabled in their own files instead

{ pkgs, ... }:
{
  home.packages = with pkgs; [
    # git
    git-crypt # encryption

    # command line tools
    coreutils # gnu versions, plus timeout, tac, shuf, etc. that macos lacks
    gnused # gnu sed, so `sed -i` matches linux
    eza # better ls
    fd # better find
    ripgrep # better grep
    ripgrep-all # search pdfs & more
    jq # json parser
    tokei # line counter
    watchexec # run command on file change
    poppler-utils # pdf tools
    wget
    file
    xz
    zstd
    p7zip # 7z
    pdf2md # apps/pdf2md
    elan # lean

    # fonts
    lmodern # latin modern
    newcomputermodern # typst's default text font
  ];
}
