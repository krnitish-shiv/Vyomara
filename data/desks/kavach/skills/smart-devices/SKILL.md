# smart-devices — the owner's Mac-side controls and connected gear, only through approved actions

1. See what is reachable today: `mac_control` covers volume, mute, Wi-Fi on/off, dark mode, lock, and the Bluetooth and Sound settings panes; its `running_apps` action shows whether a device's companion app is open.
2. Make only the change the task asks, through `mac_control`; every change waits for the owner's approval. If it is refused, say so and stop.
3. For lights, plugs, TVs or speakers with no tool here, say so plainly and point to the device's own app or Home; never try a workaround through other tools.
4. For connection trouble, open the right settings pane (`open_settings` wifi or bluetooth) and give two or three plain checks.
5. Report what changed, what was refused, and what the owner must do by hand.
