<p align="center"><img src="assets/icon.svg" alt="Lares" width="96"></p>

<p align="center"><b>Blocks distracting websites – loosening needs a guardian code.</b></p>

Lares for the browser is the browser-extension edition of the
[Lares Android app](https://github.com/Irgendwer008/Lares) for Chrome (and other Chromium browsers)
and Firefox. You choose websites to block, always or after a daily time limit. Adding restrictions
is always possible; removing or loosening them needs a code that only a trusted person – your
**guardian** – knows.

Disclaimer: This extension would not have been possible without the use of AI. While everything
generated was checked over, there may still be bugs hidden in the code. If you find any, feel free to
open an issue [here](https://github.com/Irgendwer008/Lares-BrowserEdition/issues), if there isn't
already one for your bug!

> **Status:** version 1.0.0 – the first release. See [docs/roadmap.md](docs/roadmap.md).

Documentation: [docs/](docs/README.md) – development, architecture, blocking, security, UI,
localization, decisions.

## Development
Requirements: Node.js 22 or newer (built and tested with Node 26.13 / npm 11.20).

```sh
npm install
npm run dev            # Chrome with live reload
npm run dev:firefox    # Firefox with live reload
npm test               # unit tests (Vitest)
npm run check          # type check (svelte-check)
npm run build          # production build → .output/chrome-mv3
npm run build:firefox  # production build → .output/firefox-mv3
npm run zip            # store packages
```

Loading the build into Zen / Firefox / Chrome / Brave, debugging and tests:
[docs/development.md](docs/development.md).

## License
Lares is free software, licensed under the [GNU General Public License v3.0 or later](LICENSE).
