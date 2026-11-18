# How it works — Derail Valley save format & unlock internals

This document records how the unlocker was reverse-engineered, so the app can be
re-derived or updated when the game changes. Everything below was verified against the
game assemblies in `DerailValley_Data/Managed/` (decompiled with ilspycmd) and against
real save files.

## Where the data lives

```
%AppData%\LocalLow\Altfuture\Derail Valley\Users\
├── global.json                              # last user only
├── steam_autocloud.vdf
└── 000_<username>/                          # one folder per user profile
    ├── userData.json                        # plain JSON; holds profile Signature + GameData
    ├── ControlBindings.json
    ├── Career/000_Career_1/
    │   ├── sessionData.json                 # plain JSON session settings
    │   └── Saves/*.save                     # (Career saves appear here once played)
    └── FreeRoam/000_FreeRoam_1/
        ├── sessionData.json
        └── Saves/*.save                     # one file per autosave, newest = highest number
```

`*.save` files are **PAKY containers**; `userData.json` is plain JSON but contains an
encrypted `Progression_state` blob inside `GameData` (see below).

## The PAKY container format

Implemented in `DV.UserManagement.Storage.Paky` (`DV.UserManagement.dll`). Byte layout
(all integers little-endian):

```
offset  content
0       "PAKY" (4 bytes)
4       0x00
5       app magic, e.g. "SAVE" (NUL-terminated ASCII)
        0x00
        package version (1 byte) = 1
        0x00
        app version (1 byte)
        0x00
        int32 chunkCount
        chunkCount × { int32 type, int64 startByte, int64 endByte }   # 20 bytes each
        0x00
        chunk data, concatenated in table order (start offsets are absolute file offsets)
```

Chunk types used by save files (`SaveGameSnapshot`):

| type | meaning |
|---|---|
| 1 | main save data — JSON, **AES encrypted** (this is what we patch) |
| 2 | metadata — plain JSON (`Timestamp`, `Type`, `Name`, `World`, `GameMode`, `DataVersion`) |
| 3 | thumbnail JPEG (plain) |
| ≥10 | custom chunks (opaque; preserved as-is) |

## The encryption

`DataProtection` (`DV.UserManagement.dll` and a duplicate in `Assembly-CSharp.dll`):

- Cipher: `RijndaelManaged` = AES, **CBC**, PKCS7 padding.
- IV: ASCII `"pemgail9uzpgzl88"` (16 bytes), hardcoded.
- Key: `new PasswordDeriveBytes(passPhrase, null).GetBytes(32)` → 32-byte AES-256 key.
  Defaults of that .NET class: **SHA-1, 100 iterations, null salt**.

### PasswordDeriveBytes algorithm (replicated in `src/dv-core.js`)

From dotnet/runtime `PasswordDeriveBytes.cs`:

1. `baseValue = SHA1(password || salt)` — with null salt, salt is simply omitted.
2. Repeat `iterations - 2` times (98 for the default 100): `baseValue = SHA1(baseValue)`.
   (99 SHA-1 applications total.)
3. Output blocks of 20 bytes: block 0 = `SHA1(baseValue)`;
   block *i* = `SHA1(ASCII(i) || baseValue)` for i = 1, 2, 3, … (decimal, unpadded).
4. Concatenate blocks and truncate to the requested length (32 for the game key).

### The two passphrases

- **Save files** (`*.save` chunk 1): `DVKeyProvider` (`Assembly-CSharp.dll`) returns the
  hardcoded key material for every user:
  `"WeDidntSecureThisVeryWell!!1"` → derived key
  `00420B30C1C6B05160B8B94AC325192064D1744A6892A0008CC72F5756E814C2`
  (same key as the old wiki-documented one, base64 `AEILMMHGsFFguLlKwyUZIGTRdEpokqAAjMcvV1boFMI=`).
- **`userData.json` → `GameData.Progression_state`**: passphrase =
  `user.Signature + "_salty"` (`UserProfileExtensions.ReadProgressionState`). The value is
  base64(AES-CBC(JSON)). `Signature` is the per-profile random string in `userData.json`.

## What the game checks when spawning trains

- The in-game spawner (`DV.CommsRadioCarSpawner`) lists every non-hidden car livery and
  filters with `IsCarTypeUnlocked`: each livery's `requiredLicense` must be acquired
  (`LicenseManager.IsGeneralLicenseAcquired`), and in non-Career modes a garage
  requirement (`Globals.G.Types.CarLiveryToGarageRequirement`) must be unlocked
  (`LicenseManager.IsGarageUnlocked`).
- `LicenseManager.LoadData` reads the save arrays `Licenses_General`, `Licenses_Jobs`,
  `Garages` (string arrays of thing IDs) from the decrypted chunk 1.
- `UnlockablesManager` reads the per-user progression state
  (`Unlocked_general_licenses`, `Unlocked_job_licenses`, `Unlocked_garages`,
  `Unlocked_items`) from `Progression_state`; `LicenseManager.GetAllAvailableForGameMode`
  uses it to auto-grant everything marked `FreeRoamAvailability.ALWAYS` or unlocked in
  Career when a FreeRoam session starts (`GrabAllGameModeSpecificUnlockables`).

So patching **both** the `.save` arrays and the `Progression_state` blob covers the
spawner in every mode.

## The unlock ID lists

IDs are the `id` strings of the game's `Thing_v2` ScriptableObjects, listed in the
`DV_Types` object model inside `DerailValley_Data/resources.assets`, and correspond to
the v1 enums in `DV.ThingTypes.dll` (`GeneralLicenseType`, `JobLicenses`, `Garage`):

- General licenses (13): `TrainDriver, DE2, DE6, SH282, S060, DH4, DM3, ManualService,
  ConcurrentJobs1, ConcurrentJobs2, MultipleUnit, Dispatcher1, MuseumCitySouth`
- Job licenses (13): `Basic, Hazmat1, Hazmat2, Hazmat3, Military1, Military2, Military3,
  FreightHaul, Shunting, LogisticalHaul, TrainLength1, TrainLength2, Fragile`
- Garages (11): `Bob, Caboose, DE6_Slug, DM1U, MuseumFlatbedShort, DE2Relic, DE6Relic,
  DH4Relic, DM3Relic, S282Relic, S060Relic`
  (note: IDs keep underscores where the asset has them, e.g. `DE6_Slug`, but
  `MuseumFlatbedShort` has none — copied verbatim from the assets)
- Key items (4): padlock key item prefabs `Key, KeyCaboose, KeyDE6Slug, KeyDM1U`
  (`PadlockKeyType`: TutorialKey, BobsGarageKey, CabooseGarageKey, DE6SlugGarageKey,
  DM1UGarageKey). Garage padlocks are removed automatically once the garage is unlocked
  (`GaragePadlockUnlocker`), so the keys are belt-and-braces / shop-availability.

## How the values above were obtained

1. `strings`/grep over `DerailValley_Data/Managed/*.dll` to locate the save classes
   (`Paky`, `DataProtection`, `DVKeyProvider`, `LicenseManager`, `UnlockablesManager`,
   `SaveGameSnapshot`, `UserProfileExtensions`).
2. Decompiled the DLLs with `ilspycmd` (dotnet tool) to read the exact container layout,
   crypto parameters, passphrases and unlock-check logic.
3. Extracted the ID strings from `DerailValley_Data/resources.assets` (`DV_Types`).
4. Validated by decrypting a real save (chunk 1) with the derived key and re-encrypting
   after patching — the game accepts the result (autosaves continue normally).

## Legacy format (not supported by the app)

Pre-"Simulator" builds stored one base64 blob at
`DerailValley_Data\SaveGameData\savegame` = base64(AES-256-CBC(JSON)) with the **same**
key and IV as above. The current app only handles the PAKY format.

## Version note

Reverse-engineered against the Steam build reported as `Build 99 - steam` (full release).
If a future update changes `Paky`, `DataProtection`, or the ID lists, update
`src/dv-core.js`, the vectors in `test/test-core.js`, and this document together.
