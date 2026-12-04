# Longshot

A first-person 1v1 sniper duel. One bolt-action rifle each, first to 5 rounds. A headshot ends the round, a body shot doesn't.

- **Duel a friend**: make a room and send the code or invite link. In the DB10 launcher, friends see "Join" on you while you're in a match.
- **Quick match**: play whoever else is looking.
- **Practice vs bot**: Easy, Normal or Hard. Works anywhere, offline too.

Online duels connect the two players directly (WebRTC), finding each other through public Nostr relays: no game server needed. On Patch they use Patch rooms instead.

## Controls

| | Keys and mouse | Controller |
|---|---|---|
| Move | WASD | Left stick |
| Look | Mouse | Right stick |
| Scope in | Right mouse (hold) | Left trigger |
| Shoot | Left mouse | Right trigger |
| Sprint / hold breath while scoped | Shift | L3 or left shoulder |
| Crouch | C (toggle) or Ctrl (hold) | B |
| Jump | Space | A |
| Reload | R | X |
| Pause | Esc or P | Start |

## Build

```
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/, the files that ship
```

## Credits

Models, textures, the sky and the sounds are listed in `public/assets/CREDITS.md`, with their licences in `public/assets/LICENSES/`. They're also on the in-game Credits screen.
