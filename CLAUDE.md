# Dotfiles

## Layout

- `hosts/<host>/`: system config per machine.
- `home/`: home-manager entry points.
  `default.nix` is shared,
  and `<platform>.nix` holds settings for one platform.
- `config/`: home-manager modules, one per program
  (`x.nix`, or `x/default.nix` with its files beside it).
  `darwin.nix` and `linux.nix` import all of them,
  and `server.nix` picks a subset.
  Guard platform-specific settings with `lib.mkIf`
  (home-manager already ignores `launchd.agents` off macOS).
- `apps/`: software written here (CLI or GUI).
- `libraries/`: source imported by other code or documents.

## Convention

- Don't begin a file with a comment describing its purpose when the name
  and content already make it obvious.
  When a file needs one,
  keep it short and leave out details the reader can infer from the file.
- Copy scripts that programs run into the store (`"${./script.py}"`)
  instead of linking them.

## Deploying

`./setup` needs sudo, so the user runs it after changes.
Before handing off, check that `nix flake check`
(builds this system)
and `nix flake check --all-systems --no-build` (evaluates the rest) pass.

## Tools

- Do not recommend manual installation.
- Recommend homebrew only as a last resort.
