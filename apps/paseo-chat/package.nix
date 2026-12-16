{
  lib,
  nodejs,
  fd,
  starship,
  importNpmLock,
  runCommand,
  writeShellApplication,
}:
let
  # skip the development-only typescript binaries for every platform.
  lock = lib.importJSON ./package-lock.json;
  package = removeAttrs (lib.importJSON ./package.json) [ "devDependencies" ];
  deps = importNpmLock.buildNodeModules {
    inherit nodejs package;
    packageLock = lock // {
      packages = lib.filterAttrs (_: dep: !(dep.dev or false)) lock.packages // {
        "" = package;
      };
    };
  };

  app = runCommand "paseo-chat" { } ''
    mkdir "$out"
    cp -r ${./src} "$out/src"
    ln -s ${deps}/node_modules "$out/node_modules"
  '';
in
writeShellApplication {
  name = "chat";
  runtimeInputs = [
    nodejs
    fd
    starship
  ];
  text = ''exec node ${app}/src/chat.ts "$@"'';
}
