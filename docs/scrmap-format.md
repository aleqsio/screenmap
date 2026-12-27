# .scrmap bundle format (v3)

A `.scrmap` file is a plain **zip** containing everything needed to render an application's
navigation map: the graph, screenshots, capture verdicts, and replayable flows.
It is the *interchange* format — the screenmap skill's working directory
(`.screenmap/out/` with `graph.json`, `capture-status.json`, `flows/`, `screens/`) is the
append-friendly *working* format, and `pack-map.mjs` merges it into a bundle.

The format is producer-agnostic: nothing in it is expo-specific. Any tool that can
enumerate screens, capture them, and describe transitions can emit a bundle.

**Flows are [argent](https://argent.swmansion.com) flow YAML** — Software Mansion's
agentic mobile toolkit — so every flow in a bundle replays headlessly, no LLM in the
loop: `argent flow run .screenmap/out/flows/<name>.yaml`. A `.meta.json` sidecar per flow
carries the cartography argent doesn't model: route ids, per-step screen hops,
capture files, and human target labels.

```
myapp-2026-08-08.scrmap        (zip)
├── manifest.json              # formatVersion: 2, flowFormat: "argent"
├── map.json
├── screens/*.png              # slug-named; state variants as <slug>--<state>.png
└── flows/
    ├── <name>.yaml            # argent flow — runnable via `argent flow run`
    └── <name>.meta.json       # sidecar: route, screen hops, captures, labels
```

(v1 bundles inlined JSON flows in `map.json`; viewers should keep reading them.)

## Platforms (`formatVersion: 3`)

A bundle captured on one platform is exactly the v2 layout above and stays
`formatVersion: 2` — there is no platform axis to add. A bundle captured on
several becomes `formatVersion: 3`:

```
├── manifest.json              # app.platforms lists them, in capture order
├── map.json                   # each node gains `captures`
└── screens/
    ├── ios/*.png
    └── android/*.png
```

`manifest.app` keeps `platform` and `device` pointing at the **first** platform,
and every node keeps a `capture` mirroring that same platform, so a v2 reader
renders a v3 bundle as a single-platform map rather than failing or showing every
screen as missing. A v3-aware reader uses `app.platforms` and `node.captures`:

```jsonc
"app": {
  "platform": "ios-simulator",       // first platform, for v2 readers
  "device": "iPhone 17 Pro",         // ditto
  "platforms": [
    { "platform": "ios", "label": "ios-simulator", "device": "iPhone 17 Pro" },
    { "platform": "android", "label": "android-emulator", "device": "Pixel 7" }
  ]
}
```

```jsonc
"captures": {                        // same shape as `capture`, one per platform
  "ios":     { "status": "ok", "screenshot": "screens/ios/Profile.png", "states": [...] },
  "android": { "status": "error-boundary", "note": "crashes on deep link",
               "screenshot": "screens/android/Profile.png", "states": [] }
}
```

Status is per platform, which is the point: a screen that renders on iOS and
crashes on Android is one node with two verdicts, not two maps to compare by eye.
`capture-status.json` is keyed by platform first in a v3 bundle
(`{"android": {"<routeId>": {…}}}`) and by route id in a v2 one.

## manifest.json

```jsonc
{
  "formatVersion": 1,
  "generator": "screenmap/1.0",
  "app": {
    "name": "bluesky",            // display name
    "scheme": "bluesky",          // deep-link scheme, null if unknown
    "platform": "ios-simulator",
    "device": "iPhone 17 Pro",    // device captures were taken on
    "mode": "react-navigation"    // the route provider that discovered the screens:
                                  //   expo-router | react-navigation | custom | …
                                  //   (see docs/route-providers.md)
  },
  "generatedAt": "2026-08-06T14:00:00.000Z"
}
```

## map.json

```jsonc
{
  "nodes": [{
    "id": "Profile",                    // unique; route id from the producer
    "title": "Profile",                 // display label — ALWAYS present; use this to
                                        //   label a node, not urlPath
    "urlPath": "/profile/:name",        // deep-link path pattern; NULL when the screen
                                        //   has no URL (normal in react-navigation)
    "reach": "deep-link",               // "deep-link" | "navigation-only" | "unknown"
    "file": "src/view/screens/Profile.tsx",  // source file, if known
    "slug": "Profile",                  // screenshot base name
    "group": "profile",                 // visual grouping (navigator dir / path segment)
    "navigator": "react-navigation",    // Stack | Tabs | Drawer | Slot | react-navigation | null
    "params": ["name"],
    "presentation": null,               // e.g. "modal"
    "stateHints": [{ "type": "bottom-sheet", "lib": "app-dialog", "snapPoints": null }],
    "capture": {
      "status": "ok",                   // ok | empty-state | not-found | error-boundary | loading | auth-wall | missing
      "note": null,                     // present when status != ok
      "needsNavigation": false,         // true → unreachable by bare deep link
      "screenshot": "screens/Profile.png",       // null if missing
      "states": [                       // runtime state variants
        { "name": "menu", "screenshot": "screens/Profile--menu.png" }
      ]
    }
  }],
  "edges": [{
    "from": "Home", "to": "StarterPack",       // node ids; "to" null = unresolved
    "raw": "navigate('StarterPack')",          // source expression
    "target": "/starter-pack/:name/:rkey"
  }],
  "flows": []                          // v2: always empty — flows live in flows/*.yaml
}
```

## Flows: argent YAML + sidecar

Each flow is a pair of files. The **YAML** is a standard [argent flow](https://argent.swmansion.com)
(directives: `launch`, `tap`, `type`, `scroll-to`, `await`, `assert`, `wait`, `snapshot`,
`run`, `when`, `tool`, …). All coordinates are **normalized 0–1**. Deep links use the
`open-url` tool step. Comments carry human labels for coordinate taps.

```yaml
# Open the profile … menu bottom sheet
steps:
  - tool: open-url
    args:
      url: "bluesky://profile/bsky.app"
  - wait: 2000
  # '…' overflow button in profile header
  - tap: { x: 0.9204, y: 0.2037 }
```

Prefer **selector taps** (`tap: Login`, `tap: { id: submit }`) when recorded via argent's
own tools — they survive layout changes. Coordinate taps are the fallback for recordings
made without accessibility-tree access.

The **`.meta.json` sidecar** maps YAML step indexes (0-based, sparse) to cartography:

```jsonc
{
  "formatVersion": 2,
  "name": "profile-open-menu",
  "title": "Open the profile … menu bottom sheet",
  "route": "Profile",                  // node id the flow targets
  "device": "iPhone 17 Pro",
  "recordedAt": "2026-08-06T13:00:00.000Z",
  "steps": {
    "6": { "target": "'…' overflow button in profile header", // durable human label
           "screen": "Profile",        // route id the app is on AFTER this step —
                                       // REQUIRED on navigating taps/swipes
           "capture": "Profile--menu.png" }  // screenshot taken after this step;
                                             // state variants attach to nodes this way
  },
  "landmarks": ["Share", "Mute", "Block", "Report"],  // words visible on the arrival
                                       // screen; CI replays OCR-check them to
                                       // detect drift (optional, recommended)
  "result": "Bottom sheet with Share/Mute/Block/Report options"
}
```

## Semantics

- **Node ↔ flow tie**: a node's canonical flow is the one with `route == node.id`
  (producers should emit at least a trivial deep-link flow per reachable node).
  Flows whose YAML contains only `open-url` / `wait` steps are **deterministic
  deep links**; flows with `tap` / `type` / gesture steps are **interactive** —
  both replay via `argent flow run`, no agent needed.
- **State variants** attach extra captures to a node; `screens/<slug>--<state>.png`.
- **Labelling**: use `title`. It is always present, while `urlPath` is null for any
  screen the producer could not give a URL — a react-navigation screen absent from the
  linking config, for instance. Bundles packed before `title` existed have neither
  field set on some nodes; fall back `title ?? urlPath ?? id`.
- **reach** is the producer's static verdict on how a screen can be opened, decided
  before any capture runs: `navigation-only` means there is no deep link at all, and
  the capture stage must navigate to it rather than visiting a URL. It seeds
  `capture.needsNavigation`, which remains the *observed* verdict and can also be set
  by an agent that found a screen unreachable in practice.
- **needsNavigation** nodes cannot be reached by bare deep link; their flow or note
  explains the in-app path.
- Viewers must ignore unknown fields and reject `formatVersion` they don't support.

## Optional walk metadata

The packer forwards an optional `walk` object from `graph.json` into `map.json`.
Without it the viewer uses the map's regular edges for keyboard navigation.
A frame key is a node ID or `id--state` for a captured variant.

```json
{
  "walk": {
    "start": "home",
    "labels": { "home--expanded": "Expanded menu" },
    "edges": [
      { "from": "home", "to": "home--expanded", "raw": "Open menu", "box": [0.8, 0.02, 0.15, 0.08] }
    ],
    "journeys": [
      { "title": "Menu", "frames": ["home", "home--expanded"], "boxes": [[0.8, 0.02, 0.15, 0.08]] }
    ],
    "review": {
      "group": "mobile",
      "revision": "abc123",
      "shots": {
        "home": { "hash": "image-hash-1", "revision": "abc123" },
        "home--expanded": { "hash": "image-hash-2", "revision": "abc123" }
      }
    }
  }
}
```

- Supply `walk.edges` as a complete list of frame transitions when more
  precision is available than in the node graph. The viewer treats the raw
  action `Visible link` as a suggested path. For a scrolled target, use
  `context` to reference the viewport frame, add a `Scroll` edge to it,
  and put the target box on the edge from that viewport to the destination.
- A box is [left, top, width, height] in fractions of the source image.
  Journey box i belongs to the transition from frame i to frame i+1.
  Use null to suppress a marker for ambiguous or multi-action steps.
  Journeys can skip steps. They add no routing evidence or replayable Argent flows.
- For review, supply the captured frames and a hash of each image's bytes.
  Use a separate bundle and group per capture profile. Review visits distinct
  hashes once, stops at new viewports and briefly revisits known branch
  entrances. Missing images do not count as reviewed.
- In review use Right/Left to step, Space for playback, G for thumbnails,
  F to flag, N to add a note and Esc to exit. Progress and findings stay
  in local storage by app, platform and group. Save baseline stores the entire
  archive in the viewer origin's Cache Storage. Only do this on a trusted
  device. Changes compares image hashes by frame ID. Hold B for the old image.
  Clear the site's data to remove local review data and saved archives.
