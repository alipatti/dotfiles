{
  config,
  pkgs,
  lib,
  ...
}:
{
  # mounts cloud drives at ~/mnt/<name>
  launchd.agents.cloud-drives = {
    enable = true;
    config = {
      ProgramArguments = [
        "/bin/sh"
        "-c"
        ''
          rclone=${lib.getExe pkgs.rclone}
          # google is last because its sign-in can stall
          for drive in onedrive dropbox drive; do
            # clear a stale mount first. touching a dead one can hang
            umount -f ~/mnt/$drive 2>/dev/null
            # sign in once. remove the mount point to try again.
            # config create prints the token, so keep it out of the log
            [ -e ~/mnt/$drive ] ||
              ${pkgs.coreutils}/bin/timeout --foreground 300 $rclone config create $drive $drive >/dev/null
            mkdir -p ~/mnt/$drive
            $rclone config show $drive | grep -q token || continue
            (
              # the mount fails while an old one is shutting down
              delay=5
              until $rclone nfsmount $drive: ~/mnt/$drive --vfs-cache-mode full; do
                sleep $delay
                [ $delay -ge 3600 ] || delay=$((delay * 2))
                umount -f ~/mnt/$drive 2>/dev/null
              done
            ) &
          done
          wait
        ''
      ];
      RunAtLoad = true;
      StandardOutPath = "${config.xdg.stateHome}/cloud-drives.log";
      StandardErrorPath = "${config.xdg.stateHome}/cloud-drives.log";
    };
  };
}
