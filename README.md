# Mattress Fit

Can a mattress make the turn? Try an elevator entrance or an L-shaped staircase in a browser.

輸入床墊、電梯或樓梯尺寸，拖曳時間軸查看轉彎路徑與碰撞位置。

![Mattress Fit desktop preview](media/preview.png)

[Watch the demo (MP4)](media/demo.mp4) · [Mobile screenshot](media/mobile.png) · [MIT license](LICENSE)

## Run locally / 本機執行

Use Node.js 22.12+ and a WebGL 2 browser. The interface is in Traditional Chinese. Install from this directory.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. No accounts, API keys or backend services are required.

請使用 Node.js 22.12 以上版本，在本資料夾執行上方指令，開啟終端機顯示的本機網址。首次安裝需要網路。

## Try it

Select **走樓梯** (stairs) and **標準雙人** (double). Compare **到平台再轉** (late turn) with **提早轉彎** (early turn) on the sample landing. Scrub the timeline to examine clearance. Switch to **搭電梯** (elevator) and try the overhead camera. **查看搬運單** opens a local text summary. It is only copied when you request it.

![Staircase collision](media/detail.png)

## How it works

- `spaces.mjs` describes the scene and measurement endpoints. The form uses centimetres and geometry uses metres.
- `motion.mjs` samples poses and tests oriented bounding boxes. `elevator-planner.mjs` searches a limited set of paths. `elevator-flex.mjs` uses an idealized circular arc.
- `demo.mjs` connects inputs, the timeline and renderer. `studio.mjs` builds the deformable mesh.

## Scope / 使用限制

This is an illustrative clearance check. Search and sampling can miss valid paths or collisions. The stair model assumes one 90° turn and fixed steps. The elevator opening is centred. The model cannot establish safe forces, allowable bends or crew clearance. Verify dimensions, handling limits and the actual route with the manufacturer and movers.

試算不保證搬運可行。範例彎曲角度不是床墊耐受上限，請向原廠及搬運人員確認。

## Test and build

```sh
npm test
npm run build
npm run preview
```

The static site is generated in `dist/`. Serve it over HTTP. Relative asset paths allow hosting under a project subdirectory. The package is marked private to prevent accidental npm publishing.

For a bug report, include the browser, steps and expected result. Use synthetic examples and remove identifying details from screenshots. For a calculation or geometry change, include a regression test.

## License

MIT © 2026 azarias. See [third-party notices](public/THIRD_PARTY_NOTICES.txt) for the libraries shipped with the demo.
