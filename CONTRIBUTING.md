# Contributing to Revforge Circuit

Issues and pull requests are welcome, whether they fix a bug or simply say "this corner doesn't feel right, and here is why".

A problem with the sound or with how a car behaves usually belongs to [Revforge](https://github.com/Wasabules/revforge) itself; a problem with a map, a camera, the image or the game belongs here.

## Reporting a problem

Please include the map, the car and where on the track, your browser and its graphics chip (named at the bottom of the **Graphics** panel), and what you see, hear or feel, in your own words. Screenshots and clips are welcome in the issue; please link to recordings rather than committing them.

## Before opening a pull request

```bash
npm ci
npm run check                                       # types
npx vitest run                                      # no browser needed; a few minutes
npm run build
npx playwright install chromium firefox             # once
npx playwright test                                 # the showroom
npx playwright test -c playwright.jeu.config.ts     # the game, in Chromium and Firefox
```

Playwright tests `dist`: build first, or you will test the previous version. Every browser test is muted, and must stay so.

## Rules that matter

- **Everything is code, and everything is original.** No audio, model, texture or image files in the game, and nothing loaded from elsewhere at run time. The only files that are not code are the two typefaces of the interface (Big Shoulders Display and Inter Tight, SIL Open Font License), bundled from npm with their licences.
- **No real brand, car, circuit or place is drawn or named as such**, and nothing is recognisable from another game. There are two exceptions. The “Inspired by” line of a vehicle says which known cars its engine preset draws on, comes from Revforge's own `presets.json`, and never claims to be that car. A control layout (`PRESETS` in `src/game/bindings.ts`) bears the name of the game whose default keys it follows: take them from a source you can cite, never from memory, and say so in its note when that game has no default for a device.
- **The sound stays entirely simulated.** Recorded or generated audio may be used as a reference outside the repository, never shipped. A measurement does not validate a sound: say what you listened to, and if you haven't listened, say that too.
- **What you see is what you drive on.** A map's `ground` is pure, deterministic and allocation-free, under 2 µs per call, with no step or kink that isn't meant to be there; the mesh samples that same function.
- **Nothing pops.** Levels of detail fade, vegetation and shadows grow in, and a camera jump must not show anything being built.
- **Gauges show only what the simulation computes.**
- **Counter-test your tests.** A test must fail when you remove what it protects. Check it and mention how.
- **Text** goes in both languages, English and French.
- `vendor/revforge` is built by `scripts/paquet.sh` from a revision of Revforge, never edited by hand.

## Language

Code comments, test names and commit messages are in French, and existing code should stay consistent. Don't let that stop you: if your French isn't up to it, write in English and a maintainer will adapt it. Issues and pull requests can be in either language.

## License

By contributing, you agree that your contribution is released under the [MIT License](LICENSE).
