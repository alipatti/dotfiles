vim.pack.add({ "https://github.com/brianhuster/live-preview.nvim" })

-- see apps/viewer
if vim.fn.executable("viewer") == 1 then
	require("livepreview.config").set({ browser = "viewer" })
end
