# smb://guest@fridge/ali
{
  services.samba = {
    enable = true;
    settings = {
      global = {
        # no password: everyone is a guest, and guests are ali
        "map to guest" = "bad user";
        "guest account" = "ali";
        # macos client support
        "vfs objects" = "catia fruit streams_xattr";
        "fruit:metadata" = "stream";
        "fruit:posix_rename" = "yes";
      };
      ali = {
        path = "/home/ali";
        "read only" = "no";
        "guest ok" = "yes";
      };
    };
  };
}
