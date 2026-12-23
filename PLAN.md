# Plan

Work is paused here, at 0.1.0 (2026-12-23). This is what is done and what is left, in order.

## Done

1. **Connection.** Joins Seraphim's Devices server with the PIN, keeps the login and the certificate's fingerprint, and
   connects again by itself.
2. **Core show controls.** Actions, feedbacks and variables for panic, blackout, timers, messages, Live and Preview,
   clear, the soundboard, the waiting music and the volume.

Tested on Linux, against Seraphim's server demo (v0.5.5) and inside Companion. Seraphim itself has not been changed.

## Next: try it on Windows

Before anything is added, as it may change the basics:

- [ ] Joining the real app, through Windows' own TLS. The tests use a stand-in for it
- [ ] Starting a countdown, one until a time, a stopwatch and the time of day; reset, lap and adding time. The demo
      reads these requests but doesn't carry them out
- [ ] Timers in Companion against the screen, to the second
- [ ] Coming back after Seraphim restarts, Companion restarts, and the PC sleeps
- [ ] Companion on the same PC, and on another one (Windows' firewall)

## Left in the module

3. **The rest of the show, and presets**
   - [ ] Media: the Show panel's four places; pause, loop, mute, volume, seeking, fit and size
   - [ ] Masks and patterns
   - [ ] The countdown's cues (Heads Up, Time's Up, Fade Out) and Sync Settings
   - [ ] Presets: panic, blackouts, timers and sounds, ready to drag onto buttons
   - [ ] Done when a rehearsal can be run from a Stream Deck

## Left in Seraphim

Nothing here is started. By Seraphim's rules it begins as a proposal, `docs/proposals/companion.md`.

4. **Small changes**
   - [ ] Let a device say its name when it joins: the module is listed as "Device"
   - [ ] Describe the Devices protocol for other programs, with its versions, and share test cases for its requests as
         `web/vectors.json` does for timers

## Later, if wanted

- [ ] Finding Seraphim on the network, so that no address is typed. Seraphim would have to announce itself
- [ ] A role of its own for a trusted Companion, which may load setups and name `all` or `audience`. For now it may do
      what any Control device may
- [ ] Seraphim pressing Companion's buttons, such as when a countdown ends. Seraphim sends nothing out today, by decision
- [ ] Offering the module to Bitfocus for Companion's own list
