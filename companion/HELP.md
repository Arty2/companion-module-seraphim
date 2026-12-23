## Seraphim

Runs the show in [Seraphim](https://github.com/Arty2/seraphim), on this PC or another one on the same network.

### Connecting

1. In Seraphim, open **Devices** from the title bar of the Show panel and switch it on.
2. Enter the address and the PIN it shows in this connection's settings, and save.
3. A device named **Device** appears under Devices. Switch it to **Control**.

The PIN is only used to join. After that the connection comes back by itself, also after a restart, until it is
disconnected under Devices.

Seraphim uses its own certificate. Its fingerprint is filled in on joining: compare it with the one Devices shows to be
sure it is your Seraphim. If the certificate changes, the connection stops. When that is expected, empty the fingerprint
and enter the PIN again.

### What it can use

The same as any device with Control: displays **marked for the audience**, and virtual screens. The others are listed as
"not open to devices". Panic needs a display marked for the audience.

Displays are chosen by the number Seraphim gives them. If the numbers change, a button acts on the display that has
its number now.

### Actions

- **Panic**, and **blackout** of one screen or of all the others
- **Timer**: a countdown (`15` minutes, `7m30`, `90s`), one until a time (`18:30`), a stopwatch (`0`) or the time of day;
  start, pause, add or take away time, reset, lap, take away
- **Message**: show or hide
- **Live / Preview** and **clear**, for a section or the whole screen; Preview on or off
- **Sound**: the soundboard's buttons, loop, stop all; the waiting music
- **Volume** and mute of the PC

A timer or message goes Live unless **Keep it in Preview** is ticked.

### Feedbacks

Panic, blackout, a section that is Live or waits in Preview, the timer's state (running, near the end, in overtime,
paused…), Preview, a sound or the waiting music playing, and mute.

### Variables

For the show: `panic`, `preview`, `music`, `volume` and `muted`. For each screen, by its number (`screen_v1_…` for the
virtual screen V1):

- `screen_2_name`
- `screen_2_timer`: as the screen shows it, such as `04:59`, or `+00:12` in overtime
- `screen_2_timer_seconds`: seconds left, negative in overtime
- `screen_2_timer_state`: `none`, `clock`, `ready`, `running`, `warning`, `over` or `paused`
- `screen_2_message`
- `screen_2_blackout`
