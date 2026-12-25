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
}
