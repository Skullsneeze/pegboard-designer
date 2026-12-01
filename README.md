# Modular Pegboard Designer

Design a 3D-printed wall pegboard in your browser. Enter a size, choose where it mounts to the wall, and get a layout, a parts list and a file that is ready to slice.

**[Open the app](https://skullsneeze.github.io/pegboard-designer/)**

![A 1000 × 680 mm board with its parts list](docs/screenshot.png)

It works with the [modular pegboard 3.0 models](https://makerworld.com/en/models/2572477-ikea-skadis-modular-pegboard-3-0) by [AdamKozakGrafika](https://makerworld.com/en/@adamkozak) on MakerWorld. The models are not included: download the original 3MF files from the [model page](https://makerworld.com/en/models/2572477-ikea-skadis-modular-pegboard-3-0) to print.

## What it does

- Fills any rectangle from 120 × 120 to 2400 × 2400 mm with the available modules, in steps of 40 mm.
- Places the connectors, wall mounts and spacers, and warns when mounts are far apart.
- Lets you move mounts, and split, merge or lock parts.
- Lists every part with its source file and plate, as Markdown, CSV or a printable assembly sheet.
- Shows the board in 3D, from the front and the back.
- Saves one print file with every part you need.
- Shares a design as a link or a file.

## Make a print file

1. Design your board.
2. Download the original 3MF files from the [model page](https://makerworld.com/en/models/2572477-ikea-skadis-modular-pegboard-3-0) and drop them on the app. The app shows which ones your design needs:
   - `SKADIS_modular_board_3.0_standard_comp.3mf`
   - `SKADIS_modular_board_3.0_mini_comp.3mf`
   - `SKADIS_modular_board_3.0_mounting.3mf`
3. Choose a format and save:
   - **Bambu Studio project** has named plates, the original print profile (for the Bambu Lab P2S) and the fit settings for connectors and spacers.
   - **Standard 3MF** opens in any slicer, but can't hold the fit settings. The app lists what to set by hand. Without those settings, connectors and spacers are too tight.

Your files are read in the browser and never uploaded. Renaming them is fine.

Plates are arranged for a 256 × 256 mm bed. The filament and time figures are estimates, and the mount spacing is a rule of thumb, not a load rating.

## Run it yourself

You need [Node.js](https://nodejs.org) 24 or 26 and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev
```

| Command                | What it does                                        |
| ---------------------- | --------------------------------------------------- |
| `pnpm dev`             | Starts the app for development                      |
| `pnpm build`           | Type-checks and builds the static site into `dist/` |
| `pnpm test`            | Runs the tests                                      |
| `pnpm lint`            | Checks code style                                   |
| `pnpm layout 1000x680` | Prints a layout and parts list in the terminal      |
| `pnpm extract`         | Rebuilds the part catalogue from the original files |

The original files are only needed for `pnpm extract` and a few tests, which are skipped without them. Put them in `source-3mf/`, which git ignores. **Never commit the original files.**

### How the code is organised

| Folder          | Contents                                                                  |
| --------------- | ------------------------------------------------------------------------- |
| `src/engine`    | Layout logic: plain TypeScript, without Vue or the DOM                    |
| `src/catalogue` | The part catalogue: sizes, connector positions and volumes, but no meshes |
| `src/threemf`   | Reading the original files and writing print files                        |
| `src/app`       | The Vue interface and the 3D preview                                      |
| `src/cli`       | The `pnpm layout` command                                                 |
| `scripts`       | Catalogue extraction, and tests that use the original files               |

The [implementation plan](implementation_plan.md) explains the design decisions.

### Publish it

The app is a static site. To publish it on GitHub Pages, set **Settings → Pages → Source** to **GitHub Actions**, then run the **Publish to GitHub Pages** workflow by hand.

## Licence and credits

The code in this repository is available under the [MIT licence](LICENSE).

The licence does not cover the [pegboard models](https://makerworld.com/en/models/2572477-ikea-skadis-modular-pegboard-3-0). They are by [AdamKozakGrafika](https://makerworld.com/en/@adamkozak), under MakerWorld's Standard Digital File License, and so are the parts in any print file you make with this app. Check that licence before you share them.

This is an independent project. It is not made or endorsed by the models' designer or by the maker of the pegboard system the models are compatible with.
