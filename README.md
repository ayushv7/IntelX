# IntelX
Level Up is a retro pixel-art web game for walk-in shoppers at Croma, Reliance Digital and Vijay Sales. Players start on a "normal" PC and unlock AI PC upgrades as they play. Each upgrade visibly improves the game. A quick quiz then recommends the right Intel Core Ultra processor and shows how it beats the competition.

## Run locally
Serve the folder (recommended, this is how GitHub Pages runs it):

```
python3 -m http.server 8000
# open http://localhost:8000
```

Double-clicking `index.html` also works, but browsers block local ES modules on `file://`, so in that case only the 3D game loads Three.js from jsDelivr. Hosted, the site makes **no third-party requests**: Three.js (`js/vendor/three/`, r170, MIT), the QR generator (`js/vendor/qrcode.js`, MIT) and both fonts (`assets/fonts/`, SIL OFL) are all self-hosted.

### Dev shortcuts
- Any screen: `#select`, `#tutorial`, `#game`, `#gameover`, `#placeholder`, `#quiz`, `#rec`, `#compare`, `#end`
- Game stages (with traffic already on the road): `#game&stage=1` (AI Frame Generation), `#game&stage=2` (AI Upscaling), `#game&stage=2&jam` (traffic + lag), `#game&stage=3` (Reduced lag: bloom, rain, trails)

## Phone link (QR code)
The end screen shows a QR code linking back to this site with the result encoded:

```
index.html#match=<tier>&picks=<id>,<id>,...
e.g.  https://ayushv7.github.io/IntelX/#match=top&picks=gaming,creation
```

- `match`: `top`, `mid` or `entry` (keys of `TIERS` in `js/processors.js`)
- `picks`: quiz ids: `studying`, `work`, `entertainment`, `gaming`, `creation`, `browsing`

Opening it shows a mobile "Your AI PC match" page (processor, why it fits, key specs, next step). The QR code only works on phones once the site is hosted at a public URL.

## Editing content
- Processor names, specs, images, comparison rows and the per-use-case `why` lines: `js/processors.js`
- In-game upgrade names and notes (Intel XeSS 2 features): `COPY` at the top of `js/game.js`

## Deploy
GitHub Pages, deploy branch **`master`**, root folder (Settings → Pages → Deploy from a branch).
