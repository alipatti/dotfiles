# expansion for the ssh abbr in ../default.nix. use the ssh kitten in a local
# kitty window (it forwards KITTY_WINDOW_ID over ssh but can't run nested)
function ssh_abbr
    if set -q KITTY_WINDOW_ID; and not set -q SSH_TTY
        echo kitten ssh
    else
        echo ssh
    end
end
