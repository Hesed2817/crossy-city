# Sound credits

All recordings were downloaded from OpenGameArt.org on 2026-12-30, and their licences
were checked on each page. Nothing here has been edited apart from the file names. The
game plays some sounds back at a slightly different speed (pitch).

| File | Work | Author | Licence | Source |
|---|---|---|---|---|
| `music-shine-blitz.ogg` | "Shine Blitz" | Chris Murphy (zesona) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | https://opengameart.org/content/shine-blitz |
| `crash.ogg` | "Crash Collision" (`qubodup-crash.ogg`) | qubodup | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | https://opengameart.org/content/crash-collision |
| `scream-1.ogg` | `aargh5.ogg` from "Aargh! (male screams)"; originally "human male scream multi" | JohnsonBrandEditing, compiled by congusbongus | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | https://opengameart.org/content/aargh-male-screams (original: https://freesound.org/people/JohnsonBrandEditing/sounds/173944/) |
| `scream-2.ogg` | `aargh3.ogg` from "Aargh! (male screams)"; originally "human male scream multi" | JohnsonBrandEditing, compiled by congusbongus | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | as above |
| `scream-3.ogg` | `aargh0.ogg` from "Aargh! (male screams)"; originally "Helmut Scream" | creativeheroes; extracted and normalised by congusbongus | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | https://opengameart.org/content/aargh-male-screams (original: https://freesound.org/people/creativeheroes/sounds/84353/) |

`scream-3.ogg` is the only file that requires attribution (CC BY 3.0). The credit
appears in the game, under "Sound credits" on the menu, and in this file.

The game-over "dun dun duuuh" sting and the low thud layered under the crash are
synthesised at run time with the Web Audio API (`src/audio/AudioManager.ts`). They use
no recorded audio.
