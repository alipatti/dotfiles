-- lean.nvim configures and enables leanls itself, so it isn't in lsp.lua
vim.g.lean_config = { mappings = true }

vim.pack.add({ "https://github.com/Julian/lean.nvim" })
