# City package contract

Every city owns `Assets/Worlds/<id>/world.json`. Its `runtime` block is the
single source of truth for the browser descriptor: labels, start position,
capabilities, feeds, and paths to city runtime modules. Hand-authored browser
files live in `Assets/Worlds/<id>/runtime/`; the catalogue generator overlays
them on the matching runtime package. Run `python3 Assets/Tools/build-world-catalog.py`
after changing a manifest or overlay file.

The matching runtime package is `Web/worlds/<id>/`. Put generated map data in
its `data/` and `js/`; keep city-only renderer modules in the source overlay.
Shared engine code belongs in `Web/js` and must use `worldAsset`, `worldModule`,
and `worldHas` instead of city IDs or root-level city files.

To add a city, copy a manifest shape, provide the listed modules and radio
asset, add `tools/build.py`, then run the catalogue generator. The generic
`Assets/Tools/build-world.py <id>` command discovers the build entry from the
manifest.
