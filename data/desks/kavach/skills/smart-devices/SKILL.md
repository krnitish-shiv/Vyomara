# smart-devices — the owner's lights, plugs, AC, scenes and Mac-side controls, only through approved actions

1. For home devices (lights, plugs, fan, AC, TV, scenes), look first with `shortcuts` (action list, filter a word like "light", "AC" or the room). Shortcuts the owner made are the only way to reach HomeKit here.
2. Pick the one shortcut whose name clearly matches the task ("Bedroom light off" for "bedroom ki light band karo") and run it with `shortcuts` (action run, name exactly as listed). Every run waits for the owner's approval; if it is refused or fails, say so and stop. Never run a shortcut the task did not ask for, and never run several to "try".
3. If no shortcut fits, say so plainly and suggest the owner make one in the Shortcuts app (Home actions) with a clear name; never try a workaround through other tools.
4. For Mac-side controls use `mac_control`: volume, mute, Wi-Fi on/off, dark mode, lock, and the Bluetooth and Sound settings panes; its `running_apps` action shows whether a device's companion app is open. For connection trouble, open the right pane (`open_settings` wifi or bluetooth) and give two or three plain checks.
5. Report what changed (which shortcut ran, its output if any), what was refused, and what the owner must do by hand.
