{
  description = "ali's dotfiles";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    nix-darwin = {
      url = "github:nix-darwin/nix-darwin/master";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    home-manager = {
      url = "github:nix-community/home-manager";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    paseo = {
      url = "github:getpaseo/paseo";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # agent clis, updated daily
    llm-agents = {
      url = "github:numtide/llm-agents.nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      nix-darwin,
      home-manager,
      ...
    }:
    let
      cluster = import ./home/cluster.nix;

      forEachSystem =
        f:
        nixpkgs.lib.genAttrs [ "aarch64-darwin" "x86_64-linux" ] (
          system: f nixpkgs.legacyPackages.${system}
        );
    in
    {
      # nix fmt
      formatter = forEachSystem (pkgs: pkgs.nixfmt-tree);

      # nix flake check builds every host and cluster
      checks = {
        aarch64-darwin.macbook = self.darwinConfigurations.macbook.system;
        x86_64-linux = nixpkgs.lib.mapAttrs (_: c: c.activationPackage) self.homeConfigurations // {
          fridge = self.nixosConfigurations.fridge.config.system.build.toplevel;
        };
        aarch64-linux.pi = self.nixosConfigurations.pi.config.system.build.toplevel;
      };

      # sudo darwin-rebuild switch --flake ~/.dotfiles
      darwinConfigurations.macbook = nix-darwin.lib.darwinSystem {
        specialArgs = { inherit self; };
        modules = [ ./hosts/macbook ];
      };

      # sudo nixos-rebuild switch --flake ~/.dotfiles
      nixosConfigurations.fridge = nixpkgs.lib.nixosSystem {
        specialArgs = { inherit self; };
        modules = [ ./hosts/fridge ];
      };

      # every raspberry pi
      nixosConfigurations.pi = nixpkgs.lib.nixosSystem {
        specialArgs = { inherit self; };
        modules = [ ./hosts/pi ];
      };

      # standalone home-manager for clusters without root, one per entry in
      # ./home/cluster.nix. see ./setup
      homeConfigurations = nixpkgs.lib.mapAttrs (
        _: home:
        home-manager.lib.homeManagerConfiguration {
          pkgs = nixpkgs.legacyPackages.x86_64-linux;
          extraSpecialArgs = { inherit self; };
          modules = [
            ./home
            cluster.module
            {
              home.username = baseNameOf home;
              home.homeDirectory = home;
            }
          ];
        }
      ) cluster.clusters;
    };
}
