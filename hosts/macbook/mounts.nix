{ pkgs, lib, ... }:
{
  # mount fridge's home directory at ~/mnt/fridge
  launchd.user.agents.mount-fridge.serviceConfig = {
    # fails harmlessly when already mounted or unreachable
    ProgramArguments = [
      "/bin/sh"
      "-c"
      "mkdir -p ~/mnt/fridge && /sbin/mount -t smbfs //guest:@fridge/ali ~/mnt/fridge"
    ];
    RunAtLoad = true;
    StartInterval = 300; # remount after sleep or a dropped connection
  };

  # mount cloud drives at ~/mnt/<name>
  launchd.user.agents.cloud-drives.serviceConfig = {
    ProgramArguments = [
      "/bin/sh"
      "-c"
      ''
        mkdir -p ~/.local/state
        exec >~/.local/state/cloud-drives.log 2>&1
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
            while :; do
              start=$(date +%s)
              $rclone nfsmount $drive: ~/mnt/$drive --vfs-cache-mode full && break
              # a mount that lasted an hour was healthy, so back off from the start
              [ $(($(date +%s) - start)) -lt 3600 ] || delay=5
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
  };
}
