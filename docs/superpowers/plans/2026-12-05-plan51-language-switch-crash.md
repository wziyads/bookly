# Plan 51 — Switching language restarts the app instead of crashing it Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In a native iOS build (not Expo Go), switching between Arabic and English sometimes crashes the app instead of restarting it.
- **Seen** 2026-12-05 in a Release demo build on the simulator, Arabic ← English after browsing a few screens.
- **What the crash report shows:**
  - `EXC_BAD_ACCESS` (null pointer) in `facebook::jsi::Value::~Value`;
  - called from `worklets::cleanupRuntimeAware` ← `RetainingSerializableStore` ← `SerializableJSRef::~SerializableJSRef`;
  - on Hermes' background `SerialExecutor` thread, while `reloadAppAsync()` (`src/i18n/index.ts`) tears down the JS runtime.
- **Not every time:** two later switches on a fresh launch reloaded cleanly. It is a race.
- **Impact:** reopening the app shows the new language, so no data or choice is lost. But an app that closes when you change its language looks broken, and every crash counts in the App Store's crash reports.

**Cause** (upstream issue software-mansion/react-native-reanimated#11018: same stack, from `Updates.reloadAsync`):
- In react-native-worklets 0.13.0, a value cached for the main (React Native) runtime is released with `cleanupRuntimeAware`, which asks `WorkletRuntimeRegistry` whether that runtime is alive.
- The RN runtime leaves the registry only in the destructor of `WorkletRuntimeCollector`. That is a `jsi::HostObject` which Hermes finalizes on the same background queue as every other finalizer during teardown.
- So another finalizer can still find the dying runtime "alive" and call `~Value()` on it.

**Upstream fix:** worklets 0.14.0 (#11073, #11140, merged 2026-11-04).
- For the RN runtime, cleanup asks `RNRuntimeStatus`, which `WorkletsModule.invalidate` sets dead before the runtime is torn down. From then on values are freed without running their destructor.
- RN calls every TurboModule's `invalidate` and waits for them all (`RCTInstance invalidate` → `[_turboModuleManager invalidate]`, "blocks the calling thread until all TurboModules are invalidated") before `_reactInstance = nullptr` destroys the runtime.
- It was not backported: 0.13.1 and 0.13.2 do not include it.

**Why not upgrade:**
- Expo SDK 58.1.1 pins worklets 0.13.0 and reanimated 4.7.1; reanimated 4.8 needs worklets 0.14.
- The demo runs in Expo Go (`scripts/publish-demo.mjs`), which ships worklets 0.13 natively. `checkCppVersion` throws "[Worklets] Mismatch between JavaScript part and native part of Worklets" when the minor versions differ, so a 0.14 bundle would break the demo.

**Architecture:** a small patch to react-native-worklets 0.13.0's native code, applied by `patch-package` after every install (local and EAS Build, which installs at the workspace root).
- JavaScript is unchanged. Expo Go uses its own native code, so the demo is unaffected.
- **Registry.** `WorkletRuntimeRegistry` gains a public `markRuntimeDead(jsi::Runtime &)`, which calls the private `unregisterRuntime`.
- **iOS.** `WorkletsModule.mm` keeps the RN runtime's pointer when it installs and calls `markRuntimeDead` on it at the start of `invalidate`.
- **Android.** `WorkletsModule::invalidateCpp` does the same with its existing `rnRuntime_`.
- **After `invalidate`,** the RN runtime's cached values are freed without running their destructor, as upstream 0.14 does. The JS heap they pointed into is freed with the runtime.
- **When Expo moves to worklets ≥ 0.14,** delete the patch. `patch-package` reports an error if the patch no longer applies, and its file name carries the version.

**Tech Stack:** Expo SDK 58 / React Native 0.88, react-native-worklets 0.13.0 (C++/Objective-C++), patch-package, Jest.

**Base:** branch `plan51-language-switch-crash` from `plan50-refresh-on-return`, so the follow-ups doc sections do not conflict. The PR's base is `plan50-refresh-on-return` until that merges.

## Global Constraints

- No JavaScript or app copy changes. No change to how the demo is published.
- One new dev dependency, `patch-package`, at the workspace root (`react-native-worklets` is hoisted to the root `node_modules`).
- `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. `npm run test:scripts` stays green.

## Review Focus

1. **The patch applies to a clean install.**
   - Reinstall the package: `rm -rf node_modules/react-native-worklets && npm install`.
   - The three files carry the change again, and the install printed `react-native-worklets@0.13.0 ✔`.
2. **Locking.**
   - `markRuntimeDead` takes the registry's exclusive lock.
   - A finalizer in the middle of `cleanupRuntimeAware` holds the shared lock, so `invalidate` waits for it to finish.
   - Afterwards no `~Value()` runs against the RN runtime.
3. **Only the RN runtime is affected.**
   - Worklet runtimes (the UI runtime) keep their own `WorkletRuntimeCollector` path.
   - A runtime pointer that was never registered is a no-op erase.
4. **Reloads keep working.**
   - Language switch, and in a dev build Metro's reload.
   - The new runtime registers itself again through `RNRuntimeWorkletDecorator::decorate` → `WorkletRuntimeCollector::install`.
5. **EAS.** The root `postinstall` runs on EAS Build (it installs at the workspace root), before prebuild and `pod install` compile the native code.

---

### Task 1: Patch react-native-worklets 0.13.0; follow-ups doc

**Files:**
- Modify: `package.json` (root): devDependency `patch-package`; script `"postinstall": "patch-package"`.
- Modify: `package-lock.json`.
- Create: `patches/react-native-worklets+0.13.0.patch` (generated).
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] **Step 1:** at the repo root, `npm install -D patch-package`.
- [ ] **Step 2: edit `node_modules/react-native-worklets`.**
  - `Common/cpp/worklets/Registries/WorkletRuntimeRegistry.h`: in the `public:` section, before `runWhileLocked`, add:
    ```cpp
      // Bookly patch (fixed upstream in worklets 0.14, software-mansion/react-native-reanimated#11018): the RN
      // runtime otherwise leaves the registry only when Hermes finalizes its WorkletRuntimeCollector, on the same
      // background queue as the finalizers that ask whether it is alive. The native module marks it dead when it is
      // invalidated, which React Native does before it destroys the runtime.
      static void markRuntimeDead(jsi::Runtime &runtime) {
        unregisterRuntime(runtime);
      }
    ```
  - `apple/worklets/apple/WorkletsModule.mm`:
    - Import `<worklets/Registries/WorkletRuntimeRegistry.h>`.
    - Add the ivar `facebook::jsi::Runtime *rnRuntime_;` to the `@implementation WorkletsModule { … }` block.
    - In the install method (where `jsi::Runtime &rnRuntime = *reinterpret_cast<…>(self.bridge.runtime);`), add `rnRuntime_ = &rnRuntime;` right after that line.
    - In `invalidate`, after `AssertTurboModuleManagerQueue();`, add:
      ```objc
        if (rnRuntime_ != nullptr) {
          WorkletRuntimeRegistry::markRuntimeDead(*rnRuntime_);
          rnRuntime_ = nullptr;
        }
      ```
  - `android/src/main/cpp/worklets/android/WorkletsModule.cpp`:
    - Include `<worklets/Registries/WorkletRuntimeRegistry.h>`.
    - In `invalidateCpp()`, first line: `WorkletRuntimeRegistry::markRuntimeDead(*rnRuntime_);`.
- [ ] **Step 3:** `npx patch-package react-native-worklets` creates `patches/react-native-worklets+0.13.0.patch`. Read it: only the three files, no stray changes.
- [ ] **Step 4:** add `"postinstall": "patch-package"` to the root `scripts`.
- [ ] **Step 5:** `rm -rf node_modules/react-native-worklets && npm install`. The patch is re-applied (grep for `markRuntimeDead` in the three files).
- [ ] **Step 6:** the test suites, tsc and lint are green.
- [ ] **Step 7: follow-ups doc.**
  - Add a section at the end, "## Plan 51 (2026-12-05): switching language restarts the app instead of crashing it". It has three parts: Built, Minors left, and "App only; no migration."
  - Minors:
    - Remove the patch when Expo's SDK moves to worklets ≥ 0.14.
    - Android is patched the same way but not run on a device.
    - The race cannot be shown absent, only not reproduced (state how many switches were tried on the simulator).
- [ ] **Step 8:** commit `fix(mobile): switching language no longer crashes a native build (worklets 0.13 teardown race, patched); Plan 51 in the follow-ups doc` (`git commit --only -- <paths>`; `git add -N` the new patch file first).

### Check on the simulator (orchestrator)

- Build the Release demo (scratchpad `sim-build.sh`) and run the bundle key scan.
- Browse Home → a category → a business → back several times, then switch language. Repeat at least 8 times, alternating directions.
- No new `Bookly-*.ips` appears in `~/Library/Logs/DiagnosticReports/`, and each switch lands in the new language.
